import { Command } from "../Command";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import { ROLE } from "../../const/index";
import { coloredName, siteRoleOf } from "../../roles";
import { Variant } from "growtopia.js";
import { parseUserTarget } from "../../utils/index";
import type { PlayerRow } from "../../db/Player";

export default class GiveRole extends Command {
  constructor(
    public base: Base,
    public peer: Peer,
    public text: string,
    public args: string[],
  ) {
    super(base, peer, text, args);
    this.opt = {
      command: ["giverole"],
      description:
        "Changes a player's role. Use /username or #id.",
      cooldown:   5,
      ratelimit:  1,
      category:   "`oBasic",
      usage:      "/giverole <target> <flag>",
      example:    ["/giverole /testuser1 0", "/giverole #172 2"],
      permission: [ROLE.DEVELOPER],
    };
  }

  public async execute(): Promise<void> {
    if (this.args.length < 2) {
      this.peer.send(
        Variant.from(
          "OnConsoleMessage",
          "`4Usage: /giverole <target> <flag>`o\n" +
            "Target can be:\n" +
            "  `/username` - Find user by exact username\n" +
            "  `#id` - Find user by user ID\n" +
            "Flags:\n" +
            "  `00` - Basic (default role)\n" +
            "  `01` - Supporter\n" +
            "  `02` - Developer\n" +
            "Example: `/giverole /testuser1 0` or `/giverole #172 2`",
        ),
      );
      return;
    }

    const targetArg = this.args[0];
    const roleFlag = parseInt(this.args[1]);

    // Validate role flag
    if (isNaN(roleFlag) || roleFlag < 0 || roleFlag > 2) {
      this.peer.send(
        Variant.from(
          "OnConsoleMessage",
          "`4Invalid role. Use 0 (player), 1 (admin) or 2 (developer).``",
        ),
      );
      return;
    }

    // Map flag to role
    const roleMap: { [key: number]: string } = {
      0: ROLE.BASIC,
      1: ROLE.SUPPORTER,
      2: ROLE.DEVELOPER,
    };

    const roleNameMap: { [key: number]: string } = {
      0: "Basic",
      1: "Supporter",
      2: "Developer",
    };

    const newRole = roleMap[roleFlag];
    const roleName = roleNameMap[roleFlag];

    // Parse user target
    const parsedTarget = parseUserTarget(targetArg);
    if (!parsedTarget) {
      this.peer.send(
        Variant.from(
          "OnConsoleMessage",
          "`4Invalid target format. Use `/username` or `#id`.``",
        ),
      );
      return;
    }

    let targetPeer: Peer | undefined;
    let targetData: PlayerRow | undefined;

    // Find the target user
    if (parsedTarget.type === "name") {
      // Check if user is online in cache
      const targetPeerData = this.base.cache.peers.find(
        (p) =>
          p.name.toLowerCase() === (parsedTarget.value as string).toLowerCase(),
      );

      if (targetPeerData) {
        targetPeer = new Peer(this.base, targetPeerData.netID);
      } else {
        // If not online, check database
        targetData = await this.base.database.players.get(
          parsedTarget.value as string,
        );
        if (!targetData) {
          this.peer.send(
            Variant.from(
              "OnConsoleMessage",
              "`4User with name `o" + parsedTarget.value + "`4 not found.``",
            ),
          );
          return;
        }
      }
    } else if (parsedTarget.type === "id") {
      // Check if user is online in cache by ID
      const targetPeerData = this.base.cache.peers.find(
        (p) => p.userID === parsedTarget.value,
      );

      if (targetPeerData) {
        targetPeer = new Peer(this.base, targetPeerData.netID);
      } else {
        // If not online, check database by ID
        targetData = await this.base.database.players.getByUID(
          parsedTarget.value as number,
        );
        if (!targetData) {
          this.peer.send(
            Variant.from(
              "OnConsoleMessage",
              "`4User with ID `o" + parsedTarget.value + "`4 not found.``",
            ),
          );
          return;
        }
      }
    }

    // Change role for the target user
    if (targetPeer) {
      // User is online
      const oldRole = targetPeer.data.role;
      targetPeer.data.role = newRole;
      await targetPeer.updateDisplayName();

      const currentWorld = targetPeer.currentWorld();
      if (currentWorld) {
        await currentWorld.every((p) => {
          p.send(
            Variant.from(
              { netID: targetPeer.data.netID },
              "OnNameChanged",
              targetPeer.data.displayName,
            ),
          );
        });
      }

      this.peer.send(
        Variant.from(
          "OnConsoleMessage",
          "`2Successfully changed role of `o" +
            targetPeer.data.name +
            "`2 to `o" +
            roleName +
            "`2.``",
        ),
      );

      targetPeer.send(
        Variant.from(
          "OnConsoleMessage",
          "`2Your role has been changed to `o" +
            roleName +
            "`2 by an administrator!``",
        ),
      );
    } else if (targetData) {
      // User is offline - update database directly
      const oldRole = targetData.role;

      /*
       * Offline player: only the ROLE is written.
       *
       * The display name is not stored in a separate column; it is generated
       * from the GrowID and the role at every login. Had it been stored in two
       * places, one of them would go stale when the role changed.
       */
      await this.base.database.players.setRole(targetData.id, newRole);

      this.peer.send(
        Variant.from(
          "OnConsoleMessage",
          "`2Successfully changed role of `o" +
            targetData.name +
            "`2 to `o" +
            roleName +
            "`2 (offline).``",
        ),
      );
    }
  }

  /**
   * The role colour comes from ONE place.
   *
   * There used to be a separate table here (white / yellow / blue) and it did
   * not match the one in `game/roles.ts`: the name of a player whose role
   * was changed was painted one colour, and another colour once they logged in.
   */
  private getDisplayNameForRole(name: string, role: string): string {
    return coloredName(name, siteRoleOf(role));
  }
}
