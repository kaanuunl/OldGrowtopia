import { type NonEmptyObject } from "../../types/tf";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import { Variant } from "growtopia.js";
import { ROLE } from "../../const/index";

export class FindItemEnd {
  constructor(
    public base: Base,
    public peer: Peer,
    public action: NonEmptyObject<{
      dialog_name: string;
      buttonClicked: string;
    }>,
  ) {}

  public async execute(): Promise<void> {
    if (!this.action.dialog_name || !this.action.buttonClicked) return;
    /*
      FOUNDER ONLY. This dialog reply can be sent directly without typing
      /find, so the role is checked here too - otherwise any player could
      spawn 200 of any item.
    */
    if (this.peer.data?.role !== ROLE.DEVELOPER) return;
    const itemID = parseInt(this.action.buttonClicked);
    if (!Number.isInteger(itemID) || !this.base.items.metadata.items.get(itemID)) return;

    const inventory = this.peer.data?.inventory;
    if (!inventory) return;
    const existing = inventory.items.find((i) => i.id === itemID);
    if (existing) existing.amount = 200;
    else inventory.items.push({ id: itemID, amount: 200 });
    this.peer.send(
      Variant.from(
        "OnConsoleMessage",
        `Added \`6${this.base.items.metadata.items.get(Number(itemID))?.name}\`\` to your inventory.`,
      ),
    );
    this.peer.inventory();
    this.peer.saveToCache();
  }
}
