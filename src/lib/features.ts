/**
 * Website features that are built but not open to players yet.
 *
 * OLDDICE_PUBLIC: OldDice (the chance games at /panel/games) stays in the code but is off the
 * website while this is false: the side menu leaves it out, the page answers 404, every game
 * action refuses (src/lib/games.ts gamesEnabled) and the update notes skip its lines
 * (src/lib/updates.ts). Rounds already started and the World Lock Bank keep working.
 * Set it to true to bring OldDice back exactly as it was.
 */
export const OLDDICE_PUBLIC = false;
