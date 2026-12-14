import { TankPacket } from "growtopia.js";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import { World } from "../../core/World";
import logger from "../../logger";

export class AppCheckResponsePack {
  constructor(
    public base: Base,
    public peer: Peer,
    public tank: TankPacket,
    public world: World,
  ) {}

  public async execute() {
    // Client validation
    logger.debug("Running AppCheckResponsePack...");
    if (this.tank.data?.type === 24) {
      logger.debug("Valid APP_CHECK_RESPONSE packet.");
      if (this.peer.isValid()) {
        logger.debug("Connection is valid.");
      } else {
        logger.debug("Invalid connection, closing...");
        this.peer.disconnect();
      }
    } else {
      logger.debug("Invalid APP_CHECK_RESPONSE packet.");
    }
  }
}
