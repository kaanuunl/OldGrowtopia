/**
 * Verifies multilingual support.
 *
 *   npm run test:i18n
 *
 * A new language is not expected to have ALL its texts translated: a missing
 * key falls back to its English counterpart. This test shows that fallback
 * really works and that no language is left with empty/missing text.
 */
import { LOCALES, LOCALE_META, isRtl, matchLocale, isLocale } from "../src/i18n/config";
import { en } from "../src/i18n/dictionaries/en";
import { tr } from "../src/i18n/dictionaries/tr";
import { id } from "../src/i18n/dictionaries/id";
import { es } from "../src/i18n/dictionaries/es";
import { pt } from "../src/i18n/dictionaries/pt";
import { fr } from "../src/i18n/dictionaries/fr";
import { de } from "../src/i18n/dictionaries/de";
import { ru } from "../src/i18n/dictionaries/ru";
import { ar } from "../src/i18n/dictionaries/ar";
import { zh } from "../src/i18n/dictionaries/zh";
import { ja } from "../src/i18n/dictionaries/ja";

/**
 * The dictionaries are taken directly.
 *
 * `@/i18n` reads the cookie and the session, so it loads server-only
 * modules; it cannot be called from a script.
 */
const DICTIONARIES = { en, tr, id, es, pt, fr, de, ru, ar, zh, ja };
const getDictionary = (locale: keyof typeof DICTIONARIES) => DICTIONARIES[locale];

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

/** Flattens all texts of a dictionary into "section.key" form. */
function flatten(dict: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(dict as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[path] = value;
    else if (value && typeof value === "object" && !Array.isArray(value)) {
      Object.assign(out, flatten(value, path));
    }
  }
  return out;
}

function main() {
  const base = flatten(en);
  const baseKeys = Object.keys(base);

  console.log(`Base language: ${baseKeys.length} texts\n`);

  console.log("Complete key set in every language");
  for (const locale of LOCALES) {
    const dict = flatten(getDictionary(locale));
    const missing = baseKeys.filter((k) => !(k in dict));
    check(`${locale}: no missing keys`, missing.length === 0, missing.slice(0, 3).join(", "));
  }

  console.log("\nNo empty texts");
  for (const locale of LOCALES) {
    const dict = flatten(getDictionary(locale));
    const empty = Object.entries(dict).filter(([, v]) => v.trim() === "");
    check(`${locale}: no empty texts`, empty.length === 0, empty.slice(0, 3).map(([k]) => k).join(", "));
  }

  /*
    Coverage threshold.

    It used to be enough to have "at least 40 texts" and languages stayed
    11% translated: pick German and the top bar was German while everything
    else stayed English. The threshold is now 85% - a language cannot be
    added half-finished.

    100% is not expected: proper names like "GrowID", "OldToken", "CPU",
    "World Lock" are written the same in every language; in French so are
    "Total" and "Description".
  */
  console.log("\nTranslation coverage");
  for (const locale of LOCALES) {
    if (locale === "en") continue;
    const dict = flatten(getDictionary(locale));
    const translated = baseKeys.filter((k) => dict[k] !== base[k]);
    const percent = Math.round((translated.length / baseKeys.length) * 100);
    check(
      `${locale}: coverage above 85%`,
      percent >= 85,
      `${percent}% (${translated.length}/${baseKeys.length})`,
    );
  }

  /*
    Placeholders must not get lost in translation.

    `{n}`, `{plan}`, `{growId}` are filled into the text at run time; a
    placeholder dropped during translation shows up on screen as a missing
    number and is hard to notice.
  */
  console.log("\nPlaceholders are preserved");
  const placeholders = (text: string) =>
    (text.match(/\{\w+\}/g) ?? []).sort().join(",");

  for (const locale of LOCALES) {
    if (locale === "en") continue;
    const dict = flatten(getDictionary(locale));
    const broken = baseKeys.filter((k) => placeholders(dict[k]) !== placeholders(base[k]));
    check(
      `${locale}: placeholders are the same`,
      broken.length === 0,
      broken.slice(0, 3).join(", "),
    );
  }

  console.log("\nLanguage info");
  for (const locale of LOCALES) {
    const meta = LOCALE_META[locale];
    check(`${locale}: name and abbreviation exist`, Boolean(meta?.label && meta.short));
  }
  check("Only Arabic is right-to-left", LOCALES.filter(isRtl).join(",") === "ar");

  console.log("\nBrowser language matching");
  check("tr-TR -> tr", matchLocale("tr-TR,tr;q=0.9") === "tr");
  check("ja -> ja", matchLocale("ja") === "ja");
  check("zh-CN -> zh", matchLocale("zh-CN,zh;q=0.9") === "zh");
  check("Unknown language -> en", matchLocale("kl-GL") === "en");
  check("Empty header -> en", matchLocale(null) === "en");

  console.log("\nLanguage code validation");
  check("A valid code is recognized", isLocale("ar") && isLocale("pt"));
  check("An invalid code is rejected", !isLocale("xx") && !isLocale(""));

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
