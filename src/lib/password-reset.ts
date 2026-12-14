import "server-only";
import { cookies, headers } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { RESET_COOKIE_NAMES, cookieFor, isHttpsRequest } from "@/lib/cookie-config";

/**
 * The password reset in progress ("Forgot password?").
 *
 * The first step asks for a GrowID or an e-mail and answers the same way
 * whether such an account exists or not; the name typed travels to the second
 * step in this signed, short-lived cookie. The second step looks the account
 * up again and accepts only the code that was mailed to its verified address.
 */
const RESET_TTL_S = 15 * 60;

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET is not set.");
  return new TextEncoder().encode(value);
}

export async function startReset(who: string) {
  const token = await new SignJWT({ kind: "password-reset", who })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("oldgrowtopia")
    .setAudience("password-reset")
    .setIssuedAt()
    .setExpirationTime(`${RESET_TTL_S}s`)
    .sign(secret());
  const store = await cookies();
  const { name, options } = cookieFor("ogt_reset", isHttpsRequest(await headers()));
  store.set(name, token, { ...options, maxAge: RESET_TTL_S });
}

/** The GrowID or e-mail the reset was asked for (lowercase), or null. */
export async function readReset(): Promise<string | null> {
  const store = await cookies();
  const token = RESET_COOKIE_NAMES.map((n) => store.get(n)?.value).find(Boolean);
  if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"], issuer: "oldgrowtopia", audience: "password-reset", requiredClaims: ["iat", "exp"] });
    if (payload.kind !== "password-reset" || typeof payload.who !== "string" || !payload.who || payload.who.length > 254) return null;
    return payload.who;
  } catch {
    return null;
  }
}

export async function clearReset() {
  const store = await cookies();
  for (const n of RESET_COOKIE_NAMES) if (store.get(n)) store.delete(n);
}
