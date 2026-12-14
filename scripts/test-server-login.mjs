/**
 * Exercises the C++ server's login flow with a REAL ENet client.
 *
 *   node scripts/test-server-login.mjs
 *
 * Why: login uses two connections and what the client sends in between is
 * decisive. Instead of trying it on a phone and waiting for a screenshot,
 * we walk through the flow here; if something is wrong, a single run shows
 * at which stage it happens.
 *
 * Flow:
 *   1. protocol|225 + ltoken (the site's signed token)  -> OnSendToServer
 *   2. reconnect, requestedName block + token           -> OnSuperMain...
 */
import { lookup } from "node:dns/promises";
import dgram from "node:dgram";
import { Client } from "growtopia.js";
import { PrismaClient } from "@prisma/client";
import { loadEnv } from "./load-env";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import crypto from "node:crypto";
import mysql from "mysql2/promise";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

loadEnv();

const HOST = process.env.SERVER_HOST ?? "127.0.0.1";
/*
 * The ENet client (growtopia.js, Rust) only accepts an IP; given a name it
 * crashes the whole process with "AddrParseError". In Docker the server is
 * reachable as `server`, so the name is resolved to IPv4 before connecting.
 */
let HOST_IP = HOST;
const PORT = Number(process.env.SERVER_PORT ?? 17091);
const GROWID = process.env.TEST_GROWID ?? "Founder";

// The baseline (stages 1–15) shares account setup. Later stages are independent.
// SERVER_STAGES=baseline,16,17 or SERVER_STAGES=26 reruns a selected group.
// An ordinary test:server run must include every regression stage.
const stageSelection = process.env.SERVER_STAGES?.split(",").map((s) => s.trim()).filter(Boolean);
if (stageSelection && (!stageSelection.length || stageSelection.some((s) =>
  s !== "baseline" && !/^(1[6-9]|[2-6][0-9]|[7-9][0-9])$/.test(s)))) {
  throw new Error("SERVER_STAGES must contain baseline and/or stage numbers 16–99.");
}
const runStage = (stage) => !stageSelection || stageSelection.includes(String(stage));


/** pm2 log - we verify from it that the role was applied. */
const LOG_PATH =
  process.env.SERVER_LOG ??
  join(process.env.USERPROFILE ?? process.env.HOME ?? ".",
       ".pm2", "logs", "game-server-out.log");

/**
 * AUTH_SECRET - the site token is signed with this key.
 *
 * `.env` is not read directly: in Docker, or wherever the value comes from
 * the environment, the file is missing and the test used to die with ENOENT.
 * loadEnv fills it in the same order (shell > .env.local > .env).
 */
function authSecret() {
  return process.env.AUTH_SECRET ?? "";
}

/** Token signed in EXACTLY the same format as the site's (role included). */
function mintToken(growId, userId, role = "DEVELOPER") {
  const payload =
    `growId|${growId}\nuserId|${userId}\nrole|${role}\nat|${Date.now()}`;
  const sig = crypto.createHmac("sha256", authSecret()).update(payload).digest("hex");
  return Buffer.from(`${payload}\nsig|${sig}`, "utf8").toString("base64");
}

/** Text packet: 4-byte type + body + NUL. */
function textPacket(body) {
  const buf = Buffer.alloc(4 + Buffer.byteLength(body, "utf8") + 1);
  buf.writeUInt32LE(2, 0);
  buf.write(body, 4, "utf8");
  return buf;
}

/**
 * Extracts readable text from an incoming packet.
 *
 * The argument order of the `raw` event changes between versions;
 * we find whichever argument is the buffer.
 */
function readText(...args) {
  const buf = args.find(
    (a) => Buffer.isBuffer(a) || a instanceof Uint8Array,
  );
  if (!buf) return "";
  return Buffer.from(buf)
    .toString("utf8")
    .replace(/[^\x20-\x7e\n|]/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

/**
 * Decodes function calls (OnXxx, arguments) from raw game packets.
 * The text decoder (readText) cannot read numbers; this is for calls with
 * numeric arguments such as OnPlanterActivated.
 */
function variantCalls(buffers) {
  const out = [];
  for (const raw of buffers ?? []) {
    const buf = Buffer.from(raw);
    if (buf.length < 61 || buf.readUInt32LE(0) !== 4 || buf[4] !== 1) continue;
    let at = 60;
    const n = buf[at++];
    const args = [];
    for (let i = 0; i < n && at + 2 <= buf.length; i++) {
      const idx = buf[at++], type = buf[at++];
      if (type === 2) { const len = buf.readUInt32LE(at); at += 4; args[idx] = buf.toString("utf8", at, at + len); at += len; }
      else if (type === 5) { args[idx] = buf.readUInt32LE(at); at += 4; }
      else if (type === 9) { args[idx] = buf.readInt32LE(at); at += 4; }
      else if (type === 1) { args[idx] = buf.readFloatLE(at); at += 4; }
      else if (type === 3) { args[idx] = [buf.readFloatLE(at), buf.readFloatLE(at + 4)]; at += 8; }
      else if (type === 4) { args[idx] = [buf.readFloatLE(at), buf.readFloatLE(at + 4), buf.readFloatLE(at + 8)]; at += 12; }
      else break;
    }
    out.push(args);
  }
  return out;
}

/** Tile-change echoes from raw game packets: {netid, id, x, y}. */
function tileEchoes(buffers) {
  const out = [];
  for (const raw of buffers ?? []) {
    const buf = Buffer.from(raw);
    if (buf.length < 60 || buf.readUInt32LE(0) !== 4 || buf[4] !== 3) continue;
    out.push({ netid: buf.readInt32LE(8), id: buf.readInt32LE(24), x: buf.readInt32LE(48), y: buf.readInt32LE(52) });
  }
  return out;
}

/** The user ID on the site - it is also written into the token. */
// If not given, it is looked up in the site database by GROWID (see main).
let USER_ID = process.env.TEST_USER_ID ?? "";

/**
 * Body of the FIRST connection: the signed token.
 *
 * The server verifies the token and redirects with `OnSendToServer`.
 */
function stage1Body() {
  return `protocol|225\nltoken|${mintToken(GROWID, USER_ID)}\nplatformID|1\nadc|1\n`;
}

/**
 * Body of the SECOND connection: the block a real client sends.
 *
 * Account verification, the ban check and role assignment run here.
 */
/** First connection with the given SITE ROLE - exercises the permission check. */
function stage1BodyAs(role) {
  return `protocol|225\nltoken|${mintToken(GROWID, USER_ID, role)}\nplatformID|1\nadc|1\n`;
}

function stage2Body() {
  return (
    `requestedName|${GROWID}\nf|1\nprotocol|225\ngame_version|5.55\n` +
    "cbits|1552\nplayer_age|25\nGDPR|1\ncategory|_-5100\ntotalPlaytime|0\n" +
    "klv|0\nhash2|-305319022\nmeta|localhost\nfhash|-716928004\n" +
    "platformID|1\ndeviceVersion|0\ncountry|tr\nhash|-305319022\n" +
    "mac|02:00:00:00:00:00\nwk|NONE0\nlmode|1\nuser|1\ntoken|0\n" +
    "UUIDToken|0\ndoorID|0\naat|2\n"
  );
}

const redirects = new Map(JSON.parse(process.env.CHILD_REDIRECTS ?? "[]"));
let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) { passed++; console.log(`  [PASS] ${name}`); }
  else { failed++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
}

/** The address the server sees for our packets: 127.0.0.1 beside it, the container's own in Docker. */
async function observedSourceIp() {
  const socket = dgram.createSocket("udp4");
  try {
    await new Promise((resolve, reject) => { socket.once("error", reject); socket.connect(PORT, HOST_IP, resolve); });
    return socket.address().address;
  } finally {
    socket.close();
  }
}

async function restartIsolatedServer() {
  if (process.env.TEST_SERVER_RESTART !== "1" || !process.send) return false;
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { process.off("message", receive); reject(new Error("isolated server restart timed out")); }, 45000);
    const receive = (message) => {
      if (message?.type !== "test-server-restarted") return;
      clearTimeout(timeout); process.off("message", receive);
      message.ok ? resolve() : reject(new Error("isolated server restart failed"));
    };
    process.on("message", receive);
    process.send({ type: "test-server-restart" });
  });
  return true;
}

/**
 * Opens a single connection, sends, and collects what comes back.
 *
 * @returns the collected texts
 */
function session(sendBody, waitMs = 4000, gapMs = 1500, finishOnVariant = null) {
  /* Either a single body or an array is accepted - the command test sends a second packet. */
  const bodies = Array.isArray(sendBody) ? sendBody : [sendBody];
  return new Promise((resolve) => {
    const client = new Client({ enet: { ip: "0.0.0.0", port: 0, useNewPacket: { asClient: true } } });
    const seen = [];
    seen.raw = []; // @note raw packets (for variantCalls / tileEchoes)
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      /*
        Stop the client's listen loop. The library runs an endless `service()` loop
        for every client and offers no way to shut it down; once the loops of
        finished sessions pile up, the next session's packets get delayed, and
        packets arriving late in the test were never read.
        A promise that never resolves keeps the loop step waiting forever.
      */
      try { client.host.service = () => new Promise(() => {}); } catch { /* ignore */ }
      for (const call of variantCalls(seen.raw)) {
        if (call[0] === "OnSendToServer" && call[6]) redirects.set(String(call[6]).toLowerCase(), { token: call[2], uid: call[3] });
      }
      resolve(seen);
    };

    client.on("ready", () => client.connect(HOST_IP, PORT));
    client.on("connect", (netID) => {
      bodies.forEach((body, i) => {
        /*
          Packets are sent SPACED APART.

          The second one (chat/command) waits for the first to finish its work:
          a command that arrives before login completes finds `peer` not yet
          loaded, and the permission check runs with an empty role.
        */
        // Buffer: binary game packet (tile_change etc.), text: action packet
        setTimeout(() => {
          if (done) return;
          let packet = body;
          if (typeof body === "string" && body.startsWith("requestedName|") && body.includes("token|0\n")) {
            const name = body.split("\n")[0].split("|")[1].toLowerCase();
            const redirect = redirects.get(name);
            if (redirect) packet = body.replace("token|0\n", `token|${redirect.token}\n`).replace("user|1\n", `user|${redirect.uid}\n`);
          }
          try { client.send(netID, 0, Buffer.isBuffer(packet) ? packet : textPacket(packet)); }
          catch { finish(); } // @note if the server dropped the connection, do not crash the test; the check fails normally
        }, i * gapMs);
      });
    });
    client.on("raw", (...args) => {
      const buf = args.find((a) => Buffer.isBuffer(a) || a instanceof Uint8Array);
      if (buf) seen.raw.push(Buffer.from(buf));
      const text = readText(...args);
      if (text) seen.push(text);
      if (buf && finishOnVariant && variantCalls([Buffer.from(buf)]).some(call => call[0] === finishOnVariant)) finish();
    });
    client.on("error", () => finish());

    client.listen();
    setTimeout(finish, Math.max(waitMs, bodies.length * gapMs + 500));
  });
}

/**
 * Session in a separate Node process - so that two players are REALLY in the
 * game at the same time. With two clients in the same process, the second
 * one's packets were delayed until the first left (test client library).
 */
function childSession(bodies, waitMs, delayMs = 0, gapMs = 1500) {
  return new Promise((resolve) => {
    const payload = JSON.stringify(bodies.map((b) => (Buffer.isBuffer(b) ? { hex: b.toString("hex") } : b)));
    const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), "--child"], {
      env: { ...process.env, CHILD_REDIRECTS: JSON.stringify([...redirects]), CHILD_BODIES: payload, CHILD_WAIT: String(waitMs), CHILD_DELAY: String(delayMs), CHILD_GAP: String(gapMs) },
      stdio: ["ignore", "pipe", "inherit"],
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("close", () => {
      /* Output: {"seen":[...],"raw":["hex",...]} - an array is returned for old callers, raw packets are in .raw */
      try {
        const parsed = JSON.parse(out.slice(out.lastIndexOf("CHILD_RESULT:") + "CHILD_RESULT:".length));
        const seen = parsed.seen ?? [];
        seen.raw = (parsed.raw ?? []).map((h) => Buffer.from(h, "hex"));
        resolve(seen);
      } catch { console.error("Child session did not return a result:", out.length, "bytes"); const e = []; e.raw = []; resolve(e); }
    });
  });
}

async function main() {
  HOST_IP = (await lookup(HOST, { family: 4 })).address;
  if (process.argv.includes("--child")) {
    const bodies = JSON.parse(process.env.CHILD_BODIES ?? "[]").map((b) => (typeof b === "string" ? b : Buffer.from(b.hex, "hex")));
    const delay = Number(process.env.CHILD_DELAY ?? 0);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    const seen = await session(bodies, Number(process.env.CHILD_WAIT ?? 10000), Number(process.env.CHILD_GAP ?? 1500));
    await new Promise((resolve) => process.stdout.write("CHILD_RESULT:" + JSON.stringify({ seen, raw: (seen.raw ?? []).map((b) => b.toString("hex")) }), resolve));
    process.exit(0);
  }
  if (!USER_ID) {
    const db = new PrismaClient();
    const user = await db.user.findUnique({
      where: { growIdKey: GROWID.toLowerCase() },
      select: { id: true },
    });
    await db.$disconnect();
    USER_ID = user?.id ?? "";
  }
  console.log(`C++ server login test -> ${HOST}:${PORT} (${GROWID})\n`);

  const secret = authSecret();
  check("AUTH_SECRET could be read", secret.length > 0, `${secret.length} characters`);

  if (runStage("baseline")) {
  console.log("\n1. Stage: protocol + signed ltoken");
  const first = await session(stage1Body());

  const joined = first.join("\n");
  check("server responded", first.length > 0, `${first.length} packets`);
  check(
    "OnSendToServer arrived",
    /OnSendToServer/.test(joined),
    joined.slice(0, 160) || "(no response)",
  );

  // To find the token inside OnSendToServer we look at the raw data;
  // text cleanup can corrupt numbers, so we search within the block.
  const redirect = joined.match(/OnSendToServer/) ? joined : "";
  if (!redirect) {
    console.log("\nStage 1 did not pass, stage 2 skipped.");
  } else {
    console.log("\n2. Stage: requestedName block (after the redirect)");
    /*
      Same field order as the block a real client sends. Since we cannot read
      the `token` value from the server, a fallback by name is tried - the
      server should be expecting a login whose signature was verified seconds ago.
    */
    const second = await session(stage2Body(), 5000);
    const text2 = second.join("\n");

    check("server responded", second.length > 0, `${second.length} packets`);
    check(
      "login accept packet arrived",
      /OnSuperMainStartAcceptLogon/.test(text2),
      text2.slice(0, 200) || "(no response)",
    );
    check("logon_fail did not arrive", !/logon_fail/.test(text2));
  }

  /*
    Security: entering that account must be impossible WITHOUT a signed token.

    In the original version of the C++ server `peer::load` never verified the
    password; for an existing GrowID the account was simply opened as it was,
    so anyone who knew the name could become the founder.
  */
  console.log("\n3. Stage: login without a token (must be rejected)");
  {
    const body =
      `tankIDName|${GROWID}\ntankIDPass|wrong\nrequestedName|\nf|1\nprotocol|225\n` +
      "game_version|5.55\ncbits|1552\nplayer_age|25\nGDPR|1\n" +
      "country|tr\nlmode|1\nuser|0\ntoken|0\ndoorID|0\naat|2\n";

    const third = await session(body, 5000);
    const text3 = third.join("\n");

    check(
      "login with a wrong password was NOT accepted",
      !/OnSuperMainStartAcceptLogon/.test(text3),
      text3.slice(0, 160) || "(no response)",
    );
  }

  /*
    Was the role really applied?

    On every login the server prints `[login] <name> role=<site role>(<number>) ...`.
    We sent DEVELOPER in the token; on the game side it must be 2
    (::DEVELOPER) - otherwise name color, lock bypass and moderator
    flags do not work.
  */
  console.log("\n4. Stage: was the role applied (server log)");
  {
    /*
      The log is read from pm2's file; if the server was started by hand with
      `npm run server`, that file does NOT exist at all. `readFileSync` used to
      be called directly and the test crashed here with ENOENT, never reaching
      stage 5 (does a ban from the site work in the game). If there is no log,
      only this one check is skipped and the others keep running.

      For a log somewhere else: SERVER_LOG=<path> npm run test:server
    */
    let log = null;
    try {
      log = readFileSync(LOG_PATH, "utf8").split(/\r?\n/);
    } catch {
      log = null;
    }

    if (!log) {
      console.log(`  [SKIPPED] server log not found: ${LOG_PATH}`);
      console.log("            (if it runs outside pm2, give the path with SERVER_LOG)");
    } else {
      const lines = log.filter((l) => l.includes("[login]")).slice(-4);
      const hit = lines.find((l) => /role=DEVELOPER\(2\)/.test(l));
      check("role was applied as DEVELOPER", Boolean(hit), lines.join(" | ") || "(no login line)");
    }
  }

  /*
    IS A BAN ISSUED ON THE SITE ENFORCED IN THE GAME?

    The panel's ban is written to the game's `peer` row; the game server
    reads it at login and refreshes it every ten seconds. Previously the ban
    existed only on the site: a player shown as "banned" in the panel kept
    playing in the game.
  */
  console.log("\n5. Stage: does a ban from the site work in the game");
  {
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });

    const [rows] = await conn.query(
      "SELECT banned_until, ban_reason FROM peer WHERE growid = ?",
      [GROWID],
    );
    const before = rows[0] ?? { banned_until: 0, ban_reason: null };

    try {
      await conn.query(
        "UPDATE peer SET banned_until = ?, ban_reason = ? WHERE growid = ?",
        [Math.floor(Date.now() / 1000) + 600, "bridge test", GROWID],
      );

      /* First connection: the token is valid, so the redirect is still given. */
      const redirect = await session(stage1Body(), 5000);

      /* Second connection: the ban must be enforced here. */
      const attempt = await session(stage2Body(), 5000);
      const text = attempt.join("\n");

      check("redirect still worked", /OnSendToServer/.test(redirect.join("\n")));
      check(
        "banned account was NOT let into the game",
        !/OnSuperMainStartAcceptLogon/.test(text),
        text.slice(0, 160) || "(no response)",
      );
      check("ban was reported", /logon_fail|banned/i.test(text), text.slice(0, 160) || "(no response)");
    } finally {
      /* The test must leave no trace - the previous state is restored. */
      await conn.query(
        "UPDATE peer SET banned_until = ?, ban_reason = ? WHERE growid = ?",
        [before.banned_until ?? 0, before.ban_reason ?? null, GROWID],
      );
      await conn.end();
    }
  }

  console.log("\n6. Stage: login works again once the ban is lifted");
  {
    await session(stage1Body(), 5000);
    const again = await session(stage2Body(), 5000);
    check(
      "account whose ban was lifted can log in",
      /OnSuperMainStartAcceptLogon/.test(again.join("\n")),
      again.join("\n").slice(0, 160) || "(no response)",
    );
  }

  /*
    IN-GAME STAFF COMMAND.

    The in-game counterpart of the site's admin panel: same operation, same
    hierarchy rule, SAME row. As founder we type `/ban` and verify that the
    target's game record changed; then we try the same command in the
    player role and see that it is rejected.
  */
  console.log("\n7. Stage: in-game staff commands");
  {
    const TARGET = process.env.TEST_TARGET ?? "trial";

    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });

    /* The role of the account the test opened gets restored - entering with a PLAYER token lowers it. */
    const [selfRows] = await conn.query("SELECT role FROM peer WHERE growid = ?", [GROWID]);
    const selfRole = selfRows[0]?.role ?? 0;

    const banStamp = async () => {
      const [rows] = await conn.query(
        "SELECT banned_until, ban_reason FROM peer WHERE growid = ?",
        [TARGET],
      );
      return rows[0] ?? { banned_until: 0, ban_reason: null };
    };

    /*
      If the target account does not exist, the test creates it and deletes it
      at the end. It used to rely on a `deneme` account created by hand on the
      local machine; on a clean setup (Docker, new VDS) there was no such player.
    */
    const [created] = await conn.query(
      "INSERT IGNORE INTO peer (growid, role) VALUES (?, 0)",
      [TARGET],
    );
    const ownsTarget = created.affectedRows === 1;

    try {
      await conn.query("UPDATE peer SET banned_until = 0, ban_reason = NULL WHERE growid = ?", [TARGET]);

      /* --- As founder --- */
      await session(stage1BodyAs("DEVELOPER"), 2500);
      const asStaff = await session(
        [stage2Body(), `action|input\n|text|/serverban ${TARGET} 5 bridge test\n`],
        6000,
      );

      const banned = await banStamp();
      check(
        "command banned the target in the database",
        Number(banned.banned_until ?? 0) > Math.floor(Date.now() / 1000),
        `banned_until=${banned.banned_until}`,
      );
      check("reason was recorded", banned.ban_reason === "bridge test", String(banned.ban_reason));
      check(
        "result was reported to the staff member",
        /banned/i.test(asStaff.join("\n")),
        asStaff.join("\n").slice(-220) || "(no response)",
      );

      /* --- As a player: must be rejected --- */
      await conn.query("UPDATE peer SET banned_until = 0, ban_reason = NULL WHERE growid = ?", [TARGET]);

      await session(stage1BodyAs("PLAYER"), 2500);
      const asPlayer = await session(
        [stage2Body(), `action|input\n|text|/serverban ${TARGET} 5 unauthorized\n`],
        6000,
      );

      const after = await banStamp();
      check(
        "unauthorized player could NOT ban",
        Number(after.banned_until ?? 0) === 0,
        `banned_until=${after.banned_until}`,
      );
      // A staff command answers a player exactly like an unknown command (it does not reveal itself)
      check(
        "unauthorized player got the unknown-command answer",
        /Unknown command/.test(asPlayer.join("\n")) && !/for staff only/i.test(asPlayer.join("\n")),
        asPlayer.join("\n").slice(-220) || "(no response)",
      );
    } finally {
      if (ownsTarget) await conn.query("DELETE FROM peer WHERE growid = ?", [TARGET]);
      else await conn.query("UPDATE peer SET banned_until = 0, ban_reason = NULL WHERE growid = ?", [TARGET]);
      await conn.query("UPDATE peer SET role = ? WHERE growid = ?", [selfRole, GROWID]);
      await conn.end();
    }
  }

  /*
    MARKET ESCROW.

    When the site opens a listing it queues a row with a NEGATIVE count; while
    the player is in a world the server takes the item from the inventory. An
    item not in the inventory or not tradable must NOT be taken (no duplication);
    a row cancelled before the server claims it must never be applied.
  */
  console.log("\n8. Stage: market escrow (bridge)");
  {
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    const stamp = Date.now().toString(36);
    const DIRT = 2;
    const FIST = 18;
    const rows = [
      ["give", 10, DIRT],
      ["escrow-ok", -4, DIRT],
      ["escrow-missing", -500, DIRT],
      ["escrow-untradeable", -1, FIST],
      ["cancelled", 1, DIRT],
    ];
    const now = Math.floor(Date.now() / 1000);
    for (const [name, count, item] of rows) {
      await conn.query(
        "INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES (?, 0, ?, ?, 'test', ?, ?)",
        [GROWID, item, count, now, `test:${name}:${stamp}`],
      );
    }
    // Same statement as the cancel on the site side (src/lib/game-db.ts cancelPendingGrant)
    const [cancel] = await conn.query(
      "UPDATE grant_queue SET applied_at = -1, result = 3 WHERE ref = ? AND applied_at = 0",
      [`test:cancelled:${stamp}`],
    );
    check("unclaimed row could be cancelled", cancel.affectedRows === 1);

    // Log in and join a world; the bridge delivers every 10 seconds
    await session(stage1Body(), 2500);
    const seen = await session(
      [stage2Body(), "action|enter_game\n", `action|join_request\nname|ESCROWTEST\ninvitedWorld|0\n`],
      16000,
    );

    const [result] = await conn.query(
      "SELECT ref, result, applied_at FROM grant_queue WHERE ref LIKE ?",
      [`test:%:${stamp}`],
    );
    const by = Object.fromEntries(result.map((r) => [r.ref.split(":")[1], r]));
    check("item was delivered", by.give?.result === 1, JSON.stringify(by.give));
    check("item in the inventory was taken into escrow", by["escrow-ok"]?.result === 1, JSON.stringify(by["escrow-ok"]));
    check("item not in the inventory was NOT taken", by["escrow-missing"]?.result === 2, JSON.stringify(by["escrow-missing"]));
    check("untradeable item was NOT taken", by["escrow-untradeable"]?.result === 2, JSON.stringify(by["escrow-untradeable"]));
    check(
      "cancelled row was not applied",
      by.cancelled?.result === 3 && Number(by.cancelled?.applied_at) === -1,
      JSON.stringify(by.cancelled),
    );
    check("player was notified of the escrow", /moved into market escrow/.test(seen.join("\n")));

    // Take the test items back: 10 given, 4 in escrow -> 6 left
    await conn.query(
      "INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES (?, 0, ?, -6, 'test cleanup', ?, ?)",
      [GROWID, DIRT, now, `test:cleanup:${stamp}`],
    );
    await session(stage1Body(), 2500);
    await session([stage2Body(), "action|enter_game\n", `action|join_request\nname|ESCROWTEST\ninvitedWorld|0\n`], 14000);
    await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${stamp}`]);
    await conn.end();
  }

  /*
    EXPLOIT PACKETS.

    A client can send hand-crafted packets. In the previous version:
    `/find` gave everyone 200 of any requested item, a dialog reply worked
    even without the command being typed, an item not in the inventory could
    be dropped on the floor (duplication) and an out-of-world coordinate
    crashed the server. All must be rejected; the server must stay up.
  */
  console.log("\n9. Stage: unauthorized and malformed packets");
  {
    // A new world on every run: items dropped by a previous run must not skew the result
    const exploitTag = Date.now().toString(36).slice(-6);
    const EXPLOIT_WORLD = "EXPLOIT" + exploitTag.toUpperCase();
    const EXPLOITER = "Probe" + exploitTag;
    const exploitStage1 = () => `protocol|225\nltoken|${mintToken(EXPLOITER, "test-" + EXPLOITER, "PLAYER")}\nplatformID|1\nadc|1\n`;
    const exploitStage2 = () => `requestedName|${EXPLOITER}\n` + stage2Body().split("\n").slice(1).join("\n");
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    const WORLD_LOCK = 242;
    const inventory = async () => {
      const [rows] = await conn.query("SELECT inventory FROM peer WHERE growid = ?", [EXPLOITER]);
      const blob = rows[0]?.inventory;
      const out = new Map();
      if (!blob || blob.length < 6) return out;
      const count = blob.readInt16LE(4);
      for (let i = 0; i < count; i++) out.set(blob.readInt16LE(6 + i * 4), blob.readInt16LE(8 + i * 4));
      return out;
    };
    // For measuring: an item the account does NOT own (a count already full at 200 could not rise)
    const SPAWN_PROBE = 1458;
    const locksBefore = (await inventory()).get(SPAWN_PROBE) ?? 0;

    try {
      await session(exploitStage1(), 2500);
      const asPlayer = await session(
        [
          exploitStage2(),
          "action|enter_game\n",
          `action|join_request\nname|${EXPLOIT_WORLD}\ninvitedWorld|0\n`,
          "action|input\n|text|/find\n",
          "action|input\n|text|/ghost\n",
          // A dialog reply sent without typing /find first: 200 Golden Heart Crystal
          `action|dialog_return\ndialog_name|find_item\nbuttonClicked|searchableItemListButton_${SPAWN_PROBE}_0_-1\n`,
          // drop an item that is not in the inventory (Diamond Lock)
          "action|dialog_return\ndialog_name|drop_item\nitemID|1796\ncount|200\n",
          // out-of-world coordinate: used to cause a memory overflow / crash
          "action|dialog_return\ndialog_name|sign_edit\ntilex|99999\ntiley|99999\nsign_text|x\n",
          "action|dialog_return\ndialog_name|lock_edit\ntilex|-5000\ntiley|70000\ncheckbox_public|1\n",
          "action|dialog_return\ndialog_name|gateway_edit\ntilex|1\ntiley|1\ncheckbox_public|\n",
          // Quit: inventory and world can be read from the database ONLY once saved
          "action|quit\n",
        ],
        20000,
      );
      const text = asPlayer.join("\n");
      check("/find is closed to players", /Unknown command/.test(text) && !/for staff only/i.test(text));
      check("/find and /ghost were both rejected as unknown commands", (text.match(/Unknown command/g) ?? []).length >= 2);

      // Inventory and world are written on exit (the session ended with `action|quit`)
      await new Promise((r) => setTimeout(r, 1500));
      const locksAfter = (await inventory()).get(SPAWN_PROBE) ?? 0;
      check("no item was CREATED via the dialog reply", locksAfter <= locksBefore, `${locksBefore} -> ${locksAfter}`);

      const [objects] = await conn.query("SELECT objects FROM world WHERE name = ?", [EXPLOIT_WORLD]);
      const blob = objects[0]?.objects;
      check(
        "item not in the inventory was NOT dropped to the floor",
        !blob || !Buffer.from(blob).includes(Buffer.from([0x04, 0x07])), // 1796 = 0x0704 (LE)
      );

      // Is the server still up: a new login must get a response
      const alive = await session(stage1Body(), 3000);
      check("server still up after the malformed packets", /OnSendToServer/.test(alive.join("\n")));
    } finally {
      await conn.query("DELETE FROM game_sessions WHERE growid = ?", [EXPLOITER]);
      await conn.query("DELETE FROM security_events WHERE growid = ?", [EXPLOITER]);
      await conn.query("DELETE FROM peer WHERE growid = ?", [EXPLOITER]);
      await conn.query("DELETE FROM world WHERE name = ?", [EXPLOIT_WORLD]);
      await conn.end();
    }
  }

  /*
    DISPLAY BLOCK AND VENDING MACHINE (end to end, including save/load).

    Previously the machine's buttons did not work, an item put into the display
    was written over the block, and neither was ever saved to the world record.
  */
  console.log("\n10. Stage: Display Block and Vending Machine");
  {
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    const WORLD = "VENDTEST" + Date.now().toString(36).slice(-4).toUpperCase();
    const BUYER = "Buyer" + Date.now().toString(36).slice(-4);
    // The seller is also new and empty on every run: a full inventory (200 WL) must not block collecting
    const SELLER = "Seller" + Date.now().toString(36).slice(-4);
    const sellerStage1 = () => `protocol|225\nltoken|${mintToken(SELLER, "test-seller", "PLAYER")}\nplatformID|1\nadc|1\n`;
    const VENDING = 2978, DISPLAY = 2946, DIRT = 2, WL = 242, WRENCH = 32;
    const now = Math.floor(Date.now() / 1000);
    const grant = (growid, item, count, tag) =>
      conn.query("INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES (?, 0, ?, ?, 'test', ?, ?)",
        [growid, item, count, now, `test:${tag}:${WORLD}`]);
    /** Binary game packet: 60 bytes, i32[0]=4, [1]=type, [6]=item, [12..13]=tile */
    const gamePacket = (type, id, x, y) => {
      const b = Buffer.alloc(60);
      b.writeInt32LE(4, 0); b.writeInt32LE(type, 4); b.writeInt32LE(id, 24);
      b.writeInt32LE(x, 48); b.writeInt32LE(y, 52);
      return b;
    };
    const join = (world) => [
      `requestedName|${SELLER}\n` + stage2Body().split("\n").slice(1).join("\n"),
      "action|enter_game\n", `action|join_request\nname|${world}\ninvitedWorld|0\n`,
    ];
    const readWorld = async () => {
      const [rows] = await conn.query("SELECT blocks, vendings, displays FROM world WHERE name = ?", [WORLD]);
      return rows[0];
    };
    const inventoryOf = async (growid) => {
      const [rows] = await conn.query("SELECT inventory FROM peer WHERE growid = ?", [growid]);
      const blob = rows[0]?.inventory; const out = new Map();
      if (!blob || blob.length < 6) return out;
      for (let i = 0; i < blob.readInt16LE(4); i++) out.set(blob.readInt16LE(6 + i * 4), blob.readInt16LE(8 + i * 4));
      return out;
    };

    try {
      // 1) Create the world and collect the deliveries (the bridge runs every 10 s)
      await grant(SELLER, VENDING, 1, "v"); await grant(SELLER, DISPLAY, 1, "d"); await grant(SELLER, DIRT, 20, "dirt");
      await session(sellerStage1(), 2500);
      await session([...join(WORLD), ...Array(8).fill("action|input\n|text|/time\n"), "action|quit\n"], 20000);

      const dirtBefore = (await inventoryOf(SELLER)).get(DIRT) ?? 0;
      check("seller received the Dirt delivery", dirtBefore === 20, String(dirtBefore));

      // Find the main door in the world record (a new world has extra data only for the door)
      const blocks = (await readWorld())?.blocks;
      check("new world was saved", !!blocks && blocks.length >= 48000, String(blocks?.length));
      let door = null;
      for (let i = 0, at = 0; i < 6000 && at + 8 <= blocks.length; i++) {
        const fg = blocks.readInt16LE(at); at += 8;
        if (fg === 6) { door = { x: i % 100, y: Math.floor(i / 100) }; at += 2 + blocks.readInt16LE(at) + 1; }
      }
      check("main door was found", !!door, JSON.stringify(door));
      /** Foreground block of a tile - the door's 3-byte extra data shifts the following tiles. */
      const fgAt = (blob, x, y) => {
        for (let i = 0, at = 0; i < 6000 && at + 8 <= blob.length; i++) {
          const fg = blob.readInt16LE(at);
          if (i === y * 100 + x) return fg;
          at += 8;
          if (fg === 6) at += 2 + blob.readInt16LE(at) + 1; // @note door label: i16 length + text + \0
        }
        return -1;
      };
      const dx = door.x < 95 ? 1 : -1;
      const V = { x: door.x + dx, y: door.y }, D = { x: door.x + 2 * dx, y: door.y };

      // 2) Seller: place machine + display, 1 Dirt into the display, the remaining 19 into the machine, price 3
      await session(sellerStage1(), 2500);
      const seller = await session([
        ...join(WORLD),
        gamePacket(3, VENDING, V.x, V.y),
        gamePacket(3, DISPLAY, D.x, D.y),
        gamePacket(3, DIRT, D.x, D.y),
        gamePacket(3, WRENCH, V.x, V.y),
        `action|dialog_return\ndialog_name|vending\ntilex|${V.x}\ntiley|${V.y}\nstockitem|${DIRT}\n`,
        `action|dialog_return\ndialog_name|vending\ntilex|${V.x}\ntiley|${V.y}\nbuttonClicked|updateprice\nsetprice|3\n`,
        "action|quit\n",
      ], 17500);
      check("machine window opened", /end_dialog\|vending/.test(seller.join("\n")), seller.join(" / ").replace(/\s+/g, " ").slice(-600));

      const decodeV = (blob) => {
        if (!blob || blob.length < 4) return [];
        const out = [];
        for (let i = 0, at = 4; i < blob.readInt32LE(0); i++, at += 22)
          out.push({ x: blob.readInt16LE(at), y: blob.readInt16LE(at + 2), item: blob.readInt16LE(at + 4), stock: blob.readInt32LE(at + 6), price: blob.readInt32LE(at + 10), earned: blob.readInt32LE(at + 14), owner: blob.readInt32LE(at + 18) });
        return out;
      };
      const decodeD = (blob) => {
        if (!blob || blob.length < 4) return [];
        const out = [];
        for (let i = 0, at = 4; i < blob.readInt32LE(0); i++, at += 8)
          out.push({ x: blob.readInt16LE(at), y: blob.readInt16LE(at + 2), id: blob.readInt32LE(at + 4) });
        return out;
      };
      let w = await readWorld();
      const m1 = decodeV(w.vendings)[0], d1 = decodeD(w.displays)[0];
      check("item is recorded in the display", d1?.id === DIRT && d1.x === D.x, JSON.stringify(d1));
      check("display block is in place (not written over)", fgAt(w.blocks, D.x, D.y) === DISPLAY, String(fgAt(w.blocks, D.x, D.y)));
      // ALL the Dirt in the inventory goes into the machine (1 is in the display)
      check("machine holds the inventory's Dirt, price 3", m1?.item === DIRT && m1.stock === dirtBefore - 1 && m1.price === 3, `${dirtBefore} -> ${JSON.stringify(m1)}`);

      // 3) Buyer: receives 10 WL, then buys 2 Dirt (6 WL)
      await grant(BUYER, WL, 10, "buyer");
      const asBuyer = (body) => `protocol|225\nltoken|${mintToken(BUYER, "test-buyer", "PLAYER")}\nplatformID|1\nadc|1\n`;
      const buyerJoin = [
        `requestedName|${BUYER}\n` + stage2Body().split("\n").slice(1).join("\n"),
        "action|enter_game\n", `action|join_request\nname|${WORLD}\ninvitedWorld|0\n`,
      ];
      await session(asBuyer(), 2500);
      await session([...buyerJoin, ...Array(7).fill("action|input\n|text|/time\n"), "action|quit\n"], 20000);
      await session(asBuyer(), 2500);
      // Buy 2: the amount window, then the Purchase Confirmation (the client returns the window's hidden fields)
      const buyerSaw = await session([...buyerJoin, gamePacket(3, WRENCH, V.x, V.y),
        `action|dialog_return\ndialog_name|vending\ntilex|${V.x}\ntiley|${V.y}\nexpectprice|3\nexpectitem|${DIRT}\nbuttonClicked|buy\nbuycount|2\n`,
        `action|dialog_return\ndialog_name|vending_confirm\ntilex|${V.x}\ntiley|${V.y}\nbuycount|2\nexpectprice|3\nexpectitem|${DIRT}\n`,
        "action|quit\n"], 17500);
      check("purchase asks for confirmation first", /Purchase Confirmation/.test(buyerSaw.join("\n")), buyerSaw.join(" / ").slice(-400));

      w = await readWorld();
      const m2 = decodeV(w.vendings)[0];
      check("sale: stock dropped by 2, earnings 6 WL", m2?.stock === m1.stock - 2 && m2.earned === 6, JSON.stringify(m2));
      const inv = await inventoryOf(BUYER);
      check("buyer got 2 Dirt, paid 6 WL", inv.get(DIRT) === 2 && inv.get(WL) === 4, JSON.stringify([...inv]));

      // 4) A machine with stock cannot be broken; the seller collects the earnings
      await session(sellerStage1(), 2500);
      await session([
        ...join(WORLD),
        gamePacket(3, 18, V.x, V.y), gamePacket(3, 18, V.x, V.y), gamePacket(3, 18, V.x, V.y), gamePacket(3, 18, V.x, V.y),
        gamePacket(3, WRENCH, V.x, V.y),
        `action|dialog_return\ndialog_name|vending\ntilex|${V.x}\ntiley|${V.y}\nbuttonClicked|collect\n`,
        "action|quit\n",
      ], 15500);
      w = await readWorld();
      const m3 = decodeV(w.vendings)[0];
      check("machine with stock was not broken", fgAt(w.blocks, V.x, V.y) === VENDING, String(fgAt(w.blocks, V.x, V.y)));
      check("earnings were collected", m3?.earned === 0 && m3.stock === m1.stock - 2, JSON.stringify(m3));
    } finally {
      await conn.query("DELETE FROM world WHERE name = ?", [WORLD]);
      await conn.query("DELETE FROM peer WHERE growid IN (?, ?)", [BUYER, SELLER]);
      await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${WORLD}`]);
      await conn.end();
    }
  }

  /*
    TREE HARVEST, MAGPLANT AND CLOTHING.

    A player reported: a broken tree drops no gems/seeds/blocks, the Magplant
    does not collect, and the last worn clothing is not remembered. Tested end
    to end: plant a seed -> (in the save) grow it -> punch it -> what drops to
    the floor and the count in the machine are read from the database.
  */
  console.log("\n11. Stage: tree harvest, Magplant, clothing");
  {
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    const WORLD = "FARMTEST" + Date.now().toString(36).slice(-4).toUpperCase();
    const FARMER = "Farmer" + Date.now().toString(36).slice(-4);
    const MAGPLANT = 5638, DIRT = 2, DIRT_SEED = 3, JEANS = 48, WRENCH = 32, FIST = 18, GEM = 112;
    const now = Math.floor(Date.now() / 1000);
    const stage1 = () => `protocol|225\nltoken|${mintToken(FARMER, "test-farmer", "PLAYER")}\nplatformID|1\nadc|1\n`;
    const join = () => [
      `requestedName|${FARMER}\n` + stage2Body().split("\n").slice(1).join("\n"),
      "action|enter_game\n", `action|join_request\nname|${WORLD}\ninvitedWorld|0\n`,
    ];
    const gamePacket = (type, id, x, y) => {
      const b = Buffer.alloc(60);
      b.writeInt32LE(4, 0); b.writeInt32LE(type, 4); b.writeInt32LE(id, 24);
      b.writeInt32LE(x, 48); b.writeInt32LE(y, 52);
      return b;
    };
    const readWorld = async () => (await conn.query("SELECT blocks, objects, magplants FROM world WHERE name = ?", [WORLD]))[0][0];
    /** Walks the tiles: the extra data of doors (label) and seeds (u32 time + u8 fruit) shifts the offsets. */
    const walk = (blob) => {
      const tiles = [];
      for (let i = 0, at = 0; i < 6000 && at + 8 <= blob.length; i++) {
        const fg = blob.readInt16LE(at); at += 8;
        const t = { i, x: i % 100, y: Math.floor(i / 100), fg };
        if (fg === 6) at += 2 + blob.readInt16LE(at) + 1;
        else if (fg === DIRT_SEED) { t.treeAt = at; at += 5; }
        tiles.push(t);
      }
      return tiles;
    };
    const objectsOf = (blob) => {
      const out = [];
      if (!blob || blob.length < 12 || blob.readUInt32LE(0) !== 0xffffffff) return out;
      for (let i = 0, at = 12; i < blob.readUInt32LE(8); i++, at += 16) out.push({ id: blob.readInt16LE(at), count: blob.readInt16LE(at + 10) });
      return out;
    };
    const magplantsOf = (blob) => {
      const out = [];
      if (!blob || blob.length < 4) return out;
      for (let i = 0, at = 4; i < blob.readInt32LE(0); i++, at += 18)
        out.push({ x: blob.readInt16LE(at), y: blob.readInt16LE(at + 2), item: blob.readInt16LE(at + 4), amount: blob.readInt32LE(at + 6) });
      return out;
    };
    /** The server's save can lag (it is written on exit): wait until the condition holds. */
    const waitFor = async (fn, ms = 15000) => {
      const until = Date.now() + ms;
      let last;
      while (Date.now() < until) {
        last = await fn();
        if (last) return last;
        await new Promise((r) => setTimeout(r, 500));
      }
      return last;
    };
    const treesIn = async () => walk(Buffer.from((await readWorld()).blocks)).filter((t) => t.treeAt !== undefined).length;
    /** Makes the saved tree "planted long ago" - the growth time is not waited out. */
    const ripen = async () => {
      if (!(await waitFor(treesIn))) return 0;
      const w = await readWorld();
      const blocks = Buffer.from(w.blocks);
      let n = 0;
      for (const t of walk(blocks)) if (t.treeAt !== undefined) { blocks.writeUInt32LE(1, t.treeAt); blocks.writeUInt8(3, t.treeAt + 4); n++; }
      await conn.query("UPDATE world SET blocks = ? WHERE name = ?", [blocks, WORLD]);
      return n;
    };

    try {
      for (const [item, count] of [[MAGPLANT, 1], [DIRT_SEED, 5], [JEANS, 1]])
        await conn.query("INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES (?, 0, ?, ?, 'test', ?, ?)",
          [FARMER, item, count, now, `test:${item}:${WORLD}`]);
      await session(stage1(), 2500);
      await session([...join(), ...Array(8).fill("action|input\n|text|/time\n"), "action|quit\n"], 20000);

      {
        const [[row]] = await conn.query("SELECT inventory FROM peer WHERE growid = ?", [FARMER]);
        const blob = row?.inventory ? Buffer.from(row.inventory) : Buffer.alloc(0);
        const inv = {};
        for (let i = 0; blob.length >= 6 && i < blob.readInt16LE(4); i++) inv[blob.readInt16LE(6 + i * 4)] = blob.readInt16LE(8 + i * 4);
        check("farmer received the deliveries", inv[MAGPLANT] === 1 && inv[DIRT_SEED] === 5 && inv[JEANS] === 1, JSON.stringify(inv));
      }
      let tiles = walk(Buffer.from((await readWorld()).blocks));
      const door = tiles.find((t) => t.fg === 6);
      const dx = door.x < 95 ? 1 : -1;
      const S = { x: door.x + 2 * dx, y: door.y }, M = { x: door.x + dx, y: door.y };

      // Plant the seed, place the machine, put on the jeans
      await session(stage1(), 2500);
      const setup = await session([...join(),
        gamePacket(3, DIRT_SEED, S.x, S.y),
        gamePacket(3, MAGPLANT, M.x, M.y),
        gamePacket(3, JEANS, door.x, door.y),
        "action|quit\n"], 13000);

      {
        const t = walk(Buffer.from((await readWorld()).blocks));
        const near = t.filter((x) => x.y === door.y && Math.abs(x.x - door.x) <= 3).map((x) => `${x.x}:${x.fg}`);
        check("seed was planted", (await ripen()) === 1, `door=${door.x},${door.y} S=${S.x} ${near.join(" ")} :: ${setup.join(" / ").replace(/\s+/g, " ").slice(-900)}`);
      }

      // Harvest: NO item in the machine -> the fruit drops to the floor
      await session(stage1(), 2500);
      await session([...join(), gamePacket(3, FIST, S.x, S.y), "action|quit\n"], 10000);
      await waitFor(async () => (await treesIn()) === 0);
      let w = await readWorld();
      const dropped = objectsOf(w.objects);
      tiles = walk(Buffer.from(w.blocks));
      check("harvested tree is gone", tiles[S.y * 100 + S.x].fg === 0, String(tiles[S.y * 100 + S.x].fg));
      check("block (fruit) dropped from the tree", dropped.some((o) => o.id === DIRT && o.count > 0), JSON.stringify(dropped));
      check("gems dropped from the tree", dropped.some((o) => o.id === GEM), JSON.stringify(dropped));

      // Clothing is saved on exit and read back on re-login
      const [[peerRow]] = await conn.query("SELECT clothing FROM peer WHERE growid = ?", [FARMER]);
      const worn = peerRow?.clothing ? Buffer.from(peerRow.clothing) : Buffer.alloc(0);
      const wornIds = worn.length >= 24 ? Array.from({ length: 10 }, (_, i) => worn.readInt16LE(4 + i * 2)) : [];
      check("worn clothing was saved", wornIds.includes(JEANS), JSON.stringify(wornIds));

      // Select Dirt in the machine, plant a new tree and harvest it -> the fruit goes into the machine
      const dirtOnGround = dropped.filter((o) => o.id === DIRT).reduce((a, o) => a + o.count, 0);
      await session(stage1(), 2500);
      const relog = await session([...join(),
        gamePacket(3, WRENCH, M.x, M.y),
        `action|dialog_return\ndialog_name|magplant\ntilex|${M.x}\ntiley|${M.y}\nmagitem|${DIRT}\n`,
        gamePacket(3, DIRT_SEED, S.x, S.y),
        "action|quit\n"], 15000);
      check("machine window opened", /end_dialog\|magplant/.test(relog.join("\n")), relog.join(" / ").replace(/\s+/g, " ").slice(-700));
      check("clothing arrived worn on re-login (OnSetClothing)", /OnSetClothing/.test(relog.join("\n")));
      check("second seed was planted", (await ripen()) === 1);

      await session(stage1(), 2500);
      const harvest = await session([...join(), gamePacket(3, FIST, S.x, S.y), "action|quit\n"], 10000);
      await waitFor(async () => (await treesIn()) === 0);
      w = await readWorld();
      const mag = magplantsOf(w.magplants)[0];
      // ITEM_EFFECT mode 6: the fruit flies from the harvested tile (@32/@36) into the machine (@24/@28)
      const flights = harvest.raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x13 && b[7] === 6 && b.readInt32LE(48) === DIRT);
      check("Magplant collect animation: the fruit flies from the tree to the machine", flights.some((b) =>
        b.readFloatLE(28) === M.x * 32 + 16 && b.readFloatLE(32) === M.y * 32 + 16 && b.readFloatLE(36) === S.x * 32 + 16 && b.readFloatLE(40) === S.y * 32 + 16),
        flights.map((b) => [b.readFloatLE(28), b.readFloatLE(32), b.readFloatLE(36), b.readFloatLE(40)].join(",")).join(" / ") || "no mode 6 effect");
      const dirtAfter = objectsOf(w.objects).filter((o) => o.id === DIRT).reduce((a, o) => a + o.count, 0);
      check("Magplant collected the harvest", mag?.item === DIRT && mag.amount > 0, JSON.stringify(mag));
      check("collected fruit did NOT drop to the floor", dirtAfter === dirtOnGround, `${dirtOnGround} -> ${dirtAfter}`);

      // Remote: place blocks from the machine; the remote disappears when leaving the world
      const R = { x: door.x + 3 * dx, y: door.y };
      await session(stage1(), 2500);
      const remoteRun = await session([...join(),
        gamePacket(3, WRENCH, M.x, M.y),
        `action|dialog_return\ndialog_name|magplant\ntilex|${M.x}\ntiley|${M.y}\nbuttonClicked|getremote\n`,
        gamePacket(3, 5640, R.x, R.y),
        "action|quit\n"], 12000);
      const planter = variantCalls(remoteRun.raw).find((a) => a[0] === "OnPlanterActivated");
      check("remote was linked to the client (OnPlanterActivated item, machine x/y)",
        planter && planter[1] === DIRT && planter[2] === M.x && planter[3] === M.y,
        `${JSON.stringify(planter)} raw=${remoteRun.raw?.length} texts=${remoteRun.length} calls=${variantCalls(remoteRun.raw).map((a) => a[0]).join(",")} echoes=${JSON.stringify(tileEchoes(remoteRun.raw))}`);
      const echo = tileEchoes(remoteRun.raw).find((e) => e.id === DIRT && e.x === R.x && e.y === R.y);
      check("remote echo has netid -1 (the client does not deduct it from the inventory, holding is not interrupted)", echo && echo.netid === -1, JSON.stringify(echo));
      const placed = await waitFor(async () => walk(Buffer.from((await readWorld()).blocks))[R.y * 100 + R.x].fg === DIRT);
      w = await readWorld();
      const magAfter = magplantsOf(w.magplants)[0];
      check("remote placed a block from the machine", Boolean(placed), String(walk(Buffer.from(w.blocks))[R.y * 100 + R.x].fg));
      check("machine count dropped by 1", magAfter?.amount === mag.amount - 1, `${mag?.amount} -> ${magAfter?.amount}`);
      const [[invRow]] = await conn.query("SELECT inventory FROM peer WHERE growid = ?", [FARMER]);
      const ib = Buffer.from(invRow.inventory);
      const ids = Array.from({ length: ib.readInt16LE(4) }, (_, i) => ib.readInt16LE(6 + i * 4));
      check("remote disappeared on leaving the world", !ids.includes(5640), JSON.stringify(ids));

      // Two blocks in a row with the remote (hold-down) + the inventory being re-sent
      const R2 = { x: door.x + 4 * dx, y: door.y }, R3 = { x: door.x + 5 * dx, y: door.y };
      {
        // Fill the machine (the harvest yields 1-3, one was spent)
        const blob = Buffer.from((await readWorld()).magplants);
        blob.writeInt32LE(50, 4 + 6);
        await conn.query("UPDATE world SET magplants = ? WHERE name = ?", [blob, WORLD]);
      }
      await session(stage1(), 2500);
      await session([...join(),
        gamePacket(3, WRENCH, M.x, M.y),
        `action|dialog_return\ndialog_name|magplant\ntilex|${M.x}\ntiley|${M.y}\nbuttonClicked|getremote\n`,
        gamePacket(3, 5640, R2.x, R2.y),
        gamePacket(3, 5640, R3.x, R3.y),
        "action|quit\n"], 13000);
      const both = await waitFor(async () => {
        const t = walk(Buffer.from((await readWorld()).blocks));
        return t[R2.y * 100 + R2.x].fg === DIRT && t[R3.y * 100 + R3.x].fg === DIRT;
      });
      check("two blocks were placed back to back with the remote", Boolean(both));
      
      // Bedrock: a player cannot break it, staff breaks it in one punch
      const B = { x: door.x, y: door.y + 1 };
      await session(stage1(), 2500);
      await session([...join(), gamePacket(3, FIST, B.x, B.y), "action|quit\n"], 9000);
      await new Promise((r) => setTimeout(r, 1500));
      check("player could not break bedrock", walk(Buffer.from((await readWorld()).blocks))[B.y * 100 + B.x].fg === 8);
      await session(`protocol|225\nltoken|${mintToken(FARMER, "test-farmer", "ADMIN")}\nplatformID|1\nadc|1\n`, 2500);
      await session([...join(), gamePacket(3, FIST, B.x, B.y), gamePacket(3, FIST, B.x, B.y), gamePacket(3, FIST, B.x, B.y), "action|quit\n"], 12500);
      const gone = await waitFor(async () => walk(Buffer.from((await readWorld()).blocks))[B.y * 100 + B.x].fg === 0);
      check("staff member broke bedrock", Boolean(gone));
    } finally {
      await conn.query("DELETE FROM world WHERE name = ?", [WORLD]);
      await conn.query("DELETE FROM peer WHERE growid = ?", [FARMER]);
      await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${WORLD}`]);
      await conn.end();
    }
  }

  /*
    AREA LOCK, FRIENDSHIP, GUILD AND /mods (two players at the same time).
  */
  console.log("\n12. Stage: area lock, friendship, guild, /mods");
  {
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    const WA = "AREA" + tag, WG = "GUILD" + tag;
    const A = "Leader" + tag.toLowerCase(), B = "Member" + tag.toLowerCase();
    const now = Math.floor(Date.now() / 1000);
    const stage1 = (name, role) => `protocol|225\nltoken|${mintToken(name, "test-" + name, role)}\nplatformID|1\nadc|1\n`;
    const join = (name, world) => [
      `requestedName|${name}\n` + stage2Body().split("\n").slice(1).join("\n"),
      "action|enter_game\n", `action|join_request\nname|${world}\ninvitedWorld|0\n`,
    ];
    const gp = (type, id, x, y) => {
      const b = Buffer.alloc(60);
      b.writeInt32LE(4, 0); b.writeInt32LE(type, 4); b.writeInt32LE(id, 24);
      b.writeInt32LE(x, 48); b.writeInt32LE(y, 52);
      return b;
    };
    const grant = (name, item, count) =>
      conn.query("INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES (?, 0, ?, ?, 'test', ?, ?)",
        [name, item, count, now, `test:${item}:${tag}`]);
    const walk = (blob) => {
      const t = [];
      for (let i = 0, at = 0; i < 6000 && at + 8 <= blob.length; i++) {
        const fg = blob.readInt16LE(at); at += 8;
        if (fg === 6) at += 2 + blob.readInt16LE(at) + 1;
        t.push(fg);
      }
      return t;
    };
    const blocksOf = async (w) => {
      const [[row]] = await conn.query("SELECT blocks FROM world WHERE name = ?", [w]);
      return row?.blocks ? walk(Buffer.from(row.blocks)) : [];
    };
    const waitFor = async (fn, ms = 15000) => {
      const until = Date.now() + ms;
      while (Date.now() < until) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 500)); }
      return fn();
    };
    const uidOf = async (name) => (await conn.query("SELECT uid FROM peer WHERE growid = ?", [name]))[0][0]?.uid;

    try {
      await grant(A, 202, 1); await grant(A, 242, 1); await grant(B, 2, 20);
      await session(stage1(A, "ADMIN"), 2500);
      await session([...join(A, WA), ...Array(8).fill("action|input\n|text|/time\n"), "action|quit\n"], 20000);
      await session(stage1(B, "PLAYER"), 2500);
      await session([...join(B, WA), ...Array(8).fill("action|input\n|text|/time\n"), "action|quit\n"], 20000);

      const tiles = await blocksOf(WA);
      const door = tiles.indexOf(6);
      const dx = door % 100 < 90 ? 1 : -1;
      const x = door % 100, y = Math.floor(door / 100);

      // A: Small Lock 2 tiles beside the door
      await session(stage1(A, "ADMIN"), 2500);
      await session([...join(A, WA), gp(3, 202, x + 2 * dx, y), "action|quit\n"], 9000);
      const locked = await waitFor(async () => (await blocksOf(WA))[y * 100 + x + 2 * dx] === 202);
      check("Small Lock was placed", Boolean(locked));
      const area = (await waitFor(async () => {
        const [[areaRow]] = await conn.query("SELECT area_locks FROM world WHERE name = ?", [WA]);
        const b = areaRow?.area_locks ? Buffer.from(areaRow.area_locks) : Buffer.alloc(0);
        return b.length > 20 ? b : null;
      })) ?? Buffer.alloc(8);
      // v3 format: i32 -3 | i32 count | i16 x | i16 y | i32 owner | u8 flag | i16 access | i16 tiles (the lock itself + 10)
      check("area lock covered 10 tiles", area.length > 20 && area.readInt32LE(0) === -3 && area.readInt32LE(4) === 1 && area.readInt16LE(19) === 11,
        area.toString("hex").slice(0, 60));

      // B: cannot place on a locked tile, can place on a faraway tile
      await session(stage1(B, "PLAYER"), 2500);
      await session([...join(B, WA), gp(3, 2, x + 3 * dx, y), gp(3, 2, x - 5 * dx, y), "action|quit\n"], 10500);
      const far = await waitFor(async () => (await blocksOf(WA))[y * 100 + x - 5 * dx] === 2);
      check("block was placed on an unlocked tile", Boolean(far));
      check("block could NOT be placed in the area lock", (await blocksOf(WA))[y * 100 + x + 3 * dx] !== 2);

      // Friendship + /mods + guild: two players in WG at the same time
      await session(stage1(A, "ADMIN"), 2500);
      await session([...join(A, WG), "action|input\n|text|/time\n", "action|quit\n"], 8000); // create the world
      const gTiles = await waitFor(async () => { const t = await blocksOf(WG); return t.includes(6) ? t : null; });
      const gDoor = gTiles.indexOf(6);
      const gx = gDoor % 100, gy = Math.floor(gDoor / 100), gdx = gx < 90 ? 1 : -1;

      /*
        B enters first and waits (in a separate process); A enters and sends B a friend
        request and a guild invite. B then accepts the request in the Social Portal.
      */
      await session(stage1(B, "PLAYER"), 2500);
      const bIdle = childSession([...join(B, WG), ...Array(18).fill("action|input\n|text|/time\n"), "action|quit\n"], 32000);
      await new Promise((r) => setTimeout(r, 6000));
      await session(stage1(A, "ADMIN"), 2500);
      const aOut = await session([
        ...join(A, WG),
        gp(3, 242, gx + gdx, gy),                    // world lock (owning one is required for a guild)
        "action|friends\n",
        "action|dialog_return\ndialog_name|socialportal\nbuttonClicked|showguild\n",
        `action|dialog_return\ndialog_name|guild\nbuttonClicked|create\nguild_name|Test${tag}\nguild_statement|hello\n`,
        "action|wrench\n|netid|1\n",
        "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|friend_add\n",
        "action|wrench\n|netid|1\n",
        "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|guild_invite\n",
        ...Array(3).fill("action|input\n|text|/time\n"),
        "action|quit\n",
      ], 21000);
      await bIdle;

      // B accepts the request (Social Portal > Show Friends > Accept)
      {
        const ua0 = await uidOf(A);
        for (let attempt = 0; attempt < 3; attempt++) {
          await session(stage1(B, "PLAYER"), 2500);
          await session([...join(B, WG), "action|friends\n", "action|dialog_return\ndialog_name|socialportal\nbuttonClicked|showfriend\n",
            `action|dialog_return\ndialog_name|friends\nbuttonClicked|accept_${ua0}\n`, "action|input\n|text|/time\n", "action|quit\n"], 13000);
          const [rows] = await conn.query("SELECT 1 FROM friends WHERE uid = ?", [ua0]);
          if (rows.length) break;
        }
      }
      // /mods: a separate, short session (the test client misses what arrives after the lock packet)
      let modsText = "";
      for (let attempt = 0; attempt < 3 && !/Mods online/.test(modsText); attempt++) {
        await session(stage1(A, "ADMIN"), 2500);
        modsText = (await session([join(A, WA)[0], "action|input\n|text|/mods\n", "action|input\n|text|/time\n", "action|quit\n"], 9000)).join("\n");
      }
      check("/mods listed the staff member with @, the role color and the site's role name", /Mods online:.*`5@/.test(modsText) && modsText.includes(A) && /\(Moderator\)/.test(modsText), modsText.replace(/\s+/g, " ").slice(-300));

      const ua = await uidOf(A), ub = await uidOf(B);
      const [fr] = await conn.query("SELECT uid, friend_uid FROM friends WHERE uid IN (?, ?)", [ua, ub]);
      check("became friends via request + accept", fr.length === 2, JSON.stringify(fr));
      const [[g]] = await conn.query("SELECT id, name, owner_uid FROM guilds WHERE name = ?", [`Test${tag}`]);
      {
        const [[w]] = await conn.query("SELECT owner FROM world WHERE name = ?", [WG]);
        const [[pa]] = await conn.query("SELECT inventory, role FROM peer WHERE growid = ?", [A]);
        const ib = pa?.inventory ? Buffer.from(pa.inventory) : Buffer.alloc(6);
        const ids = Array.from({ length: ib.readInt16LE(4) }, (_, i) => `${ib.readInt16LE(6 + i * 4)}x${ib.readInt16LE(8 + i * 4)}`);
        console.log(`    [info] WG owner=${w?.owner} A uid=${ua} role=${pa?.role} inventory=${ids.join(",")} door=${gx},${gy}`);
      }
      check("guild was created (free for staff)", Boolean(g) && g.owner_uid === ua,
        JSON.stringify(g) + " :: " + aOut.join(" / ").replace(/\s+/g, " ").slice(-400));
      const [inv] = await conn.query("SELECT * FROM guild_invites WHERE uid = ?", [ub]);
      check("guild invite was sent", inv.length === 1 && inv[0].guild_id === g?.id, JSON.stringify(inv));

      // B accepts the invite
      if (g) {
        let acceptOut = [];
        for (let attempt = 0; attempt < 3; attempt++) {
          await session(stage1(B, "PLAYER"), 2500);
          acceptOut = await session([join(B, WG)[0], "action|enter_game\n", "action|friends\n", "action|dialog_return\ndialog_name|socialportal\nbuttonClicked|showguild\n",
            `action|dialog_return\ndialog_name|guild\nbuttonClicked|join_${g.id}\n`, "action|input\n|text|/time\n", "action|quit\n"], 17000);
          if ((await conn.query("SELECT 1 FROM guild_members WHERE guild_id = ?", [g.id]))[0].length === 2) break;
        }
        await waitFor(async () => (await conn.query("SELECT 1 FROM guild_members WHERE guild_id = ?", [g.id]))[0].length === 2, 8000);
        const [members] = await conn.query("SELECT uid, `rank` FROM guild_members WHERE guild_id = ? ORDER BY `rank` DESC", [g.id]);
        check("invite was accepted: 2 members, leader rank 3", members.length === 2 && members[0].uid === ua && members[0].rank === 3,
          JSON.stringify(members) + " :: " + acceptOut.join(" / ").replace(/\s+/g, " ").slice(-500));
      }
    } finally {
      const ua = await uidOf(A), ub = await uidOf(B);
      if (ua || ub) {
        await conn.query("DELETE FROM friends WHERE uid IN (?, ?) OR friend_uid IN (?, ?)", [ua ?? 0, ub ?? 0, ua ?? 0, ub ?? 0]);
        await conn.query("DELETE FROM friend_requests WHERE from_uid IN (?, ?) OR to_uid IN (?, ?)", [ua ?? 0, ub ?? 0, ua ?? 0, ub ?? 0]);
        await conn.query("DELETE FROM guild_invites WHERE uid IN (?, ?)", [ua ?? 0, ub ?? 0]);
        await conn.query("DELETE FROM guild_members WHERE uid IN (?, ?)", [ua ?? 0, ub ?? 0]);
      }
      await conn.query("DELETE FROM guilds WHERE name = ?", [`Test${tag}`]);
      await conn.query("DELETE FROM world WHERE name IN (?, ?)", [WA, WG]);
      await conn.query("DELETE FROM peer WHERE growid IN (?, ?)", [A, B]);
      await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${tag}`]);
      await conn.end();
    }
  }

  /*
    MAINTENANCE, ANNOUNCEMENT, DAILY LOGIN, TITLES.
  */
  console.log("\n13. Stage: maintenance, daily login, titles, announcement");
  {
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    const tag = Date.now().toString(36).slice(-4);
    const P = "Player" + tag, S = "Staff" + tag;
    const stage1 = (name, role) => `protocol|225\nltoken|${mintToken(name, "test-" + name, role)}\nplatformID|1\nadc|1\n`;
    const stage2 = (name) => `requestedName|${name}\n` + stage2Body().split("\n").slice(1).join("\n");
    const waitFor = async (fn, ms = 15000) => {
      const until = Date.now() + ms;
      while (Date.now() < until) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 500)); }
      return fn();
    };
    try {
      // Maintenance on: the player is rejected, staff get in (the bridge reads every 10 s)
      await conn.query("UPDATE server_control SET maintenance = 1, maintenance_message = 'test downtime' WHERE id = 1");
      await new Promise((r) => setTimeout(r, 11000));
      await session(stage1(P, "PLAYER"), 2500);
      const asPlayer = await session([stage2(P)], 5000);
      check("player was NOT let in during maintenance", !/OnSuperMainStartAcceptLogon/.test(asPlayer.join("\n")) && /maintenance/i.test(asPlayer.join("\n")),
        asPlayer.join(" / ").replace(/\s+/g, " ").slice(-200));
      await session(stage1(S, "ADMIN"), 2500);
      const asStaff = await session([stage2(S)], 5000);
      check("staff could get in during maintenance", /OnSuperMainStartAcceptLogon/.test(asStaff.join("\n")));

      await conn.query("UPDATE server_control SET maintenance = 0, maintenance_message = '' WHERE id = 1");
      await new Promise((r) => setTimeout(r, 11000));

      // Daily login record + title record (staff)
      await session(stage1(S, "ADMIN"), 2500);
      const titleRun = await session([stage2(S), "action|enter_game\n", `action|join_request\nname|TTL${tag.toUpperCase()}\ninvitedWorld|0\n`,
        "action|wrench\n|netid|1\n", "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|title_edit\n",
        "action|dialog_return\ndialog_name|title_edit\ntitle_legend|1\ntitle_doctor|1\ntitle_thanksgiving|1\ntitle_awardwinning|1\n", "action|quit\n"], 12500);
      const [[uidRow]] = await conn.query("SELECT uid, titles FROM peer WHERE growid = ?", [S]);
      const logged = await waitFor(async () => (await conn.query("SELECT 1 FROM daily_logins WHERE uid = ?", [uidRow.uid]))[0].length === 1);
      check("game login was written to the daily record", Boolean(logged));
      // Legend (1) + Doctor (2) + a single icon: of the newly ticked ones, the first in the list is Thanksgiving (1<<6); Award-Winning must be dropped
      const titles = await waitFor(async () => ((await conn.query("SELECT titles FROM peer WHERE growid = ?", [S]))[0][0].titles & 0xfffffff) === (3 | (1 << 6)));
      check("staff unlocked the titles (Legend + Doctor + single icon)", Boolean(titles));
      const calls = variantCalls(titleRun.raw);
      // The world entry sends name/flag packets before the titles change: judge the last ones
      const renamed = calls.findLast((a) => a[0] === "OnNameChanged");
      check("name carries the title and ends with ' of Legend``'", renamed && /Dr\./.test(renamed[1]) && renamed[1].endsWith(" of Legend``"), JSON.stringify(renamed));
      check("title icon JSON was sent (TitleIconID 10320, on both sides)", renamed && /"TitleIconID":10320/.test(renamed[2] ?? "") && /"RenderType":0/.test(renamed[2] ?? ""), JSON.stringify(renamed));
      const country = calls.findLast((a) => a[0] === "OnCountryState");
      check("OnCountryState doctor flag", country && /\|doctor/.test(country[1]), JSON.stringify(country));

      // A player cannot unlock titles
      await session(stage1(P, "PLAYER"), 2500);
      await session([stage2(P), "action|enter_game\n", `action|join_request\nname|TTP${tag.toUpperCase()}\ninvitedWorld|0\n`,
        "action|wrench\n|netid|1\n", "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|title_edit\n",
        "action|dialog_return\ndialog_name|title_edit\ntitle_legend|1\n", "action|quit\n"], 12500);
      const [[pt]] = await conn.query("SELECT titles FROM peer WHERE growid = ?", [P]);
      check("player could NOT unlock a title", Number(pt?.titles ?? 0) === 0, JSON.stringify(pt));

      // Announcement: broadcast to the player in the game
      await conn.query("INSERT INTO announcements (text, author, created_at, expires_at) VALUES (?, 'test', UNIX_TIMESTAMP(), UNIX_TIMESTAMP() + 600)", [`Announcement ${tag}`]);
      let annText = "";
      for (let attempt = 0; attempt < 3 && !annText.includes(`Announcement ${tag}`); attempt++) {
        await session(stage1(P, "PLAYER"), 2500);
        annText = (await session([stage2(P), "action|enter_game\n", "action|input\n|text|/time\n", "action|quit\n"], 14000)).join("\n");
      }
      check("active announcement was shown on login", annText.includes(`Announcement ${tag}`), annText.replace(/\s+/g, " ").slice(-300));
    } finally {
      await conn.query("UPDATE server_control SET maintenance = 0, maintenance_message = '' WHERE id = 1");
      await conn.query("DELETE FROM announcements WHERE author = 'test'");
      await conn.query("DELETE FROM daily_logins WHERE growid IN (?, ?)", [P, S]);
      await conn.query("DELETE FROM peer WHERE growid IN (?, ?)", [P, S]);
      await conn.query("DELETE FROM world WHERE name IN (?, ?)", [`TTL${tag.toUpperCase()}`, `TTP${tag.toUpperCase()}`]);
      await conn.end();
    }
  }

  /*
    BUILDER'S LOCK: open to everyone + "place only" permission, ignore empty air.
  */
  console.log("\n14. Stage: Builder's Lock permissions");
  {
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    const W = "BUILD" + tag, O = "Owner" + tag.toLowerCase(), G = "Guest" + tag.toLowerCase();
    const now = Math.floor(Date.now() / 1000);
    const stage1 = (name) => `protocol|225\nltoken|${mintToken(name, "test-" + name, "PLAYER")}\nplatformID|1\nadc|1\n`;
    const join = (name) => [`requestedName|${name}\n` + stage2Body().split("\n").slice(1).join("\n"), "action|enter_game\n", `action|join_request\nname|${W}\ninvitedWorld|0\n`];
    const gp = (type, id, x, y) => { const b = Buffer.alloc(60); b.writeInt32LE(4, 0); b.writeInt32LE(type, 4); b.writeInt32LE(id, 24); b.writeInt32LE(x, 48); b.writeInt32LE(y, 52); return b; };
    const blocks = async () => {
      const [[r]] = await conn.query("SELECT blocks FROM world WHERE name = ?", [W]);
      const out = []; if (!r?.blocks) return out; const b = Buffer.from(r.blocks);
      for (let i = 0, at = 0; i < 6000 && at + 8 <= b.length; i++) { const fg = b.readInt16LE(at); at += 8; if (fg === 6) at += 2 + b.readInt16LE(at) + 1; out.push(fg); }
      return out;
    };
    const waitFor = async (fn, ms = 15000) => { const until = Date.now() + ms; while (Date.now() < until) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 500)); } return fn(); };
    try {
      for (const [name, item, count] of [[O, 4994, 1], [O, 2, 5], [G, 2, 10], [G, 202, 1], [G, 242, 1]])
        await conn.query("INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES (?, 0, ?, ?, 'test', ?, ?)", [name, item, count, now, `test:${item}:${tag}`]);
      for (const name of [O, G]) {
        await session(stage1(name), 2500);
        await session([...join(name), ...Array(8).fill("action|input\n|text|/time\n"), "action|quit\n"], 20000);
      }
      const t0 = await waitFor(async () => { const t = await blocks(); return t.includes(6) ? t : null; });
      const door = t0.indexOf(6), x = door % 100, y = Math.floor(door / 100), dx = x < 90 ? 1 : -1;
      const L = { x: x + 2 * dx, y }, T1 = { x: x + 3 * dx, y }, T2 = { x: x + 3 * dx, y: y - 1 };

      // Owner: place the lock, place Dirt on T1, then open to everyone + place only + ignore empty air
      await session(stage1(O), 2500);
      await session([...join(O), gp(3, 4994, L.x, L.y), gp(3, 2, T1.x, T1.y), gp(3, 32, L.x, L.y),
        `action|dialog_return\ndialog_name|area_lock_edit\ntilex|${L.x}\ntiley|${L.y}\ncheckbox_public|1\ncheckbox_buildonly|1\ncheckbox_admins|0\ncheckbox_ignore|0\n`,
        "action|input\n|text|/time\n", "action|quit\n"], 13500);
      const al = await waitFor(async () => {
        const [[row]] = await conn.query("SELECT area_locks FROM world WHERE name = ?", [W]);
        const b = row?.area_locks ? Buffer.from(row.area_locks) : Buffer.alloc(0);
        return b.length > 16 && b.readUInt8(16) === (1 | 4) ? b : null;
      }, 75000) ?? Buffer.from((await conn.query("SELECT area_locks FROM world WHERE name = ?", [W]))[0][0]?.area_locks ?? Buffer.alloc(8));
      const flags = al.length > 16 ? al.readUInt8(16) : -1;
      check("Builder's Lock was saved (v3, open to everyone + Only Allow Building)", al.readInt32LE(0) === -3 && flags === (1 | 4), `flags=${flags} ${al.toString("hex").slice(0, 60)}`);

      // Guest: CAN place on a locked empty tile, CANNOT break the owner's Dirt
      await session(stage1(G), 2500);
      await session([...join(G), gp(3, 2, T2.x, T2.y), gp(3, 18, T1.x, T1.y), gp(3, 18, T1.x, T1.y), gp(3, 18, T1.x, T1.y), gp(3, 18, T1.x, T1.y), "action|quit\n"], 14000);
      const placed = await waitFor(async () => (await blocks())[T2.y * 100 + T2.x] === 2);
      check("guest could place a block in the Builder's Lock area", Boolean(placed));
      check("guest could NOT break the block in the area", (await blocks())[T1.y * 100 + T1.x] === 2);

      // Guest: CANNOT place a lock in someone else's lock area; CANNOT place a World Lock while someone else's lock is in the world
      const T3 = { x: x + 4 * dx, y: y - 1 }, FAR = { x: x - 6 * dx, y: y - 1 };
      await session(stage1(G), 2500);
      const refused = await session([...join(G), gp(3, 202, T3.x, T3.y), gp(3, 242, FAR.x, FAR.y), "action|quit\n"], 11000);
      await new Promise((r) => setTimeout(r, 1500));
      const after = await blocks();
      check("lock could not be placed in someone else's lock area", after[T3.y * 100 + T3.x] !== 202);
      check("World Lock could not be placed while someone else's lock exists", after[FAR.y * 100 + FAR.x] !== 242,
        refused.join(" / ").replace(/\s+/g, " ").slice(-300));
      check("lock refusal came with the Growtopia message", /allows public building here, but no locks|can't be placed in this world unless everyone else's locks are removed/.test(refused.join("\n")));
    } finally {
      await conn.query("DELETE FROM world WHERE name = ?", [W]);
      await conn.query("DELETE FROM peer WHERE growid IN (?, ?)", [O, G]);
      await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${tag}`]);
      await conn.end();
    }
  }

  /*
    MAILBOX, BULLETIN BOARD, DONATION BOX: the visitor writes/donates,
    the world owner reads/collects.
  */
  console.log("\n15. Stage: mailbox, bulletin board, donation box");
  {
    const conn = await mysql.createConnection({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
    });
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    const W = "POST" + tag, O = "Mailman" + tag.toLowerCase(), G = "Visitor" + tag.toLowerCase();
    const now = Math.floor(Date.now() / 1000);
    const stage1 = (name) => `protocol|225\nltoken|${mintToken(name, "test-" + name, "PLAYER")}\nplatformID|1\nadc|1\n`;
    const join = (name) => [`requestedName|${name}\n` + stage2Body().split("\n").slice(1).join("\n"), "action|enter_game\n", `action|join_request\nname|${W}\ninvitedWorld|0\n`];
    const gp = (type, id, x, y) => { const b = Buffer.alloc(60); b.writeInt32LE(4, 0); b.writeInt32LE(type, 4); b.writeInt32LE(id, 24); b.writeInt32LE(x, 48); b.writeInt32LE(y, 52); return b; };
    const dlg = (name, at, fields) => `action|dialog_return\ndialog_name|${name}\ntilex|${at.x}\ntiley|${at.y}\n${fields}`;
    const blocks = async () => {
      const [[r]] = await conn.query("SELECT blocks FROM world WHERE name = ?", [W]);
      const out = []; if (!r?.blocks) return out; const b = Buffer.from(r.blocks);
      for (let i = 0, at = 0; i < 6000 && at + 8 <= b.length; i++) { const fg = b.readInt16LE(at); at += 8; if (fg === 6) at += 2 + b.readInt16LE(at) + 1; out.push(fg); }
      return out;
    };
    const invCount = async (name, id) => {
      const [[row]] = await conn.query("SELECT inventory FROM peer WHERE growid = ?", [name]);
      if (!row?.inventory) return 0;
      const ib = Buffer.from(row.inventory);
      let total = 0;
      for (let i = 0; i < ib.readInt16LE(4); i++) if (ib.readInt16LE(6 + i * 4) === id) total += ib.readInt16LE(8 + i * 4);
      return total;
    };
    const waitFor = async (fn, ms = 15000) => { const until = Date.now() + ms; while (Date.now() < until) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 500)); } return fn(); };
    try {
      for (const [name, item, count] of [[O, 242, 1], [O, 656, 1], [O, 658, 1], [O, 1452, 1], [G, 16, 10], [G, 2, 5], [G, 98, 1]])
        await conn.query("INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES (?, 0, ?, ?, 'test', ?, ?)", [name, item, count, now, `test:${item}:${tag}`]);
      for (const name of [O, G]) {
        await session(stage1(name), 2500);
        await session([...join(name), ...Array(8).fill("action|input\n|text|/time\n"), "action|quit\n"], 20000);
      }
      const t0 = await waitFor(async () => { const t = await blocks(); return t.includes(6) ? t : null; });
      const door = t0.indexOf(6), x = door % 100, y = Math.floor(door / 100), dx = x < 90 ? 1 : -1;
      const WL = { x: x - 2 * dx, y }, MB = { x: x + 2 * dx, y }, BB = { x: x + 3 * dx, y }, DB = { x: x + 4 * dx, y };

      await session(stage1(O), 2500);
      await session([...join(O), gp(3, 242, WL.x, WL.y), gp(3, 656, MB.x, MB.y), gp(3, 658, BB.x, BB.y), gp(3, 1452, DB.x, DB.y), "action|quit\n"], 12000);
      const placed = await waitFor(async () => { const t = await blocks(); return t[DB.y * 100 + DB.x] === 1452 && t[MB.y * 100 + MB.x] === 656; });
      check("mailbox, board, donation box were placed", Boolean(placed));

      await session(stage1(G), 2500);
      const visit = await session([...join(G), gp(3, 32, MB.x, MB.y),
        dlg("mailbox_edit", MB, "sign_text|Hello owner\n"),
        gp(3, 32, BB.x, BB.y),
        dlg("bulletin_edit", BB, "sign_text|Board message\n"),
        gp(3, 32, DB.x, DB.y),
        dlg("donation_edit", DB, "donate_item|16\n"),
        dlg("donation_confirm", DB, "itemid|16\ndonate_count|3\ndonate_comment|gift\n"),
        dlg("donation_edit", DB, "donate_item|2\n"),
        "action|quit\n"], 19000);
      const vt = visit.join("\n");
      check("visitor letter window (Send Letter)", /Send Letter/.test(vt), vt.replace(/\s+/g, " ").slice(-300));
      check("letter was delivered", /Your letter was delivered/.test(vt));
      check("message was posted to the board", /Message posted/.test(vt));
      check("3 Grass were donated (announced to the world)", /places .*3.* .*Grass.* into the Donation Box/.test(vt), vt.replace(/\s+/g, " ").slice(-300));
      check("rarity 1 item was rejected", /rarity 2\+/.test(vt));
      check("3 Grass were deducted from the donor's inventory", (await waitFor(async () => (await invCount(G, 16)) === 7)) === true || (await invCount(G, 16)) === 7);

      await session(stage1(O), 2500);
      const owner = await session([...join(O), gp(3, 32, MB.x, MB.y), gp(3, 32, BB.x, BB.y), gp(3, 32, DB.x, DB.y),
        dlg("donation_edit", DB, "buttonClicked|donation_takeall\n"), "action|quit\n"], 13500);
      const ot = owner.join("\n");
      check("owner read the letter (with the sender's name)", ot.includes("Hello owner") && ot.includes(G), ot.replace(/\s+/g, " ").slice(-300));
      check("board message was visible", ot.includes("Board message"));
      check("owner collected the donation", /You took/.test(ot));
      const got = await waitFor(async () => (await invCount(O, 16)) === 3);
      check("donation went into the owner's inventory", Boolean(got), String(await invCount(O, 16)));

      // A visitor punching the mailbox in a locked world sees the letter count (the block takes no damage)
      await session(stage1(G), 2500);
      const count = await session([...join(G), gp(3, 18, MB.x, MB.y), "action|quit\n"], 9000);
      check("mailbox punch: letter count", /letter in the mailbox|mailbox is empty/.test(count.join("\n")), count.join(" / ").replace(/\s+/g, " ").slice(-200));

      // Pickaxe (Punch Damage mod): wear it in another, unlocked world (type 10), mod message, Dirt breaks in 2 hits (normally 3)
      const W2 = "DIG" + tag;
      const join2 = [`requestedName|${G}\n` + stage2Body().split("\n").slice(1).join("\n"), "action|enter_game\n", `action|join_request\nname|${W2}\ninvitedWorld|0\n`];
      await session(stage1(G), 2500);
      await session([...join2, "action|input\n|text|/time\n", "action|quit\n"], 8000); // @note create the world
      const blocks2 = async () => {
        const [[r]] = await conn.query("SELECT blocks FROM world WHERE name = ?", [W2]);
        const out = []; if (!r?.blocks) return out; const b = Buffer.from(r.blocks);
        for (let i = 0, at = 0; i < 6000 && at + 8 <= b.length; i++) { const fg = b.readInt16LE(at); at += 8; if (fg === 6) at += 2 + b.readInt16LE(at) + 1; out.push(fg); }
        return out;
      };
      const w2 = await waitFor(async () => { const t = await blocks2(); return t.includes(6) ? t : null; });
      const d2 = w2.indexOf(6), x2 = d2 % 100, y2 = Math.floor(d2 / 100), dx2 = x2 < 90 ? 1 : -1;
      const D = [2, 3, 4, 5].map((k) => ({ x: x2 + k * dx2, y: y2 + 1 })).find((p) => w2[p.y * 100 + p.x] === 2)
        ?? { x: x2 + 2 * dx2, y: y2 + 1 }; // @note even with an unexpected world generation the test must not crash; the check fails instead
      await session(stage1(G), 2500);
      const dig = await session([...join2, gp(10, 98, 0, 0), gp(3, 18, D.x, D.y), gp(3, 18, D.x, D.y), "action|quit\n"], 11000);
      check("mod message when wearing the Pickaxe", /Enhanced Digging`` mod added/.test(dig.join("\n")), dig.join(" / ").replace(/\s+/g, " ").slice(-200));
      const dug = await waitFor(async () => (await blocks2())[D.y * 100 + D.x] === 0);
      check("Dirt broke in 2 hits with the Pickaxe", Boolean(dug), `D=${JSON.stringify(D)} fg=${(await blocks2())[D.y * 100 + D.x]}`);
      await conn.query("DELETE FROM world WHERE name = ?", [W2]);
    } finally {
      await conn.query("DELETE FROM world WHERE name = ?", [W]);
      await conn.query("DELETE FROM peer WHERE growid IN (?, ?)", [O, G]);
      await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${tag}`]);
      await conn.end();
    }
  }

  }
  /* ---------------------------------------------------------------------
     Shared helpers (stages 16-20)
  --------------------------------------------------------------------- */
  const gameDb = () => mysql.createConnection({
    host: process.env.GAME_DB_HOST ?? "127.0.0.1",
    user: process.env.GAME_DB_USER ?? "root",
    password: process.env.GAME_DB_PASSWORD ?? "",
    database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
  });
  const st1 = (name, role = "PLAYER") => `protocol|225\nltoken|${mintToken(name, "test-" + name, role)}\nplatformID|1\nadc|1\n`;
  const st2 = (name) => `requestedName|${name}\n` + stage2Body().split("\n").slice(1).join("\n");
  const joinW = (name, W) => [st2(name), "action|enter_game\n", `action|join_request\nname|${W}\ninvitedWorld|0\n`];
  const NOOP = "action|noop\n";
  const gpk = (type, id, x, y) => { const b = Buffer.alloc(60); b.writeInt32LE(4, 0); b.writeInt32LE(type, 4); b.writeInt32LE(id, 24); b.writeInt32LE(x, 48); b.writeInt32LE(y, 52); return b; };
  const movePk = (px, py, left = false) => { const b = Buffer.alloc(60); b.writeInt32LE(4, 0); b.writeInt32LE(0, 4); b.writeInt32LE(left ? 0x10 : 0x20, 16); b.writeFloatLE(px, 28); b.writeFloatLE(py, 32); return b; };
  const dlgAt = (name, at, fields) => `action|dialog_return\ndialog_name|${name}\ntilex|${at.x}\ntiley|${at.y}\n${fields}`;
  const waitUntil = async (fn, ms = 15000) => { const until = Date.now() + ms; while (Date.now() < until) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 500)); } return fn(); };
  const tilesOf = async (conn, W) => {
    const [[r]] = await conn.query("SELECT blocks FROM world WHERE name = ?", [W]);
    const out = []; if (!r?.blocks) return out; const b = Buffer.from(r.blocks);
    for (let i = 0, at = 0; i < 6000 && at + 8 <= b.length; i++) {
      const fg = b.readInt16LE(at), flags = b.readUInt8(at + 6); at += 8;
      let door = null;
      if (fg === 6 || fg === 12 || fg === 762 || fg === 546) { const len = b.readInt16LE(at); door = { label: b.toString("utf8", at + 2, at + 2 + len), flags: b.readUInt8(at + 2 + len) }; at += 2 + len + 1; } // @note door-type tiles: Main Door, Door, Password Door, Blue Portal
      let sign = null;
      if (fg === 20 || fg === 28) { const len = b.readInt16LE(at); sign = b.toString("utf8", at + 2, at + 2 + len); at += 2 + len + 4; } // @note Sign, Danger Sign: the text, then 0xFFFFFFFF (special worlds' signs; HELL has one before row 45's tiles)
      out.push({ fg, flags, door, sign });
    }
    return out;
  };
  const invOf = async (conn, name, id) => {
    const [[row]] = await conn.query("SELECT inventory FROM peer WHERE growid = ?", [name]);
    if (!row?.inventory) return 0;
    const ib = Buffer.from(row.inventory);
    let total = 0;
    for (let i = 0; i < ib.readInt16LE(4); i++) if (ib.readInt16LE(6 + i * 4) === id) total += ib.readInt16LE(8 + i * 4);
    return total;
  };
  const grant = async (conn, tag, list) => {
    const now = Math.floor(Date.now() / 1000);
    for (const [name, item, count] of list)
      await conn.query("INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES (?, 0, ?, ?, 'test', ?, ?)", [name, item, count, now, `test:${item}:${name}:${tag}`]);
  };
  /* Open the account, enter the world, collect the deliveries (grant) */
  const warmUp = async (name, W) => {
    await session(st1(name), 2500);
    await session([...joinW(name, W), ...Array(8).fill("action|input\n|text|/time\n"), "action|quit\n"], 20000);
  };
  const doorOf = async (conn, W) => {
    const t = await waitUntil(async () => { const x = await tilesOf(conn, W); return x.some((b) => b.fg === 6) ? x : null; });
    const d = (t ?? []).findIndex((b) => b.fg === 6);
    const x = d % 100, y = Math.floor(d / 100);
    return { x, y, dx: x < 90 ? 1 : -1 };
  };
  const cleanup = async (conn, tag, worldsList, names) => {
    for (const W of worldsList) await conn.query("DELETE FROM world WHERE name = ?", [W]);
    for (const n of names) {
      await conn.query("DELETE FROM game_sessions WHERE growid = ?", [n]);
      await conn.query("DELETE FROM peer WHERE growid = ?", [n]);
    }
    await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${tag}`]);
    await conn.end();
  };

  /*
    AREA LOCK RULE OVERRIDES THE WORLD LOCK + ACCESS OFFER:
    in a locked world a visitor builds/breaks in a public area; a player the
    owner added gets access only by accepting from their own wrench menu;
    world admins cannot build in an area unless added to the area lock too;
    /unaccess gives up the access.
  */
  if (runStage(16)) {
    console.log("\n16. Stage: area lock > world lock, access offer, /unaccess");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    const W = "ACC" + tag, O = "Owner" + tag.toLowerCase(), G = "Guest" + tag.toLowerCase(), A = "Admin" + tag.toLowerCase();
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 202, 1], [O, 2, 10], [G, 2, 10], [A, 2, 10]]);
      for (const n of [O, G, A]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W);
      const P = (k, dy = 0) => ({ x: x + k * dx, y: y + dy });
      const WLp = P(-2), L = P(2), T1 = P(3), T2 = P(-4), T3 = P(2, -1), T4 = P(-3, -1), T5 = P(-5, -1), T6 = P(-5, -2), T7 = P(2, -2), T8 = P(-6, -1);

      // Owner: World Lock, Small Lock, Dirt on T1 (inside the area) and T2 (outside the area), area open to everyone
      await session(st1(O), 2500);
      await session([...joinW(O, W), gpk(3, 242, WLp.x, WLp.y), gpk(3, 202, L.x, L.y), gpk(3, 2, T1.x, T1.y), gpk(3, 2, T2.x, T2.y),
        gpk(3, 32, L.x, L.y), dlgAt("area_lock_edit", L, "checkbox_public|1\ncheckbox_ignore|0\n"), NOOP, "action|quit\n"], 14500);
      await waitUntil(async () => { const t = await tilesOf(conn, W); return t[T2.y * 100 + T2.x]?.fg === 2 && t[L.y * 100 + L.x]?.fg === 202; }, 20000);

      // Guest: in a locked world places and breaks in the PUBLIC area; cannot outside the area (world lock)
      await session(st1(G), 2500);
      await session([...joinW(G, W), gpk(3, 2, T3.x, T3.y), gpk(3, 18, T1.x, T1.y), gpk(3, 18, T1.x, T1.y), gpk(3, 18, T1.x, T1.y),
        gpk(3, 2, T4.x, T4.y), gpk(3, 18, T2.x, T2.y), gpk(3, 18, T2.x, T2.y), gpk(3, 18, T2.x, T2.y), "action|quit\n"], 16000);
      const t1 = await waitUntil(async () => { const t = await tilesOf(conn, W); return t[T3.y * 100 + T3.x]?.fg === 2 ? t : null; }, 20000) ?? await tilesOf(conn, W);
      check("visitor placed a block in a public area of a locked world", t1[T3.y * 100 + T3.x]?.fg === 2);
      check("visitor broke the block in the public area", t1[T1.y * 100 + T1.x]?.fg === 0, `fg=${t1[T1.y * 100 + T1.x]?.fg}`);
      check("visitor could not place outside the area (world lock)", t1[T4.y * 100 + T4.x]?.fg === 0);
      check("visitor could not break outside the area", t1[T2.y * 100 + T2.x]?.fg === 2);

      // Offer: Admin enters first (netid 1), the owner adds them; BEFORE accepting they CANNOT place, AFTER accepting they CAN
      for (const name of [A, O]) await session(st1(name), 2500);
      const aRun = childSession([...joinW(A, W), NOOP, NOOP, NOOP, gpk(3, 2, T5.x, T5.y), NOOP, NOOP,
        "action|wrench\n|netid|1\n", "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|acceptlock\n",
        dlgAt("acceptaccess", WLp, ""), gpk(3, 2, T6.x, T6.y), NOOP, "action|quit\n"], 26000);
      const oRun = childSession([...joinW(O, W),
        gpk(3, 32, WLp.x, WLp.y),
        dlgAt("lock_edit", WLp, "playerNetID|1\ncheckbox_public|0\ncheckbox_disable_music|0\nminimum_entry_level|1\n"),
        ...Array(6).fill(NOOP), `action|input\n|text|/kick ${A}\n`, `action|input\n|text|/pull ${A}\n`, NOOP, "action|quit\n"], 26000, 2250);
      const [aSeen, oSeen] = await Promise.all([aRun, oRun]);
      const at = aSeen.join("\n"), ot = oSeen.join("\n");
      check("access was not granted immediately: offer message", /wants to add you to a .*World Lock.*Wrench yourself to accept/.test(at), at.replace(/\s+/g, " ").slice(-300));
      check("'Offered' notice to the owner", /Offered .*access/.test(ot), ot.replace(/\s+/g, " ").slice(-200));
      check("Accept/Reject in their own wrench menu", /acceptlock/.test(at) && /rejectlock/.test(at));
      check("accepting asks first (Accept Access To World)", /Accept Access To World/.test(at) && /end_dialog\|acceptaccess/.test(at));
      check("accept message (was given access to a World Lock)", /was given access to a/.test(at), at.replace(/\s+/g, " ").slice(-300));
      check("owner-access holder could be kicked", /kicks/.test(at));
      check("owner-access holder could be pulled", /pulls/.test(at));
      const t2 = await waitUntil(async () => { const t = await tilesOf(conn, W); return t[T6.y * 100 + T6.x]?.fg === 2 ? t : null; }, 25000) ?? await tilesOf(conn, W);
      check("admin could NOT place BEFORE accepting", t2[T5.y * 100 + T5.x]?.fg === 0, `fg=${t2[T5.y * 100 + T5.x]?.fg}`);
      check("admin placed AFTER accepting", t2[T6.y * 100 + T6.x]?.fg === 2);
      const [[aRow]] = await conn.query("SELECT uid FROM peer WHERE growid = ?", [A]);
      const [[wRow]] = await conn.query("SELECT access_list FROM world WHERE name = ?", [W]);
      check("was recorded in the access list", String(wRow?.access_list ?? "").includes(String(aRow?.uid)), `${wRow?.access_list} uid=${aRow?.uid}`);

      // Private area: the world admin is not added to the area lock -> cannot place or break in the area; after /unaccess cannot place in the world either
      await session(st1(O), 2500);
      await session([...joinW(O, W), gpk(3, 32, L.x, L.y), dlgAt("area_lock_edit", L, "checkbox_public|0\ncheckbox_ignore|0\n"), NOOP, "action|quit\n"], 9500);
      await session(st1(A), 2500);
      const un = await session([...joinW(A, W), gpk(3, 2, T7.x, T7.y), gpk(3, 18, T3.x, T3.y), gpk(3, 18, T3.x, T3.y), gpk(3, 18, T3.x, T3.y),
        "action|input\n|text|/unaccess\n", gpk(3, 2, T8.x, T8.y), "action|quit\n"], 14000);
      await new Promise((r) => setTimeout(r, 2500));
      const t3 = await tilesOf(conn, W);
      check("world admin could not place in the private area", t3[T7.y * 100 + T7.x]?.fg === 0, `fg=${t3[T7.y * 100 + T7.x]?.fg}`);
      check("world admin could not break the block in the private area", t3[T3.y * 100 + T3.x]?.fg === 2);
      check("/unaccess message", /removed their access from all locks/.test(un.join("\n")), un.join(" / ").replace(/\s+/g, " ").slice(-200));
      check("could not place in the world after /unaccess", t3[T8.y * 100 + T8.x]?.fg === 0);
      const [[wRow2]] = await conn.query("SELECT access_list FROM world WHERE name = ?", [W]);
      check("/unaccess removed from the access list", !String(wRow2?.access_list ?? "").includes(String(aRow?.uid)), String(wRow2?.access_list));
    } finally {
      await cleanup(conn, tag, [W], [O, G, A]);
    }
  }

  /*
    TRADE: two players at the same time; an untradeable item is rejected, count
    window, both sides accept, "Trade Confirmation", "Do The Trade!".
  */
  if (runStage(17)) {
    console.log("\n17. Stage: in-game trade");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    const W = "TRD" + tag, A = "Tradea" + tag.toLowerCase(), B = "Tradeb" + tag.toLowerCase();
    try {
      await grant(conn, tag, [[A, 242, 3], [B, 10, 20]]);
      for (const n of [A, B]) await warmUp(n, W);
      check("inventories before the trade", (await invOf(conn, A, 242)) === 3 && (await invOf(conn, B, 10)) === 20,
        `A.WL=${await invOf(conn, A, 242)} B.Rock=${await invOf(conn, B, 10)}`);

      for (const name of [A, B]) await session(st1(name), 2500);
      const bRun = childSession([...joinW(B, W), NOOP, NOOP, `action|input\n|text|/trade ${A}\n`,
        "action|mod_trade\nitemID|10\n", "action|dialog_return\ndialog_name|trade_item\nitemID|10\ncount|15\n",
        NOOP, NOOP, NOOP, "action|trade_accept\nstatus|1\nitem|242|2\n", NOOP,
        "action|dialog_return\ndialog_name|trade_confirm\nbuttonClicked|dothetrade\n", NOOP, NOOP, "action|quit\n"], 28000);
      const aRun = childSession([...joinW(A, W), `action|input\n|text|/trade ${B}\n`,
        "action|mod_trade\nitemID|9640\n", "action|mod_trade\nitemID|242\n", "action|dialog_return\ndialog_name|trade_item\nitemID|242\ncount|2\n",
        NOOP, NOOP, "action|trade_accept\nstatus|1\nitem|10|15\n", NOOP,
        "action|dialog_return\ndialog_name|trade_confirm\nbuttonClicked|dothetrade\n", NOOP, NOOP, "action|quit\n"], 26000, 2250);
      const [bSeen, aSeen] = await Promise.all([bRun, aRun]);
      const at = aSeen.join("\n"), bt = bSeen.join("\n");
      check("TRADE ALERT reached the other side", /TRADE ALERT/.test(bt), bt.replace(/\s+/g, " ").slice(-300));
      check("trade window opened (OnStartTrade)", /OnStartTrade/.test(at) && /OnStartTrade/.test(bt));
      check("untradeable item was rejected", /You'd be sorry if you lost that/.test(at));
      check("count window (Trade how many?)", /Trade how many/.test(at));
      check("offer reached both sides (add_slot)", /add_slot\|242\|2/.test(bt) && /add_slot\|10\|15/.test(at));
      check("Trade Confirmation window", /Trade Confirmation/.test(at) && /Trade Confirmation/.test(bt));
      check("trade announcement", /traded 2 World Lock to/.test(at + bt), (at + bt).replace(/\s+/g, " ").slice(-300));
      const done = await waitUntil(async () => (await invOf(conn, A, 10)) === 15, 20000);
      check("A: got 15 Rock, 1 WL left", Boolean(done) && (await invOf(conn, A, 242)) === 1, `A.Rock=${await invOf(conn, A, 10)} A.WL=${await invOf(conn, A, 242)}`);
      check("B: got 2 WL, 5 Rock left", (await invOf(conn, B, 242)) === 2 && (await invOf(conn, B, 10)) === 5, `B.WL=${await invOf(conn, B, 242)} B.Rock=${await invOf(conn, B, 10)}`);
      check("My First World Lock is still there (untradeable)", (await invOf(conn, A, 9640)) === 1);
      /* Social Portal > Trade History: the trade, who with and what went each way */
      await session(st1(A), 2500);
      const hist = await session([...joinW(A, W), NOOP, "action|friends\n", NOOP, "action|dialog_return\ndialog_name|socialportal\nbuttonClicked|trade_history\n", NOOP, "action|quit\n"], 11000);
      const ht = hist.join("\n");
      check("Social Portal > Trade History lists the trade (partner, gave, received)",
        /`wTrade History``/.test(ht) && new RegExp(`Traded with ${B}`).test(ht) && /Gave:`` `o2 World Lock``/.test(ht) && /Received:`` `o15 Rock``/.test(ht), ht.replace(/\s+/g, " ").slice(-300));
    } finally {
      await conn.query("DELETE FROM trade_log WHERE partner IN (?, ?)", [A, B]);
      await cleanup(conn, tag, [W], [A, B]);
    }
  }

  /*
    WORLD MODERATION: the owner kicks/pulls/World Bans a visitor; the banned
    visitor cannot enter the world until /uba; a visitor cannot kick the owner.
  */
  if (runStage(18)) {
    console.log("\n18. Stage: world moderation (kick / pull / ban / uba)");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    const W = "MOD" + tag, O = "Lord" + tag.toLowerCase(), V = "Visit" + tag.toLowerCase();
    try {
      await grant(conn, tag, [[O, 242, 1]]);
      for (const n of [O, V]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W);
      await session(st1(O), 2500);
      await session([...joinW(O, W), gpk(3, 242, x - 2 * dx, y), NOOP, "action|quit\n"], 8000);
      await waitUntil(async () => { const [[r]] = await conn.query("SELECT owner FROM world WHERE name = ?", [W]); return r?.owner > 0; }, 20000);

      for (const name of [O, V]) await session(st1(name), 2500);
      const vRun = childSession([...joinW(V, W), NOOP, `action|input\n|text|/kick ${O}\n`, NOOP, NOOP, NOOP, NOOP,
        `action|join_request\nname|${W}\ninvitedWorld|0\n`, NOOP, `action|join_request\nname|${W}\ninvitedWorld|0\n`, NOOP, "action|quit\n"], 26000);
      const oRun = childSession([...joinW(O, W), "action|wrench\n|netid|1\n",
        "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|kick\n",
        "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|pull\n",
        `action|input\n|text|/ban ${V}\n`, NOOP, NOOP, "action|input\n|text|/uba\n", NOOP, NOOP, "action|quit\n"], 24000, 2250);
      const [vSeen, oSeen] = await Promise.all([vRun, oRun]);
      const vt = vSeen.join("\n"), ot = oSeen.join("\n");
      check("visitor could not kick the owner", /You can only kick people standing in an area you control/.test(vt), vt.replace(/\s+/g, " ").slice(-300));
      check("Kick/Pull/World Ban are in the owner's wrench menu", /\|kick\|/.test(ot) && /\|pull\|/.test(ot) && /\|worldban\|/.test(ot), ot.replace(/\s+/g, " ").slice(-300));
      check("kick: was killed and returned to the door", /kicks/.test(vt) && /OnKilled/.test(vt));
      const bubbles = (run) => variantCalls(run.raw).filter((c) => c[0] === "OnTalkBubble").map((c) => String(c[2] ?? ""));
      check("kick/pull/ban/uba never show a talk bubble", ![...bubbles(vSeen), ...bubbles(oSeen)].some((b) => /kicks|pulls|world bans|unbanned|banned/.test(b)),
        JSON.stringify([...bubbles(vSeen), ...bubbles(oSeen)]));
      check("the kick is a death everyone sees (OnKilled reaches the owner)", variantCalls(oSeen.raw).some((c) => c[0] === "OnKilled"));
      check("pull overlay for the target", /You were pulled by/.test(vt));
      check("world ban: Growtopia's line and the actor's own line", /world bans/.test(ot) && /You've banned .* for one hour/.test(ot));
      check("pull: was pulled", /pulls/.test(vt));
      check("ban: was thrown out of the world", /banned.* from .* for 1 hour/.test(vt));
      check("could not enter while banned", /banned from that world by its owner/.test(vt));
      check("/uba: bans were lifted", /unbanned everyone/.test(ot));
      check("re-entered after /uba", (vt.match(new RegExp(`World ${W} entered|World \`w${W}`, "g")) ?? []).length >= 2, String((vt.match(/entered/g) ?? []).length));
    } finally {
      await cleanup(conn, tag, [W], [O, V]);
    }
  }

  /*
    DROP / PICKUP / RECYCLE / WORLD BOUNDARY / DOORS (single player).
  */
  if (runStage(19)) {
    console.log("\n19. Stage: drop/pickup wall, recycle gem, world boundary, doors");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    const W = "DRP" + tag, W2 = "DST" + tag, P = "Dropper" + tag.toLowerCase();
    try {
      await grant(conn, tag, [[P, 2, 20], [P, 242, 2], [P, 1796, 1], [P, 60, 1], [P, 12, 1]]);
      await warmUp(P, W);
      const { x, y, dx } = await doorOf(conn, W);
      await conn.query("UPDATE peer SET supporter = 1 WHERE growid = ?", [P]); // @note only Supporters recycle for gems (wiki "Trash")
      const [[g0]] = await conn.query("SELECT gems FROM peer WHERE growid = ?", [P]);
      // The player stands at the door, facing right. 1) drop in front (empty) -> object 1; 2) place a block on that tile (the object is inside the block);
      // 3) try to pick up object 1 (rejected); 4) drop while the front is full -> onto its own tile (object 2); 5) pick up object 2 (accepted)
      const right = dx > 0;
      const front = { x: x + (right ? 1 : -1), y };
      await session(st1(P), 2500);
      const run = await session([...joinW(P, W), movePk(x * 32, y * 32, !right),
        "action|drop\n|itemID|2\n", "action|dialog_return\ndialog_name|drop_item\nitemID|2\ncount|1\n",
        gpk(3, 2, front.x, front.y), gpk(11, 1, 0, 0),
        "action|dialog_return\ndialog_name|drop_item\nitemID|2\ncount|1\n", gpk(11, 2, 0, 0),
        "action|trash\n|itemID|9640\n",
        "action|trash\n|itemID|242\n",
        "action|dialog_return\ndialog_name|trash_item\nitemID|242\ncount|1\n",
        "action|trash\n|itemID|1796\n",
        "action|dialog_return\ndialog_name|trash_item\nitemID|1796\ncount|1\n",
        "action|trash\n|itemID|2\n",
        "action|dialog_return\ndialog_name|trash_item\nitemID|2\ncount|10\n",
        movePk(x * 32, -600), NOOP, "action|quit\n"], 26000);
      const rt = run.join("\n");
      const objects = await waitUntil(async () => {
        const [[r]] = await conn.query("SELECT objects FROM world WHERE name = ?", [W]);
        if (!r?.objects) return null; const b = Buffer.from(r.objects);
        if (b.readUInt32LE(0) !== 0xffffffff) return null;
        const out = []; const n = b.readUInt32LE(8);
        for (let i = 0, at = 12; i < n && at + 16 <= b.length; i++, at += 16)
          out.push({ id: b.readInt16LE(at), x: b.readFloatLE(at + 2), y: b.readFloatLE(at + 6), count: b.readInt16LE(at + 10), uid: b.readUInt32LE(at + 12) });
        return out.length ? out : null;
      }, 20000) ?? [];
      const o1 = objects.find((o) => o.uid === 1), o2 = objects.find((o) => o.uid === 2);
      check("dropped onto the empty tile in front (object 1)", o1 && Math.floor(o1.x / 32) === front.x, JSON.stringify(objects));
      check("item inside the block could NOT be picked up", Boolean(o1));
      check("with the front full it dropped onto its own tile and was picked up", !o2 && (await invOf(conn, P, 2)) === 20 - 2 - 1 - 10 + 1,
        `inv=${await invOf(conn, P, 2)} o2=${JSON.stringify(o2)}`);
      check("recycle warning for an untradeable item", /UNTRADEABLE/.test(rt), rt.replace(/\s+/g, " ").slice(-200));
      check("World Lock 200 gems", /1 `wWorld Lock`` recycled, `w200`` gems earned/.test(rt), rt.replace(/\s+/g, " ").slice(-300));
      check("Diamond Lock 0 gems", /1 `wDiamond Lock`` recycled, `w0`` gems earned/.test(rt));
      const [[g1]] = await conn.query("SELECT gems FROM peer WHERE growid = ?", [P]);
      const gained = Number(g1.gems) - Number(g0.gems);
      check("gem balance (200 + 0..10 depending on rarity)", gained >= 200 && gained <= 210, `+${gained}`);
      const setPos = variantCalls(run.raw).filter((a) => a[0] === "OnSetPos").map((a) => a[1]);
      check("player who left the world bounds was put back inside (OnSetPos y=0)", setPos.some((v) => Array.isArray(v) && v[1] === 0), JSON.stringify(setPos));

      /* Not a Supporter: the Trash tool only destroys, no gems */
      await conn.query("UPDATE peer SET supporter = 0 WHERE growid = ?", [P]);
      const [[g2]] = await conn.query("SELECT gems FROM peer WHERE growid = ?", [P]);
      await session(st1(P), 2500);
      const tr = (await session([...joinW(P, W), "action|trash\n|itemID|242\n", "action|dialog_return\ndialog_name|trash_item\nitemID|242\ncount|1\n", NOOP, "action|quit\n"], 12000)).join("\n");
      const [[g3]] = await conn.query("SELECT gems FROM peer WHERE growid = ?", [P]);
      check("a player who is not a Supporter trashes without gems (Trash, not Recycle)", /`4Trash`` `wWorld Lock``/.test(tr) && /1 `wWorld Lock`` trashed\./.test(tr) && !/gems earned/.test(tr)
        && Number(g3.gems) === Number(g2.gems) && (await invOf(conn, P, 242)) === 0, `${g2.gems} -> ${g3.gems} ` + tr.replace(/\s+/g, " ").slice(-200));

      // Doors: the entrance is CLOSED by default, "public" is only 0x80; door locked + target/ID persistent
      const E = { x: x - 2 * dx, y }, D = { x: x - 3 * dx, y };
      await session(st1(P), 2500);
      await session([...joinW(P, W2), NOOP, "action|quit\n"], 7000);
      const d2 = await doorOf(conn, W2);
      const E2 = { x: d2.x - 2 * d2.dx, y: d2.y }, D2 = { x: d2.x - 3 * d2.dx, y: d2.y };
      await session(st1(P), 2500);
      await session([...joinW(P, W2), gpk(3, 60, E2.x, E2.y), gpk(3, 12, D2.x, D2.y), NOOP, "action|quit\n"], 10000);
      const e0 = await waitUntil(async () => { const t = await tilesOf(conn, W2); return t[E2.y * 100 + E2.x]?.fg === 60 ? t : null; }, 20000) ?? await tilesOf(conn, W2);
      check("entrance is closed by default (no PUBLIC)", (e0[E2.y * 100 + E2.x]?.flags & 0x80) === 0, `flags=${e0[E2.y * 100 + E2.x]?.flags}`);
      await session(st1(P), 2500);
      await session([...joinW(P, W2), gpk(3, 32, E2.x, E2.y), dlgAt("gateway_edit", E2, "checkbox_public|1\n"),
        gpk(3, 32, D2.x, D2.y), dlgAt("door_edit", D2, `door_name|Door\ndoor_target|${W}:K1\ndoor_id|K2\ncheckbox_locked|0\n`), NOOP, "action|quit\n"], 13000);
      const e1 = await waitUntil(async () => { const t = await tilesOf(conn, W2); return (t[E2.y * 100 + E2.x]?.flags & 0x80) ? t : null; }, 20000) ?? await tilesOf(conn, W2);
      const ef = e1[E2.y * 100 + E2.x]?.flags ?? 0;
      check("gateway_edit: PUBLIC (0x80) was set, 0x10 was not written", (ef & 0x80) !== 0 && (ef & 0x10) === 0, `flags=${ef}`);
      check("door 'Is open to public' off: flag 0x08", e1[D2.y * 100 + D2.x]?.door?.flags === 8, JSON.stringify(e1[D2.y * 100 + D2.x]));
      const [[dr]] = await conn.query("SELECT doors FROM world WHERE name = ?", [W2]);
      check("door target and ID were saved", dr?.doors && Buffer.from(dr.doors).toString("latin1").includes(`${W}:K1`) && Buffer.from(dr.doors).toString("latin1").includes("K2"));
    } finally {
      await cleanup(conn, tag, [W, W2], [P]);
    }
  }

  /*
    RECONNECTING AFTER A DROP: the client sends `reconnect|1` with the token and
    player ID from the last OnSendToServer; the server must accept it.
  */
  if (runStage(20)) {
    console.log("\n20. Stage: reconnecting after a drop (reconnect)");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    const R = "Recon" + tag.toLowerCase();
    try {
      const first = await session(st1(R), 3000);
      const call = variantCalls(first.raw).find((a) => a[0] === "OnSendToServer") ?? [];
      const token = Number(call[2] ?? 0), user = Number(call[3] ?? 0);
      check("OnSendToServer provided a token and player ID", token > 0 && user > 0, "redirect fields present");
      const body = (tok, usr, extra = "") => `requestedName|${R}\n` + stage2Body().split("\n").slice(1).join("\n")
        .replace("user|1\n", `user|${usr}\n`).replace("token|0\n", `token|${tok}\n`) + extra;
      const second = await session([body(token, user)], 5000);
      check("second-stage login", /OnSuperMainStartAcceptLogon/.test(second.join("\n")));
      const [[starter]] = await conn.query("SELECT gems, inventory FROM peer WHERE growid = ?", [R]);
      const inv = Buffer.from(starter.inventory);
      const starterItems = [];
      for (let i = 0; i < inv.readInt16LE(4); i++) starterItems.push([inv.readInt16LE(6 + i * 4), inv.readInt16LE(8 + i * 4)]);
      check("new account received only the standard starter items", JSON.stringify(starterItems) === JSON.stringify([[18,1],[32,1],[9640,1]]), JSON.stringify(starterItems));
      check("no free gems were given to the new account", Number(starter.gems) === 0);
      const again = await session([body(token, user, "reconnect|1\n")], 5000);
      check("reconnected with the same token after a drop", /OnSuperMainStartAcceptLogon/.test(again.join("\n")), again.join(" / ").slice(-200));
      const wrong = await session([body(token, user + 1, "reconnect|1\n")], 5000);
      check("same token with a different player ID was REJECTED", !/OnSuperMainStartAcceptLogon/.test(wrong.join("\n")));
      await conn.query("DELETE FROM game_sessions WHERE growid = ?", [R]);
    } finally {
      await cleanup(conn, tag, [], [R]);
    }
  }

  if (runStage(21)) {
    console.log("\n21. Stage: database error during a trade, then retry");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-5).toUpperCase();
    const W = "TXN" + tag, A = "AtomA" + tag, B = "AtomB" + tag;
    const trigger = "test_trade_" + tag;
    const exchange = async () => {
      for (const n of [A, B]) await session(st1(n), 2500);
      const b = childSession([...joinW(B, W), NOOP, NOOP, `action|input\n|text|/trade ${A}\n`,
        "action|mod_trade\nitemID|10\n", "action|dialog_return\ndialog_name|trade_item\nitemID|10\ncount|15\n",
        NOOP, NOOP, NOOP, "action|trade_accept\nstatus|1\nitem|242|2\n", NOOP,
        "action|dialog_return\ndialog_name|trade_confirm\nbuttonClicked|dothetrade\n", NOOP, "action|quit\n"], 25000);
      const a = childSession([...joinW(A, W), `action|input\n|text|/trade ${B}\n`,
        "action|mod_trade\nitemID|242\n", "action|dialog_return\ndialog_name|trade_item\nitemID|242\ncount|2\n",
        NOOP, NOOP, "action|trade_accept\nstatus|1\nitem|10|15\n", NOOP,
        "action|dialog_return\ndialog_name|trade_confirm\nbuttonClicked|dothetrade\n", NOOP, NOOP, NOOP, "action|quit\n"], 25000, 2250);
      return Promise.all([a, b]);
    };
    try {
      await grant(conn, tag, [[A, 242, 3], [B, 10, 20]]);
      for (const n of [A, B]) await warmUp(n, W);
      // Only this temporary account fails, and only when its inventory changes.
      // B saves first; failure while saving A must roll B back too.
      await conn.query(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON peer FOR EACH ROW BEGIN IF NEW.growid = '${A}' AND NOT (NEW.inventory <=> OLD.inventory) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test-only transfer failure'; END IF; END`);
      const refused = (await exchange()).flat().join("\n");
      check("save error was reported to the players", /trade could not be saved/.test(refused));
      check("A kept its items on the save error", await invOf(conn, A, 242) === 3 && await invOf(conn, A, 10) === 0);
      check("B's first write was rolled back too", await invOf(conn, B, 242) === 0 && await invOf(conn, B, 10) === 20);
      await conn.query(`DROP TRIGGER ${trigger}`);
      await exchange();
      check("A could trade again after the error", await invOf(conn, A, 242) === 1 && await invOf(conn, A, 10) === 15);
      check("B could trade again after the error", await invOf(conn, B, 242) === 2 && await invOf(conn, B, 10) === 5);
    } finally {
      await conn.query(`DROP TRIGGER IF EXISTS ${trigger}`);
      await cleanup(conn, tag, [W], [A, B]);
    }
  }

  if (runStage(22)) {
    console.log("\n22. Stage: settings are saved at once in an active world, Cancel changes nothing");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-5).toUpperCase();
    const P = "Sync" + tag, W = "SYN" + tag;
    try {
      await grant(conn, tag, [[P, 242, 1], [P, 202, 1]]);
      await warmUp(P, W);
      const { x, y, dx } = await doorOf(conn, W);
      const wl = { x: x - 2 * dx, y }, area = { x: x + 2 * dx, y };
      await session(st1(P), 2500);
      const run = childSession([...joinW(P, W), gpk(3, 242, wl.x, wl.y), gpk(3, 202, area.x, area.y),
        gpk(3, 32, wl.x, wl.y),
        dlgAt("lock_edit", wl, "checkbox_public|1\nminimum_entry_level|1\n"),
        dlgAt("lock_edit", wl, "buttonClicked|Cancel\ncheckbox_public|0\n"),
        gpk(3, 32, area.x, area.y),
        dlgAt("area_lock_edit", area, "checkbox_public|1\ncheckbox_ignore|0\n"),
        dlgAt("area_lock_edit", area, "buttonClicked|Cancel\ncheckbox_public|0\n"),
        NOOP, NOOP, NOOP, NOOP, "action|quit\n"], 26000);
      await new Promise((r) => setTimeout(r, 18500));
      const [[p]] = await conn.query("SELECT online, current_world FROM peer WHERE growid=?", [P]);
      const [[w]] = await conn.query("SELECT is_public,area_locks FROM world WHERE name=?", [W]);
      check("check was made while the player was still in the world", Number(p.online) === 1 && p.current_world === W);
      check("World Lock public was saved at once and Cancel kept it", Number(w.is_public) === 1);
      const b = Buffer.from(w.area_locks ?? []);
      check("Small Lock public was saved at once and Cancel kept it", b.length > 16 && (b.readUInt8(16) & 1) !== 0);
      await run;
    } finally { await cleanup(conn, tag, [W], [P]); }
  }

  if (runStage(23)) {
    console.log("\n23. Stage: double jump is removed when the last worn wings are recycled");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-5).toUpperCase();
    const P = "Wing" + tag, W = "WNG" + tag;
    try {
      await grant(conn, tag, [[P, 362, 1]]);
      await warmUp(P, W);
      await session(st1(P), 2500);
      const seen = await session([...joinW(P, W), gpk(10, 362, 0, 0),
        "action|trash\n|itemID|362\n",
        "action|dialog_return\ndialog_name|trash_item\nitemID|362\ncount|1\n",
        NOOP, "action|quit\n"], 13000);
      const states = seen.raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 20).map((b) => b.readInt32LE(24));
      check("double jump was enabled when the wings were worn", states.some((n) => (n & 2) !== 0));
      check("wings are not in the inventory after recycling", await invOf(conn, P, 362) === 0);
      check("double jump was removed when the wings were gone", states.length > 1 && (states.at(-1) & 2) === 0, JSON.stringify(states));
    } finally { await cleanup(conn, tag, [W], [P]); }
  }

  if (runStage(24)) {
    console.log("\n24. Stage: donation box empty / filled tile state, live update and reload");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-5).toUpperCase();
    const P = "Box" + tag, W = "BOX" + tag;
    // This isolated world contains ordinary terrain, its main door and one box.
    // Decode the actual map/tile packets, not the database or dialog text.
    const boxTiles = (raw, id = 1452) => {
      const result = [];
      const tile = (b, start) => {
        let at = start + 8;
        const fg = b.readUInt16LE(start);
        if (b[start + 6] & 2) at += 2;
        if ([6, 1452].includes(fg)) {
          const extra = b[at++];
          if (extra === 1) { at += 2 + b.readUInt16LE(at) + 1; }
          else if (extra === 12) {
            for (let i = 0; i < 3; i++) at += 2 + b.readUInt16LE(at);
            at++;
          } else throw new Error(`Unexpected fixture tile extra ${extra}`);
        }
        if (fg === id) result.push(b.subarray(start, at).toString("hex"));
        return at;
      };
      for (const b of raw ?? []) {
        if (b.length < 60 || b.readUInt32LE(0) !== 4) continue;
        if (b[4] === 5 && b.readUInt16LE(60) === id) tile(b, 60);
        if (b[4] === 4) {
          let at = 85 + b.readUInt16LE(66);
          for (let n = 0; n < 6000; n++) at = tile(b, at);
        }
      }
      return result;
    };
    try {
      await grant(conn, tag, [[P, 1452, 1], [P, 16, 5]]);
      await warmUp(P, W);
      const { x, y, dx } = await doorOf(conn, W), at = { x: x + 2 * dx, y };
      await session(st1(P), 2500);
      const placed = await session([...joinW(P, W), gpk(3, 1452, at.x, at.y), "action|quit\n"], 9000);
      check("donation box placed", (await tilesOf(conn, W))[at.y * 100 + at.x]?.fg === 1452);
      await session(st1(P), 2500);
      const filled = await session([...joinW(P, W), gpk(3, 32, at.x, at.y),
        dlgAt("donation_edit", at, "donate_item|16\n"),
        dlgAt("donation_confirm", at, "itemid|16\ndonate_count|2\ndonate_comment|Visual check\n"),
        NOOP, "action|quit\n"], 12000);
      const empty = boxTiles(filled.raw.filter((b) => b[4] === 4)).at(-1);
      const fillUpdates = boxTiles(filled.raw.filter((b) => b[4] === 5));
      check("gift really entered box", /places .*2.*Grass.*into the Donation Box/.test(filled.join("\n")));
      check("filled box broadcasts a changed tile to client", !!empty && fillUpdates.some((v) => v !== empty), JSON.stringify({ empty, fillUpdates }));
      await session(st1(P), 2500);
      const take = await session([...joinW(P, W), gpk(3, 32, at.x, at.y), dlgAt("donation_edit", at, "buttonClicked|donation_takeall\n"), NOOP, "action|quit\n"], 11500);
      const savedFilled = boxTiles(take.raw.filter((b) => b[4] === 4)).at(-1);
      check("rejoining keeps filled appearance", !!savedFilled && savedFilled !== empty, JSON.stringify({ empty, savedFilled }));
      const takeUpdates = boxTiles(take.raw.filter((b) => b[4] === 5));
      check("taking last gift broadcasts empty appearance", !!empty && takeUpdates.includes(empty), JSON.stringify(takeUpdates));
      check("gift inventory conserved", await invOf(conn, P, 16) === 5);
      await session(st1(P), 2500);
      const rejoin = await session([...joinW(P, W), "action|quit\n"], 7500);
      check("rejoining keeps empty appearance", boxTiles(rejoin.raw).at(-1) === empty);
    } finally { await cleanup(conn, tag, [W], [P]); }
  }

  if (runStage(25)) {
    console.log("\n25. Stage: invisible and visible ghost staff entry and departure announcements");
    const conn = await gameDb();
    const tag = Date.now().toString(36).slice(-5).toUpperCase();
    const O = "Watch" + tag, P = "Staff" + tag, W = "GHO" + tag;
    try {
      for (const hidden of [true, false]) {
        await session(st1(O), 2500);
        await session(st1(P, "DEVELOPER"), 2500);
        const observer = childSession([...joinW(O, W), ...Array(10).fill(NOOP), "action|quit\n"], 22000);
        const staff = childSession([st2(P), "action|enter_game\n", hidden ? "action|input\n|text|/invis\n" : "action|input\n|text|/ghost\n",
          `action|join_request\nname|${W}\ninvitedWorld|0\n`, NOOP, "action|quit\n"], 12000, 3000);
        const [seen, subject] = await Promise.all([observer, staff]);
        const calls = variantCalls(seen.raw);
        const announcements = calls.filter((c) => ["OnConsoleMessage", "OnTalkBubble"].includes(c[0]))
          .flatMap((c) => c.slice(1)).filter((v) => typeof v === "string" && v.includes(P));
        check(`${hidden ? "invisible" : "visible ghost"} staff actually entered`, subject.some((s) => s.includes(W) && s.includes("entered")));
        if (hidden) {
          check("invisible entry has no console or bubble announcement", !announcements.some((v) => v.includes("entered")), announcements.join(" / "));
          check("invisible departure has no console announcement", !announcements.some((v) => v.includes("left")), announcements.join(" / "));
        } else {
          check("visible ghost staff entry includes @GrowID", announcements.some((v) => v.includes("@" + P) && v.includes("entered")), announcements.join(" / "));
          check("visible ghost staff departure announced", announcements.some((v) => v.includes("@" + P) && v.includes("left")), announcements.join(" / "));
        }
      }
    } finally { await cleanup(conn, tag, [W], [O, P]); }
  }


  if (runStage(26)) {
    console.log("\n26. Stage: anti-cheat evidence, legitimate dialogs, desync and rule modes");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "Ac" + tag, S = "AcStaff" + tag, R = "Review" + tag, M = "Modes" + tag, W = "AC" + tag.toUpperCase();
    const [policy] = await conn.query("SELECT * FROM security_control WHERE id=1");
    const [rules] = await conn.query("SELECT kind,mode FROM security_rules WHERE kind IN ('FORGED_PACKET','FORGED_DIALOG','DIALOG_TAMPERED','INVALID_TILE')");
    const events = async (name) => (await conn.query("SELECT kind,high_confidence FROM security_events WHERE growid=? ORDER BY id", [name]))[0];
    const banned = async (name) => Number((await conn.query("SELECT banned_until FROM peer WHERE growid=?", [name]))[0][0]?.banned_until ?? 0) > Date.now() / 1000;
    try {
      await conn.query("UPDATE security_control SET enabled=1,auto_ban=1,threshold=3,window_seconds=300,ban_seconds=86400 WHERE id=1");
      await conn.query("UPDATE security_rules SET mode=IF(kind='INVALID_TILE','review','enforce') WHERE kind IN ('FORGED_PACKET','FORGED_DIALOG','DIALOG_TAMPERED','INVALID_TILE')");
      await grant(conn, tag, [[P, 2, 3]]);
      await warmUp(P, W); // Also allows the policy cache to refresh.
      await session(st1(P), 2500);
      const good = await session([...joinW(P, W), "action|drop\nitemID|2\n", "action|dialog_return\ndialog_name|drop_item\nitemID|2\ncount|3\n",
        "action|drop\nitemID|2\n", "action|dialog_return\ndialog_name|drop_item\nitemID|2\ncount|3\n", "action|quit\n"], 13000);
      check("legitimate shown drop dialog succeeds", /end_dialog\|drop_item/.test(good.join("\n")) && await invOf(conn, P, 2) === 0);
      check("delayed item retry does not produce cheating evidence", (await events(P)).every((e) => !Number(e.high_confidence)), JSON.stringify(await events(P)));
      check("legitimate drop and stale retry do not ban", !(await banned(P)));

      await grant(conn, tag, [[P, 2, 1]]);
      await warmUp(P, W);
      await session(st1(P), 2500);
      const attack = await session([...joinW(P, W), "action|drop\nitemID|2\n",
        "action|dialog_return\ndialog_name|drop_item\nitemID|242\ncount|1\n",
        "action|dialog_return\ndialog_name|sign_edit\ntilex|1\ntiley|1\nsign_text|forged\n", gpk(9, 0, 0, 0)], 13000);
      const evidence = await events(P);
      for (const kind of ["DIALOG_TAMPERED", "FORGED_DIALOG", "FORGED_PACKET"])
        check(`${kind} recorded as proven`, evidence.some((e) => e.kind === kind && Number(e.high_confidence) === 1), JSON.stringify(evidence));
      check("three proven events suspend disposable PLAYER", await banned(P));
      check("automatic ban has GT warning and Ancient Ones message", /Warning from.*System/.test(attack.join("\n")) && /The Ancient Ones/.test(attack.join("\n")));
      check("one automatic ban is recorded", evidence.filter((e) => e.kind === "AUTO_BAN").length === 1);
      check("tampered hidden item cannot remove owned item", await invOf(conn, P, 2) === 1);

      await session(st1(S, "DEVELOPER"), 2500);
      await session([...joinW(S, W), gpk(9, 0, 0, 0), gpk(9, 0, 0, 0), gpk(9, 0, 0, 0), "action|quit\n"], 12000);
      check("staff evidence is recorded without an automatic ban", (await events(S)).filter((e) => e.kind === "FORGED_PACKET").length === 3 && !(await banned(S)));
      await session(st1(R), 2500);
      await session([...joinW(R, W), gpk(3, 18, 99999, 99999), gpk(3, 18, -1, 2), gpk(3, 18, 100, 60), "action|quit\n"], 12000);
      const review = await events(R);
      check("out-of-world coordinates are review-only and cannot ban", review.filter((e) => e.kind === "INVALID_TILE").length === 3 && review.every((e) => !Number(e.high_confidence)) && !(await banned(R)), JSON.stringify(review));

      await conn.query("UPDATE security_rules SET mode=IF(kind='FORGED_PACKET','review','off') WHERE kind IN ('FORGED_PACKET','FORGED_DIALOG')");
      await new Promise((r) => setTimeout(r, 31000));
      await session(st1(M), 2500);
      await session([...joinW(M, W), gpk(9, 0, 0, 0), gpk(9, 0, 0, 0), gpk(9, 0, 0, 0),
        "action|dialog_return\ndialog_name|drop_item\nitemID|242\ncount|200\n", "action|quit\n"], 13000);
      const modes = await events(M);
      check("review mode records proven packet detector without ban evidence", modes.filter((e) => e.kind === "FORGED_PACKET").length === 3 && modes.every((e) => !Number(e.high_confidence)) && !(await banned(M)), JSON.stringify(modes));
      check("off mode refuses forged dialog without recording it", !modes.some((e) => e.kind === "FORGED_DIALOG") && await invOf(conn, M, 242) === 0);
    } finally {
      if (policy[0]) await conn.query("UPDATE security_control SET enabled=?,auto_ban=?,threshold=?,window_seconds=?,ban_seconds=? WHERE id=1", [policy[0].enabled, policy[0].auto_ban, policy[0].threshold, policy[0].window_seconds, policy[0].ban_seconds]);
      for (const rule of rules) await conn.query("UPDATE security_rules SET mode=? WHERE kind=?", [rule.mode, rule.kind]);
      for (const n of [P, S, R, M]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W], [P, S, R, M]);
    }
  }

  if (runStage(27)) {
    console.log("\n27. Stage: backpack 100/200/500 Gems and website delivery animation");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), P = "Bag" + tag, W = "BAG" + tag.toUpperCase();
    try {
      await conn.query("INSERT INTO grant_queue(growid,gems,item_id,item_count,reason,created_at,ref) VALUES (?,1000,0,0,'test',?,?)", [P, Math.floor(Date.now() / 1000), `test:gems:${tag}`]);
      await warmUp(P, W);
      await session(st1(P), 2500);
      const bought = await session([...joinW(P, W), "action|buy\nitem|upgrade_backpack\n", "action|buy\nitem|upgrade_backpack\n", "action|buy\nitem|upgrade_backpack\n", "action|buy\nitem|upgrade_backpack\n", "action|quit\n"], 14000);
      const results = variantCalls(bought.raw).filter((c) => c[0] === "OnStorePurchaseResult").map((c) => c[1]);
      for (const amount of [100, 200, 500]) check(`backpack upgrade charges ${amount} Gems`, results.some((s) => s.replace(/`./g, "").includes(`for ${amount} Gems.`)), results.join(" / "));
      const [[row]] = await conn.query("SELECT gems,inventory FROM peer WHERE growid=?", [P]);
      check("three upgrades persist 46 slots and 200 Gems", row?.inventory?.readInt32LE(0) === 46 && Number(row.gems) === 200, `${row?.inventory?.readInt32LE(0)} slots, ${row?.gems} Gems`);
      check("unaffordable fourth upgrade leaves balance and capacity intact", results.some((s) => s.includes("can't afford")));
      check("backpack sprite is never an owned item", await invOf(conn, P, 9412) === 0);
      const sprites = bought.raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x13 && b[7] === 5 && b.readInt32LE(48) === 9412);
      check("each successful upgrade sends item-into-avatar animation", sprites.length === 3, `${sprites.length} effects`);

      await session(st1(P), 2500);
      const deliveryRun = childSession([...joinW(P, W), ...Array(11).fill(NOOP), "action|quit\n"], 24000);
      await new Promise((r) => setTimeout(r, 7000));
      await grant(conn, tag, [[P, 16, 5]]);
      const delivered = await deliveryRun;
      const effects = delivered.raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x13 && b[7] === 5 && b.readInt32LE(48) === 16);
      check("website delivery persists its exact item amount", await invOf(conn, P, 16) === 5);
      check("website delivery sends amount and target avatar in purchase effect", effects.length === 1 && effects[0].readInt32LE(12) > 0 && effects[0].readInt32LE(52) === 5, `${effects.length} effects`);
      check("website delivery is acknowledged in game", /Delivered from the website/.test(delivered.join("\n")));
    } finally { await conn.query("DELETE FROM security_events WHERE growid=?", [P]); await cleanup(conn, tag, [W], [P]); }
  }

  if (runStage(28)) {
    console.log("\n28. Stage: public jammer configuration and website broadcast queue");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), O = "JamOwn" + tag, G = "JamGuest" + tag, W = "JAM" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 1276, 1]]);
      for (const n of [O, G]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W), L = { x: x - dx * 2, y }, J = { x: x + dx * 2, y };
      await session(st1(O), 2500);
      const opened = await session([...joinW(O, W), gpk(3, 242, L.x, L.y), gpk(3, 1276, J.x, J.y), gpk(3, 32, J.x, J.y), dlgAt("interaction_edit", J, "checkbox_public|1\n"), "action|quit\n"], 14000);
      check("owner can wrench Punch Jammer public setting", /end_dialog\|interaction_edit/.test(opened.join("\n")) && /Is open to public/.test(opened.join("\n")));
      check("public jammer setting persists", ((await tilesOf(conn, W))[J.y * 100 + J.x]?.flags & 0x80) !== 0);
      await session(st1(G), 2500);
      const visit = await session([...joinW(G, W), gpk(3, 32, J.x, J.y), gpk(3, 18, J.x, J.y), gpk(3, 18, J.x, J.y), gpk(3, 18, J.x, J.y), "action|quit\n"], 13000);
      const publicTile = (await tilesOf(conn, W))[J.y * 100 + J.x];
      check("guest can activate public jammer without destroying it", publicTile?.fg === 1276 && (publicTile.flags & 0x40) !== 0, JSON.stringify(publicTile));
      check("guest cannot change owner's jammer settings", !/end_dialog\|interaction_edit/.test(visit.join("\n")));
      await session(st1(O), 2500);
      await session([...joinW(O, W), gpk(3, 32, J.x, J.y), dlgAt("interaction_edit", J, "checkbox_public|0\n"), "action|quit\n"], 10000);
      const closed = (await tilesOf(conn, W))[J.y * 100 + J.x];
      await session(st1(G), 2500);
      await session([...joinW(G, W), gpk(3, 18, J.x, J.y), "action|quit\n"], 9000);
      const privateTile = (await tilesOf(conn, W))[J.y * 100 + J.x];
      check("private jammer refuses guest activation", privateTile?.fg === 1276 && privateTile.flags === closed.flags && !(privateTile.flags & 0x80));

      await session(st1(G), 2500);
      const receive = childSession([...joinW(G, W), ...Array(8).fill(NOOP), "action|quit\n"], 19000);
      await new Promise((r) => setTimeout(r, 6500));
      const message = "Website broadcast " + tag;
      const [sb] = await conn.query("INSERT INTO broadcast_queue(message,author,role,world,actor_id,requested_at) VALUES (?,?,2,?,?,?)", [message, O, W, `test:${tag}`, Math.floor(Date.now() / 1000)]);
      const [bad] = await conn.query("INSERT INTO broadcast_queue(message,author,role,actor_id,requested_at) VALUES (?,?,0,?,?)", ["Unauthorized " + tag, G, `test:${tag}`, Math.floor(Date.now() / 1000)]);
      const received = await receive;
      const lines = variantCalls(received.raw).filter((c) => c[0] === "OnConsoleMessage").map((c) => c[1]);
      const [[sent]] = await conn.query("SELECT status,processed_at FROM broadcast_queue WHERE id=?", [sb.insertId]);
      const [[rejected]] = await conn.query("SELECT status FROM broadcast_queue WHERE id=?", [bad.insertId]);
      check("website staff broadcast arrives exactly once", lines.filter((s) => s.includes(message)).length === 1);
      check("website broadcast queue marks successful delivery", sent?.status === "SENT" && Number(sent.processed_at) > 0);
      check("non-staff broadcast fails without being sent", rejected?.status === "FAILED" && !lines.some((s) => s.includes("Unauthorized " + tag)));
      const [[e]] = await conn.query("SELECT COUNT(*) n FROM security_events WHERE growid IN (?,?) AND high_confidence=1", [O, G]);
      check("legitimate public jammer flow has no anti-cheat false positives", Number(e.n) === 0);
    } finally {
      await conn.query("DELETE FROM broadcast_queue WHERE actor_id=?", [`test:${tag}`]);
      for (const n of [O, G]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W], [O, G]);
    }
  }

  if (runStage(29)) {
    console.log("\n29. Stage: signed token authority ambiguity");
    const name = "Token" + Date.now().toString(36).slice(-5);
    const sign = (body) => Buffer.from(`${body}\nsig|${crypto.createHmac("sha256", authSecret()).update(body).digest("hex")}`).toString("base64");
    const valid = `growId|${name}\nuserId|test-${name}\nrole|PLAYER\nat|${Date.now()}`;
    for (const [label, body] of [
      ["duplicate GrowID", `growId|Founder\n${valid}`], ["duplicate role", `role|DEVELOPER\n${valid}`],
      ["duplicate user ID", `userId|other\n${valid}`], ["duplicate timestamp", `at|1\n${valid}`],
      ["embedded signature", `sig|unused\n${valid}`], ["invalid GrowID", valid.replace(name, "bad`name")],
      ["timestamp suffix", valid + "junk"], ["unknown role", valid.replace("role|PLAYER", "role|OWNER")] // @note FOUNDER is a real rank now (the system account)
    ]) {
      const got = await session(`protocol|225\nltoken|${sign(body)}\nplatformID|1\nadc|1\n`, 2500);
      check(`${label} rejected even with valid HMAC`, !/OnSendToServer/.test(got.join("\n")) && /logon_fail/.test(got.join("\n")));
    }
    const good = await session(`protocol|225\nltoken|${sign(valid)}\nplatformID|1\nadc|1\n`, 2500);
    check("unique valid authority still redirects", /OnSendToServer/.test(good.join("\n")));
    const founder = await session(`protocol|225\nltoken|${sign(valid.replace("role|PLAYER", "role|FOUNDER"))}\nplatformID|1\nadc|1\n`, 2500);
    check("the FOUNDER rank (the system account) is a known role", /OnSendToServer/.test(founder.join("\n")));
  }

  if (runStage(30)) {
    console.log("\n30. Stage: staff powers (find, ghost, warp, free SB/BC) and public Roulette Wheel");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const S = "Staff" + tag, P = "Plain" + tag, O = "RouOwn" + tag, G = "RouGst" + tag;
    const W = "STF" + tag.toUpperCase(), W2 = "STW" + tag.toUpperCase(), RW = "ROU" + tag.toUpperCase();
    const ROULETTE = 758;
    try {
      await session(st1(S, "ADMIN"), 2500);
      const staff = await session([...joinW(S, W),
        "action|input\n|text|/find\n", "action|input\n|text|/ghost\n", "action|input\n|text|/ghost\n",
        `action|input\n|text|/sb first ${tag}\n`, `action|input\n|text|/sb second ${tag}\n`, `action|input\n|text|/bc third ${tag}\n`,
        `action|input\n|text|/warp ${W2}\n`, NOOP, `action|input\n|text|/warp ${W}\n`, NOOP, "action|quit\n"], 22000);
      const st = staff.join("\n");
      const calls = variantCalls(staff.raw);
      check("staff /find opens the item finder, with the Main Door, Bedrock and Data Bedrock the client's list leaves out as buttons",
        /end_dialog\|find_item/.test(st) && st.includes("add_button_with_icon|searchableItemListButton_6_|Main Door|") && st.includes("add_button_with_icon|searchableItemListButton_8_|Bedrock|")
        && st.includes("searchableItemListButton_3760_|Data Bedrock|"));
      check("staff /ghost turns ghost on and off", calls.filter((c) => c[0] === "OnSetClothing" && (c[4] | 0) === -140).length >= 1
        && calls.filter((c) => c[0] === "OnSetClothing").length >= 3);
      for (const word of ["first", "second", "third"])
        check(`staff broadcast '${word}' sent without cooldown`, st.includes(`${word} ${tag}`), st.replace(/\s+/g, " ").slice(-300));
      check("staff broadcasts are free", Number((await conn.query("SELECT gems FROM peer WHERE growid=?", [S]))[0][0]?.gems ?? -1) === 0);
      check("staff /warp twice in a row (no cooldown)", (st.match(/Magically warping to world/g) ?? []).length === 2);
      // SET_CHARACTER_STATE byte 2 = build range, byte 3 = punch range (0x80 + extra tiles)
      const states = (run) => run.raw.filter((b) => b.length >= 12 && b.readUInt32LE(0) === 4 && b[4] === 0x14);
      check("a moderator's own avatar spawns with smstate (the zoom-out and the long reach, as developers)",
        variantCalls(staff.raw).some((c) => c[0] === "OnSpawn" && String(c[1]).includes("type|local") && String(c[1]).includes("smstate|1\n")),
        variantCalls(staff.raw).filter((c) => c[0] === "OnSpawn").map((c) => String(c[1]).replace(/\n/g, " ").slice(0, 160)).join(" || "));
      check("staff character state carries the 10-tile reach (0x88/0x88)", states(staff).some((b) => b[6] === 0x88 && b[7] === 0x88),
        states(staff).map((b) => b.subarray(4, 8).toString("hex")).join(","));

      /* /ghost: no world edges - out past the side and the top nothing pulls the ghost back; with /ghost off the edge brings them in */
      await session(st1(S, "ADMIN"), 2500);
      const edge = await session([...joinW(S, W), "action|input\n|text|/ghost\n", NOOP, movePk(10 * 32, 5 * 32), NOOP, movePk(-200, -100), NOOP,
        movePk(-400, -300), NOOP, "action|input\n|text|/ghost\n", NOOP, movePk(-400, -300), NOOP, "action|quit\n"], 18000);
      const edgeText = edge.join("\n"), offAt = edgeText.lastIndexOf("Ghost mode OFF");
      const setPos = variantCalls(edge.raw).filter((c) => c[0] === "OnSetPos").map((c) => c[1]);
      check("/ghost: no world edges (out past the side and the top, no pull-back); /ghost off: brought back inside",
        offAt > 0 && setPos.filter((v) => Array.isArray(v) && (v[0] <= 0 || v[1] <= 0)).length === 1 && setPos.at(-1)?.[0] === 0 && setPos.at(-1)?.[1] === 0,
        JSON.stringify(setPos)); // @note the first OnSetPos is the spawn; the only edge one comes after /ghost off

      /* /find asks how many after the item is picked: 7 Dirt */
      await session(st1(S, "ADMIN"), 2500);
      const findRun = (await session([...joinW(S, W), "action|input\n|text|/find\n",
        "action|dialog_return\ndialog_name|find_item\nbuttonClicked|searchableItemListButton_2_0_-1\n",
        "action|dialog_return\ndialog_name|find_amount\nitemID|2\ncount|7\n", NOOP, "action|quit\n"], 12000)).join("\n");
      check("/find asks how many before giving the item", /end_dialog\|find_amount/.test(findRun) && /Added 7 Dirt/.test(findRun), findRun.replace(/\s+/g, " ").slice(-200));
      check("/find gives exactly the chosen amount", (await invOf(conn, S, 2)) === 7, String(await invOf(conn, S, 2)));
      check("/find opens again after an item is given (take several in a row)", (findRun.split("Added 7 Dirt")[1] ?? "").includes("end_dialog|find_item"), findRun.replace(/\s+/g, " ").slice(-200));

      await session(st1(P), 2500);
      // The world must finish loading before /sb ("Enter a world first" otherwise)
      const plainRun = await session([...joinW(P, W), NOOP, NOOP, `action|input\n|text|/sb hello ${tag}\n`, `action|input\n|text|/warp ${W2}\n`,
        "action|input\n|text|/ghost\n", "action|quit\n"], 15000);
      const plain = plainRun.join("\n");
      check("player character state keeps the default reach (0x80/0x80)", states(plainRun).length > 0 && states(plainRun).every((b) => b[6] === 0x80 && b[7] === 0x80),
        states(plainRun).map((b) => b.subarray(4, 8).toString("hex")).join(","));
      // The server echoes the typed command; only an "[SB]" line would be a broadcast
      check("player SB still costs gems", /Not enough gems/.test(plain) && !new RegExp(`\\[SB\\][^\\n]*hello ${tag}`).test(plain), plain.replace(/\s+/g, " ").slice(-300));
      // A staff command answers a player exactly like an unknown command
      check("player /warp and /ghost look like unknown commands", (plain.match(/Unknown command/g) ?? []).length >= 2 && !/for staff only/i.test(plain));

      // Thrown items (Paper Airplane, Rubber Band Airplane, Flying Disc) have no reach limit in the client
      const door = await doorOf(conn, W), far = { x: door.x < 50 ? 99 : 0, y: door.y < 30 ? 59 : 0 };
      await session(st1(P), 2500);
      await session([...joinW(P, W), NOOP, gpk(3, 3704, far.x, far.y), gpk(3, 4284, far.x, far.y), gpk(3, 6326, far.x, far.y), gpk(3, 2, far.x, far.y), NOOP, "action|quit\n"], 15000);
      const reach = (await conn.query("SELECT kind,detail FROM security_events WHERE growid=? AND kind='REACH_HACK'", [P]))[0];
      check("far thrown items raise no reach evidence; a far block does", reach.length === 1 && /place/.test(reach[0].detail), JSON.stringify(reach));

      await grant(conn, tag, [[O, 242, 1], [O, ROULETTE, 1]]);
      for (const n of [O, G]) await warmUp(n, RW);
      const { x, y, dx } = await doorOf(conn, RW), L = { x: x - dx * 2, y }, R = { x: x + dx * 2, y };
      await session(st1(O), 2500);
      const opened = (await session([...joinW(O, RW), gpk(3, 242, L.x, L.y), gpk(3, ROULETTE, R.x, R.y), gpk(3, 32, R.x, R.y),
        dlgAt("interaction_edit", R, "checkbox_public|1\n"), "action|quit\n"], 14000)).join("\n");
      check("owner can wrench the Roulette Wheel public setting", /end_dialog\|interaction_edit/.test(opened) && /Is open to public/.test(opened));
      check("public Roulette Wheel setting persists", ((await tilesOf(conn, RW))[R.y * 100 + R.x]?.flags & 0x80) !== 0);
      await session(st1(G), 2500);
      const spin = (await session([...joinW(G, RW), gpk(3, 18, R.x, R.y), NOOP, NOOP, "action|quit\n"], 12000)).join("\n");
      check("guest can spin a public Roulette Wheel", new RegExp(`${G}.{0,12} spun the wheel`).test(spin), spin.replace(/\s+/g, " ").slice(-200));
      check("guest spin does not break the wheel", (await tilesOf(conn, RW))[R.y * 100 + R.x]?.fg === ROULETTE);
      await session(st1(O), 2500);
      await session([...joinW(O, RW), gpk(3, 32, R.x, R.y), dlgAt("interaction_edit", R, "checkbox_public|0\n"), "action|quit\n"], 10000);
      await session(st1(G), 2500);
      const refused = (await session([...joinW(G, RW), gpk(3, 18, R.x, R.y), NOOP, NOOP, "action|quit\n"], 12000)).join("\n");
      check("private Roulette Wheel refuses guests", !new RegExp(`${G}.{0,12} spun the wheel`).test(refused) && (await tilesOf(conn, RW))[R.y * 100 + R.x]?.fg === ROULETTE);
      const [[e]] = await conn.query("SELECT COUNT(*) n FROM security_events WHERE growid IN (?,?,?,?) AND high_confidence=1 AND kind<>'REACH_HACK'", [S, P, O, G]);
      check("staff powers and roulette flow raise no anti-cheat evidence", Number(e.n) === 0);
    } finally {
      for (const n of [S, P, O, G]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W, W2, RW], [S, P, O, G]);
    }
  }

  if (runStage("31")) {
    console.log("\n31. Stage: items.dat sent to clients carries the OldGrowtopia title, start screen and gazette banner");
    const { ItemsDat } = await import("grow-items");
    const hashOf = (buf) => { let a = 0x55555555; for (const b of buf) a = (((a << 5) | (a >>> 27)) + b) >>> 0; return a >>> 0; };
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), P = "Brand" + tag;
    try {
      await session(st1(P), 2500);
      const run = await session([st2(P), NOOP, "action|refresh_item_data\n", NOOP, NOOP, NOOP, "action|quit\n"], 26000);
      const advertised = variantCalls(run.raw).find((c) => c[0] === "OnSuperMainStartAcceptLogonHrdxs47254722215a")?.[1];
      const packet = run.raw.find((b) => b.length > 1_000_000 && b.readUInt32LE(0) === 4 && b[4] === 0x10);
      check("client receives items.dat on refresh_item_data", Boolean(packet), `${run.raw.length} packets`);
      if (packet) {
        const data = packet.subarray(60);
        check("advertised items.dat hash matches the bytes sent", advertised === hashOf(data), `${advertised} vs ${hashOf(data)}`);
        const dat = new ItemsDat([...data]);
        await dat.decode();
        const item = (id) => [...dat.meta.items.values()].find((it) => Number(it.id) === id);
        check("Roulette Wheel is wrenchable in the client (flag 0x02)", (Number(item(758)?.flags) & 0x02) !== 0, String(item(758)?.flags));
        check("the Heroman Cape is in the client's item lists (/find): no hidden flag 0x400; Bedrock keeps its flags (the client leaves it out by id anyway)",
          (Number(item(350)?.flags) & 0x400) === 0 && (Number(item(350)?.flags) & 0x04) !== 0 && (Number(item(8)?.flags) & 0x400) !== 0, `350: ${item(350)?.flags}, 8: ${item(8)?.flags}`);
        const base = process.env.SMOKE_BASE ?? process.env.SITE_URL ?? "http://site:3000";
        for (const [id, file] of [[12, "interface/large/news_banner.rttex"], [13288, "interface/large/game_title_themed.rttex"], [15476, "GameData/UI/StartScreen.rcss"]]) {
          const it = item(id);
          const served = Buffer.from(await (await fetch(`${base}/cache/${file}`)).arrayBuffer());
          check(`item ${id} makes clients download our ${file.split("/").pop()} (hash of the CDN file)`,
            it?.extraFile === file && (Number(it.extraFileHash) >>> 0) === hashOf(served) && hashOf(served) !== 0, // @note grow-items reads the u32 as signed
            `${it?.extraFile} ${it?.extraFileHash} vs CDN ${hashOf(served)} (${served.length} bytes)`);
        }
        // Files every client downloads at login: the hash in items.dat must match the CDN copy, or the
        // client downloads them again at every login (pinned by scripts/pin-cdn-files.mjs)
        for (const [field, name] of [["texture", "tiles_page16.rttex"], ["extraFile", "interface/large/store_buttons/store_buttons38.rttex"]]) {
          const it = [...dat.meta.items.values()].find((x) => x[field] === name);
          const file = field === "texture" ? `game/${name}` : name;
          const served = Buffer.from(await (await fetch(`${base}/cache/${file}`)).arrayBuffer());
          const listed = Number(field === "texture" ? it?.textureHash : it?.extraFileHash) >>> 0;
          check(`${file.split("/").pop()} is downloaded once, not at every login`, Boolean(it) && listed === hashOf(served), `${listed} vs CDN ${hashOf(served)}`);
        }
        const style = Buffer.from(await (await fetch(`${base}/cache/GameData/UI/StartScreen.rcss`)).arrayBuffer()).toString("utf8");
        check("start screen shows the OldGrowtopia title without a theme too", !style.includes('image("interface/large/game_title.rttex"') && style.includes('image("interface/large/game_title_themed.rttex"'));

        // Client files no item names, carried by an item whose download hint another item names too
        // (server/include/database/items.cpp CARRIERS): ours is downloaded, the original still is
        for (const [id, file, also, original] of [
          [7846, "interface/flags/rt.rttex", 10472, "game/player_feet10.rttex"],
          [11296, "GameData/UI/Windows/Console/Console.rcss", 44, "interface/large/gui_shop_grow_pass.rttex"],
          [5318, "interface/handle_big.rttex", 7476, "audio/twinkling_lights.wav"],
          [11206, "GameData/UI/WorldUI/RightMenuPanel.rml", 11228, "interface/large/gui_wrench_title.rttex"],
        ]) {
          const it = item(id);
          const served = Buffer.from(await (await fetch(`${base}/cache/${file}`)).arrayBuffer());
          check(`item ${id} makes clients download our ${file.split("/").pop()} (hash of the CDN file)`,
            it?.extraFile === file && (Number(it.extraFileHash) >>> 0) === hashOf(served) && served.length > 0,
            `${it?.extraFile} ${it?.extraFileHash} vs CDN ${hashOf(served)} (${served.length} bytes)`);
          check(`${original.split("/").pop()} is still named by item ${also}`, item(also)?.extraFile === original, String(item(also)?.extraFile));
        }
        // The chat is the client's own, with the tab row above it removed (tabs, direction, lock): All, the
        // direction and docking stay as each player's client keeps them; docked, it moves up into the room.
        const chat = Buffer.from(await (await fetch(`${base}/cache/GameData/UI/Windows/Console/Console.rcss`)).arrayBuffer()).toString("utf8");
        const ours = chat.slice(chat.indexOf("NO TAB ROW"));
        check("the chat stylesheet is the client's own plus the removed tab row",
          /\.docked_style_chat #docked_resize_handle \{\s*display: block;/.test(chat) && ours.length > 0
            && /\.filter_row,\s*\.docked_style_chat \.filter_row,\s*#custom-settings-popup \{\s*display: none;/.test(ours)
            && /\.docked_style_chat\.chat_region \{\s*margin-top: -40dp;/.test(ours)
            && /\.docked_style_chat \.log-panel,\s*\.docked_style_chat \.input-panel \{\s*width: auto;\s*position: relative;\s*left: 172dp;\s*margin-left: -394dp;\s*margin-right: 0dp;\s*\}\s*\.docked_style_chat \.log-panel,\s*\.docked_style_chat \.input-panel \{\s*margin-right: inset-right;\s*\}/.test(ours)
            && /\.docked_style_chat #docked_resize_handle \{\s*margin-left: 2dp;\s*margin-right: 0dp;/.test(ours)
            && /\.docked_style_chat \.message_hint_panel \{\s*left: -208dp;\s*padding-left: inset-left;/.test(ours)
            && /\.docked_style_chat #text-line,\s*\.docked_style_chat #input-text \{\s*margin-left: inset-left;/.test(ours)
            && /\.docked_style_chat \.crazy_jim_panel \{\s*box-sizing: border-box;\s*padding-left: inset-left;/.test(ours)
            && /\.docked_style_chat \.preview-panel \{\s*left: -219dp;\s*right: -169dp;\s*width: auto;\s*margin-right: 0dp;\s*\}\s*\.docked_style_chat \.preview-panel \{\s*margin-right: inset-right;/.test(ours) && /#photoButton \{\s*display: none;/.test(ours)
            && (chat.match(/\{/g) ?? []).length === (chat.match(/\}/g) ?? []).length, ours.slice(0, 160));
        // The tab under the docked chat: the game's size (72 x 36, handle_big.rttex at its scale), hanging under the box's shadow
        const tab = chat.slice(chat.indexOf("PULL TAB LIKE THE INVENTORY'S"));
        check("the chat's pull tab is the game's (72 x 36, hanging under the box's shadow)",
          chat.includes("PULL TAB LIKE THE INVENTORY'S")
            && /\.docked_style_chat #docked_resize_handle \{\s*width: 72dp;\s*height: 36dp;\s*min-width: 72dp;\s*max-width: 72dp;\s*min-height: 36dp;\s*max-height: 36dp;\s*\}/.test(tab)
            // the game's tab is 0.75 x width/height times this chat's dp on a screen wider than 4:3: a phone held sideways (215/100 up) 117.4 x 58.7
            && (tab.match(/@media \(min-aspect-ratio: \d+\/100\)/g) ?? []).length === 25
            && /@media \(min-aspect-ratio: 215\/100\) \{\s*\.docked_style_chat #docked_resize_handle \{\s*width: 117\.4dp;\s*height: 58\.7dp;/.test(tab)
            && /@media \(min-aspect-ratio: 135\/100\) \{\s*\.docked_style_chat #docked_resize_handle \{\s*width: 74\.2dp;\s*height: 37\.1dp;/.test(tab),
          tab.slice(0, 120));
        // The gems in place of the store button: the count from the player's data, a tap opens the store
        const menu = Buffer.from(await (await fetch(`${base}/cache/GameData/UI/WorldUI/RightMenuPanel.rml`)).arrayBuffer()).toString("utf8");
        check("the store button shows the gems as the old game's counter - the count in plain bold white, then the red gem, no background, at the right edge - and still opens the store",
          /<div id="STORE" class="menu-button shop-button gems-button" onclick="OnEvent\(event, 'on-shop'\)" data-model="PlayerInfoModel">/.test(menu)
            && /<div class="gems-box">\s*<div class="gems-count">\{\{PlayerInfo\.gemsCount\}\}<\/div>\s*<div class="gems-icon"\/>\s*<\/div>/.test(menu) && !menu.includes("NumWithSeparator(PlayerInfo.gemsCount)")
            && !menu.includes('class="menu-button shop-button" onclick') && menu.includes('<div id="MENU"') && menu.includes('<div id="CHAT"')
            && /#STORE\.gems-button \{\s*decorator: none;\s*width: 76dp;\s*height: 40dp;\s*position: relative;/.test(chat) && /\.gems-box \{\s*position: absolute;\s*right: 6dp;\s*top: 0dp;\s*width: 300dp;[^}]*justify-content: flex-end;[^}]*pointer-events: none;/.test(chat)
            && /\.gems-count \{[^}]*white-space: nowrap;\s*flex-shrink: 0;[^}]*pointer-events: auto;/.test(chat)
            && /#top_panel \{\s*position: fixed;\s*left: 8dp;\s*top: 10dp;\s*visibility: hidden;\s*pointer-events: none;/.test(chat) && /\.gems-icon \{[^}]*image\(ogt_red_gem contain\)/.test(chat)
            && /@spritesheet ogt_gem_sprites \{\s*src: game\/tiles_page1\.rttex;\s*resolution: 1x;\s*ogt_red_gem: 768px 32px 32px 32px;/.test(chat)
            && /\.gems-count \{[^}]*color: #ffffff;[^}]*font-size: 24dp;[^}]*font-weight: bold;/.test(chat) && !/\.gems-count \{[^}]*font-effect/.test(chat)
            && /\.gems-icon \{\s*width: 22dp;\s*height: 22dp;/.test(chat)
            && !/\.gems-(box|icon|count) \{[^}]*background-color/.test(chat) && !/gems-icon-panel/.test(chat + menu)
            && /#right_panel \{\s*z-index: 11;/.test(chat),
          menu.slice(menu.indexOf("EnableStore"), menu.indexOf("EnableStore") + 200));
        // The chat on every device LOOKS docked but runs floating (docked, iOS loses every other line sent with Done/Enter - the official server too)
        check("the chat runs floating dressed as the docked one (ogtFixChat: lock off, direction on; ogtDressChat: .ogt_docked + the docked place; re-armed after a switch or a tap)",
          /<div id="ogt_chat_fix" class="ogt-wait-a" onanimationend="ogtFixChat\(document\)"\/>/.test(menu)
            && /function ogtFixChat\(document\)[\s\S]*\{ filter_locked = false, filter_direction = true \}[\s\S]*box:Click\(\)/.test(menu)
            && /function ogtDressChat\(document\)[\s\S]*win:SetClass\("ogt_docked", true\)[\s\S]*left = "268dp", right = "268dp", top = "44dp", width = "auto"/.test(menu)
            && /function ogtRearmChatFix\(document\)[\s\S]*SetClass\("ogt-wait-b", a\)/.test(menu)
            && menu.includes("OnEvent(event, 'on-menu'); ogtTapChat(document)") && menu.includes("OnEvent(event, 'on-chat'); ogtTapChat(document)")
            && !/absolute_left|ogtPlaceChat/.test(menu)
            && ((rules) => (rules.match(/\.ogt_docked[ .#{,:]/g) ?? []).length >= (rules.match(/\.docked_style_chat[ .#{,:]/g) ?? []).length)(chat.replace(/\/\*[\s\S]*?\*\//g, ""))
            && /\.ogt_docked #docked_resize_handle \{\s*margin-left: 0dp;\s*margin-right: 0dp;/.test(chat) && !/position: fixed/.test(chat)
            && /local shift = \(\(insets ~= nil and insets\[1\]\) or 0\) \/ 2 - \(document\.offset_left or 0\)[\s\S]*tab\.style\["margin-left"\] = \(shift > 0 and 2 \* shift or 0\) \.\. "px"/.test(menu)
            && /\.ogt_docked \.message_hint_panel \{\s*position: relative;\s*top: -34dp;\s*bottom: auto;\s*height: 0dp;/.test(chat)
            && /\.ogt_docked\.chat_region \{\s*flex-direction: column;/.test(chat) && /\.ogt_docked #move_handle \{\s*display: none;/.test(chat)
            && /#ogt_chat_fix\.ogt-wait-a \{\s*animation: 0\.6s ogt-wait-a;/.test(chat) && /@keyframes ogt-wait-a \{/.test(chat)
            && /#ogt_chat_fix\.ogt-wait-b \{\s*animation: 0\.6s ogt-wait-b;/.test(chat) && /@keyframes ogt-wait-b \{/.test(chat),
          menu.slice(menu.indexOf("function ogtFixChat"), menu.indexOf("function ogtFixChat") + 160));
        // No event button panel under the profile box: every button switched off at login, the panel hidden
        const logon = variantCalls(run.raw).find((c) => String(c[0]).startsWith("OnSuperMainStartAcceptLogon"));
        const buttons = (logon ?? []).map(String).find((a) => a.includes("EventButtonData")) ?? "";
        check("no event button is switched on at login (Piggy Bank, Daily Challenge off)",
          buttons.includes("PiggyBankButton") && buttons.includes("DailyChallenge") && !buttons.includes('"active":true'), buttons.slice(0, 120));
        const eventCss = Buffer.from(await (await fetch(`${base}/cache/GameData/UI/WorldUI/EventButtons/EventButtons.rcss`)).arrayBuffer());
        check("the event button panel is hidden (EventButtons.rcss, carried by item 10290)",
          /#events_panel \{\s*display: none;/.test(eventCss.toString("utf8")) && item(10290)?.extraFile === "GameData/UI/WorldUI/EventButtons/EventButtons.rcss"
            && (Number(item(10290)?.extraFileHash) >>> 0) === hashOf(eventCss), `${item(10290)?.extraFileHash} vs CDN ${hashOf(eventCss)}`);
        const handle = Buffer.from(await (await fetch(`${base}/cache/interface/handle_big.rttex`)).arrayBuffer());
        check("the pull tab is the client's own big tab again (handle_big.rttex)", hashOf(handle) === 4287286137, String(hashOf(handle)));
      }
    } finally {
      await cleanup(conn, tag, [], [P]);
    }
  }

  if (runStage(32)) {
    console.log("\n32. Stage: removed staff commands, Door Mover, weather machines, Telephone, Vending Hub");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const S = "Silent" + tag, O = "Watch" + tag, OW = "Owner" + tag, G = "Guest" + tag;
    const W = "SIL" + T, DW = "DOR" + T;
    const DOOR_MOVER = 1404, STUFF = 3832, DIRT = 2, PHONE = 3898, DL = 1796, BGL = 7188, GROWTOKEN = 1486, DIGIVEND = 9268, HUB = 9270;
    const spawnsOf = (run, name) => variantCalls(run.raw).filter((c) => c[0] === "OnSpawn" && String(c[1]).includes(`name|`) && String(c[1]).includes(name));
    const weathers = (run) => variantCalls(run.raw).filter((c) => c[0] === "OnSetCurrentWeather").map((c) => c[1] | 0);
    try {
      /* /silent, /slient and /noname were removed: unknown for staff and players alike */
      await session(st1(S, "ADMIN"), 2500);
      const staffTry = (await session([...joinW(S, W), NOOP, "action|input\n|text|/silent\n", "action|input\n|text|/slient\n", "action|input\n|text|/noname\n", NOOP, "action|quit\n"], 13500)).join("\n");
      check("staff get 'Unknown command' for /silent, /slient and /noname", (staffTry.match(/Unknown command/g) ?? []).length >= 3);
      await session(st1(O), 2500);
      const playerTry = (await session([...joinW(O, W), NOOP, "action|input\n|text|/silent\n", "action|input\n|text|/slient\n", "action|input\n|text|/noname\n", NOOP, "action|quit\n"], 13500)).join("\n");
      check("players get 'Unknown command' for /silent, /slient and /noname", (playerTry.match(/Unknown command/g) ?? []).length >= 3);

      /* Door Mover: only the owner moves the White Door, and the mover is used up */
      await grant(conn, tag, [[OW, 242, 1], [OW, DOOR_MOVER, 2], [OW, STUFF, 2], [OW, DIRT, 5], [OW, PHONE, 1], [OW, DL, 200], [OW, DIGIVEND, 1], [OW, HUB, 1], [G, DOOR_MOVER, 1]]);
      for (const n of [OW, G]) await warmUp(n, DW);
      const { x, y } = await doorOf(conn, DW);
      const d = x < 50 ? 1 : -1; // @note everything within 2 tiles of the spawn (player reach), towards the middle
      const L = { x: x - d * 2, y }, M = { x: x + d, y: y - 2 };
      await session(st1(OW), 2500);
      await session([...joinW(OW, DW), gpk(3, 242, L.x, L.y), NOOP, gpk(3, DOOR_MOVER, M.x, M.y), NOOP, NOOP, "action|quit\n"], 14000);
      let tiles = await tilesOf(conn, DW);
      check("Door Mover moves the White Door", tiles[M.y * 100 + M.x]?.fg === 6 && tiles[(M.y + 1) * 100 + M.x]?.fg === 8 && tiles[y * 100 + x]?.fg !== 6,
        `${tiles[M.y * 100 + M.x]?.fg}/${tiles[(M.y + 1) * 100 + M.x]?.fg}/${tiles[y * 100 + x]?.fg}`);
      check("Door Mover is used up", (await invOf(conn, OW, DOOR_MOVER)) === 1, String(await invOf(conn, OW, DOOR_MOVER)));
      await session(st1(G), 2500);
      const guestMove = (await session([...joinW(G, DW), gpk(3, DOOR_MOVER, M.x + d, M.y - 2), NOOP, "action|quit\n"], 10000)).join("\n");
      check("a visitor cannot use a Door Mover in someone's world", (await invOf(conn, G, DOOR_MOVER)) === 1 && (await tilesOf(conn, DW))[M.y * 100 + M.x]?.fg === 6, guestMove.replace(/\s+/g, " ").slice(-200));

      /* Weather Machine - Stuff: settings, switching on, a newcomer sees the weather, one per world */
      const { x: nx, y: ny } = await doorOf(conn, DW);
      const SM = { x: nx + d, y: ny - 1 }, SM2 = { x: nx + d * 2, y: ny - 1 }, PH = { x: nx - d, y: ny - 1 };
      const DV = { x: nx - d * 2, y: ny }, HB = { x: nx - d, y: ny }; // @note the hub collects its own row
      await session(st1(OW), 2500);
      const ownerRun = await session([...joinW(OW, DW), gpk(3, STUFF, SM.x, SM.y), gpk(3, 32, SM.x, SM.y),
        dlgAt("weatherspcl", SM, "choose|2\n"), dlgAt("weatherspcl", SM, "gravity|120\nspin|1\ninvert|0\n"), gpk(3, 18, SM.x, SM.y), NOOP,
        gpk(3, STUFF, SM2.x, SM2.y), NOOP, "action|quit\n"], 16000);
      const ownerText = ownerRun.join("\n");
      check("Stuff weather machine opens its settings", /end_dialog\|weatherspcl/.test(ownerText) && /Spin Items/.test(ownerText));
      check("switching the Stuff machine on sends the Stuff weather (29)", weathers(ownerRun).includes(29), JSON.stringify(weathers(ownerRun)));
      check("only one Stuff weather machine per world", /only have one of these per world/.test(ownerText) && (await tilesOf(conn, DW))[SM2.y * 100 + SM2.x]?.fg !== STUFF);
      const [[wrow]] = await conn.query("SELECT weathers FROM world WHERE name=?", [DW]);
      const wb = wrow?.weathers ? Buffer.from(wrow.weathers) : Buffer.alloc(0);
      const setting = wb.length >= 21 ? { x: wb.readInt16LE(4), y: wb.readInt16LE(6), item: wb.readInt32LE(8), gravity: wb.readInt32LE(12), flags: wb[16] } : null;
      check("Stuff settings are saved (Dirt, gravity 120, spin)", setting?.item === DIRT && setting.gravity === 120 && setting.flags === 1, JSON.stringify(setting));
      await session(st1(G), 2500);
      const newcomer = await session([...joinW(G, DW), NOOP, "action|quit\n"], 9000);
      check("a newcomer gets the running weather", weathers(newcomer).includes(29), JSON.stringify(weathers(newcomer)));

      /* Telephone: Crazy Jim's Daily Quest pays 1 Growtoken once a day; Sales-Man sells a Blue Gem Lock for 100 Diamond Locks */
      await session(st1(OW), 2500);
      const phoneRun = await session([...joinW(OW, DW), gpk(3, PHONE, PH.x, PH.y), gpk(3, 32, PH.x, PH.y), dlgAt("use_phone", PH, "dial|12345\n"),
        "action|dialog_return\ndialog_name|phone_crazyjim\nbuttonClicked|dailyquest\n", NOOP, "action|quit\n"], 13000);
      const phoneText = phoneRun.join("\n");
      check("Telephone opens the dial window", /end_dialog\|use_phone/.test(phoneText) && /Phone numbers have 5 digits/.test(phoneText));
      const wants = [...phoneText.matchAll(/add_label_with_icon\|small\|`2(\d+) [^`|]+``\|left\|(\d+)\|/g)].map((m) => [Number(m[2]), Number(m[1])]);
      check("Crazy Jim shows today's two items", /Crazy Jim's Daily Quest/.test(phoneText) && wants.length === 2, JSON.stringify(wants));
      if (wants.length === 2) {
        await grant(conn, tag + "q", wants.map(([id, n]) => [OW, id, n]));
        await warmUp(OW, DW);
        await session(st1(OW), 2500);
        const turnin = "action|dialog_return\ndialog_name|phone_crazyjim\nbuttonClicked|turnin\n";
        await session([...joinW(OW, DW), gpk(3, 32, PH.x, PH.y), dlgAt("use_phone", PH, "dial|12345\n"),
          "action|dialog_return\ndialog_name|phone_crazyjim\nbuttonClicked|dailyquest\n", turnin, NOOP, turnin, NOOP, "action|quit\n"], 15000);
        check("the Daily Quest pays exactly 1 Growtoken", (await invOf(conn, OW, GROWTOKEN)) === 1, String(await invOf(conn, OW, GROWTOKEN)));
        const [[q]] = await conn.query("SELECT quest_day FROM peer WHERE growid=?", [OW]);
        check("the Daily Quest is marked done for today", Number(q?.quest_day) === Math.floor(Date.now() / 86400000));
      }
      await session(st1(OW), 2500);
      await session([...joinW(OW, DW), gpk(3, 32, PH.x, PH.y), dlgAt("use_phone", PH, "dial|53785\n"),
        "action|dialog_return\ndialog_name|phone_salesman\namount|1\nbuttonClicked|buybgl\n", NOOP, "action|quit\n"], 12000);
      check("Sales-Man sells a Blue Gem Lock for 100 Diamond Locks", (await invOf(conn, OW, BGL)) === 1 && (await invOf(conn, OW, DL)) === 100,
        `${await invOf(conn, OW, BGL)} BGL / ${await invOf(conn, OW, DL)} DL`);

      /* Vending Hub: lists the DigiVends of its row */
      await session(st1(OW), 2500);
      const hubRun = await session([...joinW(OW, DW), gpk(3, DIGIVEND, DV.x, DV.y), gpk(3, HUB, HB.x, HB.y), gpk(3, 32, DV.x, DV.y),
        dlgAt("vending", DV, `stockitem|${DIRT}\n`), dlgAt("vending", DV, "setprice|2\nchk_peritem|1\nchk_perlock|0\n"), gpk(3, 32, HB.x, HB.y), NOOP, "action|quit\n"], 16000);
      const hubText = hubRun.join("\n");
      check("Vending Hub lists the DigiVend of its row", /end_dialog\|vending_hub/.test(hubText) && new RegExp(`vend_${DV.x}_${DV.y}`).test(hubText), hubText.replace(/\s+/g, " ").slice(-300));

      const [[e]] = await conn.query("SELECT COUNT(*) n FROM security_events WHERE growid IN (?,?,?,?) AND high_confidence=1", [S, O, OW, G]);
      check("the new features raise no anti-cheat evidence", Number(e.n) === 0, String(e.n));
    } finally {
      for (const n of [S, O, OW, G]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${tag}q`]);
      await cleanup(conn, tag, [W, DW], [S, O, OW, G]);
    }
  }

  /*
    WORLD LOCK SETTINGS (category, World Timer, Home World, World Key), XENONITE CRYSTAL,
    CRAZY JIM'S LIFE GOALS, SALES-MAN SHOPS, EVENT CURRENCY PACKS, DIGIVEND PRICE CHECK.
  */
  if (runStage(33)) {
    console.log("\n33. Stage: World Lock settings, Xenonite, Life Goals, Sales-Man shops, DigiVend price check, World Key");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const OW = "Lord" + tag, G = "Heir" + tag;
    const W = "KEY" + T, W2 = "FRM" + T;
    const WL = 242, XENO = 2072, DIGIVEND = 9268, DIRT = 2, PHONE = 3898, GOLDEN_CAD = 4300, CAD = 4298, WOLF = 4354, EWOLF = 4356;
    const GROWTOKEN = 1486, AUTOCLAVE = 4322, KEY = 1424;
    const today = Math.floor(Date.now() / 86400000);
    const [[oldPrice]] = await conn.query("SELECT price_wl, updated_at FROM item_prices WHERE item_id = ?", [DIRT]);
    const pricedAt = Date.now();
    try {
      /* The site's price for Dirt (1 WL): the DigiVend price check compares with it. A future updated_at keeps the site's sync away from it. */
      await conn.query("INSERT INTO item_prices (item_id, price_wl, updated_at) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE price_wl = 1, updated_at = VALUES(updated_at)",
        [DIRT, Math.floor(Date.now() / 1000) + 10 * 365 * 86400]);
      await grant(conn, tag, [[OW, WL, 1], [OW, XENO, 2], [OW, DIGIVEND, 1], [OW, DIRT, 20], [OW, PHONE, 1], [OW, GOLDEN_CAD, 3], [OW, WOLF, 100]]);
      for (const n of [OW, G]) await warmUp(n, W);
      await warmUp(OW, W2);
      const { x, y } = await doorOf(conn, W);
      const d = x < 50 ? 1 : -1;
      const WLp = { x: x - d * 2, y }, XE = { x: x + d, y: y - 1 }, XE2 = { x: x + d * 2, y: y - 1 };

      /* World Lock: Xenonite (one per world, settings), category, World Timer, /sethome */
      const xenoFields = ["dbl", "hig", "asb", "pun", "lng", "spd", "lngb"]
        .map((k) => `checkbox_force_${k}|${k === "dbl" || k === "spd" ? 1 : 0}\ncheckbox_block_${k}|0\n`).join("") + "checkbox_block_pwr|0\n";
      await session(st1(OW), 2500);
      const lockRun = (await session([...joinW(OW, W), gpk(3, WL, WLp.x, WLp.y), gpk(3, XENO, XE.x, XE.y), gpk(3, XENO, XE2.x, XE2.y),
        gpk(3, 32, XE.x, XE.y), dlgAt("xenonite_edit", XE, xenoFields),
        gpk(3, 32, WLp.x, WLp.y), dlgAt("lock_edit", WLp, "buttonClicked|changecat\n"), dlgAt("world_category", WLp, "buttonClicked|cat_5\n"),
        gpk(3, 32, WLp.x, WLp.y), dlgAt("lock_edit", WLp, "buttonClicked|sessionlength_dialog\n"), dlgAt("world_timer", WLp, "minutes|15\n"),
        "action|input\n|text|/sethome\n", NOOP, "action|quit\n"], 26000)).join("\n");
      const tilesW = await tilesOf(conn, W);
      check("Xenonite Crystal placed in the World-Locked world", tilesW[XE.y * 100 + XE.x]?.fg === XENO, String(tilesW[XE.y * 100 + XE.x]?.fg));
      check("a second Xenonite Crystal is refused", /already has a Xenonite Crystal somewhere on it/.test(lockRun) && tilesW[XE2.y * 100 + XE2.x]?.fg !== XENO);
      check("Xenonite settings window and its effect", /end_dialog\|xenonite_edit/.test(lockRun) && /Xenonite Crystal has shifted/.test(lockRun) && /Double Jump granted/.test(lockRun) && /Speedy granted/.test(lockRun),
        lockRun.replace(/\s+/g, " ").slice(-300));
      const [[wrow]] = await conn.query("SELECT xenonite, category, world_timer, owner FROM world WHERE name = ?", [W]);
      check("Xenonite settings are saved (force Double Jump + Speedy)", Number(wrow?.xenonite) === (1 | 64), String(wrow?.xenonite));
      check("World Category is saved (Information)", Number(wrow?.category) === 5 && /World category set to `2Information/.test(lockRun), String(wrow?.category));
      check("World Timer is saved (15 minutes)", Number(wrow?.world_timer) === 15 && /World Timer set/.test(lockRun), String(wrow?.world_timer));
      const [[home]] = await conn.query("SELECT home_world FROM peer WHERE growid = ?", [OW]);
      check("/sethome saves the Home World", home?.home_world === W && /Your Home World is now/.test(lockRun), String(home?.home_world));

      /* Unlocked world: no Xenonite; Life Goals: smash + XP + deliver Gems finish all three -> Life Bonus Growtoken + Token Bonus */
      const { x: x2, y: y2 } = await doorOf(conn, W2);
      const d2 = x2 < 50 ? 1 : -1;
      const DP = { x: x2 + d2, y: y2 }, XW2 = { x: x2 + d2, y: y2 - 1 }, PH = { x: x2 - d2, y: y2 - 1 }, DV = { x: x2 - d2 * 2, y: y2 };
      await conn.query("UPDATE peer SET gems = 500, life_goals = ? WHERE growid = ?",
        ["1|60|0|0|0|0|0|1,1,0,0,1,100,0,0|6,1,0,0,1,100,0,0|8,10,0,0,1,100,0,0", OW]);
      await session(st1(OW), 2500);
      const lifeRun = (await session([...joinW(OW, W2), gpk(3, XENO, XW2.x, XW2.y), gpk(3, DIRT, DP.x, DP.y),
        ...Array(8).fill(gpk(3, 18, DP.x, DP.y)), gpk(3, PHONE, PH.x, PH.y), gpk(3, 32, PH.x, PH.y), dlgAt("use_phone", PH, "dial|12345\n"),
        "action|dialog_return\ndialog_name|phone_crazyjim\nbuttonClicked|lifegoals\n", "action|dialog_return\ndialog_name|phone_lifegoals\nbuttonClicked|deliver_2\n",
        NOOP, "action|quit\n"], 30000)).join("\n");
      check("Xenonite Crystal needs a World-Locked world", /only be used in World-Locked worlds/.test(lifeRun) && (await tilesOf(conn, W2))[XW2.y * 100 + XW2.x]?.fg !== XENO);
      check("Crazy Jim's Life Goals window", /Crazy Jim's Life Goals/.test(lifeRun) && /awesome/.test(lifeRun));
      check("three Life Goals finished", (lifeRun.match(/Life Goal complete!/g) ?? []).length >= 3, String((lifeRun.match(/Life Goal complete!/g) ?? []).length));
      check("Life Bonus and Token Bonus paid", /Life Bonus!/.test(lifeRun) && /Token Bonus!/.test(lifeRun));
      const [[life]] = await conn.query("SELECT life_goals FROM peer WHERE growid = ?", [OW]);
      const lp = String(life?.life_goals ?? "").split("|");
      check("Awesomeness 63% and today's bonuses saved", lp[1] === "63" && Number(lp[2]) === today && Number(lp[3]) === today, String(life?.life_goals));
      check("Life Bonus Growtoken in the backpack", (await invOf(conn, OW, GROWTOKEN)) === 1, String(await invOf(conn, OW, GROWTOKEN)));

      /* Sales-Man shops pay with the compressed currency too (3 Golden Caducei = 300 Caducei); 100 Wolf Tickets combine */
      await session(st1(OW), 2500);
      const shopRun = (await session([...joinW(OW, W2), gpk(3, 32, PH.x, PH.y), dlgAt("use_phone", PH, "dial|53785\n"),
        "action|dialog_return\ndialog_name|phone_salesman\nbuttonClicked|shop_0\n", "action|dialog_return\ndialog_name|phone_salesman\nbuttonClicked|buy_0_17\n",
        "action|dialog_return\ndialog_name|phone_salesman_buy\nshop|0\nware|17\namount|1\n", "action|dialog_return\ndialog_name|phone_salesman\nbuttonClicked|buy_0_12\n",
        "action|dialog_return\ndialog_name|phone_salesman_buy\nshop|0\nware|12\namount|1\n", gpk(10, WOLF, 0, 0), NOOP, "action|quit\n"], 20000)).join("\n");
      check("Sales-Man lists the Surgery Items", /Surgery Items/.test(shopRun) && /Thingamabob/.test(shopRun));
      check("Growtoken bought for 100 Caducei", (await invOf(conn, OW, GROWTOKEN)) === 2, String(await invOf(conn, OW, GROWTOKEN)));
      check("Autoclave bought for 200 Caducei, Golden Caducei used up", (await invOf(conn, OW, AUTOCLAVE)) === 1 && (await invOf(conn, OW, GOLDEN_CAD)) === 0 && (await invOf(conn, OW, CAD)) === 0,
        `${await invOf(conn, OW, AUTOCLAVE)} / ${await invOf(conn, OW, GOLDEN_CAD)} / ${await invOf(conn, OW, CAD)}`);
      check("100 Wolf Tickets combine into an Enchanted Wolf Ticket", (await invOf(conn, OW, EWOLF)) === 1 && (await invOf(conn, OW, WOLF)) === 0);

      /* DigiVend price check: 2 WL per Dirt against the 1 WL price = 100% above */
      const wait = 72000 - (Date.now() - pricedAt);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait)); // @note the server reloads prices once a minute
      await session(st1(OW), 2500);
      const vendRun = (await session([...joinW(OW, W2), gpk(3, DIGIVEND, DV.x, DV.y), gpk(3, 32, DV.x, DV.y), dlgAt("vending", DV, `stockitem|${DIRT}\n`),
        dlgAt("vending", DV, "setprice|2\nchk_peritem|1\nchk_perlock|0\n"), gpk(3, 32, DV.x, DV.y), gpk(10, EWOLF, 0, 0), NOOP, "action|quit\n"], 16000)).join("\n");
      check("DigiVend price check: 100% above the average", /Price check:``\s*`4100% above``/.test(vendRun), vendRun.match(/Price check[^\n|]*/g)?.join(" / "));
      check("an Enchanted Wolf Ticket breaks into 100 Wolf Tickets", (await invOf(conn, OW, WOLF)) === 100 && (await invOf(conn, OW, EWOLF)) === 0);

      /* /home warps back to the Home World */
      await session(st1(OW), 2500);
      const homeRun = (await session([...joinW(OW, W2), "action|input\n|text|/home\n", NOOP, NOOP, "action|quit\n"], 12000)).join("\n");
      check("/home warps to the Home World", /Magically warping home/.test(homeRun) && new RegExp("World `w" + W + "``").test(homeRun), homeRun.replace(/\s+/g, " ").slice(-200));

      /* World Key: the owner gets it from the lock and trades it - the world changes hands */
      for (const name of [OW, G]) await session(st1(name), 2500);
      const heirRun = childSession([...joinW(G, W), NOOP, NOOP, `action|input\n|text|/trade ${OW}\n`, ...Array(6).fill(NOOP),
        "action|trade_accept\nstatus|1\nitem|1424|1\n", NOOP, "action|dialog_return\ndialog_name|trade_confirm\nbuttonClicked|dothetrade\n", NOOP, NOOP, "action|quit\n"], 30000);
      const lordRun = childSession([...joinW(OW, W), gpk(3, 32, WLp.x, WLp.y), dlgAt("lock_edit", WLp, "buttonClicked|getKey\n"), `action|input\n|text|/trade ${G}\n`,
        "action|mod_trade\nitemID|1424\n", NOOP, NOOP, "action|trade_accept\nstatus|1\n", NOOP, "action|dialog_return\ndialog_name|trade_confirm\nbuttonClicked|dothetrade\n",
        NOOP, NOOP, "action|quit\n"], 28000, 2250);
      const [heirSeen, lordSeen] = await Promise.all([heirRun, lordRun]);
      const keyText = heirSeen.join("\n") + "\n" + lordSeen.join("\n");
      check("World Key from the lock", /You got a World Key! You can now trade this World to other Players!/.test(lordSeen.join("\n")), lordSeen.join(" ").replace(/\s+/g, " ").slice(-300));
      check("trading the World Key hands the world over", /is the new owner of/.test(keyText), keyText.replace(/\s+/g, " ").slice(-300));
      const [[newOwner]] = await conn.query("SELECT w.owner, p.uid FROM world w JOIN peer p ON p.growid = ? WHERE w.name = ?", [G, W]);
      check("the world's owner is the heir", Number(newOwner?.owner) === Number(newOwner?.uid) && Number(newOwner?.uid) > 0, JSON.stringify(newOwner));
      check("no World Key is left in either backpack", (await invOf(conn, OW, KEY)) === 0 && (await invOf(conn, G, KEY)) === 0);

      const [[e]] = await conn.query("SELECT COUNT(*) n FROM security_events WHERE growid IN (?,?) AND high_confidence=1", [OW, G]);
      check("the new features raise no anti-cheat evidence", Number(e.n) === 0, String(e.n));
    } finally {
      if (oldPrice) await conn.query("UPDATE item_prices SET price_wl = ?, updated_at = ? WHERE item_id = ?", [oldPrice.price_wl, oldPrice.updated_at, DIRT]);
      else await conn.query("DELETE FROM item_prices WHERE item_id = ?", [DIRT]);
      for (const n of [OW, G]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W, W2], [OW, G]);
    }
  }

  if (runStage(34)) {
    console.log("\n34. Stage: /find amounts, full backpacks, lock conservation and deferred deliveries");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const S = "Full" + tag, P = "NoFind" + tag, W = "FUL" + tag.toUpperCase();
    const pick = (id) => `action|dialog_return\ndialog_name|find_item\nbuttonClicked|searchableItemListButton_${id}_0_-1\n`;
    const amount = (id, count) => `action|dialog_return\ndialog_name|find_amount\nitemID|${id}\ncount|${count}\n`;
    const pending = async () => Number((await conn.query("SELECT COALESCE(SUM(item_count),0) n FROM grant_queue WHERE growid=? AND item_id=48 AND applied_at=0", [S]))[0][0].n);
    try {
      await warmUp(S, W);
      // A real, full 16-slot backpack, including a nearly full Dirt stack.
      const ids = [2, 4, 8, 10, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 242, 1796];
      const inventory = Buffer.alloc(6 + ids.length * 4);
      inventory.writeInt32LE(16, 0); inventory.writeInt16LE(ids.length, 4);
      ids.forEach((id, i) => { inventory.writeInt16LE(id, 6 + i * 4); inventory.writeInt16LE(id === 2 ? 195 : id === 242 ? 150 : 1, 8 + i * 4); });
      await conn.query("UPDATE peer SET inventory=?,gems=1000 WHERE growid=?", [inventory, S]);

      await session(st1(S, "ADMIN"), 2500);
      const filled = await session([...joinW(S, W), "action|input\n|text|/find\n", pick(2), amount(2, 7),
        pick(48), amount(48, 3), "action|buy\nitem|small_lock\n", gpk(10, 1796, 0, 0), NOOP, "action|quit\n"], 20000);
      const fillText = filled.join("\n");
      check("/find gives only the amount that fits and explains the limit", /Added 5 Dirt/.test(fillText) && /Only 5 of 7 fitted/.test(fillText) && await invOf(conn, S, 2) === 200);
      check("a new /find item cannot overfill the backpack", await invOf(conn, S, 48) === 0 && /Your backpack is full/.test(fillText));
      check("full-backpack notice appears as an overlay and in the console", ["OnTextOverlay", "OnConsoleMessage"].every((name) => variantCalls(filled.raw).some((c) => c[0] === name && /backpack is full/.test(String(c[1])))));
      const [[balance]] = await conn.query("SELECT gems FROM peer WHERE growid=?", [S]);
      check("an unfittable store purchase takes no Gems and gives no item", Number(balance.gems) === 1000 && await invOf(conn, S, 202) === 0 && /not been charged/.test(fillText));
      check("failed Diamond Lock shatter rolls back every World Lock", await invOf(conn, S, 1796) === 1 && await invOf(conn, S, 242) === 150 && /100 World Locks must fit/.test(fillText));

      await session(st1(S, "ADMIN"), 2500);
      const invalid = (await session([...joinW(S, W), "action|input\n|text|/find\n", pick(16),
        ...["0", "-1", "201", "7junk", "", "999999999999999999999999999"].map((n) => amount(16, n)),
        "action|quit\n"], 20000)).join("\n");
      check("invalid /find amounts are rejected without granting anything", (invalid.match(/Enter a whole amount from 1 to 200/g) ?? []).length === 6 && await invOf(conn, S, 16) === 1);

      await session(st1(P), 2500);
      const forged = (await session([...joinW(P, W), amount(242, 200), NOOP, "action|quit\n"], 10000)).join("\n");
      check("a player cannot forge the staff amount dialog", await invOf(conn, P, 242) === 0 && !/Added 200/.test(forged));
      const [[evidence]] = await conn.query("SELECT COUNT(*) n FROM security_events WHERE growid=? AND kind='FORGED_DIALOG'", [P]);
      check("a forged amount dialog is recorded", Number(evidence.n) === 1);

      await grant(conn, tag, [[S, 48, 3]]);
      await session(st1(S, "ADMIN"), 2500);
      const waiting = (await session([...joinW(S, W), ...Array(9).fill(NOOP), "action|quit\n"], 22000)).join("\n");
      check("a full-backpack delivery stays queued with the exact amount", await invOf(conn, S, 48) === 0 && await pending() === 3);
      check("pending delivery is explained without repeating its warning", (waiting.match(/OnTextOverlay[^\n]*A delivery is waiting/g) ?? []).length === 1, waiting.replace(/\s+/g, " ").slice(-300));

      await session(st1(S, "ADMIN"), 2500);
      const resumed = (await session([...joinW(S, W), "action|buy\nitem|upgrade_backpack\n", ...Array(10).fill(NOOP), "action|quit\n"], 24000)).join("\n");
      check("making room delivers the queued items exactly once", await invOf(conn, S, 48) === 3 && await pending() === 0 && /Delivered from the website/.test(resumed));
      const [[upgraded]] = await conn.query("SELECT gems,inventory FROM peer WHERE growid=?", [S]);
      check("backpack upgrade alone charges 100 Gems and expands to 26 slots", Number(upgraded.gems) === 900 && upgraded.inventory.readInt32LE(0) === 26);
      const [[legitimate]] = await conn.query("SELECT COUNT(*) n FROM security_events WHERE growid=? AND high_confidence=1", [S]);
      check("full-backpack and invalid-amount handling raises no cheating evidence", Number(legitimate.n) === 0);
    } finally {
      for (const n of [S, P]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W], [S, P]);
    }
  }

  if (runStage(35)) {
    console.log("\n35. Stage: World Timer expires for visitors and exempts the owner and accepted access holders");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const O = "TimerO" + tag, A = "TimerA" + tag, G = "TimerG" + tag, W = "TMR" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[O, 242, 1]]);
      for (const n of [O, A, G]) await warmUp(n, W);
      const { x, y } = await doorOf(conn, W);
      const WLp = { x: x + (x < 50 ? 2 : -2), y };
      await session(st1(O), 2500);
      const setup = (await session([...joinW(O, W), gpk(3, 242, WLp.x, WLp.y),
        gpk(3, 32, WLp.x, WLp.y), dlgAt("lock_edit", WLp, "buttonClicked|sessionlength_dialog\n"),
        dlgAt("world_timer", WLp, "minutes|1\n"), NOOP, "action|quit\n"], 16000)).join("\n");
      const [[timer]] = await conn.query("SELECT world_timer FROM world WHERE name=?", [W]);
      check("one-minute World Timer is enabled through the lock dialog", Number(timer?.world_timer) === 1 && /World Timer set/.test(setup));

      // Access acceptance is exercised in stage 16. Seed its persisted result while the world is unloaded.
      const [[access]] = await conn.query("SELECT uid FROM peer WHERE growid=?", [A]);
      await conn.query("UPDATE world SET access_list=? WHERE name=?", [JSON.stringify([Number(access.uid)]), W]);
      for (const n of [O, A, G]) await session(st1(n, "PLAYER"), 2500);
      // /who runs 72 seconds after login: beyond the minute plus the timer's five-second poll interval.
      const stay = (n) => childSession([...joinW(n, W), ...Array(45).fill(NOOP),
        "action|input\n|text|/who\n", NOOP, "action|quit\n"], 80000);
      const [owner, holder, visitor] = await Promise.all([stay(O), stay(A), stay(G)]);
      const expired = (seen) => /World Timer:.*your time in/.test(seen.join("\n"));
      const visitorCalls = variantCalls(visitor.raw);
      const notice = visitorCalls.findIndex((c) => c[0] === "OnConsoleMessage" && /World Timer:.*your time in/.test(String(c[1])));
      check("visitor without access is told when the timer expires", expired(visitor));
      check("expired visitor is sent back to the world menu", notice >= 0 && visitorCalls.slice(notice + 1).some((c) => c[0] === "OnRequestWorldSelectMenu"));
      const roster = (seen) => seen.filter((line) => line.includes("Who's in")).join("\n");
      const ownerRoster = roster(owner), holderRoster = roster(holder);
      check("player owner stays in the world after the timer expires", !expired(owner) && ownerRoster.includes(O) && ownerRoster.includes(A) && !ownerRoster.includes(G));
      check("player with accepted access stays after the timer expires", !expired(holder) && holderRoster.includes(O) && holderRoster.includes(A) && !holderRoster.includes(G));
      const [[evidence]] = await conn.query("SELECT COUNT(*) n FROM security_events WHERE growid IN (?,?,?) AND high_confidence=1", [O, A, G]);
      check("World Timer enforcement raises no cheating evidence", Number(evidence.n) === 0);
    } finally {
      for (const n of [O, A, G]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W], [O, A, G]);
    }
  }

  /*
    INVISIBILITY (project visibility policy): once the staff member turns invisible, a player
    receives nothing that draws them - no movement, clothing/name/country
    packets, bubbles, emotes or chat - and can't find them by name. Another
    staff member still sees the invisible, translucent (skin -140). The block the
    invisible places appears for both. Invisible mode is never saved.
  */
  if (runStage(36)) {
    console.log("\n36. Stage: /invis hides staff from players, staff see the invisible; the world still changes");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const G = "Invisible" + tag, M = "Mod" + tag, P = "Pl" + tag, W = "GST" + T;
    try {
      await grant(conn, tag, [[G, 2, 5]]);
      await warmUp(G, W); // @note creates the world and delivers the Dirt
      const { x, y, dx } = await doorOf(conn, W);
      const spot = { x: x + dx * 2, y: y - 1 };
      /* the observer outranks the invisible: only a higher rank sees an invisible staff member (stage 68: an equal rank sees nothing) */
      for (const [n, role] of [[G, "ADMIN"], [M, "DEVELOPER"], [P, "PLAYER"]]) await session(st1(n, role), 2500);
      const stay = (name, middle) => childSession([...joinW(name, W), ...Array(6).fill(NOOP), ...middle, ...Array(14).fill(NOOP), "action|quit\n"], 42000);
      let savedWhileInvisible = -1;
      const invisibleRun = childSession([st2(G), "action|enter_game\n", `action|join_request\nname|${W}\ninvitedWorld|0\n`, NOOP,
        "action|input\n|text|/invis\n", movePk(x * 32 + 64, y * 32 - 32), movePk(x * 32 + 96, y * 32 - 32, true),
        `action|input\n|text|secret ${tag}\n`, `action|input\n|text|/me waves ${tag}\n`, "action|input\n|text|/wave\n",
        gpk(3, 2, spot.x, spot.y), NOOP, NOOP, "action|input\n|text|/invis\n", NOOP, NOOP, "action|quit\n"], 30000, 4000);
      // While the invisible is on (about 16 s after it starts): nothing about it may be in the database
      setTimeout(async () => { savedWhileInvisible = Number((await conn.query("SELECT silent FROM peer WHERE growid=?", [G]))[0][0]?.silent ?? -1); }, 16000);
      const [player, mod, invisible] = await Promise.all([
        stay(P, [`action|input\n|text|/trade ${G}\n`, "action|input\n|text|/who\n"]),
        stay(M, ["action|input\n|text|/who\n", "action|input\n|text|/mods\n"]),
        invisibleRun,
      ]);
      const netidOf = (run) => {
        const spawn = variantCalls(run.raw).find((c) => c[0] === "OnSpawn" && String(c[1]).includes(G));
        const m = spawn && String(spawn[1]).match(/netID\|(\d+)/);
        return m ? Number(m[1]) : 0;
      };
      const about = (packets, netid) => packets.filter((b) => b.length >= 12 && b.readUInt32LE(0) === 4 && b.readInt32LE(8) === netid);

      /* Player: the invisible vanishes, nothing that draws it arrives, it comes back after /invis */
      {
        const netid = netidOf(player);
        let from = -1, to = player.raw.length;
        for (let i = 0; i < player.raw.length; i++) {
          const [c] = variantCalls([player.raw[i]]);
          if (!c) continue;
          if (from < 0 && c[0] === "OnRemove" && String(c[1]).includes(`netID|${netid}\n`)) from = i;
          else if (from >= 0 && c[0] === "OnSpawn" && String(c[1]).includes(`netID|${netid}\n`)) { to = i; break; }
        }
        const win = from < 0 ? null : player.raw.slice(from + 1, to);
        check("player sees the staff member vanish on /invis", Boolean(win), `netid=${netid}`);
        if (win) {
          const own = about(win, netid);
          check("player gets no movement or character state of the invisible", !own.some((b) => b[4] === 0x00 || b[4] === 0x14), own.map((b) => b[4]).join(","));
          check("player gets no clothing/name/country/sound of the invisible", !own.some((b) => b[4] === 0x01), own.map((b) => variantCalls([b])[0]?.[0]).join(","));
          check("player gets no bubble from the invisible", !variantCalls(win).some((c) => c[0] === "OnTalkBubble" && (c[1] | 0) === netid));
          check("player still sees the block the invisible placed", tileEchoes(win).some((e) => e.id === 2 && e.x === spot.x && e.y === spot.y), JSON.stringify(tileEchoes(win)));
          check("player sees the staff member again after /invis", to < player.raw.length);
        }
      }

      /* Other staff: never loses the invisible, sees it translucent and moving */
      {
        const netid = netidOf(mod);
        const clothing = (b) => b.length >= 12 && b.readUInt32LE(0) === 4 && b[4] === 0x01 && b.readInt32LE(8) === netid;
        const look = mod.raw.findIndex((b) => clothing(b) && variantCalls([b]).some((c) => c[0] === "OnSetClothing" && (c[4] | 0) === -140));
        // /invis off restores the normal look; the invisible leaving the world at the very end is a normal departure
        const back = mod.raw.findIndex((b, i) => i > look && clothing(b) && variantCalls([b]).some((c) => c[0] === "OnSetClothing" && (c[4] | 0) !== -140));
        const removed = variantCalls(mod.raw.slice(0, back >= 0 ? back : mod.raw.length))
          .some((c) => c[0] === "OnRemove" && String(c[1]).includes(`netID|${netid}\n`));
        check("other staff keeps seeing the staff member (no removal)", netid > 0 && look >= 0 && back > look && !removed, `look=${look} back=${back}`);
        check("other staff sees the invisible translucent", look >= 0);
        check("staff observer gets translucent clothing without the local invisible flag", !about(mod.raw, netid).some(b => b.length >= 28 && b[4] === 0x14 && (b.readInt32LE(24) & 4)));
        check("other staff sees the invisible move", look >= 0 && about(mod.raw.slice(look), netid).some((b) => b[4] === 0x00));
        check("other staff sees the block the invisible placed", tileEchoes(mod.raw).some((e) => e.id === 2 && e.x === spot.x && e.y === spot.y));
      }

      const pText = player.join("\n"), mText = mod.join("\n"), gText = invisible.join("\n");
      check("invisible chat and /me never reach the player", !pText.includes(`secret ${tag}`) && !pText.includes(`waves ${tag}`));
      check("other staff read invisible chat and /me, marked [invis]", /\[invis\][^\n]*secret/.test(mText) && mText.includes(`waves ${tag}`), mText.replace(/\s+/g, " ").slice(-300));
      check("the player can't find the invisible by name", /nobody called/.test(pText));
      const roster = (t) => t.split("\n").filter((l) => l.includes("Who's in")).join("\n");
      check("/who hides the invisible from the player", !roster(pText).includes(G) && roster(pText).length > 0);
      check("/who shows the invisible to staff as (invis)", new RegExp(`${G}[^\\n]*\\(invis\\)`).test(roster(mText)), roster(mText));
      check("the invisible's own client confirms on and off", /Invisibility ON/.test(gText) && /Invisibility OFF/.test(gText));
      check("invisible mode is never saved", savedWhileInvisible === 0, String(savedWhileInvisible));
    } finally {
      for (const n of [G, M, P]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W], [G, M, P]);
    }
  }

  /* WORLD BAN (Growtopia /nuke): players are sent out and can't come back; staff can look in; /unnuke reopens. */
  if (runStage(37)) {
    console.log("\n37. Stage: /nuke closes a world to players, /unnuke opens it");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const S = "Nuker" + tag, P = "Nuked" + tag, W = "NUK" + T;
    const entered = (run) => run.some((s) => s.includes(W) && s.includes("entered"));
    try {
      await session(st1(S, "ADMIN"), 2500);
      await session(st1(P), 2500);
      const [p1, s1] = await Promise.all([
        childSession([...joinW(P, W), ...Array(10).fill(NOOP), "action|quit\n"], 22000),
        childSession([...joinW(S, W), NOOP, "action|input\n|text|/nuke\n", NOOP, NOOP, "action|quit\n"], 14000, 3000),
      ]);
      const pText = p1.join("\n");
      check("players inside are sent to the world menu", /This world was nuked/.test(pText) && variantCalls(p1.raw).some((c) => c[0] === "OnRequestWorldSelectMenu"), pText.replace(/\s+/g, " ").slice(-200));
      check("the whole server reads Growtopia's nuke line", new RegExp(`${W}[^\\n]*was nuked from orbit`).test(pText) && /nuked from orbit/.test(s1.join("\n")));
      const [[row]] = await conn.query("SELECT nuked, nuked_by FROM world WHERE name=?", [W]);
      check("the nuke is saved with the world", Number(row?.nuked) > 0 && row?.nuked_by === S, JSON.stringify(row));
      await session(st1(P), 2500);
      const denied = await session([...joinW(P, W), NOOP, "action|input\n|text|/nuke\n", NOOP, "action|quit\n"], 9000);
      check("a player can't enter a nuked world", /That world is inaccessible/.test(denied.join("\n")) && variantCalls(denied.raw).some((c) => c[0] === "OnFailedToEnterWorld"));
      check("a player typing /nuke gets 'Unknown command'", /Unknown command/.test(denied.join("\n")));
      await session(st1(S, "ADMIN"), 2500);
      const look = await session([...joinW(S, W), NOOP, "action|input\n|text|/unnuke\n", NOOP, "action|quit\n"], 9000);
      check("staff can still enter a nuked world", entered(look) && /This world is nuked/.test(look.join("\n")));
      check("/unnuke opens it again", new RegExp(`${W} is open again`).test(look.join("\n")));
      check("the reopening is saved", Number((await conn.query("SELECT nuked FROM world WHERE name=?", [W]))[0][0]?.nuked ?? -1) === 0);
      await session(st1(P), 2500);
      check("the player can enter again", entered(await session([...joinW(P, W), NOOP, "action|quit\n"], 7000)));
      await session(st1(S, "ADMIN"), 2500);
      const startTry = (await session([...joinW(S, "START"), NOOP, "action|input\n|text|/nuke\n", NOOP, "action|quit\n"], 8000)).join("\n");
      check("START can't be nuked", /START can't be nuked/.test(startTry) && Number((await conn.query("SELECT nuked FROM world WHERE name='START'"))[0][0]?.nuked ?? 0) === 0);
    } finally {
      for (const n of [S, P]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W], [S, P]);
    }
  }

  /* /clearworld: staff only, confirmed by typing the world name, backed up first; bedrock, Main Door and World Lock stay. */
  if (runStage(38)) {
    console.log("\n38. Stage: /clearworld backs the world up, asks for its name and empties it");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const S = "Clean" + tag, P = "Owner" + tag, W = "CLR" + T;
    const kept = (b) => [0, 6, 8, 242].includes(b.fg);
    const parse = (buf) => {
      const out = [];
      for (let i = 0, at = 0; i < 6000 && at + 8 <= buf.length; i++) {
        const fg = buf.readInt16LE(at); at += 8;
        if (fg === 6 || fg === 12) { const len = buf.readInt16LE(at); at += 2 + len + 1; }
        if (fg === 20 || fg === 28) { const len = buf.readInt16LE(at); at += 2 + len + 4; } // @note a sign: its text, then a u32
        out.push({ fg });
      }
      return out;
    };
    try {
      await grant(conn, tag, [[P, 242, 1], [P, 20, 1], [P, 102, 2]]);
      await warmUp(P, W);
      const { x, y } = await doorOf(conn, W);
      const sx = x < 50 ? 1 : -1, WLp = { x: x + 2 * sx, y };
      await session(st1(P), 2500);
      await session([...joinW(P, W), gpk(3, 242, WLp.x, WLp.y), gpk(3, 20, x + 3 * sx, y), gpk(3, 102, x + 4 * sx, y), gpk(3, 102, x + 5 * sx, y), NOOP, "action|quit\n"], 9000);
      const before = await tilesOf(conn, W);
      const loose = (tiles) => tiles.filter((b) => !kept(b)).length;
      check("the owner locked the world and it has terrain", before.some((b) => b.fg === 242) && loose(before) > 100, String(loose(before)));

      await session(st1(P), 2500);
      await session([...joinW(P, W), NOOP, `action|dialog_return\ndialog_name|clear_world\nworld|${W}\nconfirm|${W}\n`, NOOP, "action|quit\n"], 9000);
      check("a forged confirmation from a player clears nothing", loose(await tilesOf(conn, W)) === loose(before));

      await session(st1(S, "ADMIN"), 2500);
      await session(st1(P), 2500);
      const [watch, staff] = await Promise.all([
        // @note the watcher is surely inside before the staff arrives and stays well past the confirmation (a loaded VPS missed the line twice)
        childSession([...joinW(P, W), ...Array(28).fill(NOOP), "action|quit\n"], 50000),
        childSession([...joinW(S, W), NOOP, "action|input\n|text|/clearworld\n",
          `action|dialog_return\ndialog_name|clear_world\nworld|${W}\nconfirm|WRONG\n`, NOOP, "action|input\n|text|/clearworld\n",
          `action|dialog_return\ndialog_name|clear_world\nworld|${W}\nconfirm|${W.toLowerCase()}\n`, NOOP, NOOP, NOOP, NOOP, "action|quit\n"], 36000, 6000),
      ]);
      const st = staff.join("\n");
      check("/clearworld asks for the world name", /end_dialog\|clear_world/.test(st));
      check("a wrong name clears nothing", /the name you typed didn't match/.test(st));
      check("the right name clears the world", new RegExp(`${W} is cleared`).test(st), st.replace(/\s+/g, " ").slice(-300));
      const after = await tilesOf(conn, W);
      check("only bedrock, the Main Door and the World Lock remain", after.length === 6000 && after.every(kept) && after.some((b) => b.fg === 6) && after.some((b) => b.fg === 242),
        [...new Set(after.map((b) => b.fg))].join(","));
      check("what was placed (a Sign, two Wooden Platforms) came back to the backpack of the one who cleared it",
        /placed items? came back to your backpack/.test(st) && (await invOf(conn, S, 20)) === 1 && (await invOf(conn, S, 102)) === 2 && (await invOf(conn, S, 2)) === 0,
        JSON.stringify([await invOf(conn, S, 20), await invOf(conn, S, 102), await invOf(conn, S, 2)]));
      check("the world keeps its owner", Number((await conn.query("SELECT owner FROM world WHERE name=?", [W]))[0][0]?.owner ?? 0) > 0);
      const [copies] = await conn.query("SELECT backup_by, backup_reason, blocks FROM world_backup WHERE name=? ORDER BY backup_id", [W]);
      check("one full copy was saved first", copies.length === 1 && copies[0].backup_by === S && copies[0].backup_reason === "clearworld"
        && loose(parse(Buffer.from(copies[0].blocks))) === loose(before), JSON.stringify(copies.map((c) => [c.backup_by, c.backup_reason])));
      check("the people inside are told", /This world was cleared by staff/.test(watch.join("\n")));
    } finally {
      await conn.query("DELETE FROM world_backup WHERE name=?", [W]);
      for (const n of [S, P]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W], [S, P]);
    }
  }

  /* ---------------------------------------------------------------------
     2026-10-10 fixes (stages 39-49)
  --------------------------------------------------------------------- */
  const spawnOf = (run, name) => {
    const c = variantCalls(run.raw).find((v) => v[0] === "OnSpawn" && String(v[1]).includes(name));
    const pos = c && String(c[1]).match(/posXY\|(-?\d+)\|(-?\d+)/), net = c && String(c[1]).match(/netID\|(\d+)/);
    return c ? { x: Number(pos?.[1]), y: Number(pos?.[2]), netid: Number(net?.[1]) } : null;
  };

  /* ONLINE PLAYER LIMIT: test-game.cjs starts this stage's server with GAME_MAX_PLAYERS=2 */
  if (runStage(39)) {
    console.log("\n39. Stage: online player limit (GAME_MAX_PLAYERS)");
    const limit = Number(process.env.GAME_MAX_PLAYERS ?? 0);
    if (limit !== 2) console.log("  [SKIPPED] needs a server started with GAME_MAX_PLAYERS=2 (test-game.cjs does this)");
    else {
      const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
      const A = "CapA" + tag, B = "CapB" + tag, C = "CapC" + tag, S = "CapS" + tag, W = "CAP" + tag.toUpperCase();
      try {
        for (const n of [A, B]) await session(st1(n), 2500);
        const hold = [A, B].map((n) => childSession([...joinW(n, W), ...Array(16).fill(NOOP), "action|quit\n"], 28000));
        await new Promise((r) => setTimeout(r, 7000));
        await session(st1(C), 2500);
        const full = (await session([st2(C)], 5000)).join("\n");
        check("a player is refused while the server is full (Growtopia's line + logon_fail)", /max capacity/.test(full) && /logon_fail/.test(full) && !/OnSuperMainStartAcceptLogon/.test(full), full.replace(/\s+/g, " ").slice(-200));
        await session(st1(S, "ADMIN"), 2500);
        check("staff always get in", /OnSuperMainStartAcceptLogon/.test((await session([st2(S), "action|quit\n"], 5000)).join("\n")));
        await session(st1(A), 2500);
        check("logging in again replaces the player's own session even when full", /OnSuperMainStartAcceptLogon/.test((await session([st2(A), NOOP, "action|quit\n"], 5000)).join("\n")));
        await Promise.all(hold);
        await new Promise((r) => setTimeout(r, 1500));
        await session(st1(C), 2500);
        check("with room again the player gets in", /OnSuperMainStartAcceptLogon/.test((await session([st2(C), "action|quit\n"], 5000)).join("\n")));
        check("the refusal is in the server log", new RegExp(`${C} refused: server full \\(2/2\\)`).test(readFileSync(LOG_PATH, "utf8")));
      } finally { await cleanup(conn, tag, [W], [A, B, C, S]); }
    }
  }

  /* CHAT: whatever the client's line endings, terminator or text packet type; the log keeps the shape only */
  if (runStage(40)) {
    console.log("\n40. Stage: chat lines arrive with CRLF, with a stray terminator byte, as type 3 and in UTF-8; the log keeps only their shape");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "Chat" + tag, O = "Hear" + tag, W = "CHT" + tag.toUpperCase(), secret = "zebra" + tag;
    /* The real client always adds one terminator byte; it is not always 0 (`junk`) */
    const textPk = (type, text, junk = 0) => { const body = Buffer.from(text, "utf8"); const b = Buffer.alloc(4 + body.length + 1); b.writeUInt32LE(type, 0); body.copy(b, 4); b[b.length - 1] = junk; return b; };
    try {
      for (const n of [P, O]) await session(st1(n), 2500);
      const listener = childSession([...joinW(O, W), ...Array(12).fill(NOOP), "action|quit\n"], 24000);
      const talker = childSession([...joinW(P, W), NOOP, textPk(2, "action|input\r\n|text|/help\r\n"), textPk(2, "action|input\n|text|/time", 0x7a),
        textPk(3, `action|input\n|text|${secret} ğüşİ çok güzel\n`), textPk(2, "action|input\n|text|   \n"), NOOP, "action|quit\n"], 18000, 3000);
      const [heard, said] = await Promise.all([listener, talker]);
      const st = said.join("\n");
      check("/help works over CRLF line endings", /Commands:/.test(st), st.replace(/\s+/g, " ").slice(-200));
      check("a stray terminator byte is not part of the line (/time, not /timez)", /\/time/.test(st) && !/Unknown command/.test(st));
      check("a type-3 chat line in Turkish reaches the others intact", variantCalls(heard.raw).some((c) => c[0] === "OnConsoleMessage" && String(c[1]).includes(`${secret} ğüşİ çok güzel`)));
      // As in stage 4: without the server log only these checks are skipped.
      let log = null;
      try { log = readFileSync(LOG_PATH, "utf8"); } catch { log = null; }
      if (log === null) {
        console.log(`  [SKIPPED] server log not found: ${LOG_PATH} (set SERVER_LOG)`);
      } else {
        check("the log has each chat line's shape and outcome", log.includes(`[chat-shape] ${P}:`) && new RegExp(`\\[input\\] ${P}: chat to \\d+`).test(log) && log.includes(`[input] ${P}: ignored`));
        check("the log never holds the chat text", !log.includes(secret));
      }
    } finally { await cleanup(conn, tag, [W], [P, O]); }
  }

  /* SPAWN POSITIONS: a player standing still is drawn where they stand (posXY in pixels) */
  if (runStage(41)) {
    console.log("\n41. Stage: players already in a world are spawned where they stand (OnSpawn posXY in pixels)");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const A = "Stand" + tag, B = "Look" + tag, W = "SPW" + tag.toUpperCase();
    try {
      await warmUp(A, W);
      const { x, y, dx } = await doorOf(conn, W);
      const spot = { x: (x + 2 * dx) * 32, y: (y - 1) * 32 };
      for (const n of [A, B]) await session(st1(n), 2500);
      const stander = childSession([...joinW(A, W), NOOP, movePk(spot.x, spot.y), ...Array(10).fill(NOOP), "action|quit\n"], 22000);
      const looker = childSession([...joinW(B, W), NOOP, NOOP, "action|quit\n"], 12000, 8000);
      const [aSeen, bSeen] = await Promise.all([stander, looker]);
      const seenA = spawnOf(bSeen, A), seenB = spawnOf(aSeen, B);
      check("a newcomer sees a standing player where they stand", seenA && Math.abs(seenA.x - spot.x) <= 1 && Math.abs(seenA.y - spot.y) <= 1, JSON.stringify({ seenA, spot }));
      check("the newcomer appears at the White Door, in pixels", seenB && seenB.x === x * 32 && seenB.y === y * 32, JSON.stringify({ seenB, door: [x * 32, y * 32] }));
    } finally { await cleanup(conn, tag, [W], [A, B]); }
  }

  /* WORLD BAN: every way in, a reload from the database, the door; owners can't be banned */
  if (runStage(42)) {
    console.log("\n42. Stage: a World Ban holds through a world reload and doors; the owner can't be banned; /uba lifts it");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const O = "BanOwn" + tag, V = "BanVis" + tag, S = "BanStf" + tag, W = "WBN" + T, W2 = "WBD" + T;
    try {
      await grant(conn, tag, [[O, 242, 1], [V, 12, 1]]);
      for (const n of [O, V]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W);
      await session(st1(O), 2500);
      await session([...joinW(O, W), gpk(3, 242, x - 2 * dx, y), NOOP, "action|quit\n"], 8000);
      await waitUntil(async () => Number((await conn.query("SELECT owner FROM world WHERE name=?", [W]))[0][0]?.owner) > 0, 20000);
      await warmUp(V, W2);
      const d2 = await doorOf(conn, W2), D = { x: d2.x + 2 * d2.dx, y: d2.y };
      await session(st1(V), 2500);
      await session([...joinW(V, W2), gpk(3, 12, D.x, D.y), gpk(3, 32, D.x, D.y),
        dlgAt("door_edit", D, `door_name|Gate\ndoor_target|${W}\ndoor_id|\ncheckbox_locked|1\n`), NOOP, "action|quit\n"], 12000);
      for (const n of [O, V]) await session(st1(n), 2500);
      await session(st1(S, "ADMIN"), 2500);
      const [, sSeen, oSeen] = await Promise.all([
        childSession([...joinW(V, W), ...Array(8).fill(NOOP), "action|quit\n"], 16000),
        childSession([...joinW(S, W), NOOP, NOOP, NOOP, `action|input\n|text|/ban ${O}\n`, NOOP, "action|quit\n"], 14000, 2000),
        childSession([...joinW(O, W), NOOP, NOOP, `action|input\n|text|/ban ${V}\n`, NOOP, NOOP, "action|quit\n"], 14000, 2500),
      ]);
      check("the owner World Banned the visitor", /world bans/.test(oSeen.join("\n")));
      check("staff can't World Ban the world's owner", /can't ban the owner/.test(sSeen.join("\n")), sSeen.join(" ").replace(/\s+/g, " ").slice(-200));
      await new Promise((r) => setTimeout(r, 2000));
      await session(st1(V), 2500);
      const back = await session([...joinW(V, W), NOOP, "action|quit\n"], 8000);
      check("after the world reloads from the database the ban still holds", /banned from that world/.test(back.join("\n")) && variantCalls(back.raw).some((c) => c[0] === "OnFailedToEnterWorld"));
      await session(st1(V), 2500);
      const viaDoor = await session([...joinW(V, W2), NOOP, gpk(7, 0, D.x, D.y), NOOP, NOOP, "action|quit\n"], 11000);
      check("a door into the world is refused and keeps the player where they are",
        /banned from that world/.test(viaDoor.join("\n")) && !viaDoor.some((s) => s.includes(`${W}\`\``) && s.includes("entered")), viaDoor.join(" ").replace(/\s+/g, " ").slice(-300));
      await session(st1(O), 2500);
      await session([...joinW(O, W), NOOP, "action|input\n|text|/uba\n", NOOP, "action|quit\n"], 8000);
      await session(st1(V), 2500);
      check("/uba lifts the ban", (await session([...joinW(V, W), NOOP, "action|quit\n"], 7000)).some((s) => s.includes(`${W}\`\``) && s.includes("entered")));
    } finally { await cleanup(conn, tag, [W, W2], [O, V, S]); }
  }

  /* MUTE = DUCT TAPE (Growtopia) */
  if (runStage(44)) {
    console.log("\n44. Stage: /mute is duct tape - everyone sees it, chat comes out muffled, other speech is blocked");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const S = "Taper" + tag, P = "Taped" + tag, W = "TAP" + tag.toUpperCase(), word = "pineapple" + tag;
    try {
      for (const [n, r] of [[S, "ADMIN"], [P, "PLAYER"]]) await session(st1(n, r), 2500);
      const [sSeen, pSeen] = await Promise.all([
        childSession([...joinW(S, W), NOOP, NOOP, `action|input\n|text|/mute ${P} 5\n`, NOOP, NOOP, NOOP, NOOP, `action|input\n|text|/unmute ${P}\n`, NOOP, NOOP, "action|quit\n"], 22000),
        childSession([...joinW(P, W), NOOP, NOOP, NOOP, `action|input\n|text|${word} hello there\n`, "action|input\n|text|/sb shout\n", "action|input\n|text|/me waves\n", NOOP, NOOP, NOOP, "action|quit\n"], 22000, 2000),
      ]);
      const pNet = spawnOf(sSeen, P)?.netid ?? -1;
      const states = sSeen.raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14 && b.readInt32LE(8) === pNet).map((b) => b.readInt32LE(24));
      check("everyone in the world sees the duct tape (character state 0x2000)", states.some((s) => (s & 0x2000) !== 0), JSON.stringify(states));
      check("the tape comes off for everyone on /unmute", states.length > 1 && (states.at(-1) & 0x2000) === 0, JSON.stringify(states));
      const heard = variantCalls(sSeen.raw).filter((c) => c[0] === "OnConsoleMessage").map((c) => String(c[1]));
      const line = heard.find((l) => l.includes("_CT:[W]_") && l.includes(P));
      const said = line ? line.slice(line.indexOf("> ") + 2).replace(/`./g, "").trim() : "";
      check("the muted player's chat comes out muffled (only m's and f's)", Boolean(line) && !line.includes(word) && !line.includes("hello") && /^[mf ]+$/.test(said) && said.includes("m"), String(line));
      const pt = pSeen.join("\n");
      check("Growtopia's duct tape lines for the player", /Duct tape has covered your mouth!/.test(pt) && /Duct tape removed\. OUCH!/.test(pt));
      check("/sb and /me are blocked while taped", (pt.match(/Duct tape covers your mouth!/g) ?? []).length >= 2 && !heard.some((l) => l.includes("shout")));
      check("the world reads the Ancients' Mute line", heard.some((l) => /The Ancients .*Mute .*on/.test(l) && l.includes(P)));
    } finally { await cleanup(conn, tag, [W], [S, P]); }
  }

  /* STORE: the Grow Voucher card ("G") is set at login and before every store page */
  if (runStage(45)) {
    console.log("\n45. Stage: the store's Grow Voucher card is set (OnSetVouchers) at login and before the store page");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), P = "Shop" + tag, W = "SHP" + tag.toUpperCase();
    try {
      await session(st1(P), 2500);
      const run = await session([...joinW(P, W), NOOP, "action|store\nlocation|gem\n", NOOP, "action|store\nlocation|bottommenu\n", NOOP, "action|input\n|text|/TIME\n", NOOP, "action|quit\n"], 12000);
      const calls = variantCalls(run.raw);
      const names = calls.map((c) => c[0]);
      check("every store button opens the store (the backpack's own location too, not only location|gem)", names.filter((n) => n === "OnStoreRequest").length === 2, names.join(","));
      check("a command typed in capitals works (/TIME is /time)", /Growtopia Time \(/.test(run.join("\n")), run.join(" ").replace(/\s+/g, " ").slice(-200));
      check("OnSetVouchers arrives at login and with the store", names.filter((n) => n === "OnSetVouchers").length >= 2, names.join(","));
      check("the store page comes after its voucher count", names.lastIndexOf("OnSetVouchers") >= 0 && names.lastIndexOf("OnSetVouchers") < names.lastIndexOf("OnStoreRequest"));
      check("a new account has 0 vouchers", calls.find((c) => c[0] === "OnSetVouchers")?.[1] === 0);
      check("OnSetBux carries the server time for chat timestamps", calls.some((c) => c[0] === "OnSetBux" && Array.isArray(c[4]) && Math.abs(c[4][0] - Date.now() / 1000) < 600));
    } finally { await cleanup(conn, tag, [W], [P]); }
  }

  /* VIP ENTRANCE */
  if (runStage(46)) {
    console.log("\n46. Stage: VIP Entrance - only the world owner places, breaks and edits it; The List is saved");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const O = "VipOwn" + tag, G = "VipGst" + tag, W = "VIP" + T, VIP = 3798;
    try {
      await grant(conn, tag, [[O, 242, 1], [O, VIP, 1], [G, VIP, 1]]);
      for (const n of [O, G]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W);
      const L = { x: x - 2 * dx, y }, V1 = { x: x + 2 * dx, y }, V2 = { x: x + 3 * dx, y };
      await session(st1(O), 2500);
      await session([...joinW(O, W), gpk(3, 242, L.x, L.y), gpk(3, VIP, V1.x, V1.y), gpk(3, 32, L.x, L.y), dlgAt("lock_edit", L, "checkbox_public|1\n"), NOOP, "action|quit\n"], 13000);
      check("the world owner placed a VIP Entrance", (await waitUntil(async () => (await tilesOf(conn, W))[V1.y * 100 + V1.x]?.fg === VIP, 15000)) === true);
      for (const n of [G, O]) await session(st1(n), 2500);
      const [gSeen, oSeen] = await Promise.all([
        childSession([...joinW(G, W), NOOP, gpk(3, VIP, V2.x, V2.y), gpk(3, 18, V1.x, V1.y), ...Array(7).fill(NOOP), "action|quit\n"], 20000),
        childSession([...joinW(O, W), NOOP, gpk(3, 32, V1.x, V1.y), dlgAt("vip_edit", V1, "playerNetID|1\ncheckbox_public|0\n"), NOOP, NOOP, "action|quit\n"], 16000, 2500),
      ]);
      const gt = gSeen.join("\n"), ot = oSeen.join("\n");
      check("a visitor can't place a VIP Entrance", /Only the world owner can place a VIP Entrance/.test(gt) && (await tilesOf(conn, W))[V2.y * 100 + V2.x]?.fg !== VIP);
      check("a visitor can't break the owner's VIP Entrance", (await tilesOf(conn, W))[V1.y * 100 + V1.x]?.fg === VIP);
      check("the owner's wrench opens The List", /end_dialog\|vip_edit/.test(ot) && /add_player_picker/.test(ot), ot.replace(/\s+/g, " ").slice(-200));
      const [[g]] = await conn.query("SELECT uid FROM peer WHERE growid=?", [G]);
      const blob = await waitUntil(async () => { const [[r]] = await conn.query("SELECT vip_entrances FROM world WHERE name=?", [W]); const b = r?.vip_entrances ? Buffer.from(r.vip_entrances) : null; return b && b.length >= 22 && b.readInt16LE(16) === 1 ? b : null; }, 15000);
      check("the visitor was put on The List and it was saved", Boolean(blob) && blob.readInt32LE(18) === Number(g.uid), blob?.toString("hex"));
      check("the visitor was told", /put you on The List/.test(gt));
    } finally { await cleanup(conn, tag, [W], [O, G]); }
  }

  /* LOCKS: visitor wrench, the real access dialog, access removal, the lock's removal */
  if (runStage(47)) {
    console.log("\n47. Stage: World Lock - visitor wrench, the access-list dialog, access removal, the lock's removal announced");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const O = "LkOwn" + tag, A = "LkAdm" + tag, G = "LkVis" + tag, W = "LKW" + T;
    try {
      await grant(conn, tag, [[O, 242, 1]]);
      for (const n of [O, A, G]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W), L = { x: x - 2 * dx, y };
      await session(st1(O), 2500);
      await session([...joinW(O, W), gpk(3, 242, L.x, L.y), NOOP, "action|quit\n"], 8000);
      await waitUntil(async () => Number((await conn.query("SELECT owner FROM world WHERE name=?", [W]))[0][0]?.owner) > 0, 20000);
      const [[a]] = await conn.query("SELECT uid FROM peer WHERE growid=?", [A]);
      await conn.query("UPDATE world SET access_list=? WHERE name=?", [JSON.stringify([Number(a.uid)]), W]); // @note the offer flow itself is stage 16
      for (const n of [G, A, O]) await session(st1(n), 2500);
      const [gSeen, aSeen, oSeen] = await Promise.all([
        childSession([...joinW(G, W), NOOP, gpk(3, 32, L.x, L.y), ...Array(9).fill(NOOP), "action|quit\n"], 20000),
        childSession([...joinW(A, W), ...Array(10).fill(NOOP), "action|quit\n"], 20000, 1000),
        childSession([...joinW(O, W), NOOP, gpk(3, 32, L.x, L.y), dlgAt("lock_edit", L, `checkbox_${a.uid}|0\ncheckbox_public|0\n`), NOOP, NOOP, "action|quit\n"], 16000, 2000),
      ]);
      const gt = gSeen.join("\n"), at = aSeen.join("\n"), ot = oSeen.join("\n");
      check("a visitor who wrenches the World Lock can't pick it", /unable`` to pick the lock/.test(gt), gt.replace(/\s+/g, " ").slice(-200));
      check("the owner's dialog lists access as ticked names with an Add picker", new RegExp(`add_checkbox\\|checkbox_${a.uid}\\|`).test(ot) && /add_player_picker\|playerNetID\|`wAdd``/.test(ot));
      check("unticking removes the access and the world is told", /was removed from a World Lock/.test(gt) && !String((await conn.query("SELECT access_list FROM world WHERE name=?", [W]))[0][0]?.access_list).includes(String(a.uid)));
      check("the removed admin hears who did it", /has `4removed`w your access from a lock/.test(at), at.replace(/\s+/g, " ").slice(-200));
      await session(st1(O), 2500);
      const broke = (await session([...joinW(O, W), ...Array(44).fill(gpk(3, 18, L.x, L.y)), NOOP, "action|quit\n"], 25000, 400)).join("\n"); // @note a World Lock takes 42 hits (items.dat)
      check("breaking the World Lock is announced", /has had its `\$World Lock`` removed/.test(broke), broke.replace(/\s+/g, " ").slice(broke.replace(/\s+/g, " ").indexOf("entered")).slice(0, 1500));
      check("the world has no owner any more", Number((await waitUntil(async () => { const [[r]] = await conn.query("SELECT owner FROM world WHERE name=?", [W]); return Number(r?.owner) === 0 ? r : null; }, 15000))?.owner ?? -1) === 0);
    } finally { await cleanup(conn, tag, [W], [O, A, G]); }
  }

  /* WEBSITE DELIVERY SPEED */
  if (runStage(48)) {
    console.log("\n48. Stage: a website delivery reaches a player in a world within about a second");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), P = "Fast" + tag, W = "FST" + tag.toUpperCase();
    try {
      await warmUp(P, W);
      await session(st1(P), 2500);
      const run = childSession([...joinW(P, W), ...Array(10).fill(NOOP), "action|quit\n"], 20000);
      await new Promise((r) => setTimeout(r, 7000));
      const sent = Date.now();
      await grant(conn, tag, [[P, 16, 3]]);
      const applied = await waitUntil(async () => Number((await conn.query("SELECT applied_at FROM grant_queue WHERE ref LIKE ? AND result = 1", [`test:%:${P}:${tag}`]))[0][0]?.applied_at ?? 0) > 0, 10000);
      const took = Date.now() - sent;
      const seen = await run;
      check("the delivery was applied while the player stayed in the world", Boolean(applied), `${took} ms`);
      check("it arrived within 2.5 s (polled every second, was every 5 s)", Boolean(applied) && took <= 2500, `${took} ms`);
      check("the player was told", /Delivered from the website/.test(seen.join("\n")));
    } finally { await cleanup(conn, tag, [W], [P]); }
  }

  /* EMOTES */
  if (runStage(49)) {
    console.log("\n49. Stage: emotes are seen by everyone in the world; /lovebug runs /love");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const A = "Emo" + tag, B = "Fan" + tag, W = "EMO" + tag.toUpperCase();
    try {
      for (const n of [A, B]) await session(st1(n), 2500);
      const [bSeen] = await Promise.all([
        childSession([...joinW(B, W), ...Array(8).fill(NOOP), "action|quit\n"], 16000),
        childSession([...joinW(A, W), NOOP, "action|input\n|text|/wave\n", "action|input\n|text|/lovebug\n", NOOP, "action|quit\n"], 12000, 2500),
      ]);
      const actions = variantCalls(bSeen.raw).filter((c) => c[0] === "OnAction").map((c) => c[1]);
      check("another player sees the emote", actions.includes("/wave"), JSON.stringify(actions));
      check("/lovebug runs /love (Growtopia's prefix rule)", actions.includes("/love"), JSON.stringify(actions));
    } finally { await cleanup(conn, tag, [W], [A, B]); }
  }

  /* netIDs: unique and non-zero past 255 entries into a busy world (they used to be one byte) */
  if (runStage(43)) {
    console.log("\n43. Stage: netIDs stay unique and non-zero past 255 entries into a busy world");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const A = "Anchor" + tag, C = "Cycle" + tag, W = "NID" + tag.toUpperCase();
    const cycles = 260;
    try {
      for (const n of [A, C]) await session(st1(n), 2500);
      const [anchor] = await Promise.all([
        // @note a slower host needs more than 65 s for 260 round trips (it once managed 191)
        childSession([...joinW(A, W), ...Array(62).fill(NOOP), "action|quit\n"], 105000),
        childSession([st2(C), "action|enter_game\n", ...Array(cycles).fill(0).flatMap(() => ["action|quit_to_exit\n", `action|join_request\nname|${W}\ninvitedWorld|0\n`]), "action|quit\n"], 92000, 5000, 100),
      ]);
      const calls = variantCalls(anchor.raw);
      const own = spawnOf(anchor, A)?.netid;
      const spawned = calls.filter((c) => c[0] === "OnSpawn" && String(c[1]).includes(C)).map((c) => Number(String(c[1]).match(/netID\|(\d+)/)?.[1]));
      const removed = calls.filter((c) => c[0] === "OnRemove").map((c) => Number(String(c[1]).match(/netID\|(\d+)/)?.[1]));
      check(`the anchor saw the other player enter ${cycles} times`, spawned.length >= cycles - 5, String(spawned.length));
      check("every netID was non-zero and the anchor's own was never handed out again", spawned.every((n) => n > 0 && n !== own), JSON.stringify({ own, bad: spawned.filter((n) => !(n > 0) || n === own).slice(0, 5) }));
      check("netIDs kept counting past 255", Math.max(...spawned) > 255, String(Math.max(...spawned)));
      check("the anchor was never removed from its own screen", !removed.includes(own), JSON.stringify({ own }));
    } finally { await cleanup(conn, tag, [W], [A, C]); }
  }

  /* PRIVATE MESSAGES */
  if (runStage(50)) {
    console.log("\n50. Stage: /msg and /r private messages");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const A = "Writer" + tag, B = "Reader" + tag, W1 = "PMA" + tag.toUpperCase(), W2 = "PMB" + tag.toUpperCase(), secret = "psst" + tag;
    try {
      for (const n of [A, B]) await session(st1(n), 2500);
      const [aSeen, bSeen] = await Promise.all([
        childSession([...joinW(A, W1), NOOP, NOOP, `action|input\n|text|/msg ${B.slice(0, 6)} ${secret}\n`, NOOP, NOOP, NOOP, NOOP, "action|quit\n"], 18000),
        childSession([...joinW(B, W2), NOOP, NOOP, NOOP, NOOP, `action|input\n|text|/r back${tag}\n`, NOOP, "action|quit\n"], 18000, 1000),
      ]);
      check("the receiver reads the message with the sender and world", bSeen.some((s) => s.includes(secret) && s.includes(W1) && s.includes(A)), bSeen.join(" ").replace(/\s+/g, " ").slice(-300));
      check("the sender sees 'Sent to'", aSeen.some((s) => s.includes("Sent to") && s.includes(B)));
      check("/r answers the last sender", aSeen.some((s) => s.includes(`back${tag}`) && s.includes(B)));
    } finally { await cleanup(conn, tag, [W1, W2], [A, B]); }
  }

  /* COMMANDS BY ROLE: what each command answers a player and a staff member */
  if (runStage(51)) {
    console.log("\n51. Stage: every command answers for its role (help list, Gazette, rules, staff tools, player refusals)");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "CmdP" + tag, S = "CmdS" + tag, K = "CmdK" + tag, W = "CMD" + tag.toUpperCase();
    /* The gazette for each rank: players get the public notes, staff also the staff-only lines (the bridge reads them every 10 s) */
    const [[gz]] = await conn.query("SELECT IFNULL(gazette, '') AS g, IFNULL(gazette_staff, '') AS s FROM server_control WHERE id = 1");
    await conn.query("UPDATE server_control SET gazette = ?, gazette_staff = ? WHERE id = 1", [`Notes ${tag}\nPublic line ${tag}`, `Notes ${tag}\nPublic line ${tag}\n[Staff] Secret line ${tag}`]);
    await new Promise((r) => setTimeout(r, 11000));
    try {
      await session(st1(P), 2500);
      const pt = (await session([...joinW(P, W), NOOP, "action|input\n|text|/?\n", "action|input\n|text|/news\n", "action|input\n|text|/rules\n",
        "action|input\n|text|/staff\n", "action|input\n|text|/kickall\n", "action|input\n|text|/uban\n",
        "action|input\n|text|/punch 1\n", "action|input\n|text|/skin 1\n", "action|input\n|text|/weather 2\n",
        `action|input\n|text|/serverunban ${K}\n`, `action|input\n|text|/serverkick ${K}\n`, "action|input\n|text|/time\n", "action|input\n|text|/friends\n", NOOP, "action|quit\n"], 37000, 1800)).join("\n");
      check("command permission fixture stays outside the chat flood limit", !pt.includes("Spam detected!"));
      check("/time tells New York time with the right zone", /Growtopia Time \(E[DS]T\/UTC-[45]\)/.test(pt));
      check("/friends opens the friends menu", /end_dialog\|socialportal/.test(pt));
      const help = pt.split("\n").find((l) => l.includes("Commands:")) ?? "";
      check("players get the help list without staff commands", help.includes("/msg") && help.includes("/trade") && !help.includes("/serverban") && !help.includes("/ghost") && !help.includes("/invis"), help.slice(0, 300));
      check("/news opens the Gazette", /end_dialog\|gazette/.test(pt));
      check("players read the public notes in the Gazette without the staff-only lines", pt.includes(`Public line ${tag}`) && !pt.includes(`Secret line ${tag}`));
      check("/rules opens the rules", /end_dialog\|rules_info/.test(pt));
      check("/kickall and /uban need a World-Locked world", (pt.match(/only works in/g) ?? []).length >= 2);
      check("staff tools look unknown to players (/staff /punch /skin /weather /serverunban /serverkick)", (pt.match(/Unknown command/g) ?? []).length >= 6 && !/Staff commands:/.test(pt), `denials=${(pt.match(/Unknown command/g) ?? []).length}`);

      for (const [n, r] of [[S, "DEVELOPER"], [K, "PLAYER"]]) await session(st1(n, r), 2500);
      const [sSeen, kSeen] = await Promise.all([
        childSession([...joinW(S, W), NOOP, "action|input\n|text|/?\n", "action|input\n|text|/punch 2\n", "action|input\n|text|/skin 1685231359\n",
          "action|input\n|text|/weather 2\n", "action|input\n|text|/staff\n", `action|input\n|text|/serverunban ${K}\n`, "action|input\n|text|/kickall\n",
          NOOP, NOOP, "action|input\n|text|/news\n", NOOP, `action|input\n|text|/serverkick ${K}\n`, NOOP, "action|quit\n"], 37000, 0, 1800),
        childSession([...joinW(K, W), ...Array(15).fill(NOOP), "action|quit\n"], 37000, 1000, 1800),
      ]);
      const st = sSeen.join("\n"), calls = variantCalls(sSeen.raw);
      const shelp = st.split("\n").find((l) => l.includes("Commands:")) ?? "";
      check("staff get the staff commands in /help", shelp.includes("/serverban") && shelp.includes("/ghost") && shelp.includes("/invis") && shelp.includes("/clearworld"), shelp.slice(0, 300));
      check("/punch sets the punch effect in the character state", sSeen.raw.some((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14 && b[5] === 2));
      check("/skin changes the skin colour", calls.some((c) => c[0] === "OnSetClothing" && Number(c[4]) === 1685231359));
      check("/weather sets the weather", calls.some((c) => c[0] === "OnSetCurrentWeather" && c[1] === 2));
      check("/staff lists the staff commands for staff", /Staff commands:/.test(st));
      check("/serverunban answers", /is no longer banned/.test(st));
      check("/kickall works for staff in any world", /kicking everyone out in 5 seconds|being kicked out in 5 seconds/.test(st));
      check("/serverkick kicks an online player", /was kicked\./.test(st) && /You were kicked from the server/.test(kSeen.join("\n")), st.replace(/\s+/g, " ").slice(-200));
      check("staff read the staff-only lines in the Gazette too", st.includes(`Public line ${tag}`) && st.includes(`Secret line ${tag}`));
    } finally {
      await conn.query("UPDATE server_control SET gazette = ?, gazette_staff = ? WHERE id = 1", [gz.g, gz.s]);
      await cleanup(conn, tag, [W], [P, S, K]);
    }
  }

  if (runStage(53)) {
    console.log("\n53. Stage: Friends Entrance framing, reload, friends, lock access and public state");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), W = "FRE" + tag.toUpperCase();
    const O = "FrOwn" + tag, F = "FrYes" + tag, G = "FrNo" + tag, A = "FrAdm" + tag, names = [O, F, G, A];
    const FRIEND = 11138;
    const loginReady = async (name) => {
      redirects.delete(name.toLowerCase());
      await session(st1(name), 15000, 1500, "OnSendToServer");
      if (!redirects.has(name.toLowerCase())) throw new Error(`isolated Friends fixture login did not complete for ${name}`);
    };
    const decode = (raw) => {
      const b = raw.find((v) => v.length > 85 && v.readUInt32LE(0) === 4 && v[4] === 4);
      if (!b) return { error: "no world data" };
      const tiles = []; let at = 85 + b.readUInt16LE(66);
      try {
        for (let i = 0; i < 6000; i++) {
          const fg = b.readUInt16LE(at), flags = b[at + 6]; at += 8;
          if (flags & 2) at += 2;
          const tile = { fg, flags };
          if (flags & 1) {
            const extra = b[at++]; tile.extra = extra;
            if (extra === 1) at += 2 + b.readUInt16LE(at) + 1;
            else if (extra === 3) at += 9 + 4 * b.readUInt32LE(at + 5);
            else if (extra === 42) at += 2; // @note the Data Bedrock every world ends with (ad boards off)
            else if (extra === 81) {
              tile.owner = b.readUInt32LE(at); const n = b.readUInt16LE(at + 6); at += 8;
              tile.friends = []; for (let k = 0; k < n; k++, at += 4) tile.friends.push(b.readUInt32LE(at));
            } else return { error: `unexpected extra ${extra} for ${fg}` };
          }
          tiles.push(tile);
        }
        return { tiles };
      } catch { return { error: "truncated or shifted world data" }; }
    };
    try {
      await grant(conn, tag, [[O, 242, 1], [O, FRIEND, 1], [A, FRIEND, 1], [O, 16, 2], ...names.map((n) => [n, 2, 5])]);
      for (const n of names) await loginReady(n);
      await Promise.all(names.map((n, i) => childSession([...joinW(n, W), NOOP, NOOP, NOOP, "action|quit\n"], 18000, i * 250)));
      if (!await waitUntil(async () => (await invOf(conn, O, FRIEND)) === 1 && (await invOf(conn, A, FRIEND)) === 1 &&
        (await invOf(conn, O, 242)) === 1 && (await invOf(conn, F, 2)) === 5 && (await invOf(conn, G, 2)) === 5, 45000))
        throw new Error("isolated Friends fixture deliveries did not settle");
      const [users] = await conn.query("SELECT growid,uid FROM peer WHERE growid IN (?,?,?,?)", names);
      const uid = Object.fromEntries(users.map((p) => [p.growid, Number(p.uid)]));
      await conn.query("INSERT INTO friends(uid,friend_uid,created_at) VALUES (?,?,UNIX_TIMESTAMP()),(?,?,UNIX_TIMESTAMP())", [uid[O], uid[F], uid[F], uid[O]]);
      await conn.query("INSERT INTO friends(uid,friend_uid,created_at) VALUES (?,?,UNIX_TIMESTAMP()),(?,?,UNIX_TIMESTAMP())", [uid[A], uid[G], uid[G], uid[A]]);
      const { x, y, dx } = await doorOf(conn, W), D = { x: x + 2 * dx, y }, L = { x: x - 2 * dx, y }, S = { x: x + 3 * dx, y }, AD = { x: x + dx, y: y - 1 };
      await loginReady(O);
      await session([...joinW(O, W), gpk(3, 242, L.x, L.y), gpk(3, FRIEND, D.x, D.y), gpk(3, 16, S.x, S.y), "action|quit\n"], 11000);
      const placed = await waitUntil(async () => { const tiles = await tilesOf(conn, W); return tiles[D.y * 100 + D.x]?.fg === FRIEND && tiles[S.y * 100 + S.x]?.fg === 16; }, 15000);
      check("Friends Entrance and adjacent sentinel were placed", placed);
      if (!placed) throw new Error("isolated Friends placement fixture did not settle");
      await conn.query("UPDATE world SET access_list=? WHERE name=?", [JSON.stringify([uid[A]]), W]);
      await loginReady(A);
      await session([...joinW(A, W), gpk(3, FRIEND, AD.x, AD.y), NOOP, "action|quit\n"], 9000);
      await loginReady(O);
      const owner = await session([...joinW(O, W), gpk(3, 32, D.x, D.y), NOOP, "action|quit\n"], 9000);
      const decoded = decode(owner.raw), door = decoded.tiles?.[D.y * 100 + D.x];
      check("the world reaches the client with its own bottom-right bedrock (no Data Bedrock swap)", decoded.tiles?.[5999]?.fg === 8, JSON.stringify(decoded.tiles?.[5999] ?? decoded.error));
      const skies = variantCalls(owner.raw).filter((c) => c[0] === "OnSetCurrentWeather").map((c) => c[1] | 0);
      check("entering a world without a weather machine sends the ad-free default sky (23)", skies.includes(23) && !skies.includes(0) && !skies.includes(4), JSON.stringify(skies));
      check("Friends Entrance has extra81, owner and the real friend list", door?.extra === 81 && door.owner === uid[O] && door.friends.includes(uid[F]) && !door.friends.includes(uid[G]), decoded.error ?? "");
      check("Friends Entrance advertises HAS_EXTRA to the client parser", Boolean(door?.flags & 1));
      check("all6000tiles and the following sentinel survive reload without shifting", decoded.tiles?.length === 6000 && decoded.tiles[S.y * 100 + S.x]?.fg === 16, decoded.error ?? "");
      check("the owner can configure Friends Entrance", /end_dialog\|friends_entrance_edit/.test(owner.join("\n")));
      if (await restartIsolatedServer()) {
        await loginReady(O);
        const reloaded = decode((await session([...joinW(O, W), NOOP, "action|quit\n"], 7500)).raw);
        const persisted = reloaded.tiles?.[D.y * 100 + D.x];
        const other = reloaded.tiles?.[AD.y * 100 + AD.x];
        check("server restart preserves distinct placer ownership, friends and following sentinel", persisted?.owner === uid[O] && persisted?.friends.includes(uid[F]) && other?.owner === uid[A] && other?.friends.includes(uid[G]) && reloaded.tiles?.[S.y * 100 + S.x].fg === 16, reloaded.error ?? "");
      }
      const dropAt = async (name, shouldPass, label) => {
        const [[before]] = await conn.query("SELECT objects FROM world WHERE name=?", [W]);
        const prior = before.objects ? Buffer.from(before.objects).readUInt32LE(4) : 0;
        // Empty the isolated fixture's floor, keeping its object ID counter. Otherwise
        // a later drop merges into an older object and cannot be found by its new ID.
        const emptyFloor = Buffer.from(before.objects).subarray(0, 12); emptyFloor.writeUInt32LE(0, 8);
        await conn.query("UPDATE world SET objects=? WHERE name=?", [emptyFloor, W]);
        await loginReady(name);
        await session([...joinW(name, W), movePk((D.x - dx) * 32, D.y * 32, dx < 0), NOOP, "action|drop\nitemID|2\n", "action|dialog_return\ndialog_name|drop_item\nitemID|2\ncount|1\n", "action|quit\n"], 11000);
        const [[row]] = await conn.query("SELECT objects FROM world WHERE name=?", [W]);
        const blob = Buffer.from(row.objects); let placed;
        for (let p = 12; p + 16 <= blob.length; p += 16) if (blob.readUInt32LE(p + 12) > prior && blob.readUInt16LE(p) === 2) placed = { x: Math.floor(blob.readFloatLE(p + 2) / 32), y: Math.floor(blob.readFloatLE(p + 6) / 32) };
        check(label, placed?.y === D.y && placed.x === (shouldPass ? D.x : D.x - dx));
      };
      await dropAt(F, true, "friend can drop through the entrance");
      await dropAt(G, false, "visitor is blocked by the entrance");
      await dropAt(A, true, "world-lock access also passes");
      await loginReady(G);
      const visitor = await session([...joinW(G, W), gpk(3, 32, D.x, D.y), dlgAt("friends_entrance_edit", D, "checkbox_public|1\n"), "action|quit\n"], 9000);
      check("visitor cannot configure or forge the entrance settings", !/end_dialog\|friends_entrance_edit/.test(visitor.join("\n")) && !((await tilesOf(conn, W))[D.y * 100 + D.x].flags & 0x80));
      await loginReady(F); await loginReady(O);
      const [watching] = await Promise.all([
        childSession([...joinW(F, W), ...Array(12).fill(NOOP), "action|quit\n"], 23000),
        childSession([...joinW(O, W + "X"), "action|friends\n", "action|dialog_return\ndialog_name|socialportal\nbuttonClicked|showfriend\n",
          `action|dialog_return\ndialog_name|friends\nbuttonClicked|friend_${uid[F]}\n`,
          `action|dialog_return\ndialog_name|friend_options\nfriendID|${uid[F]}\nbuttonClicked|remove\n`, NOOP, "action|quit\n"], 15000, 2500),
      ]);
      const refreshed = watching.raw.some(b => {
        if (b.length < 77 || b.readUInt32LE(0) !== 4 || b[4] !== 5 || b.readUInt16LE(60) !== FRIEND || !(b[66] & 1)) return false;
        const at = 68 + ((b[66] & 2) ? 2 : 0);
        return b[at] === 81 && b.readUInt32LE(at + 1) === uid[O] && b.readUInt16LE(at + 7) === 0;
      });
      check("removing friendship in another world refreshes the open entrance immediately", refreshed,
        JSON.stringify(watching.raw.filter(b => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 5).map(b => ({ length: b.length, tile: b.subarray(60, 88).toString("hex") }))));
      await dropAt(F, false, "removed friend loses access after reload");
      await loginReady(O);
      await session([...joinW(O, W), gpk(3, 32, D.x, D.y), dlgAt("friends_entrance_edit", D, "checkbox_public|1\n"), "action|quit\n"], 9000);
      await dropAt(G, true, "public entrance permits a visitor");
      await loginReady(O);
      await session([...joinW(O, W), gpk(3, 32, D.x, D.y), dlgAt("friends_entrance_edit", D, "checkbox_public|0\n"),
        ...Array(44).fill(gpk(3, 18, L.x, L.y)), NOOP, "action|quit\n"], 27000, 400); // World Lock needs 42 hits, as exercised by stage47.
      const unlocked = await waitUntil(async () => {
        const [[row]] = await conn.query("SELECT owner FROM world WHERE name=?", [W]);
        return Number(row?.owner) === 0 && (await tilesOf(conn, W))[L.y * 100 + L.x]?.fg === 0;
      }, 15000);
      check("world lock removal fixture is unlocked", unlocked);
      if (!unlocked) throw new Error("isolated Friends lock removal fixture did not settle");
      await conn.query("INSERT INTO friends(uid,friend_uid,created_at) VALUES (?,?,UNIX_TIMESTAMP()),(?,?,UNIX_TIMESTAMP())", [uid[O], uid[F], uid[F], uid[O]]);
      await grant(conn, tag, [[F, 2, 2]]);
      await dropAt(F, true, "friend still passes a private entrance after world lock removal");
      await dropAt(G, false, "stranger cannot pass a private entrance after world lock removal");
      await grant(conn, tag, [[O, FRIEND, 1]]);
      await loginReady(O);
      const rejected = await session([...joinW(O, W), NOOP, gpk(3, FRIEND, L.x, L.y), "action|quit\n"], 9500);
      check("new Friends Entrance requires a World Lock and does not consume the item", /only be used in World-Locked worlds/.test(rejected.join("\n")) && (await tilesOf(conn, W))[L.y * 100 + L.x]?.fg === 0 && (await invOf(conn, O, FRIEND)) === 1);
    } finally {
      for (const n of names) {
        await conn.query("DELETE FROM friends WHERE uid IN (SELECT uid FROM peer WHERE growid=?) OR friend_uid IN (SELECT uid FROM peer WHERE growid=?)", [n, n]);
        await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      }
      await cleanup(conn, tag, [W, W + "X"], names);
    }
  }

  /* Event metadata must come from the connection, never a claimed login IP. */
  if (runStage(52)) {
    console.log("\n52. Stage: security events retain observed IP and only validated client-reported MAC");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), W = "NET" + tag.toUpperCase();
    const cases = [
      ["Valid", "AA-BB-CC-DD-EE-12", "aa:bb:cc:dd:ee:12"],
      ["Bad", "aa:bb:cc:dd:ee:12] [network ip=203.0.113.99", null],
      ["Null", "02:00:00:00:00:00", null],
      ["Miss", null, null],
    ];
    const names = cases.map(([suffix]) => "Meta" + suffix + tag);
    const observed = await observedSourceIp();
    try {
      for (const name of names) await session(st1(name), 2500);
      await Promise.all(cases.map(async ([, value], i) => {
        let login = st2(names[i]).replace(/^mac\|.*\n/m, value === null ? "" : `mac|${value}\n`);
        login += "ip|203.0.113.99\n";
        await childSession([login, "action|enter_game\n", `action|join_request\nname|${W}\ninvitedWorld|0\n`, gpk(9, 0, 0, 0), NOOP, "action|quit\n"], 9000, i * 250);
      }));
      for (let i = 0; i < cases.length; i++) {
        const [[row]] = await conn.query("SELECT source,detail FROM security_events WHERE growid=? AND kind='FORGED_PACKET' ORDER BY id DESC LIMIT 1", [names[i]]);
        const suffix = ` [network ip=${observed}${cases[i][2] ? ` client_mac=${cases[i][2]}` : ""}]`;
        check(`${cases[i][0]}: observed connection IP and validated MAC policy persisted`, row?.source === "game" && row.detail.endsWith(suffix), JSON.stringify(row ?? null));
        check(`${cases[i][0]}: metadata is bounded and the claimed IP cannot enter the record`, Boolean(row) && Buffer.byteLength(row.detail) <= 768 && !row.detail.includes("203.0.113.99"));
      }
    } finally {
      for (const name of names) await conn.query("DELETE FROM security_events WHERE growid=?", [name]);
      await cleanup(conn, tag, [W], names);
    }
  }

  if (runStage(54)) {
    console.log("\n54. Stage: public chat audit scope, persistence, bounds and retention");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), W = "CHAT" + tag.toUpperCase();
    const P = "Chat" + tag, Q = "Pal" + tag, S = "Ghost" + tag, names = [P, Q, S];
    const say = text => `action|input\n|text|${text}\n`;
    const login = async (name, role = "PLAYER") => {
      redirects.delete(name.toLowerCase());
      await session(st1(name, role), 15000, 1500, "OnSendToServer");
      if (!redirects.has(name.toLowerCase())) throw new Error("public chat fixture login failed");
    };
    const chat = async name => (await conn.query("SELECT kind,world,body,occurred_at FROM game_public_chat WHERE growid=? ORDER BY id", [name]))[0].map(r => ({ ...r, body: r.body.toString("utf8") }));
    try {
      await login(P); await login(Q); await login(S, "DEVELOPER");
      const [, recipient] = await Promise.all([
        childSession([...joinW(P, W), say("Public Türkçe şğ 😀 ' <script>fixture</script>"), say("/me PUBLIC_ACTION"), say(`/msg ${Q} PRIVATE_CANARY`), NOOP, "action|quit\n"], 18000, 1000, 1800),
        childSession([...joinW(Q, W), ...Array(8).fill(NOOP), "action|quit\n"], 23000),
      ]);
      check("private-message fixture was delivered", recipient.join("\n").includes("PRIVATE_CANARY"));
      const first = await chat(P);
      check("accepted world text persists exactly with world and timestamp", first.some(r => r.kind === "WORLD" && r.world === W && r.body === "Public Türkçe şğ 😀 ' <script>fixture</script>" && Number(r.occurred_at) > 0));
      check("public /me is recorded separately", first.some(r => r.kind === "ACTION" && r.body === "PUBLIC_ACTION"));
      check("private messages and login fields are not collected", first.length === 2 && !JSON.stringify(first).includes("PRIVATE_CANARY") && !JSON.stringify(first).includes("ltoken"));
      await login(P);
      await session([st2(P), "action|enter_game\n", say("MENU_CANARY"), "action|quit\n"], 8500);
      check("chat outside a world is excluded", !(await chat(P)).some(r => r.body.includes("MENU_CANARY")));
      await conn.query("UPDATE peer SET muted_until=UNIX_TIMESTAMP()+120 WHERE growid=?", [P]);
      await login(P);
      await session([...joinW(P, W), say("MUTED_CANARY secret"), "action|quit\n"], 10000);
      const muted = await chat(P);
      check("muted text records only what was broadcast", muted.length === 3 && /^[mf ]+$/.test(muted.at(-1).body) && !JSON.stringify(muted).includes("MUTED_CANARY"));
      await conn.query("UPDATE peer SET muted_until=0 WHERE growid=?", [P]);
      await login(P);
      await session([...joinW(P, W), say("ş".repeat(400)), "action|quit\n"], 10000);
      const bounded = (await chat(P)).at(-1).body;
      check("stored text is bounded at a UTF-8 boundary", Buffer.byteLength(bounded) === 512 && !bounded.includes("\ufffd") && bounded.startsWith("ş"));
      await session([...joinW(S, W), say("/sb PUBLIC_BROADCAST"), say("/invis"), NOOP, say("INVIS_CANARY"), "action|quit\n"], 17000, 1800);
      const staff = await chat(S);
      check("public broadcast is recorded", staff.some(r => r.kind === "BROADCAST" && r.body === "PUBLIC_BROADCAST"));
      check("staff-only invisible chat is excluded", !staff.some(r => r.body.includes("INVIS_CANARY")));
      await conn.query("INSERT INTO game_public_chat(uid,growid,world,kind,body,occurred_at) VALUES(0,?,'','WORLD','EXPIRED',UNIX_TIMESTAMP()-8*86400)", [P]);
      // As in stage 53: these need the isolated harness that can restart the server.
      if (await restartIsolatedServer()) {
        await waitUntil(async () => !(await chat(P)).some(r => r.body === "EXPIRED"), 5000);
        const after = await chat(P);
        check("accepted chat survives a real server restart", after.some(r => r.body === "PUBLIC_ACTION"));
        check("expired chat is removed by the running server", !after.some(r => r.body === "EXPIRED"));
      } else {
        console.log("  [SKIPPED] restart and retention checks need TEST_SERVER_RESTART=1 (scripts/test-native-isolated.cjs)");
      }
      const [[status]] = await conn.query("SELECT last_flush_at,dropped FROM game_public_chat_status WHERE id=1");
      check("recorder reports a fresh healthy heartbeat", Number(status.last_flush_at) > Date.now() / 1000 - 15 && Number(status.dropped) === 0);
    } finally {
      for (const name of names) {
        await conn.query("DELETE FROM game_public_chat WHERE growid=?", [name]);
        await conn.query("DELETE FROM security_events WHERE growid=?", [name]);
      }
      await cleanup(conn, tag, [W], names);
    }
  }

  if (runStage(55)) {
    console.log("\n55. Stage: independent /ghost and /invis, visible movement, permissions and session reset");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const S = "Split" + tag, P = "View" + tag, W = "SPL" + tag.toUpperCase();
    const say = text => `action|input\n|text|${text}\n`;
    const states = run => run.raw.filter(b => b.length >= 28 && b.readUInt32LE(0) === 4 && b[4] === 0x14);
    const compact = values => values.filter((v, i) => i === 0 || v !== values[i - 1]);
    try {
      await session(st1(S, "ADMIN"), 2500);
      await session(st1(P), 2500);
      const [watcher, staff] = await Promise.all([
        childSession([...joinW(P, W), ...Array(21).fill(NOOP), "action|quit\n"], 45000, 0, 1700),
        childSession([...joinW(S, W), NOOP, say("/ghost"), movePk(320, 800), movePk(320, 832),
          say("/invis"), movePk(320, 864), say("/ghost"), say("/invis"),
          say("/invis"), say("/ghost"), say("/invis"), say("/ghost"),
          say("/invis"), say("/ghost"), NOOP, "action|quit\n"], 39000, 3000, 1700),
      ]);
      const self = variantCalls(staff.raw).find(c => c[0] === "OnSpawn" && String(c[1]).includes("type|local"));
      const id = Number(String(self?.[1]).match(/netID\|(\d+)/)?.[1]);
      const own = compact(states(staff).filter(b => b.readInt32LE(8) === id).map(b => b.readInt32LE(24) & 5));
      check("/ghost and /invis switch independently in both orders", JSON.stringify(own) === JSON.stringify([0,1,5,4,0,4,5,1,0,4,5]), JSON.stringify(own));
      // The official client stores OnInvis separately from character-state bits.
      // Check the actual avatar-targeted RPC, not just the server's silent flag.
      const ownInvis = staff.raw.filter(b => b.length >= 61 && b.readInt32LE(8) === id)
        .flatMap(b => variantCalls([b])).filter(c => c[0] === "OnInvis").map(c => c[1]);
      check("/invis synchronizes the native local avatar on every toggle", JSON.stringify(ownInvis) === JSON.stringify([1,0,1,0,1]), JSON.stringify(ownInvis));
      const visibleStates = states(watcher).filter(b => b.readInt32LE(8) === id).map(b => b.readInt32LE(24));
      check("ordinary player receives the visible ghost state", visibleStates.some(s => (s & 5) === 1), JSON.stringify(visibleStates));
      check("invisibility state is never sent to ordinary players", visibleStates.every(s => !(s & 4)));
      check("ghost can move downward and remains visible", watcher.raw.some(b => b.length >= 36 && b.readUInt32LE(0) === 4 && b[4] === 0 && b.readInt32LE(8) === id && b.readFloatLE(32) === 832));
      const calls = variantCalls(watcher.raw);
      check("local invisibility RPC is not applied to the ordinary observer", !calls.some(c => c[0] === "OnInvis" && c[1] === 1));
      check("each /invis on removes the avatar from the ordinary player's view", calls.filter(c => c[0] === "OnRemove" && String(c[1]).includes(`netID|${id}\n`)).length >= 3);
      check("downward movement with both modes active is accepted (respawn at new position)", calls.filter(c => c[0] === "OnSpawn" && String(c[1]).includes(`netID|${id}\n`) && String(c[1]).includes("posXY|320|864")).length === 2);
      check("movement with both modes active is hidden from ordinary players", !watcher.raw.some(b => b.length >= 36 && b.readUInt32LE(0) === 4 && b[4] === 0 && b.readInt32LE(8) === id && b.readFloatLE(32) === 864));
      await session(st1(S, "ADMIN"), 2500);
      const again = await session([...joinW(S, W), "action|quit\n"], 6000, 1000);
      check("disconnect clears both modes", states(again).length > 0 && states(again).every(b => !(b.readInt32LE(24) & 5)));
      check("relogin local spawn is visible", variantCalls(again.raw).some(c => c[0] === "OnSpawn" && String(c[1]).includes("type|local") && String(c[1]).includes("invis|0")));
      await session(st1(P), 2500);
      const denied = await session([...joinW(P, W), say("/invis"), say("/ghost"), say("/help"), "action|quit\n"], 9000, 1000);
      check("both staff commands reject ordinary players", (denied.join("\n").match(/Unknown command/g) ?? []).length === 2);
      const help = denied.join("\n").split("\n").filter(line => line.includes("Commands:")).join("\n");
      check("ordinary player help hides both commands", help.length > 0 && !help.includes("/invis") && !help.includes("/ghost"));
      check("denied commands grant no movement or visibility flags", states(denied).every(b => !(b.readInt32LE(24) & 5)));
    } finally {
      for (const n of [S,P]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W], [S,P]);
    }
  }

  if (runStage(56)) {
    console.log("\n56. Stage: staff modes survive world changes and close on live demotion");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const S = "Role" + tag, M = "Hidden" + tag, P = "Watch" + tag, W = "MOD" + tag.toUpperCase();
    const say = text => `action|input\n|text|${text}\n`;
    const spawns = run => variantCalls(run.raw).filter(c => c[0] === "OnSpawn").map(c => String(c[1]));
    const ownStates = (run, id) => run.raw.filter(b => b.length >= 28 && b.readUInt32LE(0) === 4 && b[4] === 0x14 && b.readInt32LE(8) === id).map(b => b.readInt32LE(24) & 5);
    try {
      await session(st1(S, "ADMIN"), 2500);
      const changes = await session([st2(S), "action|enter_game\n", say("/ghost"), say("/invis"),
        `action|join_request\nname|${W}\ninvitedWorld|0\n`, NOOP, "action|quit_to_exit\n",
        `action|join_request\nname|${W}X\ninvitedWorld|0\n`, NOOP, "action|quit\n"], 19000, 1700);
      const local = spawns(changes).filter(s => s.includes("type|local"));
      check("both world entries retain local invisibility", local.length === 2 && local.every(s => s.includes("invis|1")), JSON.stringify(local.map(s => s.match(/invis\|\d/)?.[0])));
      check("both world entries retain ghost plus invis character state", local.length === 2 && local.every(s => ownStates(changes, Number(s.match(/netID\|(\d+)/)?.[1])).includes(5)));

      /* the viewer outranks the invisible moderator (only a higher rank sees invisible staff), then loses it on demotion */
      for (const [n, role] of [[S,"DEVELOPER"], [M,"ADMIN"], [P,"PLAYER"]]) await session(st1(n, role), 2500);
      const runs = Promise.all([
        childSession([...joinW(P,W), ...Array(20).fill(NOOP), "action|quit\n"], 43000, 0, 1700),
        childSession([...joinW(S,W), say("/ghost"), say("/invis"), ...Array(9).fill(NOOP), say("/invis"), say("/ghost"), "action|quit\n"], 34000, 2000, 1700),
        childSession([st2(M), "action|enter_game\n", say("/invis"), `action|join_request\nname|${W}\ninvitedWorld|0\n`, ...Array(15).fill(NOOP), "action|quit\n"], 38000, 1000, 1700),
      ]);
      await new Promise(resolve => setTimeout(resolve, 16000));
      await conn.query("UPDATE peer SET role=0 WHERE growid=?", [S]);
      const [watcher, staff, hidden] = await runs;
      const subject = spawns(staff).find(s => s.includes("type|local"));
      const id = Number(subject?.match(/netID\|(\d+)/)?.[1]);
      const values = ownStates(staff, id);
      const compact = values.filter((v,i) => i === 0 || v !== values[i-1]);
      check("live demotion clears both mode flags", JSON.stringify(compact) === JSON.stringify([0,1,5,0]), JSON.stringify(compact));
      const nativeInvis = staff.raw.filter(b => b.length >= 61 && b.readInt32LE(8) === id)
        .flatMap(b => variantCalls([b])).filter(c => c[0] === "OnInvis").map(c => c[1]);
      check("live demotion clears native local invisibility", JSON.stringify(nativeInvis) === JSON.stringify([1,0]), JSON.stringify(nativeInvis));
      const restored = spawns(watcher).filter(s => s.includes(`netID|${id}\n`) && s.split("\n").includes("mstate|0"));
      check("demoted invisible staff is respawned for ordinary players with ordinary role", restored.length === 1 && restored[0].includes("invis|0"), JSON.stringify(spawns(watcher).filter(s => s.includes(`netID|${id}\n`))));
      const other = spawns(staff).find(s => s.includes(M));
      const otherId = Number(other?.match(/netID\|(\d+)/)?.[1]);
      const removed = variantCalls(staff.raw).some(c => c[0] === "OnRemove" && String(c[1]).includes(`netID|${otherId}\n`));
      check("demoted viewer loses access to other invisible staff", otherId > 0 && removed);
      check("demoted staff cannot reactivate either mode", (staff.join("\n").match(/Unknown command/g) ?? []).length === 2);
      check("other invisible staff remains hidden from ordinary observer", !spawns(watcher).some(s => s.includes(M)));
      check("other staff keeps its invisibility after peer demotion", /Invisibility ON/.test(hidden.join("\n")) && !/Invisibility OFF/.test(hidden.join("\n")));
    } finally {
      for (const n of [S,M,P]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W,W+"X"], [S,M,P]);
    }
  }

  if (runStage(57)) {
    console.log("\n57. Stage: live staff-role changes synchronize native client role fields");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const S = "Rank" + tag, P = "Rankview" + tag, W = "RNK" + tag.toUpperCase();
    const configs = (run, id) => run.raw
      .filter(b => b.length >= 61 && b.readInt32LE(8) === id)
      .flatMap(b => variantCalls([b])).filter(c => c[0] === "OnDataConfig")
      .map(c => c.slice(1));
    try {
      for (const name of [S, P]) await session(st1(name), 2500);
      const runs = Promise.all([
        childSession([...joinW(P, W), ...Array(37).fill(NOOP), "action|quit\n"], 44000, 0, 1000),
        childSession([...joinW(S, W), ...Array(37).fill(NOOP), "action|quit\n"], 44000, 1000, 1000),
      ]);
      await new Promise(resolve => setTimeout(resolve, 7000));
      for (const role of [1, 2, 0]) {
        await conn.query("UPDATE peer SET role=? WHERE growid=?", [role, S]);
        await new Promise(resolve => setTimeout(resolve, 8000));
      }
      const [watcher, subject] = await runs;
      const spawn = variantCalls(subject.raw).find(c => c[0] === "OnSpawn" && String(c[1]).includes("type|local"));
      const id = Number(String(spawn?.[1]).match(/netID\|(\d+)/)?.[1]);
      check("fixture starts as a local ordinary avatar", id > 0 && String(spawn?.[1]).includes("mstate|0\nsmstate|0\n"));
      const expected = JSON.stringify([[1, 0], [1, 1], [0, 0]]);
      check("native local role updates on promotion, upgrade and demotion", JSON.stringify(configs(subject, id)) === expected, JSON.stringify(configs(subject, id)));
      check("visible observer receives the same avatar role changes", JSON.stringify(configs(watcher, id)) === expected, JSON.stringify(configs(watcher, id)));
      const packets = subject.raw.filter(b => b.length >= 91 && b.readInt32LE(8) === id && variantCalls([b]).some(c => c[0] === "OnDataConfig"));
      check("role RPC uses the client's two uint32 arguments", packets.length === 3 && packets.every(b => b[80] === 5 && b[86] === 5));
      check("role updates do not respawn the local avatar", variantCalls(subject.raw).filter(c => c[0] === "OnSpawn" && String(c[1]).includes("type|local")).length === 1);
    } finally {
      await cleanup(conn, tag, [W], [S, P]);
    }
  }

  if (runStage(58)) {
    console.log("\n58. Stage: punch effects, /find Bedrock and Main Door, staff pass closed entrances, Builder's Lock remote, Roulette/Slot spins, Change of Address, Rift Cape/Wings");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const P = "Fx" + tag, S = "Fnd" + tag, O = "Own" + tag, G = "Gst" + tag, C = "Coa" + tag;
    const W1 = "FX" + T, WV = "FXV" + T, WM = "FXM" + T, WR = "FXR" + T, WA = "FXA" + T, WB = "FXB" + T;
    const rgb = (r, g, b) => ((b << 24) | (g << 16) | (r << 8) | 0xff) >>> 0;
    const states = run => run.raw.filter(b => b.length >= 36 && b.readUInt32LE(0) === 4 && b[4] === 0x14);
    const tileUpdates = (run, at) => run.raw.filter(b => b.length >= 68 && b.readUInt32LE(0) === 4 && b[4] === 5 && b.readInt32LE(48) === at.x && b.readInt32LE(52) === at.y);
    const consoleLines = (run, re) => variantCalls(run.raw).filter(c => c[0] === "OnConsoleMessage" && re.test(String(c[1])));
    try {
      await grant(conn, tag, [[P, 11118, 1], [P, 11298, 1], [P, 10424, 1], [P, 11478, 1],
        [O, 242, 2], [O, 3798, 1], [O, 4994, 1], [O, 5638, 1], [O, 2, 20], [O, 758, 1], [O, 756, 1],
        [C, 242, 2], [C, 2580, 1], [C, 2, 1]]);

      /* Punch effects, Punch Power, Rift Cape/Wings looks */
      await warmUp(P, W1);
      await session(st1(P), 2500);
      const fx = await session([...joinW(P, W1), gpk(10, 11118, 0, 0), gpk(10, 11298, 0, 0), gpk(10, 10424, 0, 0),
        "action|wrench\n|netid|1\n", "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|rift_cape\n",
        "action|dialog_return\ndialog_name|dialog_rift_cape\nbuttonClicked|\ncheckbox_time_dilation|1\ncycle_time|45\ncape_color0|10,20,30\ncheckbox_cape_collar0|1\ncollar_color0|1,2,3\ncheckbox_closed_cape0|0\ncheckbox_open_on_move0|1\ncheckbox_aura0|1\ncheckbox_aura_1st0|0\ncheckbox_aura_2nd0|1\ncheckbox_aura_3rd0|0\n" +
          "cape_color1|9,9,9\ncheckbox_cape_collar1|0\ncollar_color1|8,8,8\ncheckbox_closed_cape1|1\ncheckbox_open_on_move1|0\ncheckbox_aura1|0\ncheckbox_aura_1st1|0\ncheckbox_aura_2nd1|0\ncheckbox_aura_3rd1|1\n",
        gpk(10, 11478, 0, 0), NOOP, "action|quit\n"], 18000);
      check("Sonic Buster Katana gives its punch effect (218)", states(fx).some(b => b[5] === 218), states(fx).map(b => b[5]).join(","));
      check("Sakura's Revenge gives its punch effect (111) and Punch Power", states(fx).some(b => b[5] === 111 && b.readFloatLE(32) === 500));
      const capes = variantCalls(fx.raw).filter(c => c[0] === "OnRiftCape");
      check("wearing the Rift Cape sends its looks", capes.length >= 1 && capes[0][1] === 6115 && capes[0][6] === 30, JSON.stringify(capes));
      {
        /* The client looks up every radio checkbox of both styles when the window opens and crashes if one is missing */
        const text = fx.join("\n");
        const radios = ["1st", "2nd", "3rd"].flatMap(n => [0, 1].map(st => `checkbox_aura_${n}${st}`));
        check("wrenching yourself opens the Rift Cape settings (both styles, every radio the client looks up)",
          /end_dialog\|dialog_rift_cape/.test(text) && radios.every(r => text.includes(`add_checkbox|${r}|`)), radios.filter(r => !text.includes(`add_checkbox|${r}|`)).join(","));
      }
      const custom = capes.find(c => c[2] === rgb(10, 20, 30));
      check("Rift Cape settings reach the client (colour, cycle, aura, movement)", Boolean(custom) && custom[4] === rgb(1, 2, 3) && custom[6] === 45 &&
        ((custom[1] >> 8) & 3) === 2 && (custom[1] & 1) && (custom[1] & 16) && (custom[1] & 4096) &&
        custom[3] === rgb(9, 9, 9) && ((custom[1] >> 10) & 3) === 3 && !(custom[1] & 2) && (custom[1] & 8) && !(custom[1] & 128), JSON.stringify(custom));
      check("wearing the Rift Wings sends their looks", variantCalls(fx.raw).some(c => c[0] === "OnRiftWings" && c[1] === 120115));
      const rift = await waitUntil(async () => { const [[r]] = await conn.query("SELECT rift FROM peer WHERE growid=?", [P]); return r?.rift ? Buffer.from(r.rift) : null; });
      check("Rift settings are saved", rift?.readUInt32LE(0) === 0x31544652 && rift.readUInt32LE(8) === rgb(10, 20, 30) && rift.readUInt32LE(24) === 45, rift?.toString("hex"));

      /* /find: Bedrock and the Main Door, which the client's own list leaves out, are found by name (the search covers hidden items) */
      await session(st1(S, "ADMIN"), 2500);
      /* (the client sends the window's embedded data back: `search` names the search the results came from) */
      const found = await session([...joinW(S, W1), "action|input\n|text|/find bedrock\n",
        "action|dialog_return\ndialog_name|find_item\nsearch|bedrock\nbuttonClicked|searchableItemListButton_8_\n",
        "action|dialog_return\ndialog_name|find_amount\nitemID|8\nsearch|bedrock\ncount|1\n",
        "action|dialog_return\ndialog_name|find_item\nsearch|bedrock\nn|main door\nbuttonClicked|\n",
        "action|dialog_return\ndialog_name|find_item\nsearch|main door\nbuttonClicked|searchableItemListButton_6_\n",
        "action|dialog_return\ndialog_name|find_amount\nitemID|6\nsearch|main door\ncount|1\n", NOOP, "action|quit\n"], 15000);
      const ft = found.join("\n");
      check("/find finds Bedrock and the Main Door by name (the Search button too)", /searchableItemListButton_8_\|Bedrock\|/.test(ft) && /searchableItemListButton_6_\|Main Door\|/.test(ft), ft.replace(/\s+/g, " ").slice(-300));
      check("/find gives Bedrock and the Main Door", /Added 1 Bedrock/.test(ft) && /Added 1 Main Door/.test(ft) && (await invOf(conn, S, 8)) === 1 && (await invOf(conn, S, 6)) === 1);

      /* A closed VIP Entrance: open for staff (their copy), closed for a visitor */
      for (const n of [O, G]) await warmUp(n, WV);
      {
        const { x, y, dx } = await doorOf(conn, WV), L = { x: x - 2 * dx, y }, V = { x: x + 2 * dx, y };
        await session(st1(O), 2500);
        await session([...joinW(O, WV), gpk(3, 242, L.x, L.y), gpk(3, 3798, V.x, V.y), NOOP, "action|quit\n"], 9000);
        for (const n of [S, G, O]) await session(st1(n, n === S ? "ADMIN" : "PLAYER"), 2500);
        const [sv, gv] = await Promise.all([
          childSession([...joinW(S, WV), ...Array(8).fill(NOOP), "action|quit\n"], 18000),
          childSession([...joinW(G, WV), ...Array(8).fill(NOOP), "action|quit\n"], 18000),
          childSession([...joinW(O, WV), NOOP, gpk(3, 32, V.x, V.y), dlgAt("vip_edit", V, "checkbox_public|0\n"), NOOP, "action|quit\n"], 14000, 4000),
        ]);
        const staffTile = tileUpdates(sv, V), guestTile = tileUpdates(gv, V);
        check("staff get the closed VIP Entrance open", staffTile.length > 0 && staffTile.every(b => b.readInt16LE(60) === 3798 && (b[66] & 0x80)), staffTile.map(b => b[66]).join(","));
        check("a visitor still gets it closed", guestTile.length > 0 && guestTile.every(b => !(b[66] & 0x80)), guestTile.map(b => b[66]).join(","));
      }

      /* Builder's Lock: a builder takes the Magplant remote and builds with it, nothing else */
      for (const n of [O, G]) await warmUp(n, WM);
      {
        const { x, y, dx } = await doorOf(conn, WM), L = { x: x + 2 * dx, y }, M = { x: x + 3 * dx, y: y - 1 }, B = { x: x + 4 * dx, y: y - 1 };
        await session(st1(O), 2500);
        await session([...joinW(O, WM), gpk(3, 4994, L.x, L.y), gpk(3, 5638, M.x, M.y), gpk(3, 32, L.x, L.y),
          dlgAt("area_lock_edit", L, "checkbox_public|1\ncheckbox_buildonly|1\ncheckbox_admins|0\ncheckbox_ignore|0\n"),
          gpk(3, 32, M.x, M.y), dlgAt("magplant", M, "magitem|2\n"), dlgAt("magplant", M, "buttonClicked|additems\n"), NOOP, "action|quit\n"], 17000);
        await session(st1(G), 2500);
        const gm = await session([...joinW(G, WM), gpk(3, 32, M.x, M.y), dlgAt("magplant", M, "buttonClicked|getremote\n"),
          gpk(3, 5640, B.x, B.y), gpk(3, 32, M.x, M.y), dlgAt("magplant", M, "buttonClicked|retrieve\n"), NOOP, "action|quit\n"], 15000);
        check("a Builder's Lock builder is offered the Magplant remote", /add_button\|getremote\|/.test(gm.join("\n")), gm.join(" ").replace(/\s+/g, " ").slice(-300));
        check("the builder gets the remote", variantCalls(gm.raw).some(c => c[0] === "OnPlanterActivated" && c[1] === 2));
        check("the builder builds with the remote", Boolean(await waitUntil(async () => (await tilesOf(conn, WM))[B.y * 100 + B.x]?.fg === 2)));
        check("the builder can't take the machine's items", (await invOf(conn, G, 2)) === 0);
      }

      /* Roulette Wheel: no new number while it spins; Slot Machine answers */
      for (const n of [O, G]) await warmUp(n, WR);
      {
        const { x, y, dx } = await doorOf(conn, WR), L = { x: x - 2 * dx, y }, R = { x: x + 2 * dx, y }, SM = { x: x + 3 * dx, y };
        await session(st1(O), 2500);
        const ow = await session([...joinW(O, WR), gpk(3, 242, L.x, L.y), gpk(3, 758, R.x, R.y), gpk(3, 756, SM.x, SM.y),
          gpk(3, 32, R.x, R.y), dlgAt("interaction_edit", R, "checkbox_public|1\n"), gpk(3, 32, SM.x, SM.y), dlgAt("interaction_edit", SM, "checkbox_public|1\n"), NOOP, "action|quit\n"], 16000);
        check("the Slot Machine can be set public", (await tilesOf(conn, WR))[SM.y * 100 + SM.x]?.flags & 0x80, ow.join(" ").replace(/\s+/g, " ").slice(-200));
        await session(st1(G), 2500);
        const spins = await session([...joinW(G, WR), gpk(3, 18, R.x, R.y), gpk(3, 18, R.x, R.y), NOOP, gpk(3, 18, R.x, R.y), NOOP, NOOP,
          gpk(3, 18, SM.x, SM.y), NOOP, NOOP, "action|quit\n"], 18000);
        check("a punch while the wheel spins throws no new number", consoleLines(spins, /spun the wheel/).length === 2, String(consoleLines(spins, /spun the wheel/).length));
        check("the Slot Machine spins and answers", consoleLines(spins, /pulled the slot machine and/).length === 1);
      }

      /* Change of Address: two worlds with the owner's World Lock swap names */
      await warmUp(C, WA);
      await session(st1(C), 2500);
      await session([...joinW(C, WB), NOOP, "action|quit\n"], 7000);
      {
        const db = await doorOf(conn, WB), da = await doorOf(conn, WA);
        const LB = { x: db.x - 2 * db.dx, y: db.y }, LA = { x: da.x - 2 * da.dx, y: da.y }, MA = { x: da.x + 2 * da.dx, y: da.y };
        await session(st1(C), 2500);
        await session([...joinW(C, WB), gpk(3, 242, LB.x, LB.y), NOOP, "action|quit\n"], 8000);
        await session(st1(C), 2500);
        const coa = await session([...joinW(C, WA), gpk(3, 242, LA.x, LA.y), gpk(3, 2, MA.x, MA.y), gpk(3, 2580, MA.x, MA.y),
          `action|dialog_return\ndialog_name|change_address\nfrom|${WA}\nworld|${WB.toLowerCase()}\n`,
          `action|dialog_return\ndialog_name|change_address\nfrom|${WA}\nworld|${WB}\nconfirm|1\n`, NOOP, NOOP, "action|quit\n"], 18000);
        const ct = coa.join("\n");
        check("Change of Address asks for the other world, then to confirm", /end_dialog\|change_address\|Cancel\|Next/.test(ct) && /Swap names!/.test(ct), ct.replace(/\s+/g, " ").slice(-300));
        const moved = await waitUntil(async () => (await tilesOf(conn, WB))[MA.y * 100 + MA.x]?.fg === 2);
        check("the two worlds swapped names", Boolean(moved) && (await tilesOf(conn, WA))[MA.y * 100 + MA.x]?.fg !== 2);
        const [[uid]] = await conn.query("SELECT uid FROM peer WHERE growid=?", [C]);
        const [owners] = await conn.query("SELECT owner FROM world WHERE name IN (?,?)", [WA, WB]);
        check("both worlds stay the owner's", owners.length === 2 && owners.every(r => r.owner === uid.uid));
        check("Change of Address is used up", (await invOf(conn, C, 2580)) === 0);
      }
    } finally {
      for (const n of [P, S, O, G, C]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W1, WV, WM, WR, WA, WB], [P, S, O, G, C]);
    }
  }

  if (runStage(59)) {
    console.log("\n59. Stage: a damaged block heals after its hit_reset; quick slash commands never trip the spam guard");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "Heal" + tag, W = "HEAL" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[P, 2, 5]]);
      await warmUp(P, W);
      const { x, y, dx } = await doorOf(conn, W), T = { x: x + 2 * dx, y };
      await session(st1(P), 2500);
      await session([...joinW(P, W), gpk(3, 2, T.x, T.y), gpk(3, 18, T.x, T.y), gpk(3, 18, T.x, T.y),
        ...Array(7).fill(NOOP), gpk(3, 18, T.x, T.y), NOOP, "action|quit\n"], 22000);
      check("two hits, a pause, one more hit: Dirt is still there", (await waitUntil(async () => (await tilesOf(conn, W))[T.y * 100 + T.x]?.fg === 2 ? true : null, 8000)) === true);
      await session(st1(P), 2500);
      await session([...joinW(P, W), gpk(3, 18, T.x, T.y), gpk(3, 18, T.x, T.y), gpk(3, 18, T.x, T.y), NOOP, "action|quit\n"], 12000);
      check("three hits in a row still break Dirt", (await waitUntil(async () => (await tilesOf(conn, W))[T.y * 100 + T.x]?.fg === 0 ? true : null, 8000)) === true);

      /* Quick slash commands are not chat: they never trip the spam guard; quick chat still does */
      await session(st1(P), 2500);
      const quick = await childSession([...joinW(P, W), NOOP, NOOP, ...Array(6).fill("action|input\n|text|/time\n"),
        ...Array(6).fill(`action|input\n|text|hi ${tag}\n`), NOOP, "action|quit\n"], 16000, 0, 600);
      const qt = quick.join("\n");
      const spam = (qt.match(/Spam detected/g) ?? []).length;
      check("six quick commands all run without a spam warning", (qt.match(/Growtopia Time/g) ?? []).length === 6, `${(qt.match(/Growtopia Time/g) ?? []).length} ${qt.replace(/\s+/g, " ").slice(-300)}`);
      check("quick chat lines still trip the spam guard", spam >= 1 && qt.indexOf("Spam detected") > qt.lastIndexOf("Growtopia Time"));
    } finally { await cleanup(conn, tag, [W], [P]); }
  }

  if (runStage(60)) {
    console.log("\n60. Stage: hair colour, staff skins, 1-Year Subscription, /bc /cb prices, Main Door rules, vending paid with Diamond Locks, Display Block window, consumables");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const S = "Mod" + tag, O = "Seller" + tag, B = "Buyer" + tag, P = "Sub" + tag;
    const WD = "MD" + T, WV = "MV" + T, WP = "MP" + T;
    const say = (text) => `action|input\n|text|${text}\n`;
    const states = (run) => run.raw.filter((b) => b.length >= 56 && b.readUInt32LE(0) === 4 && b[4] === 0x14);
    const calls = (run, name) => variantCalls(run.raw).filter((c) => c[0] === name);
    try {
      await grant(conn, tag, [[S, 6, 1], [P, 8188, 1], [P, 5706, 1], [P, 1136, 1], [P, 1488, 1], [O, 242, 1], [O, 2978, 1], [O, 2946, 1], [O, 2, 10], [B, 1796, 2]]);

      /* Hair colour and skins: undyed hair is white; staff unlock every skin, players only theirs */
      await warmUp(P, WP);
      await session(st1(P), 2500);
      const plain = await session([...joinW(P, WP), NOOP, "action|quit\n"], 8000);
      check("undyed hair goes out white (0xFFFFFFFF)", states(plain).length > 0 && states(plain).every((b) => b.readUInt32LE(48) === 0xffffffff), states(plain).map((b) => b.readUInt32LE(48).toString(16)).join(","));
      check("a player gets no translucent or role skins", calls(plain, "OnPaw2018SkinColor1Changed").some((c) => c[1] === 0) && calls(plain, "OnSetRoleSkinsAndTitles").some((c) => c[1] === "000000"));
      await session(st1(S, "ADMIN"), 2500);
      const staff = await session([...joinW(S, WD), NOOP, "action|quit\n"], 8000);
      check("staff get every skin (Super Supporter, translucent, role skins)",
        calls(staff, "OnPaw2018SkinColor1Changed").some((c) => c[1] === 1) && calls(staff, "OnPaw2018SkinColor2Changed").some((c) => c[1] === 1) &&
        calls(staff, "OnSetRoleSkinsAndTitles").some((c) => c[1] === "111111") && calls(staff, "OnSetBux").some((c) => Array.isArray(c[4]) && c[4][1] === 1),
        JSON.stringify(calls(staff, "OnSetBux").slice(-1)));

      /* 1-Year Subscription Token used on yourself: daily Gems and a World Lock, Super Supporter /bc price */
      const { x: px, y: py } = await doorOf(conn, WP);
      await session(st1(P), 2500);
      const sub = await session([...joinW(P, WP), gpk(3, 8188, px, py), NOOP, say(`/bc hello ${tag}`), say("/cb 1000 nope"), NOOP, "action|quit\n"], 14000);
      const st = sub.join("\n");
      const [[row]] = await conn.query("SELECT sub_until, gems FROM peer WHERE growid=?", [P]);
      check("the token starts a year of subscription", /1-Year Subscription is active/.test(st) && Number(row.sub_until) > Date.now() / 1000 + 360 * 86400, st.replace(/\s+/g, " ").slice(-300));
      check("the token is used up, today's World Lock is given", (await invOf(conn, P, 8188)) === 0 && (await invOf(conn, P, 242)) >= 1);
      check("/bc costs a subscriber 6,000 of the 9,600 daily Gems", new RegExp(`\\[SB\\][^\\n]*hello ${tag}`).test(st) && Number(row.gems) === 3600, String(row.gems));
      check("/cb asks for at least 1001 players", /at least `\$1001``/.test(st));

      /* Main Door: one per world; staff break it; a door-less world is closed to players */
      const d = await doorOf(conn, WD), spot = { x: d.x + 2 * d.dx, y: d.y };
      await session(st1(S, "ADMIN"), 2500);
      const md = await session([...joinW(S, WD), gpk(3, 6, spot.x, spot.y), gpk(3, 18, d.x, d.y), gpk(3, 18, d.x, d.y), gpk(3, 18, d.x, d.y), NOOP, "action|quit\n"], 14000);
      check("a second Main Door is refused", /already has a Main Door/.test(md.join("\n")) && (await tilesOf(conn, WD))[spot.y * 100 + spot.x]?.fg !== 6);
      check("staff break the Main Door", Boolean(await waitUntil(async () => (await tilesOf(conn, WD))[d.y * 100 + d.x]?.fg === 0, 10000)));
      await session(st1(B), 2500);
      const shut = await session([...joinW(B, WD), NOOP, "action|quit\n"], 7000);
      check("a world without a Main Door is closed to players", /It has no Main Door/.test(shut.join("\n")), shut.join(" ").replace(/\s+/g, " ").slice(-200));

      /* Vending over 200 WL: paid with Diamond Locks, the change comes back; Display Block window */
      for (const n of [O, B]) await warmUp(n, WV);
      const v = await doorOf(conn, WV), L = { x: v.x - 2 * v.dx, y: v.y }, V = { x: v.x + 2 * v.dx, y: v.y }, D = { x: v.x + 3 * v.dx, y: v.y };
      await session(st1(O), 2500);
      await session([...joinW(O, WV), gpk(3, 242, L.x, L.y), gpk(3, 2978, V.x, V.y), gpk(3, 2946, D.x, D.y), gpk(3, 2, D.x, D.y), gpk(3, 32, V.x, V.y),
        dlgAt("vending", V, "stockitem|2\n"), dlgAt("vending", V, "buttonClicked|updateprice\nsetprice|150\nchk_peritem|1\nchk_perlock|0\n"), NOOP, "action|quit\n"], 16000);
      await session(st1(B), 2500);
      const buy = await session([...joinW(B, WV), gpk(3, 32, V.x, V.y),
        dlgAt("vending", V, "expectprice|150\nexpectitem|2\nbuttonClicked|buy\nbuycount|1\n"),
        dlgAt("vending_confirm", V, "buycount|1\nexpectprice|150\nexpectitem|2\n"), gpk(3, 32, D.x, D.y), NOOP, "action|quit\n"], 15000);
      check("a 150 WL item is bought with Diamond Locks and the change comes back", (await invOf(conn, B, 2)) === 1 && (await invOf(conn, B, 1796)) === 0 && (await invOf(conn, B, 242)) === 50,
        JSON.stringify([await invOf(conn, B, 2), await invOf(conn, B, 1796), await invOf(conn, B, 242)]) + buy.join(" ").replace(/\s+/g, " ").slice(-200));
      const vupd = buy.raw.filter((b) => b.length >= 68 && b.readUInt32LE(0) === 4 && b[4] === 5 && b.readInt32LE(48) === V.x && b.readInt32LE(52) === V.y);
      check("the machine's takings lock lights up after the sale (tile flag 0x0200) and it keeps its filled frame (0x40: an item is set)", vupd.some((b) => (b[67] & 0x02) && (b[66] & 0x40)), vupd.map((b) => `${b[66]}/${b[67]}`).join(","));
      check("a visitor's wrench shows what is on display", /end_dialog\|display_block/.test(buy.join("\n")) && /is on display here/.test(buy.join("\n")) && !/pickup/.test(buy.join("\n")));
      await session(st1(O), 2500);
      const pick = await session([...joinW(O, WV), gpk(3, 32, D.x, D.y), dlgAt("display_block", D, "buttonClicked|pickup\n"), NOOP, "action|quit\n"], 10000);
      check("the keeper picks the item up from the Display Block window", /add_button\|pickup/.test(pick.join("\n")) && /picked up the/.test(pick.join("\n")));

      /* Consumables: a seed pack opens, a Mars Blast makes a Mars world, a potion works in someone else's locked world */
      const WM2 = "MARS" + T;
      await session(st1(P), 2500);
      const cons = await session([...joinW(P, WV), gpk(3, 5706, v.x, v.y), gpk(3, 1488, v.x, v.y), gpk(3, 1136, v.x, v.y),
        `action|dialog_return\ndialog_name|create_blast\nid|1136\nname|${WM2}\n`, NOOP, NOOP, "action|quit\n"], 14000);
      const ct = cons.join("\n");
      check("a Small Seed Pack opens into seeds", /You opened the `2Small Seed Pack``/.test(ct) && (await invOf(conn, P, 5706)) === 0, ct.replace(/\s+/g, " ").slice(-300));
      check("a potion used on yourself works in someone else's locked world", /GULP! You got smarter/.test(ct) && (await invOf(conn, P, 1488)) === 0);
      check("a Mars Blast makes a Mars world", (await tilesOf(conn, WM2)).some((b) => b.fg === 1132) && (await invOf(conn, P, 1136)) === 0);
      await conn.query("DELETE FROM world WHERE name=?", [WM2]);
    } finally {
      for (const n of [S, O, B, P]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [WD, WV, WP], [S, O, B, P]);
    }
  }

  if (runStage(61)) {
    console.log("\n61. Stage: Heart of Gaia and kin reach the client with their data, unsupported machines are refused, a trade offer made before the answer, staff never trip the spam guard, /resetworld");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const O = "Gaia" + tag, A = "Tra" + tag, B = "Trb" + tag, S = "Rst" + tag;
    const W = "HG" + T, WT = "TR" + T, WR = "RS" + T;
    const say = (text) => `action|input\n|text|${text}\n`;
    /* The client's reading of the world data: every extra the server writes in these worlds, with its exact length */
    const decodeW = (raw) => {
      const b = raw.find((v) => v.length > 85 && v.readUInt32LE(0) === 4 && v[4] === 4);
      if (!b) return { error: "no world data" };
      const tiles = []; let at = 85 + b.readUInt16LE(66);
      try {
        for (let i = 0; i < 6000; i++) {
          const fg = b.readUInt16LE(at), flags = b[at + 6]; at += 8;
          if (flags & 2) at += 2;
          const tile = { fg, flags };
          if (flags & 1) {
            const extra = b[at++]; tile.extra = extra;
            if (extra === 1) at += 2 + b.readUInt16LE(at) + 1;
            else if (extra === 3) at += 9 + 4 * b.readUInt32LE(at + 5);
            else if (extra === 0x45 || extra === 0x46) at += 12;
            else if (extra === 0x42) at += 1;
            else if (extra === 0x47) { tile.capacity = b.readUInt32LE(at + 22); at += 26; }
            else return { error: `unexpected extra ${extra} for ${fg}` };
          }
          tiles.push(tile);
        }
        return { tiles, rest: b.length - at };
      } catch { return { error: "truncated or shifted world data" }; }
    };
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 6950, 1], [O, 6952, 1], [O, 6954, 1], [O, 6016, 1], [O, 16, 1], [A, 242, 3], [B, 10, 20], [S, 242, 1]]);

      /* Heart of Gaia, Tesseract Manipulator, Techno-Organic Engine: placed, and the world still loads tile for tile */
      await warmUp(O, W);
      const { x, y, dx } = await doorOf(conn, W);
      const L = { x: x - 2 * dx, y }, H = { x: x + 2 * dx, y }, M = { x: x + 3 * dx, y }, E = { x: x + 2 * dx, y: y - 1 }, G = { x: x + 3 * dx, y: y - 1 }, Z = { x: x + dx, y: y - 1 };
      await session(st1(O), 2500);
      const placed = await session([...joinW(O, W), gpk(3, 242, L.x, L.y), gpk(3, 6950, H.x, H.y), gpk(3, 6952, M.x, M.y), gpk(3, 6954, E.x, E.y),
        gpk(3, 6016, G.x, G.y), gpk(3, 16, Z.x, Z.y), NOOP, "action|quit\n"], 16000);
      check("a GrowScan 9000 can be placed", !/can't be placed/.test(placed.join("\n")) && (await tilesOf(conn, W))[G.y * 100 + G.x]?.fg === 6016);
      await session(st1(O), 2500);
      const back = await session([...joinW(O, W), NOOP, gpk(3, 32, G.x, G.y), NOOP,
        `action|dialog_return\ndialog_name|growscan\ntilex|${G.x}\ntiley|${G.y}\nmode|\nfilter|\npage|0\nquery|\nbuttonClicked|scan_blocks\n`, NOOP,
        `action|dialog_return\ndialog_name|growscan\ntilex|${G.x}\ntiley|${G.y}\nmode|blocks\nfilter|\npage|0\nquery|\nsearch|Heart\nbuttonClicked|do_search\n`, NOOP,
        `action|dialog_return\ndialog_name|growscan\ntilex|${G.x}\ntiley|${G.y}\nmode|blocks\nfilter|\npage|0\nquery|Heart\nsearch|Heart\nbuttonClicked|goto_6950\n`, NOOP, "action|quit\n"], 12000);
      const dw = decodeW(back.raw);
      const scan = back.join("\n");
      check("the GrowScan 9000 goes out with its 1-byte data (extra 0x42) and the world loads in step", dw.tiles?.[G.y * 100 + G.x]?.extra === 0x42 && dw.tiles?.length === 6000, dw.error ?? JSON.stringify(dw.tiles?.[G.y * 100 + G.x]));
      check("wrenching the GrowScan 9000 opens World Blocks / Floating Items", /end_dialog\|growscan/.test(scan) && /scan_blocks/.test(scan) && /scan_items/.test(scan));
      check("World Blocks counts the world and lists its blocks (search finds the Heart of Gaia)", /This world is made of `w\d+`` blocks/.test(scan) && /add_button_with_icon\|goto_6950\|/.test(scan), scan.replace(/\s+/g, " ").slice(-300));
      check("picking a listed block takes you to it", variantCalls(back.raw).some(c => c[0] === "OnSetPos" && c[1]?.[0] === H.x * 32 && c[1]?.[1] === H.y * 32), JSON.stringify(variantCalls(back.raw).filter(c => c[0] === "OnSetPos")));
      check("Heart of Gaia goes out with its 12-byte data (extra 0x46)", dw.tiles?.[H.y * 100 + H.x]?.fg === 6950 && dw.tiles?.[H.y * 100 + H.x]?.extra === 0x46, dw.error ?? JSON.stringify(dw.tiles?.[H.y * 100 + H.x]));
      check("Tesseract Manipulator (0x45) and Techno-Organic Engine (0x47) carry theirs", dw.tiles?.[M.y * 100 + M.x]?.extra === 0x45 && dw.tiles?.[E.y * 100 + E.x]?.extra === 0x47, dw.error ?? "");
      check("every tile after them is read in step (the sentinel and all 6000 tiles)", dw.tiles?.length === 6000 && dw.tiles[Z.y * 100 + Z.x]?.fg === 16 && dw.rest >= 12, dw.error ?? "");

      /* Trade: the requester's window opens at once and what they put in waits for the answer */
      for (const n of [A, B]) await warmUp(n, WT);
      for (const n of [A, B]) await session(st1(n), 2500);
      const bRun = childSession([...joinW(B, WT), NOOP, NOOP, NOOP, NOOP, NOOP, NOOP, say(`/trade ${A}`), NOOP, NOOP, "action|trade_cancel\n", "action|quit\n"], 26000);
      const aRun = childSession([...joinW(A, WT), say(`/trade ${B}`), "action|mod_trade\nitemID|242\n", "action|dialog_return\ndialog_name|trade_item\nitemID|242\ncount|2\n",
        NOOP, NOOP, NOOP, NOOP, "action|quit\n"], 22000, 3000);
      const [bSeen, aSeen] = await Promise.all([bRun, aRun]);
      const at = aSeen.join("\n"), bt = bSeen.join("\n");
      check("the requester fills their side before the other player answers", /add_slot\|242\|2/.test(at) && !/You'd be sorry/.test(at), at.replace(/\s+/g, " ").slice(-300));
      check("the offer is still there when the other player joins the trade", /add_slot\|242\|2/.test(bt), bt.replace(/\s+/g, " ").slice(-300));

      /* Staff never trip the chat spam guard */
      await warmUp(S, WR);
      await session(st1(S, "ADMIN"), 2500);
      const quick = await childSession([...joinW(S, WR), NOOP, ...Array(7).fill(`action|input\n|text|hey ${tag}\n`), NOOP, "action|quit\n"], 16000, 0, 500);
      check("staff can chat quickly without the spam guard", !/Spam detected/.test(quick.join("\n")), quick.join(" ").replace(/\s+/g, " ").slice(-200));

      /* /resetworld: backed up, then a brand-new world with no owner */
      const r = await doorOf(conn, WR);
      await session(st1(S, "ADMIN"), 2500);
      await session([...joinW(S, WR), gpk(3, 242, r.x - 2 * r.dx, r.y), NOOP, "action|quit\n"], 9000);
      const owned = await waitUntil(async () => { const [[w]] = await conn.query("SELECT owner FROM world WHERE name=?", [WR]); return Number(w?.owner) > 0 ? Number(w.owner) : null; }, 10000);
      await session(st1(S, "ADMIN"), 2500);
      const reset = await session([...joinW(S, WR), say("/resetworld"), `action|dialog_return\ndialog_name|reset_world\nworld|${WR}\nconfirm|${WR.toLowerCase()}\n`, NOOP, NOOP, "action|quit\n"], 14000);
      const rt = reset.join("\n");
      const [[copy]] = await conn.query("SELECT owner FROM world_backup WHERE name=? AND backup_reason='resetworld' ORDER BY backup_at DESC LIMIT 1", [WR]);
      const [[fresh]] = await conn.query("SELECT owner FROM world WHERE name=?", [WR]);
      check("/resetworld asks for the world name first", /end_dialog\|reset_world/.test(rt));
      check("/resetworld keeps a full copy and makes a brand-new world without an owner", Boolean(owned) && Number(copy?.owner) === owned && fresh && Number(fresh.owner) === 0 && /is reset``/.test(rt),
        JSON.stringify({ owned, copy, fresh }) + rt.replace(/\s+/g, " ").slice(-200));
      check("the new world was generated with a Main Door", (await tilesOf(conn, WR)).some((t) => t.fg === 6));
    } finally {
      await conn.query("DELETE FROM world_backup WHERE name=?", [WR]);
      for (const n of [O, A, B, S]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W, WT, WR], [O, A, B, S]);
    }
  }

  if (runStage(62)) {
    console.log("\n62. Stage: consumable mods (wands, throwables, food), the curse keeps you in HELL, the Grow Pass track");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const O = "Wiz" + tag, V = "Vic" + tag, G = "Gp" + tag;
    const W = "WZ" + T, W2 = "WY" + T, WG = "GP" + T;
    const say = (text) => `action|input\n|text|${text}\n`;
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 274, 1], [O, 278, 1], [O, 196, 1], [O, 528, 1], [O, 752, 1], [O, 782, 1]]);
      for (const n of [O, V]) await warmUp(n, W);
      await warmUp(V, W2);
      await warmUp(G, WG);
      const { x, y, dx } = await doorOf(conn, W);

      /* Wands on a player: Freeze Wand, then the owner's Curse Wand sends them to HELL, and no other world lets them in */
      for (const n of [O, V]) await session(st1(n), 2500);
      const vRun = childSession([...joinW(V, W), movePk((x + dx) * 32, y * 32), NOOP, NOOP, NOOP, NOOP, NOOP, NOOP, NOOP,
        `action|join_request\nname|${W2}\ninvitedWorld|0\n`, NOOP, NOOP, "action|quit\n"], 32000);
      const oRun = childSession([...joinW(O, W), gpk(3, 242, x - 2 * dx, y), gpk(3, 274, x + dx, y), NOOP, gpk(3, 278, x + dx, y), NOOP, NOOP, "action|quit\n"], 24000, 4000);
      const [vSeen, oSeen] = await Promise.all([vRun, oRun]);
      const vt = vSeen.join("\n");
      check("the Freeze Wand freezes the player it hits", /Frozen`` mod added/.test(vt), vt.replace(/\s+/g, " ").slice(-300));
      check("the owner's Curse Wand sends them to HELL", /Cursed`` mod added/.test(vt) && /World `wHELL``/.test(vt), vt.replace(/\s+/g, " ").slice(-300));
      check("a cursed player can't enter another world", /You're cursed!/.test(vt));
      check("both wands are used up", (await invOf(conn, O, 274)) === 0 && (await invOf(conn, O, 278)) === 0, oSeen.join(" ").replace(/\s+/g, " ").slice(-200));

      /* On yourself: Blueberry (blue skin), Lucky Clover, a coin flip, then the Antidote washes the blue off */
      await session(st1(O), 2500);
      const self = await session([...joinW(O, W), gpk(3, 196, x, y), gpk(3, 528, x, y), gpk(3, 752, x, y), gpk(3, 782, x, y), NOOP, "action|quit\n"], 14000);
      const st = self.join("\n");
      check("a Blueberry stains you blue", /Feeling Blue`` mod added/.test(st) && variantCalls(self.raw).some((c) => c[0] === "OnSetClothing" && (Number(c[4]) >>> 0) === 0xe66e3cff), st.replace(/\s+/g, " ").slice(-300));
      check("a Lucky Clover makes you lucky", /Lucky`` mod added/.test(st));
      check("the Flipping Coin lands for the whole world", /flips a coin\.\.\. `5(Heads|Tails)``/.test(st));
      check("the Antidote washes the blue off (not the luck)", /Feeling Blue`` mod removed/.test(st) && !/Lucky`` mod removed/.test(st));
      const [[saved]] = await conn.query("SELECT mods FROM peer WHERE growid=?", [O]);
      check("mods are saved with the player (a relog doesn't end them)", saved?.mods && Buffer.from(saved.mods).length >= 13 && Buffer.from(saved.mods).readUInt32LE(0) === 0x31444f4d);

      /* Grow Pass (the real track): points open tiers; a free reward is claimed, the Royal one needs the Royal Grow Pass */
      const now = new Date(), season = now.getUTCFullYear() * 100 + now.getUTCMonth() + 1;
      await conn.query("UPDATE peer SET pass_points=1200, pass_season=?, pass_free=0, pass_royal=0, royal_until=0 WHERE growid=?", [season, G]);
      const seedsBefore = await invOf(conn, G, 5706);
      await session(st1(G), 2500);
      const gp = await session([...joinW(G, WG), say("/growpass"), "action|dialog_return\ndialog_name|grow_pass\nbuttonClicked|free_1\n",
        "action|dialog_return\ndialog_name|grow_pass\nbuttonClicked|royal_1\n", "action|dialog_return\ndialog_name|grow_pass\nbuttonClicked|free_8\n", NOOP, "action|quit\n"], 14000);
      const gt = gp.join("\n");
      const [[after]] = await conn.query("SELECT pass_free FROM peer WHERE growid=?", [G]);
      check("/growpass opens the season's track (1,200 points, next reward at 1,300)", /end_dialog\|grow_pass/.test(gt) && /`w1200`` Grow Pass Points; the next reward opens at `w1300``/.test(gt), gt.replace(/\s+/g, " ").slice(-300));
      check("claiming tier 1's free reward gives 20 Small Seed Packs once", (await invOf(conn, G, 5706)) - seedsBefore === 20 && Number(after.pass_free) === 1, JSON.stringify({ seedsBefore, after }));
      check("the Royal reward needs an active Royal Grow Pass; a tier above the points can't be claimed", /need an active Royal Grow Pass/.test(gt) && /needs 1300 Grow Pass Points/.test(gt));
    } finally {
      for (const n of [O, V, G]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await conn.query("DELETE FROM world WHERE name='HELL'");
      await cleanup(conn, tag, [W, W2, WG], [O, V, G]);
    }
  }

  if (runStage(63)) {
    console.log("\n63. Stage: the wrench menu, emotes and /help, Stone Spear, Sack O' Joy, achievements, the Legendary Wizard, /find for hidden items, staff tools on a player");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const A = "Wr" + tag, B = "Wb" + tag, S = "Ws" + tag;
    const W = "WM" + T, W2 = "WN" + T;
    const say = (text) => `action|input\n|text|${text}\n`;
    const pop = (button, netid = 1) => `action|dialog_return\ndialog_name|popup\nnetID|${netid}\nbuttonClicked|${button}\n`;
    const objectsOf = async (W) => {
      const [[r]] = await conn.query("SELECT objects FROM world WHERE name=?", [W]);
      const o = r?.objects ? Buffer.from(r.objects) : Buffer.alloc(0), out = [];
      if (o.length < 12) return out;
      for (let i = 0, at = 12; i < o.readUInt32LE(8) && at + 16 <= o.length; i++, at += 16) out.push({ id: o.readInt16LE(at), count: o.readInt16LE(at + 10) });
      return out;
    };
    try {
      await grant(conn, tag, [[A, 242, 2], [A, 4126, 1], [A, 240, 1], [A, 1790, 1], [A, 442, 200]]);
      await warmUp(A, W);
      await conn.query("UPDATE peer SET level=40, gems=100 WHERE growid=?", [A]);
      const { x, y, dx } = await doorOf(conn, W);
      const E = { x: x + 2 * dx, y };

      /* Emotes, /help, /status, Stone Spear, Sack O' Joy, the lock achievements */
      await session(st1(A), 2500);
      const a1 = await session([...joinW(A, W), gpk(3, 242, x - 2 * dx, y), NOOP, say("/cry"), say("/wave"), say("/help"), say("/status"),
        gpk(10, 4126, 0, 0), gpk(10, 240, 0, 0),
        ...[1, 0, 1, 0, 1, 0].map((i) => movePk((x + i * dx) * 32, y * 32)), NOOP, "action|quit\n"], 34000, 900);
      const t1 = a1.join("\n"), c1 = variantCalls(a1.raw);
      check("/cry puts on the crying face (the :'( talk bubble)", c1.some((c) => c[0] === "OnTalkBubble" && c[2] === ":'("), JSON.stringify(c1.filter((c) => c[0] === "OnTalkBubble").slice(-3)));
      check("/wave plays the emote", c1.some((c) => c[0] === "OnAction" && c[1] === "/wave"));
      const help = t1.split("\n").find((l) => l.includes("Commands:")) ?? "";
      check("/help lists bare command names (no {...} hints) with /cry and /ignore", help.length > 0 && !help.includes("{") && help.includes("/cry") && help.includes("/ignore") && !help.includes("/march"), help.slice(0, 300));
      check("/status tells the world and the backpack", /Current world: `w/.test(t1) && /backpack slots/.test(t1));
      check("locking a world earns Mine, All Mine and This Land Is My Land", /Achievement earned: `wMine, All Mine``/.test(t1) && /Achievement earned: `wThis Land Is My Land``/.test(t1), t1.replace(/\s+/g, " ").slice(-300));
      check("the Stone Spear throws (punch effect 53) and adds Throwing Spear", a1.raw.some((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14 && b[5] === 53) && /Throwing Spear`` mod added/.test(t1));
      check("the Sack O' Joy adds Cheerful Giver", /Cheerful Giver`` mod added/.test(t1));
      const [[g1]] = await conn.query("SELECT gems FROM peer WHERE growid=?", [A]);
      const gemsOnFloor = (await objectsOf(W)).filter((o) => o.id === 112).reduce((n, o) => n + o.count, 0);
      check("walking with the Sack O' Joy scatters your own gems", Number(g1.gems) < 100 && gemsOnFloor === 100 - Number(g1.gems), JSON.stringify({ gems: g1.gems, gemsOnFloor }));

      /* The own wrench menu's windows */
      await session(st1(A), 2500);
      const a2 = await session([...joinW(A, W), "action|wrench\n|netid|1\n",
        pop("set_online_status"), "action|dialog_return\ndialog_name|set_online_status\ncheckbox_status_online|0\ncheckbox_status_busy|1\ncheckbox_status_away|0\n",
        pop("notebook_edit"), "action|dialog_return\ndialog_name|notebook\nnotes|remember the milk\n",
        pop("wardrobe_customization"), "action|dialog_return\ndialog_name|wardrobe\nbuttonClicked|save_0\n",
        pop("open_worldlock_storage"), "action|dialog_return\ndialog_name|wl_bank\namount|1\nbuttonClicked|deposit\n",
        pop("alist"), pop("my_worlds"), "action|dialog_return\ndialog_name|worlds_list\nbuttonClicked|myWorldsUiTab_1\n",
        "action|dialog_return\ndialog_name|worlds_list\nbuttonClicked|myWorldsUiTab_2\n", "action|dialog_return\ndialog_name|worlds_list\nbuttonClicked|fav_add\n",
        pop("marvelous_missions"), pop("trade_scan"), pop("emojis"), pop("seed_diary_customization"),
        pop("open_personlize_profile"), "action|dialog_return\ndialog_name|personalize_profile\nshow_level|1\nshow_achievements|1\nshow_account_age|0\nshow_guild|1\nshow_world|1\n",
        pop("pets"), pop("renew_pvp_license"), pop("wrench_customization"), pop("goals"), pop("bonus"), NOOP, "action|quit\n"], 60000, 900);
      const t2 = a2.join("\n");
      check("the own wrench menu counts achievements and time played", /\(\d+\/176\)/.test(t2) && /Total time played is `w[\d.]+`` hours/.test(t2), t2.replace(/\s+/g, " ").slice(0, 300));
      check("Set Online Status has the three choices and saves Busy", ["online", "busy", "away"].every((k) => t2.includes(`add_checkbox|checkbox_status_${k}|`)) && /Your status is now `6Busy``/.test(t2));
      check("the Notebook, the Wardrobe and the Personalize window save", /Notebook saved/.test(t2) && /Outfit 1 saved/.test(t2) && /Your profile is saved/.test(t2));
      const [[bank]] = await conn.query("SELECT COUNT(*) AS n FROM wl_bank_moves WHERE growid=?", [A]);
      /* One lock wallet (stage 92): the backpack IS the website balance, so the window only explains it and moves nothing */
      check("the World Lock Wallet window explains the one wallet and a deposit click moves nothing",
        /World Lock Wallet/.test(t2) && /the same in the game and on the website/.test(t2) && !/Deposited/.test(t2) && Number(bank.n) === 0, JSON.stringify(bank));
      check("Achievements, My Worlds, Marvelous Missions, Trade-Scan, Growmojis and the Seed Diary open",
        /end_dialog\|achievements/.test(t2) && new RegExp(`add_button\\|go_${W}\\|`).test(t2) && /Finding the Swamp Monster/.test(t2) &&
        /end_dialog\|trade_scan/.test(t2) && /\(wl\)/.test(t2) && /end_dialog\|seed_diary/.test(t2), t2.replace(/\s+/g, " ").slice(-300));
      const [[fav]] = await conn.query("SELECT fav_worlds FROM peer WHERE growid=?", [A]);
      check("My Worlds has the Locked Worlds, Home World and Favorite Worlds tabs; the world you are in becomes a favorite",
        /add_label\|big\|Home World\|/.test(t2) && /add_label\|big\|Favorite Worlds\|/.test(t2) && t2.includes(`add_button|fav_remove|Remove from Favorites: \`w${W}\`\`|`) &&
        String(fav?.fav_worlds ?? "").split("\n").includes(W), JSON.stringify(fav));
      check("Battle Pets, the Card Battle License, Wrench Customization, Goals and the Grow Pass tile answer",
        /end_dialog\|battle_pets/.test(t2) && /end_dialog\|card_battle_license/.test(t2) && /end_dialog\|wrench_customization/.test(t2) && /end_dialog\|phone_lifegoals|Life Goals/.test(t2) && /end_dialog\|grow_pass/.test(t2));

      /* The Legendary Wizard: Level 40 owner, a quest begins, Sand is delivered */
      await session(st1(A), 2500);
      const a3 = await session([...joinW(A, W), gpk(3, 1790, E.x, E.y), NOOP, gpk(3, 32, E.x, E.y),
        dlgAt("legendary_wizard", E, "buttonClicked|quest_0\n"), dlgAt("legendary_wizard", E, "quest|0\nbuttonClicked|start\n"),
        gpk(3, 32, E.x, E.y), dlgAt("legendary_wizard", E, "buttonClicked|deliver\n"), NOOP, "action|quit\n"], 24000, 1000);
      const t3 = a3.join("\n");
      check("the Legendary Wizard offers the nine quests", /end_dialog\|legendary_wizard/.test(t3) && /quest_0\|`wQuest For Honor``/.test(t3) && /quest_8\|`wQuest Of The Mech``/.test(t3), t3.replace(/\s+/g, " ").slice(-300));
      check("a quest begins and the first step takes Sand", /So it begins!/.test(t3) && /Deliver 2,000 `wSand``/.test(t3) && (await invOf(conn, A, 442)) === 0 && /Delivered: `w200``\/`w2,000``/.test(t3), t3.replace(/\s+/g, " ").slice(-300));

      /* "This item can't be destroyed - smashing it will return it to your backpack" (20 hits) */
      await session(st1(A), 2500);
      await session([...joinW(A, W), ...Array(22).fill(gpk(3, 18, E.x, E.y)), NOOP, "action|quit\n"], 16000, 400);
      const wizTile = (await tilesOf(conn, W))[E.y * 100 + E.x];
      check("smashing the Legendary Wizard returns him to the backpack", (await invOf(conn, A, 1790)) === 1 && wizTile?.fg !== 1790, JSON.stringify(wizTile));

      /* Staff on a player: View Inventory, Freeze, Ignore; /find lists hidden items (Heroman Cape) */
      await warmUp(B, W2);
      await warmUp(S, W2);
      for (const [n, r] of [[B, "PLAYER"], [S, "ADMIN"]]) await session(st1(n, r), 2500);
      const [bSeen, sSeen] = await Promise.all([
        childSession([...joinW(B, W2), ...Array(16).fill(NOOP), "action|quit\n"], 34000, 0, 1500),
        childSession([...joinW(S, W2), "action|wrench\n|netid|1\n", pop("view_inventory"), pop("show_clothes"), pop("freeze"), pop("ignore_player"),
          say("/find heroman"), say("/find ash blade"), say("/find no face"), say("/find deneme"), NOOP, "action|quit\n"], 30000, 3000, 1500),
      ]);
      const sT = sSeen.join("\n"), bT = bSeen.join("\n");
      check("staff see their tools on a player's wrench menu", /add_button\|view_inventory\|/.test(sT) && /add_button\|server_ban\|/.test(sT) && /add_button\|server_mute\|/.test(sT), sT.replace(/\s+/g, " ").slice(-300));
      check("View Inventory and View worn clothes open", /end_dialog\|view_inventory/.test(sT) && /end_dialog\|view_clothes/.test(sT));
      check("Freeze freezes the player", /Frozen`` mod added/.test(bT) && /is frozen for 5 minutes/.test(sT));
      check("Ignore Player ignores them", /You're now ignoring/.test(sT));
      const finds = sT.split("end_dialog|find_item").map((d) => [...d.matchAll(/searchableItemListButton_(\d+)_\|/g)].map((m) => Number(m[1])));
      check("/find matches words in any order without apostrophes or dashes, best match first", finds.some((f) => f[0] === 15276) && finds.some((f) => f[0] === 3774), JSON.stringify(finds.map((f) => f.slice(0, 3))));
      check("/find with no match shows no item buttons (no fixed extras)", /No item names match "deneme"/.test(sT) && !finds.some((f) => f.includes(8) && f.length <= 3), JSON.stringify(finds.map((f) => f.slice(0, 3))));
      check("/find finds hidden items such as the Heroman Cape", /searchableItemListButton_350_\|Heroman Cape\|/.test(sT) && /items? match(es)? "heroman"/.test(sT), sT.replace(/\s+/g, " ").slice(-300));
    } finally {
      for (const n of [A, B, S]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      for (const n of [A, B, S]) await conn.query("DELETE FROM wl_bank_moves WHERE growid=?", [n]);
      await cleanup(conn, tag, [W, W2], [A, B, S]);
    }
  }

  if (runStage(64)) {
    console.log("\n64. Stage: the Tesseract Manipulator breaks its target for gems, LEGENDARYMOUNTAIN and its orb, /droplog, loot boxes");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const M = "Mc" + tag, N = "Nq" + tag, S = "Ms" + tag, G = "Mg" + tag, K = "Mk" + tag;
    const W = "MT" + T;
    const say = (text) => `action|input\n|text|${text}\n`;
    try {
      await grant(conn, tag, [[M, 242, 1], [M, 6952, 1], [M, 2, 5], [M, 11036, 1], [M, 1790, 1], [M, 4296, 1], [M, 4316, 2], [M, 2204, 1], [M, 4654, 1], [M, 2286, 2]]);
      await warmUp(M, W);
      await conn.query("UPDATE peer SET gems=100, level=40 WHERE growid=?", [M]);
      const { x, y, dx } = await doorOf(conn, W);
      const Tm = { x: x - 3 * dx, y }, wiz = { x: x + 3 * dx, y };
      const dirt = [1, 2, 3].map((k) => ({ x: x + k * dx, y: y - 2 }));

      /* Tesseract Manipulator: target Dirt, add gems, it breaks them one by one */
      await session(st1(M), 2500);
      const m1 = await session([...joinW(M, W), gpk(3, 242, x - 2 * dx, y), gpk(3, 6952, Tm.x, Tm.y), ...dirt.map((d) => gpk(3, 2, d.x, d.y)), NOOP,
        gpk(3, 32, Tm.x, Tm.y), dlgAt("auto_machine", Tm, "target|2\nbuttonClicked|\n"), dlgAt("auto_machine", Tm, "gems|10\nbuttonClicked|add_gems\n"),
        ...Array(6).fill(NOOP), gpk(3, 11036, x, y), NOOP, say("/droplog"), gpk(0x12, 0, 0, 0), NOOP, "action|quit\n"], 32000, 1000);
      const t1 = m1.join("\n");
      const tiles = await tilesOf(conn, W);
      const left = dirt.filter((d) => tiles[d.y * 100 + d.x]?.fg === 2).length;
      const [[pm]] = await conn.query("SELECT gems FROM peer WHERE growid=?", [M]);
      check("wrenching the Tesseract Manipulator opens its window", /end_dialog\|auto_machine/.test(t1) && /add_item_picker\|target\|/.test(t1), t1.replace(/\s+/g, " ").slice(-300));
      check("fuelled and targeted, it breaks the Dirt by itself (a gem each)", left === 0 && Number(pm.gems) === 90, JSON.stringify({ left, gems: pm.gems }));
      check("the typing bubble (0x12) is never echoed back to the typist (it cancelled every other chat line on iOS)", !m1.raw.some((b) => b.length >= 12 && b.readUInt32LE(0) === 4 && b[4] === 0x12));
      check("a loot box gives one of its prizes", /You open the `wPegasus Chest`` and find/.test(t1) && (await invOf(conn, M, 11036)) === 0, t1.replace(/\s+/g, " ").slice(-300));

      /* Surgery on a Surg-E: the operating window, a tool used, giving up costs the robot */
      const SE = { x: x + 4 * dx, y };
      await session(st1(M), 2500);
      const op = await session([...joinW(M, W), gpk(3, 4296, SE.x, SE.y), NOOP, gpk(3, 32, SE.x, SE.y),
        "action|dialog_return\ndialog_name|surgery\nbuttonClicked|tool_4316\n", "action|dialog_return\ndialog_name|surgery\nbuttonClicked|giveup\n", NOOP,
        gpk(10, 2204, 0, 0), NOOP, ...[[15, 10], [50, 10], [85, 10], [15, 40], [50, 40], [85, 40]].map(([gx, gy]) => movePk(gx * 32, gy * 32)), NOOP, "action|quit\n"], 26000, 1000);
      const ot = op.join("\n");
      const rings = variantCalls(op.raw).filter((c) => c[0] === "OnParticleEffect" && Number(c[1]) === 114);
      check("wrenching a Surg-E opens the operating window with the tools", /end_dialog\|surgery\|/.test(ot) && /add_button_with_icon\|tool_4316\|/.test(ot) && /Pulse: /.test(ot), ot.replace(/\s+/g, " ").slice(-300));
      check("the Ultrasound is used up (diagnosis or a slip)", /Diagnosis: `w|You scanned the nurse|nothing wrong inside/.test(ot) && (await invOf(conn, M, 4316)) === 1);
      check("holding a Geiger Counter adds Geiger Counting", /Geiger Counting`` mod added/.test(ot));
      check("the Geiger Counter pings with rings (particle 114: 0 green, 1 yellow, 2 red), not with text", rings.length >= 1
        && rings.every((c) => [0, 1, 2].includes(Math.round(Number(c[4])))) && !variantCalls(op.raw).some((c) => /^On(TalkBubble|ConsoleMessage)$/.test(c[0]) && /\bbip\b/i.test(String(c[2] ?? c[1]))), JSON.stringify(rings.slice(0, 3)));
      check("giving up fails the surgery and the Surg-E is used up", /You couldn't save them!/.test(ot) && (await tilesOf(conn, W))[SE.y * 100 + SE.x]?.fg !== 4296);

      /* Standing still: the rings keep coming (a player who doesn't move sends no movement packets). One stop per
         grid point, 4 s each: some point is within 30 tiles of the source, and there one movement brings several rings. */
      await session(st1(M), 2500);
      const still = await session([...joinW(M, W), NOOP, ...[[15, 10], [50, 10], [85, 10], [15, 40], [50, 40], [85, 40]].flatMap(([gx, gy]) => [movePk(gx * 32, gy * 32), NOOP, NOOP, NOOP, NOOP]),
        "action|quit\n"], 45000, 1000);
      const perStop = {};
      for (const c of variantCalls(still.raw)) if (c[0] === "OnParticleEffect" && Number(c[1]) === 114 && Array.isArray(c[2])) perStop[c[2].join(",")] = (perStop[c[2].join(",")] ?? 0) + 1;
      check("standing still, the Geiger Counter keeps pinging (one movement, several rings)", Object.values(perStop).some((n) => n >= 3), JSON.stringify(perStop));

      /* The find, end to end: a developer asks where the source is (/geiger), stands on it and finds a radioactive item.
         A second player keeps the world loaded so the source (memory only) stays where it was. */
      await grant(conn, tag, [[G, 2204, 1]]);
      await warmUp(G, W); await warmUp(K, W);
      await session(st1(K), 2500); await session(st1(G, "DEVELOPER"), 2500);
      const keeper = childSession([...joinW(K, W), ...Array(36).fill(NOOP), "action|quit\n"], 60000, 0, 1000);
      await new Promise((r) => setTimeout(r, 5000));
      const ask = (await session([...joinW(G, W), gpk(10, 2204, 0, 0), NOOP, say("/geiger"), NOOP, "action|quit\n"], 12000, 1000)).join("\n");
      const src = ask.match(/Radioactive source in `w[^`]+``: `w(\d+), (\d+)``/);
      let findText = "";
      if (src) {
        const sx = Number(src[1]), sy = Number(src[2]);
        const tl = await tilesOf(conn, W);
        check("the radioactive source is somewhere a player can stand (an empty tile with ground under it)",
          (tl[sy * 100 + sx]?.fg ?? 0) === 0 && (tl[(sy + 1) * 100 + sx]?.fg ?? 0) !== 0, JSON.stringify({ sx, sy, at: tl[sy * 100 + sx], below: tl[(sy + 1) * 100 + sx] }));
        await session(st1(G, "DEVELOPER"), 2500);
        const fs = await session([...joinW(G, W), NOOP, movePk(sx * 32, sy * 32), ...Array(5).fill(NOOP), "action|quit\n"], 14000, 1000);
        findText = fs.join("\n");
        const greens = variantCalls(fs.raw).filter((c) => c[0] === "OnParticleEffect" && Number(c[1]) === 114 && Math.round(Number(c[4])) === 0);
        check("on top of the source the rings are green and come fast (several a second)", greens.length >= 4, JSON.stringify({ greens: greens.length }));
      } else check("the radioactive source is somewhere a player can stand (an empty tile with ground under it)", false, ask.replace(/\s+/g, " ").slice(-300));
      await keeper;
      check("standing on it finds a radioactive item: Irradiated, and the counter goes dead",
        /You found a radioactive item:/.test(findText) && /Irradiated`` mod added/.test(findText) && (await invOf(conn, G, 2286)) === 1 && (await invOf(conn, G, 2204)) === 0,
        findText.replace(/\s+/g, " ").slice(-300));

      /* Geiger Charger: the owner taps a Dead Geiger Counter in; one at a time; not done = not taken out, not broken */
      const GC = { x: x - 4 * dx, y };
      await session(st1(M), 2500);
      const gc = await session([...joinW(M, W), gpk(3, 4654, GC.x, GC.y), NOOP, gpk(3, 2286, GC.x, GC.y), NOOP, gpk(3, 2286, GC.x, GC.y), NOOP,
        gpk(3, 18, GC.x, GC.y), NOOP, gpk(3, 18, GC.x, GC.y), NOOP, "action|quit\n"], 16000, 1000);
      const gt = gc.join("\n");
      check("a Dead Geiger Counter tapped on a Geiger Charger starts charging", /The Geiger Counter starts charging/.test(gt) && (await invOf(conn, M, 2286)) === 1, gt.replace(/\s+/g, " ").slice(-300));
      check("the charger holds one at a time", /That charger is already in use!/.test(gt));
      check("a punch before it's done: \"That's not done charging!\" and the charger stays", /That's not done charging!/.test(gt) && (await tilesOf(conn, W))[GC.y * 100 + GC.x]?.fg === 4654);
      const gupd = gc.raw.filter((b) => b.length >= 68 && b.readUInt32LE(0) === 4 && b[4] === 0x05 && b.readInt32LE(48) === GC.x && b.readInt32LE(52) === GC.y);
      check("with a counter inside, the charger's tile is \"on\" (0x40: the client draws the counter and its blinking light), an hour to full",
        gupd.length > 0 && (gupd.at(-1)[66] & 0x40) !== 0, gupd.map((b) => b[66]).join(","));

      /* LEGENDARYMOUNTAIN: closed without a quest, open with one; the Great Legendary Orb gives a Legendary Orb */
      await warmUp(N, "NQ" + T);
      await session(st1(N), 2500);
      const refused = await session([...joinW(N, "LEGENDARYMOUNTAIN"), NOOP, "action|quit\n"], 9000);
      check("LEGENDARYMOUNTAIN refuses players with no Legendary Quest", /Only those on a Legendary Quest/.test(refused.join("\n")));
      await session(st1(M), 2500);
      await session([...joinW(M, W), gpk(3, 1790, wiz.x, wiz.y), NOOP, gpk(3, 32, wiz.x, wiz.y),
        dlgAt("legendary_wizard", wiz, "buttonClicked|quest_1\n"), dlgAt("legendary_wizard", wiz, "quest|1\nbuttonClicked|start\n"), NOOP, "action|quit\n"], 16000, 1000);
      await session(st1(M), 2500);
      const climb = await session([...joinW(M, "LEGENDARYMOUNTAIN"), NOOP, movePk(73 * 32, 9 * 32), movePk(73 * 32, 9 * 32), NOOP, "action|quit\n"], 14000, 1000);
      const mt = await tilesOf(conn, "LEGENDARYMOUNTAIN");
      check("the mountain is built with the Great Legendary Orb at the summit", mt[9 * 100 + 73]?.fg === 1792 && mt.some((b) => b.fg === 6), JSON.stringify(mt[9 * 100 + 73]));
      check("touching the Great Legendary Orb gives a Legendary Orb", /You found a Legendary Orb!/.test(climb.join("\n")) && (await invOf(conn, M, 1794)) === 1, climb.join(" ").replace(/\s+/g, " ").slice(-300));

      /* /droplog (staff) tells where the floor's items came from */
      await warmUp(S, W);
      await session(st1(S, "ADMIN"), 2500);
      const dl = await session([...joinW(S, W), say("/droplog"), NOOP, "action|quit\n"], 9000);
      check("/droplog lists the floor's items with who and why", /The last items put on/.test(dl.join("\n")) || /Nothing was put on/.test(dl.join("\n")), dl.join(" ").replace(/\s+/g, " ").slice(-200));
    } finally {
      for (const n of [M, N, S]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await conn.query("DELETE FROM world WHERE name='LEGENDARYMOUNTAIN'");
      await conn.query("DELETE FROM world_geiger_charger WHERE world = ?", [W]).catch(() => {});
      await cleanup(conn, tag, [W, "NQ" + T], [M, N, S, G, K]);
    }
  }

  if (runStage(65)) {
    console.log("\n65. Stage: a Laboratory mixes three stacks, the Heatwave's weather, Nix transforms and reaches further, a sold-out vending machine");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5), T = tag.toUpperCase();
    const M = "Cb" + tag, B = "Cy" + tag, W = "CB" + T;
    const drop = (id, n) => [`action|drop\nitemID|${id}\n`, `action|dialog_return\ndialog_name|drop_item\nitemID|${id}\ncount|${n}\n`];
    try {
      await grant(conn, tag, [[M, 242, 1], [M, 912, 1], [M, 914, 1], [M, 916, 5], [M, 924, 2], [M, 3694, 1], [M, 15284, 1], [M, 2978, 1], [M, 2, 1], [B, 242, 2]]);
      await warmUp(M, W);
      await warmUp(B, "CY" + T);
      const { x, y, dx } = await doorOf(conn, W);
      const L = { x: x + 3 * dx, y }, H = { x: x - 3 * dx, y }, V = { x: x + 4 * dx, y };
      const stand = movePk((L.x - dx) * 32, L.y * 32, dx < 0);

      /* Laboratory: punched open, three stacks dropped in, punched shut: SCIENCE! and a Combover */
      await session(st1(M), 2500);
      const run = await session([...joinW(M, W), gpk(3, 242, x - 2 * dx, y), gpk(3, 912, L.x, L.y), NOOP, gpk(3, 18, L.x, L.y), NOOP, stand, stand, NOOP,
        ...drop(914, 1), ...drop(916, 5), ...drop(924, 2), NOOP, NOOP, gpk(3, 18, L.x, L.y), NOOP, NOOP,
        gpk(3, 3694, H.x, H.y), NOOP, gpk(3, 18, H.x, H.y), NOOP,
        gpk(10, 15284, 0, 0), NOOP, "action|wrench\n|netid|1\n", "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|transform_15284\n", NOOP,
        gpk(3, 2978, V.x, V.y), gpk(3, 32, V.x, V.y), dlgAt("vending", V, "stockitem|2\n"),
        dlgAt("vending", V, "buttonClicked|updateprice\nsetprice|1\nchk_peritem|1\nchk_perlock|0\n"), NOOP, "action|quit\n"], 45000, 1000);
      const t = run.join("\n"), calls = variantCalls(run.raw);
      const objs = run.raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x0e);
      check("the three stacks go into the open Laboratory and mix: SCIENCE!", calls.some((c) => c[0] === "OnTalkBubble" && c[2] === "SCIENCE!"), t.replace(/\s+/g, " ").slice(-400));
      check("the stacks are used up (removed, nobody picks them up) and a Combover lies inside",
        objs.filter((b) => b.readInt32LE(8) === -2).length === 3 && objs.some((b) => b.readInt32LE(8) === -1 && b.readInt32LE(24) === 770),
        objs.map((b) => `${b.readInt32LE(8)}:${b.readInt32LE(24)}`).join(","));
      check("the Heatwave runs as weather 28 (the one drawn with its colour)", calls.some((c) => c[0] === "OnSetCurrentWeather" && c[1] === 28), JSON.stringify(calls.filter((c) => c[0] === "OnSetCurrentWeather")));
      check("wearing Nix: Transform in the wrench menu, the morph form is sent", /add_button\|transform_15284\|`wTransform``/.test(t) && calls.some((c) => c[0] === "OnSetItemTransform" && c[1] === 15284));
      check("Nix's Punch Range: the character state reaches one tile further",
        run.raw.some((r) => { const b = Buffer.from(r); return b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14 && b[7] === 0x81; }));

      /* A visitor buys the last Dirt: the machine says OUT OF STOCK (item kept, price 0 in its tile data) */
      await session(st1(B), 2500);
      const buy = await session([...joinW(B, W), gpk(3, 32, V.x, V.y),
        dlgAt("vending", V, "expectprice|1\nexpectitem|2\nbuttonClicked|buy\nbuycount|1\n"),
        dlgAt("vending_confirm", V, "buycount|1\nexpectprice|1\nexpectitem|2\n"), NOOP, gpk(3, 32, V.x, V.y), NOOP, "action|quit\n"], 15000);
      const bt = buy.join("\n");
      const vupd = buy.raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 68 && b.readUInt32LE(0) === 4 && b[4] === 5 && b.readInt32LE(48) === V.x && b.readInt32LE(52) === V.y);
      check("the last Dirt is bought", (await invOf(conn, B, 2)) === 1, bt.replace(/\s+/g, " ").slice(-300));
      check("the sold-out machine keeps its item with price 0 (the client's OUT OF STOCK sign)",
        vupd.some((b) => b.readUInt32LE(b.length - 8) === 2 && b.readInt32LE(b.length - 4) === 0), vupd.map((b) => `${b.readUInt32LE(b.length - 8)}/${b.readInt32LE(b.length - 4)}`).join(","));
      check("a visitor's wrench on it says OUT OF STOCK", /OUT OF STOCK`` - this machine has no more/.test(bt));
    } finally {
      for (const n of [M, B]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      await cleanup(conn, tag, [W, "CY" + T], [M, B]);
    }
  }

  if (runStage(66)) {
    console.log("\n66. Stage: special worlds (blocked names, HELL, GROWGANOTH's maw, WOLFWORLD, BLARNEY) and the Carnival (booth, tents, Ringmaster)");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const M = "Sw" + tag, S = "Sx" + tag;
    const say = (text) => `action|input\n|text|${text}\n`;
    const drop = (id, n) => [`action|drop\nitemID|${id}\n`, `action|dialog_return\ndialog_name|drop_item\nitemID|${id}\ncount|${n}\n`];
    try {
      await grant(conn, tag, [[M, 242, 2], [M, 2, 21], [M, 1220, 1], [M, 2992, 1]]); // @note 21 Dirt: 1 built in HELL, 10 for the Maw, 10 kept
      await warmUp(M, "SW" + tag.toUpperCase());
      await warmUp(S, "SX" + tag.toUpperCase());
      await conn.query("UPDATE peer SET level=25 WHERE growid=?", [M]);
      await session(st1(S, "ADMIN"), 2500);
      await session([...joinW(S, "SX" + tag.toUpperCase()), say("/event halloween on"), say("/event carnival on"), say("/event patricks off"), NOOP, "action|quit\n"], 9000);

      /* Names and HELL */
      await session(st1(M), 2500);
      const names = await session([st2(M), "action|enter_game\n", "action|join_request\nname|SETH\ninvitedWorld|0\n", NOOP,
        "action|join_request\nname|EXIT\ninvitedWorld|0\n", NOOP, "action|join_request\nname|HELL\ninvitedWorld|0\n", NOOP, "action|quit\n"], 12000);
      const nt = names.join("\n");
      check("a blocked world name is refused (\"To reduce confusion...\")", /To reduce confusion, that is not a valid world name/.test(nt), nt.replace(/\s+/g, " ").slice(-300));
      check("EXIT: \"Exit from what?\"", /Exit from what\? Click back if you're done playing!/.test(nt));
      check("HELL is open to every visitor (old Growtopia; only the cursed can't leave it)", /World `wHELL`` (.*)?entered/.test(nt) && !/Only the cursed are sent to HELL/.test(nt), nt.replace(/\s+/g, " ").slice(-300));
      /*
        HELL is everyone's: anyone builds and breaks there and nobody else locks
        it. In its top left corner the system account's World Lock, open to
        everyone, and a Signal Jammer switched on beside it (HELL is JAMMED).
      */
      const [[sysBefore]] = await conn.query("SELECT uid FROM peer WHERE LOWER(growid)='oldgrowtopia'");
      if (!sysBefore) { await warmUp("OldGrowtopia", "SY" + tag.toUpperCase()); await new Promise((r) => setTimeout(r, 11000)); } // @note the owner is looked up again every 10 s while missing
      const [[sys]] = await conn.query("SELECT uid FROM peer WHERE LOWER(growid)='oldgrowtopia'");
      const hellBefore = await tilesOf(conn, "HELL");
      /* Within reach of HELL's door (6 tiles): where the visitor stands */
      const hDoor = hellBefore.findIndex((b) => b.fg === 6), hellX = hDoor >= 0 ? hDoor % 100 : 55, HY = hDoor >= 0 ? Math.floor(hDoor / 100) : 35;
      const freeHell = [2, 3, 4, -3, -4, -5].map((k) => hellX + k).find((hx) => hx > 1 && hx < 98 && (!hellBefore.length || (hellBefore[HY * 100 + hx]?.fg === 0 && hellBefore[HY * 100 + hx + 1]?.fg === 0))) ?? hellX + 2;
      await session(st1(M), 2500);
      const hb = await session([...joinW(M, "HELL"), NOOP, NOOP, NOOP, gpk(3, 2, freeHell, HY), NOOP, gpk(3, 242, freeHell + 1, HY), NOOP, "action|quit\n"], 16000); // @note HELL is a big world: the join takes a moment
      const hellTiles = await waitUntil(async () => { const tt = await tilesOf(conn, "HELL"); return tt[HY * 100 + freeHell]?.fg === 2 ? tt : null; }, 15000) ?? await tilesOf(conn, "HELL");
      const [[hellRow]] = await conn.query("SELECT owner, is_public FROM world WHERE name='HELL'");
      check("a player builds in HELL and can't lock it", hellTiles[HY * 100 + freeHell]?.fg === 2 && hellTiles[HY * 100 + freeHell + 1]?.fg !== 242
        && /HELL belongs to everyone - it can't be locked!/.test(hb.join("\n")) && !hellTiles.slice(1).some((b) => b.fg === 242),
        `x=${freeHell},${HY} fg=${hellTiles[HY * 100 + freeHell]?.fg} ${hb.join(" ").replace(/\s+/g, " ").slice(-200)}`);
      check("HELL's corner: the system account's World Lock, open to everyone, and a Signal Jammer switched on beside it",
        hellTiles[0]?.fg === 242 && hellTiles[1]?.fg === 226 && Number(hellRow?.owner) === Number(sys?.uid) && Number(hellRow?.is_public) === 1 && /JAMMED/.test(hb.join("\n")),
        `${hellTiles[0]?.fg}/${hellTiles[1]?.fg} owner=${hellRow?.owner} sys=${sys?.uid} public=${hellRow?.is_public}`);
      check("HELL keeps its builds (an ordinary world under the night sky)", hellTiles.filter((b) => b.fg === 2).length > 900 && hellTiles[59 * 100 + 99]?.fg === 934,
        `dirt=${hellTiles.filter((b) => b.fg === 2).length} sky=${hellTiles[59 * 100 + 99]?.fg}`);
      if (!sysBefore) await conn.query("DELETE FROM peer WHERE LOWER(growid)='oldgrowtopia'");

      /* GROWGANOTH: the Sigil takes you to the Maw, a stack dropped in it is sacrificed */
      await session(st1(M), 2500);
      const gg = await session([...joinW(M, "GROWGANOTH"), NOOP, gpk(3, 1220, 50, 51), NOOP, movePk(50 * 32, 7 * 32), movePk(50 * 32, 7 * 32), NOOP,
        ...drop(2, 10), NOOP, NOOP, "action|quit\n"], 16000, 1000);
      const gt = gg.join("\n");
      const ggTiles = await tilesOf(conn, "GROWGANOTH");
      check("GROWGANOTH is built: Creepstone Platforms climb to the Maw", ggTiles.filter((b) => b.fg === 1222).length > 20 && ggTiles.some((b) => b.fg === 1226));
      check("the Sigil Of K'Tesh sends you into the Maw", variantCalls(gg.raw).some((c) => c[0] === "OnSetPos" && c[1]?.[1] === 7 * 32) && (await invOf(conn, M, 1220)) === 0);
      check("10 Dirt dropped in the Maw are sacrificed for a prize", /`4Growganoth`` devours your `w10 Dirt``/.test(gt)
        && (await waitUntil(async () => (await invOf(conn, M, 2)) === 10 ? true : null, 8000)) === true, `dirt=${await invOf(conn, M, 2)} ` + gt.replace(/\s+/g, " ").slice(-300));

      /* WOLFWORLD: only through the Wolf Whistle; it has its Great Wolf Totem */
      const sw = await doorOf(conn, "SW" + tag.toUpperCase());
      await session(st1(M), 2500);
      const wolf = await session([st2(M), "action|enter_game\n", "action|join_request\nname|WOLFWORLD3\ninvitedWorld|0\n", NOOP,
        ...joinW(M, "SW" + tag.toUpperCase()).slice(2), NOOP, gpk(3, 2992, sw.x, sw.y), NOOP, NOOP, "action|quit\n"], 14000);
      const wt = wolf.join("\n");
      const sent = (wt.match(/WOLFWORLD[1-9]/g) ?? []).find((n) => n !== "WOLFWORLD3") ?? (wt.match(/WOLFWORLD[1-9]/g) ?? []).pop();
      check("a Wolfworld can't be entered without a Wolf Whistle", /only reach a Wolfworld by blowing a `wWolf Whistle/.test(wt), wt.replace(/\s+/g, " ").slice(-300));
      check("the Wolf Whistle sends you to a Wolfworld with a Great Wolf Totem", /You blow the Wolf Whistle/.test(wt) && (await invOf(conn, M, 2992)) === 0 &&
        Boolean(sent) && (await waitUntil(async () => (await tilesOf(conn, sent)).some((b) => b.fg === 2994), 10000)), String(sent));

      /* BLARNEY out of season */
      await session(st1(M), 2500);
      const bl = await session([...joinW(M, "BLARNEY4"), NOOP, "action|quit\n"], 8000);
      check("BLARNEY out of season: \"Aye, 'tis a fine day for not doing parkour!\"", /fine day for not doing parkour/.test(bl.join("\n")));

      /* The Carnival: a World Lock at the booth = 30 Golden Tickets; a tent takes one; dying ends the game; the Ringmaster's quest */
      await session(st1(M), 2500);
      const car = await session([...joinW(M, "CARNIVAL7"), NOOP, movePk(12 * 32, 51 * 32), gpk(7, 0, 11, 51), NOOP, movePk(43 * 32, 51 * 32), gpk(3, 242, 42, 51),
        "action|dialog_return\ndialog_name|carnival_booth\nitemID|242\ncount|1\n", NOOP, movePk(12 * 32, 51 * 32), gpk(7, 0, 11, 51), NOOP, "action|respawn\n", NOOP, NOOP,
        movePk(53 * 32, 51 * 32), gpk(3, 32, 54, 51), "action|dialog_return\ndialog_name|ringmaster\ntilex|54\ntiley|51\nbuttonClicked|start\n", NOOP, "action|quit\n"], 26000, 1000);
      const ct = car.join("\n");
      check("a tent without a Golden Ticket: \"This game costs 1 Golden Ticket.\"", /This game costs 1 Golden Ticket/.test(ct), ct.replace(/\s+/g, " ").slice(-400));
      check("the booth trades a World Lock for 30 Golden Tickets", /Here are `w30 Golden Tickets``/.test(ct));
      check("the Concentration tent takes a ticket and starts the game", /`5Concentration!`` Punch the cards/.test(ct));
      check("dying in a game ends it", /Concentration`` - you didn't survive!/.test(ct));
      check("the Ringmaster takes 10 tickets for the Quest For The Ring", /The Ringmaster:`` Task 1 of 10/.test(ct) && (await invOf(conn, M, 1898)) === 19, String(await invOf(conn, M, 1898)));
      // @note the layout itself is proven by the booth, the tent and the Ringmaster answering above (tilesOf can't read sign and tent data)

      /* Fishing: a rod in hand, water beside you, a worm on it: the line goes out; punching too soon loses the bait; then a splash */
      await grant(conn, tag, [[M, 2912, 1], [M, 2914, 2], [M, 822, 1]]);
      const HOME = "SW" + tag.toUpperCase();
      await session(st1(M), 2500);
      await session([...joinW(M, HOME), ...Array(4).fill("action|input\n|text|/time\n"), "action|quit\n"], 9000);
      const { x: hx, y: hy, dx: hdx } = await doorOf(conn, HOME);
      const wx = hx + hdx;
      await session(st1(M), 2500);
      /* The real client sends no tile change for a punch on bare water: the punch is the movement packet's flag 0x200 */
      const punchMv = (px, py, tx, ty) => { const b = Buffer.alloc(60); b.writeInt32LE(4, 0); b.writeInt32LE(0, 4); b.writeInt32LE(0x200 | 0x20, 16); b.writeFloatLE(px, 28); b.writeFloatLE(py, 32); b.writeInt32LE(tx, 48); b.writeInt32LE(ty, 52); return b; };
      const fish = await session([...joinW(M, HOME), NOOP, movePk(hx * 32, hy * 32), gpk(10, 2912, 0, 0), NOOP, gpk(3, 822, wx, hy), NOOP, gpk(3, 2914, wx, hy), NOOP, punchMv(hx * 32, hy * 32, wx, hy), NOOP,
        gpk(3, 2914, wx, hy), ...Array(14).fill(NOOP), "action|quit\n"], 32000, 1000);
      const ft = fish.join("\n");
      const lines = fish.raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x1f);
      check("a worm on water with a rod in hand casts the line (GONE_FISHIN at the water)", lines.some((b) => b[7] === 0 && b.readInt32LE(48) === wx && b.readInt32LE(52) === hy), lines.map((b) => `${b[7]}@${b.readInt32LE(48)},${b.readInt32LE(52)}`).join(" "));
      check("a punch on the water (the movement packet's punch, no tile change) reels in: before the splash it loses the bait",
        /Too soon!`` The fish got away with your bait/.test(ft) && lines.some((b) => b[7] === 2), ft.replace(/\s+/g, " ").slice(-300));
      check("the water splashes when a fish bites", variantCalls(fish.raw).some((c) => c[0] === "OnPlayPositioned" && c[1] === "audio/splash.wav") && (await invOf(conn, M, 2914)) === 0);
    } finally {
      await session(st1(S, "ADMIN"), 2500);
      await session([...joinW(S, "SX" + tag.toUpperCase()), say("/event halloween auto"), say("/event carnival auto"), say("/event patricks auto"), NOOP, "action|quit\n"], 9000);
      for (const n of [M, S]) await conn.query("DELETE FROM security_events WHERE growid=?", [n]);
      for (const W of ["GROWGANOTH", "BLARNEY4", "CARNIVAL7", "WOLFWORLD1", "WOLFWORLD2", "WOLFWORLD3", "WOLFWORLD4", "WOLFWORLD5", "WOLFWORLD6", "WOLFWORLD7", "WOLFWORLD8", "WOLFWORLD9"])
        await conn.query("DELETE FROM world WHERE name=?", [W]);
      await cleanup(conn, tag, ["SW" + tag.toUpperCase(), "SX" + tag.toUpperCase()], [M, S]);
    }
  }

  if (runStage(67)) {
    console.log("\n67. Stage: forging at the Anvil, Eye Drops at a Bathroom Mirror, a Crime Wave's villains and the crimefight");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const M = "Fg" + tag, W = "FG" + tag.toUpperCase(), W3 = "FW" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[M, 242, 1], [M, 3176, 1], [M, 3194, 1], [M, 3196, 12], [M, 3174, 1], [M, 3178, 1], [M, 3180, 1], [M, 3186, 100],
        [M, 5468, 1], [M, 5458, 1], [M, 2382, 1], [M, 2292, 1], [M, 2308, 1], [M, 2320, 1], [M, 2332, 1], [M, 2324, 1]]);
      await warmUp(M, W);
      const { x, y, dx } = await doorOf(conn, W);
      const MI = { x: x + dx, y }, AN = { x: x + 2 * dx, y }, FO = { x: x + 3 * dx, y }, L = { x: x + 5 * dx, y };
      await session(st1(M), 2500);
      const run = await session([...joinW(M, W), gpk(3, 242, L.x, L.y), gpk(3, 5468, MI.x, MI.y), gpk(3, 3176, AN.x, AN.y), gpk(3, 3194, FO.x, FO.y), NOOP,
        ...Array(11).fill(gpk(3, 3196, FO.x, FO.y)), gpk(10, 3174, 0, 0), gpk(10, 3178, 0, 0), NOOP, gpk(3, 3186, AN.x, AN.y), NOOP,
        gpk(3, 5458, x, y), NOOP, gpk(3, 2382, MI.x, MI.y), NOOP, NOOP, "action|quit\n"], 40000, 900);
      const t = run.join("\n"), calls = variantCalls(run.raw);
      check("Nuclear Fuel heats the Forge to forging heat", /It's ready for forging!/.test(t), t.replace(/\s+/g, " ").slice(-300));
      check("100 Tempered Steel Fragments on the Anvil become a Sword Blade", /You forged a `wSword Blade``/.test(t) && (await invOf(conn, M, 3190)) === 1 && (await invOf(conn, M, 3186)) === 0 && (await invOf(conn, M, 3180)) === 0);
      check("Red Eye Drops at a Bathroom Mirror tint the eyes (character state)", /Drip\.\.\. drip/.test(t) &&
        run.raw.some((r) => { const b = Buffer.from(r); return b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14 && b.readUInt32LE(52) !== 0; }),
        (t.match(/[^\n]*(Drip|Bathroom|yourself|Eye)[^\n]*/g) ?? []).join(" / ").slice(0, 300) || t.replace(/\s+/g, " ").slice(-300));
      const spawns = calls.filter((c) => c[0] === "OnSpawn" && /name\|`4/.test(String(c[1])));
      check("a Crime Wave calls four villains into the world", /unleashed a Crime Wave/.test(t) && spawns.length === 4, String(spawns.length));
      const vid = Number(String(spawns[0]?.[1] ?? "").match(/netID\|(\d+)/)?.[1] ?? 0);
      await session(st1(M), 2500);
      const picks = [2292, 2308, 2320, 2332, 2324].map((c) => `pick_${c}|1\n`).join("");
      const fight = await session([...joinW(M, W), NOOP, `action|wrench\n|netid|${vid}\n`, `action|dialog_return\ndialog_name|crimefight\nnetID|${vid}\n${picks}buttonClicked|\n`, NOOP,
        `action|dialog_return\ndialog_name|crimefight\nnetID|${vid}\nbuttonClicked|card_2292\n`, NOOP, `action|dialog_return\ndialog_name|crimefight\nnetID|${vid}\nbuttonClicked|run\n`, NOOP, "action|quit\n"], 16000, 1000);
      const ft = fight.join("\n");
      check("the villains are drawn for someone coming in", variantCalls(fight.raw).filter((c) => c[0] === "OnSpawn" && /name\|`4/.test(String(c[1]))).length === 4);
      check("wrenching a villain asks for 5 Superpower Cards", /end_dialog\|crimefight\|/.test(ft) && /add_checkbox\|pick_2292\|/.test(ft), ft.replace(/\s+/g, " ").slice(-300));
      check("a turn is played: both cards at once", /You play `wHeat Vision``/.test(ft));
      check("running away spends the 5 cards", /You ran away from/.test(ft) && (await invOf(conn, M, 2292)) === 0 && (await invOf(conn, M, 2324)) === 0);

      /* No-Face: "Mark of Growganoth" hides the eyes and the mouth (character state 0x10) until it comes off */
      await grant(conn, tag, [[M, 3774, 1]]);
      await warmUp(M, W);
      await session(st1(M), 2500);
      const nf = await session([...joinW(M, W), NOOP, gpk(10, 3774, 0, 0), NOOP, gpk(10, 3774, 0, 0), NOOP, "action|quit\n"], 12000, 1000);
      const nft = nf.join("\n");
      const faces = nf.raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14).map((b) => b.readInt32LE(24) & 0x10);
      check("No-Face hides the face (state 0x10, Mark of Growganoth) and taking it off brings it back",
        /You've got quite a pokerface\. \(`\$Mark of Growganoth`` mod added\)/.test(nft) && /Your face is back! \(`\$Mark of Growganoth`` mod removed\)/.test(nft) &&
        faces.includes(0x10) && faces.at(-1) === 0, JSON.stringify(faces) + " " + (nft.match(/[^\n]*(pokerface|face is back)[^\n]*/g) ?? []).join(" / "));

      /* Fire Hose: the "Fire Hose" mod (Punch Power + Punch Range) and no damage to blocks */
      await grant(conn, tag, [[M, 3066, 1], [M, 2, 1]]);
      await warmUp(M, W);
      const H = { x: x + 4 * dx, y };
      await session(st1(M), 2500);
      const hose = await session([...joinW(M, W), gpk(3, 2, H.x, H.y), NOOP, gpk(10, 3066, 0, 0), NOOP, ...Array(5).fill(gpk(3, 18, H.x, H.y)), NOOP,
        gpk(10, 3066, 0, 0), NOOP, "action|quit\n"], 14000, 700);
      const ht = hose.join("\n");
      check("the Fire Hose adds its mod and reaches a tile further", /Where does the water come from\? \(`\$Fire Hose`` mod added\)/.test(ht) && /Guess you finally ran out of water\./.test(ht) &&
        hose.raw.some((r) => { const b = Buffer.from(r); return b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14 && b[7] === 0x81; }), ht.replace(/\s+/g, " ").slice(-300));
      check("the Fire Hose does no damage to blocks", (await tilesOf(conn, W))[H.y * 100 + H.x]?.fg === 2, JSON.stringify((await tilesOf(conn, W))[H.y * 100 + H.x]));

      /* A weapon with its own hit effect (Ash's Blade): the tile damage names the tool (targetNetID) with flags bit 27 */
      await grant(conn, tag, [[M, 15276, 1]]);
      await warmUp(M, W);
      await session(st1(M), 2500);
      const blade = await session([...joinW(M, W), gpk(10, 15276, 0, 0), NOOP, gpk(3, 18, H.x, H.y), NOOP, gpk(10, 15276, 0, 0), NOOP, "action|quit\n"], 12000, 800);
      const hits = blade.raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x08);
      check("a punch with Ash's Blade sends the tool and bit 27 in the tile damage (its slash, not the dust)",
        hits.some((b) => b.readInt32LE(12) === 15276 && (b.readUInt32LE(16) & 0x08000000) !== 0), JSON.stringify(hits.map((b) => [b.readInt32LE(12), b.readUInt32LE(16).toString(16)])));

      /* The blade in the hand owns the punch: Focused Eyes' laser (punch effect 10) must not replace its swing */
      await grant(conn, tag, [[M, 1204, 1]]);
      await session(st1(M), 2500);
      /* Two NOOPs first: on a loaded host the world join may still be under way when the first item goes on */
      const eyes = await session([...joinW(M, W), NOOP, NOOP, gpk(10, 1204, 0, 0), NOOP, gpk(10, 15276, 0, 0), NOOP, gpk(10, 15276, 0, 0), NOOP, gpk(10, 1204, 0, 0), NOOP, NOOP, "action|quit\n"], 24000, 1300);
      const effects = eyes.raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14).map((b) => b[5]);
      const seq = effects.filter((e, i) => i === 0 || e !== effects[i - 1]).join(",");
      check("Focused Eyes punch with the laser, but with Ash's Blade in the hand the punch is the blade's own (effect 237, its renderer)", /10,237,10/.test(seq), seq);

      /* Supporter / Super Supporter: peer.supporter (the website's OldToken top-ups); a Super Supporter may /warp, once every 15 seconds */
      const line = (text) => `action|input\n|text|${text}\n`;
      await session(st1(M), 2500);
      const plain = (await session([...joinW(M, W), line("/status"), line(`/warp ${W3}`), NOOP, "action|quit\n"], 9000)).join("\n");
      check("a player without top-ups is no Supporter and has no /warp", /Supporter status: `wnone``/.test(plain) && /Unknown command/.test(plain), plain.replace(/\s+/g, " ").slice(-300));
      await conn.query("UPDATE peer SET supporter=2 WHERE growid=?", [M]);
      await session(st1(M), 2500);
      const sup = await session([...joinW(M, W), line("/status"), line(`/warp ${W3}`), NOOP, NOOP, line(`/warp ${W}`), NOOP, "action|quit\n"], 16000, 900);
      const st = sup.join("\n"), bux = variantCalls(sup.raw).filter((c) => c[0] === "OnSetBux");
      check("peer.supporter = 2 makes a Super Supporter (status, OnSetBux flags)", /Supporter status: `9Super Supporter``/.test(st) && bux.some((c) => c[3] === 1 && Array.isArray(c[4]) && c[4][1] === 1), JSON.stringify(bux.slice(-1)));
      check("a Super Supporter warps, then waits 15 seconds", new RegExp(`Magically warping to world \`5${W3}`).test(st) && /You can warp again in 1?\d seconds?/.test(st), st.replace(/\s+/g, " ").slice(-300));
      await conn.query("UPDATE peer SET supporter=0 WHERE growid=?", [M]);

      /* Fish training: a perfect Goldfish into a Training Port on a Fish Tank, two Fish Flakes: level 1 */
      await grant(conn, tag, [[M, 3004, 1], [M, 5530, 1], [M, 3000, 15], [M, 5536, 2]]);
      await warmUp(M, W);
      const TP = { x: x + 6 * dx, y };
      await session(st1(M), 2500);
      const tr = await session([...joinW(M, W), gpk(3, 3004, TP.x, TP.y), gpk(3, 5530, TP.x, TP.y), NOOP, gpk(3, 32, TP.x, TP.y),
        `action|dialog_return\ndialog_name|fish_port\ntilex|${TP.x}\ntiley|${TP.y}\nbuttonClicked|add_3000\n`, NOOP,
        gpk(3, 5536, TP.x, TP.y), gpk(3, 5536, TP.x, TP.y), NOOP, "action|quit\n"], 16000, 1000);
      const tt = tr.join("\n");
      check("a Training Port on a Fish Tank offers the perfect Goldfish", /add_button_with_icon\|add_3000\|/.test(tt), tt.replace(/\s+/g, " ").slice(-300));
      /* Secure My Account (pause menu): the recovery email's state and the way to the website settings */
      await conn.query("UPDATE peer SET email_state=2 WHERE growid=?", [M]);
      await session(st1(M), 2500);
      const sec = await session([...joinW(M, W), NOOP, "action|AccountSecurity\nlocation|pausemenu\n", NOOP, "action|quit\n"], 9000);
      const secText = sec.join("\n");
      check("Secure My Account shows the verified recovery email and links to the settings",
        /Secure My Account/.test(secText) && /Recovery email: `2Verified``/.test(secText) && /add_url_button\|\|`wOpen Account Settings``\|noflags\|https:\/\/[^|]+\/panel\/settings\|/.test(secText), secText.replace(/\s+/g, " ").slice(-300));
      check("a verified account is told it's secured at login", variantCalls(sec.raw).some((c) => c[0] === "SetHasAccountSecured" && c[1] === 1));
      check("the Goldfish goes in and two Fish Flakes level it up", /is in the Training Port/.test(tt) && /reached level 1/.test(tt) && (await invOf(conn, M, 3000)) === 0 && (await invOf(conn, M, 5536)) === 0);
    } finally {
      await conn.query("DELETE FROM security_events WHERE growid=?", [M]);
      await cleanup(conn, tag, [W, W3], [M]);
    }
  }

  /*
    68. RANKS AND THE SYSTEM ACCOUNT: the special worlds are the system
    account's (OldGrowtopia, the FOUNDER rank) - not a developer's -, staff act
    over a World Lock only where the owner ranks below them (Founder, a
    developer, over a moderator), an
    invisible staff member is seen only by a higher rank, the developer's login
    is not announced to staff, and /event knows every Growtopia event.
  */
  if (runStage(68)) {
    console.log("\n68. Stage: the system account's worlds, staff ranks over locks, invisibility by rank, quiet developer logins, the events");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const F = "Founder", SYS = "OldGrowtopia", A = "Rk" + tag, P = "Rp" + tag, WD = "RD" + tag.toUpperCase(), WP = "RP" + tag.toUpperCase();
    const line = (text) => `action|input\n|text|${text}\n`;
    const [[had]] = await conn.query("SELECT COUNT(*) AS n FROM peer WHERE growid=?", [F]);
    const [[hadSys]] = await conn.query("SELECT COUNT(*) AS n FROM peer WHERE growid=?", [SYS]);
    try {
      /* The system account's game account exists (a full login), then the special worlds are World Locked by OldGrowtopia (the lookup is retried every 10 s) */
      await session(st1(SYS, "FOUNDER"), 2500);
      await session([st2(SYS), "action|enter_game\n", NOOP, "action|quit\n"], 8000);
      await grant(conn, tag, [[F, 242, 1], [F, 2, 5], [A, 242, 1], [A, 2, 5]]);
      /* the founder logs in as the developer from the start (the server keeps an owner's rank for a minute) */
      await session(st1(F, "DEVELOPER"), 2500);
      await session([...joinW(F, WD), ...Array(8).fill(line("/time")), "action|quit\n"], 20000);
      await conn.query("UPDATE peer SET role=2 WHERE growid=?", [F]);
      await warmUp(A, WP);
      await new Promise((r) => setTimeout(r, 11000));
      await session(st1(A, "ADMIN"), 2500);
      const sw = (await session([...joinW(A, "BLARNEY9"), NOOP, "action|quit\n"], 9000)).join("\n");
      check("a special world is World Locked by the system account (OldGrowtopia), not a developer", /\[``?`wBLARNEY9`` `\$World Locked`` by [^\n]*OldGrowtopia/.test(sw) && !/World Locked`` by Founder/.test(sw), sw.replace(/\s+/g, " ").slice(-300));

      /* Each locks a world; the moderator can't build in the developer's world, the developer builds in the moderator's */
      const d = await doorOf(conn, WD), p2 = await doorOf(conn, WP);
      await session(st1(F, "DEVELOPER"), 2500);
      await session([...joinW(F, WD), gpk(3, 242, d.x + 2 * d.dx, d.y), NOOP, "action|quit\n"], 9000);
      await session(st1(A, "ADMIN"), 2500);
      await session([...joinW(A, WP), gpk(3, 242, p2.x + 2 * p2.dx, p2.y), NOOP, "action|quit\n"], 9000);
      await session(st1(A, "ADMIN"), 2500);
      await session([...joinW(A, WD), gpk(3, 2, d.x + 3 * d.dx, d.y), NOOP, "action|quit\n"], 9000);
      await session(st1(F, "DEVELOPER"), 2500);
      await session([...joinW(F, WP), gpk(3, 2, p2.x + 3 * p2.dx, p2.y), NOOP, "action|quit\n"], 9000);
      const inDev = (await tilesOf(conn, WD))[d.y * 100 + d.x + 3 * d.dx], inMod = (await tilesOf(conn, WP))[p2.y * 100 + p2.x + 3 * p2.dx];
      check("a moderator can't build in the developer's locked world", inDev?.fg !== 2, JSON.stringify(inDev));
      check("the developer builds in a moderator's locked world", inMod?.fg === 2, JSON.stringify(inMod));

      /* The developer logs in while a moderator and a player are there: no login line for the moderator; invisible, the developer is listed for nobody */
      await session(st1(P), 2500);
      for (const [n, r] of [[F, "DEVELOPER"], [A, "ADMIN"], [P, "PLAYER"]]) await session(st1(n, r), 2500);
      const [fSeen, aSeen, pSeen] = await Promise.all([
        childSession([...joinW(F, WP), line("/invis"), ...Array(10).fill(NOOP), line("/invis"), "action|quit\n"], 30000, 4000, 1500),
        childSession([...joinW(A, WP), ...Array(8).fill(NOOP), line("/who"), ...Array(4).fill(NOOP), "action|quit\n"], 30000, 0, 1500),
        childSession([...joinW(P, WP), ...Array(8).fill(NOOP), line("/who"), ...Array(4).fill(NOOP), "action|quit\n"], 30000, 0, 1500),
      ]);
      const aText = aSeen.join("\n"), pText = pSeen.join("\n");
      const who = (t) => t.split("\n").filter((l) => l.includes("Who's in")).join("\n");
      check("a player sees the developer's login line with the site's role name (Developer, not Founder)",
        />> [^\n]*Founder[^\n]*\(Developer\)[^\n]*has logged in/.test(pText) && !/Founder[^\n]*\(Founder\)/.test(pText), pText.split("\n").filter((l) => l.includes("has logged in")).join(" | "));
      check("the moderator gets no login line from the developer", !/>> [^\n]*Founder[^\n]*has logged in/.test(aText), aText.replace(/\s+/g, " ").slice(-300));
      check("an invisible developer is not listed for the moderator", who(aText).length > 0 && !who(aText).includes(F), who(aText));
      check("an invisible developer is not listed for a player", who(pText).length > 0 && !who(pText).includes(F), who(pText));
      check("the developer's own client confirms invisibility", /Invisibility ON/.test(fSeen.join("\n")));

      /* Feature flags at enter_game (base64 of [count, ids]): no Piggy Bank (3) or Daily Challenge (12); the store (2) and the profile box (1, unseen: Console.rcss) stay */
      const flagsCall = variantCalls(fSeen.raw).find((c) => c[0] === "OnSetFeatureEnableFlags");
      const flagBytes = flagsCall ? [...Buffer.from(String(flagsCall[1]), "base64")] : [];
      const flagIds = flagBytes.slice(1);
      check("the Piggy Bank and the Daily Challenge are switched off; the store and the (unseen) profile box stay on",
        flagBytes.length > 1 && flagBytes[0] === flagIds.length && flagIds.includes(1) && !flagIds.includes(3) && !flagIds.includes(12) && flagIds.includes(2),
        JSON.stringify(flagBytes));
      /*
        The Super Supporter look (larger name, big wrench) survives /invis and /ghost: OnSuperSupportState
        sets bit 0x01000000 of the avatar's flags, and every character state (SET_CHARACTER_STATE, its
        flags @24 of the raw packet) replaces those flags whole, so each one must carry the bit too.
      */
      const supportState = variantCalls(fSeen.raw).some((c) => c[0] === "OnSuperSupportState" && Number(c[1]) === 1);
      check("a staff member gets the Super Supporter look on entering a world (OnSuperSupportState 1)", supportState);
      /* Only the developer's own avatar: the others in the world (a plain player too) get their own states */
      const ownNetId = (raw) => Number(/netID\|(\d+)/.exec(String(variantCalls(raw).find((c) => c[0] === "OnSpawn" && String(c[1]).includes("type|local"))?.[1] ?? ""))?.[1] ?? -1);
      const statesOf = (raw) => { const id = ownNetId(raw); return raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14 && b.readInt32LE(8) === id).map((b) => b.readUInt32LE(24)); };
      const states = statesOf(fSeen.raw);
      check("every character state while toggling /invis keeps the Super Supporter bit (0x01000000)",
        states.length >= 2 && states.every((v) => (v & 0x01000000) !== 0), states.map((v) => v.toString(16)).join(","));
      await session(st1(F, "DEVELOPER"), 2500);
      const ghost = await session([...joinW(F, WP), line("/ghost"), NOOP, line("/ghost"), NOOP, "action|quit\n"], 12000);
      const ghostStates = statesOf(ghost.raw);
      check("every character state while toggling /ghost keeps the Super Supporter bit (and ghost goes on)",
        ghostStates.length >= 2 && ghostStates.every((v) => (v & 0x01000000) !== 0) && ghostStates.some((v) => (v & 0x1) !== 0),
        ghostStates.map((v) => v.toString(16)).join(","));
      await session(st1(P), 2500);
      const plainStates = statesOf((await session([...joinW(P, WP), NOOP, "action|quit\n"], 8000)).raw);
      check("a plain player (no Supporter) does not get the Super Supporter bit", plainStates.length >= 1 && plainStates.every((v) => (v & 0x01000000) === 0),
        plainStates.map((v) => v.toString(16)).join(","));

      /* Every Growtopia event is known to /event; a switch is saved for the website (server_control.events) */
      await session(st1(A, "ADMIN"), 2500);
      const ev = (await session([...joinW(A, WP), line("/event"), line("/event pineapple on"), NOOP, line("/event pineapple auto"), NOOP, "action|quit\n"], 12000)).join("\n");
      check("/event lists the Growtopia events", /Lunar New Year`` \(lunar\)/.test(ev) && /Super Pineapple Party`` \(pineapple\)/.test(ev) && /Geiger Day`` \(geiger\)/.test(ev) && /Thanksgiving Week`` \(thanksgiving\)/.test(ev), ev.replace(/\s+/g, " ").slice(-300));
      check("/event opens an event and back to its calendar", /Super Pineapple Party`` is now `2open``/.test(ev) && /Super Pineapple Party`` is now on its calendar/.test(ev));
      const [[ctl]] = await conn.query("SELECT events, events_live FROM server_control WHERE id=1");
      check("the event switches are stored for the website (16 events)", String(ctl?.events ?? "").length >= 16, JSON.stringify(ctl));
    } finally {
      await conn.query("DELETE FROM security_events WHERE growid IN (?, ?, ?)", [F, A, P]);
      await cleanup(conn, tag, [WD, WP, "BLARNEY9"], [A, P, ...(Number(had?.n ?? 0) > 0 ? [] : [F]), ...(Number(hadSys?.n ?? 0) > 0 ? [] : [SYS])]);
    }
  }

  if (runStage(69)) {
    console.log("\n69. Stage: Startopia (Viewscreen, Reactor and Star Fuel, a Star Voyage from the Helm, the Emergency Warp, Starship Blasts) and the Growch");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const C = "Cap" + tag, M = "Gm" + tag, W = "STAR" + tag.toUpperCase(), WS = "SHIP" + tag.toUpperCase();
    const dlg = (name, at, fields) => `action|dialog_return\ndialog_name|${name}\nx|${at.x}\ny|${at.y}\n${fields}`;
    const voyage = (button) => `action|dialog_return\ndialog_name|star_voyage\nbuttonClicked|${button}\n`;
    try {
      await grant(conn, tag, [[C, 6428, 1], [C, 6440, 1], [C, 6434, 1], [C, 6416, 30], [C, 6532, 3], [C, 6522, 2], [C, 6420, 1]]);
      await warmUp(C, W);
      const d = await doorOf(conn, W);
      const P = (k) => ({ x: d.x + k * d.dx, y: d.y });
      const H = P(2), V = P(3), R = P(4);
      await session(st1(C), 2500);
      const run = await session([...joinW(C, W), gpk(3, 6428, H.x, H.y), gpk(3, 6440, V.x, V.y), gpk(3, 6434, R.x, R.y), NOOP,
        gpk(3, 32, V.x, V.y), NOOP, gpk(3, 32, R.x, R.y), dlg("star_reactor", R, "buttonClicked|add\nfuel|30\n"), NOOP,
        gpk(3, 32, H.x, H.y), dlg("star_helm", H, "buttonClicked|launch\n"), NOOP, voyage("tool_6532"), NOOP, voyage("warp"), NOOP,
        gpk(3, 32, H.x, H.y), NOOP, "action|quit\n"], 30000, 1300);
      const t = run.join("\n");
      check("the Viewscreen shows the star stats and the Ship Rating (3 x 30)", /end_dialog\|star_view\|/.test(t) && /Ship Rating: `w90``/.test(t), t.replace(/\s+/g, " ").slice(-300));
      check("the Reactor takes Star Fuel from the backpack", /You loaded `w30`` Star Fuel into the Reactor \(30\/100\)/.test(t) && (await invOf(conn, C, 6416)) === 0);
      check("the Helm starts a Star Voyage in the Alpha Sector with the Star Tools", /end_dialog\|star_voyage\|/.test(t) && /add_button_with_icon\|tool_6532\|/.test(t) && /Alpha Sector`` - Star Voyage/.test(t));
      check("a Star Tool is used up", (await invOf(conn, C, 6532)) === 2, String(await invOf(conn, C, 6532)));
      check("the Emergency Warp burns the sector's Star Fuel (25)", /The Emergency Warp burned `w25`` Star Fuel/.test(t), t.replace(/\s+/g, " ").slice(-300));
      check("with 5 Star Fuel left the Helm won't fly", /Not enough Star Fuel in the Reactor/.test(t));

      /* A Starship Blast makes a starship world with its Helm, Viewscreen and Reactor */
      await session(st1(C), 2500);
      await session([...joinW(C, W), gpk(3, 6420, P(6).x, P(6).y), `action|dialog_return\ndialog_name|create_blast\nid|6420\nname|${WS}\n`, NOOP, NOOP, "action|quit\n"], 14000);
      const ship = await waitUntil(async () => { const x = await tilesOf(conn, WS); return x.length ? x : null; });
      check("an Imperial Starship Blast has a Helm, a Viewscreen and a Reactor", [6428, 6440, 6434].every((id) => (ship ?? []).some((b) => b.fg === id)) && (await invOf(conn, C, 6420)) === 0);

      /* GROWCH (WinterFest): his sky, a Winter Gift tapped on him grows his heart, other consumables: "The Growch says NO." */
      const line = (text) => `action|input\n|text|${text}\n`;
      await grant(conn, tag, [[C, 1360, 2], [C, 7464, 1]]);
      await session(st1(M, "ADMIN"), 2500);
      await session([...joinW(M, W), line("/event winterfest on"), NOOP, "action|quit\n"], 8000);
      await new Promise((r) => setTimeout(r, 1500));
      await warmUp(C, W);
      await session(st1(C), 2500);
      const gr = await session([...joinW(C, "GROWCH"), NOOP, gpk(3, 1360, 36, 51), NOOP, gpk(3, 7464, 34, 51), NOOP, "action|quit\n"], 14000, 1300);
      const gt = gr.join("\n");
      check("GROWCH shows the Growch in the sky (weather 12)", variantCalls(gr.raw).some((c) => c[0] === "OnSetCurrentWeather" && c[1] === 12), JSON.stringify(variantCalls(gr.raw).filter((c) => c[0] === "OnSetCurrentWeather")));
      check("a Winter Gift tapped on the Growch grows his heart", /You gave the Growch a Winter Gift!/.test(gt) && (await invOf(conn, C, 1360)) === 1, gt.replace(/\s+/g, " ").slice(-300));
      check("any other consumable in his world: The Growch says NO.", /The Growch says NO\./.test(gt) && (await invOf(conn, C, 7464)) === 1);
      const [[heart]] = await conn.query("SELECT growch_points FROM server_control WHERE id=1");
      check("the heart's progress is kept for the server (server_control.growch_points)", Number(heart?.growch_points) >= 1, JSON.stringify(heart));
    } finally {
      const off = `action|input\n|text|/event winterfest auto\n`;
      await session(st1(M, "ADMIN"), 2500);
      await session([...joinW(M, W), off, NOOP, "action|quit\n"], 8000);
      await conn.query("DELETE FROM world WHERE name='GROWCH'");
      await conn.query("DELETE FROM security_events WHERE growid IN (?, ?)", [C, M]);
      await cleanup(conn, tag, [W, WS], [C, M]);
    }
  }

  if (runStage(70)) {
    console.log("\n70. Stage: the Game Generator (piece teams, the rules window, too few players, a two-team game starts and ends)");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const O = "Gg" + tag, P = "Gp" + tag, W = "GAME" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 1660, 1], [O, 1656, 2], [O, 1618, 1]]);
      await warmUp(O, W);
      await warmUp(P, W);
      const d = await doorOf(conn, W);
      const at = (k) => ({ x: d.x + k * d.dx, y: d.y });
      const L = at(-2), G = at(2), R1 = at(3), B1 = at(4), K = at(5);
      const rules = (button) => dlgAt("game_generator", G, "") + `x|${G.x}\ny|${G.y}\nname|Test Game\nteams|2\nlives|0\ntime|120\ngoal|0\nmin_team|1\nmax_team|0\n` +
        "pts_kill|1\npts_last|0\npts_goal|1\npts_flag|5\npts_smash|1\npts_die|0\nrespawn_on_score|1\nreset_on_score|0\nowner_plays|1\nlate_joins|1\n" +
        `smash_enemy|1\nsmash_own|0\nplayer_hits|3\nblock_hits|3\nbuttonClicked|${button}\n`;
      const piece = (pt, team) => `action|dialog_return\ndialog_name|game_piece\nx|${pt.x}\ny|${pt.y}\nbuttonClicked|team_${team}\n`;
      await session(st1(O), 2500);
      const setup = (await session([...joinW(O, W), gpk(3, 242, L.x, L.y), gpk(3, 1660, G.x, G.y), gpk(3, 1656, R1.x, R1.y), gpk(3, 1656, B1.x, B1.y), gpk(3, 1618, K.x, K.y), NOOP,
        gpk(3, 32, R1.x, R1.y), piece(R1, 1), gpk(3, 32, B1.x, B1.y), piece(B1, 2), NOOP,
        gpk(3, 32, G.x, G.y), rules("save"), NOOP, gpk(3, 32, G.x, G.y), rules("start"), NOOP, "action|quit\n"], 26000, 1300)).join("\n");
      check("a Game Grave's wrench sets its team", /end_dialog\|game_piece\|/.test(setup) && /now belongs to `4Red Rabbits``/.test(setup) && /now belongs to `1Blue Bombers``/.test(setup), setup.replace(/\s+/g, " ").slice(-300));
      check("the Game Generator's rules window saves the rules", /end_dialog\|game_generator\|/.test(setup) && /`2Saved\.``/.test(setup));
      check("one player alone can't start a game", /At least two players are needed\./.test(setup));
      const [[row]] = await conn.query("SELECT game_rules FROM world WHERE name=?", [W]);
      check("the rules and the pieces' teams are kept with the world", row?.game_rules && Buffer.from(row.game_rules).includes(Buffer.from("Test Game")));

      for (const n of [O, P]) await session(st1(n), 2500);
      const [oSeen, pSeen] = await Promise.all([
        childSession([...joinW(O, W), NOOP, NOOP, NOOP, gpk(3, 32, G.x, G.y), rules("start"), NOOP, NOOP, NOOP, gpk(3, 32, G.x, G.y), dlgAt("game_generator", G, "") + `x|${G.x}\ny|${G.y}\nbuttonClicked|stop\n`, NOOP, "action|quit\n"], 26000, 0, 1500),
        childSession([...joinW(P, W), ...Array(12).fill(NOOP), "action|quit\n"], 26000, 500, 1500),
      ]);
      const ot = oSeen.join("\n"), pt = pSeen.join("\n");
      check("two players start a two-team game", /The game `wTest Game`` has begun!/.test(pt) && /You're playing `wTest Game`` for/.test(pt), pt.replace(/\s+/g, " ").slice(-300));
      check("players are named in their team's colour", variantCalls(pSeen.raw).some((c) => c[0] === "OnNameChanged" && /^`[41]/.test(String(c[1]))));
      check("the owner ends the game and everyone hears the result", /Game over!`` The owner ended it\./.test(pt) && /Game over!/.test(ot));
    } finally {
      await conn.query("DELETE FROM security_events WHERE growid IN (?, ?)", [O, P]);
      await cleanup(conn, tag, [W], [O, P]);
    }
  }

  /*
    DOORS, PORTALS AND THE PASSWORD DOOR (Growtopia): ":ID" in the same world, no destination to
    the white door, "WORLD:ID" onto that door in the other world; every answer that keeps the
    player in the world frees the camera and the player (OnZoomCamera, OnSetFreezeState 0), else
    the client's door animation hangs. The Password Door asks everyone; a wrong password says so,
    the right one (any case) takes them through; its password stays on the server.
  */
  if (runStage(71)) {
    console.log("\n71. Stage: doors, portals, the Password Door and the Heroman Cape");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "Dr" + tag, W = "DOOR" + tag.toUpperCase(), W2 = "DOOT" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[P, 12, 3], [P, 762, 1], [P, 546, 1], [P, 350, 1]]);
      await warmUp(P, W);
      await warmUp(P, W2);
      const d = await doorOf(conn, W), d2 = await doorOf(conn, W2);
      const at = (k) => ({ x: d.x + k * d.dx, y: d.y });
      const PW = at(2), PT = at(3), A = at(4), B = at(5), C = { x: d2.x + 2 * d2.dx, y: d2.y }; // @note right of the Main Door: it can stand at x=2
      const px = (t) => [t.x * 32, t.y * 32];
      const freed = (raw) => variantCalls(raw).some((c) => c[0] === "OnZoomCamera") && variantCalls(raw).some((c) => c[0] === "OnSetFreezeState" && Number(c[1]) === 0);
      const setPos = (raw) => variantCalls(raw).filter((c) => c[0] === "OnSetPos").map((c) => c[1]);
      const at32 = (raw, t) => setPos(raw).some((v) => Array.isArray(v) && v[0] === t.x * 32 && v[1] === t.y * 32);

      await session(st1(P), 2500);
      await session([...joinW(P, W2), gpk(3, 12, C.x, C.y), gpk(3, 32, C.x, C.y), dlgAt("door_edit", C, "door_name|C\ndoor_target|\ndoor_id|CC\ncheckbox_locked|1\n"), NOOP, "action|quit\n"], 11000);
      await session(st1(P), 2500);
      const setup = await session([...joinW(P, W),
        gpk(3, 12, A.x, A.y), gpk(3, 12, B.x, B.y), gpk(3, 762, PW.x, PW.y), gpk(3, 546, PT.x, PT.y),
        gpk(3, 32, A.x, A.y), dlgAt("door_edit", A, "door_name|A\ndoor_target|:BB\ndoor_id|AA\ncheckbox_locked|1\n"),
        gpk(3, 32, B.x, B.y), dlgAt("door_edit", B, "door_name|B\ndoor_target|\ndoor_id|BB\ncheckbox_locked|1\n"),
        gpk(3, 32, PW.x, PW.y), dlgAt("door_edit", PW, "door_name|Secret\ndoor_target|:BB\ndoor_id|PW\ndoor_password| Secret1 \n"),
        gpk(3, 32, PT.x, PT.y), dlgAt("door_edit", PT, `door_name|Away\ndoor_target|${W2}:CC\ndoor_id|\ncheckbox_locked|1\n`),
        NOOP, NOOP, "action|quit\n"], 20000);
      const dialogs = variantCalls(setup.raw).filter((c) => c[0] === "OnDialogRequest").map((c) => String(c[1]));
      const pwDialog = dialogs.find((s) => s.includes("Password Door") && s.includes("door_edit")) ?? "";
      const doorDialog = dialogs.find((s) => s.includes("add_label_with_icon|big|`wEdit Door``")) ?? "";
      check("the Password Door's wrench window asks for the password instead of 'Is open to public'",
        pwDialog.includes("add_text_input|door_password|Password||24|") && !pwDialog.includes("checkbox_locked"), pwDialog.slice(0, 300));
      check("an ordinary door's window keeps 'Is open to public' and has no password", doorDialog.includes("checkbox_locked") && !doorDialog.includes("door_password"), doorDialog.slice(0, 200));
      const blob = await waitUntil(async () => { const [[r]] = await conn.query("SELECT doors FROM world WHERE name = ?", [W]); const b = r?.doors ? Buffer.from(r.doors) : null; return b && b.toString("latin1").includes("Secret1") ? b : null; }, 20000);
      check("doors are saved in format -2 with the Password Door's password (trimmed)", blob && blob.readInt32LE(0) === -2 && blob.toString("latin1").includes("Secret1") && !blob.toString("latin1").includes(" Secret1"),
        blob ? blob.toString("latin1").replace(/[^\x20-\x7e]/g, ".").slice(0, 160) : "no record");
      const tiles = await tilesOf(conn, W);
      check("the Password Door's tile carries no password (public, label only)", tiles[PW.y * 100 + PW.x]?.door?.label === "Secret" && tiles[PW.y * 100 + PW.x]?.door?.flags === 0
        && !JSON.stringify(tiles[PW.y * 100 + PW.x]).includes("Secret1"), JSON.stringify(tiles[PW.y * 100 + PW.x]));

      await session(st1(P), 2500);
      const viaA = await session([...joinW(P, W), NOOP, gpk(7, 0, A.x, A.y), NOOP, NOOP, "action|quit\n"], 10000);
      check("a door to ':ID' moves the player onto that door in the same world and frees the camera and the player",
        at32(viaA.raw, B) && freed(viaA.raw), JSON.stringify(setPos(viaA.raw)) + ` B=${px(B)}`);
      await session(st1(P), 2500);
      const viaB = await session([...joinW(P, W), NOOP, gpk(7, 0, B.x, B.y), NOOP, NOOP, "action|quit\n"], 10000);
      check("a door without a destination leads to the white door (and frees the player)", at32(viaB.raw, { x: d.x, y: d.y }) && freed(viaB.raw), JSON.stringify(setPos(viaB.raw)));

      await session(st1(P), 2500);
      const viaPW = await session([...joinW(P, W), NOOP, gpk(7, 0, PW.x, PW.y), NOOP,
        dlgAt("password_reply", PW, "password|nope\n"), NOOP,
        gpk(7, 0, PW.x, PW.y), NOOP, dlgAt("password_reply", PW, "password|secret1\n"), NOOP, NOOP, "action|quit\n"], 14000);
      const pwText = viaPW.join("\n");
      const asks = variantCalls(viaPW.raw).filter((c) => c[0] === "OnDialogRequest" && String(c[1]).includes("end_dialog|password_reply|Cancel|OK|"));
      check("the Password Door asks for the password (and frees the player for the window)",
        asks.length === 2 && String(asks[0][1]).includes("The door requires a password.") && String(asks[0][1]).includes("add_text_input|password|Password||24|") && freed(viaPW.raw), String(asks[0]?.[1] ?? "").slice(0, 200));
      check("a wrong password says so; the right one, in any case, opens it and takes the player to ':BB'",
        /Wrong password!/.test(pwText) && /The door opens!/.test(pwText) && at32(viaPW.raw, B), JSON.stringify(setPos(viaPW.raw)));
      const [events] = await conn.query("SELECT kind FROM security_events WHERE growid = ?", [P]);
      check("answering the password window is no security event", !events.some((e) => /FORGED|TAMPERED/.test(String(e.kind))), JSON.stringify(events));

      await session(st1(P), 2500);
      const viaPT = await session([...joinW(P, W), NOOP, gpk(7, 0, PT.x, PT.y), NOOP, NOOP, NOOP, "action|quit\n"], 14000);
      const ptText = viaPT.join("\n");
      check("a portal to 'WORLD:ID' enters that world on the door with that ID",
        new RegExp(`World \`w${W2}\`\` (.*)?entered`).test(ptText) && at32(viaPT.raw, C), JSON.stringify(setPos(viaPT.raw)) + ` C=${px(C)}`);

      /* The Heroman Cape (old Growtopia): a Double Jump cape like the others */
      await session(st1(P), 2500);
      const cape = await session([...joinW(P, W), gpk(10, 350, 0, 0), NOOP, "action|quit\n"], 9000);
      const capeStates = cape.raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 20).map((b) => b.readInt32LE(24));
      check("the Heroman Cape gives Double Jump", capeStates.some((n) => (n & 2) !== 0) && /You can jump in mid-air!/.test(cape.join("\n")), JSON.stringify(capeStates));
    } finally {
      await conn.query("DELETE FROM security_events WHERE growid = ?", [P]);
      await cleanup(conn, tag, [W, W2], [P]);
    }
  }

  /* THE g-VIRUS SPREADS (Growtopia): a zombie's punch infects the player standing on the punched tile */
  /*
    GHOSTS: a Ghost-In-A-Jar releases one (its touch: Slimed!), a Neutron
    Power Glove with a Neutron Pack punches one away, a Mind-Ghost-In-A-Jar
    releases a Mind Ghost, a Ghost-Be-Gone clears the world, a Ghost Jar
    sucks in the ghost above it (a Ghost-In-A-Jar for its owner) and a world
    nobody visited for days is haunted.
  */
  if (runStage(73)) {
    console.log("\n73. Stage: ghosts (Ghost-In-A-Jar, Slimed!, Neutron Power Glove, Mind Ghost, Ghost-Be-Gone, Ghost Jar, a haunted world)");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const G = "Gh" + tag, A = "Ga" + tag, W = "GH" + tag.toUpperCase(), WA = "GA" + tag.toUpperCase();
    const say = (text) => `action|input\n|text|${text}\n`;
    const npcs = (raw) => (raw ?? []).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x22)
      .map((b) => ({ type: b[5], id: b[6], ev: b[7], x: b.readFloatLE(28), y: b.readFloatLE(32), a: b.readInt32LE(48), b: b.readInt32LE(52) }));
    const npcPunch = (id, type = 1) => { const b = Buffer.alloc(60); b.writeUInt32LE(4, 0); b[4] = 0x22; b[5] = type; b[6] = id; b[7] = 8; return b; };
    const adminEvents = async (mode) => { await session(st1(A, "ADMIN"), 2500); await session([...joinW(A, WA), say(`/event halloween ${mode}`), say(`/event winterfest ${mode}`), NOOP, "action|quit\n"], 8000); };
    try {
      await grant(conn, tag, [[G, 3722, 4], [G, 6080, 2], [G, 6066, 1], [G, 3720, 2], [G, 6086, 1], [G, 3714, 1], [G, 242, 15], [G, 3898, 1]]);
      await warmUp(G, W);
      await warmUp(A, WA);
      await adminEvents("off"); // @note the regular forms: Halloween Week shows Ghost Sharks, WinterFest its own ghost
      const d = await doorOf(conn, W);
      const T = { x: d.x + d.dx, y: d.y };

      /* A ghost out of the jar, and its touch */
      await session(st1(G), 2500);
      const sa = await session([...joinW(G, W), NOOP, gpk(3, 3722, T.x, T.y), movePk(T.x * 32, T.y * 32), NOOP, NOOP, "action|quit\n"], 10000, 1000);
      const ea = npcs(sa.raw), at = sa.join("\n");
      check("a Ghost-In-A-Jar releases a Ghost on the tile (NPC packet: add, type 1, centre of the tile)",
        ea.some((n) => n.ev === 2 && n.type === 1 && n.id === 1 && n.x === T.x * 32 + 16 && n.y === T.y * 32 + 16), JSON.stringify(ea.slice(0, 4)));
      check("its touch: Slimed! for 6 seconds, with the attack face", /covered in ectoplasm! \(`\$Slimed!`` mod added/.test(at) && ea.some((n) => n.ev === 3 && n.id === 1 && n.b === 700), at.replace(/\s+/g, " ").slice(-300));

      /* Neutron Power Glove, Mind Ghost, Ghost-Be-Gone, Ghost Jar */
      await session(st1(G), 2500);
      const sb = await session([...joinW(G, W), NOOP, gpk(10, 6086, 0, 0), gpk(10, 3714, 0, 0),
        gpk(3, 3722, T.x, T.y), npcPunch(2), gpk(3, 6080, T.x, T.y), gpk(3, 6066, T.x, T.y),
        gpk(3, 3720, T.x, T.y), gpk(3, 3722, T.x, T.y), NOOP, NOOP, NOOP, "action|quit\n"], 18000, 1000);
      const eb = npcs(sb.raw), bt = sb.join("\n");
      const id2 = eb.filter((n) => n.id === 2 && [2, 4, 7].includes(n.ev)).map((n) => `${n.ev}:${n.type}`);
      check("the first ghost is drawn again for whoever comes in", eb.some((n) => n.ev === 2 && n.id === 1 && n.type === 1));
      check("a Neutron Power Glove + Neutron Pack punch makes the ghost disappear", id2.slice(0, 2).join(",") === "2:1,7:1", id2.join(","));
      check("a Mind-Ghost-In-A-Jar releases a Mind Ghost (type 12)", id2[2] === "2:12", id2.join(","));
      check("Ghost-Be-Gone removes every ghost", id2[3] === "7:12" && eb.some((n) => n.ev === 7 && n.id === 1) && /All the ghosts are gone!/.test(bt), id2.join(","));
      check("a Ghost Jar is placed (type 2) and sucks in the ghost above it", eb.some((n) => n.ev === 2 && n.type === 2 && n.id === 1) && id2.slice(4).join(",") === "2:1,4:1"
        && eb.some((n) => n.ev === 1 && n.type === 2 && n.id === 1) && /You caught a ghost!/.test(bt), id2.join(","));
      const after = await waitUntil(async () => (await invOf(conn, G, 3722)) === 2 ? true : null, 8000);
      check("the jars are used up and the catch is a Ghost-In-A-Jar", Boolean(after) && (await invOf(conn, G, 6080)) === 1 && (await invOf(conn, G, 6066)) === 0 && (await invOf(conn, G, 3720)) === 1,
        `3722=${await invOf(conn, G, 3722)} 6080=${await invOf(conn, G, 6080)} 6066=${await invOf(conn, G, 6066)} 3720=${await invOf(conn, G, 3720)}`);

      /* A world nobody entered for 10 days is haunted */
      const row = await waitUntil(async () => { const [[r]] = await conn.query("SELECT last_visit, ghosts FROM world_ghosts WHERE world=?", [W]); return r && Number(r.last_visit) > 0 ? r : null; }, 8000);
      check("the visit is stamped when the world empties", Boolean(row) && row.ghosts === "", JSON.stringify(row));
      await conn.query("UPDATE world_ghosts SET last_visit=? WHERE world=?", [Math.floor(Date.now() / 1000) - 10 * 86400, W]);
      await session(st1(G), 2500);
      const sc = await session([...joinW(G, W), NOOP, NOOP, "action|quit\n"], 7000);
      const haunted = npcs(sc.raw).filter((n) => n.ev === 2 && [1, 12].includes(n.type));
      check("an abandoned world is haunted (1 ghost + 1 every 2 days, Mind Ghosts among them)", haunted.length >= 6 && haunted.length <= 25, `${haunted.length} ghosts`);

      /* Halloween Week: the haunting shows Ghost Sharks, but a jar's ghost stays a Ghost / Mind Ghost */
      await adminEvents("on");
      await session(st1(G), 2500);
      const sd = await session([...joinW(G, W), NOOP, gpk(3, 3722, T.x, T.y), gpk(3, 6080, T.x - 2 * d.dx, T.y), NOOP, "action|quit\n"], 10000, 1000);
      const ed = npcs(sd.raw).filter((n) => n.ev === 2);
      const fresh = ed.filter((n) => n.x === T.x * 32 + 16 || n.x === (T.x - 2 * d.dx) * 32 + 16);
      check("in Halloween Week the haunting shows Ghost Sharks, the jars still release a Ghost and a Mind Ghost",
        ed.filter((n) => n.type === 6).length >= 6 && fresh.some((n) => n.type === 1) && fresh.some((n) => n.type === 12), JSON.stringify(ed.map((n) => n.type)));

      /* Telephone 52368, the B.O.O.: 15 World Locks and every ghost of the world is gone */
      await session(st1(G), 2500);
      const PH = { x: d.x - d.dx, y: d.y };
      const sbo = await session([...joinW(G, W), NOOP, gpk(3, 3898, PH.x, PH.y), gpk(3, 32, PH.x, PH.y), dlgAt("use_phone", PH, "dial|52368\n"),
        "action|dialog_return\ndialog_name|phone_boo\nbuttonClicked|clear\n", NOOP, "action|quit\n"], 12000, 1000);
      const bt2 = sbo.join("\n");
      const dies = npcs(sbo.raw).filter((n) => n.ev === 7).length;
      check("52368 on the Telephone: the B.O.O. clears every ghost for 15 World Locks", /Battlers Of the Otherworldly/.test(bt2) && /The B\.O\.O\. team swept through/.test(bt2) && dies >= 6
        && (await waitUntil(async () => (await invOf(conn, G, 242)) === 0 ? true : null, 8000)) === true, `dies=${dies} wl=${await invOf(conn, G, 242)} ${bt2.replace(/\s+/g, " ").slice(-200)}`);
    } finally {
      await adminEvents("auto").catch(() => {});
      await conn.query("DELETE FROM world_ghosts WHERE world IN (?, ?)", [W, WA]);
      await cleanup(conn, tag, [W, WA], [G, A]);
    }
  }

  /*
    THE BACKPACK'S WORN MARKS AND ROLE SKINS: every slot of the inventory packet
    is u16 item, u8 count, u8 flags (0x01 worn) - a worn item keeps its tick when
    the backpack is sent again; "Select a role skin" (action|setRoleSkin) shows
    the skin to the whole world for staff and nothing for a player.
  */
  if (runStage(74)) {
    console.log("\n74. Stage: worn marks in the backpack, role skins");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "Wm" + tag, S = "Wn" + tag, W = "WM" + tag.toUpperCase();
    const say = (text) => `action|input\n|text|${text}\n`;
    const inventories = (raw) => (raw ?? []).filter((b) => b.length > 67 && b.readUInt32LE(0) === 4 && b[4] === 0x09).map((b) => {
      const n = b.readInt16LE(65), out = [];
      for (let i = 0; i < n && 67 + i * 4 + 4 <= b.length; i++) out.push({ id: b.readInt16LE(67 + i * 4), count: b[69 + i * 4], flags: b[70 + i * 4] });
      return out;
    });
    try {
      await grant(conn, tag, [[P, 3718, 1], [P, 2, 5], [P, 15276, 1]]);
      await warmUp(P, W);
      await warmUp(S, W);
      await session(st1(P), 2500);
      await session([...joinW(P, W), NOOP, gpk(10, 3718, 0, 0), NOOP, "action|quit\n"], 8000);
      await session(st1(P), 2500);
      const back = await session([...joinW(P, W), NOOP, say("/time"), NOOP, "action|setRoleSkin\nroleType|2\n", NOOP, "action|quit\n"], 10000);
      const inv = inventories(back.raw).at(-1) ?? [];
      check("the backpack sent again marks the worn Rubber Boots (flags 0x01) and leaves the Dirt unmarked",
        inv.some((s) => s.id === 3718 && s.flags === 1 && s.count === 1) && inv.some((s) => s.id === 2 && s.flags === 0 && s.count === 5), JSON.stringify(inv.slice(0, 8)));
      check("a player can't pick a role skin that isn't unlocked", !variantCalls(back.raw).some((c) => c[0] === "OnChangeRoleSkin"));
      /* Ash's Blade in the hand: punch effect 237, the renderer's own punch (the swing plays only on it) */
      await session(st1(P), 2500);
      const blade = await session([...joinW(P, W), NOOP, gpk(10, 15276, 0, 0), NOOP, "action|quit\n"], 8000);
      const effects = blade.raw.filter((b) => b.length >= 12 && b.readUInt32LE(0) === 4 && b[4] === 0x14).map((b) => b[5]);
      check("Ash's Blade in the hand punches with effect 237 (its renderer's swing)", effects.includes(237), JSON.stringify(effects));
      await session(st1(S, "ADMIN"), 2500);
      const staff = await session([...joinW(S, W), NOOP, "action|setRoleSkin\nroleType|3\n", NOOP, "action|quit\n"], 8000);
      const calls = variantCalls(staff.raw).filter((c) => c[0] === "OnChangeRoleSkin");
      check("staff pick a role skin: OnChangeRoleSkin(3) on their netID", calls.some((c) => Number(c[1]) === 3), JSON.stringify(calls));
      const row = await waitUntil(async () => { const [[r]] = await conn.query("SELECT role_skin FROM peer WHERE growid=?", [S]); return Number(r?.role_skin) === 3 ? r : null; }, 8000);
      check("the role skin is kept with the account", Boolean(row), JSON.stringify(row));
    } finally {
      await cleanup(conn, tag, [W], [P, S]);
    }
  }

  /*
    CONSUMABLES, FIRST WAVE: the Ultra World Spray grows every tree of the
    owner's world, Growlectables give "Food: Delectable", plain food says YUM,
    a crafting ingredient says what it is for (and stays in the backpack).
  */
  if (runStage(75)) {
    console.log("\n75. Stage: world sprays, Growlectables, plain food, ingredients");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "Cw" + tag, W = "CW" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[P, 242, 1], [P, 3, 2], [P, 12600, 1], [P, 6910, 1], [P, 4982, 1], [P, 3318, 1]]);
      await warmUp(P, W);
      const d = await doorOf(conn, W);
      const L = { x: d.x - d.dx, y: d.y }, A = { x: d.x + 2 * d.dx, y: d.y }, B = { x: d.x + 3 * d.dx, y: d.y };
      await session(st1(P), 2500);
      const res = await session([...joinW(P, W), NOOP, gpk(3, 242, L.x, L.y), gpk(3, 3, A.x, A.y), gpk(3, 3, B.x, B.y), NOOP,
        gpk(3, 12600, A.x, A.y), gpk(3, 6910, d.x, d.y), gpk(3, 4982, d.x, d.y), gpk(3, 3318, d.x, d.y), NOOP, "action|quit\n"], 16000, 1000);
      const t = res.join("\n");
      check("the Ultra World Spray grows every tree of the owner's world", /You sprayed the world with `2Ultra World Spray``: `22`` trees grew!/.test(t), t.replace(/\s+/g, " ").slice(-300));
      check("Growlectables: Food: Delectable for 30 minutes", /25% chance of double Growtokens from Daily Quests\. \(`\$Food: Delectable`` mod added, `\$30 mins`` left\)/.test(t));
      check("an Orange is eaten: YUM!", /YUM!/.test(t) && (await invOf(conn, P, 4982)) === 0);
      check("a Silk Thread is an ingredient and stays in the backpack", /Silk Thread - Red`` is a crafting ingredient/.test(t) && (await invOf(conn, P, 3318)) === 1);
      check("the spray and the Growlectables are used up", (await invOf(conn, P, 12600)) === 0 && (await invOf(conn, P, 6910)) === 0);
    } finally {
      await cleanup(conn, tag, [W], [P]);
    }
  }

  /*
    CONSUMABLES, SECOND WAVE: the Role Up food buffs (30 minutes, 39 under
    Glutton's Gazpacho), the Composer's Cookie's music notes (second flag word
    0x10000 of the character state), Gemmin' Juice, and the Flashback Flan
    taking a block of your own world back into the backpack.
  */
  if (runStage(76)) {
    console.log("\n76. Stage: Role Up food buffs, Composer's Cookie, Gemmin' Juice, Flashback Flan");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "Cf" + tag, W = "CF" + tag.toUpperCase();
    const states = (raw) => (raw ?? []).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14).map((b) => b.readUInt32LE(16));
    try {
      await grant(conn, tag, [[P, 242, 1], [P, 2, 3], [P, 6908, 1], [P, 6914, 1], [P, 6912, 1], [P, 6906, 1], [P, 4348, 1], [P, 6916, 1], [P, 7130, 1]]);
      await warmUp(P, W);
      const d = await doorOf(conn, W);
      const L = { x: d.x - d.dx, y: d.y }, A = { x: d.x + 2 * d.dx, y: d.y };
      await session(st1(P), 2500);
      const res = await session([...joinW(P, W), NOOP, gpk(3, 242, L.x, L.y), gpk(3, 2, A.x, A.y), NOOP,
        gpk(3, 6908, d.x, d.y), gpk(3, 6914, d.x, d.y), gpk(3, 6912, d.x, d.y), gpk(3, 6906, d.x, d.y), gpk(3, 4348, d.x, d.y),
        gpk(3, 6916, A.x, A.y), gpk(3, 7130, d.x, d.y), NOOP, "action|quit\n"], 19000, 1000);
      const t = res.join("\n");
      check("Glutton's Gazpacho: Food: Buff Duration", /Increase the duration of food buffs by 30% \(`\$Food: Buff Duration`` mod added, `\$30 mins`` left\)/.test(t), t.replace(/\s+/g, " ").slice(-300));
      check("Gemonade under the Gazpacho: Sparkling Gems for 39 minutes", /Get extra gems from a variety of actions! \(`\$Sparkling Gems`` mod added, `\$39 mins`` left\)/.test(t));
      check("Skill Spice: Spicey Skills", /`\$Spicey Skills`` mod added/.test(t));
      check("Composer's Cookie: the music notes (second flag word 0x10000)", /`\$Food: Flavorsome Music`` mod added/.test(t) && states(res.raw).some((f) => (f & 0x10000) !== 0), JSON.stringify(states(res.raw)));
      check("a Growmoji item tells its code: (ghost)", /You can use the `w\(ghost\)`` Growmoji now!/.test(t));
      check("Gemmin' Juice: Gem Bonus", /Chance of bonus gems from breaking blocks! \(`\$Gem Bonus`` mod added/.test(t));
      const back = await waitUntil(async () => (await invOf(conn, P, 2)) === 3 ? true : null, 8000);
      const tiles = await tilesOf(conn, W);
      check("the Flashback Flan takes the Dirt back into the backpack", /Time rewinds!`` The `wDirt`` is back in your backpack/.test(t) && Boolean(back) && (await invOf(conn, P, 6916)) === 0,
        `dirt=${await invOf(conn, P, 2)} tile=${tiles[A.y * 100 + A.x]?.fg}`);
    } finally {
      await cleanup(conn, tag, [W], [P]);
    }
  }

  /*
    SPIRIT BOARDS (B.O.O. Update): alone the planchette wobbles; with two
    players at the board the spirit names an item (first letter, how many must
    wear it, rarity, a seed) and, once it is worn, a mood every one of them
    must show with an emote - then ghosts slip out. The Dark Spirit Board is
    the world owner's; Containment Field Power Nodes are powered with a
    Ghost-In-A-Jar and four powered nodes at a rectangle's corners make a
    field; an EctoJuicer is drunk for an extra Boss Goo.
  */
  if (runStage(77)) {
    console.log("\n77. Stage: Spirit Board, Dark Spirit Board, Containment Field Power Nodes, EctoJuicer");
    const { ItemsDat } = await import("grow-items");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const O = "So" + tag, B = "Sb" + tag, W = "SB" + tag.toUpperCase();
    const say = (text) => `action|input\n|text|${text}\n`;
    const npcs = (raw) => (raw ?? []).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x22)
      .map((b) => ({ type: b[5], id: b[6], ev: b[7], x: b.readFloatLE(24), y: b.readFloatLE(28) }));
    const dialogs = (seen) => variantCalls(seen.raw).filter((c) => c[0] === "OnDialogRequest").map((c) => String(c[1]));
    const EMOTES = ["/no", "/cheer", "/wave", "/rolleyes", "/idk", "/dance", "/fold", "/furious", "/yes", "/love"];
    try {
      await grant(conn, tag, [[O, 6062, 4], [O, 6060, 1], [O, 242, 1], [O, 6084, 4], [O, 3722, 4], [O, 6096, 1]]);
      await warmUp(O, W);
      await warmUp(B, W);
      const d = await doorOf(conn, W);
      const boards = [2, 3, -2, -3].map((k) => ({ x: d.x + k * d.dx, y: d.y }));

      /* Alone: the planchette only wobbles */
      await session(st1(O), 2500);
      const alone = await session([...joinW(O, W), NOOP, ...boards.map((T) => gpk(3, 6062, T.x, T.y)), gpk(3, 32, boards[0].x, boards[0].y), NOOP, "action|quit\n"], 14000, 1000);
      check("alone at a Spirit Board the planchette wobbles (\"Perhaps you need more people to help.\")",
        dialogs(alone).some((t) => t.includes("The planchette wobbles and then remains still...") && t.includes("Perhaps you need more people to help.") && t.includes("end_dialog|spirit_board|")),
        dialogs(alone).join(" | ").slice(0, 300));

      /* Two at the boards: the questions and every board's clues */
      await session(st1(O), 2500);
      await session(st1(B), 2500);
      const asks = boards.flatMap((T) => [gpk(3, 32, T.x, T.y), dlgAt("spirit_board", T, "buttonClicked|require\n"), dlgAt("spirit_board", T, "buttonClicked|item\n"),
        dlgAt("spirit_board", T, "buttonClicked|made\n"), dlgAt("spirit_board", T, "buttonClicked|bring\n")]);
      const [, two] = await Promise.all([
        childSession([...joinW(B, W), ...Array(18).fill(NOOP), "action|quit\n"], 34000),
        session([...joinW(O, W), NOOP, NOOP, NOOP, ...asks, NOOP, "action|quit\n"], 32000, 1000),
      ]);
      const dl = dialogs(two);
      check("with two at the board the spirit answers: \"Ask your questions.\" (What do you require of us? / How can we bring you here?)",
        dl.some((t) => t.includes("The planchette slowly comes to life and begins to drift across the board...") && t.includes("add_button|require|What do you require of us?|")
          && t.includes("add_button|bring|How can we bring you here?|")), dl.join(" | ").slice(0, 300));
      check("\"What do you require of us?\": an item must be worn", dl.some((t) => t.includes("I need a specific item to be worn to build up enough energy for me to come over.") && t.includes("add_button|item|What item do we need?|")));
      const clues = dl.filter((t) => t.includes("It begins with"));
      const parse = (t) => ({
        letter: /It begins with `w(.)``/.exec(t)?.[1], wearers: /`w(One|\d+)`` of you must wear it/.exec(t)?.[1],
        rarity: Number(/Its rarity is `w(\d+)``/.exec(t)?.[1]), seed: /It is made with a `w([^`]+)``/.exec(t)?.[1],
      });
      const parsed = clues.map(parse);
      check("the item's clues: its first letter, how many must wear it, its rarity and a seed it is spliced from",
        clues.length === 8 && parsed.every((c) => c.letter && c.wearers && c.rarity > 0 && c.rarity <= 50 && (c.seed ?? "").length > 0), JSON.stringify(parsed.slice(0, 2))); // @note an ingredient may be a Magic Egg, not only a Seed
      check("\"How can we bring you here?\" before it is worn: not enough energy", dl.filter((t) => t.includes("There is not enough energy here for me to come over.")).length === 4);

      /* Which item: the clothes that fit the clues (a board whose clues fit only one) */
      await session(st1(O), 2500);
      const run = await session([st2(O), NOOP, "action|refresh_item_data\n", NOOP, NOOP, NOOP, "action|quit\n"], 26000);
      const packet = run.raw.find((b) => b.length > 1_000_000 && b.readUInt32LE(0) === 4 && b[4] === 0x10);
      const dat = new ItemsDat([...packet.subarray(60)]);
      await dat.decode();
      const all = [...dat.meta.items.values()];
      const fits = (c) => all.filter((it) => Number(it.type) === 20 && Number(it.rarity) === c.rarity && String(it.name ?? "").toUpperCase().startsWith(c.letter)
        && all.some((s) => Number(s.id) === Number(it.id) + 1 && Number(s.type) === 19));
      const pick = boards.map((T, i) => ({ T, clue: parsed[i * 2], items: parsed[i * 2] ? fits(parsed[i * 2]) : [] })).find((b) => b.items.length === 1);
      check("one of the boards' clues names a single item", Boolean(pick), JSON.stringify(boards.map((_, i) => parsed[i * 2] ? fits(parsed[i * 2]).map((it) => it.name) : [])));
      if (pick) {
        const item = Number(pick.items[0].id), T = pick.T;
        await grant(conn, tag, [[O, item, 1], [B, item, 1]]);
        await warmUp(O, W);
        await warmUp(B, W);
        await session(st1(O), 2500);
        await session(st1(B), 2500);
        const cycle = (n) => Array(n).fill(EMOTES).flat().map((e) => say(e));
        const [, done] = await Promise.all([
          childSession([...joinW(B, W), NOOP, NOOP, NOOP, gpk(10, item, 0, 0), NOOP, NOOP, ...cycle(4), NOOP, "action|quit\n"], 40000, 0, 900),
          session([...joinW(O, W), NOOP, NOOP, NOOP, gpk(10, item, 0, 0), NOOP, gpk(3, 32, T.x, T.y), dlgAt("spirit_board", T, "buttonClicked|bring\n"), ...cycle(4), NOOP, NOOP, "action|quit\n"], 42000, 900),
        ]);
        const dt = done.join("\n"), riddle = dialogs(done).find((t) => t.includes("The mood in the room needs to match mine..."));
        const out = npcs(done.raw).filter((n) => n.ev === 2 && (n.type === 1 || n.type === 12));
        check("wearing it, \"How can we bring you here?\" gives the mood riddle", Boolean(riddle),
          `${pick.items[0].name} (${item}) ${JSON.stringify(pick.clue)}: ` + dialogs(done).join(" | ").replace(/\n/g, " / ").slice(0, 600));
        check("everyone showing the mood together lets 1-5 Ghosts / Mind Ghosts out of the board",
          /slips? through from the Other Side!/.test(dt) && out.length >= 1 && out.length <= 5, `${out.length} ghosts; ${dt.replace(/\s+/g, " ").slice(-200)}`);
      }

      /* The Dark Spirit Board is the world owner's; five must be at it */
      const DK = { x: d.x - d.dx, y: d.y - 2 }, L = { x: d.x - d.dx, y: d.y - 3 };
      await session(st1(O), 2500);
      const dark = await session([...joinW(O, W), NOOP, gpk(3, 6060, DK.x, DK.y), NOOP, gpk(3, 242, L.x, L.y), NOOP, gpk(3, 6060, DK.x, DK.y), NOOP, gpk(3, 32, DK.x, DK.y), NOOP, "action|quit\n"], 14000, 1000);
      const dkt = dark.join("\n");
      const tiles = await waitUntil(async () => { const t = await tilesOf(conn, W); return t[DK.y * 100 + DK.x]?.fg === 6060 ? t : null; }, 10000);
      check("a Dark Spirit Board can't be placed in a world without an owner; the owner places it",
        /Only the owner of a world can place a `wDark Spirit Board``, for safety reasons\./.test(dkt) && Boolean(tiles), dkt.replace(/\s+/g, " ").slice(-200));
      check("the Dark Spirit Board needs more than one at it", dialogs(dark).some((t) => t.includes("`wDark Spirit Board``") && t.includes("Perhaps you need more people to help.")));

      /* Containment Field Power Nodes: a Ghost-In-A-Jar powers one; four at a rectangle's corners make a field */
      const N = [{ x: d.x + 2 * d.dx, y: d.y - 2 }, { x: d.x + 5 * d.dx, y: d.y - 2 }, { x: d.x + 2 * d.dx, y: d.y - 4 }, { x: d.x + 5 * d.dx, y: d.y - 4 }];
      await session(st1(O), 2500);
      const nodes = await session([...joinW(O, W), NOOP, ...N.map((n) => gpk(3, 6084, n.x, n.y)), NOOP, ...N.map((n) => gpk(3, 3722, n.x, n.y)), NOOP,
        gpk(3, 6096, d.x, d.y), NOOP, "action|quit\n"], 18000, 900);
      const nt = nodes.join("\n");
      const updates = nodes.raw.filter((b) => b.length > 60 && b.readUInt32LE(0) === 4 && b[4] === 0x05);
      const extraOf = (b) => { const i = b.indexOf(0x43, 60); return i > 0 && i + 9 <= b.length ? { left: b.readUInt32LE(i + 1), n: b.readUInt32LE(i + 5) } : null; };
      const fieldDrawn = updates.map(extraOf).some((e) => e && e.left > 0 && e.left <= 60 && e.n === 3);
      check("a Ghost-In-A-Jar powers a Containment Field Power Node (the jar is used up, no ghost comes out)",
        (nt.match(/hums with ghostly power!/g) ?? []).length >= 4
        /* no ghost appears at a node (the seance's ghosts already flying in the world are drawn for one who comes in - not counted) */
        && !npcs(nodes.raw).some((n) => n.ev === 2 && n.type === 1 && N.some((t) => Math.abs(n.x - (t.x * 32 + 16)) < 40 && Math.abs(n.y - (t.y * 32 + 16)) < 40))
        && (await waitUntil(async () => (await invOf(conn, O, 3722)) === 0 ? true : null, 8000)) === true,
        `hums=${(nt.match(/hums with ghostly power!/g) ?? []).length} adds=${JSON.stringify(npcs(nodes.raw).filter((n) => n.ev === 2))} jars=${await invOf(conn, O, 3722)}`);
      check("four powered nodes at a rectangle's corners make a field (each node's data: seconds of power, the 3 other corners)", fieldDrawn,
        JSON.stringify(updates.map(extraOf).filter(Boolean).slice(-4)));
      check("the EctoJuicer: Ectojuiced (an extra Boss Goo from the next Boss Ghost)", /`\$Ectojuiced`` mod added/.test(nt));
    } finally {
      await conn.query("DELETE FROM world_ghosts WHERE world = ?", [W]);
      await cleanup(conn, tag, [W], [O, B]);
    }
  }

  /*
    STEAM: landing on a Steam Stomper (tile activate) shoots a jet down, a
    Steam Revolver one up; the server runs the jet and tells the clients what
    it does - a Spirit Storage Unit stores the Ghosts-In-A-Jar dropped on it
    (and a Boss Goo overloads it into a prize), a Steam Door opens, a Steam
    Lamp lights, a Steam Valve sends it out of its bigger side and flips.
  */
  if (runStage(78)) {
    console.log("\n78. Stage: steam (Stomper, Revolver, tubes, Spirit Storage Unit, door, lamp, valve)");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "St" + tag, W = "ST" + tag.toUpperCase();
    const steam = (raw) => (raw ?? []).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x20)
      .map((b) => ({ what: b[7], x: b.readInt32LE(48), y: b.readInt32LE(52) }));
    const drop = (id, n) => [`action|drop\n|itemID|${id}\n`, `action|dialog_return\ndialog_name|drop_item\nitemID|${id}\ncount|${n}\n`];
    try {
      await grant(conn, tag, [[P, 242, 1], [P, 3722, 23], [P, 6078, 1], [P, 3270, 3], [P, 3496, 1], [P, 3260, 2], [P, 3724, 1], [P, 3286, 1], [P, 3770, 1], [P, 3280, 1]]);
      await warmUp(P, W);
      const d = await doorOf(conn, W);
      const at = (k, up = 0) => ({ x: d.x + k * d.dx, y: d.y - up });
      const L = at(-1, 3), STAND = at(1), SSUt = at(2), TUBE = at(3), STOMP = at(3, 1);
      const S2 = at(-3, 3), DOOR = at(-3, 2), REV = at(-5, 2), LAMP = at(-5, 3), S3 = at(2, 4), VALVE = at(2, 3), OUT = at(3, 3); // @note within reach of the door
      await session(st1(P), 2500);
      const build = await session([...joinW(P, W), NOOP, gpk(3, 242, L.x, L.y), gpk(3, 3724, SSUt.x, SSUt.y), gpk(3, 3260, TUBE.x, TUBE.y), gpk(3, 3270, STOMP.x, STOMP.y),
        gpk(3, 3270, S2.x, S2.y), gpk(3, 3286, DOOR.x, DOOR.y), gpk(3, 3496, REV.x, REV.y), gpk(3, 3770, LAMP.x, LAMP.y),
        gpk(3, 3270, S3.x, S3.y), gpk(3, 3280, VALVE.x, VALVE.y), gpk(3, 3260, OUT.x, OUT.y), NOOP,
        movePk(STAND.x * 32, STAND.y * 32, d.dx < 0), NOOP, ...drop(3722, 3), NOOP,
        gpk(7, 0, STOMP.x, STOMP.y), NOOP, NOOP, gpk(7, 0, S2.x, S2.y), gpk(7, 0, REV.x, REV.y), gpk(7, 0, S3.x, S3.y), NOOP, NOOP, gpk(7, 0, S3.x, S3.y), NOOP, NOOP, "action|quit\n"], 32000, 1000);
      const ev = steam(build.raw);
      const has = (what, t) => ev.some((e) => e.what === what && e.x === t.x && e.y === t.y);
      check("landing on a Steam Stomper shoots steam (PACKET_STEAM 0 at the stomper)", has(0, STOMP), JSON.stringify(ev.slice(0, 6)));
      check("the jet goes down the tube and into the Spirit Storage Unit beside it (20: stored)", has(20, SSUt), JSON.stringify(ev));
      const row = await waitUntil(async () => { const [[r]] = await conn.query("SELECT ghosts FROM world_ssu WHERE world = ? AND idx = ?", [W, SSUt.y * 100 + SSUt.x]); return r && Number(r.ghosts) === 3 ? r : null; }, 8000);
      check("the 3 Ghosts-In-A-Jar dropped on it are stored (15%), the jars are gone from the floor", Boolean(row)
        && build.raw.some((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x0e && b.readInt32LE(8) === -2), JSON.stringify(row));
      check("steam opens a Steam Door (4), lights a Steam Lamp from below (23)", has(4, DOOR) && has(23, LAMP) && has(16, REV), JSON.stringify(ev));
      const valve = ev.filter((e) => e.x === VALVE.x && e.y === VALVE.y).map((e) => e.what);
      check("a Steam Valve sends the steam out of its bigger side and flips for the next time (1, then 2)", valve.join(",") === "1,2", valve.join(","));

      /* 20 more ghosts (100%), then a Boss Goo: "Is sure to overload any Spirit Storage Unit" */
      await session(st1(P), 2500);
      const full = await session([...joinW(P, W), NOOP, movePk(STAND.x * 32, STAND.y * 32, d.dx < 0), NOOP, ...drop(3722, 17), NOOP,
        gpk(7, 0, STOMP.x, STOMP.y), NOOP, NOOP, ...drop(6078, 1), NOOP, gpk(7, 0, STOMP.x, STOMP.y), NOOP, NOOP, "action|quit\n"], 18000, 1000);
      const fe = steam(full.raw), ft = full.join("\n");
      const tiles = await waitUntil(async () => { const t = await tilesOf(conn, W); return t[SSUt.y * 100 + SSUt.x]?.fg === 3726 ? t : null; }, 10000);
      check("at 100% a Boss Goo overloads the unit: it explodes (22) into a Destroyed Spirit Storage Unit and gives a prize",
        fe.some((e) => e.what === 22 && e.x === SSUt.x && e.y === SSUt.y) && Boolean(tiles) && /The Spirit Storage Unit overloaded at 100%!/.test(ft), ft.replace(/\s+/g, " ").slice(-300));

      /* Steam Engine: 100 degrees a Nuclear Fuel; from 500 it puffs steam every second toward the side it faces (18 right / 19 left) */
      const ENG = at(-2, 1);
      await grant(conn, tag, [[P, 3558, 1], [P, 3196, 7]]);
      await session(st1(P), 2500);
      const eng = await session([...joinW(P, W), NOOP, gpk(3, 3558, ENG.x, ENG.y), NOOP, ...Array(6).fill(gpk(3, 3196, ENG.x, ENG.y)), NOOP, NOOP, NOOP, NOOP, "action|quit\n"], 19000, 1000);
      const et = eng.join("\n"), puffs = steam(eng.raw).filter((e) => (e.what === 18 || e.what === 19) && e.x === ENG.x && e.y === ENG.y);
      check("a Steam Engine fed Nuclear Fuel heats up 100 degrees a fuel (cooling a degree a second) and makes steam from 500", /The Steam Engine heats up to (39\d|400) degrees/.test(et) && /The Steam Engine is at (59\d|5\d\d|600) degrees and making steam!/.test(et)
        && (await invOf(conn, P, 3196)) === 1, et.replace(/\s+/g, " ").slice(-300));
      check("a hot Steam Engine puffs steam every second (PACKET_STEAM 18/19 at the engine)", puffs.length >= 2, JSON.stringify(steam(eng.raw).slice(-6)));
    } finally {
      await conn.query("DELETE FROM world_steam_engine WHERE world = ?", [W]).catch(() => {});
      await conn.query("DELETE FROM world_ssu WHERE world = ?", [W]);
      await cleanup(conn, tag, [W], [P]);
    }
  }

  /* FOOD BUFFS (Cooking, holidays) and party snacks: each gives its own mod, as the wiki names it */
  if (runStage(79)) {
    console.log("\n79. Stage: food buffs wave 3, party and holiday snacks");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const P = "Fb" + tag, M = "Fm" + tag, W = "FB" + tag.toUpperCase();
    const MODS = [[4592, "Food: Fishy Gems"], [4594, "Food: Tree Growth"], [4596, "Food: Surgery XP"], [4598, "Food: Superhero Gems"],
      [4600, "Food: Fishing Skill"], [4604, "Food: Breaking Gems"], [4674, "Food: Pet Gems"], [4768, "Food: Consumable XP"], [5452, "Food: Triple XP"],
      [7464, "Food: Happy GROWCH"], [5984, "High Jump"], [7056, "Food: Ghostly XP"], [7466, "Food: Tree Decoration"], [5114, "Calm Nerves"],
      [7058, "Food: Purified Scythe"], [4258, "ON FIRE!!!"], [5262, "Neon Gum!"], [12152, "Janeway's Coffee: Speedy"], [14246, "Heart Cookies"],
      [12156, "Blood Truffle Biscuits with Sweet Radish Pie: Punch Damage"]];
    const OTHER = [4984, 11068, 10628, 4378, 6314, 4366];
    try {
      await grant(conn, tag, [...MODS.map(([id]) => [P, id, 1]), ...OTHER.map((id) => [P, id, 1])]);
      await warmUp(P, W);
      const d = await doorOf(conn, W);
      await session(st1(P), 2500);
      const res = await session([...joinW(P, W), NOOP, ...MODS.map(([id]) => gpk(3, id, d.x, d.y)), ...OTHER.map((id) => gpk(3, id, d.x, d.y)), NOOP, NOOP, "action|quit\n"], 40000, 900);
      const t = res.join("\n");
      const missing = MODS.filter(([, label]) => !t.includes("`$" + label + "`` mod added")).map(([id, label]) => `${id} ${label}`);
      check("every food buff gives its mod (Fishy Gems, Tree Growth, Surgery XP, Superhero Gems, Fishing Skill, Breaking Gems, Pet Gems, Consumable XP, Triple XP, Happy GROWCH, High Jump, Ghostly XP, Tree Decoration, Calm Nerves, Purified Scythe, ON FIRE!!!, Neon Gum!, Janeway's Speedy, Heart Cookies)",
        missing.length === 0, missing.join("; ") || "ok");
      check("food buffs last 30 minutes; Tea two minutes; Eggnog five", /Trees you plant grow 5% faster! \(`\$Food: Tree Growth`` mod added, `\$30 mins`` left\)/.test(t)
        && /Steady hands of a surgeon\. \(`\$Calm Nerves`` mod added, `\$2 mins`` left\)/.test(t) && /`\$Food: Tree Decoration`` mod added, `\$5 mins`` left/.test(t), t.replace(/\s+/g, " ").slice(-300));
      check("Crushed Ice freezes (Frozen for 2 seconds), Coconut Mocktail is REFRESHING, Date does the LOL and a dance",
        /`\$Frozen`` mod added/.test(t) && /That is REFRESHING!/.test(t) && variantCalls(res.raw).some((c) => c[0] === "OnAction" && (c[1] === "/dance" || c[1] === "/dab")));
      check("the Party Screamer shouts a party scream to everyone (a Super Broadcast)", /CP:_PL:0_OID:_CT:\[SB\]_|\[SB\]|Super-Broadcast|PARTY|party|Party/.test(t) && (await waitUntil(async () => (await invOf(conn, P, 4366)) === 0 ? true : null, 8000)) === true,
        t.replace(/\s+/g, " ").slice(-300));
      const used = await waitUntil(async () => { for (const [id] of MODS) if ((await invOf(conn, P, id)) !== 0) return null; return true; }, 8000);
      check("every one of them is used up", Boolean(used));

      /* Meat (bigger for 10 s: CHAR_FLAG2_GLOVE_OF_GIANTS 0x2000), a paper crown (CHAR_FLAG2 0x1 red), four Lucky Horseshoes (a horsie) */
      await grant(conn, tag, [[P, 7638, 1], [P, 5406, 1], [P, 2400, 4]]);
      await session(st1(P), 2500);
      const big = await session([...joinW(P, W), NOOP, gpk(3, 7638, d.x, d.y), NOOP, gpk(3, 5406, d.x, d.y), NOOP, gpk(3, 2400, d.x, d.y), NOOP, NOOP, "action|quit\n"], 14000, 1000);
      const bt = big.join("\n");
      const flags2 = big.raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14).map((b) => b.readUInt32LE(16));
      check("Meat: Big: Huge Appetite for 10 seconds - the client draws the player bigger (flag 0x2000)", /`\$Big: Huge Appetite`` mod added/.test(bt) && flags2.some((f) => (f & 0x2000) !== 0), JSON.stringify(flags2));
      check("a Winterfest Red Paper Crown: \"You're in the Winterfest spirit.\" for 5 minutes, the crown drawn on the forehead (flag 0x1)",
        /You're in the Winterfest spirit\. \(`\$Winterfest Crown!`` mod added, `\$5 mins`` left\)/.test(bt) && flags2.some((f) => (f & 0x1) !== 0), bt.replace(/\s+/g, " ").slice(-300));
      check("four Lucky Horseshoes tame an Irish Sport Horse", /You've tamed an Irish Sport Horse!/.test(bt) && (await invOf(conn, P, 2402)) === 1 && (await invOf(conn, P, 2400)) === 0, bt.replace(/\s+/g, " ").slice(-300));

      /* Dimension Block: invisible, flickering every five seconds - the server turns its tile's "on" flag (0x40) on for a moment */
      await grant(conn, tag, [[P, 6156, 1]]);
      const DB = { x: d.x + 2, y: d.y - 2 };
      await session(st1(P), 2500);
      const dim = await session([...joinW(P, W), NOOP, gpk(3, 6156, DB.x, DB.y), ...Array(7).fill(NOOP), "action|quit\n"], 14000, 1000);
      const flags = dim.raw.filter((b) => b.length >= 68 && b.readUInt32LE(0) === 4 && b[4] === 0x05 && b.readInt32LE(48) === DB.x && b.readInt32LE(52) === DB.y)
        .map((b) => b[66] & 0x40);
      check("a Dimension Block flickers: its tile turns on (0x40) for a moment and off again every five seconds", flags.includes(0x40) && flags.lastIndexOf(0) > flags.indexOf(0x40), JSON.stringify(flags));

      /* Winterfest Cracker: pulled with a friend - the friend gets a paper crown (Green or Red), the one who used it one of its goodies */
      const Q = "Fq" + tag;
      await grant(conn, tag, [[P, 5402, 1]]);
      await warmUp(Q, W);
      for (const n of [P, Q]) await session(st1(n), 2500);
      const qRun = childSession([...joinW(Q, W), movePk((d.x + 1) * 32, d.y * 32), ...Array(8).fill(NOOP), "action|quit\n"], 18000);
      const pRun = childSession([...joinW(P, W), NOOP, NOOP, NOOP, gpk(3, 5402, d.x + 1, d.y), NOOP, NOOP, "action|quit\n"], 18000, 1500);
      const [, pSeen] = await Promise.all([qRun, pRun]);
      const pc = pSeen.join("\n");
      const crowned = await waitUntil(async () => ((await invOf(conn, Q, 5406)) + (await invOf(conn, Q, 5408))) === 1 ? true : null, 8000);
      check("a Winterfest Cracker pulled with a friend: the friend gets a paper crown, the user one of its goodies",
        /pull a `wWinterfest Cracker``/.test(pc) && /You got /.test(pc) && crowned === true && (await invOf(conn, P, 5402)) === 0, pc.replace(/\s+/g, " ").slice(-300));

      /* Guild Potions: the leader drinks, every member gets it for 12 hours - one away gets it when they log in; Gruel, Courage Mooncake */
      await grant(conn, tag, [[P, 5938, 1], [P, 4410, 1], [P, 13890, 1], [M, 5942, 1]]);
      await warmUp(M, W);
      await warmUp(P, W);
      const up = (await conn.query("SELECT uid FROM peer WHERE growid = ?", [P]))[0][0]?.uid, um = (await conn.query("SELECT uid FROM peer WHERE growid = ?", [M]))[0][0]?.uid;
      const [gr] = await conn.query("INSERT INTO guilds (name, owner_uid, created_at) VALUES (?, ?, 0)", [`Gp${tag}`, up]);
      await conn.query("INSERT INTO guild_members (uid, guild_id, `rank`, joined_at) VALUES (?, ?, 3, 0), (?, ?, 0, 0)", [up, gr.insertId, um, gr.insertId]);
      await session(st1(P), 2500);
      const lead = (await session([...joinW(P, W), NOOP, gpk(3, 5938, d.x, d.y), gpk(3, 4410, d.x, d.y), gpk(3, 13890, d.x, d.y), NOOP, "action|quit\n"], 12000, 1000)).join("\n");
      check("the guild leader drinks a Guild Potion: \"The Guild Leader released the magic! 1% bonus chance of Extra Gems!\" for 12 hours",
        /The Guild Leader released the magic! 1% bonus chance of Extra Gems! \(`\$Guild Potion: Extra Gems`` mod added, `\$12 hours`` left\)/.test(lead), lead.replace(/\s+/g, " ").slice(-300));
      check("Gruel: \"Bleh.\"; a Courage Mooncake is better not eaten", /Bleh\./.test(lead) && /Looking at this fills you with Determination, but you'd better not eat it\./.test(lead)
        && (await invOf(conn, P, 13890)) === 1);
      await session(st1(M), 2500);
      const member = (await session([...joinW(M, W), NOOP, gpk(3, 5942, d.x, d.y), NOOP, "action|quit\n"], 9000, 1000)).join("\n");
      check("a member who was away gets the potion when they log in; only the leader can drink one",
        /`\$Guild Potion: Extra Gems`` mod added/.test(member) && /Only a guild leader can use a Guild Potion!/.test(member) && (await invOf(conn, M, 5942)) === 1, member.replace(/\s+/g, " ").slice(-300));
      await conn.query("DELETE FROM guild_members WHERE guild_id = ?", [gr.insertId]);
      await conn.query("DELETE FROM guild_buffs WHERE guild_id = ?", [gr.insertId]);
      await conn.query("DELETE FROM guilds WHERE id = ?", [gr.insertId]);
    } finally {
      await cleanup(conn, tag, [W], [P, M, "Fq" + tag]);
    }
  }

  if (runStage(80)) {
    console.log("\n80. Stage: maladies - a Vile Vial, the Med-A-Check, surgery for the malady");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const V = "Mv" + tag, P = "Mp" + tag, W = "ML" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[V, 8542, 2], [V, 8500, 1], [V, 1256, 1]]);
      await warmUp(V, W); await warmUp(P, W);
      const d = await doorOf(conn, W);
      const bed = { x: d.x + 2, y: d.y };
      for (const n of [V, P]) await session(st1(n), 2500);
      /* V comes in first (netID 1) and puts a Hospital Bed down; P walks onto it */
      const vRun = childSession([...joinW(V, W), gpk(3, 1256, bed.x, bed.y), NOOP, NOOP, NOOP, NOOP, NOOP, NOOP,
        gpk(3, 8542, bed.x, bed.y), NOOP, gpk(3, 8542, bed.x, bed.y), NOOP, gpk(3, 8500, bed.x, bed.y), NOOP,
        "action|wrench\n|netid|2\n", NOOP, "action|dialog_return\ndialog_name|popup\nnetID|2\nbuttonClicked|surgery\n", NOOP, NOOP, "action|quit\n"], 34000, 0, 1000);
      const pRun = childSession([...joinW(P, W), NOOP, movePk(bed.x * 32, bed.y * 32), ...Array(16).fill(NOOP), "action|quit\n"], 34000, 3000, 1000);
      const [vSeen, pSeen] = await Promise.all([vRun, pRun]);
      const vt = vSeen.join("\n"), pt = pSeen.join("\n");
      check("a Vile Vial - Brainworms thrown at someone gives them the malady", /Malady: Brainworms`` mod added/.test(pt) && /caught (a Vicious )?Brainworms/.test(pt), pt.replace(/\s+/g, " ").slice(-300));
      check("a second vial does nothing to someone who already has a malady (and isn't used up)", /already has a malady!/.test(vt) && (await invOf(conn, V, 8542)) === 1, vt.replace(/\s+/g, " ").slice(-300));
      check("the Med-A-Check tells which malady they have", /Med-A-Check: `w?[^ ]*`? ?.*Brainworms!/.test(vt) || /Med-A-Check: .* has (a Vicious )?Brainworms!/.test(vt), vt.replace(/\s+/g, " ").slice(-300));
      check("surgery on the patient is surgery for the malady", /The patient has (a Vicious )?Brainworms!/.test(vt) && /end_dialog\|surgery\|/.test(vt), vt.replace(/\s+/g, " ").slice(-300));
    } finally {
      await cleanup(conn, tag, [W], [V, P]);
    }
  }

  if (runStage(81)) {
    console.log("\n81. Stage: contact lenses, the Party Popper, a Thanksgiving Bell with a Turkey Sucker, the Pinata Whistle, cooking, a CyBot");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const M = "Kc" + tag, W = "KC" + tag.toUpperCase();
    const npcPunch = (type, id) => { const b = Buffer.alloc(60); b.writeInt32LE(4, 0); b[4] = 0x22; b[5] = type; b[6] = id; b[7] = 8; return b; };
    const npcAdds = (raw, type) => raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x22 && b[5] === type && b[7] === 2);
    try {
      await grant(conn, tag, [[M, 242, 1], [M, 5468, 1], [M, 6760, 1], [M, 6768, 1], [M, 4370, 1], [M, 7342, 1], [M, 10292, 1], [M, 722, 1],
        [M, 4618, 1], [M, 822, 1], [M, 4984, 1], [M, 4666, 1], [M, 7000, 1], [M, 4572, 3], [M, 5668, 1], [M, 5674, 1]]);
      await warmUp(M, W);
      const { x, y, dx } = await doorOf(conn, W);
      const MI = { x: x + dx, y }, OV = { x: x + 2 * dx, y }, CB = { x: x + 3 * dx, y }, L = { x: x + 5 * dx, y };
      await session(st1(M), 2500);
      const run = await session([...joinW(M, W), gpk(3, 242, L.x, L.y), gpk(3, 5468, MI.x, MI.y), NOOP,
        gpk(3, 6760, x, y), NOOP, gpk(3, 6768, x, y), NOOP, gpk(3, 4370, x, y), NOOP,
        gpk(10, 10292, 0, 0), NOOP, gpk(3, 7342, x, y), NOOP, ...[0, 1, 2].flatMap(() => [npcPunch(14, 200), npcPunch(14, 201), npcPunch(14, 202)]), NOOP, NOOP, "action|quit\n"], 36000, 900); // @note three turkeys: one that wandered more than 7 tiles away can't be punched
      const t = run.join("\n"), calls = variantCalls(run.raw);
      const states = run.raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14);
      check("a Contact Lens at a Bathroom Mirror colours the pupils (character state @8)", /In goes the lens/.test(t) && states.some((b) => b.readUInt32LE(12) !== 0),
        states.map((b) => b.readUInt32LE(12).toString(16)).join(",") + " " + t.replace(/\s+/g, " ").slice(-200));
      check("the Cleaning Solution washes the layer out again (pupils natural: 0)", /back to their natural color/.test(t) && states.length > 0 && states.at(-1).readUInt32LE(12) === 0);
      check("a Party Popper shoots its streamers (particle effect 214)", calls.some((c) => c[0] === "OnParticleEffect" && Number(c[1]) === 214) && (await invOf(conn, M, 4370)) === 0);
      check("a Thanksgiving Bell calls several Thanksgiving Turkeys (the client's NPC type 14)", /Gobble gobble!/.test(t) && npcAdds(run.raw, 14).length >= 6, String(npcAdds(run.raw, 14).length));
      check("a Turkey Sucker sucks a turkey in after a few punches: a Dead Thanksgiving Turkey", /Gotcha!/.test(t) && (await invOf(conn, M, 7344)) >= 1, t.replace(/\s+/g, " ").slice(-300));

      /* The Pinata Whistle; cooking Gemonade on High heat; a CyBot */
      await session(st1(M), 2500);
      const cook = await session([...joinW(M, W), gpk(3, 722, x, y), NOOP, gpk(3, 4618, OV.x, OV.y), gpk(3, 5668, CB.x, CB.y), NOOP,
        gpk(3, 822, OV.x, OV.y), dlgAt("cooking_heat", OV, "item|822\nbuttonClicked|high\n"), gpk(3, 4984, OV.x, OV.y),
        ...Array(11).fill(NOOP), gpk(3, 7000, OV.x, OV.y), gpk(3, 4572, OV.x, OV.y), gpk(3, 4572, OV.x, OV.y), gpk(3, 4572, OV.x, OV.y),
        gpk(3, 4666, OV.x, OV.y), gpk(3, 18, OV.x, OV.y), NOOP,
        gpk(3, 5674, CB.x, CB.y), NOOP, gpk(3, 32, CB.x, CB.y), dlgAt("cybot_edit", CB, "buttonClicked|start\n"), NOOP, "action|quit\n"], 45000, 900);
      const ct = cook.join("\n");
      check("the Pinata Whistle lets an Ultra Pinata loose (the client's NPC type 9) for a Pinata Bash", /Pinata Bash!/.test(ct) && npcAdds(cook.raw, 9).length === 1, ct.replace(/\s+/g, " ").slice(-300));
      check("the first ingredient in an oven asks for the heat", /end_dialog\|cooking_heat\|/.test(ct));
      check("Gemonade on High heat: Water Bucket and Orange Juice first, Mint, three Sugar and Lemon at the end, punched when perfect",
        /You cooked `2Gemonade``/.test(ct) && (await invOf(conn, M, 6914)) === 1, (ct.match(/[^\n]*(quality|Mess|Mush|In goes|Cooking on)[^\n]*/g) ?? []).join(" / ").slice(0, 400));
      const [[bot]] = await conn.query("SELECT cmds, active FROM world_cybot WHERE world = ?", [W]);
      check("a CyBot takes a command and runs with the wrench window's Start", /added \(`w1``\/`w5``\)/.test(ct) && /end_dialog\|cybot_edit\|/.test(ct) && bot?.cmds === "5674" && Number(bot?.active) === 1,
        JSON.stringify(bot) + " " + ct.replace(/\s+/g, " ").slice(-200));
    } finally {
      await conn.query("DELETE FROM world_cybot WHERE world = ?", [W]).catch(() => {});
      await cleanup(conn, tag, [W], [M]);
    }
  }

  /*
    THE STORE: the packs priced in USD are bought with OldToken on the website
    (the label replaces the price, the button opens the site's store); the
    Starter Farmer Pack - 1 Gem, every 24 hours, only in an account's first
    month - is an ordinary gem button bought with the store's Buy.
  */
  if (runStage(82)) {
    console.log("\n82. Stage: the store - USD packs say Buy with OldToken and open the website's store; the Starter Farmer Pack for new accounts");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const N = "Sf" + tag, O = "So" + tag, M = "Sm" + tag, W = "SF" + tag.toUpperCase();
    const buy = "action|buy\nitem|starter_farmer_pack\n";
    try {
      await grant(conn, tag, [[M, 242, 1]]);
      for (const n of [N, O, M]) await warmUp(n, W);
      await conn.query("UPDATE peer SET created_at = DATE_SUB(NOW(), INTERVAL 40 DAY) WHERE growid = ?", [O]);
      await conn.query("UPDATE peer SET gems = 10 WHERE growid IN (?, ?)", [N, O]);
      await session(st1(N), 2500);
      const run = await session([...joinW(N, W), "action|store\nlocation|gem\n", NOOP, buy, NOOP, NOOP, buy, NOOP, "action|store\nlocation|gem\n", NOOP, "action|quit\n"], 26000, 900);
      const t = run.join("\n");
      const store = t.split("\n").filter((l) => l.startsWith("add_button|"));
      const usd = ["gems_glory", "gems_bundle06", "gems_bundle05", "gems_rain", "gems_fountain", "gems_chest", "rt_grope_supply_bundle05", "rt_grope_supply_bundle04"];
      const line = (btn) => store.find((l) => l.startsWith(`add_button|${btn}|`)) ?? "";
      check("every USD pack says Buy with OldToken and opens the website's store", usd.every((b) => { const f = line(b).split("|"); return /^https?:\/\/[^|]+\/panel\/store$/.test(f[4] ?? "") && f[9] === "Buy with OldToken"; }),
        usd.filter((b) => !line(b).includes("Buy with OldToken")).join(",") || usd.map((b) => line(b).split("|")[4]).join(","));
      check("the store has no Discord payment link any more and the online shop button opens our store too", !/discord\.gg/.test(store.join("\n")) && /\/panel\/store$/.test(line("grow_shop").split("|")[4] ?? ""));
      const pack = line("starter_farmer_pack").split("|");
      check("a new account sees the Starter Farmer Pack first in the featured row: 1 Gem, a normal buy button on our frame, its contents in the description",
        pack[7] === "1" && pack[9] === "" && /You Get:.*Pickaxe.*World Locks/.test(pack[4] ?? "") && pack[3].endsWith("store_buttons.rttex") && pack[5] === "1" && pack[6] === "2"
        && store.findIndex((l) => l.startsWith("add_button|starter_farmer_pack|")) < store.findIndex((l) => l.startsWith("add_button|pet_battle_pack|")), pack.slice(0, 11).join("|"));
      const packLines = store.filter((l) => l.startsWith("add_button|starter_farmer_pack|")).map((l) => l.split("|"));
      check("the pack's clock tag (fields 18-21: the clock overlay 0|0 and its text): Ready! before the buy, the hours until the next one after it",
        packLines.length >= 2 && packLines[0][18] === "interface/large/gui_store_button_overlays11.rttex" && packLines[0][19] === "0" && packLines[0][20] === "0"
        && packLines[0][21] === "Ready!" && packLines[0][22] === "" && packLines[0][23] === "0" && /^2[34] Hours$/.test(packLines.at(-1)[21] ?? ""), packLines.map((f) => f.slice(17, 25).join(",")).join(" / "));
      const got = { pickaxe: await invOf(conn, N, 98), wl: await invOf(conn, N, 242), platform: await invOf(conn, N, 102), wings: await invOf(conn, N, 2390), chandelier: await invOf(conn, N, 340), laser: await invOf(conn, N, 5666) };
      const [[row]] = await conn.query("SELECT starter_pack_at, gems FROM peer WHERE growid = ?", [N]);
      check("Buy gives a Pickaxe, 10 World Locks, 200 Wooden Platforms, Teeny Angel Wings and 200 of the farmables for 1 Gem",
        /You've purchased `0Starter Farmer Pack`` for `\$1`` Gems/.test(t) && got.pickaxe === 1 && got.wl === 10 && got.platform === 200 && got.wings === 1 && got.chandelier === 200 && got.laser === 200 && Number(row?.gems) === 9,
        JSON.stringify({ ...got, gems: row?.gems }));
      check("what doesn't fit in a new backpack is put down next to the player", /were put down next to you/.test(t), t.replace(/\s+/g, " ").slice(-300));
      check("it is saved, and a second Buy the same day only says when it comes back (no Gem taken)", Number(row?.starter_pack_at) > 0 && /already bought the `0Starter Farmer Pack`` today\. Come back in `w2[34]h/.test(t)
        && (await invOf(conn, N, 242)) === 10, String(row?.starter_pack_at));

      await session(st1(O), 2500);
      const old = await session([...joinW(O, W), "action|store\nlocation|gem\n", NOOP, buy, NOOP, "action|quit\n"], 20000, 900);
      const ot = old.join("\n");
      const [[orow]] = await conn.query("SELECT gems FROM peer WHERE growid = ?", [O]);
      check("an account older than a month doesn't see the pack and can't buy it", /add_button\|gems_glory\|/.test(ot) && !/add_button\|starter_farmer_pack\|/.test(ot)
        && /only for accounts in their first month/.test(ot) && (await invOf(conn, O, 242)) === 0 && Number(orow?.gems) === 10, ot.replace(/\s+/g, " ").slice(-200));

      /* A staff member's lock: their name in the role colour with "@", like their name tag */
      const { x, y, dx } = await doorOf(conn, W);
      const L = { x: x + 3 * dx, y };
      await session(st1(M, "ADMIN"), 2500); // @note the site calls moderators ADMIN
      await session([...joinW(M, W), gpk(3, 242, L.x, L.y), NOOP, NOOP, "action|quit\n"], 15000, 900);
      await session(st1(O), 2500);
      const lk = (await session([...joinW(O, W), NOOP, gpk(3, 18, L.x, L.y), NOOP, NOOP, "action|quit\n"], 15000, 900)).join("\n");
      const tagged = new RegExp("`[^`]@" + M + "``");
      check("a staff member's lock shows them in their role colour with @ (World Locked by..., and punching the lock)",
        new RegExp("World Locked`` by " + tagged.source).test(lk) && new RegExp(tagged.source + "'s `oWorld Lock``").test(lk), (lk.match(/[^\n]*(World Locked|'s `o)[^\n]*/g) ?? []).join(" / ").slice(0, 300));
    } finally {
      await cleanup(conn, tag, [W], [N, O, M]);
    }
  }

  /*
    THE STORE LAYOUT of Growtopia's current store (photos of the real game):
    seven tabs from btn_shop2.rttex, the Creativity packs, random packs,
    Grow Voucher items (the client's voucherCost field) and a once-only pack.
  */
  if (runStage(83)) {
    console.log("\n83. Stage: the store's tabs, Creativity packs, random packs, Grow Voucher items and a once-only pack");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const B = "Sb" + tag, W = "SB" + tag.toUpperCase();
    const fields = (t, btn) => (t.split("\n").find((l) => l.startsWith(`add_button|${btn}|`)) ?? "").split("|");
    try {
      await grant(conn, tag, [[B, 10858, 25], [B, 3004, 1], [B, 3002, 1], [B, 3000, 15], [B, 242, 1], [B, 9466, 1], [B, 10876, 2]]);
      await warmUp(B, W);
      await conn.query("UPDATE peer SET gems = 100000, inventory = CONCAT(UNHEX('64000000'), SUBSTRING(inventory, 5)) WHERE growid = ?", [B]); // @note 100 backpack slots
      await session(st1(B), 2500);
      const run = await session([...joinW(B, W), "action|store\nlocation|gem\n", NOOP, "action|buy\nitem|creativity\n", NOOP, "action|buy\nitem|voucher\n", NOOP,
        "action|storenavigate\nitem|locks\nselection|upgrade_backpack\n", NOOP,
        "action|buy\nitem|farm_pack\n", NOOP, "action|buy\nitem|superhero_pack\n", NOOP, "action|buy\nitem|painters_pack\n", NOOP,
        "action|buy\nitem|soulbinder\n", NOOP, "action|buy\nitem|pet_battle_pack\n", NOOP, "action|buy\nitem|pet_battle_pack\n", NOOP, "action|quit\n"], 30000, 900);
      const t = run.join("\n");
      const tabs = t.split("\n").filter((l) => l.startsWith("add_tab_button|"));
      check("the store has Growtopia's seven tabs from btn_shop2.rttex (Gems & VIP, Player Items, World Building, Activities, Creativity, Grow Tokens, Grow Vouchers)",
        ["Gems & VIP", "Player Items", "World Building", "Activities", "Creativity", "Grow Tokens", "Grow Vouchers"].every((n) => tabs.some((l) => l.split("|")[2] === n && l.includes("btn_shop2.rttex"))),
        tabs.slice(0, 7).map((l) => l.split("|")[2]).join(","));
      const farm = fields(t, "farm_pack"), sold = fields(t, "soulbinder");
      check("Creativity sells the Farm Pack for 15,000 Gems on the client's own Farm Pack picture", /Creativity!/.test(t) && farm[3]?.endsWith("store_buttons5.rttex") && farm[5] === "0" && farm[6] === "0" && farm[7] === "15000", farm.slice(0, 8).join("|"));
      check("a Grow Voucher item carries its price in the voucher field (Soulbinder: 20)", sold[7] === "0" && sold[24] === "20" && sold[25] === "CustomParams:", sold.slice(20).join("|"));
      check("the client's backpack link (item|locks selection|upgrade_backpack) opens the Player Items tab with the upgrade selected", /Player Items!/.test(t) && /select_item\|upgrade_backpack/.test(t));
      const got = { cow: await invOf(conn, B, 866), tractor: await invOf(conn, B, 898), booth: await invOf(conn, B, 2208), brush: await invOf(conn, B, 3494), soul: await invOf(conn, B, 13632), vouchers: await invOf(conn, B, 10858), crate: await invOf(conn, B, 15430) };
      const buckets = (await Promise.all([3478, 3480, 3482, 3484, 3486, 3488, 3490, 3492].map((id) => invOf(conn, B, id)))).reduce((a, b) => a + b, 0);
      const suit = (await Promise.all([2146, 2148, 2152, 2150, 2182, 2184, 2188, 2186, 2134, 2136, 2140, 2138, 6678, 6688, 2074, 2076, 2080, 2078, 2170, 2172, 2176, 2174, 6680, 6690,
        2110, 2112, 2116, 2114, 2098, 2100, 2104, 2102, 6682, 6692, 2122, 2124, 2128, 2126, 6686, 6696, 2158, 2160, 2164, 2162, 6694, 2194, 2198, 2202, 2200, 2196, 6684].map((id) => invOf(conn, B, id)))).reduce((a, b) => a + b, 0);
      check("the Farm Pack gives its Cow and Dear John Tractor", got.cow === 1 && got.tractor === 1, JSON.stringify(got));
      check("the Superhero Pack gives a Phone Booth and one random piece of each of its six parts", got.booth === 1 && suit === 6, `booth ${got.booth} parts ${suit}`);
      check("the Painter's Pack gives a Paintbrush and 20 random Paint Buckets", got.brush === 1 && buckets === 20, `brush ${got.brush} buckets ${buckets}`);
      check("the Soulbinder is bought with 20 Grow Vouchers", got.soul === 1 && got.vouchers === 5 && /for `\$20`` `2Grow Vouchers``/.test(t), JSON.stringify(got));
      check("the Pet Battle Pack can only be bought once", got.crate === 1 && /can only be purchased once/.test(t));
      const [[row]] = await conn.query("SELECT gems FROM peer WHERE growid = ?", [B]);
      check("the gem packs took their price (15,000 + 10,000 + 30,000 + 40,000)", Number(row?.gems) === 100000 - 95000, String(row?.gems));

      /* A Fish Tank Port on a Fish Tank: the owner puts a fish in through the wrench window */
      const { x, y, dx } = await doorOf(conn, W);
      const T = { x: x + 2 * dx, y: y - 1 }, L = { x: x + 4 * dx, y };
      await session(st1(B), 2500);
      const tankRun = await session([...joinW(B, W), gpk(3, 242, L.x, L.y), NOOP, gpk(3, 3002, T.x, T.y), NOOP, gpk(3, 3004, T.x, T.y), NOOP, gpk(3, 3002, T.x, T.y), NOOP,
        gpk(3, 32, T.x, T.y), NOOP, dlgAt("fish_tank", T, "buttonClicked|in_3000\n"), NOOP,
        gpk(3, 9466, T.x + dx, T.y), NOOP, gpk(3, 32, T.x + dx, T.y), NOOP, dlgAt("growshow_tv", { x: T.x + dx, y: T.y }, ""), NOOP,
        gpk(3, 10876, T.x + 2 * dx, T.y), NOOP, gpk(3, 10876, T.x + 3 * dx, T.y), NOOP, gpk(3, 32, T.x + 2 * dx, T.y), NOOP, NOOP, "action|quit\n"], 30000, 900);
      const tt = tankRun.join("\n");
      const [[fishRow]] = await conn.query("SELECT fish FROM world_fish_tank WHERE world = ?", [W]);
      check("a Fish Tank Port goes only on a Fish Tank, and its owner puts a whole fish in from the wrench window", /You can only place this on a fish tank/.test(tt) && /end_dialog\|fish_tank\|/.test(tt)
        && /In goes your `w15 lb Goldfish``/.test(tt) && fishRow?.fish === "3000:15" && (await invOf(conn, B, 3000)) === 0, (fishRow?.fish ?? "none") + " " + tt.replace(/\s+/g, " ").slice(-300));
      const gatchas = (await invOf(conn, B, 9644)) + (await invOf(conn, B, 9646));
      check("a GrowShow TV's show gives a Surgery or Locked and Loaded Gatcha (5 a day)", /end_dialog\|growshow_tv\|Close\|Watch\|/.test(tt) && /And the prize goes to/.test(tt) && gatchas === 1, `gatchas ${gatchas}`);
      check("only one Ad Control Block in a world, and its window shows the ad earnings", /Air Traffic Safety Regulations prohibit more than one Ad Control Block/.test(tt) && /Ad gem earnings in this world/.test(tt));
    } finally {
      await conn.query("DELETE FROM world_fish_tank WHERE world = ?", [W]).catch(() => {});
      await conn.query("DELETE FROM growshow_views WHERE uid = (SELECT uid FROM peer WHERE growid = ?)", [B]).catch(() => {});
      await cleanup(conn, tag, [W], [B]);
    }
  }

  /*
    BLOCKS FROM THE NEW STORE PACKS: Phone Booth (swap outfits), Mannequin
    (its sign), Security Camera (who entered), Heart Monitor (its owner).
  */
  if (runStage(84)) {
    console.log("\n84. Stage: Phone Booth, Mannequin, Security Camera and Heart Monitor");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const O = "Po" + tag, V = "Pv" + tag, W = "PB" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 2208, 1], [O, 1420, 1], [O, 1436, 1], [O, 1240, 1], [O, 890, 1]]);
      for (const n of [O, V]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W);
      const B = { x: x + 2 * dx, y }, M = { x: x + 3 * dx, y }, C = { x: x + 4 * dx, y }, H = { x: x + 5 * dx, y }, L = { x: x + 6 * dx, y };
      await session(st1(O), 2500);
      const run = await session([...joinW(O, W), gpk(3, 242, L.x, L.y), NOOP, gpk(3, 2208, B.x, B.y), gpk(3, 1420, M.x, M.y), gpk(3, 1436, C.x, C.y), gpk(3, 1240, H.x, H.y), NOOP,
        gpk(10, 890, 0, 0), NOOP, movePk(B.x * 32, B.y * 32), NOOP, gpk(3, 18, B.x, B.y), NOOP,
        gpk(3, 32, M.x, M.y), NOOP, dlgAt("mannequin", M, "text|Hello shoppers\n"), NOOP, NOOP, "action|quit\n"], 26000, 900);
      const t = run.join("\n");
      const [[booth]] = await conn.query("SELECT clothes FROM world_outfit WHERE world = ? AND idx = ?", [W, B.y * 100 + B.x]);
      const [[manq]] = await conn.query("SELECT text FROM world_outfit WHERE world = ? AND idx = ?", [W, M.y * 100 + M.x]);
      check("punched from inside, the Phone Booth takes the worn outfit (Presto-Change-o!)", /Presto-Change-o!/.test(t) && String(booth?.clothes ?? "").split(",").includes("890") && (await invOf(conn, O, 890)) === 0,
        String(booth?.clothes) + " " + t.replace(/\s+/g, " ").slice(-200));
      check("a Mannequin's wrench window edits its sign", /end_dialog\|mannequin\|/.test(t) && manq?.text === "Hello shoppers", String(manq?.text));
      const [[heart]] = await conn.query("SELECT uid FROM world_heart_monitor WHERE world = ?", [W]);
      const [[owner]] = await conn.query("SELECT uid FROM peer WHERE growid = ?", [O]);
      check("a Heart Monitor belongs to whoever placed it", heart && Number(heart.uid) === Number(owner.uid), JSON.stringify(heart));

      await session(st1(V), 2500);
      await session([...joinW(V, W), NOOP, NOOP, "action|quit\n"], 12000);
      await session(st1(O), 2500);
      const cam = (await session([...joinW(O, W), NOOP, gpk(3, 32, C.x, C.y), NOOP, NOOP, "action|quit\n"], 15000, 900)).join("\n");
      check("the Security Camera's record shows who entered and left", /end_dialog\|security_camera\|/.test(cam) && new RegExp("`w" + V + "`` entered").test(cam) && new RegExp("`w" + V + "`` left").test(cam),
        cam.replace(/\s+/g, " ").slice(-300));
    } finally {
      for (const t of ["world_outfit", "world_heart_monitor", "world_cctv", "world_cctv_log"]) await conn.query(`DELETE FROM ${t} WHERE world = ?`, [W]).catch(() => {});
      await cleanup(conn, tag, [W], [O, V]);
    }
  }

  /*
    THE AUCTION BLOCK: the owner auctions an item, a visitor bids with the
    locks they carry, nobody edits the world meanwhile, and at the end the
    winner gets the item, the seller the World Locks, the block turns Sold Out.
  */
  if (runStage(85)) {
    console.log("\n85. Stage: the Auction Block - start, bid, no editing, settle");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const O = "Ao" + tag, V = "Av" + tag, W = "AU" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 15546, 1], [O, 4584, 5], [V, 242, 10], [V, 2, 5]]);
      for (const n of [O, V]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W);
      const A = { x: x + 2 * dx, y }, L = { x: x + 4 * dx, y }, D = { x: x + 3 * dx, y };
      await session(st1(O, "ADMIN"), 2500);
      const own = (await session([...joinW(O, W), gpk(3, 242, L.x, L.y), NOOP, gpk(3, 15546, A.x, A.y), NOOP, gpk(3, 32, A.x, A.y), NOOP,
        dlgAt("auction", A, "buttonClicked|item_4584\n"), NOOP, dlgAt("auction", A, "buttonClicked|start_1\nitem|4584\ncount|5\nprice|3\n"), NOOP, NOOP, "action|quit\n"], 22000, 900)).join("\n");
      const [[row]] = await conn.query("SELECT item, count, price, end_at FROM world_auction WHERE world = ?", [W]);
      check("the owner puts an item up for auction from the Auction Block (item, amount, start price, 1/3/12 hours)", /add_button_with_icon\|item_4584\|/.test(own) && /start_12\|/.test(own)
        && Number(row?.item) === 4584 && Number(row?.count) === 5 && Number(row?.price) === 3 && (await invOf(conn, O, 4584)) === 0, JSON.stringify(row));

      await session(st1(V), 2500);
      const bid = (await session([...joinW(V, W), NOOP, gpk(3, 32, A.x, A.y), NOOP, dlgAt("auction", A, "buttonClicked|bid_0\n"), NOOP, gpk(3, 2, D.x, D.y), NOOP, NOOP, "action|quit\n"], 20000, 900)).join("\n");
      const [[after]] = await conn.query("SELECT top, bid FROM world_auction WHERE world = ?", [W]);
      check("a visitor bids the starting price with the locks they carry (held until the end)", /bid_0\|`2Bid 3 World Locks``/.test(bid) && after?.top === V && Number(after?.bid) === 3 && (await invOf(conn, V, 242)) === 7, JSON.stringify(after));
      check("nobody can edit the world while the auction runs", /You can't edit the world while an auction is running!/.test(bid));

      await session(st1(O, "ADMIN"), 2500);
      const end = (await session([...joinW(O, W), NOOP, "action|input\n|text|/endauction\n", NOOP, NOOP, "action|quit\n"], 15000, 900)).join("\n");
      const [[gone]] = await conn.query("SELECT COUNT(*) AS n FROM world_auction WHERE world = ?", [W]);
      const [leftRows] = await conn.query("SELECT * FROM world_auction WHERE world = ?", [W]);
      const [[won]] = await conn.query("SELECT SUM(item_count) AS n FROM grant_queue WHERE growid = ? AND item_id = 4584", [V]);
      const [[paid]] = await conn.query("SELECT SUM(item_count) AS n FROM grant_queue WHERE growid = ? AND item_id = 242", [O]);
      const tiles = await tilesOf(conn, W);
      check("when it ends the winner gets the item, the seller the World Locks, and the block turns Sold Out", /won `w5 Pepper Tree`` for `23 World Locks``/.test(end) && Number(gone.n) === 0
        && Number(won?.n) === 5 && Number(paid?.n) >= 3 && tiles[A.y * 100 + A.x]?.fg === 15610, `won ${won?.n} paid ${paid?.n} fg ${tiles[A.y * 100 + A.x]?.fg} gone ${gone.n} ${JSON.stringify(leftRows)}`);
    } finally {
      await conn.query("DELETE FROM world_auction WHERE world = ?", [W]).catch(() => {});
      await conn.query("DELETE FROM grant_queue WHERE growid IN (?, ?)", [O, V]).catch(() => {});
      await cleanup(conn, tag, [W], [O, V]);
    }
  }

  /*
    FOSSILS: a Rock Hammer unearths the fossil in a Fossil Rock, a Rock Chisel
    frees it, a Fossil Brush polishes it, a Prep Station takes a fossil and
    holds it until it is ready.
  */
  if (runStage(86)) {
    console.log("\n86. Stage: fossils - Rock Hammer, Rock Chisel, Fossil Brush, Fossil Prep Station");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const F = "Fo" + tag, W = "FO" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[F, 242, 1], [F, 3918, 1], [F, 3932, 1], [F, 3934, 1], [F, 4132, 1], [F, 3938, 1], [F, 3936, 1]]);
      await warmUp(F, W);
      const { x, y, dx } = await doorOf(conn, W);
      const R = { x: x + 2 * dx, y }, S = { x: x + 3 * dx, y }, L = { x: x + 5 * dx, y };
      await session(st1(F), 2500);
      const run = (await session([...joinW(F, W), gpk(3, 242, L.x, L.y), NOOP, gpk(3, 3918, R.x, R.y), NOOP, gpk(10, 3932, 0, 0), NOOP, "action|quit\n"], 9000, 300)).join("\n");
      // careful taps with the hammer, one at a time, until it is unearthed (a tap after that would break it, as in Growtopia)
      let all = run, unearthed = false;
      for (let tap = 0; tap < 30 && !unearthed; ++tap) {
        await session(st1(F), 1500);
        const r = (await session([...joinW(F, W), gpk(3, 18, R.x, R.y), NOOP, "action|quit\n"], 6000, 300)).join("\n");
        all += r; unearthed = /I unearthed a fossil!/.test(r);
      }
      await session(st1(F), 2500);
      const chip = (await session([...joinW(F, W), gpk(10, 3934, 0, 0), NOOP, gpk(3, 18, R.x, R.y), NOOP, gpk(3, 4132, R.x, R.y), NOOP,
        gpk(3, 3938, S.x, S.y), NOOP, gpk(3, 3936, S.x, S.y), NOOP, gpk(3, 18, S.x, S.y), NOOP, NOOP, "action|quit\n"], 18000, 600)).join("\n");
      check("a Rock Hammer unearths the fossil in a Fossil Rock (careful taps)", unearthed, all.replace(/\s+/g, " ").slice(-200));
      check("a Rock Chisel then frees the Fossil, and a Fossil Brush makes it a Polished Fossil", /The rock crumbles away - a Fossil!/.test(chip) && /it's a Polished Fossil!/.test(chip), chip.replace(/\s+/g, " ").slice(-300));
      check("a Fossil Prep Station takes a fossil and holds it until it is ready", /You put the fossil in the Prep Station/.test(chip) && /There's a fossil being prepared in there/.test(chip) && (await invOf(conn, F, 3936)) === 0);
    } finally {
      await conn.query("DELETE FROM world_fossil_prep WHERE world = ?", [W]).catch(() => {});
      await cleanup(conn, tag, [W], [F]);
    }
  }

  /*
    THE ADVENTURE PACK: a visitor picks up an Adventure Item - Key, walks into
    a Gateway To Adventure whose button needs (and uses up) the key, and is
    sent to the Path Marker with that ID.
  */
  if (runStage(87)) {
    console.log("\n87. Stage: Adventure Items, Gateway To Adventure, Path Marker");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const O = "Eo" + tag, V = "Ev" + tag, W = "EV" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 1682, 1], [O, 1684, 1], [O, 1696, 1]]);
      for (const n of [O, V]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W);
      const G = { x: x + 2 * dx, y }, K = { x: x + 3 * dx, y }, P = { x: x + 4 * dx, y }, L = { x: x + 5 * dx, y }; // @note within the 6-tile reach
      await session(st1(O), 2500);
      const setup = await session([...joinW(O, W), gpk(3, 242, L.x, L.y), NOOP, gpk(3, 1682, G.x, G.y), NOOP, gpk(3, 1684, P.x, P.y), NOOP, gpk(3, 1696, K.x, K.y), NOOP,
        gpk(3, 32, G.x, G.y), NOOP, dlgAt("adventure_edit", G, "label|Temple\nid|T1\nstory0|A locked temple door.\nstory1|-KYou need a key.\ntext0|#KUnlock it\ndest0|:B\n"), NOOP,
        gpk(3, 32, P.x, P.y), NOOP, dlgAt("path_marker", P, "id|B\n"), NOOP, NOOP, "action|quit\n"], 22000, 900);
      await session(st1(V), 2500);
      const seen = await session([...joinW(V, W), NOOP, gpk(7, 0, G.x, G.y), NOOP, gpk(3, 18, K.x, K.y), NOOP, gpk(7, 0, G.x, G.y), NOOP,
        dlgAt("adventure_gateway", G, "buttonClicked|go_0\n"), NOOP, NOOP, "action|quit\n"], 20000, 900);
      const run = seen.join("\n");
      const setPos = variantCalls(seen.raw).filter((c) => c[0] === "OnSetPos").map((c) => c[1]);
      check("a Gateway To Adventure shows its story, its key line only to players without the key", /A locked temple door\./.test(run) && /You need a key\./.test(run));
      check("a visitor picks up the Adventure Item - Key by punching it", /You picked up the `wAdventure Item - Key``!/.test(run), run.replace(/\s+/g, " ").slice(-400));
      check("with the key the button appears, and it leads to the Path Marker with its ID", /go_0\|Unlock it\|/.test(run) && setPos.some((v) => Array.isArray(v) && v[0] === P.x * 32 && v[1] === P.y * 32),
        JSON.stringify(setPos) + ` P=${P.x},${P.y} ` + setup.join("\n").replace(/\s+/g, " ").slice(-400));
    } finally {
      await conn.query("DELETE FROM world_gateway WHERE world = ?", [W]).catch(() => {});
      await cleanup(conn, tag, [W], [O, V]);
    }
  }

  /*
    THE SEPTEMBER SEASON - the one the client's own store banner announces
    ("SEPTEMBER SEASON IS HERE!"): the banner alone on its row right after the
    Featured header (the Starter Farmer Pack used to squeeze it), its tap opens
    the Grow Pass with the real window's tabs; Battalion Chestplate (High Jump +
    Speedy) on the season's tiers, the Royal perks (double points, 5,500 Gems a
    day to claim), last season's Grow Royal of the Month title and the
    Constellation Wrench Style / Decoration on the name's wrench.
  */
  /*
    THE RINGS of the Carnival, as in Growtopia (wiki, Category:Rings): Ring Of
    Force Punch Power, Ring Of Winds Slow Fall, The One Ring an invisible
    skin, Ring Of Water Fireproof + Speedy in Water + a light blue skin, Ring of
    Range three tiles further in your own world, Ring Of Shrinking's mod.
  */
  /*
    ONE LOCK WALLET (site_bridge.cpp sync_locks, src/lib/lock-sync.ts): the backpack's World/Diamond/
    Blue Gem Locks and the website balance are one wallet. The game reports every backpack change
    (`lock_moves`, the whole backpack the first time) and applies the website's changes (`lock_sync`)
    within a second while the player is in a world; a bet (strict row) is all or nothing, a loss the
    backpack can't cover waits as a debt.
  */
  if (runStage(92)) {
    console.log("\n92. Stage: one lock wallet - backpack reports, website gains and losses, bets, debts, the wallet window");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const L = "Lk" + tag, W = "LK" + tag.toUpperCase();
    const now = () => Math.floor(Date.now() / 1000);
    const value = async () => (await invOf(conn, L, 242)) + (await invOf(conn, L, 1796)) * 100 + (await invOf(conn, L, 7188)) * 10_000;
    const reported = async () => Number((await conn.query("SELECT COALESCE(SUM(delta),0) s FROM lock_moves WHERE growid=?", [L]))[0][0].s);
    const synced = async () => Number((await conn.query("SELECT lock_synced FROM peer WHERE growid=?", [L]))[0][0]?.lock_synced ?? -9);
    const row = async (ref) => (await conn.query("SELECT result, applied, applied_at FROM lock_sync WHERE ref=?", [ref]))[0][0];
    const pendingSum = async () => Number((await conn.query("SELECT COALESCE(SUM(delta),0) s FROM lock_sync WHERE growid=? AND applied_at=0", [L]))[0][0].s);
    const push = (delta, ref, strict = 0) => conn.query("INSERT INTO lock_sync (growid, delta, strict, ref, created_at) VALUES (?, ?, ?, ?, ?)", [L, delta, strict, `${ref}:${tag}`, now()]);
    const stay = async (n, extra = []) => { await session(st1(L), 2500); return session([...joinW(L, W), ...extra, ...Array(n).fill(NOOP), "action|quit\n"], n * 1500 + 6000); };
    try {
      await grant(conn, tag, [[L, 242, 30], [L, 1796, 2]]);
      await warmUp(L, W);
      check("the first sync reports the whole backpack once (30 WL + 2 DL = 230)", (await reported()) === 230 && (await synced()) === 230 && (await value()) === 230,
        JSON.stringify({ reported: await reported(), synced: await synced(), value: await value() }));

      await push(12_345, "lw:gain");
      await push(-15, "lw:loss");
      const gain = (await stay(4)).join("\n");
      const [a, b] = [await row(`lw:gain:${tag}`), await row(`lw:loss:${tag}`)];
      check("a website gain arrives as Blue Gem, Diamond and World Locks and a loss leaves", (await value()) === 230 + 12_345 - 15 &&
        (await invOf(conn, L, 7188)) === 1 && Number(a?.result) === 1 && Number(a?.applied) === 12_345 && Number(b?.result) === 1 && Number(b?.applied) === -15,
        JSON.stringify({ value: await value(), a, b }));
      check("website changes are not reported back as backpack moves", (await reported()) === 230 && (await synced()) === 12_560, JSON.stringify({ reported: await reported(), synced: await synced() }));
      check("the player is told about the website balance change", /Website balance:``/.test(gain), gain.replace(/\s+/g, " ").slice(-300));

      await push(-100_000, "lw:bet-big", 1);
      await push(-10_050, "lw:bet", 1);
      await stay(3);
      const [big, bet] = [await row(`lw:bet-big:${tag}`), await row(`lw:bet:${tag}`)];
      check("a bet larger than the backpack is refused whole (strict)", Number(big?.result) === 2 && Number(big?.applied) === 0, JSON.stringify(big));
      check("a bet is taken with change given back", Number(bet?.result) === 1 && Number(bet?.applied) === -10_050 && (await value()) === 2_510 && (await invOf(conn, L, 7188)) === 0,
        JSON.stringify({ bet, value: await value(), dl: await invOf(conn, L, 1796), wl: await invOf(conn, L, 242) }));

      await push(-3_000, "lw:debt");
      await grant(conn, tag + "b", [[L, 242, 100]]);
      const debt = await stay(16, ["action|wrench\n|netid|1\n", "action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|open_worldlock_storage\n"]);
      const d = await row(`lw:debt:${tag}`);
      // (-2,610 when the 100 WL delivery landed in the same pass, before the loss was applied)
      check("a loss the backpack can't cover takes what is there and keeps the rest as a debt", Number(d?.result) === 1 && [-2_510, -2_610].includes(Number(d?.applied)), JSON.stringify(d));
      check("locks the backpack gets are reported, then pay the debt", (await reported()) === 330 && (await value()) === 0 && (await pendingSum()) === -390,
        JSON.stringify({ reported: await reported(), value: await value(), pending: await pendingSum() }));
      const window = debt.join("\n");
      check("the wallet window shows the one wallet and the debt", /World Lock Wallet/.test(window) && /World Locks spent on the website are still owed/.test(window), window.replace(/\s+/g, " ").slice(-400));
      const [[e]] = await conn.query("SELECT COUNT(*) n FROM security_events WHERE growid=? AND high_confidence=1", [L]);
      check("the wallet raises no anti-cheat evidence", Number(e.n) === 0, String(e.n));
    } finally {
      await conn.query("DELETE FROM security_events WHERE growid=?", [L]);
      await conn.query("DELETE FROM lock_sync WHERE growid=?", [L]);
      await conn.query("DELETE FROM lock_moves WHERE growid=?", [L]);
      await conn.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`test:%:${tag}b`]);
      await cleanup(conn, tag, [W], [L]);
    }
  }

  /*
    /RENDERWORLD (Growtopia): only the owner of a World Locked world, after a
    warning that the picture is public; the snapshot goes to `world_render`
    and the site draws /worlds/<name>.png (16 px a tile: 1600 x 960, no login
    needed); once a day per world.
  */
  if (runStage(91)) {
    console.log("\n91. Stage: /renderworld - owner only, a warning first, the picture on the site, once a day");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const O = "Rw" + tag, V = "Rv" + tag, W = "RW" + tag.toUpperCase(), U = "RU" + tag.toUpperCase();
    const base = process.env.SMOKE_BASE ?? process.env.SITE_URL ?? "http://site:3000";
    try {
      await grant(conn, tag, [[O, 242, 1]]);
      await warmUp(O, W);
      await warmUp(V, U);
      const { x, y, dx } = await doorOf(conn, W);
      const L = { x: x + 3 * dx, y };
      await session(st1(V), 2500);
      const open = (await session([...joinW(V, U), NOOP, "action|input\n|text|/renderworld\n", NOOP, "action|quit\n"], 9000, 900)).join("\n");
      check("/renderworld in a world without a World Lock is refused (no dialog)", /This only works in `\$World Locked`` worlds\./.test(open) && !open.includes("end_dialog|render_world"), open.slice(-300));
      await session(st1(O), 2500);
      const run = await session([...joinW(O, W), gpk(3, 242, L.x, L.y), NOOP, NOOP, "action|input\n|text|/renderworld\n", NOOP,
        `action|dialog_return\ndialog_name|render_world\nworld|${W}\nbuttonClicked|Render it!\n`, NOOP, NOOP, "action|input\n|text|/renderworld\n", NOOP, "action|quit\n"], 20000, 900);
      const t = run.join("\n");
      check("the owner is warned first (the picture is public, everyone with access is shown)", /end_dialog\|render_world\|Cancel\|Render it!\|/.test(t) && t.includes("where `4anybody`` can see it"), t.slice(-300));
      const url = `/worlds/${W.toLowerCase()}.png`;
      check("Render it! renders the world and gives its address on the site", t.includes("`2World rendered!``") && t.includes(url), (t.match(/[^\n]*render[^\n]*/gi) ?? []).join(" / ").slice(0, 300));
      check("a second /renderworld the same day is refused", t.includes("You can't render this world again so soon."), (t.match(/[^\n]*render[^\n]*/gi) ?? []).join(" / ").slice(0, 300));
      const [rows] = await conn.query("SELECT width, height, LENGTH(tiles) AS n, people FROM world_render WHERE world = ?", [W]);
      const row = rows[0], people = row ? JSON.parse(row.people) : [];
      check("the snapshot keeps every tile (100 x 60, foreground + background) and the owner first",
        row && row.width === 100 && row.height === 60 && Number(row.n) === 48000 && people[0]?.n === O && people[0]?.o === 1, JSON.stringify(row ? { ...row, people: String(row.people).slice(0, 80) } : null));
      check("the owner, online while rendering, carries the flag shown before their name", /^[a-z0-9]{2,4}$/.test(people[0]?.f ?? ""), String(row?.people).slice(0, 80));
      const res = await fetch(`${base}${url}`, { redirect: "manual" });
      const png = Buffer.from(await res.arrayBuffer());
      check("the site serves the picture without a login: a 1600 x 960 PNG",
        res.status === 200 && res.headers.get("content-type") === "image/png" && png.length > 24 && png.readUInt32BE(16) === 1600 && png.readUInt32BE(20) === 960, `${res.status} ${res.headers.get("content-type")} ${png.length}`);
      const never = await fetch(`${base}/worlds/${U.toLowerCase()}.png`, { redirect: "manual" });
      const bad = await fetch(`${base}/worlds/a%20b.png`, { redirect: "manual" });
      check("a world that was never rendered and a malformed name answer 404", never.status === 404 && bad.status === 404, `${never.status} ${bad.status}`);
      /* The flag is kept with the player's save, so a later picture shows it while they are offline */
      let kept = "";
      for (let i = 0; i < 20 && !/^[a-z0-9]{2,4}$/.test(kept); i++) {
        const [flagRows] = await conn.query("SELECT COALESCE(country_flag, '') AS f FROM peer WHERE growid = ?", [O]);
        kept = String(flagRows[0]?.f ?? "");
        if (!/^[a-z0-9]{2,4}$/.test(kept)) await new Promise((r) => setTimeout(r, 250));
      }
      check("the owner's flag is kept in their saved record (shown when they are offline)", kept === people[0]?.f, `${kept} vs ${people[0]?.f}`);
    } finally {
      await conn.query("DELETE FROM world_render WHERE world IN (?, ?)", [W, U]).catch(() => undefined);
      await cleanup(conn, tag, [W, U], [O, V]);
    }
  }

  if (runStage(90)) {
    console.log("\n90. Stage: hostile packets - a malformed favourite can't stop the server, sign texts are bounded, the log line is safe");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const H = "Hx" + tag, W = "HX" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[H, 242, 1], [H, 20, 1]]);
      await warmUp(H, W);
      const { x, y, dx } = await doorOf(conn, W);
      const S = { x: x + 2 * dx, y };
      await session(st1(H), 2500);
      const long = "W".repeat(5000);
      /* Fuzzer finds (2026-11-11): a non-numeric or missing favourite id threw out of the handler and ended the process; a sign kept 16 KB of text */
      const run = await session([...joinW(H, W), "action|itemfavourite\n|id|abc\n", NOOP, "action|itemfavourite\n", NOOP, "action|itemfavourite\n|id|99999999999999999999\n", NOOP,
        "action|itemfavourite\n|id|\x1b[31m[login] fake role=DEVELOPER\n", NOOP,
        gpk(3, 20, S.x, S.y), NOOP, NOOP, gpk(3, 32, S.x, S.y), NOOP, `action|dialog_return\ndialog_name|sign_edit\ntilex|${S.x}\ntiley|${S.y}\nsign_text|${long}\n`, NOOP,
        gpk(3, 32, S.x, S.y), NOOP, "action|itemfavourite\n|id|242\n", NOOP, "action|quit\n"], 20000, 900);
      const t = run.join("\n");
      check("the server answers after malformed favourite packets (a valid favourite still toggles: OnFavItemUpdated)",
        variantCalls(run.raw).some((c) => c[0] === "OnFavItemUpdated" && Number(c[1]) === 242), (t.match(/[^\n]*Fav[^\n]*/g) ?? []).join(" / ").slice(0, 200) || t.slice(-300));
      const shown = [...t.matchAll(/add_text_input\|sign_text\|\|(W*)\|128\|/g)].map((m) => m[1].length);
      check("a sign keeps at most 128 characters of a 5,000-character text", shown.length >= 2 && shown.at(-1) === 128, JSON.stringify(shown));
      await session(st1(H), 2500); // @note the process is still up: a fresh login works
      const again = await session([...joinW(H, W), NOOP, "action|quit\n"], 9000, 900);
      check("a fresh login after the hostile packets works (the process didn't stop)", variantCalls(again.raw).some((c) => c[0] === "OnSpawn"));
    } finally {
      await cleanup(conn, tag, [W], [H]);
    }
  }

  if (runStage(89)) {
    console.log("\n89. Stage: the rings - Force, Winds, The One Ring, Water, Range, Shrinking");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const O = "Ri" + tag, W = "RI" + tag.toUpperCase();
    try {
      await grant(conn, tag, [[O, 242, 1], [O, 1874, 1], [O, 1876, 1], [O, 1904, 1], [O, 2970, 1], [O, 11094, 1], [O, 6028, 1]]);
      await warmUp(O, W);
      const { x, y, dx } = await doorOf(conn, W);
      const L = { x: x + 3 * dx, y };
      await session(st1(O), 2500);
      const run = await session([...joinW(O, W), gpk(3, 242, L.x, L.y), NOOP, NOOP, gpk(10, 1874, 0, 0), NOOP, gpk(10, 1876, 0, 0), NOOP, gpk(10, 1904, 0, 0), NOOP,
        gpk(10, 2970, 0, 0), NOOP, gpk(10, 11094, 0, 0), NOOP, gpk(10, 6028, 0, 0), NOOP, "action|quit\n"], 26000, 900);
      const t = run.join("\n");
      const states = run.raw.map((r) => Buffer.from(r)).filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 0x14)
        .map((b) => ({ build: b[6], punch: b[7], flags2: b.readUInt32LE(16), water: b.readFloatLE(20), state: b.readInt32LE(24), power: b.readFloatLE(32) }));
      const skins = variantCalls(run.raw).filter((c) => c[0] === "OnSetClothing").map((c) => Number(c[4]) >>> 0);
      check("the rings' mod messages (Force, Slow Fall, The One Ring, Slightly Damp, Ring of Range, Ring of Shrinking)",
        /Your punches are imbued with force! \(`\$Ring of Force`` mod added\)/.test(t) && /\(`\$Slow Fall`` mod added\)/.test(t) && /No one will take your precious! \(`\$The One Ring`` mod added\)/.test(t)
        && /You are keeping your cool! \(`\$Slightly Damp`` mod added\)/.test(t) && /Stretch Growstrong! \(`\$Extended Punch and Build Range\.\.\.`` mod added\)/.test(t) && /You feel your body shrinking\./.test(t),
        (t.match(/[^\n]*mod (added|removed)[^\n]*/g) ?? []).join(" / ").slice(0, 400));
      check("Ring Of Force punches with Punch Power, Ring Of Winds falls slowly (CHAR_FLAG2_SLOW_FALL)", states.some((s) => s.power === 500) && states.some((s) => (s.flags2 & 0x40000) !== 0), JSON.stringify(states.slice(-8)));
      check("The One Ring makes the avatar invisible (the client's invisible flag, no see-through skin), Ring Of Water light blue, Fireproof and Speedy in Water",
        states.some((s) => (s.state & 0x04) !== 0) && !skins.includes(0xffffff00) && skins.includes(0xffd28cff)
        && states.some((s) => (s.state & 0x200) !== 0 && s.water === 250), skins.map((v) => v.toString(16)).join(",") + " " + JSON.stringify(states.map((s) => s.state)));
      check("Ring of Range reaches three tiles further in your own world", states.some((s) => s.build === 0x83 && s.punch === 0x83), JSON.stringify(states.map((s) => [s.build, s.punch])));
    } finally {
      await cleanup(conn, tag, [W], [O]);
    }
  }

  if (runStage(88)) {
    console.log("\n88. Stage: the September season - store banner, Grow Pass tabs, Battalion Chestplate, Royal perks, Grow Royals, Wrench Customization");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const R = "Gr" + tag, K = "Gk" + tag, W = "GS" + tag.toUpperCase();
    const now = new Date(), season = now.getUTCFullYear() * 100 + now.getUTCMonth() + 1;
    const prev = season % 100 === 1 ? (Math.floor(season / 100) - 1) * 100 + 12 : season - 1;
    const gp = (button) => `action|dialog_return\ndialog_name|grow_pass\nbuttonClicked|${button}\n`;
    const wc = (button) => `action|dialog_return\ndialog_name|wrench_customization\nbuttonClicked|${button}\n`;
    const own = (button) => [`action|wrench\n|netid|1\n`, NOOP, `action|dialog_return\ndialog_name|popup\nnetID|1\nbuttonClicked|${button}\n`]; // @note only a window the client was shown is answered
    let kuid = 0;
    try {
      await grant(conn, tag, [[R, 15678, 1], [R, 15680, 1]]);
      for (const n of [R, K]) await warmUp(n, W);
      /* K was last season's Grow Pass champion (the Grow Royals are read again every few seconds) */
      kuid = Number((await conn.query("SELECT uid FROM peer WHERE growid = ?", [K]))[0][0]?.uid ?? 0);
      await conn.query("DELETE FROM grow_pass_royals WHERE season = ?", [prev]);
      await conn.query("INSERT INTO grow_pass_royals (season, place, uid, growid, points) VALUES (?, 1, ?, ?, 9999)", [prev, kuid, K]);
      /* R: Royal Grow Pass, 150 points this season; tier 1's Royal reward was claimed for another season's items */
      await conn.query("UPDATE peer SET royal_until = UNIX_TIMESTAMP() + 86400, royal_gems_day = 0, pass_points = 150, pass_season = ?, pass_royal = 1, pass_free = 0, pass_content = 0, gems = 0 WHERE growid = ?", [season, R]);
      await session(st1(R), 2500);
      const run = await session([...joinW(R, W), "action|store\nlocation|gem\n", NOOP, "action|battlepasspopup\n", NOOP, gp("growPassTab_1"), NOOP, gp("growPassTab_2"), NOOP,
        gp("royal_1"), NOOP, gp("gp_perks"), NOOP, gp("gp_perks"), NOOP, gpk(10, 15674, 0, 0), NOOP,
        ...own("wrench_customization"), NOOP, wc("wc_style_15678"), NOOP, wc("wc_deco_15680"), NOOP, "action|quit\n"], 45000, 900);
      const t = run.join("\n");
      const bannerAt = t.indexOf("add_image_button|image_button_battlepass_banner|interface/large/gui_shop_grow_pass.rttex|bannerlayout|OPENDIALOG|battlepasspopup|");
      check("the store's season banner comes right after the Featured header, alone on its row (before the Starter Farmer Pack)",
        bannerAt > 0 && t.includes("add_banner|interface/large/gui_shop_featured_header.rttex|0|1|\nadd_image_button|image_button_battlepass_banner|") && bannerAt < t.indexOf("add_button|starter_farmer_pack|"),
        t.slice(Math.max(0, bannerAt - 120), bannerAt + 160).replace(/\s+/g, " "));
      check("tapping the banner (action|battlepasspopup) opens the Grow Pass - September Season with the Rewards / Tasks / Leaderboard tabs and the season's banner",
        /Grow Pass - September Season``/.test(t) && /end_dialog\|grow_pass\|/.test(t) && t.includes("add_custom_button|growPassTab_0|image:interface/large/btn_passtabs.rttex;image_size:228,92;frame:1,0;")
        && t.includes("add_custom_button|growPassTab_2|image:interface/large/btn_passtabs.rttex;image_size:228,92;frame:0,2;") && t.includes("add_image_button|gp_season|interface/large/gui_shop_grow_pass.rttex|bannerlayout|"),
        (t.match(/[^\n]*(Grow Pass -|growPassTab_0)[^\n]*/g) ?? []).join(" / ").slice(0, 300));
      check("the season's items are on the track: Battalion Chestplate (Royal 150), Sunset Shades (Royal 300), the Constellation Wrench Style and Decoration, Royal Battalion Chestplate",
        t.includes("add_button_with_icon|royal_1|`5Battalion Chestplate``|staticPurpleFrame|15674|") && t.includes("|royal_2|`5Sunset Shades``|staticGreyFrame|15672|")
        && /\|royal_6\|`5Constellation Wrench Style``\|staticGreyFrame\|15678\|/.test(t) && /\|royal_18\|`5Constellation Wrench Decoration``\|/.test(t) && /\|royal_12\|`5Royal Battalion Chestplate``\|/.test(t)
        && /\|free_24\|`wBattalion Chestplate``\|/.test(t), (t.match(/add_button_with_icon\|royal_1\|[^\n]*/) ?? [""])[0]);
      check("the Royal perks: the claim-the-Gems banner, and the Tasks tab shows the doubled points (Daily Quest 80)",
        t.includes("add_image_button|gp_perks|interface/large/gui_growpass_perks_royal.rttex|bannerlayout|") && /Crazy Jim's Daily Quest: `280`` points/.test(t) && /doubles them/.test(t));
      check("the Leaderboard tab lists this season's Grow Pass Leaders and last season's Grow Royals (with the Gold title)",
        /`6Grow Pass Leaders:``/.test(t) && new RegExp("#\\d+`` `2" + R + "`` - `2150`` points").test(t) && t.includes(`add_label_with_icon|small|\`w${K}\`\` - \`29999\`\` points|left|14408|`),
        (t.match(/[^\n]*(Grow Pass Leaders|points\|left\|1440)[^\n]*/g) ?? []).join(" / ").slice(0, 300));
      const [[row]] = await conn.query("SELECT pass_royal, pass_content, gems, royal_gems_day FROM peer WHERE growid = ?", [R]);
      check("a claim made for another season's items reopens the season's tier: Royal 1 gives the Battalion Chestplate",
        (await invOf(conn, R, 15674)) === 1 && Number(row.pass_content) === 202509 && (Number(row.pass_royal) & 1) === 1 && /you claimed `wBattalion Chestplate`` \(Royal\)/.test(t), JSON.stringify(row));
      check("the Royal Grow Pass claims 5,500 Gems once a day in the window", Number(row.gems) === 5500 && Number(row.royal_gems_day) > 0
        && /you claimed your daily `25500 Gems``/.test(t) && /already claimed today's Gems/.test(t), JSON.stringify(row));
      const states = run.raw.filter((b) => b.length >= 60 && b.readUInt32LE(0) === 4 && b[4] === 20).map((b) => [b.readFloatLE(36), b.readFloatLE(40)]);
      check("Battalion Chestplate: Hunting! (High Jump + Speedy) - faster and higher jumps",
        /Hunting! \(`\$High Jump \+ Speedy : Battalion Chestplate`` mod added\)/.test(t) && states.some(([speed, gravity]) => speed === 310 && gravity === 700), JSON.stringify(states));
      const names = variantCalls(run.raw).filter((c) => c[0] === "OnNameChanged").map((c) => String(c[2] ?? ""));
      check("Wrench Customization: the Constellation Wrench Style and Decoration go on the name's wrench (WrenchCustomization)",
        t.includes("add_button_with_icon|wc_style_15678|`wConstellation Wrench Style``|staticBlueFrame|15678||") && names.some((j) => /"WrenchCustomization":\{"WrenchIconID":15678,"WrenchForegroundID":0,/.test(j))
        && names.some((j) => /"WrenchIconID":15678,"WrenchForegroundID":15680,/.test(j)), names.join(" | ").slice(0, 300) || (t.match(/[^\n]*(Wrench|wc_)[^\n]*/g) ?? []).join(" / ").slice(0, 400));

      /* After a relog: the wrench is saved; K carries last season's Gold Grow Royal of the Month Title */
      await session(st1(R), 2500);
      const back = await session([...joinW(R, W), NOOP, "action|quit\n"], 12000, 900);
      const spawn = variantCalls(back.raw).filter((c) => c[0] === "OnSpawn" && String(c[1]).includes("type|local")).map((c) => String(c[1])).join("\n");
      check("the wrench is saved with the player (OnSpawn's titleIcon after a relog)", /titleIcon\|\{[^\n]*"WrenchIconID":15678,"WrenchForegroundID":15680/.test(spawn), spawn.replace(/\s+/g, " ").slice(-240));
      const code = ("T" + tag).toUpperCase();
      await conn.query("INSERT INTO redeem_codes (code, item, count, uses_left, expires_at) VALUES (?, 242, 1, 5, 0)", [code]);
      const rc = (c) => `action|dialog_return\ndialog_name|redeem_code\ncode|${c}\n`;
      await session(st1(K), 2500);
      const kr = await session([...joinW(K, W), ...own("title_edit"), NOOP, "action|showredeemcodewindow\n", NOOP, rc(code.toLowerCase()), NOOP, rc(code), NOOP, rc("NOPE" + tag), NOOP, "action|quit\n"], 16000, 900);
      const kt = kr.join("\n");
      const [[left]] = await conn.query("SELECT uses_left FROM redeem_codes WHERE code = ?", [code]);
      check("the store's Redeem Code button opens the window; a code gives its item once per account, a wrong one is invalid",
        /end_dialog\|redeem_code\|Cancel\|Redeem\|/.test(kt) && /Code Redeemed!/.test(kt) && /You already redeemed that code/.test(kt) && /That code is invalid/.test(kt)
        && (await invOf(conn, K, 242)) === 1 && Number(left?.uses_left) === 4, kt.replace(/\s+/g, " ").slice(-300));
      await conn.query("DELETE FROM redeem_code_uses WHERE code = ?", [code]);
      await conn.query("DELETE FROM redeem_codes WHERE code = ?", [code]);
      const kspawn = variantCalls(kr.raw).filter((c) => c[0] === "OnSpawn" && String(c[1]).includes("type|local")).map((c) => String(c[1])).join("\n");
      check("last season's top player wears the Gold Grow Royal of the Month Title (on by default, in the Title window)",
        /titleIcon\|\{[^\n]*"TitleIconID":14408/.test(kspawn) && /add_checkbox\|title_royalgold\|[^\n]*\|1/.test(kr.join("\n")), kspawn.replace(/\s+/g, " ").slice(-240));
    } finally {
      await conn.query("DELETE FROM grow_pass_royals WHERE season = ? AND uid = ?", [prev, kuid]);
      await cleanup(conn, tag, [W], [R, K]);
    }
  }

  if (runStage(72)) {
    console.log("\n72. Stage: a zombie's punch infects another player");
    const conn = await gameDb(), tag = Date.now().toString(36).slice(-5);
    const Z = "Zt" + tag, A = "Za" + tag, B = "Zb" + tag, W = "ZOMB" + tag.toUpperCase();
    const punchPk = (px, py, tx, ty) => { const b = Buffer.alloc(60); b.writeInt32LE(4, 0); b.writeInt32LE(0, 4); b.writeInt32LE(0x200 | 0x20, 16); b.writeFloatLE(px, 28); b.writeFloatLE(py, 32); b.writeInt32LE(tx, 48); b.writeInt32LE(ty, 52); return b; };
    try {
      await grant(conn, tag, [[Z, 764, 1]]);
      for (const n of [Z, A, B]) await warmUp(n, W);
      const { x, y, dx } = await doorOf(conn, W);
      const TA = { x: x + dx, y }, TB = { x: x + 2 * dx, y };
      for (const n of [Z, A, B]) await session(st1(n), 2500);
      const [zSeen, aSeen, bSeen] = await Promise.all([
        childSession([...joinW(Z, W), NOOP, gpk(3, 764, TA.x, TA.y), NOOP, NOOP, "action|quit\n"], 26000, 3000),
        childSession([...joinW(A, W), movePk(TA.x * 32, TA.y * 32), ...Array(7).fill(NOOP), punchPk(TA.x * 32, TA.y * 32, TB.x, TB.y), NOOP, NOOP, NOOP, "action|quit\n"], 30000),
        childSession([...joinW(B, W), movePk(TB.x * 32, TB.y * 32), ...Array(13).fill(NOOP), "action|quit\n"], 30000),
      ]);
      const at = aSeen.join("\n"), bt = bSeen.join("\n");
      check("the g-Virus makes the player it hits a zombie", /Infected!`` mod added/.test(at), at.replace(/\s+/g, " ").slice(-300));
      check("the zombie's punch infects the player on the punched tile", /You bit /.test(at) && /Infected!`` mod added/.test(bt), bt.replace(/\s+/g, " ").slice(-300));
      check("the thrower stays human", !/Infected!`` mod added/.test(zSeen.join("\n")));
    } finally {
      await cleanup(conn, tag, [W], [Z, A, B]);
    }
  }

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => { console.error(error); process.exit(1); });
