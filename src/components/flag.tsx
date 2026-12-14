import type { Locale } from "@/i18n/config";

/**
 * Language flag (SVG).
 *
 * Emoji flags are not used because on Windows they are drawn as letters ("TR");
 * each language's flag lives here as a plain vector.
 */
const star = (cx: number, cy: number, r: number) => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.4;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
};

function Shapes({ locale }: { locale: Locale }) {
  switch (locale) {
    case "en":
      return (
        <>
          <rect width="30" height="20" fill="#012169" />
          <path d="M0 0L30 20M30 0L0 20" stroke="#fff" strokeWidth="4" />
          <path d="M0 0L30 20M30 0L0 20" stroke="#C8102E" strokeWidth="1.6" />
          <path d="M15 0V20M0 10H30" stroke="#fff" strokeWidth="6" />
          <path d="M15 0V20M0 10H30" stroke="#C8102E" strokeWidth="3.4" />
        </>
      );
    case "tr":
      return (
        <>
          <rect width="30" height="20" fill="#E30A17" />
          <circle cx="11" cy="10" r="5" fill="#fff" />
          <circle cx="12.3" cy="10" r="4" fill="#E30A17" />
          <polygon points={star(18.2, 10, 2.4)} fill="#fff" />
        </>
      );
    case "id":
      return (
        <>
          <rect width="30" height="10" fill="#CE1126" />
          <rect y="10" width="30" height="10" fill="#fff" />
        </>
      );
    case "es":
      return (
        <>
          <rect width="30" height="20" fill="#AA151B" />
          <rect y="5" width="30" height="10" fill="#F1BF00" />
        </>
      );
    case "pt":
      return (
        <>
          <rect width="30" height="20" fill="#009C3B" />
          <polygon points="15,2.5 27.5,10 15,17.5 2.5,10" fill="#FFDF00" />
          <circle cx="15" cy="10" r="4.2" fill="#002776" />
        </>
      );
    case "fr":
      return (
        <>
          <rect width="10" height="20" fill="#0055A4" />
          <rect x="10" width="10" height="20" fill="#fff" />
          <rect x="20" width="10" height="20" fill="#EF4135" />
        </>
      );
    case "de":
      return (
        <>
          <rect width="30" height="7" fill="#000" />
          <rect y="6.66" width="30" height="7" fill="#DD0000" />
          <rect y="13.33" width="30" height="6.67" fill="#FFCE00" />
        </>
      );
    case "ru":
      return (
        <>
          <rect width="30" height="7" fill="#fff" />
          <rect y="6.66" width="30" height="7" fill="#0039A6" />
          <rect y="13.33" width="30" height="6.67" fill="#D52B1E" />
        </>
      );
    case "ar":
      return (
        <>
          <rect width="30" height="20" fill="#006C35" />
          <rect x="7" y="7" width="16" height="2.2" rx="1" fill="#fff" />
          <rect x="9" y="12.5" width="12" height="1" fill="#fff" />
        </>
      );
    case "zh":
      return (
        <>
          <rect width="30" height="20" fill="#DE2910" />
          <polygon points={star(6, 6, 3)} fill="#FFDE00" />
          <polygon points={star(11, 2.6, 1)} fill="#FFDE00" />
          <polygon points={star(13, 5, 1)} fill="#FFDE00" />
          <polygon points={star(13, 8, 1)} fill="#FFDE00" />
          <polygon points={star(11, 10.4, 1)} fill="#FFDE00" />
        </>
      );
    case "ja":
      return (
        <>
          <rect width="30" height="20" fill="#fff" />
          <circle cx="15" cy="10" r="6" fill="#BC002D" />
        </>
      );
  }
}

/** The game's own pixel flag for each language (public/flags, cut by scripts/extract-flags.py). */
const GAME_FLAG: Record<Locale, string> = { en: "gb", tr: "tr", id: "id", es: "es", pt: "br", fr: "fr", de: "de", ru: "ru", ar: "sa", zh: "cn", ja: "jp" };

export function Flag({ locale, size = 18, className = "" }: { locale: Locale; size?: number; className?: string }) {
  const cc = GAME_FLAG[locale];
  if (cc)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`/flags/${cc}.png`} alt="" aria-hidden width={size} height={Math.round((size * 11) / 16)} className={`shrink-0 [image-rendering:pixelated] ${className}`} />
    );
  return (
    <svg
      width={size}
      height={Math.round((size * 2) / 3)}
      viewBox="0 0 30 20"
      aria-hidden
      className={`shrink-0 rounded-[2px] shadow-[0_0_0_1px_#0005] ${className}`}
    >
      <Shapes locale={locale} />
    </svg>
  );
}
