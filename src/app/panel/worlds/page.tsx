import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { panelWorlds } from "@/lib/game-view";
import { gamePeersByUids, gameTitles } from "@/lib/game-db";
import { getT } from "@/i18n";
import { GtIcon } from "@/components/gt-icon";
import { RoleName } from "@/components/role-name";
import { LiveRefresh } from "@/components/live-refresh";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.worlds.title };
}
export const dynamic = "force-dynamic";

/** Access list (the game's `world.access_list`, a JSON array of uids). */
function accessUids(raw: string): number[] {
  try {
    const parsed = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}

/**
 * MY WORLDS - only the worlds you own and those where you have build
 * permission. Ownership comes from a World Lock in the game; the list comes
 * from the game's record.
 */
export default async function WorldsPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  const worlds = (await panelWorlds(user)).filter((w) => w.inGame);
  const people = await gamePeersByUids(worlds.flatMap((w) => accessUids(w.accessList)));
  const peopleTitles = await gameTitles([...people.values()].map((p) => p.growId));

  return (
    <div className="space-y-6">
      <LiveRefresh />
      <header>
        <h1 className="gt-title text-2xl sm:text-3xl">{t.worlds.title}</h1>
      </header>

      {worlds.length === 0 ? (
        <div className="card p-12 text-center">
          <GtIcon name="seed" size="xl" className="mx-auto" />
          <p className="mt-3 font-semibold">{t.worlds.noneTitle}</p>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-400">{t.worlds.noneBody}</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {worlds.map((w) => {
            const access = accessUids(w.accessList);
            return (
              <li key={w.name} className="gt-panel p-4">
                <p className="flex items-center gap-2 font-mono text-lg font-extrabold">
                  <GtIcon name="worldLock" size="sm" />
                  {w.name}
                </p>
                <p className="mt-3 gt-caption">{t.worlds.accessTitle}</p>
                {access.length === 0 ? (
                  <p className="mt-1 text-sm text-ink-400">{t.worlds.onlyYou}</p>
                ) : (
                  <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                    {access.map((uid) => {
                      const p = people.get(uid);
                      return (
                        <li key={uid}>
                          {p ? <RoleName growId={p.growId} role={p.role} size="sm" titles={peopleTitles.get(p.growId.toLowerCase())} /> : <span className="font-mono text-sm text-ink-500">#{uid}</span>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
