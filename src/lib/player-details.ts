import "server-only";
import { notFound } from "next/navigation";
import type { RowDataPacket } from "mysql2/promise";
import { getCurrentUser } from "@/lib/auth";
import { isDeveloper, canEditAccount } from "@/lib/roles";
import { db } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { gamePool, decodeInventory } from "@/lib/game-db";
import { gameRoleName } from "@/lib/game-social-shared";

type Read<T> = { ok: true; value: T } | { ok: false };
async function read<T>(fn: () => Promise<T>): Promise<Read<T>> {
  try { return { ok: true, value: await fn() }; } catch { return { ok: false }; }
}
async function rows<T>(sql: string, args: unknown[] = []): Promise<T[]> {
  const [result] = await gamePool().query<(RowDataPacket & T)[]>(sql, args);
  return result;
}
const date = (n: number) => Number(n) > 0 ? new Date(Number(n) * 1000) : null;
const plain = (value: Buffer | string | null) => (Buffer.isBuffer(value) ? value.toString("utf8") : value ?? "")
  .replace(/`./gu, "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ");
type Peer = {
  uid: number; growid: string; role: number; gems: number; level: number; xp: number;
  inventory: Buffer | null; recent_worlds: Buffer | null; online: number; current_world: string | null;
  last_seen: number; banned_until: number; muted_until: number; ban_reason: string | null; titles: number;
  sub_until: number; royal_until: number; supporter: number;
};
type Person = { uid: number; growid: string; role: number; online: number; current_world: string | null; last_seen: number };
const person = (p: Person) => ({ uid: p.uid, growId: p.growid, role: gameRoleName(Number(p.role)),
  online: Number(p.online) === 1, world: p.current_world, lastSeen: date(p.last_seen) });
const PERSON_COLUMNS = "p.uid,p.growid,p.role,p.online,p.current_world,p.last_seen";
const PEER_COLUMNS = "uid,growid,role,gems,level,xp,inventory,recent_worlds,online,current_world,last_seen,banned_until,muted_until,ban_reason,titles,sub_until,royal_until,supporter";

/** Founder authorization lives beside the queries, not only in the page or hidden links. */
export async function playerDetails(growId: string, before = "") {
  const actor = await getCurrentUser();
  if (!actor || !isDeveloper(actor.role)) notFound();
  if (!/^[a-zA-Z0-9_]{2,18}$/.test(growId)) notFound();
  // Deliberate allowlist: password, OTPs, tokens, session IDs and payment addresses are never selected.
  const siteRow = await db.user.findUnique({ where: { growIdKey: growId.toLowerCase() }, select: {
    id: true, growId: true, role: true, email: true, emailVerified: true, otpEnabled: true,
    createdAt: true, lastSeen: true, plan: true, planUntil: true, oldTokens: true, tokenQuarters: true, tokenCents: true,
    worldLocks: true, banned: true, bannedUntil: true, banReason: true, mutedUntil: true,
  } });
  const site = siteRow ? { ...siteRow, email: decrypt(siteRow.email) } : null;
  const game = await read(async () => {
    // A reused GrowID must not be attached to a different, deleted site identity.
    const result = site ? await rows<Peer>(`SELECT ${PEER_COLUMNS} FROM peer WHERE site_user_id=? OR (LOWER(growid)=LOWER(?) AND (site_user_id IS NULL OR site_user_id='')) ORDER BY (site_user_id=?) DESC LIMIT 1`, [site.id, growId, site.id])
      : await rows<Peer>(`SELECT ${PEER_COLUMNS} FROM peer WHERE LOWER(growid)=LOWER(?) LIMIT 1`, [growId]);
    const p = result[0];
    if (!p) return null;
    const inventoryValid = !!p.inventory && p.inventory.length >= 6 && p.inventory.readInt16LE(4) >= 0
      && p.inventory.length === 6 + p.inventory.readInt16LE(4) * 4;
    const inventory = inventoryValid ? decodeInventory(p.inventory) : null;
    const items = inventory?.slots.filter(s => s.id > 0 && s.count > 0) ?? [];
    const catalog = await db.item.findMany({ where: { itemId: { in: items.map(s => s.id) } }, select: { itemId: true, name: true, image: true, color: true, glyph: true } });
    const names = new Map(catalog.map(i => [i.itemId, i]));
    return { ...person(p), gems: Number(p.gems), level: Number(p.level), xp: Number(p.xp), titles: Number(p.titles),
      inventory: inventory ? { slotSize: inventory.slotSize, items: items.map(s => ({ ...s, ...(names.get(s.id) ?? { name: `#${s.id}` }) })) } : null,
      recentWorlds: plain(p.recent_worlds).split("\n").map(s => s.trim()).filter(Boolean).slice(-6).reverse(),
      bannedUntil: date(p.banned_until), bannedForever: Number(p.banned_until) < 0, banReason: p.ban_reason,
      mutedUntil: date(p.muted_until), mutedForever: Number(p.muted_until) < 0,
      /* The game's own memberships (server: peer.hpp supporter_tier): OldToken top-ups (peer.supporter), the 1-Year Subscription, the Royal Grow Pass */
      perks: { supporter: Math.max(0, Math.min(2, Number(p.supporter) || 0)), subUntil: date(p.sub_until), royalUntil: date(p.royal_until) } };
  });
  if (!site && game.ok && !game.value) notFound();
  const uid = game.ok ? game.value?.uid : undefined;
  const [presence, worlds, friends, guild, chat, activity, adminLog] = await Promise.all([
    read(async () => {
      const [status] = await rows<{ running: number; beat_at: number }>("SELECT running,beat_at FROM server_status WHERE id=1");
      return !!status && Number(status.running) === 1 && Date.now() / 1000 - Number(status.beat_at) < 30;
    }),
    uid ? read(async () => rows<{ name: string; is_public: number }>("SELECT name,is_public FROM world WHERE owner=? ORDER BY name LIMIT 1000", [uid])) : null,
    uid ? read(async () => (await rows<Person>(`SELECT ${PERSON_COLUMNS} FROM friends f JOIN peer p ON p.uid=f.friend_uid WHERE f.uid=? ORDER BY p.growid LIMIT 1000`, [uid])).map(person)) : null,
    uid ? read(async () => {
      const [g] = await rows<{ id: number; name: string; statement: string; home_world: string; rank: number }>("SELECT g.id,g.name,g.statement,g.home_world,m.`rank` FROM guild_members m JOIN guilds g ON g.id=m.guild_id WHERE m.uid=? LIMIT 1", [uid]);
      if (!g) return null;
      const members = await rows<Person & { rank: number }>(`SELECT ${PERSON_COLUMNS},m.\`rank\` FROM guild_members m JOIN peer p ON p.uid=m.uid WHERE m.guild_id=? ORDER BY m.\`rank\` DESC,p.growid LIMIT 1000`, [g.id]);
      return { name: g.name, statement: plain(g.statement), homeWorld: g.home_world, rank: Number(g.rank), members: members.map(p => ({ ...person(p), rank: Number(p.rank) })) };
    }) : null,
    uid ? read(async () => {
      const cursor = /^[1-9]\d{0,18}$/.test(before) ? before : "";
      // IDs stay strings for BIGINT precision; sorting must use the numeric base column, not the text alias.
      const messages = await rows<{ id: string; world: string; kind: string; body: Buffer; occurred_at: number }>(
        `SELECT CAST(id AS CHAR) AS id,world,kind,body,occurred_at FROM game_public_chat WHERE uid=? AND occurred_at>=? ${cursor ? "AND game_public_chat.id<?" : ""} ORDER BY game_public_chat.id DESC LIMIT 51`,
        [uid, Math.floor(Date.now() / 1000) - 7 * 86400, ...(cursor ? [cursor] : [])]);
      const [status] = await rows<{ enabled_at: number; last_flush_at: number; dropped: number }>("SELECT enabled_at,last_flush_at,dropped FROM game_public_chat_status WHERE id=1");
      return { messages: messages.slice(0, 50).map(m => ({ id: m.id, world: m.world, kind: m.kind, text: plain(m.body), at: date(m.occurred_at) })),
        more: messages.length > 50, enabledAt: status ? date(status.enabled_at) : null,
        healthy: !!status && Date.now() / 1000 - Number(status.last_flush_at) < 30, dropped: Number(status?.dropped ?? 0) };
    }) : null,
    site ? db.activityLog.findMany({ where: { userId: site.id }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, kind: true, message: true, createdAt: true } }) : [],
    site ? db.adminLog.findMany({ where: { targetId: site.id }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, action: true, detail: true, createdAt: true, actor: { select: { growId: true } } } }) : [],
  ]);
  return { site, game, presence, worlds, friends, guild, chat, activity, adminLog,
    canEdit: !!site && canEditAccount(actor, site), isSelf: site?.id === actor.id, at: new Date() };
}
