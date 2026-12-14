import font from "@/lib/game-font.json";

/**
 * Text in the game's own name-tag font (Century Gothic Bold, the client's font_century_gothic_big).
 *
 * The glyphs are the game's, cut into public/fonts/gt-name.png by scripts/extract-game-font.py
 * (metrics in src/lib/game-font.json). Each letter is a mask over `currentColor`, so the role
 * colour and per-letter colours work as on normal text. Sizes are in em (36 font units = 1em):
 * it follows the surrounding font size. Only printable ASCII has glyphs (GrowIDs are letters and
 * digits); anything else is written in the site font.
 */
const U = 36;
const BASELINE = 32;
type Glyph = [x: number, y: number, w: number, h: number, ox: number, oy: number, advance: number];
const GLYPHS = font.glyphs as unknown as Record<string, Glyph>;
const em = (n: number) => `${+(n / U).toFixed(4)}em`;
const MASK_SIZE = `${em(font.width)} ${em(font.height)}`;

export const gameFontCan = (s: string) => /^[\x20-\x7e]*$/.test(s);

export function GameText({
  text,
  colors,
  className = "",
  style,
  title,
}: {
  text: string;
  /** A colour per character (undefined = the text colour). */
  colors?: (string | undefined)[];
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}) {
  if (!gameFontCan(text)) return <span className={className} style={style} title={title}>{text}</span>;
  let x = 0;
  const letters: React.ReactNode[] = [];
  for (let i = 0; i < text.length; i++) {
    const g = GLYPHS[text[i]];
    if (!g) {
      x += font.space;
      continue;
    }
    const [gx, gy, w, h, ox, oy, advance] = g;
    const pos = `${em(-gx)} ${em(-gy)}`;
    letters.push(
      <i
        key={i}
        style={{
          left: em(x + ox), top: em(oy), width: em(w), height: em(h),
          WebkitMaskPosition: pos, maskPosition: pos, WebkitMaskSize: MASK_SIZE, maskSize: MASK_SIZE,
          ...(colors?.[i] ? { backgroundColor: colors[i] } : null),
        }}
      />,
    );
    x += advance;
  }
  return (
    <span className={`gt-text ${className}`} style={{ ...style, width: em(x), verticalAlign: em(BASELINE - U) }} title={title}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>{letters}</span>
    </span>
  );
}
