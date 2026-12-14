import { type NonEmptyObject } from "../../types/tf";
import { Base } from "../../core/Base";
import { Peer } from "../../core/Peer";
import logger from "../../logger";
export class GazzetteEnd {
  constructor(
    public base: Base,
    public peer: Peer,
    public action: NonEmptyObject<Record<string, string>>,
  ) {}

  public async execute(): Promise<void> {
    logger.info("Gazette closed");
  }
}
