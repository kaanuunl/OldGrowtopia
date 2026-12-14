/**
 * Item marker.
 *
 * An item that has a game sprite (`public/items/<slug>.png`, ~1 KB each) is
 * shown as that sprite in a dark inventory slot - players recognise items by
 * their in-game look, not by a name. The seed only fills `image` when the
 * file exists, and only local `/items/` paths are rendered.
 *
 * An item without a sprite gets a colour tone derived from its name and an
 * abbreviation, so lists never look empty:
 *
 *   - Since the tone is generated from the name, the same item comes out in
 *     the same colour everywhere - the eye learns to recognise it.
 *   - Sprites load lazily with a fixed size, so long lists neither jump nor
 *     download what is off screen.
 */
export type IconItem = {
  name: string;
  image?: string | null;
  color?: string | null;
  glyph?: string | null;
};

const SIZES = {
  sm: "item-mark item-mark-sm",
  md: "item-mark",
  lg: "item-mark item-mark-lg",
  xl: "item-mark item-mark-lg",
} as const;

/** Slot size in pixels (matches `.item-mark*` in globals.css). */
const PX = { sm: 34, md: 40, lg: 60, xl: 60 } as const;

/**
 * Produces a stable colour tone from a name.
 *
 * The same name always gives the same tone; if it were random, the item's
 * colour would change on every page refresh.
 */
function hueOf(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) % 360;
  }
  return hash;
}

/** Abbreviation: the first two initials, otherwise the first two characters of the name. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

/** Only the game's own sprites under /items/ and pictures staff uploaded on OldPricer - never an arbitrary address. */
function spriteOf(item: IconItem): string | null {
  const src = item.image ?? "";
  return /^\/items\/([a-z0-9-]+|id\/\d+)\.png$/.test(src) || /^\/api\/item-image\/\d+\?v=\d+$/.test(src) ? src : null;
}

export function ItemIcon({
  item,
  size = "md",
  className = "",
}: {
  item: IconItem;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const sprite = spriteOf(item);

  if (sprite) {
    const px = Math.round(PX[size] * 0.78);
    return (
      <span className={`${SIZES[size]} item-mark-sprite ${className}`} title={item.name} aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sprite} alt="" width={px} height={px} loading="lazy" decoding="async" draggable={false} />
      </span>
    );
  }

  return (
    <span
      className={`${SIZES[size]} ${className}`}
      style={{ "--mark-hue": hueOf(item.name) } as React.CSSProperties}
      title={item.name}
      aria-hidden
    >
      {(item.glyph || initials(item.name)).slice(0, 3)}
    </span>
  );
}
