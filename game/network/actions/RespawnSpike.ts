import { type NonEmptyObject } from "../../types/tf";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";

export class RespawnSpike {
  constructor(
    public base: Base,
    public peer: Peer,
  ) {}

  public async execute(
    _action: NonEmptyObject<Record<string, string>>,
  ): Promise<void> {
    this.peer.respawn();
  }
}
