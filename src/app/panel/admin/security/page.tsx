import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isDeveloper, isStaff } from "@/lib/roles";
import { getT } from "@/i18n";
import { operationLabels } from "@/i18n/operations";
import { securityEvents, securityControl, securityRules } from "@/lib/security-events";
import { SecurityControlsPanel, SecurityEventsPanel, SecurityRulesPanel } from "@/components/operations-panels";
import { SecurityCenter } from "@/components/security-center";
import { opsOverview } from "@/lib/ops-center";
import { opsLabels } from "@/i18n/ops-center";

export const dynamic = "force-dynamic";
export default async function SuspiciousActivityPage({ searchParams }: { searchParams: Promise<{ page?: string; source?: string; status?: string; q?: string }> }) {
  const [user, t, params] = await Promise.all([requireUser(), getT(), searchParams]);
  if (!isStaff(user.role)) redirect("/panel");
  const l = operationLabels(t.locale);
  const page = Math.floor(Math.max(0, Math.min(10000, Number(params.page ?? 0) || 0)));
  const filters = { source: params.source, status: params.status, q: params.q };
  const founder = isDeveloper(user.role);
  const [result, control, rules, overview] = await Promise.all([
    securityEvents({ critical: false, page, ...filters, infra: founder }),
    founder ? securityControl() : Promise.resolve(null),
    securityRules(),
    founder ? opsOverview() : Promise.resolve(null),
  ]);
  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="eyebrow text-lava-300">{l.management}</p><h1 className="gt-title mt-1 text-2xl">{l.security}</h1><p className="mt-1 text-sm text-ink-400">{l.securityNote}</p></div><Link className="gt-btn gt-btn-sm" href="/panel">{l.overview}</Link></header>
    {overview ? <SecurityCenter o={overview} l={opsLabels(t.locale)} ol={l} locale={t.locale} /> : null}
    {founder ? <SecurityControlsPanel value={control} l={l} /> : null}
    <SecurityEventsPanel {...result} l={l} page={page} critical={false} filters={filters} infra={founder} locale={t.locale} />
    <SecurityRulesPanel {...rules} editable={isDeveloper(user.role)} l={l} />
  </div>;
}
