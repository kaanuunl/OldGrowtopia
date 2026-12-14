/** A GrowID shown to everyone in OldDice's live lists: only part of it ("ki***h"). */
export function maskGrowId(growId: string): string {
  const g = growId.trim();
  if (g.length <= 2) return `${g.slice(0, 1)}*`;
  if (g.length <= 4) return `${g.slice(0, 1)}${"*".repeat(g.length - 2)}${g.slice(-1)}`;
  return `${g.slice(0, 2)}${"*".repeat(Math.min(6, g.length - 3))}${g.slice(-1)}`;
}
