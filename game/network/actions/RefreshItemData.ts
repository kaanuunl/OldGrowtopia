import { Variant, TankPacket } from "growtopia.js";
import { deflateSync } from "zlib";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TankTypes } from "../../const/index";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import type { NonEmptyObject } from "../../types/tf";
import logger from "../../logger";

/**
 * The client asks for the item database.
 *
 * The client compares the hash in the login packet with its own `items.dat`
 * file; on a mismatch it sends this request and downloads the file from us.
 *
 * MACOS WANTS A SEPARATE FILE
 *
 * A fix that came with GrowServer v3.2.0: the macOS client (platformID
 * "2") expects a different `items.dat`; when the normal file is sent, the
 * item data comes out corrupt. We do NOT have that file; if it exists it is
 * used, otherwise the normal file is sent and a warning is logged once - if
 * items look broken for a Mac player, the reason is written here.
 */

/** The warning is written once per platform, not on every request. */
let macWarned = false;

export class RefreshItemData {
  constructor(
    public base: Base,
    public peer: Peer,
  ) {}

  /**
   * The file to send to the macOS client.
   *
   * If `data/items-osx.dat` is put there it is used automatically; no code
   * change is needed.
   */
  private macItemsDat(): Buffer | null {
    const path = join(process.cwd(), "data", "items-osx.dat");
    if (!existsSync(path)) return null;

    try {
      return readFileSync(path);
    } catch (e) {
      logger.warn("items-osx.dat could not be read:", e);
      return null;
    }
  }

  public async execute(
    _action: NonEmptyObject<Record<string, string>>,
  ): Promise<void> {
    const isMac = this.peer.data.platformID === "2";
    let content = this.base.items.content;

    if (isMac) {
      const mac = this.macItemsDat();
      if (mac) {
        content = mac;
      } else if (!macWarned) {
        macWarned = true;
        logger.warn(
          "macOS client connected but data/items-osx.dat is missing - sending the normal items.dat, item data may look corrupt",
        );
      }
    }

    logger.info(
      `sending item database -> netID ${this.peer.data.netID} (${content.length} bytes${isMac ? ", macOS" : ""})`,
    );

    this.peer.send(
      Variant.from("OnConsoleMessage", "One moment, updating item data..."),
      TankPacket.from({
        type: TankTypes.SEND_ITEM_DATABASE_DATA,
        info: content.length,
        data: () => deflateSync(content),
      }),
    );
  }
}
