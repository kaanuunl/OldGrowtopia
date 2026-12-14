import crypto from "node:crypto";

/**
 * Login token.
 *
 * The modern Growtopia client does not send `tankIDName`/`tankIDPass` in
 * the ENet login. It first gets a token from the web login screen
 * (`/player/growid/login/validate`), then sends it to the server inside
 * the `ltoken` field.
 *
 * The token is base64-encoded plain text containing `key|value` lines:
 *
 *     <the client's own raw data>
 *     growId|Founder
 *     userId|clx...
 *     at|1756500000000
 *     sig|<hmac>
 *
 * It carries no password. That is why the SIGNATURE is mandatory: if we
 * accepted an unsigned token, anyone could forge a token with any GrowID
 * and enter someone else's account. The signature is verified with the same
 * AUTH_SECRET as the site that issues the token.
 */

/** A token is invalid after this duration. */
export const TOKEN_MAX_AGE_MS = 60 * 60 * 1000;

export type TokenPayload = {
  growId: string;
  userId: string;
  at: number;
  sessionVersion: number;
};

/** Produces the token signature - exactly the same method as the site side. */
export function signToken(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

/** Compares two signatures without leaking timing information. */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Reads `key|value` lines.
 *
 * The client's own raw data arrives as a single URL-encoded line, so it
 * contains no plain `|`; that line is skipped naturally.
 */
function parseLines(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const sep = line.indexOf("|");
    if (sep <= 0) continue;
    out[line.slice(0, sep).trim()] = line.slice(sep + 1).trim();
  }
  return out;
}

/** Marker of the signature line - both verification and the client info cut at it. */
const SIG_MARKER = "\nsig|";

/** Account fields the signature vouches for; each may appear once, never inside the client's own block. */
const AUTHORITY_KEYS = new Set(["growid", "userid", "role", "at", "sig", "sessionversion"]);

/**
 * Reads the CLIENT info in the token (does not verify the signature).
 *
 * The first part of the token is the raw block the client sent to its login
 * screen and is URL-encoded; it holds fields such as `game_version`,
 * `platformID` and `deviceVersion`. These fields tell which Growtopia
 * version is connecting - the only concrete way to debug missing
 * asset/texture problems.
 *
 * NOT used for authorization; it is only written to the log.
 */
export function clientInfo(ltoken: string): Record<string, string> {
  try {
    const text = Buffer.from(ltoken, "base64").toString("utf8");
    const cut = text.lastIndexOf(SIG_MARKER);
    const govde = cut < 0 ? text : text.slice(0, cut);

    // The raw block arrives as a single URL-encoded line
    let cozulen = govde;
    try {
      cozulen = decodeURIComponent(govde.replace(/\+/g, "%20"));
    } catch {
      // Malformed encoding: continue with the raw value
    }

    return parseLines(cozulen);
  } catch {
    return {};
  }
}

/**
 * Decodes and verifies the token.
 *
 * Returns `null` for an invalid, unsigned, falsely signed or expired token.
 * The caller treats that as "login failed".
 */
export function verifyLoginToken(
  ltoken: string,
  secret: string,
  now: number = Date.now(),
  /** Login to the game server: 1 hour. A "remember me" renewal keeps it longer. */
  maxAgeMs: number = TOKEN_MAX_AGE_MS,
): TokenPayload | null {
  if (!ltoken || !secret || ltoken.length > 32768 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(ltoken)) return null;

  let text = "";
  try {
    text = Buffer.from(ltoken, "base64").toString("utf8");
  } catch {
    return null;
  }

  // The signature is on the last `sig|` line; what comes before it is the signed text.
  const cut = text.lastIndexOf(SIG_MARKER);
  if (cut < 0) return null;

  const payload = text.slice(0, cut);
  const signature = text.slice(cut + SIG_MARKER.length).trim();
  if (!safeEqual(signature, signToken(payload, secret))) return null;

  // Authority fields are unique. C++ and TypeScript must never disagree
  // about which identity a valid signature authorizes.
  const seen = new Set<string>();
  for (const line of payload.split("\n")) {
    const cut = line.indexOf("|");
    if (cut < 1) continue;
    const key = line.slice(0, cut).trim().toLowerCase();
    if (!AUTHORITY_KEYS.has(key)) continue;
    if (seen.has(key) || key === "sig") return null;
    seen.add(key);
  }
  const fields = parseLines(payload);
  const growId = fields.growId ?? "";
  const userId = fields.userId ?? "";
  const at = Number(fields.at ?? "0");

  const sessionVersion = Number(fields.sessionVersion ?? "0");
  if (!/^[A-Za-z0-9_]{3,18}$/.test(growId) || !/^[A-Za-z0-9_-]{1,128}$/.test(userId) || !Number.isSafeInteger(at) || at <= 0 || !Number.isSafeInteger(sessionVersion) || sessionVersion < 0) return null;
  if (fields.role && !["PLAYER", "ADMIN", "DEVELOPER"].includes(fields.role)) return null;

  // A future-dated token is rejected too: the duration must not be extendable by moving the clock.
  if (at > now + 60_000) return null;
  if (now - at > maxAgeMs) return null;

  return { growId, userId, at, sessionVersion };
}

/**
 * Why verifyLoginToken() refuses a token, as a short code for the login trace
 * (the token itself is never logged): empty, format, decode, no-signature,
 * signature, future, expired, fields - or "ok".
 */
export function explainLoginToken(ltoken: string, secret: string, now: number = Date.now(), maxAgeMs: number = TOKEN_MAX_AGE_MS): string {
  if (!ltoken) return "empty";
  if (ltoken.length > 32768 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(ltoken)) return "format";
  let text = "";
  try { text = Buffer.from(ltoken, "base64").toString("utf8"); } catch { return "decode"; }
  const cut = text.lastIndexOf(SIG_MARKER);
  if (cut < 0) return "no-signature";
  const payload = text.slice(0, cut);
  if (!secret || !safeEqual(text.slice(cut + SIG_MARKER.length).trim(), signToken(payload, secret))) return "signature";
  if (verifyLoginToken(ltoken, secret, now, maxAgeMs)) return "ok";
  const at = Number(parseLines(payload).at ?? "0");
  if (at > now + 60_000) return "future";
  if (now - at > maxAgeMs) return "expired";
  return "fields";
}

/**
 * The client's own block from a token we issued - everything before the
 * account lines - as base64. The "remember me" refresh reuses it when the
 * client sends no block it can use. Only for a token verifyLoginToken() accepted.
 */
export function tokenClientData(ltoken: string): string {
  const text = Buffer.from(ltoken, "base64").toString("utf8");
  const cut = text.lastIndexOf(SIG_MARKER);
  const lines = (cut < 0 ? text : text.slice(0, cut)).split("\n");
  const first = lines.findIndex((line) => {
    const sep = line.indexOf("|");
    return sep > 0 && AUTHORITY_KEYS.has(line.slice(0, sep).trim().toLowerCase());
  });
  return Buffer.from(lines.slice(0, first < 0 ? lines.length : first).join("\n"), "utf8").toString("base64");
}
