import { TextPacket } from "growtopia.js";
import { Base } from "../core/Base";
import { Peer } from "../core/Peer";
import logger from "../logger";

/**
 * New ENet connection.
 *
 * Replies to the client with an empty "hello" packet (type 1); the client
 * then sends its login details.
 */
export class ConnectListener {
  constructor(public base: Base) {
    logger.info('Listening for the ENet "connect" event');
  }

  public run(netID: number): void {
    const peer = new Peer(this.base, netID);
    const addr = peer.native;

    logger.info(`connected: netID ${netID} (${addr?.ip ?? "?"}:${addr?.port ?? "?"})`);
    this.base.cache.peers.set(netID, peer.data);

    peer.send(TextPacket.from(0x1));
  }
}
