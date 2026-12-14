/**
 * Text with the game's colour codes ("`2green`` text") drawn in the site's
 * palette: the same words and the same emphasis as in the game, in colours
 * that sit on the site's background.
 */
const COLOURS: Record<string, string> = {
  w: "var(--color-ink-100)",
  o: "var(--color-ink-300)",
  "1": "var(--color-gt-blue-light)",
  "2": "var(--color-grass-400)",
  "3": "var(--color-gem-400)",
  "4": "var(--color-lava-400)",
  "5": "var(--color-mythic-400)",
  "6": "var(--color-gold-400)",
  "8": "#ff9445",
  "9": "var(--color-gold-300)",
  b: "var(--color-ink-400)",
};

export function GtText({ text }: { text: string }) {
  const parts: { colour?: string; text: string }[] = [];
  let colour: string | undefined;
  let buf = "";
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "`" && i + 1 < text.length) {
      if (buf) parts.push({ colour, text: buf });
      buf = "";
      const code = text[++i];
      colour = code === "`" ? undefined : COLOURS[code];
      continue;
    }
    buf += text[i];
  }
  if (buf) parts.push({ colour, text: buf });
  return (
    <>
      {parts.map((p, i) => (p.colour ? <span key={i} style={{ color: p.colour }}>{p.text}</span> : <span key={i}>{p.text}</span>))}
    </>
  );
}
