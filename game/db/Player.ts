import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ROLE } from "../const/index";
import type { PeerData } from "../types/index";
import logger from "../logger";

/**
 * The player row as the game side sees it.
 *
 * Carries the same field names as GrowServer's drizzle row; the ported
 * code (`network/Text.ts`, commands) expects these names. `uid` is our
 * addition: the site's cuid is the primary key, needed when writing
 * notifications and balances.
 */
export type PlayerRow = {
  id: number;
  uid: string;
  name: string;
  display_name: string;
  password: string;
  role: string;
  gems: number;
  level: number;
  exp: number;
  clothing: string;
  inventory: string;
  last_visited_worlds: string;
  heart_monitors: string;
  banned: boolean;
  bannedUntil: Date | null;
  banReason: string | null;
};

/** Converts the role name on the site into the game's numeric role codes. */
export function toGameRole(role: string): string {
  switch (role) {
    case "FOUNDER": // @note the system account: the top game code there is
    case "DEVELOPER":
      return ROLE.DEVELOPER;
    case "ADMIN":
      return ROLE.SUPPORTER;
    default:
      return ROLE.BASIC;
  }
}

/** Converts the game's numeric role code into the role name on the site. */
export function toSiteRole(role: string): string {
  switch (role) {
    case ROLE.DEVELOPER:
      return "DEVELOPER";
    case ROLE.SUPPORTER:
      return "ADMIN";
    default:
      return "PLAYER";
  }
}

const DEFAULT_INVENTORY = { max: 32, items: [{ id: 18, amount: 1 }, { id: 32, amount: 1 }] };
const DEFAULT_CLOTHING = {
  hair: 0,
  shirt: 0,
  pants: 0,
  feet: 0,
  face: 0,
  hand: 0,
  back: 0,
  mask: 0,
  necklace: 0,
  ances: 0,
};

/** Falls back to the default for corrupt JSON columns - one bad record must not lock out the login. */
function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

export class PlayerDB {
  constructor(private db: PrismaClient) {}

  /**
   * Gives the player a numeric game ID.
   *
   * The Growtopia protocol carries the lock owner, the heart monitor and the
   * `userID` field in `OnSpawn` as a NUMBER. The site's primary key is a
   * cuid string; the way to keep the two together is a persistent sequence
   * number. It is given once and never changes - otherwise the owners of the
   * locks would change.
   */
  private async ensureGameId(userId: string): Promise<number> {
    const current = await this.db.user.findUnique({
      where: { id: userId },
      select: { gameId: true },
    });
    if (current?.gameId) return current.gameId;

    // Next number. On a race, the uniqueness constraint catches it and we retry.
    for (let attempt = 0; attempt < 5; attempt++) {
      const top = await this.db.user.findFirst({
        where: { gameId: { not: null } },
        orderBy: { gameId: "desc" },
        select: { gameId: true },
      });
      const next = (top?.gameId ?? 0) + 1;
      try {
        await this.db.user.update({ where: { id: userId }, data: { gameId: next } });
        return next;
      } catch {
        continue;
      }
    }

    throw new Error("Could not assign a game ID");
  }

  /** Converts the Prisma row into the shape the game side expects. */
  private async toRow(user: {
    id: string;
    gameId: number | null;
    growId: string;
    growIdKey: string;
    password: string;
    role: string;
    gems: number;
    level: number;
    xp: number;
    clothing: string;
    inventory: string;
    recentWorlds: string;
    heartMonitors: string;
    banned: boolean;
    bannedUntil: Date | null;
    banReason: string | null;
  }): Promise<PlayerRow> {
    const gameId = user.gameId ?? (await this.ensureGameId(user.id));

    return {
      id: gameId,
      uid: user.id,
      name: user.growIdKey,
      display_name: user.growId,
      password: user.password,
      role: toGameRole(user.role),
      gems: user.gems,
      level: user.level,
      exp: user.xp,
      clothing: JSON.stringify(parseJson(user.clothing, DEFAULT_CLOTHING)),
      inventory: JSON.stringify(parseJson(user.inventory, DEFAULT_INVENTORY)),
      last_visited_worlds: JSON.stringify(parseJson<string[]>(user.recentWorlds, [])),
      heart_monitors: JSON.stringify(parseJson(user.heartMonitors, {})),
      banned: user.banned,
      bannedUntil: user.bannedUntil,
      banReason: user.banReason,
    };
  }

  private readonly select = {
    id: true,
    gameId: true,
    growId: true,
    growIdKey: true,
    password: true,
    role: true,
    gems: true,
    level: true,
    xp: true,
    clothing: true,
    inventory: true,
    recentWorlds: true,
    heartMonitors: true,
    banned: true,
    bannedUntil: true,
    banReason: true,
  } as const;

  /** Finds the player by GrowID (case-insensitive). */
  public async get(name: string): Promise<PlayerRow | undefined> {
    const user = await this.db.user.findUnique({
      where: { growIdKey: name.toLowerCase() },
      select: this.select,
    });
    return user ? await this.toRow(user) : undefined;
  }

  /** Finds the player by the site's cuid - token verification uses this. */
  public async getByCuid(userId: string): Promise<PlayerRow | undefined> {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: this.select });
    return user ? await this.toRow(user) : undefined;
  }

  /** Finds the player by game ID (number). */
  public async getByUID(userID: number): Promise<PlayerRow | undefined> {
    const user = await this.db.user.findUnique({ where: { gameId: userID }, select: this.select });
    return user ? await this.toRow(user) : undefined;
  }

  public async has(name: string): Promise<boolean> {
    const count = await this.db.user.count({ where: { growIdKey: name.toLowerCase() } });
    return count > 0;
  }

  /**
   * Opens a new account.
   *
   * In-game registration is closed: accounts are created on the site, where
   * fields such as email verification, two-step login and plan exist. It is
   * kept anyway to preserve the GrowServer interface.
   */
  public async set(name: string, password: string): Promise<number> {
    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(password, salt);

    const user = await this.db.user.create({
      data: {
        growId: name,
        growIdKey: name.toLowerCase(),
        password: hash,
        inventory: JSON.stringify(DEFAULT_INVENTORY),
        clothing: JSON.stringify(DEFAULT_CLOTHING),
      },
      select: { id: true },
    });

    return await this.ensureGameId(user.id);
  }

  /** Writes the in-game state to the site. The player calls it on every world change. */
  public async save(data: PeerData): Promise<boolean> {
    if (!data.userID) return false;

    try {
      await this.db.user.update({
        where: { gameId: data.userID },
        data: {
          gems: data.gems,
          level: data.level,
          xp: data.exp,
          inventory: JSON.stringify(data.inventory),
          clothing: JSON.stringify(data.clothing),
          recentWorlds: JSON.stringify(data.lastVisitedWorlds ?? []),
          heartMonitors: JSON.stringify(Object.fromEntries(data.heartMonitors ?? new Map())),
          lastWorld: data.world && data.world !== "EXIT" ? data.world : null,
          lastSeen: new Date(),
        },
      });
      return true;
    } catch (e) {
      logger.error(`Player could not be saved (${data.name}):`, e);
      return false;
    }
  }

  /** Writes an offline player's gem balance (`/addgems`). */
  public async setGems(userID: number, gems: number) {
    await this.db.user
      .update({ where: { gameId: userID }, data: { gems } })
      .catch(() => undefined);
  }

  /**
   * Writes an offline player's role (`/giverole`).
   *
   * Game roles are numeric ("1" = developer); on the site the same permission
   * is "DEVELOPER". The translation happens here - otherwise a permission
   * given in the game would not show up in the panel.
   */
  public async setRole(userID: number, gameRole: string) {
    await this.db.user
      .update({ where: { gameId: userID }, data: { role: toSiteRole(gameRole) } })
      .catch(() => undefined);
  }

  /** Updates the online flag when a connection opens/closes. */
  public async setOnline(userID: number, online: boolean) {
    await this.db.user
      .update({ where: { gameId: userID }, data: { online, lastSeen: new Date() } })
      .catch(() => undefined);
  }

  /** Clears online flags left over from before the server started. */
  public async clearStaleOnline(): Promise<number> {
    const res = await this.db.user
      .updateMany({ where: { online: true }, data: { online: false } })
      .catch(() => ({ count: 0 }));
    return res.count;
  }
}
