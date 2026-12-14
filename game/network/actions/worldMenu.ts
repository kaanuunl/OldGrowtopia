import type { Base } from "../../core/Base";
import type { Peer } from "../../core/Peer";

/**
 * World select menu.
 *
 * In the original source this text was copied in two separate places (on
 * entering and on leaving a world); the two could drift apart. It now lives
 * in one place.
 *
 * Format as the client expects:
 *   add_heading|Title|
 *   add_floater|WORLD|playerCount|scale|color
 */

/** Suggested starter worlds - so a new player does not stare at an empty screen. */
const STARTER_WORLDS = ["START", "OLDGROWTOPIA", "TRADE"];

const COLOR_STARTER = 3529161471;
const COLOR_RECENT = 3417414143;

export function worldSelectMenu(base: Base, peer: Peer): string {
  const lines: string[] = [];

  lines.push("add_heading|Popular Worlds|");

  for (const name of STARTER_WORLDS) {
    const count = base.cache.worlds.get(name)?.playerCount ?? 0;
    lines.push(`add_floater|${name}|${count}|0.5|${COLOR_STARTER}`);
  }

  // Worlds with players in them, from most to least crowded
  const busiest = Array.from(base.cache.worlds.values())
    .filter((w) => (w.playerCount ?? 0) > 0 && !STARTER_WORLDS.includes(w.name))
    .sort((a, b) => (b.playerCount ?? 0) - (a.playerCount ?? 0))
    .slice(0, 6);

  for (const world of busiest) {
    lines.push(`add_floater|${world.name}|${world.playerCount ?? 0}|0.5|${COLOR_STARTER}`);
  }

  const recent = peer.data.lastVisitedWorlds ?? [];
  if (recent.length) {
    lines.push("add_heading|Recently Visited<CR>|");

    // Newest on top: `manageArray` adds the newest at the END
    for (const name of [...recent].reverse()) {
      const count = base.cache.worlds.get(name)?.playerCount ?? 0;
      lines.push(`add_floater|${name}|${count}|0.5|${COLOR_RECENT}`);
    }
  }

  return lines.join("\n");
}
