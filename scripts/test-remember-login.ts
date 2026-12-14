/**
 * "Remember me" on several devices - site and game.
 *
 *   npm run test:remember
 *
 * 1. The game's refresh (`/player/growid/validate/checktoken`): the client
 *    sends its block as the URL-encoded line it also posts to the login
 *    screen, not as base64. Reading it as base64 failed every refresh.
 * 2. Refusal reasons are short codes (never the token) for the login trace.
 * 3. Site sessions carry their own id; logging out revokes only that one
 *    (checked on a throwaway SQLite database, never the site's own).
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

const SECRET = "remember-test-secret-0123456789abcdef0123456789";
process.env.AUTH_SECRET = SECRET;

const root = path.resolve(__dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ogt-remember-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "remember.db").replace(/\\/g, "/")}`;

/* eslint-disable @typescript-eslint/no-require-imports */
const { issueGameToken, refreshClientData, GameClientDataError } = require("../src/lib/game-login") as typeof import("../src/lib/game-login");
const { verifyLoginToken, explainLoginToken, tokenClientData, clientInfo, signToken } = require("../game/token") as typeof import("../game/token");
const { verifySessionToken } = require("../src/lib/session-token") as typeof import("../src/lib/session-token");

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

const user = { id: "clremember0001", growId: "Rememberme", role: "PLAYER", sessionVersion: 3 };
// What the client posts to the login screen: one URL-encoded line, keys escaped too
const LINE = "tankIDName%7C%0AtankIDPass%7C%0ArequestedName%7CRememberme%0Agame%5Fversion%7C5%2E59%0AplatformID%7C2";
const PLAIN = decodeURIComponent(LINE);
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const unb64 = (text: string) => Buffer.from(text, "base64").toString("utf8");
const form = (body: string) => ({ fields: Object.fromEntries(new URLSearchParams(body)), body });

async function main() {
  console.log("Game refresh: clientData as the client sends it");
  const token = issueGameToken(user, b64(LINE));
  check("a login token verifies", verifyLoginToken(token, SECRET)?.sessionVersion === 3);

  const encodedOnce = form(`refreshToken=${encodeURIComponent(token)}&clientData=${LINE}`);
  check("block sent as the URL-encoded line is kept as written", unb64(refreshClientData(encodedOnce.fields, encodedOnce.body)) === LINE);
  const encodedTwice = form(new URLSearchParams({ refreshToken: token, clientData: LINE }).toString());
  check("block encoded once more by the form is read one level down", unb64(refreshClientData(encodedTwice.fields, encodedTwice.body)) === LINE);
  const plain = form(new URLSearchParams({ refreshToken: token, clientData: PLAIN }).toString());
  // A form-encoded plain block looks exactly like the client's own line: it is kept encoded, as the login token holds it
  check("plain key|value block is accepted", decodeURIComponent(unb64(refreshClientData(plain.fields, plain.body))) === PLAIN);
  const based = form(new URLSearchParams({ refreshToken: token, clientData: b64(LINE) }).toString());
  check("base64 block passes through", refreshClientData(based.fields, based.body) === b64(LINE));
  const raw64 = form(`refreshToken=${token}&clientData=${b64(LINE)}`);
  check("base64 block without URL encoding ('+' read as space) is repaired", refreshClientData(raw64.fields, raw64.body) === b64(LINE));
  const json = `{"refreshToken":"${token}","clientData":"${LINE}"}`;
  check("JSON body works", unb64(refreshClientData({ refreshToken: token, clientData: LINE }, json)) === LINE);
  check("no block -> empty", refreshClientData({ refreshToken: token }, `refreshToken=${token}`) === "");

  for (const [name, input] of [["URL-encoded line", encodedOnce], ["plain block", plain]] as const) {
    let renewed = "";
    try { renewed = issueGameToken(user, refreshClientData(input.fields, input.body)); } catch (e) { renewed = `error ${String(e)}`; }
    const verified = verifyLoginToken(renewed, SECRET);
    check(`${name}: refresh issues a valid token`, verified?.growId === "Rememberme" && verified.userId === user.id, renewed.slice(0, 40));
    check(`${name}: the client still finds its version in the token`, clientInfo(renewed).game_version === "5.59", JSON.stringify(clientInfo(renewed)).slice(0, 120));
  }

  console.log("\nInjection is still refused");
  const injected = `${PLAIN}\ngrowId|Founder`;
  const evil = form(new URLSearchParams({ refreshToken: token, clientData: injected }).toString());
  let refused = false;
  try { issueGameToken(user, refreshClientData(evil.fields, evil.body)); } catch (e) { refused = e instanceof GameClientDataError && e.injection; }
  check("an account field inside the block is refused as injection", refused);
  const evilLine = form(`refreshToken=${token}&clientData=${LINE}%0AgrowId%7CFounder`);
  refused = false;
  try { issueGameToken(user, refreshClientData(evilLine.fields, evilLine.body)); } catch (e) { refused = e instanceof GameClientDataError && e.injection; }
  check("the same inside the URL-encoded line is refused too", refused);

  console.log("\nFallback to the last login's block");
  const reused = tokenClientData(token);
  check("the block is recovered from the old token", unb64(reused).includes("game%5Fversion%7C5%2E59"), unb64(reused).slice(0, 80));
  check("the recovered block has no account lines", !/(^|\n)(growId|userId|role|at|sessionVersion)\|/.test(unb64(reused)));
  check("a token re-issued from it verifies", verifyLoginToken(issueGameToken(user, reused), SECRET)?.growId === "Rememberme");
  const bare = issueGameToken(user, "");
  check("a token without any block still verifies", verifyLoginToken(bare, SECRET)?.growId === "Rememberme");
  check("an empty block stays empty when recovered", tokenClientData(bare) === "");

  console.log("\nRefusal reasons (codes only)");
  const day = 24 * 60 * 60 * 1000;
  check("ok", explainLoginToken(token, SECRET, Date.now(), 60 * day) === "ok");
  check("empty", explainLoginToken("", SECRET) === "empty");
  check("format", explainLoginToken("not base64!", SECRET) === "format");
  check("no-signature", explainLoginToken(b64("growId|x\nuserId|y"), SECRET) === "no-signature");
  check("signature (wrong secret)", explainLoginToken(token, `${SECRET}x`) === "signature");
  const forged = b64(unb64(token).replace("growId|Rememberme", "growId|Founder"));
  check("signature (altered account)", explainLoginToken(forged, SECRET) === "signature");
  check("expired", explainLoginToken(token, SECRET, Date.now() + 61 * day, 60 * day) === "expired");
  check("future", explainLoginToken(token, SECRET, Date.now() - 5 * 60_000) === "future");
  const payload = `growId|x\nuserId|y\nat|${Date.now()}`;
  check("fields", explainLoginToken(b64(`${payload}\nsig|${signToken(payload, SECRET)}`), SECRET) === "fields");
  check("a 59-day-old token is still refreshed", verifyLoginToken(token, SECRET, Date.now() + 59 * day, 60 * day) !== null);

  console.log("\nSite sessions: one id per login");
  const { signSession } = require("../src/lib/session") as typeof import("../src/lib/session");
  const a = await verifySessionToken(await signSession({ sub: user.id, growId: user.growId, role: "PLAYER", sessionVersion: 3 }, true));
  const b = await verifySessionToken(await signSession({ sub: user.id, growId: user.growId, role: "PLAYER", sessionVersion: 3 }, true));
  check("each login gets its own session id", !!a?.sid && !!b?.sid && a.sid !== b.sid, `${a?.sid} ${b?.sid}`);
  check("the expiry is known (60 days)", !!a?.exp && Math.abs(a.exp * 1000 - Date.now() - 60 * day) < 60_000);

  const { SignJWT } = await import("jose");
  const key = new TextEncoder().encode(SECRET);
  const mint = (extra: Record<string, unknown>) => new SignJWT({ kind: "session", version: 3, growId: user.growId, role: "PLAYER", ...extra })
    .setProtectedHeader({ alg: "HS256" }).setIssuer("oldgrowtopia").setAudience("site-session")
    .setSubject(user.id).setIssuedAt().setExpirationTime("1h").sign(key);
  check("a session from before ids still works", (await verifySessionToken(await mint({})))?.sid === undefined && (await verifySessionToken(await mint({}))) !== null);
  check("a malformed session id is refused", (await verifySessionToken(await mint({ sid: "bad id!" }))) === null);
  check("a non-string session id is refused", (await verifySessionToken(await mint({ sid: 12345 }))) === null);

  console.log("\nLogging out of one device (throwaway database)");
  execFileSync(process.execPath, [path.join(root, "node_modules/prisma/build/index.js"), "db", "push", "--skip-generate"], {
    cwd: root, env: { ...process.env }, stdio: "pipe", windowsHide: true, timeout: 120_000,
  });
  const { revokeSession, isSessionRevoked } = require("../src/lib/session-revocation") as typeof import("../src/lib/session-revocation");
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  try {
    check("a fresh session is not revoked", !(await isSessionRevoked(a!.sid)));
    check("a session without an id is not revoked", !(await isSessionRevoked(undefined)));
    await revokeSession(a!.sid, a!.exp! * 1000);
    check("the logged-out session is refused", await isSessionRevoked(a!.sid));
    check("another device's session stays signed in", !(await isSessionRevoked(b!.sid)));
    await db.appSetting.create({ data: { key: "session.revoked.oldexpiredsession01", value: String(Date.now() - 1000).padStart(15, "0") } });
    await revokeSession(b!.sid, Date.now() - 1);
    check("an already-expired session is not stored", !(await isSessionRevoked(b!.sid)));
    check("expired revocations are pruned", (await db.appSetting.count({ where: { key: "session.revoked.oldexpiredsession01" } })) === 0);
    check("live revocations survive the pruning", await isSessionRevoked(a!.sid));
    check("other settings are untouched", (await db.appSetting.count({ where: { key: { not: { startsWith: "session.revoked." } } } })) === 0);
    check("a malformed id reads as revoked", await isSessionRevoked("../../etc"));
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
