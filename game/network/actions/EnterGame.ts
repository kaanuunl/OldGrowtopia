import { Variant } from "growtopia.js";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import { DialogBuilder } from "../../utils/index";
import type { NonEmptyObject } from "../../types/tf";
import { World } from "../../core/World";
import { tileFrom, tileUpdateMultiple } from "../../world/tiles";
import { HeartMonitorTile } from "../../world/tiles/HeartMonitorTile";
import { worldSelectMenu } from "./worldMenu";
import { drainNotifications } from "../../notify";

/**
 * The player has passed the login screen and arrives at the world select menu.
 *
 * GrowServer shows its own promo banner here
 * (`interface/banner-transparent.rttex`). That file is not on our asset
 * CDN; when the client cannot find it, it draws a broken texture instead.
 * The welcome window therefore consists of text only.
 */
export class EnterGame {
  constructor(
    public base: Base,
    public peer: Peer,
  ) {}

  public async execute(
    _action: NonEmptyObject<Record<string, string>>,
  ): Promise<void> {
    const online = this.base.getPlayersOnline();

    const welcome = new DialogBuilder()
      .defaultColor()
      .addLabelWithIcon("`wOldGrowtopia``", "1366", "big")
      .addSpacer("small")
      .addTextBox("Welcome! This is Growtopia the way it used to be.")
      .addTextBox(
        "Type a world name to build one, drop a `2World Lock`` to claim it. Type `$/help`` for commands.",
      )
      .addSpacer("small")
      .addTextBox("There are `w" + online + "`` players online right now.")
      .addQuickExit()
      .endDialog("gazzette_end", "Close", "OK")
      .str();

    this.peer.send(
      Variant.from(
        "OnRequestWorldSelectMenu",
        worldSelectMenu(this.base, this.peer),
      ),
      Variant.from(
        "OnConsoleMessage",
        `Welcome ${this.peer.data.displayName}\`\` - \`w${online}\`\` players online.`,
      ),
      Variant.from({ delay: 100 }, "OnDialogRequest", welcome),
    );

    await this.deliverNotifications();

    // Heart monitors should show that the owner is online
    this.peer.data.heartMonitors.forEach((indexes, worldName) => {
      const worldData = this.base.cache.worlds.get(worldName);
      if (!worldData || worldData.playerCount === 0) return;

      const world = new World(this.base, worldName);
      const tiles = indexes.map(
        (index) => tileFrom(this.base, world, worldData.blocks[index]) as HeartMonitorTile,
      );

      void tileUpdateMultiple(world, tiles);
    });
  }

  /**
   * Shows what happened on the site, in the game.
   *
   * Both sides use the same `Notification` table: when the founder loads
   * OldToken, a listing is sold or a moderation decision is made, the player
   * sees it in the game as well when they enter. It counts as read, so the
   * same event is not seen again at the bell on the site.
   *
   * Does not throw: a notification is a side task and must not break the
   * login.
   */
  private async deliverNotifications() {
    if (!this.peer.data.userID) return;

    const user = await this.base.database.players.getByUID(this.peer.data.userID);
    if (!user) return;

    const rows = await drainNotifications(this.base.database.db, user.uid).catch(() => []);

    rows.forEach((row, index) => {
      this.peer.send(
        Variant.from(
          { delay: 400 + index * 250 },
          "OnConsoleMessage",
          `\`2[site]\`\` ${row.title}${row.body ? ` - ${row.body}` : ""}`,
        ),
      );
    });
  }
}
