/**
 * THE DISCORD BOT'S API (src/app/api/discord/*) - against the running site in the isolated test stack.
 *
 * The secret guard, linking with a Settings code (fresh, expired, invalid, a
 * Discord account already taken), the member / members / status / profile /
 * world / price / online answers, the public in-game head, staff moderation
 * from Discord with the panel's rank rules, and unlinking.
 */
import { loadEnv } from "./load-env";
import Module from "node:module";
import { randomInt } from "node:crypto";
import { assertIsolatedTest } from "./assert-isolated-test";
loadEnv();
assertIsolatedTest();

const originalRequire = Module.prototype.require;
// @ts-ignore Node's internal require hook, as in the other integration suites (only "server-only" is stubbed).
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore Forward to Node.
  return originalRequire.call(this, id, ...rest);
};
const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
const { gamePool } = require("../src/lib/game-db") as typeof import("../src/lib/game-db");
const { UPDATES } = require("../src/lib/updates") as typeof import("../src/lib/updates");

const pool = gamePool();
const BASE = process.env.SMOKE_BASE ?? process.env.SITE_URL!;
const SECRET = process.env.BOT_API_SECRET ?? "";
const ids: string[] = [];
let passed = 0;
let failed = 0;
function check(label: string, condition: boolean, detail = "") {
  console.log(`[${condition ? "PASS" : "FAIL"}] ${label}${condition || !detail ? "" : ` -> ${detail}`}`);
  if (condition) passed++;
  else failed++;
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const code = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const snowflake = () => `9${Date.now()}${randomInt(100000, 999999)}`;

async function api(method: "GET" | "POST", path: string, body?: unknown, secret: string | null = SECRET) {
  const res = await fetch(`${BASE}/api/discord/${path}`, {
    method,
    redirect: "manual",
    headers: { ...(secret !== null ? { "x-bot-secret": secret } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = {}; }
  return { status: res.status, json };
}

async function fixture(prefix: string, role = "PLAYER") {
  const growId = `${prefix}${Date.now().toString(36)}`.slice(0, 18);
  const user = await db.user.create({ data: { growId, growIdKey: growId.toLowerCase(), role, password: "x" } });
  ids.push(user.id);
  await pool.execute("INSERT INTO peer(growid,site_user_id,role) VALUES(?,?,?)", [user.growId, user.id, role === "PLAYER" ? 0 : role === "ADMIN" ? 1 : 2]);
  return user;
}

/** A Settings code for the account, then the bot's /link with it. */
async function link(userId: string, discordId: string) {
  const c = code();
  await db.discordLinkCode.deleteMany({ where: { userId } });
  await db.discordLinkCode.create({ data: { code: c, userId, expiresAt: new Date(Date.now() + 600_000) } });
  return api("POST", "link", { code: c, discordId, discordTag: `tester${discordId.slice(-4)}` });
}

async function main() {
  console.log("\nThe secret");
  check("the test stack gives the site a bot secret", SECRET.length >= 16);
  check("no secret: 404", (await api("GET", "status", undefined, null)).status === 404);
  check("a wrong secret of the same length: 404", (await api("GET", "status", undefined, "x".repeat(SECRET.length))).status === 404);
  check("a wrong short secret: 404", (await api("GET", "members", undefined, "nope")).status === 404);

  const player = await fixture("DcP");
  const other = await fixture("DcQ");
  const admin = await fixture("DcA", "ADMIN");
  const dev = await fixture("DcD", "DEVELOPER");
  const [pId, qId, aId, dId] = [snowflake(), snowflake(), snowflake(), snowflake()];

  console.log("\nLinking");
  const linked = await link(player.id, pId);
  check("a fresh code links the Discord account", linked.json.ok === true && linked.json.growId === player.growId && linked.json.role === "PLAYER" && linked.json.supporterTier === 0, JSON.stringify(linked.json));
  check("the code is used up", (await db.discordLinkCode.count({ where: { userId: player.id } })) === 0);
  check("the account remembers the Discord id and name", (await db.user.findUnique({ where: { id: player.id } }))?.discordId === pId);

  const old = code();
  await db.discordLinkCode.create({ data: { code: old, userId: other.id, expiresAt: new Date(Date.now() - 1000) } });
  check("an expired code is refused", (await api("POST", "link", { code: old, discordId: qId, discordTag: "q" })).json.error === "expired");
  check("an unknown code is refused", (await api("POST", "link", { code: code(), discordId: snowflake(), discordTag: "x" })).json.error === "invalid_code");
  const taken = code();
  await db.discordLinkCode.create({ data: { code: taken, userId: other.id, expiresAt: new Date(Date.now() + 600_000) } });
  check("a Discord account linked to someone else is refused", (await api("POST", "link", { code: taken, discordId: pId, discordTag: "p" })).json.error === "discord_taken");
  check("the other player links their own Discord", (await link(other.id, qId)).json.ok === true);

  console.log("\nWhat the bot reads");
  const member = (await api("GET", `member?discordId=${pId}`)).json;
  check("member: GrowID, rank, supporter tier, level, no sanctions", member.linked === true && member.growId === player.growId && member.role === "PLAYER" &&
    member.supporterTier === 0 && typeof member.level === "number" && member.banned === false && member.muted === false, JSON.stringify(member));
  check("member: an unknown Discord account is not linked", (await api("GET", `member?discordId=${snowflake()}`)).json.linked === false);
  const members = (await api("GET", "members")).json.members as { discordId: string; growId: string }[];
  check("members lists every linked account", Array.isArray(members) && members.some((m) => m.discordId === pId && m.growId === player.growId) && members.some((m) => m.discordId === qId));
  const status = (await api("GET", "status")).json as { serverUp?: unknown; online?: unknown; maintenance?: { on?: unknown }; events?: unknown; news?: { id?: string } };
  check("status: server, players, maintenance, events and the latest news", typeof status.serverUp === "boolean" && typeof status.online === "number" &&
    typeof status.maintenance?.on === "boolean" && Array.isArray(status.events) && status.news?.id === UPDATES[0]?.id, JSON.stringify(status).slice(0, 300));
  const staffLine = UPDATES.flatMap((u) => u.staff?.en ?? [])[0];
  check("status never carries the staff-only lines", !staffLine || !JSON.stringify(status).includes(staffLine.slice(0, 24)));
  const profile = (await api("GET", `profile?growId=${player.growId}`)).json as { found?: boolean; growId?: string; avatarUrl?: string; titles?: unknown };
  check("profile: the player's card with the in-game head", profile.found === true && profile.growId === player.growId && String(profile.avatarUrl).includes(`/api/avatar/${player.growId}`) && Array.isArray(profile.titles), JSON.stringify(profile));
  check("profile: nobody by that name", (await api("GET", "profile?growId=NoSuchGrowId123")).json.found === false);
  const head = await fetch(`${BASE}/api/avatar/${player.growId}`, { redirect: "manual" });
  check("the in-game head is public (Discord shows it)", head.status === 200 && (head.headers.get("content-type") ?? "").includes("image/png"), String(head.status));
  const poll = await fetch(`${BASE}/api/avatar/${player.growId}?meta=1`, { redirect: "manual" });
  check("its version poll stays behind the login", poll.status === 307 && (poll.headers.get("location") ?? "").includes("/login"), String(poll.status));

  const worldName = `DCW${Date.now().toString(36).toUpperCase()}`.slice(0, 24);
  await pool.execute("INSERT INTO world (name, owner) VALUES (?, (SELECT uid FROM peer WHERE site_user_id = ?))", [worldName, admin.id]);
  const world = (await api("GET", `world?name=${worldName.toLowerCase()}`)).json as { found?: boolean; owner?: string; locked?: boolean; players?: unknown };
  check("world: the owner and who is in it", world.found === true && world.owner === admin.growId && world.locked === true && Array.isArray(world.players), JSON.stringify(world));
  check("world: no such world", (await api("GET", "world?name=NOSUCHWORLDXYZ123")).json.found === false);
  const price = (await api("GET", "price?q=dirt")).json as { items?: { name: string; priceWl: number | null }[] };
  check("price: the best match first", Array.isArray(price.items) && price.items.length > 0 && price.items[0].name.toLowerCase() === "dirt", JSON.stringify(price).slice(0, 200));
  const online = (await api("GET", "online")).json as { count?: number; players?: unknown };
  check("online: a count and the names", typeof online.count === "number" && Array.isArray(online.players));

  console.log("\nModeration from Discord");
  await link(admin.id, aId);
  await link(dev.id, dId);
  const moderate = (actor: string, action: string, growId: string, minutes = 0, reason = "discord test") =>
    api("POST", "moderate", { actorDiscordId: actor, action, growId, minutes, reason });
  check("a player can't moderate", (await moderate(pId, "ban", other.growId, 60)).json.ok === false);
  check("staff can't act on a higher rank", (await moderate(aId, "ban", dev.growId, 60)).json.ok === false);
  check("an unknown action is refused", (await moderate(aId, "explode", other.growId)).status === 400);
  const ban = await moderate(aId, "ban", other.growId, 60);
  check("staff ban a player for an hour", ban.json.ok === true && (await db.user.findUnique({ where: { id: other.id } }))?.banned === true, JSON.stringify(ban.json));
  check("the ban shows on the member", (await api("GET", `member?discordId=${qId}`)).json.banned === true);
  check("the decision is in the staff log", (await db.adminLog.count({ where: { actorId: admin.id, targetId: other.id, action: "BAN" } })) === 1);
  check("staff lift the ban", (await moderate(aId, "unban", other.growId)).json.ok === true && (await db.user.findUnique({ where: { id: other.id } }))?.banned === false);
  check("a mute shows on the member", (await moderate(aId, "mute", other.growId, 30)).json.ok === true && (await api("GET", `member?discordId=${qId}`)).json.muted === true);
  check("and the unmute", (await moderate(aId, "unmute", other.growId)).json.ok === true && (await api("GET", `member?discordId=${qId}`)).json.muted === false);
  const kick = await moderate(aId, "kick", other.growId);
  const [kicked] = await pool.query("SELECT banned_until FROM peer WHERE site_user_id = ?", [other.id]);
  const until = Number((kicked as { banned_until: number }[])[0]?.banned_until ?? 0);
  check("a kick is a one-minute game ban (the site account is untouched)", kick.json.ok === true && until > Date.now() / 1000 && until <= Date.now() / 1000 + 70 &&
    (await db.user.findUnique({ where: { id: other.id } }))?.banned === false, `${JSON.stringify(kick.json)} ${until}`);

  console.log("\nUnlinking");
  check("the bot's /unlink lets go", (await api("POST", "unlink", { discordId: pId })).json.ok === true && (await api("GET", `member?discordId=${pId}`)).json.linked === false);
  check("unlinking twice says not linked", (await api("POST", "unlink", { discordId: pId })).json.error === "not_linked");
  await pool.execute("DELETE FROM world WHERE name = ?", [worldName]);
}

main().catch((error) => { failed++; console.error(error); }).finally(async () => {
  if (ids.length) {
    const users = await db.user.findMany({ where: { id: { in: ids } }, select: { growId: true } });
    await pool.query(`DELETE FROM peer WHERE site_user_id IN (${ids.map(() => "?").join(",")})`, ids).catch(() => undefined);
    if (users.length)
      await pool.query(`DELETE FROM security_events WHERE growid IN (${users.map(() => "?").join(",")}) OR actor IN (${users.map(() => "?").join(",")})`,
        [...users.map((u) => u.growId), ...users.map((u) => u.growId)]).catch(() => undefined);
    await db.securityOutbox.deleteMany({ where: { userId: { in: ids } } });
    await db.moderationOutbox.deleteMany({ where: { userId: { in: ids } } });
    await db.adminLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { targetId: { in: ids } }] } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
  }
  await db.$disconnect();
  await pool.end();
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
});
