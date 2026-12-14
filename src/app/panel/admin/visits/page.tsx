import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isDeveloper } from "@/lib/roles";
import { db } from "@/lib/db";
import { getT } from "@/i18n";

export const dynamic = "force-dynamic";

/*
  VISITS (founder only): page views and daily visitors of the last 30 days,
  counted only for visitors who allowed analytics cookies (src/app/api/pv),
  and the cookie banner's choices.
*/
export default async function VisitsPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  if (!isDeveloper(user.role)) redirect("/panel");
  const l = t.cookies;
  const since = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);

  const [views, visitors, top, consents] = await Promise.all([
    db.pageView.groupBy({ by: ["day"], where: { day: { gte: since } }, _sum: { views: true }, orderBy: { day: "desc" } }),
    db.visitorDay.groupBy({ by: ["day"], where: { day: { gte: since } }, _count: { _all: true } }),
    db.pageView.groupBy({ by: ["path"], where: { day: { gte: since } }, _sum: { views: true }, orderBy: { _sum: { views: "desc" } }, take: 15 }),
    db.consentLog.groupBy({ by: ["choice"], where: { at: { gte: new Date(`${since}T00:00:00Z`) } }, _count: { _all: true } }),
  ]);
  const visitorsOn = new Map(visitors.map((v) => [v.day, v._count._all]));
  const totalViews = views.reduce((n, v) => n + (v._sum.views ?? 0), 0);
  const totalVisitors = visitors.reduce((n, v) => n + v._count._all, 0);
  const consentOf = (choice: string) => consents.find((c) => c.choice === choice)?._count._all ?? 0;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="gt-title text-2xl">{l.adminTitle}</h1>
        <p className="mt-1 text-sm text-ink-400">{l.days} · {l.adminNote}</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          [l.views, totalViews],
          [l.visitors, totalVisitors],
          [l.consentAll, consentOf("all")],
          [l.consentNecessary, consentOf("necessary")],
        ].map(([label, value]) => (
          <div key={String(label)} className="card p-4">
            <p className="text-xs text-ink-400">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      {views.length === 0 ? (
        <p className="card p-6 text-sm text-ink-400">{l.none}</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="card p-4">
            <h2 className="font-bold">{l.days}</h2>
            <div className="mt-3 overflow-x-auto"><table className="w-full text-sm">
              <thead className="text-left text-xs text-ink-400">
                <tr><th className="py-1">#</th><th className="py-1 text-right">{l.views}</th><th className="py-1 text-right">{l.visitors}</th></tr>
              </thead>
              <tbody>
                {views.map((v) => (
                  <tr key={v.day} className="border-t border-white/5">
                    <td className="py-1.5 font-mono text-xs">{v.day}</td>
                    <td className="py-1.5 text-right tabular-nums">{v._sum.views ?? 0}</td>
                    <td className="py-1.5 text-right tabular-nums">{visitorsOn.get(v.day) ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
          <section className="card p-4">
            <h2 className="font-bold">{l.topPages}</h2>
            <div className="mt-3 overflow-x-auto"><table className="w-full text-sm">
              <tbody>
                {top.map((p) => (
                  <tr key={p.path} className="border-t border-white/5">
                    <td className="py-1.5 font-mono text-xs break-all">{p.path}</td>
                    <td className="py-1.5 text-right tabular-nums">{p._sum.views ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
        </div>
      )}
    </div>
  );
}
