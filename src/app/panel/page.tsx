import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { gameView, inventoryTotal, panelWorlds } from "@/lib/game-view";
import { gamePeer } from "@/lib/game-db";
import { gameFriends, gameGuild } from "@/lib/game-social";
import { GUILD_RANKS } from "@/lib/game-social-shared";
import { UPDATES, noteFor } from "@/lib/updates";
import { questBoard } from "@/lib/quests";
import { canDoQuests, canSeePrices, historyDaysFor } from "@/lib/membership";
import { PlanLocked } from "@/components/plan-locked";
import { isStaff } from "@/lib/roles";
import { getT } from "@/i18n";
import { bestUnit, inUnit, num, wl } from "@/lib/format";
import { ChangeBadge, Sparkline, StatTile } from "@/components/charts";
import { ItemIcon } from "@/components/item-icon";
import { TokenIcon } from "@/components/logo";
import { RoleName } from "@/components/role-name";
import { AdminOverview } from "@/components/admin-overview";
import { Gazette } from "@/components/gazette";
import { timeAgo } from "@/lib/datetime";
import { GtIcon, type GtIconName } from "@/components/gt-icon";
import { Icon } from "@/components/icon";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.panel.overview };
}
export const dynamic = "force-dynamic";

/** Activity kind -> Growtopia item icon. */
const KIND_ICON: Record<string, GtIconName> = {
  WORLD: "worldLock",
  TRADE: "sign",
  TOKEN: "pack",
  PLAN: "star",
  LOGIN: "key",
  ACCOUNT: "gear",
  INFO: "seed",
};

/**
 * OVERVIEW.
 *
 * Staff (moderators, developers, the founder) see the STAFF OVERVIEW here;
 * every player page is theirs too (the side menu lists both). Players see their own overview: the gazette, game numbers
 * (from the game's own record), quests, friends and guild, backpack summary,
 * worlds, market and activity. The profile itself is the box in the side menu.
 */
export default async function PanelHome({ searchParams }: { searchParams: Promise<{ player?: string }> }) {
  const [user, t, params] = await Promise.all([requireUser(), getT(), searchParams]);

  // Staff see the staff overview here; the player pages (cart, market, quests, store...) are open to them too
  if (isStaff(user.role)) return <AdminOverview initialPlayer={(params.player ?? "").slice(0, 18)} />;

  const game = await gameView(user);
  const peer = game.known ? await gamePeer(user) : null;

  const prices = canSeePrices(user);
  const questsOpen = canDoQuests(user);
  const [worlds, listings, logs, watchlist, orders, friends, guild, quests] = await Promise.all([
    panelWorlds(user, game),
    db.listing.findMany({ where: { sellerId: user.id, status: "OPEN" }, include: { item: true }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.activityLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 8 }),
    prices
      ? db.item.findMany({
          where: { priceWl: { gt: 0 } },
          orderBy: { change24h: "desc" },
          take: 4,
          include: { history: { orderBy: { day: "desc" }, take: Math.min(14, historyDaysFor(user)) } },
        })
      : [],
    db.order.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 3 }),
    peer ? gameFriends(peer.uid) : Promise.resolve([]),
    peer ? gameGuild(peer.uid) : Promise.resolve(null),
    questsOpen ? questBoard(user).catch(() => []) : Promise.resolve([]),
  ]);

  const ownedWorlds = worlds.filter((w) => w.inGame);
  const onlineFriends = friends.filter((f) => f.online);
  const listingValue = listings.reduce((s, l) => s + l.amount * l.unitPrice, 0);

  // Backpack summary: the most common items (name + "199x")
  const topSlots = [...game.inventory].sort((a, b) => b.count - a.count).slice(0, 10);
  const itemNames = topSlots.length
    ? new Map(
        (await db.item.findMany({ where: { itemId: { in: topSlots.map((s) => s.id) } }, select: { itemId: true, name: true } })).map(
          (i) => [i.itemId, i.name],
        ),
      )
    : new Map<number | null, string>();

  const notes = UPDATES.map((u) => noteFor(u, t.locale));

  return (
    <div className="space-y-4">
      {/* Main numbers (OldToken, gems and the level are in the profile box) */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <StatTile
          label={t.panel.backpack}
          value={num(inventoryTotal(game.inventory))}
          sub={`${game.inventory.length} / ${game.slotSize}`}
          accent="grass"
          icon={<GtIcon name="pack" size="lg" />}
        />
        <StatTile label={t.panel.worldsCount} value={String(ownedWorlds.length)} sub={t.worlds.inGameOnly} accent="lava" icon={<GtIcon name="world" size="lg" />} />
        <StatTile
          label={t.social.friends}
          value={`${onlineFriends.length} / ${friends.length}`}
          sub={t.social.online}
          accent="grass"
          icon={<Icon name="users" size={26} />}
        />
      </div>

      {(game.banned || game.muted) && (
        <p className="rounded-lg border border-lava-400/30 bg-lava-400/10 px-3 py-2 text-sm text-lava-400">
          {game.banned ? t.admin.rowBanned : t.admin.rowMuted}
          {game.bannedUntil ? ` · ${timeAgo(game.bannedUntil, t.locale)}` : ""}
          {game.banReason ? ` · ${game.banReason}` : ""}
        </p>
      )}

      {/* What's new: the in-game gazette, latest update first (the same notes are in the game, src/lib/updates.ts) */}
      <Gazette notes={notes} locale={t.locale} foldOlder />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Quests */}
        <section className="gt-panel p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="gt-h2">{t.quests.title}</h2>
            <TokenIcon size={22} />
          </div>
          {questsOpen ? (
            <>
              <p className="mt-2 font-mono text-xl font-extrabold text-gold-400">
                {num(quests.filter((q) => q.period).length)}
              </p>
              <p className="mt-1 text-sm text-ink-300">{t.quests.readyCount}</p>
              <Link href="/panel/quests" className="mt-2 inline-block text-xs font-semibold text-grass-400 hover:underline">
                {t.quests.open}
              </Link>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm text-ink-400">{t.membership.lockedQuestsBody}</p>
              <Link href="/panel/plan" className="mt-2 inline-block text-xs font-semibold text-gold-400 hover:underline">
                {t.membership.seePlans}
              </Link>
            </>
          )}
        </section>

        {/* Friends */}
        <section className="gt-panel p-4">
          <div className="flex items-center justify-between">
            <h2 className="gt-h2">{t.social.friends}</h2>
            <Link href="/panel/social" className="text-xs font-semibold text-grass-400 hover:underline">
              {t.panel.manageAll}
            </Link>
          </div>
          {friends.length === 0 ? (
            <p className="mt-2 text-sm text-ink-500">{t.social.noFriends}</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {[...onlineFriends, ...friends.filter((f) => !f.online)].slice(0, 6).map((f) => (
                <li key={f.uid} className="flex items-center justify-between gap-2 text-sm">
                  <RoleName growId={f.growId} role={f.role} size="sm" titles={f.titles} />
                  <span className={`text-[11px] ${f.online ? "text-grass-400" : "text-ink-500"}`}>
                    {f.online ? (f.world ? t.x("social.inWorld", { world: f.world }) : t.social.online) : t.social.offline}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Guild */}
        <section className="gt-panel p-4">
          <h2 className="gt-h2">{t.social.guild}</h2>
          {!guild ? (
            <p className="mt-2 text-sm text-ink-500">{t.social.noGuild}</p>
          ) : (
            <>
              <p className="mt-2 font-mono text-xl font-extrabold text-grass-400">{guild.name}</p>
              {guild.statement && <p className="mt-1 text-sm text-ink-300">{guild.statement}</p>}
              <p className="mt-2 text-xs text-ink-500">
                {t.social.yourRank}: <span className="font-bold text-ink-200">{GUILD_RANKS[guild.myRank] ?? GUILD_RANKS[0]}</span> ·{" "}
                {t.social.members}: {guild.members.length} · {guild.members.filter((m) => m.online).length} {t.social.online}
              </p>
            </>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Backpack summary */}
        <section className="gt-panel p-4">
          <div className="flex items-center justify-between">
            <h2 className="gt-h2">{t.panel.inventory}</h2>
            <Link href="/panel/inventory" className="text-xs font-semibold text-grass-400 hover:underline">
              {t.panel.manageAll}
            </Link>
          </div>
          {topSlots.length === 0 ? (
            <p className="mt-2 text-sm text-ink-500">{game.known ? t.inventory.empty : t.inventory.notLinked}</p>
          ) : (
            <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {topSlots.map((slot) => (
                <li key={slot.id} className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-ink-200">{itemNames.get(slot.id) ?? `#${slot.id}`}</span>
                  <span className="shrink-0 font-mono text-xs font-bold text-gold-400">{num(slot.count)}x</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Worlds */}
        <section className="gt-panel p-4">
          <div className="flex items-center justify-between">
            <h2 className="gt-h2">{t.panel.worlds}</h2>
            <Link href="/panel/worlds" className="text-xs font-semibold text-grass-400 hover:underline">
              {t.panel.manageAll}
            </Link>
          </div>
          {ownedWorlds.length === 0 ? (
            <p className="mt-2 text-sm text-ink-500">{t.panel.noWorldsHint}</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2">
              {ownedWorlds.map((w) => (
                <li key={w.name} className="chip font-mono font-bold">
                  <GtIcon name="worldLock" size="sm" />
                  {w.name}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        {/* Radar */}
        <section className="gt-panel p-4">
          <div className="flex items-center justify-between">
            <h2 className="gt-h2">{t.panel.radar}</h2>
            <Link href="/items" className="text-xs font-semibold text-grass-400 hover:underline">
              {t.panel.allPrices}
            </Link>
          </div>
          {!prices && (
            <div className="mt-4">
              <PlanLocked compact title={t.membership.lockedPricesTitle} body={t.membership.lockedPricesBody} cta={t.membership.seePlans} />
            </div>
          )}
          {prices && watchlist.length === 0 && <p className="mt-3 text-sm text-ink-500">{t.items.noPricedYet}</p>}
          <ul className="mt-3 divide-y divide-white/6">
            {watchlist.map((item) => (
              <li key={item.id}>
                <Link href={`/items/${item.slug}`} className="flex items-center gap-3 py-3 transition hover:opacity-80">
                  <ItemIcon item={item} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{item.name}</p>
                    <p className="font-mono text-[11px] text-ink-500">{inUnit(item.priceWl, bestUnit(item.priceWl))}</p>
                  </div>
                  {item.history.length > 1 && <Sparkline values={item.history.map((h) => h.price).reverse()} width={70} height={26} />}
                  <ChangeBadge value={item.change24h} />
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-500">
            {t.panel.openListings}: {listings.length} · {wl(listingValue)}
          </p>
        </section>

        {/* Activity */}
        <section className="gt-panel p-4">
          <h2 className="gt-h2">{t.panel.recentActivity}</h2>
          {logs.length === 0 ? (
            <p className="mt-3 text-sm text-ink-500">{t.panel.noActivity}</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {logs.map((log) => (
                <li key={log.id} className="flex gap-3">
                  <span className="mt-0.5">
                    <GtIcon name={KIND_ICON[log.kind] ?? "world"} size="sm" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm leading-snug text-ink-200">{log.message}</p>
                    <p className="text-[11px] text-ink-500">{timeAgo(log.createdAt, t.locale)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {orders.length > 0 && (
            <>
              <h3 className="mt-5 gt-caption">{t.panel.recentOrders}</h3>
              <ul className="mt-2 space-y-2">
                {orders.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate">{o.label}</span>
                    <span className={`shrink-0 font-mono font-bold ${o.tokens >= 0 ? "text-grass-400" : "text-lava-400"}`}>
                      {o.tokens >= 0 ? "+" : ""}
                      {o.tokens} OT
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
