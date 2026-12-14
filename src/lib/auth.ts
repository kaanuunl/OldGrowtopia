import { cache } from "react";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { readSession } from "@/lib/session";
import { isSessionRevoked } from "@/lib/session-revocation";
import { decrypt } from "@/lib/crypto";
import { gameModeration } from "@/lib/game-db";
import { endExpiredPlan } from "@/lib/membership";

/**
 * bcrypt cost. 12 (~0.8 s per hash in the container): a stolen database
 * stays expensive to crack. Older cost-10 hashes keep working and are
 * re-hashed at the next successful login (needsRehash).
 */
const BCRYPT_COST = 12;

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_COST);
export const comparePassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

/** A hash made with a lower cost than today's: re-hash it after a successful login. */
export function needsRehash(hash: string): boolean {
  try {
    return bcrypt.getRounds(hash) < BCRYPT_COST;
  } catch {
    return false;
  }
}

/**
 * Compared against when the account does not exist, so a wrong GrowID takes
 * as long as a wrong password (no account enumeration through timing). Same
 * cost as real hashes; the input is random and unknown.
 */
export const TIMING_DUMMY_HASH = "$2b$12$BaAoTQhhUjh3rrRghgzUiuEONlrudC69jJvhRENeo7bVvKIZIqc2m";

export const getCurrentUser = cache(async () => {
  const session = await readSession();
  if (!session || (await isSessionRevoked(session.sid))) return null;
  let user = await db.user.findUnique({ where: { id: session.sub } });
  if (!user || user.sessionVersion !== session.sessionVersion) return null;

  // An expired ban lifts by itself
  if (user.banned && user.bannedUntil && user.bannedUntil < new Date()) {
    await db.user.updateMany({
      where: { id: user.id, banned: true, bannedUntil: { lt: new Date() } },
      data: { banned: false, bannedUntil: null, banReason: null },
    });
    user = await db.user.findUnique({ where: { id: user.id } });
    if (!user || user.sessionVersion !== session.sessionVersion) return null;
  }
  if (user.banned) return null;

  // A paid membership whose period ended returns to Free by itself
  if (user.planUntil && user.planUntil <= new Date() && user.plan !== "SPROUT") {
    await endExpiredPlan(user.id, user.plan);
    user = { ...user, plan: "SPROUT", planUntil: null };
  }

  /* A player banned in the game cannot open a session on the site either (the ban in the game database) */
  if ((await gameModeration(user))?.banned) return null;

  // The email is encrypted in the database; decrypted in the application layer
  return { ...user, email: decrypt(user.email) };
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function logActivity(userId: string, message: string, kind = "INFO") {
  await db.activityLog.create({ data: { userId, message, kind } });
}
