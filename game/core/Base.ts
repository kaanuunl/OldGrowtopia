import { Client } from "growtopia.js";
import { join } from "path";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { ItemsDat, type ItemsDatMeta } from "grow-items";

import { Collection, RTTEX } from "../utils/index";
import { ConnectListener } from "../events/Connect";
import { DisconnectListener } from "../events/Disconnect";
import { RawListener } from "../events/Raw";
import type { Cache, CDNContent, ItemsData, ItemsInfo } from "../types/index";
import { Database } from "../db/index";
import { preparePrisma } from "../db/prisma";
import { Peer } from "./Peer";
import { World } from "./World";
import config from "../config";
import logger from "../logger";

/** Repository root - the game runs from under `game/`. */
const ROOT = join(process.cwd());

/**
 * Core of the game server.
 *
 * GrowServer's original `Base` class reached out to the network on
 * startup: it asked for the current CDN version, downloaded items.dat, and
 * fetched mkcert and a ready-made web UI. None of that is here -
 *
 *   - `data/items.dat` ships with the repository
 *   - TLS lives under `certs/` and is served by `proxy/tls.mjs`
 *   - the web UI is the Next.js app in the same repository anyway
 *
 * So startup does not depend on the network: it comes up without
 * internet too.
 */
export class Base {
  public server: Client;
  public items: ItemsData;
  public config = config;
  public cdn: CDNContent;
  public cache: Cache;
  public database: Database;

  /** Heartbeat timer - this is how the site knows the game server is up. */
  private heartbeat?: NodeJS.Timeout;
  /** Regular autosave. */
  private autosave?: NodeJS.Timeout;

  constructor() {
    this.server = new Client({
      enet: {
        ip: "0.0.0.0",
        port: config.web.port,
        useNewServerPacket: true,
      },
    });

    this.cdn = {
      version: "",
      uri: config.web.cdnPath,
      itemsDatName: "items.dat",
    };

    this.items = {
      content: Buffer.alloc(0),
      hash: "",
      metadata: {} as ItemsDatMeta,
      wiki: [] as ItemsInfo[],
    };

    this.cache = {
      peers: new Collection(),
      worlds: new Collection(),
      cooldown: new Collection(),
    };

    this.database = new Database();
  }

  public async start() {
    try {
      logger.info("Starting OldGrowtopia game server");

      // The port check is NOT here but in `server.ts`, before `new Base()`:
      // the ENet socket is bound in the constructor, so a check here saw our own
      // socket as "in use" and stopped the server on every start.
      const port = config.web.port;

      await preparePrisma();

      const cleared = await this.database.players.clearStaleOnline();
      if (cleared) logger.info(`${cleared} stuck online flags cleared`);

      await this.loadItems();

      this.server.listen();
      logger.info(`ENet listening - UDP ${port}`);
      logger.info(`Address announced to the client: ${config.web.address}:${port}`);
      logger.info(`Asset CDN: ${config.web.cdnHost}/${config.web.cdnPath}`);

      this.loadEvents();
      this.startHeartbeat();
      this.startAutosave();
    } catch (err) {
      logger.error("Server failed to start:", err);
      process.exit(1);
    }
  }

  private loadEvents() {
    const connect = new ConnectListener(this);
    const disconnect = new DisconnectListener(this);
    const raw = new RawListener(this);

    /*
     * Errors must NOT escape the ENet callbacks.
     *
     * These three handlers are called SYNCHRONOUSLY from the native ENet
     * service loop. An error thrown from inside unwinds the loop's own stack;
     * the `uncaughtException` hook in `game/server.ts` keeps the process
     * alive but ENet no longer processes packets - the server looks up from
     * the outside and no player can get in. This is not a choice between
     * hiding an ENet error and kicking everyone out because of it: the error
     * is written to the log in full, only the loop stays alive.
     *
     * Example sources: `chunk.readInt32LE()` on a malformed/short packet
     * (`events/Raw.ts`), the `tileFrom` dereference at disconnect time
     * (`events/Disconnect.ts`) - both can be triggered by external data.
     */
    const guard = (name: string, run: () => void) => {
      try {
        run();
      } catch (err) {
        logger.error(`ENet "${name}" handler threw an error:`, err);
      }
    };

    this.server.on("connect", (netID) => guard("connect", () => connect.run(netID)));
    this.server.on("disconnect", (netID) => guard("disconnect", () => disconnect.run(netID)));
    this.server.on("raw", (netID, channelID, data) =>
      guard("raw", () => raw.run(netID, channelID, data)),
    );

    void this.registerCommandAliases();
  }

  private async registerCommandAliases() {
    try {
      const { registerAliases } = await import("../command/cmds/index");
      await registerAliases();
      logger.info("Command aliases loaded");
    } catch (e) {
      logger.error("Command aliases could not be loaded:", e);
    }
  }

  /**
   * Reads items.dat and computes its hash.
   *
   * The client compares the hash in the login packet with its own file:
   * on a mismatch it sends `refresh_item_data` and downloads the file from
   * us. If the hash is computed wrong, the client either sees no items at
   * all or needlessly downloads the 5 MB file on every login.
   */
  private async loadItems() {
    const datPath = join(ROOT, "data", "items.dat");

    if (!existsSync(datPath)) {
      throw new Error(
        `data/items.dat not found. The server cannot start without the item database (${datPath})`,
      );
    }

    const raw = await readFile(datPath);
    const itemsDat = new ItemsDat(Array.from(raw));
    await itemsDat.decode();
    await itemsDat.encode();

    const content = Buffer.from(itemsDat.buffer.data);
    const hash = RTTEX.hash(content);

    this.items.content = content;
    this.items.hash = `${hash}`;
    this.items.metadata = itemsDat.meta;
    this.items.wiki = await this.loadItemsInfo(itemsDat.meta);

    logger.info(
      `items.dat loaded: ${itemsDat.meta.items?.size ?? 0} items, hash ${hash}`,
    );
  }

  /**
   * Loads the item descriptions.
   *
   * GrowServer reads this from `items_info_new.json`, which it scraped from
   * the wiki; that file is not in the repository. Here the same information
   * lives in `prisma/items.generated.json` (collected while generating the
   * catalog) - so the `/info` window does not stay empty.
   *
   * Splice recipes exist in no source; splicing a seed without a recipe says
   * "these seeds do not splice" instead of silently producing a wrong result.
   */
  private async loadItemsInfo(meta: ItemsDatMeta): Promise<ItemsInfo[]> {
    const infoPath = join(ROOT, "prisma", "items.generated.json");
    const descriptions = new Map<number, string>();

    if (existsSync(infoPath)) {
      try {
        const parsed = JSON.parse(await readFile(infoPath, "utf8")) as Array<{
          itemId?: number;
          description?: string;
        }>;
        for (const row of parsed) {
          if (typeof row.itemId === "number" && row.description) {
            descriptions.set(row.itemId, row.description);
          }
        }
      } catch (e) {
        logger.warn("items.generated.json could not be read, descriptions will be empty:", e);
      }
    }

    const out: ItemsInfo[] = [];
    for (const [, item] of meta.items ?? new Map()) {
      if (typeof item.id !== "number") continue;
      out.push({
        id: item.id,
        name: item.name ?? "",
        desc: descriptions.get(item.id) ?? "",
        playMods: [],
      });
    }

    logger.info(`${out.length} item infos ready (${descriptions.size} with descriptions)`);
    return out;
  }

  /**
   * Heartbeat.
   *
   * The site is a separate process; it has no other way to know whether the
   * game server is up. It updates a single row at regular intervals and the
   * status page looks at how fresh the beat is - it does not make up an
   * "online" label, it measures.
   */
  private startHeartbeat() {
    const beat = async () => {
      const players = this.getPlayersOnline([]);
      const worlds = this.cache.worlds.size;
      await this.database.db.gameHeartbeat
        .upsert({
          where: { id: 1 },
          create: { id: 1, beatAt: new Date(), players, worlds, running: true },
          update: { beatAt: new Date(), players, worlds, running: true },
        })
        .catch(() => undefined);
    };

    void beat();
    this.heartbeat = setInterval(() => void beat(), 15_000);
  }

  /**
   * Autosave.
   *
   * If the process crashes, the worlds in memory are lost. Writing to disk
   * every five minutes means that, in the worst case, five minutes of
   * building are lost.
   */
  private startAutosave() {
    this.autosave = setInterval(() => void this.saveAll(false), 5 * 60_000);
  }

  /**
   * Number of PLAYERS currently in the game.
   *
   * `cache.peers` fills as soon as an ENet connection opens
   * (`events/Connect.ts`), before any login. Counting all of them treated
   * every connection that waits on the loading screen, drops halfway or
   * merely probes the port as a "player": both the count on the world menu
   * and the heartbeat on the site's status page came out larger than the
   * truth. The sign of being logged in is `userID`; it is 0 until the token
   * is verified.
   */
  public getPlayersOnline(ignoredNetIDs: number[] = []): number {
    let count = 0;
    this.cache.peers.forEach((peer, netID) => {
      if (ignoredNetIDs.includes(netID)) return;
      if (!peer.userID) return;
      count++;
    });
    return count;
  }

  public async saveAll(disconnectAll = false): Promise<boolean> {
    logger.info(`Saving ${this.cache.peers.size} players, ${this.cache.worlds.size} worlds`);
    const worlds = await this.saveWorlds();
    const players = await this.savePlayers(disconnectAll);
    return worlds && players;
  }

  public async saveWorlds(): Promise<boolean> {
    try {
      let saved = 0;
      for (const [, data] of this.cache.worlds) {
        if (typeof data.name !== "string" || !data.name.length) continue;
        const world = new World(this, data.name);
        await world.saveToDatabase().catch((e) => logger.error(e));
        saved++;
      }
      logger.info(`${saved} worlds saved`);
      return true;
    } catch (err) {
      logger.error("Worlds could not be saved:", err);
      return false;
    }
  }

  public async savePlayers(disconnectAll: boolean): Promise<boolean> {
    try {
      let saved = 0;
      for (const [, data] of this.cache.peers) {
        const player = new Peer(this, data.netID);
        await player.saveToDatabase();
        if (disconnectAll) player.disconnect("now");
        saved++;
      }
      logger.info(`${saved} players saved`);
      return true;
    } catch (err) {
      logger.error("Players could not be saved:", err);
      return false;
    }
  }

  public async shutdown() {
    logger.info("Shutting down...");
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.autosave) clearInterval(this.autosave);

    await this.saveAll(true);

    await this.database.db.gameHeartbeat
      .upsert({
        where: { id: 1 },
        create: { id: 1, beatAt: new Date(), players: 0, worlds: 0, running: false },
        update: { beatAt: new Date(), players: 0, worlds: 0, running: false },
      })
      .catch(() => undefined);

    await this.database.close();
    process.exit(0);
  }
}
