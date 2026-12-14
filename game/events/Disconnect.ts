import { Base } from "../core/Base";
import { World } from "../core/World";
import { Peer } from "../core/Peer";
import { tileFrom, tileUpdateMultiple } from "../world/tiles";
import { HeartMonitorTile } from "../world/tiles/HeartMonitorTile";
import logger from "../logger";

/**
 * Connection closed.
 *
 * GrowServer's original version only deleted the cache entry here: the
 * player's inventory, gems and level vanished without being written to
 * disk, the player counter of the world they were in did not drop, and the
 * "online" flag on the site stayed on. All three are closed here.
 */
export class DisconnectListener {
  constructor(public base: Base) {
    logger.info('Listening for the ENet "disconnect" event');
  }

  public run(netID: number): void {
    const data = this.base.cache.peers.get(netID);

    if (!data) {
      logger.info(`connection closed: netID ${netID} (not logged in)`);
      return;
    }

    // Heart monitors should show "offline"
    if (data.heartMonitors) {
      data.heartMonitors.forEach((indexes, worldName) => {
        const worldData = this.base.cache.worlds.get(worldName);
        if (!worldData || worldData.playerCount === 0) return;

        const world = new World(this.base, worldName);
        /*
         * The saved index can fall outside the world: the world may have been
         * shrunk or the record may be old. `blocks[index]` then comes back
         * undefined and the tile constructor blows up - since the disconnect
         * handler runs synchronously from the ENet loop, this error affected the
         * whole server. Invalid indexes are skipped silently.
         */
        const tiles = indexes
          .filter((index) => worldData.blocks[index])
          .map((index) => tileFrom(this.base, world, worldData.blocks[index]) as HeartMonitorTile);

        if (tiles.length) void tileUpdateMultiple(world, tiles);
      });
    }

    const peer = new Peer(this.base, netID);

    // Leave the world: if the counter does not drop, the world looks "full" forever
    if (data.world && data.world !== "EXIT") {
      try {
        peer.leaveWorld();
      } catch (e) {
        logger.debug(`could not leave world (${data.name}):`, e);
      }
    }

    logger.info(`disconnected: ${data.name || "?"} (netID ${netID})`);
    this.base.cache.peers.delete(netID);

    // Save and online flag - the connection is already closed, the error does not matter
    void (async () => {
      await this.base.database.players.save(data).catch(() => undefined);
      if (data.userID) {
        await this.base.database.players.setOnline(data.userID, false);
      }
    })();
  }
}
