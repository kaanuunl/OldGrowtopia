import { getT } from "@/i18n";
import { censusLabels } from "@/i18n/census";
import { db } from "@/lib/db";
import { gameCensus } from "@/lib/item-census";
import { LiveRefresh } from "@/components/live-refresh";
import { CensusTable, type CensusRow } from "@/components/census-table";

export const dynamic = "force-dynamic";

/*
  ECONOMY CENSUS (every staff member; the admin layout checks the role): how many of
  each item, how many gems and how many worlds the game holds right now
  (lib/item-census reads the game database).
*/
const WL = 242, DL = 1796, BGL = 7188;

export default async function CensusPage() {
  const t = await getT();
  const l = censusLabels(t.locale);
  const census = await gameCensus();

  const catalog = census.items.length
    ? await db.item.findMany({
        where: { itemId: { in: census.items.map((i) => i.id) } },
        select: { itemId: true, name: true, image: true, color: true, glyph: true },
      })
    : [];
  const byId = new Map(catalog.map((c) => [c.itemId, c]));
  const rows: CensusRow[] = census.items.map((i) => {
    const c = byId.get(i.id);
    return { ...i, name: c?.name ?? `#${i.id}`, image: c?.image ?? `/items/id/${i.id}.png`, color: c?.color ?? null, glyph: c?.glyph ?? null };
  });

  const n = (v: number) => v.toLocaleString(t.locale);
  const total = (id: number) => {
    const i = census.items.find((x) => x.id === id);
    return i ? i.backpacks + i.floors : 0;
  };
  const wl = total(WL), dl = total(DL), bgl = total(BGL);
  const time = new Date(census.at).toLocaleTimeString(t.locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  const tiles: [string, number, string?][] = [
    [l.gemsTotal, census.gemsHeld + census.gemsOnFloors, "/items/id/112.png"],
    [l.gemsHeld, census.gemsHeld],
    [l.gemsOnFloors, census.gemsOnFloors],
    [l.accounts, census.accounts],
    [l.online, census.online],
    [l.worlds, census.worlds, "/items/id/6.png"],
    [l.lockedWorlds, census.lockedWorlds, "/items/id/242.png"],
    [l.loadedWorlds, census.loadedWorlds],
    [l.busyWorlds, census.busyWorlds],
  ];

  return (
    <div className="space-y-5">
      <LiveRefresh everyMs={15_000} />
      <header>
        <h1 className="gt-title text-2xl">{l.title}</h1>
        <p className="mt-1 text-sm text-ink-400">{l.note}</p>
        <p className="mt-1 text-xs text-ink-500 tabular-nums">{l.updated.replace("{time}", time)}</p>
      </header>

      {!census.ok && <p className="card p-4 text-sm text-lava-400">{l.unavailable}</p>}
      {census.ok && !census.serverOnline && <p className="card p-3 text-xs text-gold-400">{l.serverDown}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map(([label, value, icon]) => (
          <div key={label} className="card p-4">
            <p className="flex items-center gap-1.5 text-xs text-ink-400">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {icon && <img src={icon} alt="" width={16} height={16} className="[image-rendering:pixelated]" />}
              {label}
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{n(value)}</p>
          </div>
        ))}
      </div>

      <section className="card p-4">
        <h2 className="font-bold">{l.locks}</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([[WL, "World Lock", wl], [DL, "Diamond Lock", dl], [BGL, "Blue Gem Lock", bgl]] as const).map(([id, name, v]) => (
            <div key={id} className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/items/id/${id}.png`} alt="" width={28} height={28} className="[image-rendering:pixelated]" />
              <div>
                <p className="text-xs text-ink-400">{name}</p>
                <p className="text-lg font-bold tabular-nums">{n(v)}</p>
              </div>
            </div>
          ))}
          <div>
            <p className="text-xs text-ink-400">{l.locksValue}</p>
            <p className="text-lg font-bold tabular-nums">{n(wl + dl * 100 + bgl * 10_000)}</p>
          </div>
        </div>
      </section>

      <section className="card p-4">
        <h2 className="font-bold">{l.items}</h2>
        <p className="text-xs text-ink-400">{l.itemKinds.replace("{n}", n(rows.length))}</p>
        <CensusTable rows={rows} locale={t.locale} labels={l} />
      </section>
    </div>
  );
}
