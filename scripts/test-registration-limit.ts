/**
 * Registration limit (src/lib/registration.ts).
 *
 *   npm run test:registration
 *
 * Runs on a throwaway SQLite database, never the site's own: the limit and
 * its parsing, system accounts not taking a place, and sign-ups at the same
 * moment never passing the limit.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import Module from "node:module";

const originalRequire = Module.prototype.require;
// @ts-ignore - test patch
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate
  return originalRequire.call(this, id, ...rest);
};

const root = path.resolve(__dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ogt-registration-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "registration.db").replace(/\\/g, "/")}`;

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

async function main() {
  execFileSync(process.execPath, [path.join(root, "node_modules/prisma/build/index.js"), "db", "push", "--skip-generate"], {
    cwd: root, env: { ...process.env }, stdio: "pipe", windowsHide: true, timeout: 120_000,
  });
  /* eslint-disable @typescript-eslint/no-require-imports */
  const reg = require("../src/lib/registration") as typeof import("../src/lib/registration");
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { setSetting } = require("../src/lib/site-settings") as typeof import("../src/lib/site-settings");

  try {
    console.log("Parsing the setting");
    check("unset -> 100", reg.parseRegistrationLimit(null) === 100);
    check("'250' -> 250", reg.parseRegistrationLimit("250") === 250);
    check("'0' closes registration", reg.parseRegistrationLimit("0") === 0);
    check("garbage -> default", reg.parseRegistrationLimit("12abc") === 100 && reg.parseRegistrationLimit("-5") === 100 && reg.parseRegistrationLimit("1e3") === 100);
    check("above the maximum -> default", reg.parseRegistrationLimit("999999") === 100);

    console.log("\nCounting places");
    const make = (name: string, password = "$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotr") =>
      db.user.create({ data: { growId: name, growIdKey: name.toLowerCase(), password } });
    await make("ChatBot", "!");
    for (let i = 0; i < 3; i++) await make(`Player${i}`);
    await setSetting("registration.limit", "5");
    let state = await reg.registrationState();
    check("the chat bot takes no place", state.used === 3, JSON.stringify(state));
    check("2 places left of 5", state.open && state.remaining === 2 && state.limit === 5, JSON.stringify(state));

    console.log("\nSign-ups at the same moment");
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      reg.withRegistrationSlot(() => make(`Racer${i}`))));
    const created = results.filter(Boolean).length;
    check("exactly the 2 free places were filled", created === 2, `created ${created}`);
    state = await reg.registrationState();
    check("the limit was never passed", state.used === 5 && !state.open && state.remaining === 0, JSON.stringify(state));
    check("a full server refuses the next sign-up", (await reg.withRegistrationSlot(() => make("Late"))) === null);

    console.log("\nChanging the limit");
    await setSetting("registration.limit", "0");
    state = await reg.registrationState();
    check("0 closes registration", !state.open && state.limit === 0);
    await setSetting("registration.limit", "7");
    check("raising the limit opens places again", (await reg.registrationState()).remaining === 2);
    let thrown = false;
    try { await reg.withRegistrationSlot(() => make("Player0")); } catch { thrown = true; }
    check("a failed sign-up (taken name) does not block the next one", thrown && (await reg.withRegistrationSlot(() => make("Next"))) !== null);
    await db.user.delete({ where: { growIdKey: "next" } });
    check("deleting an account frees its place", (await reg.registrationState()).remaining === 2);
  } finally {
    await db.$disconnect();
  }
}

main()
  .catch((e) => { fail++; console.log(`  [FAIL] unexpected error -> ${String(e).slice(0, 300)}`); })
  .finally(() => {
    try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* left for the OS temp cleaner */ }
    console.log(`\nResult: ${pass} passed, ${fail} failed`);
    process.exit(fail === 0 ? 0 : 1);
  });
