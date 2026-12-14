/**
 * Notifications are shown in the READER's language.
 *
 *   npm run test:notify
 *
 * Notifications used to be stored as finished Turkish text, so every
 * reader saw Turkish. They now store a dictionary key plus variables;
 * the stored title/body is only a fallback for old rows or unknown keys.
 */
import Module from "node:module";
const originalRequire = Module.prototype.require;
// @ts-ignore - test patch (see scripts/test-game-db.ts)
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate
  return originalRequire.call(this, id, ...rest);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const { localizeNotification } = require("../src/lib/notify") as typeof import("../src/lib/notify");
const { fill, getDictionary } = require("../src/i18n/index") as typeof import("../src/i18n/index");
const { LOCALES } = require("../src/i18n/config") as typeof import("../src/i18n/config");

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  [${ok ? "PASS" : "FAIL"}] ${name}${!ok && detail ? ` -> ${detail}` : ""}`);
}

type Locale = (typeof LOCALES)[number];
function translator(locale: Locale) {
  const dict = getDictionary(locale) as unknown as Record<string, unknown>;
  return {
    x: (path: string, vars?: Record<string, string | number>) => {
      const value = path.split(".").reduce<unknown>((acc, key) => {
        if (acc && typeof acc === "object" && key in acc) return (acc as Record<string, unknown>)[key];
        return undefined;
      }, dict);
      return typeof value === "string" ? fill(value, vars) : path;
    },
  };
}

const row = {
  title: "İlanından satış oldu",
  body: "2 adet satıldı, 6 WL hesabına geçti.",
  key: "saleDone",
  vars: JSON.stringify({ n: 2, wl: 6 }),
};

console.log("Reader's language");
const en = localizeNotification(row, translator("en"));
check("English reader sees English", en.title === "Your listing sold" && en.body === "2 sold, 6 WL added to your account.", JSON.stringify(en));
const tr = localizeNotification(row, translator("tr"));
check("Turkish reader sees Turkish", tr.title === "İlanından satış oldu" && tr.body.includes("6 WL"), JSON.stringify(tr));
const de = localizeNotification(row, translator("de"));
check("Untranslated language falls back to English", de.title === "Your listing sold", JSON.stringify(de));

console.log("\nFallbacks");
const old = localizeNotification({ ...row, key: "", vars: "{}" }, translator("en"));
check("Old row without key keeps stored text", old.title === row.title);
const unknown = localizeNotification({ ...row, key: "doesNotExist" }, translator("en"));
check("Unknown key keeps stored text", unknown.title === row.title && unknown.body === row.body);
const broken = localizeNotification({ ...row, vars: "{not json" }, translator("en"));
check("Broken vars do not crash", typeof broken.title === "string");

console.log("\nEvery key has a title in English");
const notify = (getDictionary("en") as unknown as { notify: Record<string, string> }).notify;
const keys = Object.keys(notify).filter((k) => k.endsWith("Title")).map((k) => k.slice(0, -5));
check("title and body pairs complete", keys.every((k) => `${k}Body` in notify), keys.filter((k) => !(`${k}Body` in notify)).join(","));

console.log(`\nResult: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
