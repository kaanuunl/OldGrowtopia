/**
 * TITLES - the same table as the game (server/include/tools/site_role.hpp `title::`).
 *
 * The game (the Growtopia client) draws titles in four ways; the site
 * imitates the same look:
 *   - name : a part of the name ("Dr." prefix, " of Legend" suffix)
 *   - flag : a badge next to the name (Level 125, Content Creator / TikTok tick...)
 *   - icon : the picture of the title item on both sides of the name (render 0)
 *            or on its left (render 1) - the in-game TitleIconID
 *   - color: a name coloured letter by letter (Grow4Good pastel, Party Animal)
 *
 * The bits are the same as the game's `peer.titles` column; the site reads this value
 * from the game database (see game-db `gameTitles`), so a title unlocked in
 * the game shows on the site too.
 */
export const TITLE = {
  LEGEND: 1 << 0,
  DOCTOR: 1 << 1,
  MENTOR: 1 << 2,
  GROW4GOOD: 1 << 3,
  MAX_LEVEL: 1 << 4,
  THANKSGIVING: 1 << 6,
  CC_BADGE: 1 << 7,
  TT_BADGE: 1 << 8,
  MASTER: 1 << 9,
  DONOR: 1 << 10,
  EUPHORIA: 1 << 11,
  OLD_TIMER: 1 << 12,
  PARTY_ANIMAL: 1 << 13,
  ROYAL_GOLD: 1 << 14,
  ROYAL_SILVER: 1 << 15,
  ROYAL_BRONZE: 1 << 16,
  AWARD_WINNING: 1 << 17,
  ROYAL_WINTER: 1 << 18,
  PBL_ORGANIZER: 1 << 19,
  PBL_MODERATOR: 1 << 20,
  /** The player has saved the Title menu at least once (Level 125 is on by default). */
  CONFIGURED: 1 << 30,
} as const;

export type TitleKind = "name" | "flag" | "icon" | "color";

export type TitleMeta = {
  bit: number;
  label: string;
  kind: TitleKind;
  /** icon: id of the title item (the in-game TitleIconID). */
  icon?: number;
  /** icon: 0 on both sides of the name, 1 on its left. */
  render?: 0 | 1;
  /** icon: the item's texture in the game (items.dat) - the site icon is drawn from here. */
  tex?: { textureFile: string; textureX: number; textureY: number };
  /** flag: badge text and colour. */
  badge?: string;
  color?: string;
};

/** In the game's order (the single-icon / single-colour rule follows this order). */
export const TITLES: TitleMeta[] = [
  { bit: TITLE.LEGEND, label: "Legendary Title", kind: "name" },
  { bit: TITLE.MAX_LEVEL, label: "Level 125 Title", kind: "flag", badge: "125", color: "#7fd8ff" },
  { bit: TITLE.DOCTOR, label: "Dr. Title", kind: "flag" },
  { bit: TITLE.MENTOR, label: "Mentor Title", kind: "icon", icon: 9472, render: 1, tex: { textureFile: "tiles_page14.rttex", textureX: 27, textureY: 18 } },
  { bit: TITLE.GROW4GOOD, label: "Grow4Good Title", kind: "color", badge: "G4G", color: "#b5ff97" },
  { bit: TITLE.CC_BADGE, label: "Content Creator Badge", kind: "flag", badge: "✓", color: "#19b9ff" },
  { bit: TITLE.TT_BADGE, label: "TikTok Creator Badge", kind: "flag", badge: "TikTok ✓", color: "#ff2d6f" },
  { bit: TITLE.THANKSGIVING, label: "Thanksgiving Title", kind: "icon", icon: 10320, render: 0, tex: { textureFile: "tiles_page15.rttex", textureX: 12, textureY: 1 } },
  { bit: TITLE.OLD_TIMER, label: "10-Year Anniversary Title", kind: "icon", icon: 4370, render: 0, tex: { textureFile: "tiles_page7.rttex", textureX: 8, textureY: 6 } },
  { bit: TITLE.PARTY_ANIMAL, label: "Party Animal Title", kind: "color" },
  { bit: TITLE.ROYAL_GOLD, label: "Gold Grow Royal of the Month Title", kind: "icon", icon: 14408, render: 0, tex: { textureFile: "tiles_page16.rttex", textureX: 0, textureY: 25 } },
  { bit: TITLE.ROYAL_SILVER, label: "Silver Grow Royal of the Month Title", kind: "icon", icon: 14410, render: 0, tex: { textureFile: "tiles_page16.rttex", textureX: 1, textureY: 25 } },
  { bit: TITLE.ROYAL_BRONZE, label: "Bronze Grow Royal of the Month Title", kind: "icon", icon: 14412, render: 0, tex: { textureFile: "tiles_page16.rttex", textureX: 2, textureY: 25 } },
  { bit: TITLE.AWARD_WINNING, label: "Award-Winning Title", kind: "icon", icon: 15114, render: 0, tex: { textureFile: "tiles_page16.rttex", textureX: 27, textureY: 11 } },
  { bit: TITLE.ROYAL_WINTER, label: "Royal Winter Title", kind: "icon", icon: 15856, render: 0, tex: { textureFile: "tiles_page17.rttex", textureX: 23, textureY: 14 } },
  { bit: TITLE.PBL_ORGANIZER, label: "Pet Battle League Organizer", kind: "icon", icon: 15478, render: 1, tex: { textureFile: "tiles_page17.rttex", textureX: 31, textureY: 5 } },
  { bit: TITLE.PBL_MODERATOR, label: "Pet Battle League Moderator", kind: "icon", icon: 15480, render: 1, tex: { textureFile: "tiles_page17.rttex", textureX: 30, textureY: 5 } },
  { bit: TITLE.MASTER, label: "Master Title", kind: "flag", badge: "Master", color: "#ebb7ff" },
  { bit: TITLE.DONOR, label: "Donor Title", kind: "flag", badge: "Donor", color: "#19b9ff" },
  { bit: TITLE.EUPHORIA, label: "Euphoria Title", kind: "flag", badge: "Euphoria", color: "#ffdff1" },
];

/** Items that have a title icon and their textures - /api/title-icon draws only these. */
export const TITLE_ICONS = new Map(TITLES.filter((t) => t.icon && t.tex).map((t) => [t.icon as number, t.tex!]));

const ALL_BITS = TITLES.reduce((acc, t) => acc | t.bit, 0);

/**
 * The same computation as the game's `effective_titles`: staff (game role >= 1)
 * have all titles, players get the Level 125 Title at level 125.
 * If the Level 125 menu was never saved it is on by default. Only a single icon
 * and a single letter colour at a time (the first one that is on in the list).
 */
export function effectiveTitles(raw: number, level: number, gameRole: number): number {
  let t = raw & ~TITLE.CONFIGURED;
  if (!(raw & TITLE.CONFIGURED) && level >= 125) t |= TITLE.MAX_LEVEL;
  t &= gameRole >= 1 ? ALL_BITS : level >= 125 ? TITLE.MAX_LEVEL : 0;
  let icon = false;
  let color = false;
  for (const e of TITLES) {
    if (!(t & e.bit)) continue;
    if (e.kind === "icon") {
      if (icon) t &= ~e.bit;
      icon = true;
    }
    if (e.kind === "color") {
      if (color) t &= ~e.bit;
      color = true;
    }
  }
  return t;
}

/** If the role on the site is player, only Level 125 shows (titles taken from authority must not remain). */
export function visibleTitles(role: string | null | undefined, titles: number | null | undefined): number {
  const t = Number(titles ?? 0);
  return role === "ADMIN" || role === "DEVELOPER" || role === "FOUNDER" ? t : t & TITLE.MAX_LEVEL;
}

/** Letter colours in the game (the site's counterpart of the Growtopia colour codes). */
export const G4G_PASTEL = ["#d1fff9", "#ffcdc9", "#fffcc5", "#b5ff97", "#feebff", "#ffdff1", "#bfdaff"];
export const PARTY_ANIMAL = ["#ebb7ff", "#ffee7d", "#49fc00"];
