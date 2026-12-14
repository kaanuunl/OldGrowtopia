/**
 * Role colours and ranks - SINGLE SOURCE FOR THE GAME AND THE SITE.
 *
 * Rule: the colour in the game is the SAME as on the site. The game is
 * limited to the client's fixed colour table, so the site uses the CLIENT'S
 * COLOUR exactly (`hex` = the colour the client draws for that code).
 *
 *   PLAYER     `w  #ffffff  white
 *   ADMIN      `5  #ebb7ff  purple (the client's `5 tone)
 *   DEVELOPER  `8  #ff9445  orange (asked for 2026-10-31)
 *   FOUNDER    `b  #000000  black (the OldGrowtopia system account, the top rank)
 *
 * Chat palette of the Growtopia client (code -> colour):
 *
 *   `1 #adf4ff light blue   `6 #ffca6f gold       `# #ff8ff3 moderator pink
 *   `2 #49fc00 green        `7 #e6e6e6 grey       `^ #b5ff97 light green
 *   `3 #bfdaff blue         `8 #ff9445 ORANGE     `w #ffffff white
 *   `4 #ff271d red          `9 #ffee7d yellow     `b #000000 BLACK
 *   `5 #ebb7ff purple       `@ #ffcdc9 salmon     `o #fce6ba cream
 *
 * The founder was written with `8 for a while (taken to be "the darkest
 * tone in the palette") and showed up ORANGE in the game; the palette's
 * black is `b. `0 had been tried before - that means "back to default",
 * so the name was not coloured at all.
 *
 * `scripts/test-game.ts` checks that the site colour and the game code stay
 * the same; `server/include/tools/site_role.cpp` in the C++ server uses the
 * same table.
 */

/** Backtick - embedded in source code it breaks template strings. */
const TICK = String.fromCharCode(96);

export type SiteRole = "PLAYER" | "ADMIN" | "DEVELOPER" | "FOUNDER";

/** Numeric role codes of the game (GrowServer `ROLE` constant). */
export const GAME_ROLE = {
  DEVELOPER: "1",
  BASIC: "2",
  SUPPORTER: "3",
} as const;

/**
 * Site role -> colour code and name prefix in the game.
 *
 * `hex` is documentation only: it shows which site colour it corresponds
 * to, and a test verifies the two do not drift apart.
 */
export const ROLE_STYLE: Record<
  SiteRole,
  { color: string; prefix: string; hex: string }
> = {
  PLAYER: { color: "w", prefix: "", hex: "#ffffff" },
  ADMIN: { color: "5", prefix: "@", hex: "#ebb7ff" },
  DEVELOPER: { color: "8", prefix: "@", hex: "#ff9445" },
  FOUNDER: { color: "b", prefix: "@", hex: "#000000" },
};

/** Numeric game code -> site role. */
export function siteRoleOf(gameRole: string): SiteRole {
  if (gameRole === GAME_ROLE.DEVELOPER) return "DEVELOPER";
  if (gameRole === GAME_ROLE.SUPPORTER) return "ADMIN";
  return "PLAYER";
}

/**
 * Name as shown in the game.
 *
 * The name tag, the chat line and the player list all use this; all three
 * end up in the same colour.
 */
export function coloredName(name: string, siteRole: SiteRole): string {
  const style = ROLE_STYLE[siteRole];
  return `${TICK}${style.color}${style.prefix}${name}${TICK}${TICK}`;
}

/**
 * Writes the chat text in the role's colour.
 *
 * The name is already coloured by `coloredName`, but that resets the colour
 * at the end of the name (`` ``); the rest of the message went back to the
 * default colour. So that the founder's line is dark throughout, staff's
 * purple and the player's white, the colour code is also put at the start
 * of the text.
 */
export function coloredMessage(text: string, siteRole: SiteRole): string {
  return `${TICK}${ROLE_STYLE[siteRole].color}${text}`;
}

/**
 * Moderator flags in `OnSpawn`.
 *
 * The client reads the rank from here: `mstate` means moderator, `smstate`
 * senior moderator. As long as both were sent as zero, the founder looked
 * like an ordinary player in the game - the commands worked but the client
 * did not treat them as staff.
 */
export function spawnFlags(siteRole: SiteRole): { mstate: number; smstate: number } {
  if (siteRole === "DEVELOPER" || siteRole === "FOUNDER") return { mstate: 1, smstate: 1 };
  if (siteRole === "ADMIN") return { mstate: 1, smstate: 0 };
  return { mstate: 0, smstate: 0 };
}
