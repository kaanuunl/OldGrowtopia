import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isDeveloper } from "@/lib/roles";
import { getT } from "@/i18n";
import { backupLabels } from "@/i18n/backups";
import { opsLabels } from "@/i18n/ops-center";
import { RESTORE_PARTS, backupStatus, listBackupSets, recentBackupResults, type BackupSet } from "@/lib/backups";
import { requestBackupNowAction, requestRestoreAction } from "@/lib/backup-actions";
import { ActionForm } from "@/components/form";
import { LiveRefresh } from "@/components/live-refresh";
import { dateTime, timeAgo } from "@/lib/datetime";

export const dynamic = "force-dynamic";

/*
  BACKUPS (founder only): what the backup agent (scripts/ops-backup.mjs) has
  taken, and the rollback. The page only writes signed requests; the agent
  stops, restores and starts the services.
*/
const HOURS = 24;

function mb(bytes: number) {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 2 : 1)} MB`;
}

export default async function BackupsPage({ searchParams }: { searchParams: Promise<{ dl?: string }> }) {
  const [user, t, { dl }] = await Promise.all([requireUser(), getT(), searchParams]);
  if (!isDeveloper(user.role)) redirect("/panel");
  const l = backupLabels(t.locale);
  const status = backupStatus();
  const sets = listBackupSets();
  const results = recentBackupResults();
  const active = status.running !== "" || status.pending > 0 || results.some((r) => r.status === "running");
  const when = (ms: number) => (ms > 0 ? `${dateTime(new Date(ms), t.locale)} (${timeAgo(new Date(ms), t.locale)})` : "-");

  const parts = (s: BackupSet) => RESTORE_PARTS.map((p) => ({
    key: p,
    label: l.parts[p],
    available: p === "gamebuild" ? Boolean(s.gameBuild?.kept) : p === "sitebuild" ? Boolean(s.siteBuild?.onDisk) : true,
    detail: p === "gamebuild" ? s.gameBuild?.short ?? "" : p === "sitebuild" ? s.siteBuild?.dir ?? "" : "",
  }));

  return <div className="space-y-5">
    {active && <LiveRefresh everyMs={5000} />}
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="eyebrow text-gold-400">{opsLabels(t.locale).title}</p>
        <h1 className="gt-title mt-1 text-2xl">{l.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-400">{l.note.replace("{h}", String(HOURS))}</p>
      </div>
      <Link className="gt-btn gt-btn-sm" href="/panel/admin/security">{opsLabels(t.locale).title}</Link>
    </header>

    {dl && dl in l.dl && <p role="alert" className="gt-panel border-lava-400/30 p-4 text-sm text-lava-400">{l.dl[dl as keyof typeof l.dl]}</p>}
    {!status.reported && <p className="gt-panel border-gold-400/30 p-4 text-sm text-gold-400">{l.agentMissing}</p>}

    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[
        [l.last, status.lastOk ? when(status.lastOk) : "-"],
        [l.next, status.running ? l.running : status.nextAuto ? dateTime(new Date(status.nextAuto), t.locale) : "-"],
        [l.stored, mb(status.totalBytes)],
        [l.free, status.freeBytes === null ? "-" : mb(status.freeBytes)],
      ].map(([k, v]) => (
        <div key={k} className="gt-panel px-4 py-3">
          <p className="gt-caption">{k}</p>
          <p className="mt-1 text-sm font-bold">{v}</p>
        </div>
      ))}
    </section>

    {status.lastError && <p role="alert" className="gt-panel border-lava-400/30 p-4 text-sm text-lava-400">{l.failed}: {status.lastError}</p>}

    <section className="gt-panel p-5">
      <ActionForm action={requestBackupNowAction} submitLabel={l.backupNow} submitClassName="gt-btn gt-btn-sm" className="max-w-sm space-y-2">
        <span className="sr-only">{l.backupNow}</span>
      </ActionForm>
      <p className="mt-3 max-w-3xl text-xs text-ink-500">{l.offsite}</p>
    </section>

    <section className="gt-panel p-5">
      <h2 className="gt-h2">{l.history}</h2>
      {results.length === 0 ? <p className="mt-2 text-sm text-ink-500">{l.historyNone}</p> : (
        <ul className="mt-3 space-y-3">
          {results.map((r) => (
            <li key={r.id} className="rounded-lg border border-white/8 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`chip ${r.status === "done" ? "border-grass-400/40 text-grass-400" : r.status === "running" ? "border-gold-400/40 text-gold-400" : "border-lava-400/40 text-lava-400"}`}>
                  {l.statuses[r.status as keyof typeof l.statuses] ?? r.status}
                </span>
                <span className="font-semibold">{r.action === "restore" ? `${l.restore}: ${r.parts.map((p) => l.parts[p as keyof typeof l.parts] ?? p).join(", ")}` : l.backupNow}</span>
                {r.backup && <span className="font-mono text-xs text-ink-400">{r.backup}</span>}
                <span className="text-xs text-ink-500">{r.by}</span>
              </div>
              {r.steps.length > 0 && (
                <ol className="mt-2 space-y-0.5 font-mono text-[11px] text-ink-400">
                  {r.steps.map((s, i) => <li key={i}>{s.at.slice(11, 19)} {s.text}</li>)}
                </ol>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>

    <section className="gt-panel overflow-hidden">
      <h2 className="border-b border-white/8 px-5 py-3 gt-h2">{l.list}</h2>
      {sets.length === 0 ? <p className="p-5 text-sm text-ink-500">{l.none}</p> : (
        <ul className="divide-y divide-white/8">
          {sets.map((s) => (
            <li key={s.id}>
              <details className="group">
                <summary className="grid cursor-pointer list-none grid-cols-2 gap-x-4 gap-y-1 px-5 py-3 text-sm hover:bg-white/3 sm:grid-cols-[1.6fr_1fr_0.8fr_0.8fr_0.7fr_auto]">
                  <span className="font-semibold">{dateTime(new Date(s.createdAt), t.locale)}</span>
                  <span className="text-ink-400">{l.kinds[s.kind]}</span>
                  <span className="text-ink-400"><span className="sm:hidden">{l.colGame}: </span>{mb(s.gameBytes)}</span>
                  <span className="text-ink-400"><span className="sm:hidden">{l.colSite}: </span>{mb(s.siteBytes)}</span>
                  <span className="text-ink-400"><span className="sm:hidden">{l.colAccounts}: </span>{s.siteUsers ?? "-"}</span>
                  <span className="text-right font-semibold text-gold-400 group-open:text-ink-400">{l.restore}</span>
                </summary>
                <div className="border-t border-white/8 bg-white/2 px-5 py-4">
                  <h3 className="text-sm font-bold">{l.downloadTitle}</h3>
                  <p className="mt-1 max-w-3xl text-xs leading-relaxed text-ink-400">{l.downloadNote}</p>
                  {/* A plain POST: the response is the file itself (download/route.ts). */}
                  <form method="post" action="/panel/admin/backups/download" className="mt-3 mb-6 grid max-w-xl gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                    <input type="hidden" name="id" value={s.id} />
                    <div>
                      <label className="label" htmlFor={`dlpart-${s.id}`}>{l.colGame} / {l.colSite}</label>
                      <select id={`dlpart-${s.id}`} name="part" className="field">
                        <option value="game">{l.parts.game}</option>
                        <option value="site">{l.parts.site}</option>
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor={`dlpw-${s.id}`}>{l.password}</label>
                      <input id={`dlpw-${s.id}`} name="password" type="password" required maxLength={1024} autoComplete="current-password" className="field" />
                    </div>
                    <button type="submit" className="gt-btn gt-btn-sm">{l.download}</button>
                  </form>
                  <h3 className="text-sm font-bold">{l.restoreTitle.replace("{time}", dateTime(new Date(s.createdAt), t.locale))}</h3>
                  <p className="mt-1 max-w-3xl text-xs leading-relaxed text-ink-400">{l.restoreWarn}</p>
                  <ActionForm action={requestRestoreAction} submitLabel={l.start} submitClassName="gt-btn gt-btn-red gt-btn-sm" className="mt-3 max-w-xl space-y-3">
                    <input type="hidden" name="backup" value={s.id} />
                    <fieldset className="space-y-1.5">
                      {parts(s).map((p) => (
                        <label key={p.key} className={`flex items-center gap-2.5 text-sm ${p.available ? "text-ink-200" : "text-ink-500"}`}>
                          <input type="checkbox" name={`part-${p.key}`} value="1" disabled={!p.available} className="h-4 w-4 accent-lava-400" />
                          <span>{p.label}{p.detail && <span className="ml-1 font-mono text-[11px] text-ink-500">{p.detail}</span>}{!p.available && <span className="ml-1 text-[11px]">({l.notKept})</span>}</span>
                        </label>
                      ))}
                    </fieldset>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label" htmlFor={`pw-${s.id}`}>{l.password}</label>
                        <input id={`pw-${s.id}`} name="password" type="password" required maxLength={1024} autoComplete="current-password" className="field" />
                      </div>
                      <div>
                        <label className="label" htmlFor={`cf-${s.id}`}>{l.confirmLabel.replace("{word}", l.confirmWord)}</label>
                        <input id={`cf-${s.id}`} name="confirm" required maxLength={20} autoComplete="off" className="field" placeholder={l.confirmWord} />
                      </div>
                    </div>
                  </ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  </div>;
}
