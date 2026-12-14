import { TankPacket } from "growtopia.js";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import { World } from "../../core/World";
import { TankTypes } from "../../const/index";

/**
 * The client's "are you alive?" probe.
 *
 * The real client probes at regular intervals whether the connection is
 * open - especially BEFORE ENTERING A WORLD, while waiting on the loading
 * screen. If three probes go unanswered it cuts the connection itself and
 * the player thinks "the server went down".
 *
 * GrowServer's tank table had no such type; the probes were dropped as an
 * unknown packet. The reply does NOT depend on any condition: it returns
 * immediately, without waiting for a world, the player state or a login -
 * the whole point of the probe is "can you receive a packet and answer?".
 *
 * Format as the client expects: the same send time is reflected back (in
 * the `netID` field), so the client can measure the round-trip time itself.
 */
export class Ping {
  constructor(
    public base: Base,
    public peer: Peer,
    public tank: TankPacket,
    public world: World,
  ) {}

  public async execute() {
    this.peer.send(
      TankPacket.from({
        type: TankTypes.PING_REPLY,
        netID: this.tank.data?.netID ?? 0,
        state: this.tank.data?.state ?? 0,
      }),
    );
  }
}
