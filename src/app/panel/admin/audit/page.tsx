import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isDeveloper, isStaff } from "@/lib/roles";
import { getT } from "@/i18n";
import { operationLabels } from "@/i18n/operations";
import { securityEvents } from "@/lib/security-events";
import { SecurityEventsPanel } from "@/components/operations-panels";
import { db } from "@/lib/db";
import { redactNetworkText } from "@/lib/security-network";

export const dynamic = "force-dynamic";
export default async function CriticalOperationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const [user, t, params] = await Promise.all([requireUser(), getT(), searchParams]);
  if (!isStaff(user.role)) redirect("/panel");
  const l = operationLabels(t.locale);
  const page = Math.floor(Math.max(0, Math.min(10000, Number(params.page ?? 0) || 0)));
  const [result, siteLogs] = await Promise.all([
    securityEvents({ critical: true, page, infra: isDeveloper(user.role) }),
    db.adminLog.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { actor: { select: { growId: true } } } }),
  ]);
  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="eyebrow text-gold-400">{l.management}</p><h1 className="gt-title mt-1 text-2xl">{l.critical}</h1><p className="mt-1 text-sm text-ink-400">{l.criticalNote}</p></div><Link className="gt-btn gt-btn-sm" href="/panel">{l.overview}</Link></header>
    <SecurityEventsPanel {...result} l={l} page={page} critical infra={isDeveloper(user.role)} locale={t.locale} />
    <section className="gt-panel p-5"><h2 className="gt-h2">{l.site} · {l.critical}</h2>
      {siteLogs.length === 0 ? <p className="mt-3 text-sm text-ink-500">{l.empty}</p> : <ul className="mt-3 divide-y divide-white/6">{siteLogs.map((x) => <li key={x.id} className="grid gap-1 py-2 sm:grid-cols-[10rem_9rem_1fr]"><time className="text-xs text-ink-500">{x.createdAt.toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC"}</time><span className="text-xs font-bold text-gold-300">{x.action} · {x.actor.growId}</span><span className="break-words text-sm text-ink-300">{isDeveloper(user.role) ? x.detail : redactNetworkText(x.detail)}</span></li>)}</ul>}
    </section>
  </div>;
}
