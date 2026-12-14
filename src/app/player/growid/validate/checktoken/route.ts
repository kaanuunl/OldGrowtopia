import { db } from "@/lib/db";
import { rateLimit, refundRateLimit, clientIp, LIMITS } from "@/lib/rate-limit";
import { issueGameToken, loginResponse, readLoginForm, refreshClientData, GameClientDataError } from "@/lib/game-login";
import { explainLoginToken, tokenClientData, verifyLoginToken } from "../../../../../../game/token";

/**
 * Verifies the "remember me" token and issues a NEW token.
 *
 * The client stores the token it got at login and sends it as `refreshToken`
 * when the game is opened again. The signature is verified with AUTH_SECRET,
 * the token may be at most 60 days old, and if the account still exists and
 * is not banned a fresh token is returned (the game server does not accept
 * one older than 1 hour). Otherwise an error is returned and the client opens
 * the login screen.
 */
import { gameModeration } from "@/lib/game-db";
import { reportTampering } from "@/lib/security-signals";
import { traceClientRequest } from "@/lib/client-request-trace";

export const dynamic = "force-dynamic";

/** Same as the site's "remember me" (60 days); every refresh starts the window again. */
const REFRESH_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
const DEBUG = process.env.GAME_DEBUG === "1";

/** `reason` goes to the login trace only (a short code, never the token). */
function fail(message: string, request: Request, reason: string) {
  traceClientRequest(request, `refresh-response-error:${reason}`, 200);
  return loginResponse({ status: "error", message, token: "", url: "", accountType: "growtopia" });
}

/** Spaces become `+`, line endings are dropped. */
function repairBase64(value: string): string {
  return value.trim().replace(/[\r\n]/g, "").replace(/ /g, "+");
}

export async function POST(request: Request) {
  const ip = await clientIp();
  const limit = rateLimit(`gt-login:${ip}`, LIMITS.login.limit, LIMITS.login.windowMs, LIMITS.login.blockMs);
  if (!limit.ok) return fail("Too many attempts. Wait a moment and try again.", request, "rate-limit");

  let fields: Record<string, string>;
  let body: string;
  try {
    ({ fields, text: body } = await readLoginForm(request));
  } catch {
    return fail("Could not read the request.", request, "body");
  }

  /*
    Base64 is repaired: the client sends the body without URL encoding, and the
    form reader turns `+` signs into spaces. Without the repair the signature
    never matched and the client said "Could not verify your login".
  */
  const refreshToken = repairBase64(fields.refreshToken ?? "");
  const clientData = refreshClientData(fields, body);
  // Which fields arrived and how long they are - names and sizes only, to see what each client version sends
  traceClientRequest(request, `refresh-body:${Object.entries(fields).slice(0, 8)
    .map(([k, v]) => `${k.replace(/[^A-Za-z0-9_]/g, "").slice(0, 24)}=${String(v).length}`).join(",")}`);

  if (DEBUG) {
    const type = request.headers.get("content-type") ?? "-";
    console.log(`[login] checktoken body type=${type} refreshToken=${refreshToken.length} bytes clientData=${clientData.length} bytes`);
  }

  const verified = verifyLoginToken(refreshToken, process.env.AUTH_SECRET ?? "", Date.now(), REFRESH_MAX_AGE_MS);
  if (!verified) {
    if (DEBUG) console.log(`[login] checktoken rejected ip=${ip}`);
    return fail("Your session has expired. Please log in again.", request, explainLoginToken(refreshToken, process.env.AUTH_SECRET ?? "", Date.now(), REFRESH_MAX_AGE_MS));
  }

  const user = await db.user.findUnique({
    where: { id: verified.userId },
    select: { id: true, growId: true, role: true, banned: true, bannedUntil: true, banReason: true, sessionVersion: true },
  });
  if (!user || user.sessionVersion !== verified.sessionVersion || user.growId.toLowerCase() !== verified.growId.toLowerCase()) {
    const reason = !user ? "account" : user.sessionVersion !== verified.sessionVersion ? "session-version" : "growid";
    return fail("Account not found. Please log in again.", request, reason);
  }
  if (user.banned && (!user.bannedUntil || user.bannedUntil > new Date())) {
    const detail = user.banReason ? ` Reason: ${user.banReason}` : "";
    return fail(`This GrowID is suspended.${detail}`, request, "banned");
  }

  if ((await gameModeration(user))?.banned) return fail("This GrowID is suspended.", request, "game-banned");
  let token: string;
  try { token = issueGameToken(user, clientData); }
  catch (error) {
    if (!(error instanceof GameClientDataError)) throw error;
    if (error.injection) {
      await reportTampering(user, "SITE_GAME_TOKEN_INJECTION", "Reserved authority fields supplied in game-refresh metadata");
      return fail("Invalid client login data. Please log in again.", request, "client-data-injection");
    }
    /*
      The block is device metadata only (the account comes from the database), so
      an unreadable one must not sign the player out: the block from the last
      login is kept instead, or none at all.
    */
    traceClientRequest(request, "refresh-client-data-fallback");
    try { token = issueGameToken(user, tokenClientData(refreshToken)); }
    catch (again) {
      if (!(again instanceof GameClientDataError)) throw again;
      token = issueGameToken(user, "");
    }
  }
  refundRateLimit(`gt-login:${ip}`);
  if (DEBUG) console.log(`[login] checktoken accepted: ${user.growId}`);

  traceClientRequest(request, "refresh-response-success", 200);
  return loginResponse({
    status: "success",
    message: "Token is valid.",
    token,
    url: "",
    accountType: "growtopia",
  });
}
