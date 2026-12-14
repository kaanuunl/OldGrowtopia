/** The game's numeric role -> site role (0 PLAYER, 1 ADMIN, 2 DEVELOPER). */
export function gameRoleName(role: number): string {
  if (role >= 3) return "FOUNDER";
  if (role === 2) return "DEVELOPER";
  if (role === 1) return "ADMIN";
  return "PLAYER";
}

/** Guild rank (the game's `social::rank`). */
export const GUILD_RANKS = ["Member", "Elder", "Co-Leader", "Leader"] as const;
