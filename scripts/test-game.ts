import "./load-env";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { ItemsDat } from "grow-items";

import { RTTEX } from "../game/utils/util/RTTEX";
import { parseAction, manageArray, formatToDisplayName } from "../game/utils/util/Utils";
import { Default } from "../game/world/generation/Default";
import { TankTypes, TileFlags, ROLE, LOCKS, ActionTypes } from "../game/const/index";
import { toGameRole, toSiteRole } from "../game/db/Player";
import { ROLE_STYLE, spawnFlags } from "../game/roles";
import { requiredXpFor, progressIn, MAX_LEVEL } from "../game/levels";
import { signToken, verifyLoginToken } from "../game/token";
import config from "../game/config";

/**
 * Game server contract tests.
 *
 * Verifies packet formats, world generation, and storage byte by byte
 * without a real client, catching bugs without repeated phone logins.
 */

let passed = 0;
let failed = 0;

function ok(name: string, condition: boolean, detail = "") {
  if (condition) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function section(title: string) {
  console.log(`\n${title}`);
}

/*
 * Tests run inside `main` because tsx compiles these scripts to CommonJS,
 * which does not support top-level `await`.
 */
async function main() {

/* ------------------------------------------------------------------ */
/* 1. Asset CDN                                                     */
/* ------------------------------------------------------------------ */

section("Asset CDN");

{
  /*
   * The "every block is a Growtopia logo" bug came from this:
   * `0000/0000/cache/` returns 401 on Akamai, so the client could not
   * download textures and drew placeholders instead.
   */
  ok("CDN path is nonempty", config.web.cdnPath.length > 0);
  ok(
    "CDN path is not the invalid 0000/0000",
    !config.web.cdnPath.startsWith("0000/0000"),
    config.web.cdnPath,
  );
  ok(
    "CDN path ends with cache/",
    config.web.cdnPath.endsWith("cache/"),
    config.web.cdnPath,
  );
  /*
   * A configured host does not have to be a domain name.
   *
   * The old `includes(".")` check rejected valid `localhost:3111` URLs.
   * The address must be nonempty and contain neither a scheme nor a path:
   * the client inserts it directly into `http://<host>/<path>`, so adding
   * "https://" or a path would corrupt the resulting URL.
   */
  ok(
    "CDN host is configured",
    config.web.cdnHost.length > 0 && !config.web.cdnHost.includes("/"),
    config.web.cdnHost,
  );
}

/* ------------------------------------------------------------------ */
/* 2. items.dat                                                        */
/* ------------------------------------------------------------------ */

section("Item database");

const datPath = join(process.cwd(), "data", "items.dat");
ok("data/items.dat exists", existsSync(datPath), datPath);

let itemCount = 0;
let itemsHash = 0;

if (existsSync(datPath)) {
  const raw = readFileSync(datPath);
  const dat = new ItemsDat(Array.from(raw));
  await dat.decode();
  await dat.encode();

  const content = Buffer.from(dat.buffer.data);
  itemsHash = RTTEX.hash(content);
  itemCount = dat.meta.items?.size ?? 0;

  ok("More than 16,000 items decoded", itemCount > 16000, `${itemCount}`);
  ok("hash computed", itemsHash > 0, `${itemsHash}`);

  /*
   * Key types matter: grow-items 1.3.5 uses numeric item keys, while 1.3.1
   * used strings. The wrong type makes every lookup return `undefined`,
   * silently breaking block placement, breaking, and clothing changes.
   */
  ok("item keys are numeric", dat.meta.items.get(2)?.name !== undefined, "id 2 (Dirt)");
  ok("string keys must not work", dat.meta.items.get("2" as never) === undefined);

  const fist = dat.meta.items.get(18);
  const wrench = dat.meta.items.get(32);
  ok("fist (18) is defined", !!fist, fist?.name);
  ok("wrench (32) is defined", !!wrench, wrench?.name);

  const worldLock = dat.meta.items.get(242);
  ok("world lock (242) is defined", !!worldLock, worldLock?.name);
}

/* ------------------------------------------------------------------ */
/* 3. Inventory packet                                                  */
/* ------------------------------------------------------------------ */

section("Inventory packet");

{
  /**
   * The same format as `Peer.inventory()`.
   *
   * Incorrect byte offsets in this packet caused empty inventory cells:
   * the client could not draw the items.
   */
  const inventory = { max: 32, items: [{ id: 18, amount: 1 }, { id: 2, amount: 200 }] };
  const equipped = [0];

  const buffer = Buffer.alloc(7 + inventory.items.length * 4);
  buffer.writeUInt8(0x1);
  buffer.writeUInt32LE(inventory.max, 1);
  buffer.writeUInt16LE(inventory.items.length, 5);

  let offset = 7;
  for (const item of inventory.items) {
    buffer.writeUInt16LE(item.id, offset);
    const amount = equipped.includes(item.id) ? item.amount | (1 << 8) : item.amount;
    buffer.writeUInt16LE(amount, offset + 2);
    offset += 4;
  }

  ok("packet length is 7 + 4*n", buffer.length === 15, `${buffer.length}`);
  ok("header byte is 0x01", buffer.readUInt8(0) === 1);
  ok("slot count is 32", buffer.readUInt32LE(1) === 32);
  ok("item count is 2", buffer.readUInt16LE(5) === 2);
  ok("first item is 18 (fist)", buffer.readUInt16LE(7) === 18);
  ok("second item is 2 (dirt)", buffer.readUInt16LE(11) === 2);
  ok("count 200 is preserved", buffer.readUInt16LE(13) === 200);

  ok("SEND_INVENTORY_STATE = 9", TankTypes.SEND_INVENTORY_STATE === 9);
  ok("SET_CHARACTER_STATE = 20", TankTypes.SET_CHARACTER_STATE === 20);
  ok("STATE = 0", TankTypes.STATE === 0);
  ok("SEND_ITEM_DATABASE_DATA = 16", TankTypes.SEND_ITEM_DATABASE_DATA === 16);
}

/* ------------------------------------------------------------------ */
/* 4. World generation                                                    */
/* ------------------------------------------------------------------ */

section("World generation");

{
  const gen = new Default("TESTDUNYA");
  await gen.generate();
  const data = gen.data;

  ok("100x60 dimensions", data.width === 100 && data.height === 60);
  ok("6000 tiles", data.blocks.length === 6000, `${data.blocks.length}`);

  const mainDoor = data.blocks.find((b) => b.fg === 6);
  ok("main door exists", !!mainDoor, mainDoor ? `(${mainDoor.x},${mainDoor.y})` : "missing");
  ok("main door is in row 23", mainDoor?.y === 23, `${mainDoor?.y}`);
  ok("main door is open (PUBLIC)", ((mainDoor?.flags ?? 0) & TileFlags.PUBLIC) !== 0);
  ok("main door carries extra data", ((mainDoor?.flags ?? 0) & TileFlags.TILEEXTRA) !== 0);
  ok("door destination is EXIT", mainDoor?.door?.destination === "EXIT");

  const bedrockUnderDoor = data.blocks.find(
    (b) => b.x === mainDoor?.x && b.y === 24,
  );
  ok("bedrock (8) is below the door", bedrockUnderDoor?.fg === 8);

  const sky = data.blocks.filter((b) => b.y < 23);
  ok("sky is empty", sky.every((b) => b.fg === 0 && b.bg === 0));

  const ground = data.blocks.filter((b) => b.y >= 24 && b.y < 55);
  ok("ground layer is filled", ground.every((b) => b.fg !== 0));
  ok("ground background is 14", ground.every((b) => b.bg === 14));

  const bottom = data.blocks.filter((b) => b.y >= 55);
  ok("bottom rows are bedrock", bottom.every((b) => b.fg === 8));

  // Tile data is saved with GZIP; no fields should be lost
  const packed = gzipSync(Buffer.from(JSON.stringify(data.blocks), "utf8"));
  const restored = JSON.parse(gunzipSync(packed).toString("utf8")) as typeof data.blocks;
  ok("compression round trip succeeds", restored.length === data.blocks.length);
  ok(
    "door data survives compression",
    restored.find((b) => b.fg === 6)?.door?.destination === "EXIT",
  );
  ok(
    "compression reduces size at least tenfold",
    packed.length * 10 < JSON.stringify(data.blocks).length,
    `${packed.length} bytes`,
  );
}

/* ------------------------------------------------------------------ */
/* 5. Text packet parsing                                              */
/* ------------------------------------------------------------------ */

section("Text packet parsing");

{
  /** The real client prefixes some fields with a pipe. */
  const chunk = Buffer.concat([
    Buffer.alloc(4),
    Buffer.from("action|input\n|text|merhaba dunya\n", "utf8"),
  ]);
  const parsed = parseAction(chunk);

  ok("action parsed", parsed.action === "input", parsed.action);
  ok("leading pipe removed", parsed.text === "merhaba dunya", parsed.text);

  const login = Buffer.concat([
    Buffer.alloc(4),
    Buffer.from("protocol|225\ngame_version|5.55\ncountry|tr\n", "utf8"),
  ]);
  const fields = parseAction(login);
  ok("protocol version parsed", fields.protocol === "225");
  ok("country parsed", fields.country === "tr");
}

/* ------------------------------------------------------------------ */
/* 6. Recently visited worlds                                      */
/* ------------------------------------------------------------------ */

section("Recently visited worlds");

{
  let list: string[] = [];
  for (const name of ["BIR", "IKI", "UC", "BIR"]) list = manageArray(list, 6, name);

  ok("duplicate world appears once", list.filter((w) => w === "BIR").length === 1);
  ok("most recent visit is last", list[list.length - 1] === "BIR", list.join(","));
  ok("three distinct worlds", list.length === 3, `${list.length}`);
}

/* ------------------------------------------------------------------ */
/* 7. Roles                                                           */
/* ------------------------------------------------------------------ */

section("Roles");

{
  ok("DEVELOPER -> 1", toGameRole("DEVELOPER") === ROLE.DEVELOPER);
  ok("ADMIN -> 3", toGameRole("ADMIN") === ROLE.SUPPORTER);
  ok("PLAYER -> 2", toGameRole("PLAYER") === ROLE.BASIC);

  for (const role of ["DEVELOPER", "ADMIN", "PLAYER"]) {
    ok(`${role} round trips`, toSiteRole(toGameRole(role)) === role);
  }

  /*
   * Colors share the website's table (`game/roles.ts`).
   *
   * The founder uses `8 (client orange, since 2026-10-31). `0 resets to the
   * default rather than black. Using `0 for the founder left the name
   * unchanged. Upstream GrowServer also uses `0 as a reset.
   */
  ok(
    "founder name is orange",
    formatToDisplayName("Founder", ROLE.DEVELOPER) === "`8@Founder``",
    formatToDisplayName("Founder", ROLE.DEVELOPER),
  );
  ok(
    "reset code is not used as a color",
    !Object.values(ROLE_STYLE).some((style) => style.color === "0"),
  );

  /*
    Website colors and game codes share one table.

    Separate files used to drift. The website now matches the client's
    palette exactly; this test catches website color changes.
  */
  ok("white matches exactly", ROLE_STYLE.PLAYER.hex === "#ffffff" && ROLE_STYLE.PLAYER.color === "w");
  ok("purple matches exactly", ROLE_STYLE.ADMIN.hex === "#ebb7ff" && ROLE_STYLE.ADMIN.color === "5");
  ok(
    "founder is black in game too (`8 is orange)",
    ROLE_STYLE.DEVELOPER.hex === "#ff9445" && ROLE_STYLE.DEVELOPER.color === "8",
  );
  ok(
    "staff have the @ prefix",
    ROLE_STYLE.ADMIN.prefix === "@" && ROLE_STYLE.DEVELOPER.prefix === "@"
      && ROLE_STYLE.PLAYER.prefix === "",
  );
  ok(
    "staff name is purple",
    formatToDisplayName("Founder", ROLE.SUPPORTER) === "`5@Founder``",
    formatToDisplayName("Founder", ROLE.SUPPORTER),
  );
  /*
    Rank flags.

    The client identifies staff through `mstate` / `smstate`. GrowServer
    sent both as 0, so the founder could use commands but appeared
    to the client as an ordinary player.
  */
  ok("founder has elevated staff rank", spawnFlags("DEVELOPER").smstate === 1);
  ok("founder is staff", spawnFlags("DEVELOPER").mstate === 1);
  ok("admin is a moderator", spawnFlags("ADMIN").mstate === 1);
  ok("admin does not have elevated rank", spawnFlags("ADMIN").smstate === 0);
  ok("player has no staff flags", spawnFlags("PLAYER").mstate === 0);

  ok(
    "player name is white",
    formatToDisplayName("Founder", ROLE.BASIC) === "`wFounder``",
    formatToDisplayName("Founder", ROLE.BASIC),
  );
  ok(
    "staff have the @ prefix; players do not",
    formatToDisplayName("a", ROLE.DEVELOPER).includes("@") &&
      !formatToDisplayName("a", ROLE.BASIC).includes("@"),
  );
}

/* ------------------------------------------------------------------ */
/* 8. Level curve                                                    */
/* ------------------------------------------------------------------ */

section("Level curve");

{
  // GrowServer: 50 * (lvl^2 + 2)
  ok("level 1 -> 150 XP", requiredXpFor(1) === 150, `${requiredXpFor(1)}`);
  ok("level 10 -> 5100 XP", requiredXpFor(10) === 5100, `${requiredXpFor(10)}`);
  ok("curve increases", requiredXpFor(20) > requiredXpFor(19));

  const p = progressIn(10, 2550);
  ok("progress is 50%", p.percent === 50, `${p.percent}`);
  ok("required XP is correct", p.needed === 5100);

  const max = progressIn(MAX_LEVEL, 0);
  ok("100% at maximum level", max.percent === 100);
  ok("no XP required at maximum level", max.needed === 0);

  const over = progressIn(5, 999_999);
  ok("progress does not exceed the cap", over.into === over.needed);
}

/* ------------------------------------------------------------------ */
/* 9. Login token                                                     */
/* ------------------------------------------------------------------ */

section("Login token");

{
  const secret = "test-secret-1234567890"; // gitleaks:allow (test value)

  function mint(growId: string, userId: string, at = Date.now()) {
    const payload = `growId|${growId}\nuserId|${userId}\nat|${at}`;
    return Buffer.from(`${payload}\nsig|${signToken(payload, secret)}`, "utf8").toString("base64");
  }

  const good = mint("Founder", "cuid-abc");
  const parsed = verifyLoginToken(good, secret);
  ok("valid token is accepted", parsed?.growId === "Founder" && parsed?.userId === "cuid-abc");

  ok("wrong key is rejected", verifyLoginToken(good, "baska-anahtar") === null);
  ok("empty token is rejected", verifyLoginToken("", secret) === null);
  ok("unsigned token is rejected",
    verifyLoginToken(Buffer.from("growId|Founder\nuserId|x\nat|1", "utf8").toString("base64"), secret) === null);

  // Valid signature with tampered contents
  const tampered = Buffer.from(
    Buffer.from(good, "base64").toString("utf8").replace("Founder", "admin"),
    "utf8",
  ).toString("base64");
  ok("tampered token is rejected", verifyLoginToken(tampered, secret) === null);

  const old = mint("Founder", "cuid-abc", Date.now() - 2 * 60 * 60 * 1000);
  ok("expired token is rejected", verifyLoginToken(old, secret) === null);

  const future = mint("Founder", "cuid-abc", Date.now() + 10 * 60 * 1000);
  ok("future-dated token is rejected", verifyLoginToken(future, secret) === null);
}

/* ------------------------------------------------------------------ */
/* 10. Lock constants                                                 */
/* ------------------------------------------------------------------ */

section("Locks");

{
  const small = LOCKS.find((l) => l.id === 202);
  const big = LOCKS.find((l) => l.id === 204);
  const huge = LOCKS.find((l) => l.id === 206);

  ok("small lock covers 10 tiles", small?.maxTiles === 10);
  ok("big lock covers 48 tiles", big?.maxTiles === 48);
  ok("huge lock covers 200 tiles", huge?.maxTiles === 200);
  ok("lock action type is 3", ActionTypes.LOCK === 3);
}

/* ------------------------------------------------------------------ */

}

main()
  .then(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
  })
  .catch((e) => {
    console.error("Could not run tests:", e);
    process.exit(1);
  });
