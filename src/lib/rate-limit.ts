import "server-only";
import { headers } from "next/headers";
import { recordSiteSecurityEvent } from "./security-events";

/**
 * Simple in-memory rate limiter (sliding window).
 *
 * Slows down brute-force attacks: used on endpoints like login, register, OTP
 * and price proposals. Enough for a single server; if you move to more than one
 * server it must be moved to a shared store such as Redis.
 */

type Bucket = { hits: number[]; blockedUntil: number };

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

/** Cleans out old entries so memory does not bloat. */
function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) {
    const fresh = bucket.hits.filter((t) => now - t < 3_600_000);
    if (fresh.length === 0 && bucket.blockedUntil < now) buckets.delete(key);
    else bucket.hits = fresh;
  }
}

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

/**
 * @param key      The identity to limit (example: "login:1.2.3.4" or "otp:userId")
 * @param limit    Number of attempts allowed within the window
 * @param windowMs Window length (ms)
 * @param blockMs  How long to block if the limit is exceeded (ms)
 */
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  blockMs = windowMs,
): RateLimitResult {
  const now = Date.now();
  sweep(now);

  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { hits: [], blockedUntil: 0 };
    buckets.set(key, bucket);
  }

  if (bucket.blockedUntil > now) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil((bucket.blockedUntil - now) / 1000),
    };
  }

  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);

  if (bucket.hits.length >= limit) {
    bucket.blockedUntil = now + blockMs;
    reportBlock(key, limit, windowMs, blockMs);
    return { ok: false, remaining: 0, retryAfterSeconds: Math.ceil(blockMs / 1000) };
  }

  bucket.hits.push(now);
  return { ok: true, remaining: limit - bucket.hits.length, retryAfterSeconds: 0 };
}

/**
 * Limits that protect accounts and money: when one of them locks someone out,
 * it is an attack signal for the Security Center (spam limits like chat are not).
 */
const GUARDED = ["login:", "gt-login:", "register:", "loginotp:", "otp", "growid:", "pwchange:", "delete:", "transfer:", "payout:", "topup:"];
function reportBlock(key: string, limit: number, windowMs: number, blockMs: number) {
  if (!GUARDED.some((prefix) => key.startsWith(prefix))) return;
  void recordSiteSecurityEvent({
    kind: "SITE_RATE_LIMIT",
    detail: `Blocked for ${Math.round(blockMs / 60_000)} min after ${limit} attempts within ${Math.round(windowMs / 60_000)} min (${key.slice(0, 80)}).`,
  });
}

/** Resets the counter after a successful operation (example: login with the correct password). */
export function resetRateLimit(key: string) {
  buckets.delete(key);
}

/**
 * Gives back the attempt just counted for `key`.
 *
 * A shared address (school, mobile carrier) must not run out of login
 * attempts because of successful logins, while every attempt is still
 * counted up front so parallel guesses cannot slip past the limit.
 */
export function refundRateLimit(key: string) {
  const bucket = buckets.get(key);
  if (bucket && bucket.blockedUntil <= Date.now()) bucket.hits.pop();
}

/** Finds the real client IP when behind a reverse proxy. */
export async function clientIp(): Promise<string> {
  return ipFromHeaders(await headers());
}

/** Accepts only something that looks like an IPv4/IPv6 address (rate-limit keys stay small). */
function cleanIp(value: string | null | undefined): string | null {
  const ip = value?.split(",")[0]?.trim();
  if (!ip || ip.length > 64 || !/^[0-9A-Fa-f:.%]+$/.test(ip)) return null;
  return ip.toLowerCase();
}

/**
 * Client address from request headers.
 *
 * `TRUSTED_IP_HEADER` (e.g. `cf-connecting-ip`) pins the header set by the
 * proxy in front of the site. Without it Cloudflare's header wins over
 * X-Forwarded-For: the TLS proxy overwrites X-Forwarded-For with its peer,
 * which behind Cloudflare is an edge address shared by many players.
 * Direct connections can still forge these headers, so per-IP signals are
 * only ever used for rate limits and staff review, never for bans.
 */
export function ipFromHeaders(h: { get(name: string): string | null }): string {
  const trusted = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (trusted) return cleanIp(h.get(trusted)) ?? "unknown";
  return cleanIp(h.get("cf-connecting-ip")) ?? cleanIp(h.get("x-forwarded-for")) ?? cleanIp(h.get("x-real-ip")) ?? "unknown";
}

/** Ready-made limit definitions. */
export const LIMITS = {
  login: { limit: 8, windowMs: 10 * 60_000, blockMs: 15 * 60_000 },
  register: { limit: 5, windowMs: 60 * 60_000, blockMs: 60 * 60_000 },
  otpSend: { limit: 5, windowMs: 15 * 60_000, blockMs: 15 * 60_000 },
  otpVerify: { limit: 10, windowMs: 15 * 60_000, blockMs: 15 * 60_000 },
  priceProposal: { limit: 10, windowMs: 60 * 60_000, blockMs: 30 * 60_000 },
  ticket: { limit: 5, windowMs: 60 * 60_000, blockMs: 30 * 60_000 },
  growIdCheck: { limit: 60, windowMs: 60_000, blockMs: 5 * 60_000 },
  // Things a signed-in user can do
  passwordChange: { limit: 5, windowMs: 15 * 60_000, blockMs: 15 * 60_000 },
  listing: { limit: 20, windowMs: 60 * 60_000, blockMs: 15 * 60_000 },
  priceVote: { limit: 40, windowMs: 60 * 60_000, blockMs: 15 * 60_000 },
  topUp: { limit: 5, windowMs: 60 * 60_000, blockMs: 30 * 60_000 },
  // Support replies and chat: spam control on top of the per-message cooldown
  ticketReply: { limit: 20, windowMs: 10 * 60_000, blockMs: 10 * 60_000 },
  chat: { limit: 15, windowMs: 60_000, blockMs: 2 * 60_000 },
  accountDelete: { limit: 5, windowMs: 15 * 60_000, blockMs: 15 * 60_000 },
  questClaim: { limit: 30, windowMs: 10 * 60_000, blockMs: 10 * 60_000 },
  tokenTransfer: { limit: 20, windowMs: 60 * 60_000, blockMs: 30 * 60_000 },
} as const;
