import "server-only";
import type { RowDataPacket } from "mysql2/promise";
import { db } from "@/lib/db";
import {
  avatarVersion,
  gameControl,
  gameEvents,
  gameModeration,
  gameOnlinePeers,
  gamePeer,
  gamePeerByName,
  gamePeersByUids,
  gamePool,
  gameServerStatus,
  gameTitles,
} from "@/lib/game-db";
import { GAME_EVENTS } from "@/lib/game-events";
import { supporterTier } from "@/lib/supporter-rules";
import { TITLES, visibleTitles } from "@/lib/titles";
import { UPDATES } from "@/lib/updates";

/**
 * WHAT THE DISCORD BOT READS (src/app/api/discord/*).
 *
 * Everything here is what a player could already see on the site or in the
 * game: who is online (the game marks /invis staff offline, so they are never
 * listed), a profile, a world's owner and visitors, item prices, the server's
 * status and the latest update note (its public lines only).
 */

const SITE = process.env.PUBLIC_SITE_URL ?? process.env.SITE_URL ?? "https://oldgrowtopia.com";

/** A site mute is stored 100 years ahead for "permanent". */
const PERMANENT_AFTER_MS = 50 * 365 * 86400_000;

type Sanction = { active: boolean; until: Date | null };

/** Two sanctions (site + game) as one: active if either is; permanent if an active one is. */
function merge(a: Sanction, b: Sanction): Sanction {
  const active = a.active || b.active;
  if (!active) return { active: false, until: null };
  const ends = [a, b].filter((s) => s.active);
  if (ends.some((s) => s.until === null)) return { active: true, until: null };
  return { active: true, until: new Date(Math.max(...ends.map((s) => s.until!.getTime()))) };
}

function siteSanctions(u: { banned: boolean; bannedUntil: Date | null; mutedUntil: Date | null }, now = Date.now()) {
  const ban: Sanction = u.banned && (!u.bannedUntil || u.bannedUntil.getTime() > now)
    ? { active: true, until: u.bannedUntil }
    : { active: false, until: null };
  const muteEnd = u.mutedUntil?.getTime() ?? 0;
  const mute: Sanction = muteEnd > now
    ? { active: true, until: muteEnd - now > PERMANENT_AFTER_MS ? null : u.mutedUntil }
    : { active: false, until: null };
  return { ban, mute };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

type LinkedUser = {
  id: string;
  growId: string;
  role: string;
  level: number;
  discordId: string | null;
  banned: boolean;
  bannedUntil: Date | null;
  mutedUntil: Date | null;
  plan: string;
  planUntil: Date | null;
};

const LINKED_SELECT = { id: true, growId: true, role: true, level: true, discordId: true, banned: true, bannedUntil: true, mutedUntil: true, plan: true, planUntil: true } as const;

/** One linked account: rank, supporter tier, level and the ban/mute in force (site or game). */
export async function memberView(discordId: string) {
  const user = await db.user.findFirst({ where: { discordId }, select: LINKED_SELECT });
  if (!user) return { linked: false as const };
  const [game, peer] = await Promise.all([gameModeration(user), gamePeer(user)]);
  const site = siteSanctions(user);
  const ban = merge(site.ban, game ? { active: game.banned, until: game.bannedUntil } : { active: false, until: null });
  const mute = merge(site.mute, game ? { active: game.muted, until: game.mutedUntil } : { active: false, until: null });
  return {
    linked: true as const,
    growId: user.growId,
    role: user.role,
    supporterTier: supporterTier(user), // @note the membership plan (lib/supporter-rules.ts)
    level: peer?.level ?? user.level,
    banned: ban.active,
    bannedUntil: iso(ban.until),
    muted: mute.active,
    mutedUntil: iso(mute.until),
  };
}

/** 0 = none, -1 = permanent, otherwise unix seconds (the game's columns). */
function gameStamp(value: number | null, now: number): Sanction {
  const n = Number(value ?? 0);
  if (n < 0) return { active: true, until: null };
  if (n * 1000 > now) return { active: true, until: new Date(n * 1000) };
  return { active: false, until: null };
}

/** Every linked account at once - the bot's role and moderation sync every 2 minutes. */
export async function allMembers() {
  const users: LinkedUser[] = await db.user.findMany({ where: { discordId: { not: null } }, select: LINKED_SELECT });
  if (users.length === 0) return [];

  /* The game's ban/mute columns in one query (matched like gamePeer: site id first, then the name) */
  const bySite = new Map<string, { banned_until: number; muted_until: number }>();
  const byName = new Map<string, { banned_until: number; muted_until: number }>();
  try {
    const [rows] = await gamePool().query<(RowDataPacket & { site_user_id: string | null; growid: string; banned_until: number; muted_until: number })[]>(
      `SELECT site_user_id, growid, banned_until, muted_until FROM peer WHERE site_user_id IN (${users.map(() => "?").join(",")}) OR LOWER(growid) IN (${users.map(() => "?").join(",")})`,
      [...users.map((u) => u.id), ...users.map((u) => u.growId.toLowerCase())],
    );
    for (const r of rows) {
      if (r.site_user_id) bySite.set(r.site_user_id, r);
      byName.set(String(r.growid).toLowerCase(), r);
    }
  } catch {
    // @note the game database is down: the site's own record decides
  }

  const now = Date.now();
  return users.map((u) => {
    const row = bySite.get(u.id) ?? byName.get(u.growId.toLowerCase());
    const site = siteSanctions(u, now);
    const ban = merge(site.ban, row ? gameStamp(row.banned_until, now) : { active: false, until: null });
    const mute = merge(site.mute, row ? gameStamp(row.muted_until, now) : { active: false, until: null });
    return {
      discordId: u.discordId!,
      growId: u.growId,
      role: u.role,
      supporterTier: supporterTier(u),
      banned: ban.active,
      bannedUntil: iso(ban.until),
      muted: mute.active,
      mutedUntil: iso(mute.until),
    };
  });
}

/** Who is online right now (the game leaves /invis staff out of the online columns). */
export async function onlinePlayers() {
  const peers = await gameOnlinePeers(1000);
  return { count: peers.length, players: peers.map((p) => p.growId) };
}

/** The status message: server up, players, maintenance, running events and the latest update note (public lines). */
export async function serverStatusView() {
  const [status, online, control, events] = await Promise.all([gameServerStatus(), gameOnlinePeers(1000), gameControl(), gameEvents()]);
  const live = events?.live ?? "";
  const latest = UPDATES[0];
  return {
    serverUp: status.online,
    online: online.length,
    maintenance: { on: control?.maintenance ?? false, message: control?.maintenanceMessage ?? "" },
    events: GAME_EVENTS.filter((_, i) => live[i] === "1").map((e) => ({ key: e.key, name: e.name, brings: e.brings })),
    news: latest
      ? { id: latest.id, date: latest.date, title: { en: latest.title.en, tr: latest.title.tr }, items: { en: latest.items.en, tr: latest.items.tr } }
      : null,
  };
}

/** A player's card: level, rank, supporter tier, online and where, titles, since when, and the in-game head. */
export async function profileView(growId: string) {
  const name = growId.trim();
  if (!/^[A-Za-z0-9_]{3,18}$/.test(name)) return { found: false as const };
  const [user, peer] = await Promise.all([
    db.user.findUnique({ where: { growIdKey: name.toLowerCase() }, select: { id: true, growId: true, role: true, level: true, createdAt: true, plan: true, planUntil: true } }),
    gamePeerByName(name),
  ]);
  if (!user && !peer) return { found: false as const };
  const display = user?.growId ?? peer!.growId;
  const role = user?.role ?? (peer && peer.role >= 3 ? "FOUNDER" : peer && peer.role >= 2 ? "DEVELOPER" : peer && peer.role === 1 ? "ADMIN" : "PLAYER");
  const online = (await gameOnlinePeers(1000)).find((p) => p.growId.toLowerCase() === display.toLowerCase());
  const bits = visibleTitles(role, (await gameTitles([display])).get(display.toLowerCase()) ?? 0);
  return {
    found: true as const,
    growId: display,
    level: peer?.level ?? user?.level ?? 1,
    role,
    supporterTier: supporterTier(user),
    online: Boolean(online),
    world: online?.lastWorld && online.lastWorld !== "JAMMED!" ? online.lastWorld : null,
    titles: TITLES.filter((t) => bits & t.bit).map((t) => t.label),
    joined: user ? user.createdAt.toISOString() : null,
    avatarUrl: `${SITE}/api/avatar/${encodeURIComponent(display)}?v=${await avatarVersion(display)}`,
  };
}

/** A world: its owner (World Lock), and who is in it now. */
export async function worldView(rawName: string) {
  const name = rawName.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,24}$/.test(name)) return { found: false as const };
  let row: { name: string; owner: number } | null = null;
  try {
    const [rows] = await gamePool().query<(RowDataPacket & { name: string; owner: number })[]>(
      "SELECT name, owner FROM world WHERE name = ? LIMIT 1",
      [name],
    );
    row = rows[0] ? { name: rows[0].name, owner: Number(rows[0].owner ?? 0) } : null;
  } catch {
    row = null;
  }
  if (!row) return { found: false as const };
  const world = row;
  const owner = world.owner > 0 ? (await gamePeersByUids([world.owner])).get(world.owner)?.growId ?? null : null;
  const players = (await gameOnlinePeers(1000)).filter((p) => p.lastWorld === world.name).map((p) => p.growId);
  return { found: true as const, name: world.name, owner, locked: world.owner > 0, players, visitors: players.length };
}

/** The best five matches for an item name: exact, then starting with, then containing; tracked and priced first. */
export async function priceSearch(rawQuery: string) {
  const q = rawQuery.trim().slice(0, 64);
  if (q.length < 2) return { items: [] };
  const found = await db.item.findMany({
    where: { name: { contains: q } },
    select: { itemId: true, name: true, rarity: true, priceWl: true, image: true, tracked: true },
    take: 200,
  });
  const lower = q.toLowerCase();
  const score = (n: string) => (n.toLowerCase() === lower ? 0 : n.toLowerCase().startsWith(lower) ? 1 : 2);
  const items = found
    .sort((a, b) => score(a.name) - score(b.name) || Number(b.tracked) - Number(a.tracked) || a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, 5)
    .map((i) => ({
      itemId: i.itemId,
      name: i.name,
      rarity: i.rarity,
      priceWl: i.priceWl > 0 ? i.priceWl : null,
      iconUrl: i.image.startsWith("/items/") ? `${SITE}${i.image}` : null,
    }));
  return { items };
}
