/** Real login handlers + SQLite: a hash upgrade must never undo a password change. */
import Module from "node:module";
import bcrypt from "bcryptjs";
import { loadEnv } from "./load-env";
import { assertIsolatedTest } from "./assert-isolated-test";

loadEnv();
assertIsolatedTest();

const jar = new Map<string, string>();
const originalRequire = Module.prototype.require;
// Only the Next request context is simulated; hashing and database writes are real.
// @ts-ignore Node's require hook is shared by the integration suites.
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  if (id === "next/headers") return {
    cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
      set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) }),
    headers: async () => new Headers(),
  };
  if (id === "next/cache") return { revalidatePath: () => undefined };
  if (id === "next/navigation") return { redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } };
  // @ts-ignore Delegate to Node.
  return originalRequire.call(this, id, ...rest);
};
const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
const { gamePool } = require("../src/lib/game-db") as typeof import("../src/lib/game-db");
const { loginAction } = require("../src/lib/actions") as typeof import("../src/lib/actions");
const { POST } = require("../src/app/player/growid/login/validate/route") as typeof import("../src/app/player/growid/login/validate/route");
const { readSession } = require("../src/lib/session") as typeof import("../src/lib/session");

let passed = 0, failed = 0;
const ids: string[] = [];
const originalHash = bcrypt.hash;
let duringRehash: (() => Promise<void>) | undefined;
// Deliberately schedule the competing password change after the hash is computed
// and before the login's database write: this reproduces the race deterministically.
bcrypt.hash = (async (plain: string, rounds: number) => {
  const hash = await originalHash(plain, rounds);
  if (duringRehash) {
    const change = duringRehash;
    duringRehash = undefined;
    await change();
  }
  return hash;
}) as typeof bcrypt.hash;

function check(label: string, ok: boolean) {
  console.log(`[${ok ? "PASS" : "FAIL"}] ${label}`);
  ok ? passed++ : failed++;
}

async function main() {
  const password = "RehashBefore123!", replacement = "RehashAfter456!";
  const oldHash = await originalHash(password, 10);
  const replacementHash = await originalHash(replacement, 12);
  for (const channel of ["site", "game"] as const) {
    for (const racing of [false, true]) {
      jar.clear();
      const growId = `Rh${channel[0]}${racing ? 1 : 0}${Date.now().toString(36)}`;
      const user = await db.user.create({ data: { growId, growIdKey: growId.toLowerCase(), password: oldHash } });
      ids.push(user.id);
      if (racing) duringRehash = async () => {
        await db.user.update({ where: { id: user.id }, data: { password: replacementHash, sessionVersion: { increment: 1 } } });
      };
      const form = new FormData();
      form.set("growId", growId); form.set("password", password);
      if (channel === "site") {
        try {
          await loginAction({}, form);
          check(`${channel}: correct password reaches login`, false);
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "REDIRECT:/panel") throw error;
          check(`${channel}: correct password reaches login`, true);
        }
      } else {
        const response = await POST(new Request("http://site:3000/player/growid/login/validate", {
          method: "POST", body: new URLSearchParams({ growId, password }),
        }));
        const result = await response.json();
        check(`${channel}: correct password reaches login`, result.status === "success");
      }
      const stored = await db.user.findUniqueOrThrow({ where: { id: user.id } });
      if (racing) {
        check(`${channel}: concurrent password change wins over rehash`, stored.password === replacementHash);
        check(`${channel}: old password stays invalid`, !(await bcrypt.compare(password, stored.password)));
        check(`${channel}: changed password remains valid`, await bcrypt.compare(replacement, stored.password));
        check(`${channel}: session revocation is preserved`, stored.sessionVersion === user.sessionVersion + 1);
        if (channel === "site") {
          const session = await readSession();
          check("site: racing login cannot acquire the new session version", session?.sessionVersion !== stored.sessionVersion);
        }
      } else {
        check(`${channel}: old hash upgraded to cost 12`, bcrypt.getRounds(stored.password) === 12);
        check(`${channel}: successful upgrade keeps password valid`, await bcrypt.compare(password, stored.password));
        check(`${channel}: upgrade keeps existing sessions valid`, stored.sessionVersion === user.sessionVersion);
      }
    }
  }
}

main().catch((error) => { failed++; console.error(error); }).finally(async () => {
  bcrypt.hash = originalHash;
  duringRehash = undefined;
  if (ids.length) {
    await db.securityOutbox.deleteMany({ where: { userId: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
  }
  await db.$disconnect(); await gamePool().end();
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
});
