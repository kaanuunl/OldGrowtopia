import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The bot's memory (BOT_STATE_DIR/state.json, the `botdata` volume): the ids
 * of the roles and channels it made, the status message, the last news and
 * events it posted, and the timeouts and bans it applied itself.
 */
export function emptyState() {
  return { roles: {}, channels: {}, statusMessageId: null, rulesMessageId: null, lastNewsId: null, lastEvents: null, eventNames: {}, bans: {}, timeouts: {} };
}

export function loadState(dir) {
  try {
    const data = JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));
    return { ...emptyState(), ...data };
  } catch {
    return emptyState();
  }
}

/** Written to a temporary file first: a crash mid-write never leaves half a file. */
export function saveState(dir, state) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "state.json");
  writeFileSync(file + ".tmp", JSON.stringify(state, null, 2));
  renameSync(file + ".tmp", file);
}
