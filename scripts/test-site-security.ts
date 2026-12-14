/** Isolated integration coverage: real application actions + SQLite/MariaDB, simulated Next request cookies. */
import { loadEnv } from "./load-env";
import Module from "node:module";
import { assertIsolatedTest } from "./assert-isolated-test";
loadEnv();
assertIsolatedTest();

const jar = new Map<string, string>();
const cookieOptions = new Map<string, { maxAge?: number }>();
const store = {
  get: (name: string) => jar.has(name) ? { name, value: jar.get(name)! } : undefined,
  set: (name: string, value: string, options: { maxAge?: number } = {}) => { jar.set(name, value); cookieOptions.set(name, options); },
  delete: (name: string) => { jar.delete(name); },
};
const originalRequire = Module.prototype.require;
// Only framework request context is simulated. All authorization, business logic and database writes are real.
// @ts-ignore Node's internal require hook is used by the existing integration suites too.
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  if (id === "next/headers") return { cookies: async () => store, headers: async () => new Headers({ "x-forwarded-for": "192.0.2.199" }) };
  if (id === "next/cache") return { revalidatePath: () => undefined };
  if (id === "next/navigation") return { redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } };
  // @ts-ignore Forward to Node.
  return originalRequire.call(this, id, ...rest);
};
const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
const sessions = require("../src/lib/session") as typeof import("../src/lib/session");
const auth = require("../src/lib/auth") as typeof import("../src/lib/auth");
const actions = require("../src/lib/actions") as typeof import("../src/lib/actions");
const admin = require("../src/lib/admin-actions") as typeof import("../src/lib/admin-actions");
const chat = require("../src/lib/chat-actions") as typeof import("../src/lib/chat-actions");
const settings = require("../src/lib/settings-actions") as typeof import("../src/lib/settings-actions");
const signals = require("../src/lib/security-signals") as typeof import("../src/lib/security-signals");
const events = require("../src/lib/security-events") as typeof import("../src/lib/security-events");
const { gamePool } = require("../src/lib/game-db") as typeof import("../src/lib/game-db");
const { encrypt } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
const { updateSecurityRule } = require("../src/lib/security-rules") as typeof import("../src/lib/security-rules");
const { decodeJwt } = require("jose") as typeof import("jose");
const pool = gamePool();
const BASE = process.env.SMOKE_BASE ?? process.env.SITE_URL!;
const ids: string[] = [];
let passed = 0;
let failed = 0;
function check(label: string, condition: boolean) { console.log(`[${condition ? "PASS" : "FAIL"}] ${label}`); condition ? passed++ : failed++; }
function form(values: Record<string, string>) { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.set(key, value); return data; }
async function redirects(fn: () => Promise<unknown>, location: string) {
  try { await fn(); return false; } catch (error) { if (error instanceof Error && error.message === `REDIRECT:${location}`) return true; throw error; }
}
async function loginAs(userId: string) {
  jar.clear();
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  await sessions.createSession({ sub: user.id, growId: user.growId, role: user.role, sessionVersion: user.sessionVersion });
  return user;
}
async function fixture(prefix: string, role = "PLAYER") {
  const growId = `${prefix}${Date.now().toString(36)}`;
  const user = await db.user.create({ data: { growId, growIdKey: growId.toLowerCase(), role, password: await auth.hashPassword("SecurityTest123!"), email: encrypt(`${growId}@example.invalid`) } });
  ids.push(user.id);
  await pool.execute("INSERT INTO peer(growid,site_user_id,role) VALUES(?,?,?)", [user.growId, user.id, role === "PLAYER" ? 0 : role === "ADMIN" ? 1 : 2]);
  return user;
}
async function main() {
  await events.securityRules();
  const [policyRows] = await pool.query("SELECT * FROM security_control WHERE id=1");
  const policy = (policyRows as Record<string, number>[])[0];
  const [ruleRows] = await pool.query("SELECT kind,mode FROM security_rules WHERE kind LIKE 'SITE_%'");
  const savedRules = ruleRows as { kind: string; mode: string }[];
  const savedSettings = await db.appSetting.findMany({ where: { key: { startsWith: "security." } } });
  try {
    await pool.execute("UPDATE security_control SET enabled=1,auto_ban=1,threshold=3,window_seconds=60,ban_seconds=3600 WHERE id=1");
    await pool.execute("UPDATE security_rules SET mode='review' WHERE kind LIKE 'SITE_%'");
    const user = await fixture("Sec");
    const founder = await fixture("SecDev", "DEVELOPER");
    const staff = await fixture("SecAdm", "ADMIN");
    const other = await fixture("SecAlt");
    jar.clear();
    for (let i = 0; i < 4; i++) await signals.reportTampering(user, "SITE_INVALID_REQUEST", `ordinary validation ${i}`);
    check("invalid form values never count", await db.securityOutbox.count({ where: { userId: user.id, highConfidence: true } }) === 0);
    check("review signals never ban", !(await signals.evaluateAutoBan(user)));
    check("invalid-request rule cannot be enforced", await updateSecurityRule(pool, founder, { kind: "SITE_INVALID_REQUEST", mode: "enforce", previousMode: "review", reason: "Integration test" }) === "invalid");
    check("staff cannot change founder rules", await updateSecurityRule(pool, staff, { kind: "SITE_GAME_TOKEN_INJECTION", mode: "enforce", previousMode: "review", reason: "Integration test" }) === "forbidden");
    await signals.reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "review mode injection");
    check("review mode is not high confidence", await db.securityOutbox.count({ where: { userId: user.id, highConfidence: true } }) === 0);
    check("founder switches review to enforce", await updateSecurityRule(pool, founder, { kind: "SITE_GAME_TOKEN_INJECTION", mode: "enforce", previousMode: "review", reason: "Integration test" }) === "saved");
    await signals.reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "injection one");
    await signals.reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "injection one");
    check("network retry counts once", await db.securityOutbox.count({ where: { userId: user.id, highConfidence: true } }) === 1);
    check("below threshold remains unbanned", !(await db.user.findUniqueOrThrow({ where: { id: user.id } })).banned);
    await db.securityOutbox.updateMany({ where: { userId: user.id, highConfidence: true }, data: { createdAt: new Date(Date.now() - 120_000) } });
    await signals.reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "injection two");
    await signals.reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "injection three");
    check("old evidence outside window is excluded", !(await db.user.findUniqueOrThrow({ where: { id: user.id } })).banned);
    await signals.reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "injection four");
    const banned = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    check("threshold bans site and revokes sessions", banned.banned && banned.sessionVersion === user.sessionVersion + 1);
    check("auto-ban audit is critical", await db.securityOutbox.count({ where: { userId: user.id, kind: "AUTO_BAN", critical: true } }) === 1);
    check("durable game ban is applied", await db.moderationOutbox.count({ where: { userId: user.id, action: "AUTO_BAN", sentAt: { not: null } } }) === 1);
    const [gameBan] = await pool.query("SELECT banned_until FROM peer WHERE site_user_id=?", [user.id]);
    check("MariaDB account is banned", Number((gameBan as { banned_until: number }[])[0].banned_until) > Date.now() / 1000);
    for (const protectedUser of [staff, founder]) {
      for (let i = 0; i < 3; i++) await signals.reportTampering(protectedUser, "SITE_GAME_TOKEN_INJECTION", `staff injection ${i}`);
      check(`${protectedUser.role} is immune`, !(await db.user.findUniqueOrThrow({ where: { id: protectedUser.id } })).banned);
    }
    await loginAs(founder.id);
    await admin.unbanUserAction({}, form({ id: user.id }));
    const [gameUnban] = await pool.query("SELECT banned_until FROM peer WHERE site_user_id=?", [user.id]);
    check("founder unban clears site and game", !(await db.user.findUniqueOrThrow({ where: { id: user.id } })).banned && Number((gameUnban as { banned_until: number }[])[0].banned_until) === 0);
    check("unban records critical evidence reset", await db.securityOutbox.count({ where: { userId: user.id, kind: "BAN_LIFTED", critical: true } }) === 1 && !(await signals.evaluateAutoBan(user)));
    await updateSecurityRule(pool, founder, { kind: "SITE_GAME_TOKEN_INJECTION", mode: "off", previousMode: "enforce", reason: "Integration test" });
    const beforeOff = await db.securityOutbox.count({ where: { userId: user.id } });
    await signals.reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "disabled rule");
    check("off takes effect without restart", await db.securityOutbox.count({ where: { userId: user.id } }) === beforeOff);
    await pool.execute("UPDATE security_rules SET mode='enforce' WHERE kind IN ('SITE_FOREIGN_RESOURCE','SITE_PRIVILEGE_ESCALATION')");
    await sessions.createSession({ sub: user.id, growId: user.growId, role: user.role, sessionVersion: banned.sessionVersion });
    await signals.reportForeign(user, "stale tab", "founder's resource", founder.id);
    await signals.reportEscalation(user, "stale staff button", "staff");
    const stale = await db.securityOutbox.findMany({ where: { userId: user.id, kind: { in: ["SITE_FOREIGN_RESOURCE", "SITE_PRIVILEGE_ESCALATION"] } } });
    check("account switch stale pages remain review only", stale.length === 2 && stale.every((event) => !event.highConfidence));

    await loginAs(other.id);
    const oldToken = jar.get("ogt_session")!;
    const shortClaims = decodeJwt(oldToken);
    check("short session lasts twelve hours", shortClaims.exp! - shortClaims.iat! === 43200);
    check("logout completes", await redirects(() => actions.logoutAction(), "/"));
    jar.set("ogt_session", oldToken);
    check("logout invalidates other sessions", await auth.getCurrentUser() === null);
    check("requireUser rejects revoked session", await redirects(() => auth.requireUser(), "/login"));
    jar.clear();
    check("password login succeeds", await redirects(() => actions.loginAction({}, form({ growId: other.growId, password: "SecurityTest123!", remember: "1" })), "/panel"));
    const longToken = jar.get("ogt_session")!;
    const longClaims = decodeJwt(longToken);
    check("remember me token and cookie last sixty days", longClaims.exp! - longClaims.iat! === 5184000 && cookieOptions.get("ogt_session")?.maxAge === 5184000);
    await actions.changePasswordAction({}, form({ current: "SecurityTest123!", next: "SecurityChanged123!" }));
    const changedToken = jar.get("ogt_session")!;
    jar.set("ogt_session", longToken);
    check("password change invalidates other sessions", await auth.getCurrentUser() === null);
    jar.set("ogt_session", changedToken);
    check("password change keeps this device authenticated", (await auth.getCurrentUser())?.id === other.id);
    await db.user.update({ where: { id: other.id }, data: { otpEnabled: true, emailVerified: true } });
    const keep = await actions.updateProfileAction({}, form({ email: `${other.growId}@example.invalid` }));
    check("same-email save preserves two-step login", Boolean(keep.ok) && (await db.user.findUniqueOrThrow({ where: { id: other.id } })).otpEnabled);
    const change = await actions.updateProfileAction({}, form({ email: "attacker@example.invalid" }));
    check("email change cannot bypass disabling OTP", Boolean(change.error) && (await db.user.findUniqueOrThrow({ where: { id: other.id } })).otpEnabled);
    check("direct two-step disable is rejected", Boolean((await settings.toggleOtpAction({}, form({ enable: "0" }))).error));
    jar.clear();
    check("OTP login remains pending", await redirects(() => actions.loginAction({}, form({ growId: other.growId, password: "SecurityChanged123!" })), "/login/verify"));
    const pendingToken = jar.get("ogt_pending")!;
    check("pending token is never a full session", await sessions.verifySession(pendingToken) === null);
    jar.set("ogt_session", pendingToken);
    check("requireUser rejects pending token", await redirects(() => auth.requireUser(), "/login"));
    const gate = await fetch(`${BASE}/panel`, { headers: { cookie: `ogt_session=${pendingToken}` }, redirect: "manual" });
    check("HTTP middleware rejects pending token", gate.status === 307 && (gate.headers.get("location") ?? "").includes("/login"));
    jar.delete("ogt_session");
    await db.emailOtp.updateMany({ where: { userId: other.id, purpose: "LOGIN", consumedAt: null }, data: { codeHash: await auth.hashPassword("123456") } });
    check("correct OTP completes real login action", await redirects(() => actions.verifyLoginOtpAction({}, form({ code: "123456" })), "/panel"));
    check("OTP is single use", (await actions.verifyLoginOtpAction({}, form({ code: "123456" }))).error !== undefined);
    const preRole = jar.get("ogt_session")!;
    await loginAs(founder.id);
    await admin.setRoleAction({}, form({ id: other.id, role: "ADMIN" }));
    jar.set("ogt_session", preRole);
    check("role changes revoke old sessions", await auth.getCurrentUser() === null);

    /* Recovery: the email change asks for the password; Forgot password? resets it with the mailed code */
    const recovery = require("../src/lib/recovery-actions") as typeof import("../src/lib/recovery-actions");
    await db.user.update({ where: { id: other.id }, data: { otpEnabled: false, emailVerified: true } });
    jar.clear();
    await loginAs(other.id);
    const noPassword = await actions.updateProfileAction({}, form({ email: "someone-else@example.invalid" }));
    check("an email change without the current password is refused", Boolean(noPassword.error) && (await db.user.findUniqueOrThrow({ where: { id: other.id } })).emailVerified);
    const ownSession = jar.get("ogt_session")!;
    jar.clear();
    check("a reset for an unknown account looks the same (no enumeration)", await redirects(() => recovery.requestPasswordResetAction({}, form({ who: "nobody_here_" + Date.now().toString(36) })), "/forgot/verify"));
    check("a reset request opens the code step", await redirects(() => recovery.requestPasswordResetAction({}, form({ who: other.growId })), "/forgot/verify"));
    const resetRow = await db.emailOtp.findFirst({ where: { userId: other.id, purpose: "RESET", consumedAt: null } });
    check("the reset code is made for the verified address", Boolean(resetRow));
    await db.emailOtp.updateMany({ where: { userId: other.id, purpose: "RESET", consumedAt: null }, data: { codeHash: await auth.hashPassword("654321") } });
    check("a wrong reset code is refused", Boolean((await recovery.resetPasswordAction({}, form({ code: "111111", next: "ResetPass123!", again: "ResetPass123!" }))).error));
    check("the reset code sets the new password", await redirects(() => recovery.resetPasswordAction({}, form({ code: "654321", next: "ResetPass123!", again: "ResetPass123!" })), "/login?reset=1"));
    check("the reset code is single use", Boolean((await recovery.resetPasswordAction({}, form({ code: "654321", next: "Another123!", again: "Another123!" }))).error));
    jar.set("ogt_session", ownSession);
    check("a password reset ends the old sessions", await auth.getCurrentUser() === null);
    jar.clear();
    check("the new password logs in", await redirects(() => actions.loginAction({}, form({ growId: other.growId, password: "ResetPass123!" })), "/panel"));

    /*
      Signing up: the e-mail is optional and the account is created at once.
      An address given is kept unverified (Settings verifies it later); a
      taken address is refused; a wrong-looking one too.
    */
    jar.clear();
    const newId = ("Su" + Date.now().toString(36)).slice(0, 18);
    check("signing up without an email creates the account and signs in", await redirects(() => actions.registerAction({}, form({ growId: newId, password: "SignupPass123!", passwordAgain: "SignupPass123!", email: "", acceptTerms: "1" })), "/panel"));
    const made = await db.user.findUnique({ where: { growIdKey: newId.toLowerCase() } });
    if (made) ids.push(made.id);
    check("the new account has no email and nothing to verify", Boolean(made) && !made?.email && !made?.emailVerified);
    jar.clear();
    const mailId = ("Sm" + Date.now().toString(36)).slice(0, 18);
    const newMail = `${mailId.toLowerCase()}@example.invalid`;
    check("signing up with an email creates the account at once too", await redirects(() => actions.registerAction({}, form({ growId: mailId, password: "SignupPass123!", passwordAgain: "SignupPass123!", email: newMail, acceptTerms: "1" })), "/panel"));
    const withMail = await db.user.findUnique({ where: { growIdKey: mailId.toLowerCase() } });
    if (withMail) ids.push(withMail.id);
    check("its email is kept, not verified yet", Boolean(withMail?.email) && withMail?.emailVerified === false && withMail?.emailKey !== null);
    jar.clear();
    const again = await actions.registerAction({}, form({ growId: ("Sx" + Date.now().toString(36)).slice(0, 18), password: "SignupPass123!", passwordAgain: "SignupPass123!", email: newMail, acceptTerms: "1" }));
    check("an email already used by another account is refused", Boolean(again.error));
    const bad = await actions.registerAction({}, form({ growId: ("Sy" + Date.now().toString(36)).slice(0, 18), password: "SignupPass123!", passwordAgain: "SignupPass123!", email: "not-an-email", acceptTerms: "1" }));
    check("a malformed email is refused", Boolean(bad.error));
    /* Game login: the client shows only a "failed" message; a staff game login code (game-otp.ts) takes two logins */
    const validate = require("../src/app/player/growid/login/validate/route") as typeof import("../src/app/player/growid/login/validate/route");
    const gameLogin = async (fields: Record<string, string>) => {
      const res = await validate.POST(new Request("http://site:3000/player/growid/login/validate", {
        method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString(),
      }));
      return JSON.parse(await res.text()) as { status: string; message: string; token: string };
    };
    jar.clear();
    const gp = await fixture("gpw");
    const wrongPassword = await gameLogin({ growId: gp.growId, password: "not-the-password-1" });
    check("a wrong game password reaches the player (status failed + the reason)", wrongPassword.status === "failed" && /Wrong GrowID or password/.test(wrongPassword.message));
    const gm = await fixture("gotp", "ADMIN");
    await db.user.update({ where: { id: gm.id }, data: { emailVerified: true, gameOtp: true } });
    const firstLogin = await gameLogin({ growId: gm.growId, password: "SecurityTest123!", _token: "" });
    const gameCode = await db.emailOtp.findFirst({ where: { userId: gm.id, purpose: "GAME", consumedAt: null } });
    check("a staff game login with the code on mails a code and asks for it", firstLogin.status === "failed" && /login code/.test(firstLogin.message) && Boolean(gameCode) && [...jar.keys()].some((k) => k.endsWith("ogt_gotp")));
    if (gameCode) await db.emailOtp.update({ where: { id: gameCode.id }, data: { codeHash: await auth.hashPassword("424242") } });
    const wrongCode = await gameLogin({ code: "111111" });
    check("a wrong game login code is refused", wrongCode.status === "failed" && /wrong/i.test(wrongCode.message));
    const rightCode = await gameLogin({ code: "424242" });
    check("the right game login code gives the token", rightCode.status === "success" && rightCode.token.length > 0);
    const reused = await gameLogin({ code: "424242" });
    check("a used game login code can't log in again", reused.status === "failed");
    await loginAs(gm.id);
    const offWrong = await settings.toggleGameOtpAction({}, form({ enable: "0", password: "wrong-password-9" }));
    const offRight = await settings.toggleGameOtpAction({}, form({ enable: "0", password: "SecurityTest123!" }));
    check("turning the game login code off needs the password", Boolean(offWrong.error) && Boolean(offRight.ok) && !(await db.user.findUniqueOrThrow({ where: { id: gm.id } })).gameOtp);
    await loginAs(gp.id);
    check("players have no game login code", Boolean((await settings.toggleGameOtpAction({}, form({ enable: "1" }))).error));

    /* Moderation in both directions, at once: a site ban/mute reaches the game account, a game ban/mute closes the site */
    const actor = await fixture("msync", "DEVELOPER"), target = await fixture("mtgt");
    const peerOf = async (id: string) => ((await pool.query("SELECT banned_until, muted_until FROM peer WHERE site_user_id=?", [id]))[0] as { banned_until: number; muted_until: number }[])[0];
    const nowS = () => Math.floor(Date.now() / 1000);
    await loginAs(actor.id);
    await admin.banUserAction({}, form({ growId: target.growId, reason: "sync test", hours: "24" }));
    check("a site ban reaches the game account at once", Number((await peerOf(target.id))?.banned_until) > nowS());
    await admin.unbanUserAction({}, form({ id: target.id }));
    check("a site unban clears the game account", Number((await peerOf(target.id))?.banned_until) <= nowS());
    await loginAs(actor.id);
    await admin.muteUserAction({}, form({ growId: target.growId, reason: "sync test", hours: "24" }));
    check("a site mute reaches the game account at once", Number((await peerOf(target.id))?.muted_until) > nowS());
    await admin.unmuteUserAction({}, form({ id: target.id }));
    check("a site unmute clears the game account", Number((await peerOf(target.id))?.muted_until) <= nowS());
    const gameBanned = await fixture("gban"), gameMuted = await fixture("gmut");
    await pool.execute("UPDATE peer SET banned_until=? WHERE site_user_id=?", [nowS() + 3600, gameBanned.id]);
    await pool.execute("UPDATE peer SET muted_until=? WHERE site_user_id=?", [nowS() + 3600, gameMuted.id]);
    await loginAs(gameBanned.id);
    check("a game ban closes the website session", (await auth.getCurrentUser()) === null);
    await loginAs(gameMuted.id);
    const mutedChat = await chat.sendChatAction({}, form({ text: "hello from a muted player" }));
    check("a game mute closes the website chat", Boolean(mutedChat.error) && !mutedChat.ok);

    for (const path of ["/api/config/constructor", "/api/config/__proto__"]) {
      const response = await fetch(`${BASE}${path}`, { redirect: "manual" });
      check(`${path} returns 404`, response.status === 404);
    }
    const cron = await fetch(`${BASE}/api/cron/minute`, { method: "POST", headers: { "x-cron-secret": "é".repeat((process.env.AUTH_SECRET ?? "").length) } });
    check("multibyte wrong cron secret returns 404", cron.status === 404);
    const bankCron = await fetch(`${BASE}/api/cron/bank`, { method: "POST", headers: { "x-cron-secret": "wrong" } });
    check("the World Lock Bank job refuses a wrong secret (404)", bankCron.status === 404);
  } finally {
    if (policy) await pool.execute("UPDATE security_control SET enabled=?,auto_ban=?,threshold=?,window_seconds=?,ban_seconds=? WHERE id=1", [policy.enabled, policy.auto_ban, policy.threshold, policy.window_seconds, policy.ban_seconds]);
    for (const rule of savedRules) await pool.execute("UPDATE security_rules SET mode=? WHERE kind=?", [rule.mode, rule.kind]);
    await db.appSetting.deleteMany({ where: { key: { startsWith: "security." } } });
    for (const setting of savedSettings) await db.appSetting.create({ data: setting });
    if (ids.length) {
      await pool.query(`DELETE FROM peer WHERE site_user_id IN (${ids.map(() => "?").join(",")})`, ids);
      const users = await db.user.findMany({ where: { id: { in: ids } }, select: { growId: true } });
      await pool.query(`DELETE FROM security_events WHERE growid IN (${users.map(() => "?").join(",")}) OR actor IN (${users.map(() => "?").join(",")})`, [...users.map((u) => u.growId), ...users.map((u) => u.growId)]);
      await db.securityOutbox.deleteMany({ where: { userId: { in: ids } } });
      await db.moderationOutbox.deleteMany({ where: { userId: { in: ids } } });
      await db.adminLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { targetId: { in: ids } }] } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
      await db.pendingSignup.deleteMany({ where: { growIdKey: { startsWith: "su" } } }).catch(() => undefined);
    }
  }
}
main().catch((error) => { failed++; console.error(error); }).finally(async () => {
  await db.$disconnect(); await pool.end();
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
});
