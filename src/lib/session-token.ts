import { jwtVerify } from "jose";

export const SESSION_ISSUER = "oldgrowtopia";
export const SESSION_AUDIENCE = "site-session";

/** Shared by the Edge gate and the database-backed authorization layer. */
export async function verifySessionToken(token: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32 || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ["HS256"], issuer: SESSION_ISSUER, audience: SESSION_AUDIENCE,
      requiredClaims: ["sub", "iat", "exp"],
    });
    if (payload.kind !== "session" || !payload.sub || payload.sub.length > 128 ||
        typeof payload.growId !== "string" || !/^[a-zA-Z0-9_]{3,18}$/.test(payload.growId) ||
        !["PLAYER", "ADMIN", "DEVELOPER", "FOUNDER"].includes(String(payload.role)) ||
        !Number.isSafeInteger(payload.version) || Number(payload.version) < 0) return null;
    // The session id (one per login, see session-revocation.ts); sessions from before it have none
    if (payload.sid !== undefined && (typeof payload.sid !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(payload.sid))) return null;
    return {
      sub: payload.sub,
      growId: payload.growId,
      role: String(payload.role),
      sessionVersion: Number(payload.version),
      remember: payload.remember === true,
      sid: payload.sid as string | undefined,
      exp: payload.exp,
    };
  } catch { return null; }
}
