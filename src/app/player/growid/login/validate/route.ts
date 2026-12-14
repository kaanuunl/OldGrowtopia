import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { hashPassword, needsRehash, TIMING_DUMMY_HASH } from "@/lib/auth";
import { db } from "@/lib/db";
import { rateLimit, refundRateLimit, resetRateLimit, clientIp, LIMITS } from "@/lib/rate-limit";
import { issueGameToken, readLoginBody, GameClientDataError, htmlSafeJson } from "@/lib/game-login";

/**
 * Login validation endpoint for the game client.
 *
 * The modern Growtopia client loads its login screen from a web page
 * (`/player/login/dashboard`). When the user enters their details the page
 * POSTs here; we verify the account and return the JSON the client expects.
 *
 * The client takes the `token` field and sends it to the server on the ENet
 * connection. The token is the base64 of plain fields the game server reads -
 * it contains no password, it only carries the GrowID and a validation stamp.
 */

import { gameModeration } from "@/lib/game-db";
import { noteBannedLogin, noteFailedLogin, noteLoginSuccess, reportTampering } from "@/lib/security-signals";
import { checkGameOtp, clearGameOtpTicket, needsGameOtp, readGameOtpTicket, startGameOtp } from "@/lib/game-otp";

export const dynamic = "force-dynamic";

const DEBUG = process.env.GAME_DEBUG === "1";

/** Same rule as the site: GrowID is case-insensitive. */
function normalize(growId: string) {
  return growId.trim().toLowerCase();
}

/**
 * The response is `text/html`, NOT `application/json`.
 *
 * THIS LINE IS WHAT MAKES THE PC CLIENT WORK.
 *
 * The client opens the login page inside a webview and reads the response at
 * the address the form posts to, taking the `token` field. The PC client uses
 * a Chromium-based webview; when `application/json` arrives, Chromium opens
 * its own JSON viewer instead of showing the raw text (the page with a
 * "Pretty-print" checkbox). The page body is then no longer JSON but the
 * viewer's own HTML - the client cannot find the token, the login screen does
 * not close and the game stays at the "Getting server address..." stage.
 *
 * The iOS client worked with the same response: WKWebView has no JSON viewer
 * and gives the body as plain text. The difference in the log was exactly
 * this - same version (5.55), same network, iOS gets in, PC does not.
 *
 * With `text/html` both webviews show the body as it is.
 */
function respond(payload: Record<string, string>) {
  // Rendered as HTML by browsers: the ban reason in a refusal must stay text (game-login.ts)
  const body = Buffer.from(htmlSafeJson(payload), "utf8");

  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // The length is declared explicitly for simple HTTP readers
      "Content-Length": String(body.length),
      // no-transform: Cloudflare must not inject its analytics script; the Android client
      // aborts the login when any extra request of this page fails.
      "Cache-Control": "no-store, no-transform",
    },
  });
}

/*
  The client knows four statuses (5.61 client): "success" (the token),
  "failed" (it shows `message` in red), "close" and "unlinked". Anything else
  became "fail to get validation status" - the reason (a wrong password, a
  ban) never reached the player while this sent "error".
*/
function fail(message: string) {
  return respond({ status: "failed", message, token: "", url: "", accountType: "growtopia" });
}

const USER_FIELDS = {
  id: true, growId: true, password: true, role: true, banned: true, bannedUntil: true, banReason: true, sessionVersion: true,
  gameOtp: true, emailVerified: true, email: true, locale: true,
} as const;

type LoginUser = { id: string; growId: string; role: string; banned: boolean; bannedUntil: Date | null; banReason: string | null; sessionVersion: number };

/** Why the account may not play (a site or a game ban - same rule as the game server), or null. */
async function bannedReason(user: LoginUser): Promise<string | null> {
  if (user.banned && (!user.bannedUntil || user.bannedUntil > new Date())) {
    await noteBannedLogin(user, "site ban", "game login page");
    return `This GrowID is suspended.${user.banReason ? ` Reason: ${user.banReason}` : ""}`;
  }
  if ((await gameModeration(user))?.banned) {
    await noteBannedLogin(user, "game ban", "game login page");
    return "This GrowID is suspended.";
  }
  return null;
}

/** Every login ends here: the ban checks, then the token the client takes. */
async function admit(user: LoginUser, clientData: string, ip: string) {
  const banned = await bannedReason(user);
  if (banned) return fail(banned);

  let token: string;
  try { token = issueGameToken(user, clientData); }
  catch (error) {
    if (!(error instanceof GameClientDataError)) throw error;
    if (error.injection) await reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "Reserved authority fields supplied in game-login metadata");
    return fail("Invalid client login data. Please restart the game and try again.");
  }
  refundRateLimit(`gt-login:${ip}`);
  await noteLoginSuccess(user);

  if (DEBUG) console.log(`[login] validate accepted: ${user.growId} (token ${token.length} bytes)`);

  return respond({
    status: "success",
    message: "Account Validated.",
    token,
    url: "",
    accountType: "growtopia",
  });
}

export async function POST(request: Request) {
  const ip = await clientIp();

  // Against brute-force attempts: same limit as the site login
  const limit = rateLimit(`gt-login:${ip}`, LIMITS.login.limit, LIMITS.login.windowMs, LIMITS.login.blockMs);
  if (!limit.ok) {
    return fail("Too many attempts. Wait a moment and try again.");
  }

  let growId = "";
  let password = "";
  /** The raw data (base64) the client sent to the dashboard. */
  let clientData = "";
  /** A staff member's e-mailed game login code (the second login, see game-otp.ts). */
  let code = "";

  try {
    const form = await readLoginBody(request);
    growId = String(form.growId ?? "").trim();
    password = String(form.password ?? "");
    clientData = String(form._token ?? "");
    code = String(form.code ?? "").trim();
  } catch {
    return fail("Could not read the request.");
  }

  if (DEBUG) {
    console.log(`[login] validate growId=${growId || "(empty)"} ip=${ip} blob=${clientData.length} bytes`);
  }

  /* The second login of a staff member: the e-mailed code; the ticket cookie names the account (no password) */
  if (code && !password) {
    const ticket = await readGameOtpTicket();
    if (!ticket) return fail("Your login code timed out. Log in again with your password.");
    const tries = rateLimit(`gt-otp:${ticket}`, LIMITS.otpVerify.limit, LIMITS.otpVerify.windowMs, LIMITS.otpVerify.blockMs);
    if (!tries.ok) return fail("Too many attempts. Wait a moment and try again.");
    const user = await db.user.findUnique({ where: { id: ticket }, select: USER_FIELDS });
    if (!user) return fail("Your login code timed out. Log in again with your password.");
    const verdict = await checkGameOtp(user.id, code);
    if (verdict !== "ok") {
      if (verdict !== "wrong") await clearGameOtpTicket();
      return fail(verdict === "wrong" ? "That code is wrong. Press Log in again and type the code from your e-mail."
        : verdict === "locked" ? "Too many wrong codes. Log in again with your password for a new code."
        : "Your login code timed out. Log in again with your password.");
    }
    await clearGameOtpTicket();
    return admit(user, clientData, ip);
  }

  if (!/^[A-Za-z0-9_]{3,18}$/.test(growId) || !password || password.length > 1024) {
    return fail("GrowID and password are required.");
  }

  const user = await db.user.findUnique({ where: { growIdKey: normalize(growId) }, select: USER_FIELDS });

  // Per account too: many addresses guessing one GrowID are stopped as well.
  // Same counter as the website login (actions.ts): guesses on both doors add up.
  const accountKey = `login:id:${normalize(growId)}`;
  const perAccount = rateLimit(accountKey, LIMITS.login.limit, LIMITS.login.windowMs, LIMITS.login.blockMs);
  if (!perAccount.ok) {
    return fail("Too many attempts. Wait a moment and try again.");
  }

  // A missing account costs the same time as a wrong password (no GrowID probing through timing)
  const passwordOk = await bcrypt.compare(password, user?.password ?? TIMING_DUMMY_HASH);
  if (!user || !passwordOk) {
    await noteFailedLogin({ attempted: growId, user, channel: "game" });
    if (DEBUG) console.log(`[login] validate rejected: ${growId}`);
    return fail("Wrong GrowID or password.");
  }
  resetRateLimit(accountKey);
  if (needsRehash(user.password)) {
    // Do not overwrite a password changed while this login was hashing.
    await db.user.updateMany({
      where: { id: user.id, password: user.password },
      data: { password: await hashPassword(password) },
    }).catch(() => undefined);
  }

  /* Staff with the game login code on (Settings): the code is mailed, the next login asks for it */
  if (needsGameOtp(user)) {
    const banned = await bannedReason(user);
    if (banned) return fail(banned);
    const sent = await startGameOtp(user);
    return fail(sent ? "We e-mailed you a login code. Press Log in again and type the 6-digit code."
      : "The login code could not be sent. Try again in a few minutes.");
  }
  return admit(user, clientData, ip);
}
