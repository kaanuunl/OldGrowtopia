/**
 * Verifies the game server's heartbeat and the status read.
 *
 *   npm run test:heartbeat
 *
 * The status page used to write "online" for every service, fixed; it
 * looked online even when the game server was down. Now it looks at how
 * fresh the heartbeat is - this test exercises that logic.
 *
 * THE SOURCE OF THE HEARTBEAT CHANGED: it is in the game's own database
 * (`oldgrowtopia.server_status`), written by the game server. So the test
 * does not tamper with the LIVE row - if it did, the game server would
 * overwrite it within 10 seconds and the test would race itself. The
 * decision logic is in the pure `beatVerdict` function; the test exercises
 * it and also checks whether the live read is consistent.
 */
import { loadEnv } from "./load-env";
loadEnv();

import Module from "node:module";
const originalRequire = Module.prototype.require;
// @ts-ignore - test patch
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate
  return originalRequire.call(this, id, ...rest);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const { BEAT_TIMEOUT_MS, beatVerdict, gameStatus } =
  require("../src/lib/game-status") as typeof import("../src/lib/game-status");

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

async function main() {
  const now = Date.now();

  console.log("Heartbeat verdict");
  check("A fresh heartbeat counts as online", beatVerdict(new Date(now - 5_000), true, now));
  check(
    "A stale heartbeat counts as offline",
    !beatVerdict(new Date(now - BEAT_TIMEOUT_MS - 1_000), true, now),
  );
  check(
    "A heartbeat within the limit counts as online",
    beatVerdict(new Date(now - BEAT_TIMEOUT_MS + 2_000), true, now),
  );
  check(
    "After a clean shutdown even a fresh heartbeat is offline",
    !beatVerdict(new Date(now - 1_000), false, now),
  );
  check(
    "Cannot be shown online by setting the clock forward",
    !beatVerdict(new Date(now + 60_000), true, now),
  );
  check("No heartbeat at all means offline", !beatVerdict(null, true, now));

  console.log("\nLive read");
  const live = await gameStatus();
  check("The status can be read", typeof live.online === "boolean", JSON.stringify(live));
  check(
    "A server reported online has a fresh heartbeat",
    !live.online || (live.ageMs !== null && live.ageMs <= BEAT_TIMEOUT_MS),
    JSON.stringify(live),
  );
  check(
    "An offline server counts no players",
    live.online || live.players === 0,
    JSON.stringify(live),
  );

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

void main();
