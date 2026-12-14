/**
 * Verifies bridge reads and writes against a real database.
 *
 * Requires a running game server: checks heartbeat freshness, account
 * reads, inventory blob decoding, and delivery queue round trips.
 */
import { loadEnv } from "./load-env";
loadEnv();

/*
  `server-only` shim.

  The server-only bridge cannot be loaded directly under tsx.
  Other tests use the same shim (see scripts/test-db-encryption.ts).
*/
import Module from "node:module";
const originalRequire = Module.prototype.require;
// @ts-ignore - test shim
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate
  return originalRequire.call(this, id, ...rest);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const {
  decodeInventory,
  gamePeerByName,
  gameServerStatus,
  gameWorldCount,
  gameWorlds,
  pendingGrants,
  queueGrant,
  setGameMute,
} = require("../src/lib/game-db") as typeof import("../src/lib/game-db");

const { gameView, panelWorlds } =
  require("../src/lib/game-view") as typeof import("../src/lib/game-view");

let passed = 0;
let failed = 0;

function check(label: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  [PASS] ${label}`);
  } else {
    failed++;
    console.log(`  [FAIL] ${label}${detail ? ` -> ${detail}` : ""}`);
  }
}

const GROWID = process.env.TEST_GROWID ?? "Founder";

async function main() {
  console.log(`Bridge test -> oldgrowtopia.peer (${GROWID})\n`);

  console.log("1. Stage: inventory decoder");
  {
    // slot_size 16, 3 slot: 18x1, 32x1, 9640x1
    const blob = Buffer.from("1000000003001200010020000100A8250100", "hex");
    const { slotSize, slots } = decodeInventory(blob);
    check("slot_size decoded", slotSize === 16, String(slotSize));
    check("slot count", slots.length === 3, String(slots.length));
    check(
      "item IDs",
      slots[0].id === 18 && slots[1].id === 32 && slots[2].id === 9640,
      JSON.stringify(slots),
    );
    check("malformed blob does not crash", decodeInventory(Buffer.alloc(2)).slots.length === 0);
  }

  console.log("\n2. Stage: server heartbeat");
  {
    const status = await gameServerStatus();
    check("heartbeat row exists", status.ageMs !== null, JSON.stringify(status));
    check("server appears online", status.online, JSON.stringify(status));
    /*
      Heartbeats are written every 10 seconds, but the C++ server refreshes the
      world count only once a minute (site_bridge.cpp beat()), so the world
      changes of a preceding test:server leave it stale. Allow up to 75 seconds.
    */
    let same = false;
    for (let i = 0; i < 75 && !same; i++) {
      same = (await gameServerStatus()).worlds === (await gameWorldCount());
      if (!same) await new Promise((r) => setTimeout(r, 1000));
    }
    check("world count is reported", same);
  }

  console.log("\n3. Stage: account reading");
  const peer = await gamePeerByName(GROWID);
  {
    check("account found", peer !== null);
    if (peer) {
      check("gems are readable", Number.isFinite(peer.gems), String(peer.gems));
      check("level >= 1", peer.level >= 1, String(peer.level));
      check("inventory is populated", peer.inventory.length > 0, JSON.stringify(peer.inventory));
      const worlds = await gameWorlds(peer.uid);
      check("world list is readable", Array.isArray(worlds), JSON.stringify(worlds));
    }
  }

  console.log("\n4. Stage: delivery queue");
  {
    const before = await pendingGrants(GROWID);
    const ok = await queueGrant({ growId: GROWID, gems: 0, reason: "kopru testi" });
    check("written to queue", ok);

    const after = await pendingGrants(GROWID);
    check("pending row count increased", after.length === before.length + 1, `${before.length} -> ${after.length}`);
    check(
      "reason read back",
      after.at(-1)?.reason === "kopru testi",
      JSON.stringify(after.at(-1)),
    );

    /*
      Remove the test row.

      Otherwise the game server treats it as a real delivery and shows
      the player an empty website-delivery notification.
    */
    const mysql = require("mysql2/promise") as typeof import("mysql2/promise");
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    await conn.query("DELETE FROM grant_queue WHERE reason = ?", ["kopru testi"]);
    await conn.end();

    check("test row removed", (await pendingGrants(GROWID)).length === before.length);
  }

  console.log("\n5. Stage: moderation writes");
  {
    const until = new Date(Date.now() + 60_000);
    check("mute written", await setGameMute(GROWID, until));

    const after = await gamePeerByName(GROWID);
    /*
      `instanceof Date` is required.

      The old `after?.mutedUntil !== null && after!.mutedUntil!...` condition
      crashed for accounts never opened in game: `after` is null, `?.` yields
      undefined, and `undefined !== null` passes before `after!` throws.
      The test crashed instead of reporting FAIL and running later stages.
    */
    check(
      "mute read back",
      after?.mutedUntil instanceof Date &&
        Math.abs((after.mutedUntil.getTime() - until.getTime()) / 1000) < 2,
      after ? String(after.mutedUntil) : "account does not exist in game",
    );

    check("mute removed", await setGameMute(GROWID, null));
    const cleared = await gamePeerByName(GROWID);
    check("cleared", cleared?.mutedUntil === null && !cleared?.mutedForever);
  }

  /*
    THE PANEL VIEW.

    Pages read through `gameView`/`panelWorlds`; verify that these carry
    game values through and update the website mirror.
  */
  console.log("\n6. Stage: panel view layer");
  {
    const { PrismaClient } = require("@prisma/client");
    const prisma = new PrismaClient();

    try {
      const user = await prisma.user.findUnique({
        where: { growIdKey: GROWID.toLowerCase() },
        select: { id: true, growId: true, gems: true, level: true, xp: true },
      });
      check("site account exists", Boolean(user), GROWID);

      if (user && peer) {
        const view = await gameView(user);

        check("values came from the GAME", view.source === "game", view.source);
        check("gems match the game", view.gems === peer.gems, `${view.gems} != ${peer.gems}`);
        check("level matches the game", view.level === peer.level, `${view.level} != ${peer.level}`);
        check("inventory carried through", view.inventory.length === peer.inventory.length);

        /* Check the mirror so other pages also show current values. */
        const mirrored = await prisma.user.findUnique({
          where: { id: user.id },
          select: { gems: true, level: true, xp: true },
        });
        check(
          "website mirror matches the game",
          mirrored.gems === peer.gems && mirrored.level === peer.level,
          JSON.stringify(mirrored),
        );

        const worlds = await panelWorlds(user, view);
        const owned = await gameWorlds(peer.uid);
        check(
          "panel world list includes game worlds",
          owned.every((w) => worlds.some((p) => p.name === w.name && p.inGame)),
          JSON.stringify(worlds.map((w) => [w.name, w.inGame])),
        );
      }
    } finally {
      await prisma.$disconnect();
    }
  }

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main();
