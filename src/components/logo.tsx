import Image from "next/image";
import Link from "next/link";
import { num } from "@/lib/format";

/**
 * Brand logo.
 *
 * The game's own logo (`public/brand/logo.png`) is used. Its background was
 * made transparent with `scripts/prepare-brand.mjs` - the source file had no
 * alpha channel and looked like a black rectangle on the dark green background.
 *
 * `next/image` takes care of scaling and format conversion: from the 1282-pixel
 * source it serves WebP at whatever size is needed everywhere.
 */
export function Logo({
  height = 34,
  href = "/panel",
  priority = false,
}: {
  height?: number;
  href?: string | null;
  /** true in the top bar and on the login screen: the logo is one of the first things painted. */
  priority?: boolean;
}) {
  // Source ratio 1282x550 (logo-640.png has the same ratio, 640x275)
  const width = Math.round(height * (1282 / 550));

  const img = (
    <Image
      src="/brand/logo-640.png"
      alt="OldGrowtopia"
      width={width}
      height={height}
      priority={priority}
      className="select-none"
      style={{ height, width: "auto" }}
    />
  );

  if (!href) return <span className="inline-flex items-center">{img}</span>;

  return (
    <Link href={href} className="inline-flex items-center transition hover:opacity-90">
      {img}
    </Link>
  );
}

/**
 * The OldToken coin. 1 OldToken = 5 EUR.
 *
 * Because it is pixel art it uses `image-rendering: pixelated`: it stays
 * sharp at in-between sizes without blurring.
 */
export function TokenIcon({ size = 18, className = "" }: { size?: number; className?: string }) {
  /*
    OldToken's OWN image at every size (public/brand/oldtoken*.png). /brand/ is
    served `immutable` for a year, so a new image needs a new file name (-v2: 23 Oct 2026).

    For a while there was a hand-drawn SVG coin; in the top bar and the menu it
    looked like a brown blotch instead of the real coin. The 64-pixel version at
    small sizes and the 128-pixel version at large sizes are scaled smoothly
    (not nearest neighbour) - pixels are not dropped, the coin stays readable.
  */
  return (
    <Image
      src={size <= 32 ? "/brand/oldtoken-v2-64.png" : "/brand/oldtoken-v2-128.png"}
      alt=""
      width={size}
      height={size}
      aria-hidden
      unoptimized
      className={`shrink-0 select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

/** Coin + number display like "12 OT". */
export function TokenAmount({
  amount,
  size = 16,
  className = "",
  suffix = "OT",
}: {
  amount: number;
  size?: number;
  className?: string;
  suffix?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono font-bold ${className}`}>
      <TokenIcon size={size} />
      {num(amount)}
      {suffix && <span className="text-[0.8em] font-semibold opacity-70">{suffix}</span>}
    </span>
  );
}
