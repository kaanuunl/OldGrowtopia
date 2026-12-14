/** Verifies the permission hierarchy on the real database. The test data is deleted. */
import { loadEnv } from "./load-env";
loadEnv();

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { canActOn, canAssignRole } from "../src/lib/roles";

const db = new PrismaClient();
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

async function main() {
  const pw = await bcrypt.hash("test-parola-1234", 10);
  const made: string[] = [];

  const mk = async (growId: string, role: string) => {
    const u = await db.user.create({
      data: { growId, growIdKey: growId.toLowerCase(), password: pw, role },
    });
    made.push(u.id);
    return u;
  };

  const developerGrowId = process.env.TEST_GROWID ?? "Founder";
  const dev = await db.user.findUniqueOrThrow({ where: { growIdKey: developerGrowId.toLowerCase() } });
  const adminA = await mk("HTestAdminA", "ADMIN");
  const adminB = await mk("HTestAdminB", "ADMIN");
  const player = await mk("HTestPlayer", "PLAYER");

  console.log("Real roles in the database");
  check(`${developerGrowId} DEVELOPER`, dev.role === "DEVELOPER", dev.role);
  check("HTestAdminA ADMIN", adminA.role === "ADMIN");

  console.log("\nAdmin -> Admin (must be forbidden)");
  check("AdminA cannot act on AdminB", !canActOn(adminA, adminB));
  check("AdminA cannot act on the developer", !canActOn(adminA, dev));
  check("AdminA cannot act on themselves", !canActOn(adminA, adminA));

  console.log("\nAdmin -> Player (allowed)");
  check("AdminA can act on a player", canActOn(adminA, player));

  console.log("\nDeveloper (top authority)");
  check("Developer can act on an admin", canActOn(dev, adminA));
  check("Developer can act on a player", canActOn(dev, player));
  check("Developer cannot act on themselves", !canActOn(dev, dev));

  console.log("\nRole assignment");
  check("Developer can assign the ADMIN role", canAssignRole(dev.role, "ADMIN"));
  check("Admin cannot assign the ADMIN role", !canAssignRole(adminA.role, "ADMIN"));
  check("Admin cannot assign the DEVELOPER role", !canAssignRole(adminA.role, "DEVELOPER"));
  check("Nobody can assign DEVELOPER (the developer included)", !canAssignRole(dev.role, "DEVELOPER"));

  await db.user.deleteMany({ where: { id: { in: made } } });
  console.log("\nTest accounts deleted.");
  console.log(`Result: ${pass} passed, ${fail} failed`);
  await db.$disconnect();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
