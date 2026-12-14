import { Command } from "../Command";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import { ROLE } from "../../const/index";
import { Variant } from "growtopia.js";

export default class SaveServer extends Command {
  constructor(
    public base: Base,
    public peer: Peer,
    public text: string,
    public args: string[],
  ) {
    super(base, peer, text, args);
    this.opt = {
      command:     ["saveserver", "save"],
      description: "Saves the server to the database",
      cooldown:    5,
      ratelimit:   1,
      category:    "`bDev",
      usage:       "/saveserver",
      example:     ["/saveserver"],
      permission:  [ROLE.DEVELOPER],
    };
  }

  public async execute(): Promise<void> {
    this.peer.send(
      Variant.from("On%Message", "Saving all worlds and players..."),
    );

    // Use the existing base instance instead of creating a new one
    await this.base.saveAll(false);

    this.peer.send(
      Variant.from(
        "OnConsoleMessage",
        "All worlds and players have been saved.",
      ),
    );
  }
}
