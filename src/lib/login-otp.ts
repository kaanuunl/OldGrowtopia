import "server-only";
import { cookies, headers } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { PENDING_COOKIE_NAMES, cookieFor, isHttpsRequest } from "@/lib/cookie-config";

/**
 * The intermediate step of two-step login.
 *
 * When the password is right but OTP is on for the account, a full session
 * is not opened; instead a short-lived "pending login" cookie is written.
 * The real session is created once the code is verified. So no authority is
 * granted without the code being entered.
 */
const PENDING_TTL_S = 10 * 60;

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET is not set.");
  return new TextEncoder().encode(value);
}

/**
 * Starts the pending login.
 *
 * The "remember me" choice is made in the first step but the session is
 * opened in the second; the choice travels in this token. Keeping a separate
 * field in the cookie could be tampered with - since the token is signed it is safe.
 */
export async function startPendingLogin(userId: string, remember = false, sessionVersion = 0) {
  const token = await new SignJWT({ kind: "pending-login", remember, version: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("oldgrowtopia")
    .setAudience("pending-login")
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${PENDING_TTL_S}s`)
    .sign(secret());

  const store = await cookies();
  const { name, options } = cookieFor("ogt_pending", isHttpsRequest(await headers()));
  store.set(name, token, { ...options, maxAge: PENDING_TTL_S });
}

export type PendingLogin = { userId: string; remember: boolean; sessionVersion: number };

export async function readPendingLogin(): Promise<PendingLogin | null> {
  const store = await cookies();
  const token = PENDING_COOKIE_NAMES.map((n) => store.get(n)?.value).find(Boolean);
  if (!token || token.length > 4096) return null;

  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"], issuer: "oldgrowtopia", audience: "pending-login", requiredClaims: ["sub", "iat", "exp"] });
    if (payload.kind !== "pending-login" || !payload.sub || !Number.isSafeInteger(payload.version) || Number(payload.version) < 0) return null;
    return { userId: payload.sub, remember: payload.remember === true, sessionVersion: Number(payload.version) };
  } catch {
    return null;
  }
}

export async function clearPendingLogin() {
  const store = await cookies();
  for (const n of PENDING_COOKIE_NAMES) if (store.get(n)) store.delete(n);
}
