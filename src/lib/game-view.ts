import "server-only";
import { db } from "@/lib/db";
import { gamePeer, gameWorlds, pendingGrants, type GameSlot, type GameWorld } from "@/lib/game-db";

/**
 * The GAME STATE as the site sees it.
 *
 * THE GAME IS THE MAIN SOURCE: gems, level, XP, inventory and worlds are read
 * from the game's database. The same fields on the site's `User` row are now
 * only a MIRROR - they stay so something can be shown while the game is down,
 * and are refreshed with the in-game value on every read.
 *
 * Why the mirror is kept: so that accounts that have never entered the game,
 * pages opened while the game server is down, and the site's own lists
 * (sorting, management search) can work without going to MariaDB one by one.
 */

export type GameView = {
  /** Where the values came from - shown as a small note in the panel. */
  source: "game" | "site";
  /** Does the game have a row for this account (has it ever logged in). */
  known: boolean;
  gems: number;
  level: number;
  xp: number;
  inventory: GameSlot[];
  slotSize: number;
  worlds: GameWorld[];
  online: boolean;
  lastSeen: Date | null;
  banned: boolean;
  bannedUntil: Date | null;
  banReason: string | null;
  muted: boolean;
  mutedUntil: Date | null;
  /** Purchases waiting in the queue that have not yet been delivered to the game. */
  pending: { gems: number; items: number };
};

type SiteUser = {
  id: string;
  growId: string;
  gems: number;
  level: number;
  xp: number;
};

/**
 * Fetches the game state; if the game is unreachable, falls back to the site's mirror.
 *
 * @param mirror Also write the values read to the site's `User` row.
 *               On for page views; can be turned off where
 *               read-only access is wanted.
 */
export async function gameView(user: SiteUser, mirror = true): Promise<GameView> {
  const peer = await gamePeer(user);

  if (!peer) {
    return {
      source: "site",
      known: false,
      gems: user.gems,
      level: user.level,
      xp: user.xp,
      inventory: [],
      slotSize: 0,
      worlds: [],
      online: false,
      lastSeen: null,
      banned: false,
      bannedUntil: null,
      banReason: null,
      muted: false,
      mutedUntil: null,
      pending: { gems: 0, items: 0 },
    };
  }

  const [worlds, queued] = await Promise.all([gameWorlds(peer.uid), pendingGrants(peer.growId)]);

  /*
    Update the mirror.

    Written ONLY IF IT CHANGED: needless writes on every page view
    would lock SQLite for nothing.
  */
  if (mirror && (peer.gems !== user.gems || peer.level !== user.level || peer.xp !== user.xp)) {
    await db.user
      .update({
        where: { id: user.id },
        data: { gems: peer.gems, level: peer.level, xp: peer.xp },
      })
      .catch(() => null);
  }

  const now = Date.now();

  return {
    source: "game",
    known: true,
    gems: peer.gems,
    level: peer.level,
    xp: peer.xp,
    inventory: peer.inventory,
    slotSize: peer.slotSize,
    worlds,
    online: peer.online,
    lastSeen: peer.lastSeen,
    banned: peer.bannedForever || (peer.bannedUntil?.getTime() ?? 0) > now,
    bannedUntil: peer.bannedUntil,
    banReason: peer.banReason,
    muted: peer.mutedForever || (peer.mutedUntil?.getTime() ?? 0) > now,
    mutedUntil: peer.mutedUntil,
    pending: {
      gems: queued.reduce((sum, g) => sum + (g.gems ?? 0), 0),
      items: queued.reduce((sum, g) => sum + (g.itemCount ?? 0), 0),
    },
  };
}

/** Total number of items in the inventory. */
export function inventoryTotal(slots: GameSlot[]) {
  return slots.reduce((sum, s) => sum + s.count, 0);
}

export type PanelWorld = {
  name: string;
  /** Does the world really exist in the game - otherwise it is only a site record. */
  inGame: boolean;
  /** Has a block been placed inside (not an empty lock). */
  built: boolean;
  locked: boolean;
  public: boolean;
  weather: string;
  note: string | null;
  visits: number;
  accessList: string;
  lastVisit: Date | null;
};

/**
 * The world list to show in the panel.
 *
 * OWNERSHIP IS DECIDED IN THE GAME: the world is locked in the game and
 * written to the `world.owner` column. The site record holds things the game
 * does not keep - the visit counter, a note, whether it is public. The two
 * are matched BY NAME.
 *
 * Records that exist only on the site (with no counterpart in the game) are
 * listed too but told apart with `inGame`; silently ignoring them would have
 * users saying "my world disappeared".
 */
export async function panelWorlds(user: SiteUser, view?: GameView): Promise<PanelWorld[]> {
  const game = view ?? (await gameView(user, false));

  const site = await db.world.findMany({
    where: { ownerId: user.id },
    orderBy: { lastVisit: "desc" },
    select: {
      name: true,
      locked: true,
      public: true,
      weather: true,
      note: true,
      visits: true,
      accessList: true,
      lastVisit: true,
    },
  });

  const byName = new Map(site.map((w) => [w.name.toUpperCase(), w]));
  const out: PanelWorld[] = [];

  for (const world of game.worlds) {
    const meta = byName.get(world.name.toUpperCase());
    byName.delete(world.name.toUpperCase());

    out.push({
      name: world.name,
      inGame: true,
      built: world.built,
      // A world with an owner is locked - ownership is created by the lock anyway
      locked: true,
      public: world.isPublic,
      weather: meta?.weather ?? "SUNNY",
      note: meta?.note ?? null,
      visits: meta?.visits ?? 0,
      accessList: world.accessList,
      lastVisit: meta?.lastVisit ?? null,
    });
  }

  for (const meta of byName.values()) {
    out.push({
      name: meta.name,
      inGame: false,
      built: false,
      locked: meta.locked,
      public: meta.public,
      weather: meta.weather,
      note: meta.note,
      visits: meta.visits,
      accessList: meta.accessList,
      lastVisit: meta.lastVisit,
    });
  }

  return out;
}
