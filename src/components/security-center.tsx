import Link from "next/link";
import { Icon } from "@/components/icon";
import { ActionForm } from "@/components/form";
import { reviewSecurityAction } from "@/lib/security-actions";
import type { operationLabels } from "@/i18n/operations";
import type { OpsLabels } from "@/i18n/ops-center";
import type { OpsOverview, OpsSource } from "@/lib/ops-center";
import { SecurityEventContext } from "@/components/security-event-context";

/*
  SECURITY CENTER (founder only, top of /panel/admin/security).

  Possible breaches first, then one card per part of the system (VPS, website,
  game, system) and the hourly Remote Desktop brute force of the last day.
  Every state is written out next to its colour - never colour alone.
*/

const BAR = "#d9a441"; // @note warm gold, 6.2:1 against the soil panel (dataviz: >= 3:1)
const fmt = (n: number) => new Intl.NumberFormat("en-GB").format(n);
const utc = (unix: number) => new Date(unix * 1000).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC";

function State({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`inline-flex items-center gap-1 text-xs ${ok ? "text-grass-400" : "text-lava-400"}`}>
    <Icon name={ok ? "check" : "warning"} size={12} />{label}
  </span>;
}

function Counts({ c, l }: { c: Record<"HIGH" | "MEDIUM" | "INFO", number>; l: OpsLabels }) {
  return <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
    {([["HIGH", l.high, "text-lava-400"], ["MEDIUM", l.medium, "text-gold-400"], ["INFO", l.info, "text-ink-300"]] as const).map(([k, label, tone]) =>
      <div key={k} className="rounded-lg border border-white/8 bg-white/3 px-2 py-2">
        <dd className={`font-mono text-lg font-extrabold ${c[k] > 0 ? tone : "text-ink-500"}`}>{fmt(c[k])}</dd>
        <dt className="mt-0.5 text-[10px] leading-tight text-ink-500">{label}</dt>
      </div>)}
  </dl>;
}

function Card({ title, source, children, counts, l }: { title: string; source: OpsSource; children?: React.ReactNode; counts: OpsOverview["counts"]; l: OpsLabels }) {
  return <section className="gt-panel p-4">
    <div className="flex items-center justify-between gap-2">
      <h3 className="gt-h2">{title}</h3>
      <Link className="text-[11px] font-semibold text-grass-400 hover:underline" href={`/panel/admin/security?source=${source}`}>{l.open}</Link>
    </div>
    <p className="mt-1 text-[11px] text-ink-500">{l.events24h}</p>
    <Counts c={counts[source]} l={l} />
    {children ? <div className="mt-3 space-y-1.5 border-t border-white/8 pt-3">{children}</div> : null}
  </section>;
}

/** Hourly failed Remote Desktop logons, one bar per hour (single series: no legend). */
function RdpChart({ data, l }: { data: OpsOverview["rdpHourly"]; l: OpsLabels }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const W = 480, H = 132, top = 18, bottom = 18, slot = W / data.length, bar = slot - 4;
  const y = (n: number) => top + (H - top - bottom) * (1 - n / max);
  return <figure className="gt-panel p-4">
    <figcaption className="text-sm font-bold text-ink-200">{l.rdpChart}</figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label={l.rdpChart}>
      <text x={0} y={11} className="fill-ink-500 font-mono text-[10px]">{fmt(max)}</text>
      <line x1={0} x2={W} y1={H - bottom} y2={H - bottom} stroke="currentColor" className="text-white/15" strokeWidth={1} />
      {data.map((d, i) => {
        const x = i * slot + 2, h = Math.max(0, H - bottom - y(d.count)), r = Math.min(4, h, bar / 2);
        const hourLabel = `${String(new Date(d.hour * 3600000).getUTCHours()).padStart(2, "0")}:00`;
        return <g key={d.hour} className="group">
          <title>{`${hourLabel} UTC - ${fmt(d.count)}`}</title>
          <rect x={i * slot} y={top} width={slot} height={H - top - bottom} fill="transparent" />
          {h > 0 ? <path d={`M${x},${H - bottom} V${H - bottom - h + r} Q${x},${H - bottom - h} ${x + r},${H - bottom - h} H${x + bar - r} Q${x + bar},${H - bottom - h} ${x + bar},${H - bottom - h + r} V${H - bottom} Z`}
            fill={BAR} className="transition-opacity group-hover:opacity-80" /> : null}
          <text x={x + bar / 2} y={Math.max(10, H - bottom - h - 4)} textAnchor="middle" className="pointer-events-none fill-ink-100 font-mono text-[10px] sm:opacity-0 sm:group-hover:opacity-100">{fmt(d.count)}</text>
          {i % 6 === 0 ? <text x={x} y={H - 4} className="fill-ink-500 font-mono text-[10px]">{hourLabel}</text> : null}
        </g>;
      })}
    </svg>
    <details className="mt-2 text-xs text-ink-400">
      <summary className="cursor-pointer select-none">{l.rdpTable}</summary>
      <div className="mt-2 max-w-sm overflow-x-auto">
      <table className="w-full text-left font-mono">
        <thead><tr className="text-ink-500"><th className="py-1 font-normal">{l.hour}</th><th className="py-1 text-right font-normal">{l.count}</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.hour} className="border-t border-white/6"><td className="py-1">{String(new Date(d.hour * 3600000).getUTCHours()).padStart(2, "0")}:00</td><td className="py-1 text-right">{fmt(d.count)}</td></tr>)}</tbody>
      </table>
      </div>
    </details>
  </figure>;
}

export function SecurityCenter({ o, l, ol, locale = "en" }: { o: OpsOverview; l: OpsLabels; ol: ReturnType<typeof operationLabels>; locale?: string }) {
  const minutes = o.monitorAt ? Math.floor((Date.now() / 1000 - o.monitorAt) / 60) : null;
  const p = o.protection;
  const firewallOn = (p?.firewall ?? []).length > 0 && (p?.firewall ?? []).every((f) => f.on);
  return <section className="space-y-4" aria-labelledby="security-center-title">
    <header>
      <h2 id="security-center-title" className="gt-title text-xl">{l.title}</h2>
      <p className="mt-1 max-w-3xl text-sm text-ink-400">{l.note}</p>
      {minutes == null ? <p className="mt-2 text-sm text-gold-400">{l.monitorMissing}</p>
        : minutes >= 5 ? <p className="mt-2 text-sm text-gold-400">{l.monitorLate.replace("{n}", String(minutes))}</p> : null}
    </header>

    <section className={`gt-panel p-4 ${o.breaches.length ? "border-lava-400/40" : ""}`}>
      <h3 className={`flex items-center gap-2 gt-h2 ${o.breaches.length ? "text-lava-400" : "text-grass-400"}`}>
        <Icon name={o.breaches.length ? "warning" : "shield"} size={16} />{l.breaches}{o.breaches.length ? ` (${o.breaches.length})` : ""}
      </h3>
      {o.breaches.length === 0 ? <p className="mt-2 text-sm text-ink-400">{l.breachesNone}</p> : <>
        <p className="mt-1 text-xs text-ink-400">{l.breachesNote}</p>
        <ul className="mt-3 divide-y divide-white/6">{o.breaches.map((b) =>
          <li key={b.id} className="grid gap-2 py-3 lg:grid-cols-[11rem_1fr_17rem]">
            <time className="text-[11px] text-ink-500">{utc(b.occurred_at)}<span className="mt-1 block font-mono">#{b.id} · {b.source}</span></time>
            <div className="min-w-0"><span className="chip border-lava-400/30 text-lava-300">{b.kind}</span>
              <SecurityEventContext event={b} locale={locale} /></div>
            <ActionForm action={reviewSecurityAction} submitLabel={ol.reviewed} className="grid content-start gap-2" submitClassName="gt-btn gt-btn-sm">
              <input type="hidden" name="id" value={b.id} />
              <select name="status" className="field text-xs" aria-label={ol.status}><option value="RESOLVED">{ol.resolved}</option><option value="DISMISSED">{ol.dismissed}</option></select>
              <input name="note" required minLength={3} maxLength={300} placeholder={ol.note} aria-label={ol.note} className="field text-xs" />
            </ActionForm>
          </li>)}</ul>
      </>}
    </section>

    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <Card title={l.vps} source="vps" counts={o.counts} l={l}>
        <p className="flex justify-between gap-2 text-xs text-ink-300"><span>{l.rdpFailed}</span><b className="font-mono text-ink-100">{fmt(o.rdp24h)}</b></p>
        <p className="flex justify-between gap-2 text-xs text-ink-300"><span>{l.blocked}</span><b className="font-mono text-ink-100">{fmt(o.blockedAddresses)}</b></p>
        <p className="pt-1 gt-caption">{l.protection}</p>
        {p?.defender ? <p className="flex flex-wrap justify-between gap-1 text-xs text-ink-300"><span>{l.defender}</span><span className="flex gap-2"><State ok={p.defender.realtime} label={`${l.realtime} ${p.defender.realtime ? l.on : l.off}`} /><State ok={p.defender.tamper} label={l.tamper} /></span></p> : null}
        {p?.firewall ? <p className="flex justify-between gap-2 text-xs text-ink-300"><span>{l.firewall}</span><State ok={firewallOn} label={firewallOn ? l.allProfiles : l.someOff} /></p> : null}
        {p?.guard ? <p className="flex justify-between gap-2 text-xs text-ink-300"><span>{l.guard}</span><State ok={p.guard.installed} label={p.guard.installed ? l.guardRunning : l.guardMissing} /></p> : null}
        {p?.rdp ? <p className="flex justify-between gap-2 text-xs text-ink-300"><span>{l.nla}</span><State ok={p.rdp.nla} label={p.rdp.nla ? l.on : l.off} /></p> : null}
      </Card>
      <Card title={l.site} source="site" counts={o.counts} l={l} />
      <Card title={l.game} source="game" counts={o.counts} l={l} />
      <Card title={l.system} source="system" counts={o.counts} l={l}>
        {o.resources ? <>
          <p className="flex justify-between gap-2 text-xs text-ink-300"><span>{l.cpu}</span><b className="font-mono text-ink-100">{o.resources.cpu}%</b></p>
          <p className="flex justify-between gap-2 text-xs text-ink-300"><span>{l.memory}</span><b className="font-mono text-ink-100">{o.resources.memUsed}% / {o.resources.memTotalGb} GB</b></p>
          {o.resources.diskFreeGb != null ? <p className="flex justify-between gap-2 text-xs text-ink-300"><span>{l.disk}</span><b className={`font-mono ${o.resources.diskFreeGb < 3 ? "text-lava-400" : "text-ink-100"}`}>{o.resources.diskFreeGb} / {o.resources.diskTotalGb} GB</b></p> : null}
          <p className="text-[11px] text-ink-500">{l.uptime.replace("{n}", String(o.resources.uptimeHours))}</p>
        </> : null}
        {o.processes.length ? <>
          <p className="pt-1 gt-caption">{l.processes}</p>
          {o.processes.map((x) => <p key={x.name} className="flex justify-between gap-2 text-xs text-ink-300"><span className="font-mono">{x.name}</span>
            <span className="flex gap-2"><State ok={x.status === "online"} label={x.status === "online" ? l.online : x.status} /><span className="text-ink-500">{x.restarts} {l.restarts}</span></span></p>)}
        </> : null}
      </Card>
    </div>

    <RdpChart data={o.rdpHourly} l={l} />
  </section>;
}
