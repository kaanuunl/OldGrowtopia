import { ActionForm } from "@/components/form";
import { reviewSecurityAction, setSecurityControlAction, setSecurityRuleAction } from "@/lib/security-actions";
import type { SecurityEvent, SecurityControl } from "@/lib/security-events";
import type { SecurityRule } from "@/lib/security-rules";
import type { operationLabels } from "@/i18n/operations";
import { SecurityEventContext, SecurityGeoNote } from "@/components/security-event-context";

type Labels = ReturnType<typeof operationLabels>;

export function SecurityRulesPanel({ rows, available, editable, l }: {
  rows: SecurityRule[]; available: boolean; editable: boolean; l: Labels;
}) {
  return <section className="gt-panel overflow-hidden">
    <header className="border-b border-white/8 p-4"><h2 className="gt-h2">{l.rules}</h2><p className="mt-1 text-xs leading-relaxed text-ink-400">{l.rulesNote}</p></header>
    {!available ? <p className="p-4 text-sm text-ink-400">{l.rulesUnavailable}</p> : rows.length === 0 ? <p className="p-4 text-sm text-ink-400">{l.rulesEmpty}</p> : <div className="divide-y divide-white/8">
      {rows.map((rule) => <article key={rule.kind} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0"><h3 className="break-words font-mono text-xs font-bold text-ink-200">{rule.kind}</h3><p className="mt-1 text-xs leading-relaxed text-ink-400">{rule.description}</p>
          {!rule.proven ? <p className="mt-2 text-[11px] text-ink-500">{l.ruleNoBan}</p> : null}
          {rule.updated_by ? <p className="mt-1 text-[11px] text-ink-500">{l.ruleLastEditor}: {rule.updated_by}</p> : null}
        </div>
        {editable ? <ActionForm key={`${rule.kind}:${rule.mode}:${rule.updated_at}`} action={setSecurityRuleAction} submitLabel={l.save} className="grid content-start gap-2 sm:grid-cols-[1fr_auto]" submitClassName="gt-btn gt-btn-sm sm:col-start-2 sm:row-start-2">
          <input type="hidden" name="kind" value={rule.kind} /><input type="hidden" name="previousMode" value={rule.mode} />
          <label className="grid gap-1 text-xs text-ink-400 sm:col-span-2">{l.ruleMode}<select name="mode" defaultValue={rule.mode} className="field text-xs">
            {rule.proven ? <option value="enforce">{l.ruleEnforce}</option> : null}<option value="review">{l.ruleReview}</option><option value="off">{l.ruleOff}</option>
          </select></label>
          <input name="reason" aria-label={l.ruleReason} placeholder={l.ruleReason} required minLength={3} maxLength={300} className="field min-w-0 text-xs" />
        </ActionForm> : <p className="text-xs text-ink-300">{rule.mode === "enforce" ? l.ruleEnforce : rule.mode === "off" ? l.ruleOff : l.ruleReview}</p>}
      </article>)}
    </div>}
  </section>;
}

export function SecurityEventsPanel({ rows, l, available, more, page, critical, filters = {}, infra = false, locale = "en" }: {
  rows: SecurityEvent[]; l: Labels; available: boolean; more: boolean; page: number; critical: boolean;
  filters?: { source?: string; status?: string; q?: string };
  /** The founder: the VPS and system sources of the ops monitor are offered too. */
  infra?: boolean;
  locale?: string;
}) {
  return <section className="gt-panel overflow-hidden">
    {!critical ? <form method="get" className="grid gap-2 border-b border-white/8 p-4 sm:grid-cols-[1fr_9rem_9rem_auto]">
      <input name="q" defaultValue={filters.q} placeholder={l.search} className="field text-xs" />
      <select name="source" defaultValue={filters.source ?? ""} className="field text-xs"><option value="">{l.source}: {l.all}</option><option value="game">{l.game}</option><option value="site">{l.site}</option>{infra ? <><option value="vps">{l.vps}</option><option value="system">{l.system}</option></> : null}</select>
      <select name="status" defaultValue={filters.status ?? ""} className="field text-xs"><option value="">{l.status}: {l.all}</option><option value="OPEN">{l.open}</option><option value="RESOLVED">{l.resolved}</option><option value="DISMISSED">{l.dismissed}</option></select>
      <button className="gt-btn gt-btn-sm" type="submit">{l.filter}</button>
    </form> : null}
    {!available ? <p className="border-b border-white/8 px-5 py-3 text-sm text-lava-400">{l.unavailable}</p> : null}
    {rows.length === 0 ? <p className="p-5 text-sm text-ink-500">{l.empty}</p> : <div className="divide-y divide-white/6">
      {rows.map((e) => <article key={e.id} className="grid gap-3 p-4 lg:grid-cols-[8.5rem_1fr_19rem]">
        <div className="text-[11px] text-ink-500"><time dateTime={new Date(Number(e.occurred_at) * 1000).toISOString()}>{new Date(Number(e.occurred_at) * 1000).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC"}</time><div className="mt-1 font-mono">#{e.id} · {e.source}</div></div>
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="chip border-lava-400/25 text-lava-300">{e.kind}</span><span className="chip border-white/10 text-ink-400">{e.high_confidence ? l.high : l.flagged}</span><span className="chip border-white/10 text-ink-500">{e.status}</span></div>
          <SecurityEventContext event={e} locale={locale} /><p className="mt-1 text-xs text-ink-500">{l.player}: {e.growid || "—"}{e.actor && e.actor !== e.growid ? ` · ${e.actor}` : ""}{e.world ? ` · ${e.world}` : ""}</p>
          {e.review_note ? <p className="mt-2 text-xs text-ink-400">{e.reviewer}: {e.review_note}</p> : null}
        </div>
        {!critical && e.status === "OPEN" ? <ActionForm action={reviewSecurityAction} submitLabel={l.reviewed} className="grid content-start gap-2" submitClassName="gt-btn gt-btn-sm">
          <input type="hidden" name="id" value={e.id} />
          <select name="status" className="field text-xs"><option value="RESOLVED">{l.resolved}</option><option value="DISMISSED">{l.dismissed}</option></select>
          <input name="note" required minLength={3} maxLength={300} placeholder={l.note} className="field text-xs" />
        </ActionForm> : null}
      </article>)}
    </div>}
    {infra ? <div className="border-t border-white/8 p-4"><SecurityGeoNote locale={locale} /></div> : null}
    <footer className="flex justify-between border-t border-white/8 p-3 text-xs">
      {page > 0 ? <a className="gt-btn gt-btn-sm" href={`?${new URLSearchParams({ source: filters.source ?? "", status: filters.status ?? "", q: filters.q ?? "", page: String(page - 1) })}`}>{l.previous}</a> : <span />}
      {more ? <a className="gt-btn gt-btn-sm" href={`?${new URLSearchParams({ source: filters.source ?? "", status: filters.status ?? "", q: filters.q ?? "", page: String(page + 1) })}`}>{l.next}</a> : <span />}
    </footer>
  </section>;
}

export function SecurityControlsPanel({ value, l }: { value: SecurityControl | null; l: Labels }) {
  if (!value) return <p className="gt-panel p-4 text-sm text-ink-400">{l.unavailable}</p>;
  return <section className="gt-panel p-5">
    <h2 className="gt-h2">{l.controls}</h2><p className="mt-1 text-sm text-ink-400">{l.controlsNote}</p>
    <ActionForm action={setSecurityControlAction} submitLabel={l.save} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" submitClassName="gt-btn gt-btn-blue sm:col-span-2 lg:col-span-4">
      <label className="flex items-center gap-2 text-xs text-ink-300"><input type="checkbox" name="enabled" defaultChecked={!!value.enabled} />{l.enabled}</label>
      <label className="flex items-center gap-2 text-xs text-ink-300"><input type="checkbox" name="autoBan" defaultChecked={!!value.auto_ban} />{l.autoBan}</label>
      <label className="grid gap-1 text-xs text-ink-400">{l.threshold}<input className="field" name="threshold" type="number" min={3} max={20} defaultValue={value.threshold} /></label>
      <label className="grid gap-1 text-xs text-ink-400">{l.window}<input className="field" name="window" type="number" min={60} max={3600} defaultValue={value.window_seconds} /></label>
      <label className="grid gap-1 text-xs text-ink-400">{l.duration}<input className="field" name="hours" type="number" min={1} max={168} defaultValue={Math.round(value.ban_seconds / 3600)} /></label>
    </ActionForm>
    <p className="mt-3 text-[11px] text-ink-500">{l.controlsHint} {l.unbanHint}</p>
  </section>;
}
