import { Variant } from "growtopia.js";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import { type NonEmptyObject } from "../../types/tf";

export class JoinRequest {
  constructor(
    public base: Base,
    public peer: Peer,
  ) {}

  public async execute(
    action: NonEmptyObject<Record<string, string>>,
  ): Promise<void> {
    const worldName = action.name || "";
    if (worldName.length <= 0) {
      this.peer.send(
        Variant.from("OnFailedToEnterWorld", 1),
        Variant.from("OnConsoleMessage", "The world name can't be `9empty``."),
      );
      return;
    }
    if (worldName.match(/\W+|_|EXIT/gi)) {
      this.peer.send(
        Variant.from("OnFailedToEnterWorld", 1),
        Variant.from(
          "OnConsoleMessage",
          "That world name has invalid characters.",
        ),
      );
      return;
    }

    setTimeout(() => {
      this.peer.enterWorld(worldName.toUpperCase());
    }, 200);
  }
}
