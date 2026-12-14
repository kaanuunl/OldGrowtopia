/**
 * Mobile compatibility audit.
 *
 *   npm run test:mobile
 *
 * Since browser automation does not run on this machine, we cannot see the
 * pages with our eyes; instead we search the source for patterns that can
 * cause overflow. What gets caught are the most common causes of real
 * mobile bugs:
 *
 *   - a table without an overflow wrapper (causes horizontal scrolling)
 *   - a fixed size wider than the viewport (like w-[900px])
 *   - a touch target under 40 pixels
 *   - an action reachable only by hovering with the mouse
 */
import fs from "node:fs";
import path from "node:path";

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

function walk(dir: string, out: string[] = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (e.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const files = walk("src");
const read = (f: string) => fs.readFileSync(f, "utf8");

/**
 * An unprefixed `opacity-0` hides on every screen; `sm:opacity-0` hides only
 * on wide screens and stays visible on the phone.
 */
const UNPREFIXED_HIDDEN = new RegExp("(^|[^:\\w-])opacity-0(\\s|\"|')");
const UNPREFIXED_HOVER = new RegExp("(^|[^:\\w-])group-hover:opacity-100(\\s|\"|')");

function main() {
  console.log("Tables");
  const withTable = files.filter((f) => read(f).includes("<table"));
  const unwrapped = withTable.filter(
    (f) => !/overflow-x-auto|overflow-auto|overflow-x-scroll/.test(read(f)),
  );
  check(
    "Every table is in a horizontal scroll wrapper",
    unwrapped.length === 0,
    unwrapped.map((f) => path.basename(f)).join(", "),
  );

  console.log("\nFixed sizes");
  const wide: string[] = [];
  for (const f of files) {
    const src = read(f);
    /*
     * `max-w-[610px]` is an UPPER limit; on a narrow screen it shrinks and does
     * not overflow. The leading `\b` was catching it too (the hyphen between
     * "max-" and "w" counts as a boundary), so what comes before is checked.
     */
    for (const m of src.matchAll(/(?<![\w-])(?:w|min-w)-\[(\d+)px\]/g)) {
      // A fixed size wider than 360px overflows the phone; except for scrolled tables
      if (Number(m[1]) > 360 && !src.includes("overflow-x-auto")) {
        wide.push(`${path.basename(f)}:${m[1]}px`);
      }
    }
  }
  check("No fixed size wider than the viewport", wide.length === 0, wide.join(", "));

  console.log("\nTouch targets");
  const css = fs.readFileSync("src/app/globals.css", "utf8");
  check("Icon button is at least 2.5rem wide", /\.gt-icon-btn[^}]*min-width:\s*2\.5rem/s.test(css));
  check("Icon button is at least 2.5rem high", /\.gt-icon-btn[^}]*min-height:\s*2\.5rem/s.test(css));

  console.log("\nFixed panels");
  check("The chat panel is defined", css.includes(".gt-chat-rail {"));
  check(
    "On a narrow screen the chat goes full width",
    /@media \(max-width: 639px\)/.test(css) && /\.gt-chat-rail \{[^}]*width: auto/s.test(css),
  );
  check("There is a game button shrink for narrow screens", /@media \(max-width: 480px\)/.test(css));

  console.log("\nMouse-only access");
  const hoverOnly = files.filter((f) => {
    const src = read(f);
    return UNPREFIXED_HIDDEN.test(src) && UNPREFIXED_HOVER.test(src);
  });
  check(
    "No action stays hidden on touch screens",
    hoverOnly.length === 0,
    hoverOnly.map((f) => path.basename(f)).join(", "),
  );

  console.log("\nDoes the audit itself work");
  /*
   * This check tests the test itself.
   *
   * When the escape sequences were broken the pattern matched nothing and the
   * test said "passed" for nothing; a sample text verifies that the pattern
   * really works.
   */
  check(
    "The pattern catches unprefixed hiding",
    UNPREFIXED_HIDDEN.test('className="shrink-0 opacity-0 transition"'),
  );
  check(
    "The pattern does not catch sm:-prefixed hiding",
    !UNPREFIXED_HIDDEN.test('className="shrink-0 sm:opacity-0 transition"'),
  );

  console.log("\nRoot layout");
  const layout = read("src/app/layout.tsx");
  check("Language and text direction are set", layout.includes("lang={locale}") && layout.includes("dir="));

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
