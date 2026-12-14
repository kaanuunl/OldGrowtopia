import "server-only";
import { db } from "@/lib/db";

/**
 * Signing out of ONE device.
 *
 * A player may be signed in on several devices at once. Logging out on one of
 * them must not end the others (or the game's remembered login), so it no
 * longer bumps `sessionVersion` - that is "sign out everywhere" now.
 *
 * The session is a signed cookie, though: deleting it in this browser alone
 * would leave a copy of it valid until it expires. Each login carries a random
 * id (`sid`); logging out records that id here until the session would have
 * expired anyway, and getCurrentUser refuses it.
 *
 * Stored in AppSetting as `session.revoked.<sid>` = expiry in ms, zero-padded
 * so the expired rows can be pruned with a plain string comparison.
 */
const PREFIX = "session.revoked.";
const SID = /^[A-Za-z0-9_-]{16,64}$/;

function stamp(ms: number) {
  return String(Math.max(0, Math.floor(ms))).padStart(15, "0");
}

export async function revokeSession(sid: string | undefined, expiresAtMs: number): Promise<void> {
  if (!sid || !SID.test(sid)) return;
  const now = Date.now();
  await db.appSetting.deleteMany({ where: { key: { startsWith: PREFIX }, value: { lt: stamp(now) } } });
  if (!(expiresAtMs > now)) return;
  const key = PREFIX + sid;
  await db.appSetting.upsert({ where: { key }, create: { key, value: stamp(expiresAtMs) }, update: { value: stamp(expiresAtMs) } });
}

export async function isSessionRevoked(sid: string | undefined): Promise<boolean> {
  if (!sid) return false;
  if (!SID.test(sid)) return true;
  return (await db.appSetting.findUnique({ where: { key: PREFIX + sid }, select: { key: true } })) !== null;
}
