import Image from "next/image";
import { Icon, type IconName } from "@/components/icon";
import { TokenIcon } from "@/components/logo";

/**
 * Icons for game concepts.
 *
 * Most come from the line set in `components/icon.tsx`. Item PNGs were dropped
 * for general use: pixel art was not recognisable at 16 pixels, ignored the
 * theme colour and cost a request per icon.
 *
 * The four currencies are the exception. Players know World Lock, Diamond Lock,
 * Blue Gem Lock and Gems by their in-game look; the line icons (one padlock in
 * three colours, a generic gem) were easy to confuse. They use the game's own
 * sprites, cut from its texture sheets by `scripts/extract-currency-icons.mjs`.
 */

/** Game concept -> the game's own sprite. */
const SPRITE = {
  worldLock: "/currency/world-lock.png",
  diamondLock: "/currency/diamond-lock.png",
  blueGemLock: "/currency/blue-gem-lock.png",
  gems: "/currency/gems-purple.png", // @note a new name, so a browser holding the old blue gems.png fetches the purple one
} as const;

/** Game concept -> line icon. */
const MAP = {
  world: "world",
  shield: "shield",
  sign: "sign",
  cart: "cart",
  pack: "pack",
  star: "star",
  chat: "chat",
  bell: "bell",
  headset: "headset",
  oldToken: "token",
  player: "player",
  gear: "gear",
  door: "door",
  key: "key",
  seed: "seed",
  wrench: "wrench",
} satisfies Record<string, IconName>;

export type GtIconName = keyof typeof MAP | keyof typeof SPRITE;

const SIZES = { sm: 16, md: 20, lg: 26, xl: 38 } as const;

/** Line icons that carry their own colour; the rest take the colour of their text. */
const TINT: Partial<Record<GtIconName, string>> = {
  oldToken: "text-gold-400",
  star: "text-gold-400",
};

export function GtIcon({
  name,
  size = "md",
  className = "",
}: {
  name: GtIconName;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  /*
   * OldToken is NOT a line icon.
   *
   * The token has its own image and shows at a glance what the site currency
   * is; reducing it to a neutral circle would erase the brand mark.
   */
  if (name === "oldToken") {
    return <TokenIcon size={SIZES[size]} className={className} />;
  }

  if (name in SPRITE) {
    const px = SIZES[size];
    return (
      <Image
        src={SPRITE[name as keyof typeof SPRITE]}
        alt=""
        width={px}
        height={px}
        aria-hidden
        unoptimized
        className={`shrink-0 select-none ${className}`}
        style={{ width: px, height: px }}
      />
    );
  }

  const icon = MAP[name as keyof typeof MAP];
  if (!icon) return null;

  return (
    <Icon
      name={icon}
      size={SIZES[size]}
      filled={name === "star"}
      className={`${TINT[name] ?? ""} ${className}`}
    />
  );
}
