import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { gamePeer, gameLook } from "@/lib/game-db";
import { getT } from "@/i18n";
import { num } from "@/lib/format";
import { LiveRefresh } from "@/components/live-refresh";
import { ItemIcon } from "@/components/item-icon";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.inventory.title };
}
export const dynamic = "force-dynamic";

/**
 * BACKPACK - the same as the in-game inventory.
 *
 * Source is the game's `peer.inventory` blob (written on every login/logout and
 * every 60 s). The item name and the count in the in-game "199x" form are shown.
 */
export default async function InventoryPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  const peer = await gamePeer(user);
  const look = peer ? await gameLook(peer.growId) : null;
  const worn = new Set((look?.clothing ?? []).filter((id) => id > 0));

  const ids = (peer?.inventory ?? []).map((s) => s.id);
  const items = ids.length
    ? await db.item.findMany({ where: { itemId: { in: ids } }, select: { itemId: true, name: true, rarity: true, image: true, color: true, glyph: true } })
    : [];
  const nameOf = new Map(items.map((i) => [i.itemId, i.name]));
  const itemOf = new Map(items.map((i) => [i.itemId, i]));
  const total = (peer?.inventory ?? []).reduce((s, x) => s + x.count, 0);

  return (
    <div className="space-y-6">
      <LiveRefresh />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="gt-title text-2xl sm:text-3xl">{t.inventory.title}</h1>
        </div>
        {peer && (
          <div className="card px-5 py-3 text-right">
            <p className="font-mono text-lg font-extrabold text-grass-400">
              {t.x("inventory.slots", { used: num(peer.inventory.length), total: num(peer.slotSize) })}
            </p>
            <p className="text-[11px] text-ink-500">{t.x("inventory.total", { n: num(total) })}</p>
          </div>
        )}
      </header>

      {!peer ? (
        <div className="card p-10 text-center text-sm text-ink-400">{t.inventory.notLinked}</div>
      ) : peer.inventory.length === 0 ? (
        <div className="card p-10 text-center text-sm text-ink-400">{t.inventory.empty}</div>
      ) : (
        <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 lg:grid-cols-7">
          {peer.inventory.map((slot) => {
            const name = nameOf.get(slot.id) ?? `#${slot.id}`;
            const it = itemOf.get(slot.id);
            return (
              <li
                key={slot.id}
                className="gt-panel relative flex min-h-[84px] flex-col items-center justify-center gap-1.5 p-2.5 text-center"
                title={`${name} (#${slot.id})`}
              >
                {worn.has(slot.id) && (
                  <span className="absolute left-1.5 top-1.5 rounded bg-grass-400/15 px-1 text-[9px] font-bold uppercase text-grass-400">
                    {t.inventory.worn}
                  </span>
                )}
                {/* The item's game sprite, as in the in-game backpack (the same picture as on OldPricer) */}
                <ItemIcon item={{ name, image: it?.image ?? null, color: it?.color ?? null, glyph: it?.glyph ?? null }} size="md" />
                <span className="line-clamp-2 min-h-[2.2em] text-[11px] font-semibold leading-tight text-ink-200">{name}</span>
                <span className="font-mono text-xs font-extrabold text-gold-400">{num(slot.count)}x</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
