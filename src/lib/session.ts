import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { SignJWT } from "jose";
import { SESSION_ISSUER, SESSION_AUDIENCE, verifySessionToken } from "./session-token";

import { SEEN_COOKIE_NAMES, SESSION_COOKIE_NAME, SESSION_COOKIE_NAMES, cookieFor, isHttpsRequest } from "@/lib/cookie-config";

export const SESSION_COOKIE = SESSION_COOKIE_NAME;

/**
 * Session lifetimes.
 *
 * Without "remember me" the session is short, so an account does not stay
 * open on a shared device. With it the session lasts long and the player does
 * not have to type the password on every visit.
 */
const SHORT_AGE = 60 * 60 * 12; // 12 hours
const LONG_AGE = 60 * 60 * 24 * 60; // 60 days

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) {
    throw new Error("AUTH_SECRET is not set. Check your .env file.");
  }
  return new TextEncoder().encode(value);
}

export type SessionPayload = {
  sub: string;
  growId: string;
  role: string;
  sessionVersion?: number;
  /** Set when the session was opened with "remember me" (long-lived cookie). */
  remember?: boolean;
  /** This login's own id: logging out revokes only it (session-revocation.ts). */
  sid?: string;
  /** Expiry of the token, in seconds (from the verified token). */
  exp?: number;
};

export { SHORT_AGE as SESSION_SHORT_AGE, LONG_AGE as SESSION_LONG_AGE };

export async function signSession(payload: SessionPayload, remember = false) {
  const age = remember ? LONG_AGE : SHORT_AGE;

  const sid = randomBytes(16).toString("base64url");
  return new SignJWT({ kind: "session", version: payload.sessionVersion ?? 0, growId: payload.growId, role: payload.role, remember, sid })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(SESSION_ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${age}s`)
    .sign(secret());
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  return verifySessionToken(token);
}

/* ------------------------------------------------------------------ */
/* Accounts seen on this browser                                        */
/* ------------------------------------------------------------------ */

/*
 * Stale pages after switching accounts.
 *
 * A tab opened by account A keeps A's buttons after B signs in on the same
 * browser (the cookie is shared by every tab). If B clicks one, the request
 * names A's cart line or A's staff action: it looks exactly like tampering.
 * This small signed cookie remembers which accounts (and whether a staff
 * account) were signed in here recently, so `reportTampering` can record such
 * a request for review without counting it toward an automatic ban.
 *
 * The cookie only ever makes the classification MORE lenient for this one
 * browser, and its signature means it can only list accounts that really
 * signed in here. Account ids are stored as keyed hashes, not in clear text.
 */
const SEEN_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const SEEN_MAX_ENTRIES = 8;

type SeenEntry = { h: string; s: 0 | 1; t: number };

function seenKey() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET is not set.");
  return value;
}

/** Keyed hash of an account id (the cookie never holds the id itself). */
export function seenAccountHash(userId: string): string {
  return createHmac("sha256", seenKey()).update(`ogt-seen-id\n${userId}`).digest("base64url").slice(0, 22);
}

function seenSignature(payload: string): string {
  return createHmac("sha256", seenKey()).update(`ogt-seen-v1\n${payload}`).digest("base64url");
}

/** Parses and verifies a seen-accounts cookie value; anything invalid reads as empty. */
export function parseSeenCookie(value: string | undefined, now = Date.now()): SeenEntry[] {
  if (!value || value.length > 2048) return [];
  const [version, payload, signature] = value.split(".");
  if (version !== "v1" || !payload || !signature) return [];
  const expected = Buffer.from(seenSignature(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return [];
  try {
    const list = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as unknown;
    if (!Array.isArray(list)) return [];
    const oldest = Math.floor(now / 1000) - SEEN_MAX_AGE;
    const valid = (e: unknown): e is SeenEntry => {
      const x = e as Partial<SeenEntry> | null;
      return typeof x === "object" && x !== null && typeof x.h === "string" && x.h.length <= 32 &&
        (x.s === 0 || x.s === 1) && Number.isSafeInteger(x.t);
    };
    return list.filter(valid).filter((e) => e.t >= oldest).slice(0, SEEN_MAX_ENTRIES);
  } catch {
    return [];
  }
}

/** Builds a signed cookie value; newer entries win, one entry per account (staff flag sticks). */
export function buildSeenCookie(existing: SeenEntry[], add: { userId: string; staff: boolean }[], now = Date.now()): string {
  const t = Math.floor(now / 1000);
  const byHash = new Map<string, SeenEntry>();
  for (const e of existing) byHash.set(e.h, e);
  for (const a of add) {
    const h = seenAccountHash(a.userId);
    const before = byHash.get(h);
    byHash.delete(h); // re-insert as the newest entry
    byHash.set(h, { h, s: a.staff || before?.s === 1 ? 1 : 0, t });
  }
  const list = [...byHash.values()].sort((a, b) => b.t - a.t).slice(0, SEEN_MAX_ENTRIES);
  const payload = Buffer.from(JSON.stringify(list), "utf8").toString("base64url");
  return `v1.${payload}.${seenSignature(payload)}`;
}

const staffRole = (role: string) => role === "ADMIN" || role === "DEVELOPER" || role === "FOUNDER";

type CookieStore = Awaited<ReturnType<typeof cookies>>;

/** Identity of the session cookie the browser currently holds (signature only, no database). */
async function currentCookieIdentity(store: CookieStore) {
  for (const name of SESSION_COOKIE_NAMES) {
    const token = store.get(name)?.value;
    if (!token) continue;
    const session = await verifySessionToken(token);
    if (session) return { userId: session.sub, staff: staffRole(session.role) };
  }
  return null;
}

async function rememberAccounts(store: CookieStore, https: boolean, add: { userId: string; staff: boolean }[]) {
  if (!add.length) return;
  const existing = parseSeenCookie(SEEN_COOKIE_NAMES.map((n) => store.get(n)?.value).find(Boolean));
  const { name, options } = cookieFor("ogt_seen", https);
  for (const other of SEEN_COOKIE_NAMES) if (other !== name && store.get(other)) store.delete(other);
  store.set(name, buildSeenCookie(existing, add), { ...options, maxAge: SEEN_MAX_AGE });
}

/**
 * Accounts signed in on this browser in the last 30 days (keyed hashes).
 * Empty outside a request or when the cookie is missing or forged.
 */
export async function browserAccounts(): Promise<{ hash: string; staff: boolean }[]> {
  try {
    const store = await cookies();
    return parseSeenCookie(SEEN_COOKIE_NAMES.map((n) => store.get(n)?.value).find(Boolean)).map((e) => ({ hash: e.h, staff: e.s === 1 }));
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Session cookie                                                       */
/* ------------------------------------------------------------------ */

/**
 * Opens the session.
 *
 * With `remember` the cookie and the token live 60 days, otherwise 12 hours.
 * Both share the same age: a cookie that outlives its token would silently
 * sign the player out when the token expires.
 */
export async function createSession(payload: SessionPayload, remember = false) {
  const token = await signSession(payload, remember);
  const store = await cookies();
  const https = isHttpsRequest(await headers());
  const { name, options } = cookieFor("ogt_session", https);

  // Remember the account being replaced (account switch) and the new one
  const previous = await currentCookieIdentity(store);
  await rememberAccounts(store, https, [
    ...(previous ? [previous] : []),
    { userId: payload.sub, staff: staffRole(payload.role) },
  ]);

  // An older session cookie under the other name must not linger
  for (const other of SESSION_COOKIE_NAMES) if (other !== name && store.get(other)) store.delete(other);
  store.set(name, token, { ...options, maxAge: remember ? LONG_AGE : SHORT_AGE });
}

export async function destroySession() {
  const store = await cookies();
  const previous = await currentCookieIdentity(store);
  if (previous) await rememberAccounts(store, isHttpsRequest(await headers()), [previous]);
  for (const name of SESSION_COOKIE_NAMES) if (store.get(name)) store.delete(name);
}

export async function readSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  for (const name of SESSION_COOKIE_NAMES) {
    const token = store.get(name)?.value;
    if (!token) continue;
    const session = await verifySession(token);
    if (session) return session;
  }
  return null;
}
