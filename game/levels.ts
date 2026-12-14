/**
 * Level curve - the SINGLE source for the game and the site.
 *
 * The game server (`core/Peer.ts` -> `addXp`) and the panel must show the
 * same numbers: if the game says "300 XP left to level 12", the panel has
 * to say so too. Had the formula been written separately in two places,
 * the two would inevitably have drifted apart.
 *
 * IMPORTANT - meaning of the `xp` field:
 * In the GrowServer model `exp` is NOT total experience but the experience
 * WITHIN THE CURRENT LEVEL; it resets on level-up. `User.xp` in the
 * database is stored with the same meaning, next to `User.level`.
 */

/** Upper limit - XP stops accumulating after this level. */
export const MAX_LEVEL = 125;

/** XP needed for the next level. Exactly the same as GrowServer. */
export function requiredXpFor(level: number): number {
  return 50 * (level * level + 2);
}

/** Level/XP summary for the progress bar the panel draws. */
export function progressIn(
  level: number,
  xpIntoLevel: number,
): { level: number; into: number; needed: number; percent: number } {
  const safeLevel = Number.isFinite(level) && level > 0 ? Math.floor(level) : 1;

  if (safeLevel >= MAX_LEVEL) {
    return { level: MAX_LEVEL, into: 0, needed: 0, percent: 100 };
  }

  const needed = requiredXpFor(safeLevel);
  const into = Math.max(0, Math.min(Math.floor(xpIntoLevel) || 0, needed));

  return {
    level: safeLevel,
    into,
    needed,
    percent: needed > 0 ? Math.min(Math.round((into / needed) * 100), 100) : 0,
  };
}

/** Short text: "Level 12 - 340/7250 XP" (in-game text is English) */
export function levelLabel(level: number, xpIntoLevel: number): string {
  const p = progressIn(level, xpIntoLevel);
  if (p.level >= MAX_LEVEL) return `Level ${MAX_LEVEL} (max)`;
  return `Level ${p.level} - ${p.into}/${p.needed} XP`;
}
