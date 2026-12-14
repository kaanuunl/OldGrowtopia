import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isHttpsRequest } from "@/lib/cookie-config";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { CONSENT_COOKIE, CONSENT_MAX_AGE, VISITOR_COOKIE, parseConsent, sameOrigin } from "@/lib/consent";

/**
 * One page view, sent by the browser only after the visitor allowed analytics
 * cookies (CookieConsent). Counted per day and path; the visitor appears as an
 * HMAC of the random `ogt_vid`, never the cookie itself, an IP or an account.
 */
function cookieValue(req: Request, name: string) {
  const match = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

/** Bounded paths: no query, IDs folded, so the table cannot be flooded with distinct rows. */
function normalize(raw: string): string | null {
  if (!raw.startsWith("/") || raw.length > 300) return null;
  const path = raw.split(/[?#]/)[0]
    .split("/")
    .map((part) => (/^\d+$/.test(part) || part.length > 32 ? ":id" : part.toLowerCase()))
    .join("/")
    .slice(0, 120);
  return /^[a-z0-9/:._-]*$/.test(path) ? path || "/" : null;
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403 });
  if (parseConsent(cookieValue(req, CONSENT_COOKIE)) !== "all") return new NextResponse(null, { status: 204 });
  if (!rateLimit(`pv:${await clientIp()}`, 120, 60_000).ok) return new NextResponse(null, { status: 429 });
  const path = normalize((await req.text().catch(() => "")).trim());
  if (!path) return new NextResponse(null, { status: 400 });

  let visitor = cookieValue(req, VISITOR_COOKIE);
  const fresh = !visitor || !/^[A-Za-z0-9_-]{22}$/.test(visitor);
  if (fresh) visitor = crypto.randomBytes(16).toString("base64url");
  const day = new Date().toISOString().slice(0, 10);
  const hash = crypto.createHmac("sha256", process.env.AUTH_SECRET ?? "ogt-visitors").update(visitor!).digest("base64url").slice(0, 32);

  await db.pageView.upsert({ where: { day_path: { day, path } }, create: { day, path, views: 1 }, update: { views: { increment: 1 } } });
  await db.visitorDay.upsert({ where: { day_visitor: { day, visitor: hash } }, create: { day, visitor: hash }, update: {} });

  // Visitor hashes are kept 90 days; the per-page counts hold no visitor data.
  if (Math.random() < 0.002) {
    const cutoff = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
    await db.visitorDay.deleteMany({ where: { day: { lt: cutoff } } });
  }

  const res = new NextResponse(null, { status: 204 });
  if (fresh) res.cookies.set(VISITOR_COOKIE, visitor!, { path: "/", sameSite: "lax", httpOnly: true, secure: isHttpsRequest(req.headers), maxAge: CONSENT_MAX_AGE });
  return res;
}
