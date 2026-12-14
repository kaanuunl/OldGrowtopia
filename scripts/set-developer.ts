/**
 * Creates or updates the developer account.
 *
 *   DEV_GROWID=Founder DEV_PASSWORD=... npx tsx scripts/set-developer.ts
 *
 * DEVELOPER is the top authority: no staff member can act on it.
 */
import { loadEnv } from "./load-env";
loadEnv();

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

const growId = process.env.DEV_GROWID;
const password = process.env.DEV_PASSWORD;

async function main() {
  if (!growId || !password) {
    console.error("Usage: DEV_GROWID=name DEV_PASSWORD=password npx tsx scripts/set-developer.ts");
    process.exit(1);
  }
  if (!/^[A-Za-z0-9_]{3,18}$/.test(growId)) {
    console.error("GrowID must be 3-18 characters: letters, digits and underscore.");
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("The password must be at least 8 characters.");
    process.exit(1);
  }

  const key = growId.toLowerCase();
  const existing = await db.user.findUnique({ where: { growIdKey: key } });

  if (existing) {
    await db.user.update({
      where: { id: existing.id },
      data: {
        growId,
        role: "DEVELOPER",
        password: await bcrypt.hash(password, 12),
        banned: false,
        bannedUntil: null,
        banReason: null,
        mutedUntil: null,
      },
    });
    console.log(`Updated: ${growId} -> DEVELOPER`);
  } else {
    await db.user.create({
      data: {
        growId,
        growIdKey: key,
        password: await bcrypt.hash(password, 12),
        role: "DEVELOPER",
        plan: "LEGEND",
      },
    });
    console.log(`Created: ${growId} (DEVELOPER)`);
  }

  const staff = await db.user.findMany({
    where: { role: { in: ["ADMIN", "DEVELOPER"] } },
    select: { growId: true, role: true },
    orderBy: { role: "desc" },
  });

  console.log("\nStaff:");
  for (const s of staff) console.log(`  ${s.role.padEnd(10)} ${s.growId}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
