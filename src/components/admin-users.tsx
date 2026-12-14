"use client";

import { tokenBalance } from "@/lib/tokens";
import type { Locale } from "@/i18n/config";
import Link from "next/link";
import { playerDetailLabels } from "@/i18n/player-details";
import { staffSecurityLabels } from "@/i18n/staff-security";
import { staffDeleteLabels } from "@/i18n/staff-delete";
import { useEffect, useState, useTransition } from "react";
import { timeAgo } from "@/lib/datetime";
import {
  banUserAction,
  deleteUserAction,
  editUserAction,
  freezeUserAction,
  kickUserAction,
  muteUserAction,
  nukeWorldAction,
  userWorldsAction,
  searchUsersAction,
  setRoleAction,
  unbanUserAction,
  unmuteUserAction,
  type AdminUserRow,
} from "@/lib/admin-actions";
import { ROLE_META, assignableRoles, canEditAccount, isDeveloper, rank, type Role } from "@/lib/roles";
import { staffGemLabels } from "@/i18n/staff-gems";
import { staffModerationLabels } from "@/i18n/staff-moderation";
import type { OwnedWorld } from "@/lib/game-db";
import { ActionForm, SubmitButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { RoleName } from "@/components/role-name";
import { getPlan } from "@/lib/plans";

/** Translations that come from the server - this component runs on the client. */

export type AdminUserLabels = {
  usersTitle: string; usersResults: string; usersYourRank: string; usersRankNote: string;
  usersSearchPlaceholder: string; usersSearch: string;
  banTitle: string; banAction: string; banReasonPlaceholder: string; unban: string;
  muteTitle: string; muteNote: string; muteAction: string; unmute: string;
  durationLabel: string;
  dur1h: string; dur1d: string; dur1w: string; dur1m: string; durPermanent: string;
  rowYou: string; rowBanned: string; rowPermanent: string; rowMuted: string;
  rowNoEmail: string; rowUnverified: string; rowLastSeen: string; rowNotActionable: string;
  rowEdit: string; rowClose: string;
  editSave: string; editEmail: string; editKeepBlank: string; editRemoveEmail: string;
  editNewPassword: string; editPasswordHint: string; editRole: string;
  rolePlayer: string; roleAdmin: string; roleDeveloper: string;
  timeAgo: string; timeFromNow: string; timeMin: string; timeHour: string; timeDay: string;
};

/** Duration options; their labels come from the dictionary. */
const DURATIONS = [
  { hours: "1", key: "dur1h" },
  { hours: "24", key: "dur1d" },
  { hours: "168", key: "dur1w" },
  { hours: "720", key: "dur1m" },
  { hours: "0", key: "durPermanent" },
] as const;

function makeRelative(l: AdminUserLabels) {
  return (date: Date | string | null) => {
    if (!date) return "-";
    const d = new Date(date);
    const diff = Date.now() - d.getTime();
    const min = Math.floor(Math.abs(diff) / 60000);
    const suffix = diff >= 0 ? l.timeAgo : l.timeFromNow;
    if (min < 60) return `${min} ${l.timeMin} ${suffix}`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} ${l.timeHour} ${suffix}`;
    return `${Math.floor(h / 24)} ${l.timeDay} ${suffix}`;
  };
}

export function AdminUsers({
  initial,
  initialQuery = "",
  me,
  labels: l,
  locale,
}: {
  initial: AdminUserRow[];
  initialQuery?: string;
  me: { id: string; role: string };
  labels: AdminUserLabels;
  locale: Locale;
}) {
  const [rows, setRows] = useState(initial);
  const [query, setQuery] = useState(initialQuery);
  const [editing, setEditing] = useState<string | null>(initial.find(u => u.growId.toLowerCase() === initialQuery.toLowerCase())?.id ?? null);
  const [pending, startTransition] = useTransition();

  const refresh = (q: string) =>
    startTransition(async () => {
      setRows(await searchUsersAction(q));
    });

  const roles = assignableRoles(me.role);
  const credentialLabels = staffSecurityLabels(locale);
  const relative = makeRelative(l);

  /** Role name from the dictionary; colour and icon from ROLE_META. */
  const roleName = (role: string) =>
    role === "FOUNDER" ? "Founder" : role === "DEVELOPER" ? l.roleDeveloper : role === "ADMIN" ? l.roleAdmin : l.rolePlayer;

  /** Can I act on this user? (bans, mutes, roles, deletion) */
  const canAct = (u: AdminUserRow) => u.id !== me.id && rank(me.role) > rank(u.role);
  /** Can I edit this account? Developers and the founder also their own and the founder's (OldToken, gems, email, password) */
  const canEdit = (u: AdminUserRow) => canEditAccount(me, u);
  const gemLabels = staffGemLabels(locale);
  const ml = staffModerationLabels(locale);

  return (
    <section className="gt-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="gt-h2">{l.usersTitle}</h2>
        <div className="flex items-center gap-2">
          <span className="chip">{rows.length} {l.usersResults}</span>
          <span className={`chip ${ROLE_META[me.role as Role]?.className ?? ""}`}>
            {l.usersYourRank}: {roleName(me.role)}
          </span>
        </div>
      </div>

      <p className="mt-2 text-xs text-ink-500">
        {l.usersRankNote}
      </p>

      {/* Search */}
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          refresh(query);
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="field flex-1"
          placeholder={l.usersSearchPlaceholder}
          aria-label={l.usersSearchPlaceholder}
        />
        <button type="submit" disabled={pending} className="gt-btn gt-btn-blue">
          {pending ? "..." : l.usersSearch}
        </button>
      </form>

      <div className="mt-5 space-y-2.5">
        {rows.map((u) => {
          const muted = u.mutedUntil && new Date(u.mutedUntil) > new Date();
          const meta = ROLE_META[u.role as Role] ?? ROLE_META.PLAYER;
          const actable = canAct(u);
          const editable = canEdit(u);
          const isOpen = editing === u.id;

          return (
            <div key={u.id} className="rounded-lg border border-white/8 bg-white/3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <RoleName growId={u.growId} role={u.role} />
                    <span className={`chip ${meta.className}`}>
                      {roleName(u.role)}
                    </span>
                    {u.id === me.id && <span className="chip">{l.rowYou}</span>}
                    {u.banned && (
                      <span className="chip border-lava-400/30 bg-lava-400/10 text-lava-400">
                        {l.rowBanned}{u.bannedUntil
                          // Relative time differs between server render and hydration by design
                          ? <> · <time dateTime={new Date(u.bannedUntil).toISOString()} suppressHydrationWarning>{timeAgo(u.bannedUntil, locale)}</time></>
                          : ` · ${l.rowPermanent}`}
                      </span>
                    )}
                    {muted && (
                      <span className="chip border-gold-400/30 bg-gold-400/10 text-gold-400">{l.rowMuted}</span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-ink-500">
                    {u.email ?? l.rowNoEmail}
                    {u.email && !u.emailVerified && ` (${l.rowUnverified})`} · {tokenBalance(u)} OT · {getPlan(u.plan).name} ·{" "}
                    {l.rowLastSeen} <time dateTime={new Date(u.lastSeen).toISOString()} suppressHydrationWarning>{timeAgo(u.lastSeen, locale)}</time>
                  </p>
                  {u.banReason && <p className="mt-1 text-[11px] text-lava-400">{u.banReason}</p>}
                </div>

                <div className="flex flex-wrap justify-end gap-1.5">
                  {me.role === "DEVELOPER" || me.role === "FOUNDER" ? <Link className="gt-btn gt-btn-sm" href={`/panel/admin/players/${encodeURIComponent(u.growId)}`}>{playerDetailLabels(locale).details}</Link> : null}
                  {!editable ? (
                    <span className="chip">{l.rowNotActionable}</span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditing(isOpen ? null : u.id)}
                        className="gt-btn gt-btn-blue gt-btn-sm"
                      >
                        {isOpen ? l.rowClose : l.rowEdit}
                      </button>

                    </>
                  )}
                </div>
              </div>

              {/* Edit panel */}
              {isOpen && editable && (
                <div className="mt-4 border-t border-white/8 pt-4">
                  <ActionForm action={editUserAction} submitLabel={l.editSave} pendingLabel="...">
                    <input type="hidden" name="id" value={u.id} />

                    <div className="grid gap-3 sm:grid-cols-2">
                      {/* The system account keeps its name (the base worlds are found by it) */}
                      {u.role !== "FOUNDER" && <div>
                        <label className="label" htmlFor={`growId-${u.id}`}>
                          GrowID
                        </label>
                        <input
                          id={`growId-${u.id}`}
                          name="growId"
                          defaultValue={u.growId}
                          maxLength={18}
                          className="field font-mono"
                        />
                      </div>}
                      {/* OldToken and gems: developers and the founder only */}
                      {isDeveloper(me.role) && <><div>
                        <label className="label" htmlFor={`oldTokens-${u.id}`}>
                          OldToken
                        </label>
                        <input
                          id={`oldTokens-${u.id}`}
                          name="oldTokens"
                          step="0.01"
                          type="number"
                          min={0}
                          max={1000000}
                          defaultValue={tokenBalance(u)}
                          className="field font-mono"
                        />
                      </div>
                      <div>
                        <label className="label" htmlFor={`gemsAdd-${u.id}`}>
                          {gemLabels.gems}
                        </label>
                        <input
                          id={`gemsAdd-${u.id}`}
                          name="gemsAdd"
                          type="number"
                          step={1}
                          min={-100000000}
                          max={100000000}
                          defaultValue={0}
                          className="field font-mono"
                        />
                        <p className="mt-1.5 text-[11px] text-ink-500">{gemLabels.gemsHint}</p>
                      </div></>}
                      {/* Email and password: developers and the founder; never for the system account (FOUNDER) */}
                      {isDeveloper(me.role) && u.role !== "FOUNDER" && <><div>
                        <label className="label" htmlFor={`email-${u.id}`}>
                          {l.editEmail}
                        </label>
                        <input
                          id={`email-${u.id}`}
                          name="email"
                          type="email"
                          defaultValue={u.email ?? ""}
                          className="field"
                          placeholder={l.editKeepBlank}
                        />
                        <label className="mt-1.5 flex items-center gap-2 text-[11px] text-ink-500">
                          <input type="checkbox" name="clearEmail" value="1" className="accent-lava-400" />
                          {l.editRemoveEmail}
                        </label>
                      </div>
                      <div>
                        <label className="label" htmlFor={`password-${u.id}`}>
                          {l.editNewPassword}
                        </label>
                        <input
                          id={`password-${u.id}`}
                          name="password"
                          type="password"
                          minLength={8}
                          maxLength={128}
                          className="field font-mono"
                          placeholder={l.editKeepBlank}
                          autoComplete="new-password"
                        />
                        <p className="mt-1.5 text-[11px] text-ink-500">{l.editPasswordHint}</p>
                      </div></>}
                    </div>
                    {!isDeveloper(me.role) && <p className="text-xs text-ink-500">{credentialLabels.founderOnly} {gemLabels.developerOnly}</p>}
                  </ActionForm>

                  {/* Sanctions: ban, mute, kick, freeze and nuking the player's worlds (game, website and Discord together) */}
                  {actable && (
                    <div className="mt-4 border-t border-white/8 pt-3">
                      <p className="label">{ml.section}</p>
                      <p className="mb-3 text-[11px] text-ink-500">{ml.sectionHint}</p>
                      <div className="grid gap-3 lg:grid-cols-2">
                        <div className="rounded-lg border border-lava-400/25 bg-lava-400/6 p-3">
                          {u.banned ? (
                            <ActionForm action={unbanUserAction} className="contents">
                              <input type="hidden" name="id" value={u.id} />
                              <SubmitButton className="gt-btn gt-btn-blue gt-btn-sm w-full" pendingLabel="...">{l.unban}</SubmitButton>
                            </ActionForm>
                          ) : (
                            <ActionForm action={banUserAction} className="space-y-2">
                              <input type="hidden" name="growId" value={u.growId} />
                              <input name="reason" maxLength={200} className="field" placeholder={l.banReasonPlaceholder} aria-label={l.banReasonPlaceholder} />
                              <select name="hours" defaultValue="0" className="field" aria-label={l.durationLabel}>
                                {DURATIONS.map((d) => <option key={d.hours} value={d.hours} className="bg-night-850">{l[d.key]}</option>)}
                              </select>
                              <SubmitButton className="btn btn-danger btn-sm w-full" pendingLabel="...">{ml.ban}</SubmitButton>
                            </ActionForm>
                          )}
                        </div>
                        <div className="rounded-lg border border-gold-400/25 bg-gold-400/6 p-3">
                          {muted ? (
                            <ActionForm action={unmuteUserAction} className="contents">
                              <input type="hidden" name="id" value={u.id} />
                              <SubmitButton className="gt-btn gt-btn-blue gt-btn-sm w-full" pendingLabel="...">{l.unmute}</SubmitButton>
                            </ActionForm>
                          ) : (
                            <ActionForm action={muteUserAction} className="space-y-2">
                              <input type="hidden" name="growId" value={u.growId} />
                              <input name="reason" maxLength={200} className="field" placeholder={l.banReasonPlaceholder} aria-label={l.banReasonPlaceholder} />
                              <select name="hours" defaultValue="24" className="field" aria-label={l.durationLabel}>
                                {DURATIONS.map((d) => <option key={d.hours} value={d.hours} className="bg-night-850">{l[d.key]}</option>)}
                              </select>
                              <SubmitButton className="btn btn-ghost btn-sm w-full" pendingLabel="...">{ml.mute}</SubmitButton>
                            </ActionForm>
                          )}
                        </div>
                        <div className="rounded-lg border border-white/10 p-3">
                          <ActionForm action={kickUserAction} className="space-y-2">
                            <input type="hidden" name="id" value={u.id} />
                            <p className="text-[11px] text-ink-500">{ml.kickHint}</p>
                            <SubmitButton className="btn btn-ghost btn-sm w-full" pendingLabel="...">{ml.kick}</SubmitButton>
                          </ActionForm>
                        </div>
                        <div className="rounded-lg border border-gem-400/25 bg-gem-400/6 p-3">
                          <p className="mb-2 text-[11px] text-ink-500">{ml.freezeHint}</p>
                          <ActionForm action={freezeUserAction} className="flex flex-wrap gap-2">
                            <input type="hidden" name="id" value={u.id} />
                            <select name="minutes" defaultValue="5" className="field w-auto" aria-label={ml.minutes}>
                              {[1, 5, 15, 60].map((m) => <option key={m} value={m} className="bg-night-850">{m} {ml.minutes}</option>)}
                            </select>
                            <SubmitButton className="btn btn-ghost btn-sm" pendingLabel="...">{ml.freeze}</SubmitButton>
                          </ActionForm>
                          <ActionForm action={freezeUserAction} className="mt-2">
                            <input type="hidden" name="id" value={u.id} />
                            <input type="hidden" name="unfreeze" value="1" />
                            <SubmitButton className="btn btn-ghost btn-sm" pendingLabel="...">{ml.unfreeze}</SubmitButton>
                          </ActionForm>
                        </div>
                      </div>
                      <UserWorlds id={u.id} labels={ml} />
                    </div>
                  )}

                  {/* Delete (developers and the founder; the GrowID is typed again) */}
                  {actable && isDeveloper(me.role) && (
                    <div className="mt-4 border-t border-white/8 pt-3">
                      <p className="label text-lava-400">{staffDeleteLabels(locale).deleteUser}</p>
                      <p className="mb-2 text-[11px] text-ink-500">{staffDeleteLabels(locale).deleteUserHint}</p>
                      <ActionForm action={deleteUserAction} className="flex flex-wrap gap-2" resetOnSuccess>
                        <input type="hidden" name="id" value={u.id} />
                        <input name="confirm" required className="field max-w-xs font-mono" placeholder={staffDeleteLabels(locale).deleteUserPlaceholder} aria-label={staffDeleteLabels(locale).deleteUserPlaceholder} autoComplete="off" />
                        <SubmitButton className="gt-btn gt-btn-sm border-lava-400/40 text-lava-400" pendingLabel="...">
                          {staffDeleteLabels(locale).deleteUser}
                        </SubmitButton>
                      </ActionForm>
                    </div>
                  )}

                  {/* Role */}
                  {actable && roles.length > 0 && (
                    <div className="mt-4 border-t border-white/8 pt-3">
                      <p className="label">{l.editRole}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {roles.map((r) => (
                          <ActionForm key={r} action={setRoleAction} className="contents">
                            <input type="hidden" name="id" value={u.id} />
                            <input type="hidden" name="role" value={r} />
                            <SubmitButton
                              className={`btn btn-sm ${u.role === r ? "btn-primary" : "btn-ghost"}`}
                              pendingLabel="..."
                            >
                              {roleName(r)}
                            </SubmitButton>
                          </ActionForm>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The player's locked worlds with Nuke / Unnuke, loaded when the edit panel opens. */
function UserWorlds({ id, labels }: { id: string; labels: ReturnType<typeof staffModerationLabels> }) {
  const [worlds, setWorlds] = useState<OwnedWorld[] | null | undefined>(undefined);
  const load = () => userWorldsAction(id).then(setWorlds).catch(() => setWorlds(null));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return (
    <div className="mt-3 rounded-lg border border-white/10 p-3">
      <p className="label">{labels.worlds}</p>
      {worlds === undefined ? (
        <p className="text-[11px] text-ink-500">...</p>
      ) : worlds === null ? (
        <p className="text-[11px] text-lava-400">{labels.worldsUnavailable}</p>
      ) : worlds.length === 0 ? (
        <p className="text-[11px] text-ink-500">{labels.noWorlds}</p>
      ) : (
        <ul className="mt-1 space-y-1.5">
          {worlds.map((w) => (
            <li key={w.name} className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-ink-100">{w.name}</span>
              {w.nuked && <span className="chip border-lava-400/30 text-lava-400">{labels.nuked}</span>}
              <ActionForm action={async (prev: Awaited<ReturnType<typeof nukeWorldAction>>, fd: FormData) => { const r = await nukeWorldAction(prev, fd); load(); return r; }} className="ms-auto">
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="world" value={w.name} />
                {w.nuked && <input type="hidden" name="unnuke" value="1" />}
                <SubmitButton className={`btn btn-sm ${w.nuked ? "btn-ghost" : "btn-danger"}`} pendingLabel="...">
                  {w.nuked ? labels.unnuke : labels.nuke}
                </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
