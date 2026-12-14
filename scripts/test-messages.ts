import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { en } from "../src/i18n/dictionaries/en";
import { LOCALES } from "../src/i18n/config";

/**
 * Messages returned by server actions.
 *
 * Actions carry KEYS, not TEXT (`src/lib/messages.ts`); if the key is not in
 * the dictionary, the user sees the raw key on screen. This test verifies
 * that every `msg("...")` call corresponds to a real key and that the
 * messages in the zod schemas are keys too.
 */

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    pass++;
    console.log(`  [PASS] ${name}`);
  } else {
    fail++;
    console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`);
  }
}

const LIB = join(process.cwd(), "src", "lib");
const files = readdirSync(LIB).filter((f) => f.endsWith(".ts"));

/** The `msg("key")` calls found in the code. */
const used = new Map<string, string[]>();
for (const file of files) {
  const source = readFileSync(join(LIB, file), "utf8");
  for (const match of source.matchAll(/\bmsg\(\s*"([A-Za-z0-9_]+)"/g)) {
    const key = match[1];
    used.set(key, [...(used.get(key) ?? []), file]);
  }
}

const known = new Set(Object.keys(en.msg));

console.log(`${known.size} messages in the dictionary, ${used.size} different keys used in the code\n`);

console.log("Every key in use exists in the dictionary");
{
  const unknown = [...used.keys()].filter((k) => !known.has(k));
  check(
    "no unknown keys",
    unknown.length === 0,
    unknown.map((k) => `${k} (${used.get(k)?.join(", ")})`).join(" | "),
  );
}

console.log("\nMessages in the Zod schemas are keys too");
{
  /*
    Since the schemas are defined at module level they cannot call
    `await getT()`; instead they carry keys and are translated at the
    return point. If a plain sentence leaks in here, a Turkish error shows
    up on the German page.
  */
  const suspicious: string[] = [];
  for (const file of files) {
    const source = readFileSync(join(LIB, file), "utf8");
    for (const match of source.matchAll(/(?<!Math)\.(?:min|max|email|regex)\([^)]*?"([^"]{4,})"/g)) { // @note Math.min(..., formData.get("minutes")) is not a schema
      const text = match[1];
      if (!known.has(text)) suspicious.push(`${file}: ${text}`);
    }
  }
  check("schema messages are keys", suspicious.length === 0, suspicious.slice(0, 3).join(" | "));
}

console.log("\nComplete message set in every language");
{
  const dicts: Record<string, unknown> = {};
  for (const locale of LOCALES) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(`../src/i18n/dictionaries/${locale}`) as Record<string, unknown>;
    dicts[locale] = (mod[locale] as { msg?: Record<string, string> })?.msg;
  }

  for (const locale of LOCALES) {
    const msgs = dicts[locale] as Record<string, string> | undefined;
    const missing = [...known].filter((k) => typeof msgs?.[k] !== "string" || !msgs[k].trim());
    check(`${locale}: no missing messages`, missing.length === 0, missing.slice(0, 3).join(", "));
  }
}

console.log("\nMessages are really translated");
{
  for (const locale of LOCALES) {
    if (locale === "en") continue;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(`../src/i18n/dictionaries/${locale}`) as Record<string, unknown>;
    const msgs = (mod[locale] as { msg: Record<string, string> }).msg;
    const translated = [...known].filter((k) => msgs[k] !== en.msg[k as keyof typeof en.msg]);
    const percent = Math.round((translated.length / known.size) * 100);
    check(`${locale}: coverage above 90%`, percent >= 90, `${percent}%`);
  }
}

console.log(`\nResult: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
