import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isHttpsRequest } from "@/lib/cookie-config";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { CONSENT_COOKIE, CONSENT_MAX_AGE, CONSENT_VERSION, VISITOR_COOKIE, sameOrigin, type ConsentChoice } from "@/lib/consent";

/**
 * The cookie banner's choice. Stored in a readable cookie (the banner hides
 * itself) and counted without IP or account for the founder's statistics.
 * Choosing "necessary" also removes an existing visitor ID.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403 });
  if (!rateLimit(`consent:${await clientIp()}`, 20, 60_000).ok) return new NextResponse(null, { status: 429 });
  const choice = (await req.text().catch(() => "")).trim() as ConsentChoice;
  if (choice !== "all" && choice !== "necessary") return new NextResponse(null, { status: 400 });

  await db.consentLog.create({ data: { choice } });
  const res = new NextResponse(null, { status: 204 });
  const secure = isHttpsRequest(req.headers);
  res.cookies.set(CONSENT_COOKIE, `${choice}.${CONSENT_VERSION}`, { path: "/", sameSite: "lax", secure, maxAge: CONSENT_MAX_AGE });
  if (choice === "necessary") res.cookies.set(VISITOR_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
