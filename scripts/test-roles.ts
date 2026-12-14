/** Tests the permission hierarchy rules. */
import { canActOn, canAssignRole, isDeveloper, isStaff, rank, assignableRoles } from "../src/lib/roles";
import { supporterTier } from "../src/lib/supporter-rules";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

const dev = { id: "d1", role: "DEVELOPER" };
const dev2 = { id: "d2", role: "DEVELOPER" };
const admin = { id: "a1", role: "ADMIN" };
const admin2 = { id: "a2", role: "ADMIN" };
const player = { id: "p1", role: "PLAYER" };

console.log("Rank order");
check("DEVELOPER > ADMIN", rank("DEVELOPER") > rank("ADMIN"));
check("ADMIN > PLAYER", rank("ADMIN") > rank("PLAYER"));
check("DEVELOPER counts as staff", isStaff("DEVELOPER"));
check("ADMIN counts as staff", isStaff("ADMIN"));
check("PLAYER is not staff", !isStaff("PLAYER"));
check("Only DEVELOPER is a developer", isDeveloper("DEVELOPER") && !isDeveloper("ADMIN"));

console.log("\nAction permission (ban / mute / edit)");
check("DEVELOPER -> PLAYER can act", canActOn(dev, player));
check("DEVELOPER -> ADMIN can act", canActOn(dev, admin));
check("ADMIN -> PLAYER can act", canActOn(admin, player));
check("ADMIN -> ADMIN CANNOT act", !canActOn(admin, admin2));
check("ADMIN -> DEVELOPER CANNOT act", !canActOn(admin, dev));
check("DEVELOPER -> DEVELOPER CANNOT act", !canActOn(dev, dev2));
check("CANNOT act on oneself (developer)", !canActOn(dev, dev));
check("CANNOT act on oneself (admin)", !canActOn(admin, admin));

console.log("\nRole assignment");
check("DEVELOPER can give the ADMIN role", canAssignRole("DEVELOPER", "ADMIN"));
check("DEVELOPER can give the PLAYER role", canAssignRole("DEVELOPER", "PLAYER"));
check("DEVELOPER CANNOT give the DEVELOPER role", !canAssignRole("DEVELOPER", "DEVELOPER"));
check("ADMIN CANNOT give the ADMIN role", !canAssignRole("ADMIN", "ADMIN"));
check("ADMIN CANNOT give the DEVELOPER role", !canAssignRole("ADMIN", "DEVELOPER"));
check("ADMIN can give the PLAYER role", canAssignRole("ADMIN", "PLAYER"));

console.log("\nAssignable roles");
check("DEVELOPER: PLAYER + ADMIN", assignableRoles("DEVELOPER").join(",") === "PLAYER,ADMIN");
check("ADMIN: only PLAYER", assignableRoles("ADMIN").join(",") === "PLAYER");
check("PLAYER: none", assignableRoles("PLAYER").length === 0);

console.log("\nSupporter / Super Supporter (approved OldToken top-ups)");
const later = new Date(Date.now() + 86_400_000), earlier = new Date(Date.now() - 86_400_000);
check("Free plan: not a Supporter", supporterTier({ role: "PLAYER", plan: "SPROUT", planUntil: null }) === 0);
check("Supporter plan: Supporter", supporterTier({ role: "PLAYER", plan: "VIP", planUntil: later }) === 1);
check("Super Supporter plan: Super Supporter", supporterTier({ role: "PLAYER", plan: "LEGEND", planUntil: later }) === 2);
check("an expired plan: not a Supporter any more", supporterTier({ role: "PLAYER", plan: "LEGEND", planUntil: earlier }) === 0);
check("every staff member is a Super Supporter", supporterTier({ role: "ADMIN", plan: "SPROUT" }) === 2 && supporterTier({ role: "DEVELOPER", plan: "SPROUT" }) === 2);

console.log(`\nResult: ${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
