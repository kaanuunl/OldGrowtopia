import { ROLE_META, asRole } from "@/lib/roles";
import { G4G_PASTEL, PARTY_ANIMAL, TITLE, TITLES, visibleTitles } from "@/lib/titles";
import { GameText } from "@/components/game-text";

/**
 * GrowID written in the role colour.
 *
 * Chat, player lists, the profile and the management panel use the SAME
 * component; a player's name looks the same everywhere on the site and in
 * the game.
 *
 * Founder orange, staff purple, everyone else white. Staff names start with
 * `@` as in the game (`ROLE_META.prefix`, a table shared with the game).
 *
 * In-game titles show as TEXT only (see lib/titles): the "Dr." prefix, the " of
 * Legend" suffix and the letter colours. No title icons or badges ("125") on the
 * site (owner, 2026-11-22). The Level 125 Title makes the player's name glow blue
 * as in the game.
 */
export function RoleName({
  growId,
  role,
  size = "sm",
  className = "",
  onLight = false,
  titles = 0,
}: {
  growId: string;
  role: string | null | undefined;
  size?: "xs" | "sm" | "md";
  className?: string;
  /** On a light background (chat): white/light colours stay readable with a dark outline. */
  onLight?: boolean;
  /** Titles displayed in the game (game-db `gameTitles`). */
  titles?: number;
}) {
  const r = asRole(role);
  const meta = ROLE_META[r];
  const text = size === "xs" ? "text-[11px]" : size === "md" ? "text-base" : "text-sm";

  const t = visibleTitles(r, titles);
  const isPlayer = r === "PLAYER";
  const letters = t & TITLE.GROW4GOOD ? G4G_PASTEL : t & TITLE.PARTY_ANIMAL ? PARTY_ANIMAL : null;
  const glow = isPlayer && t & TITLE.MAX_LEVEL; // @note blue, glowing name like in the game

  const base = onLight ? roleTextStyleOnLight(role) : roleTextStyle(role);
  const style: React.CSSProperties = glow ? { ...base, color: "#7fd8ff", textShadow: "0 0 6px #7fd8ffb3, 0 0 1px #0b3b52" } : base;
  const tooltip = [meta.label, ...TITLES.filter((x) => t & x.bit).map((x) => x.label)].join(" · ");

  // Written in the game's own name font (components/game-text); the halo / glow become a drop shadow
  const doctor = t & TITLE.DOCTOR ? "Dr." : "";
  const full = `${doctor}${meta.prefix}${growId}${t & TITLE.LEGEND ? " of Legend" : ""}`;
  const start = doctor.length + meta.prefix.length;
  const colors = Array.from(full, (_, i) =>
    i < doctor.length ? "#ff271d" : letters && i >= start && i < start + growId.length ? letters[(i - start) % letters.length] : undefined,
  );
  const shadow = glow ? "drop-shadow(0 0 3px #7fd8ffb3)" : style.textShadow ? "drop-shadow(0 0 1px #fbf3e4)" : undefined;
  return (
    <GameText
      text={full}
      colors={colors}
      className={`${text} ${glow ? "animate-pulse" : ""} ${className}`}
      style={{ color: style.color, ...(shadow ? { filter: shadow } : null) }}
      title={tooltip}
    />
  );
}

/** The message text takes the writer's role colour too. */
export function roleColor(role: string | null | undefined): string {
  return ROLE_META[asRole(role)].hex;
}

/**
 * Style that makes the role colour READABLE on a dark background.
 *
 * The colour is shared with the game (the founder's orange, staff purple,
 * players white). A dark colour would vanish on the dark site background, so
 * a thin light halo is added around dark colours; the colour never changes.
 */
export function roleTextStyle(role: string | null | undefined): React.CSSProperties {
  const hex = roleColor(role);
  const n = parseInt(hex.slice(1), 16);
  const luminance = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  if (luminance >= 0.35) return { color: hex };
  return {
    color: hex,
    textShadow: "0 0 1px #fbf3e4, 0 0 1px #fbf3e4, 0 0 2px #fbf3e4b3, 0 0 6px #ffe9b040",
  };
}

/**
 * For a light background: the role colour stays the same, LIGHT colours
 * (player white, staff purple) get a dark outline - like the text edge in the
 * game. Dark colours are already readable on a light background.
 */
export function roleTextStyleOnLight(role: string | null | undefined): React.CSSProperties {
  const hex = roleColor(role);
  const n = parseInt(hex.slice(1), 16);
  const luminance = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  // The chat's light brown is mid-bright: only clearly dark colours stand on their own
  if (luminance < 0.33) return { color: hex };
  return {
    color: hex,
    textShadow: "-1px 0 #1f1309, 1px 0 #1f1309, 0 -1px #1f1309, 0 1px #1f1309, 0 0 2px #1f1309",
  };
}
