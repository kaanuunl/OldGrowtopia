import type { Metadata } from "next";
import { lastSnapshotAt } from "@/lib/price-snapshot";
import { db } from "@/lib/db";
import { getT } from "@/i18n";
import { num } from "@/lib/format";
import { databaseLatency, eventLoopLag, formatUptime } from "@/lib/system";
import { PingMeter } from "@/components/ping-meter";
import { gameStatus } from "@/lib/game-status";
import { requireUser } from "@/lib/auth";
import { isStaff } from "@/lib/roles";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.status.title, description: t.status.subtitle };
}

export default async function StatusPage() {
  const online5m = new Date(Date.now() - 5 * 60 * 1000);

  /*
    DETAILS FOR STAFF ONLY.

    Everyone sees the general status: whether it is running, whether the
    services are up, how many people are in the game, their own ping. Latency
    measurements and the registration/world/item/listing counts are for staff
    only - their queries also run only for them.
  */
  const user = await requireUser();
  const staff = isStaff(user?.role);
  const none = Promise.resolve(0);

  const [t, dbMs, lagMs, users, worlds, items, listings, messages, online, game, lastPrice] =
    await Promise.all([
      getT(),
      databaseLatency(),
      eventLoopLag(),
      staff ? db.user.count() : none,
      staff ? db.world.count() : none,
      staff ? db.item.count() : none,
      staff ? db.listing.count({ where: { status: "OPEN" } }) : none,
      staff ? db.chatMessage.count({ where: { deleted: false } }) : none,
      staff ? db.user.count({ where: { lastSeen: { gte: online5m } } }) : none,
      gameStatus(),
      lastSnapshotAt(),
    ]);

  const dbUp = dbMs >= 0;

  /**
   * Is the price tracker running? It records every priced item's price once a day
   * (lib/price-snapshot, from the minute job): a last record older than two days means it stalled.
   */
  const priceFresh = Boolean(lastPrice && Date.now() - lastPrice.getTime() < 2 * 24 * 60 * 60 * 1000);

  // Overall status: the database and the game server are evaluated together
  const healthy = dbMs >= 0 && dbMs < 100 && lagMs < 50 && game.online;

  return (
    <div className="max-w-5xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="gt-title text-2xl sm:text-3xl">{t.status.title}</h1>
        </div>

        <div
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-2.5 ${
            healthy
              ? "border-grass-400/30 bg-grass-400/8 text-grass-400"
              : "border-gold-400/30 bg-gold-400/8 text-gold-400"
          }`}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${healthy ? "bg-grass-400" : "bg-gold-400"} blink`} />
          <span className="text-sm font-bold">{healthy ? t.status.operational : t.status.degraded}</span>
        </div>
      </header>

      {/* Latency */}
      <div className={`mt-8 grid gap-4 ${staff ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <PingMeter label={t.status.yourPing} />

        {!staff && (
          <div className="gt-panel p-5">
            <p className="gt-caption">{t.status.inGame}</p>
            <p className="mt-2 font-mono text-3xl font-extrabold text-grass-400">{num(game.players)}</p>
          </div>
        )}

        {staff && (<>
        <div className="gt-panel p-5">
          <p className="gt-caption">{t.status.serverLatency}</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-grass-400">
            {lagMs}
            <span className="text-base font-semibold text-ink-500"> ms</span>
          </p>
        </div>

        <div className="gt-panel p-5">
          <p className="gt-caption">{t.status.database}</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-gem-400">
            {dbMs}
            <span className="text-base font-semibold text-ink-500"> ms</span>
          </p>
        </div>
        </>)}
      </div>

      {/* Services */}
      <section className="card mt-6 p-5">
        <h2 className="gt-h2">{t.status.services}</h2>
        <ul className="mt-4 divide-y divide-white/6">
          {/*
            Every row rests on something measured; "up" is never hard-coded.
            Site: alive if this page rendered. Game server: heartbeat.
            Market and chat: database access. Price tracking: last update.
          */}
          {(
            [
              [t.status.website, true],
              [t.status.gameServer, game.online],
              [t.status.marketService, dbUp],
              [t.status.chatService, dbUp],
              [t.status.priceTracker, priceFresh],
            ] as const
          ).map(([name, ok]) => (
            <li key={String(name)} className="flex items-center justify-between py-3 text-sm">
              <span className="text-ink-200">{name}</span>
              <span
                className={`flex items-center gap-2 text-xs font-bold ${
                  ok ? "text-grass-400" : "text-lava-400"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-grass-400" : "bg-lava-400"}`} />
                {ok ? t.status.up : t.status.down}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Counts - staff only */}
      {staff && (
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          [t.status.onlineNow, num(online)],
          [t.status.inGame, num(game.players)],
          [t.status.registered, num(users)],
          [t.status.lockedWorlds, num(worlds)],
          [t.status.trackedItems, num(items)],
          [t.status.openListings, num(listings)],
          [t.status.chatMessages, num(messages)],
        ].map(([label, value]) => (
          <div key={String(label)} className="gt-panel p-5">
            <p className="gt-caption">{label}</p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold">{value}</p>
          </div>
        ))}
      </div>
      )}

    </div>
  );
}
