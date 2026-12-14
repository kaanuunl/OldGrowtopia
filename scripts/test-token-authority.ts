/**
 * Verifies OldToken authority and the loading flow.
 *
 *   npm run test:token-authority
 *
 * `buyTokensAction` used to increase the balance directly: anyone could
 * submit the form over and over and produce unlimited OldToken for
 * themselves. Now loading happens only with the founder's (DEVELOPER)
 * approval.
 */
import { isDeveloper, isStaff, canActOn, rank } from "../src/lib/roles";

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

const founder = { id: "f", role: "DEVELOPER" };
const admin = { id: "a", role: "ADMIN" };
const admin2 = { id: "a2", role: "ADMIN" };
const player = { id: "p", role: "PLAYER" };

function main() {
  console.log("Hierarchy: top to bottom");
  check("The founder can manage an admin", canActOn(founder, admin));
  check("The founder can manage a player", canActOn(founder, player));
  check("An admin can manage a player", canActOn(admin, player));

  console.log("\nSideways and upward actions are forbidden");
  check("An admin cannot manage another admin", !canActOn(admin, admin2));
  check("An admin cannot manage the founder", !canActOn(admin, founder));
  check("A player cannot manage anyone", !canActOn(player, player) && !canActOn(player, admin));
  check("Nobody can act on themselves", !canActOn(admin, { id: "a", role: "ADMIN" }));

  console.log("\nOldToken authority");
  check("The founder can load tokens", isDeveloper(founder.role));
  check("An admin CANNOT load tokens", !isDeveloper(admin.role));
  check("A player cannot load tokens", !isDeveloper(player.role));

  console.log("\nDefinition of staff");
  check("The founder is staff", isStaff(founder.role));
  check("An admin is staff", isStaff(admin.role));
  check("A player is not staff", !isStaff(player.role));

  console.log("\nRank order");
  check(
    "PLAYER < ADMIN < DEVELOPER",
    rank("PLAYER") < rank("ADMIN") && rank("ADMIN") < rank("DEVELOPER"),
    `${rank("PLAYER")} < ${rank("ADMIN")} < ${rank("DEVELOPER")}`,
  );
  check("An unknown role counts as the lowest", rank("HACKER") === rank("PLAYER"));

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
