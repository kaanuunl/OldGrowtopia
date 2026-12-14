/**
 * Icon set.
 *
 * Emoji are NOT used on the site. Every interface icon is here, an SVG drawn
 * on a 24x24 grid with `currentColor`:
 *
 *   - Emoji look different on every operating system and do not align with
 *     the text size; screen readers read their name out loud ("lock emoji").
 *   - A line icon takes the theme colour, stays sharp at every size and
 *     creates no separate network request.
 *
 * The only exception is BRAND images: the OldGrowtopia logo and the OldToken
 * coin live under `public/brand/` as PNG and come through `logo.tsx` -
 * they are not icons, they are the brand itself.
 *
 * Stroke width is 1.6, ends are rounded. The filled form is used only on a
 * single element that needs emphasis.
 */

export type IconName = keyof typeof PATHS;

/** Line icons: the `d` paths are on a 24x24 grid. */
const PATHS = {
  /* --- Navigation and action ----------------------------------- */
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  check: "M4 12.5 9.5 18 20 6.5",
  close: "M6 6l12 12M18 6 6 18",
  chevronDown: "M6 9.5 12 15.5 18 9.5",
  chevronUp: "M6 14.5 12 8.5 18 14.5",
  chevronRight: "M9.5 6 15.5 12 9.5 18",
  chevronLeft: "M14.5 6 8.5 12 14.5 18",
  arrowRight: "M4 12h15M13 6l6 6-6 6",
  arrowLeft: "M20 12H5M11 6l-6 6 6 6",
  arrowUp: "M12 20V5M6 11l6-6 6 6",
  arrowDown: "M12 4v15M6 13l6 6 6-6",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  refresh: "M20 11a8 8 0 1 0-1.6 5.6M20 5v6h-6",
  upload: "M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  trash: "M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M10 11v6M14 11v6",
  menu: "M4 7h16M4 12h16M4 17h16",
  filter: "M4 6h16M7 12h10M10 18h4",
  sort: "M7 4v16M7 20l-3-3M17 20V4M17 4l3 3",

  /* --- Info ----------------------------------------------------- */
  info: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 11v5M12 8h.01",
  warning: "M12 4 3 19h18L12 4ZM12 10v4M12 17h.01",
  question: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM9.6 9.6a2.4 2.4 0 1 1 2.9 2.9v1.3M12 17h.01",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4.4l2.8 1.8",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z",
  eyeOff: "M4 4l16 16M9.9 9.9A2.6 2.6 0 0 0 12 14.6a2.6 2.6 0 0 0 2.1-1.1M6.4 6.6C3.9 8.4 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.2-1M17.3 17.1c2.6-1.8 4.2-5.1 4.2-5.1S18 5.5 12 5.5c-.8 0-1.6.1-2.3.3",

  /* --- Account and community ------------------------------------ */
  player: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.5 20a7.5 7.5 0 0 1 15 0",
  users: "M9 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM2.5 20a6.5 6.5 0 0 1 13 0M16 5.2a3.5 3.5 0 0 1 0 6.6M17.5 14.2A6.5 6.5 0 0 1 21.5 20",
  chat: "M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
  bell: "M6 10a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 14 6 10ZM10.2 19a2 2 0 0 0 3.6 0",
  headset: "M4 14v-2a8 8 0 0 1 16 0v2M4 13h2.5v6H5.5A1.5 1.5 0 0 1 4 17.5V13ZM20 13h-2.5v6h1A1.5 1.5 0 0 0 20 17.5V13Z",
  mail: "M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM3.4 7.2 12 13l8.6-5.8",
  star: "m12 4 2.4 5.1 5.6.7-4.1 3.9 1.1 5.6L12 16.6 6.9 19.3l1.1-5.6-4.1-3.9 5.6-.7L12 4Z",
  shield: "M12 3.5 5 6.2v5.3c0 4.2 2.9 7.4 7 9 4.1-1.6 7-4.8 7-9V6.2L12 3.5Z",
  crown: "M4 17h16M4.5 8l3.5 3.5L12 5.5l4 6L19.5 8 18 17H6L4.5 8Z",

  /* --- Economy -------------------------------------------------- */
  token: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 7.5v9M14.6 9.6c0-1.2-1.2-2.1-2.6-2.1s-2.6.9-2.6 2.1 1.2 1.8 2.6 2.1 2.6.9 2.6 2.1-1.2 2.1-2.6 2.1-2.6-.9-2.6-2.1",
  gem: "M8 3.5h8L21 9l-9 11.5L3 9l5-5.5ZM3 9h18M8 3.5 12 20.5 16 3.5M8 3.5 12 9l4-5.5",
  cart: "M3 5h2.2l2.3 10.4a1 1 0 0 0 1 .8h8.6a1 1 0 0 0 1-.76L20 8H6.2M9.5 20h.01M17 20h.01",
  pack: "M12 3.5 20.5 8v8L12 20.5 3.5 16V8L12 3.5ZM3.5 8 12 12.5 20.5 8M12 12.5V20.5",
  tag: "M4 4h7.2L20 12.8 12.8 20 4 11.2V4ZM8 8h.01",
  chart: "M4 20V9M10 20V4M16 20v-7M22 20H2",
  trend: "M3 16.5 9 10.5l4 4 8-8M15 6.5h6v6",

  /* --- World and game ------------------------------------------- */
  world: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM3.5 12h17M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5S9.6 5.9 12 3.5Z",
  lock: "M6.5 10.5h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7M12 14.5v2.5",
  unlock: "M6.5 10.5h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM8.5 10.5V7.8a3.5 3.5 0 0 1 6.8-1.2M12 14.5v2.5",
  door: "M6 3.5h12v17H6v-17ZM14.5 12h.01M6 20.5h12",
  key: "M15 3.5a5.5 5.5 0 1 1-4.4 8.8L4 18.9V21h3v-2h2v-2h2l1.6-1.6A5.5 5.5 0 0 1 15 3.5ZM16.6 8.4h.01",
  seed: "M12 20.5v-7M12 13.5c0-3.3 2.7-6 6-6 0 3.3-2.7 6-6 6ZM12 15.5c0-2.8-2.2-5-5-5 0 2.8 2.2 5 5 5Z",
  wrench: "M15.6 3.6a5.5 5.5 0 0 0-6.7 7L3.5 16v4.5H8v-2h2v-2h1.4l5.4-5.4a5.5 5.5 0 0 0-1.2-7.5ZM17.5 6.5l2.5-2.5",
  sign: "M12 3.5V21M6 6h9l2.5 2.5L15 11H6V6ZM8 21h8",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM19.6 14.4a1.4 1.4 0 0 0 .3 1.5l.1.1a1.7 1.7 0 1 1-2.4 2.4l-.1-.1a1.4 1.4 0 0 0-2.4 1v.2a1.7 1.7 0 1 1-3.4 0v-.1a1.4 1.4 0 0 0-2.4-1l-.1.1a1.7 1.7 0 1 1-2.4-2.4l.1-.1a1.4 1.4 0 0 0-1-2.4h-.2a1.7 1.7 0 1 1 0-3.4h.1a1.4 1.4 0 0 0 1-2.4l-.1-.1a1.7 1.7 0 1 1 2.4-2.4l.1.1a1.4 1.4 0 0 0 2.4-1v-.2a1.7 1.7 0 1 1 3.4 0v.1a1.4 1.4 0 0 0 2.4 1l.1-.1a1.7 1.7 0 1 1 2.4 2.4l-.1.1a1.4 1.4 0 0 0 1 2.4h.2a1.7 1.7 0 1 1 0 3.4h-.1a1.4 1.4 0 0 0-1.3.9Z",
  footprints: "M7 4.5c1.4 0 2.2 1.2 2.2 3s-.5 3.4-.5 4.6c0 .9-.7 1.4-1.7 1.4s-1.7-.5-1.7-1.4c0-1.2-.5-2.8-.5-4.6s.8-3 2.2-3ZM17 9.5c1.4 0 2.2 1.2 2.2 3s-.5 3.4-.5 4.6c0 .9-.7 1.4-1.7 1.4s-1.7-.5-1.7-1.4c0-1.2-.5-2.8-.5-4.6s.8-3 2.2-3ZM5.3 16.5h3.4M15.3 21.5h3.4",
  target: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1Z",

  /* --- Weather -------------------------------------------------- */
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2.5v2M12 19.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M20 14.2A8.5 8.5 0 0 1 9.8 4 8.5 8.5 0 1 0 20 14.2Z",
  rain: "M7 15.5a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6 1.2A3.6 3.6 0 0 1 17 15.5H7ZM8.5 18l-1 2.5M12 18l-1 2.5M15.5 18l-1 2.5",
  snow: "M7 15.5a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6 1.2A3.6 3.6 0 0 1 17 15.5H7ZM8.5 19h.01M12 20.5h.01M15.5 19h.01",
  sunset: "M12 5.5v4M6.7 11.2 5.3 9.8M17.3 11.2l1.4-1.4M3 15h3.2a5.8 5.8 0 0 1 11.6 0H21M3 19h18",

  /* --- Device and platform -------------------------------------- */
  windows: "M3.5 6.2 10.5 5.2v6.3h-7V6.2ZM12 5l8.5-1.2v7.7H12V5ZM3.5 12.5h7v6.3L3.5 17.8v-5.3ZM12 12.5h8.5v7.7L12 19v-6.5Z",
  apple: "M15.6 12.4c0-2 1.6-2.9 1.7-3-1-1.4-2.4-1.6-2.9-1.6-1.2-.1-2.4.7-3 .7s-1.6-.7-2.6-.7c-1.3 0-2.6.8-3.3 2-1.4 2.4-.4 6 1 8 .7 1 1.5 2.1 2.5 2 1-.1 1.4-.6 2.6-.6s1.5.6 2.6.6 1.7-1 2.4-2c.7-1.1 1-2.2 1-2.3-.1 0-2-.8-2-3.1ZM13.7 6.2c.5-.7.9-1.6.8-2.6-.8 0-1.8.6-2.4 1.3-.5.6-1 1.6-.8 2.5.9.1 1.8-.5 2.4-1.2Z",
  linux: "M12 3.5c2 0 3.2 1.6 3.2 3.8 0 1.3-.3 2 0 2.8.4 1 2.3 2.9 2.3 5.2 0 1-.4 1.8-1 2.3.5 1 .3 2-.6 2.5-1 .6-2.4.1-3-.6h-1.8c-.6.7-2 1.2-3 .6-.9-.5-1.1-1.5-.6-2.5-.6-.5-1-1.3-1-2.3 0-2.3 1.9-4.2 2.3-5.2.3-.8 0-1.5 0-2.8 0-2.2 1.2-3.8 3.2-3.8ZM10.5 8h.01M13.5 8h.01M10.8 10.6c.7.6 1.7.6 2.4 0",
  android: "M5.5 17V11a6.5 6.5 0 0 1 13 0v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1ZM5.5 12.5h13M8 4.5l1.6 2.3M16 4.5l-1.6 2.3M9.5 9.2h.01M14.5 9.2h.01M9 18v2.5M15 18v2.5",
  mobile: "M7.5 3.5h9a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1ZM10.5 17.5h3",
  desktop: "M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM8.5 20h7M12 16v4",
  robot: "M6 8.5h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM12 5v3.5M12 3.5h.01M9 12.5h.01M15 12.5h.01M9.5 15.5h5M2.5 12v3M21.5 12v3",
  rocket: "M12 3.5c3 2 4.5 5.2 4.5 8.5l2 2.4-2.6.9-1.4 3.2-2.5-2-2.5 2-1.4-3.2-2.6-.9 2-2.4c0-3.3 1.5-6.5 4.5-8.5ZM12 10.5h.01",
  bolt: "M13.5 3 5.5 13.5h5L10 21l8.5-10.5h-5L13.5 3Z",
  balloon: "M12 3.5c3 0 5 2.4 5 5.4S15 15.5 12 15.5 7 12 7 8.9 9 3.5 12 3.5ZM12 15.5l-1 1.5h2l-1-1.5ZM11.5 17c0 1.5 1.5 1.5 1.5 3",
  globe: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM3.5 12h17M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5S9.6 5.9 12 3.5Z",
  discord: "M8.6 5.4c-1.7.3-3.1.9-4.3 1.8-1.5 3-2.1 6.1-1.8 9.5 1.6 1.2 3.1 1.9 4.8 2.4l1.1-1.7M15.4 5.4c1.7.3 3.1.9 4.3 1.8 1.5 3 2.1 6.1 1.8 9.5-1.6 1.2-3.1 1.9-4.8 2.4l-1.1-1.7M6.8 16.3c3.5 1.6 6.9 1.6 10.4 0M8.4 7c2.4-.7 4.8-.7 7.2 0M9.4 12.4h.01M14.6 12.4h.01",
  instagram: "M7 3.5h10A3.5 3.5 0 0 1 20.5 7v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5ZM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM17.2 6.8h.01",
  wave: "M6.5 12.5V6.2a1.3 1.3 0 0 1 2.6 0v5M9.1 11V4.8a1.3 1.3 0 0 1 2.6 0V11M11.7 11V5.8a1.3 1.3 0 0 1 2.6 0V11M14.3 11V7.5a1.3 1.3 0 0 1 2.6 0v6c0 3.6-2.3 6.5-5.4 6.5s-5.1-2-5.4-5.3l-.4-3.7a1.2 1.2 0 0 1 2.3-.8l.4 1.3",

  /* --- Document ------------------------------------------------- */
  image: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM8.5 10a1.5 1.5 0 1 0 0-.01M3.5 16.5 9 11l4.5 4.5L16 13l4.5 4.5",
  file: "M6 3.5h7L18 8.5v12H6v-17ZM13 3.5v5h5",
  book: "M5 4.5h6a2.5 2.5 0 0 1 2.5 2.5v13A2 2 0 0 0 12 18.5H5v-14ZM19 4.5h-6a2.5 2.5 0 0 0-2.5 2.5v13a2 2 0 0 1 1.5-1.5h6v-14Z",
} as const;

/** Extra fill pieces for icons that have inner detail. */
const FILLED: Partial<Record<IconName, string>> = {
  star: "m12 4 2.4 5.1 5.6.7-4.1 3.9 1.1 5.6L12 16.6 6.9 19.3l1.1-5.6-4.1-3.9 5.6-.7L12 4Z",
};

/**
 * Icons that stand for a thing are the game's own item sprites (public/nav/i-<name>.png, cut by
 * scripts/extract-nav-icons.py): players know Growtopia by its items. Pure interface marks (plus,
 * close, arrows, menu, the show-password eye) and the brand logos stay as line art.
 */
const SPRITE_ICONS = new Set<string>([
  "search", "upload", "trash", "info", "warning", "question", "clock", "player", "users", "chat", "bell", "headset",
  "mail", "star", "shield", "crown", "token", "pack", "tag", "chart", "trend", "world", "globe", "lock", "unlock",
  "door", "key", "seed", "wrench", "sign", "gear", "footprints", "target", "sun", "moon", "rain", "snow", "sunset",
  "mobile", "desktop", "robot", "rocket", "bolt", "balloon", "wave", "image", "file", "book",
]);
const SPRITE_SRC: Partial<Record<string, string>> = { bell: "/nav/bell.png", cart: "/nav/cart.png", gem: "/currency/gems-purple.png" };

export function Icon({
  name,
  size = 18,
  strokeWidth = 1.6,
  filled = false,
  className = "",
  title,
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  /** Filled form - only on a single element that needs emphasis. */
  filled?: boolean;
  className?: string;
  /** If given, the icon is announced to the screen reader under this name. */
  title?: string;
}) {
  const sprite = SPRITE_SRC[name] ?? (SPRITE_ICONS.has(name) ? `/nav/i-${name}.png` : null);
  if (sprite)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={sprite}
        width={size}
        height={size}
        alt={title ?? ""}
        aria-hidden={title ? undefined : true}
        draggable={false}
        className={`shrink-0 select-none object-contain [image-rendering:pixelated] ${className}`}
      />
    );

  const d = PATHS[name];
  if (!d) return null;

  const fillPath = filled ? (FILLED[name] ?? d) : undefined;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {title && <title>{title}</title>}
      {fillPath && <path d={fillPath} fill="currentColor" stroke="none" />}
      <path d={d} />
    </svg>
  );
}
