import type { PrismaClient } from "@prisma/client";
import { gzipSync, gunzipSync } from "node:zlib";
import type { WorldData } from "../types/index";
import logger from "../logger";

/**
 * The world row as the game side sees it.
 *
 * Field names are the same as GrowServer's drizzle row; `core/World.ts`
 * reads them one to one.
 */
export type WorldRow = {
  name: string;
  width: number;
  height: number;
  blocks: string;
  dropped: string;
  weather_id: number;
  worldlock_index: number | null;
};

/**
 * Tile data goes to disk GZIP-compressed.
 *
 * The JSON of a 100x60 world is ~1.5 MB; if we stored plain text the
 * database would grow to gigabytes with a few hundred worlds. The
 * compressed form is ~40 KB.
 */
function pack(blocks: unknown): Uint8Array<ArrayBuffer> {
  const gz = gzipSync(Buffer.from(JSON.stringify(blocks), "utf8"));
  // The Prisma `Bytes` field expects `Uint8Array<ArrayBuffer>`. Node's
  // Buffer may sit on a shared buffer, so it is copied into a buffer
  // of our own.
  const out = new Uint8Array(new ArrayBuffer(gz.byteLength));
  out.set(gz);
  return out;
}

/**
 * Converts the tile data to the CURRENT format.
 *
 * The old game code (before the port) wrote the world as a single object:
 *
 *     {"width":100,"height":60,"tiles":[{"fg":0,"bg":0},...],"drops":{...}}
 *
 * The new GrowServer-based code expects a TILE ARRAY directly and also
 * reads the `x`, `y`, `flags` fields of every tile. When an old record was
 * handed over as is, `blocks is not iterable` was thrown inside
 * `World.enter` and the client got stuck on the "Entering the world..."
 * screen:
 *
 *     Block count mismatch! Expected: 6000, Got: undefined
 *     TypeError: this.data.blocks is not iterable
 *
 * The conversion is lossless - nothing the players built is deleted. Since
 * the tile order is already row by row, x and y are computed from the index.
 */
function normalizeBlocks(text: string, width: number): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return "[]";
  }

  const nested = (parsed as { tiles?: unknown } | null)?.tiles;
  const tiles = Array.isArray(parsed)
    ? (parsed as unknown[])
    : Array.isArray(nested)
      ? (nested as unknown[])
      : null;

  if (!tiles) {
    logger.warn("Unknown world format - tile data treated as empty");
    return "[]";
  }

  // The current format already has x/y/flags; no need to rewrite it
  const first = tiles[0] as Record<string, unknown> | undefined;
  if (first && typeof first.x === "number" && typeof first.flags === "number") {
    return JSON.stringify(tiles);
  }

  const cols = width > 0 ? width : 100;

  return JSON.stringify(
    tiles.map((tile, index) => {
      const t = (tile ?? {}) as Record<string, unknown>;
      return {
        ...t,
        x:     typeof t.x === "number" ? t.x : index % cols,
        y:     typeof t.y === "number" ? t.y : Math.floor(index / cols),
        fg:    typeof t.fg === "number" ? t.fg : 0,
        bg:    typeof t.bg === "number" ? t.bg : 0,
        flags: typeof t.flags === "number" ? t.flags : 0,
      };
    }),
  );
}

function unpack(raw: Buffer | Uint8Array | null): string {
  if (!raw || raw.length === 0) return "[]";
  const buf = Buffer.from(raw);
  try {
    return gunzipSync(buf).toString("utf8");
  } catch {
    // Uncompressed old record: read as is
    return buf.toString("utf8");
  }
}

export class WorldDB {
  constructor(private db: PrismaClient) {}

  public async get(name: string): Promise<WorldRow | undefined> {
    const world = await this.db.world.findUnique({
      where: { name },
      select: {
        name: true,
        width: true,
        height: true,
        tiles: true,
        dropped: true,
        weatherId: true,
        worldLockIndex: true,
      },
    });

    if (!world) return undefined;

    return {
      name: world.name,
      width: world.width,
      height: world.height,
      blocks: normalizeBlocks(unpack(world.tiles), world.width),
      dropped: world.dropped,
      weather_id: world.weatherId,
      worldlock_index: world.worldLockIndex,
    };
  }

  public async has(name: string): Promise<boolean> {
    return (await this.db.world.count({ where: { name } })) > 0;
  }

  /**
   * Links the lock's owner to the user on the site.
   *
   * The lock tile stores the owner as the NUMERIC game ID; the site side
   * expects a cuid in `World.ownerId`. The translation happens here so that
   * the "my worlds" list in the panel also shows the worlds locked in the
   * game.
   */
  private async ownerCuid(data: WorldData): Promise<string | null> {
    const index = data.worldLockIndex;
    if (index === undefined || index === null) return null;

    const ownerUserID = data.blocks[index]?.lock?.ownerUserID;
    if (!ownerUserID) return null;

    const owner = await this.db.user.findUnique({
      where: { gameId: ownerUserID },
      select: { id: true },
    });
    return owner?.id ?? null;
  }

  /** Creates a new world record. */
  public async set(data: WorldData): Promise<number> {
    if (!data.name || !data.blocks) return 0;

    try {
      const ownerId = await this.ownerCuid(data);

      await this.db.world.create({
        data: {
          name: data.name,
          ownerId,
          locked: data.worldLockIndex !== undefined && data.worldLockIndex !== null,
          width: data.width,
          height: data.height,
          tiles: pack(data.blocks),
          dropped: JSON.stringify(data.dropped ?? { uid: 0, items: [] }),
          weatherId: data.weather?.id ?? 41,
          worldLockIndex: data.worldLockIndex ?? null,
          lastVisit: new Date(),
        },
      });
      return 1;
    } catch (e) {
      logger.error(`World could not be created (${data.name}):`, e);
      return 0;
    }
  }

  /** Updates an existing world. */
  public async save(data: WorldData): Promise<boolean> {
    if (!data.name || !data.blocks) return false;

    try {
      const ownerId = await this.ownerCuid(data);

      await this.db.world.update({
        where: { name: data.name },
        data: {
          ownerId,
          locked: data.worldLockIndex !== undefined && data.worldLockIndex !== null,
          width: data.width,
          height: data.height,
          tiles: pack(data.blocks),
          dropped: JSON.stringify(data.dropped ?? { uid: 0, items: [] }),
          weatherId: data.weather?.id ?? 41,
          worldLockIndex: data.worldLockIndex ?? null,
          lastVisit: new Date(),
        },
      });
      return true;
    } catch (e) {
      logger.error(`World could not be saved (${data.name}):`, e);
      return false;
    }
  }

  /** Number of saved worlds - for the heartbeat and the status page. */
  public async count(): Promise<number> {
    return await this.db.world.count().catch(() => 0);
  }
}
