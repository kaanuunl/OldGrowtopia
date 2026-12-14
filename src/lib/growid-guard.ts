import "server-only";
import { db } from "@/lib/db";
import { looksLike, looksReserved } from "@/lib/reserved-names";

/**
 * Can this GrowID be taken (registering, renaming)?
 *
 * No: a reserved name or a look-alike of one ("Growtopia", "Gr0wtopia",
 * "OldGrowtopia1"), or a look-alike of any staff member's GrowID ("Founder"
 * -> "Founder1", "F0under", "Founderr"). Staff are read from the site (ADMIN,
 * DEVELOPER, FOUNDER) and kept for a minute. A deleted member's GrowID stays
 * taken for good (DeletedGrowId). `exceptUserId`: the account being renamed
 * may keep looking like itself.
 */
let staffCache: { at: number; names: { id: string; growId: string }[] } | null = null;

async function staffNames() {
  if (staffCache && Date.now() - staffCache.at < 60_000) return staffCache.names;
  const names = await db.user.findMany({ where: { role: { in: ["ADMIN", "DEVELOPER", "FOUNDER"] } }, select: { id: true, growId: true } });
  staffCache = { at: Date.now(), names };
  return names;
}

export async function growIdLooksTaken(growId: string, exceptUserId?: string): Promise<boolean> {
  if (looksReserved(growId)) return true;
  /* A deleted member's GrowID never becomes free again */
  if (await db.deletedGrowId.findUnique({ where: { growIdKey: growId.trim().toLowerCase() }, select: { growIdKey: true } })) return true;
  const staff = await staffNames();
  return staff.some((s) => s.id !== exceptUserId && looksLike(growId, s.growId));
}
