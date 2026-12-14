"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  clearChatAction,
  createAnnouncementAction,
  endAnnouncementAction,
  setChatEnabledAction,
  setMaintenanceAction,
  setRegistrationLimitAction,
} from "@/lib/staff-actions";
import type { FormState } from "@/lib/actions";
import { Icon } from "@/components/icon";

export type StaffControlLabels = {
  title: string;
  maintenance: string;
  maintenanceHint: string;
  maintenanceOn: string;
  maintenanceOff: string;
  maintenanceStart: string;
  maintenanceStop: string;
  maintenanceMessage: string;
  gameDbUnknown: string;
  announce: string;
  announceHint: string;
  announcePlaceholder: string;
  announceDuration: string;
  announceSend: string;
  announceActive: string;
  announceNone: string;
  announceEnd: string;
  until: string;
  chat: string;
  chatHint: string;
  chatOpen: string;
  chatClosed: string;
  chatOpenIt: string;
  chatCloseIt: string;
  chatClear: string;
  chatClearConfirm: string;
  durations: Record<"1h" | "6h" | "24h" | "3d" | "7d", string>;
  registration: string;
  registrationHint: string;
  registrationUsed: string;
  registrationOpen: string;
  registrationFull: string;
  registrationClosed: string;
  registrationLimit: string;
  registrationSave: string;
};

type Props = {
  labels: StaffControlLabels;
  maintenance: { known: boolean; on: boolean; message: string };
  announcements: { id: number; text: string; author: string; expiresAt: string }[];
  chatOpen: boolean;
  /** Registration limit (registration.ts); only the founder may change it. */
  registration: { limit: number; used: number; open: boolean; canEdit: boolean };
};

function Submit({ children, tone = "" }: { children: React.ReactNode; tone?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={`gt-btn gt-btn-sm ${tone}`}>
      {children}
    </button>
  );
}

function Notice({ state }: { state: FormState }) {
  if (state?.error) return <p role="alert" className="mt-2 text-xs text-lava-400">{state.error}</p>;
  if (state?.ok) return <p role="status" className="mt-2 text-xs text-grass-400">{state.ok}</p>;
  return null;
}

/**
 * STAFF CONTROLS - in the management section of the overview.
 *
 * Maintenance (game server), announcement (site + game) and global chat. Every button calls a server action; authority is
 * asked again there and the action is written to the audit log.
 */
export function StaffControls({ labels, maintenance, announcements, chatOpen, registration }: Props) {
  const [mState, mAction] = useActionState(setMaintenanceAction, {} as FormState);
  const [aState, aAction] = useActionState(createAnnouncementAction, {} as FormState);
  const [rState, rAction] = useActionState(setRegistrationLimitAction, {} as FormState);
  const regStatus = registration.limit === 0 ? labels.registrationClosed : registration.open ? labels.registrationOpen : labels.registrationFull;

  return (
    <section className="grid gap-5 lg:grid-cols-2">
      {/* Maintenance */}
      <div className="gt-panel p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="gt-h2">{labels.maintenance}</h3>
          <span className={`chip ${maintenance.on ? "border-lava-400/40 text-lava-400" : "border-grass-400/40 text-grass-400"}`}>
            {!maintenance.known ? labels.gameDbUnknown : maintenance.on ? labels.maintenanceOn : labels.maintenanceOff}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-ink-500">{labels.maintenanceHint}</p>
        <form action={mAction} className="mt-3 space-y-2">
          <input type="hidden" name="on" value={maintenance.on ? "0" : "1"} />
          {!maintenance.on && (
            <input
              name="message"
              maxLength={180}
              defaultValue={maintenance.message}
              placeholder={labels.maintenanceMessage}
              className="field w-full text-sm"
            />
          )}
          <Submit tone={maintenance.on ? "" : "gt-btn-red"}>
            <Icon name={maintenance.on ? "unlock" : "lock"} size={14} />
            {maintenance.on ? labels.maintenanceStop : labels.maintenanceStart}
          </Submit>
        </form>
        <Notice state={mState} />
      </div>

      {/* Chat */}
      <div className="gt-panel p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="gt-h2">{labels.chat}</h3>
          <span className={`chip ${chatOpen ? "border-grass-400/40 text-grass-400" : "border-lava-400/40 text-lava-400"}`}>
            {chatOpen ? labels.chatOpen : labels.chatClosed}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-ink-500">{labels.chatHint}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <form action={setChatEnabledAction}>
            <input type="hidden" name="on" value={chatOpen ? "0" : "1"} />
            <Submit>
              <Icon name={chatOpen ? "lock" : "unlock"} size={14} />
              {chatOpen ? labels.chatCloseIt : labels.chatOpenIt}
            </Submit>
          </form>
          <form
            action={async () => {
              if (!window.confirm(labels.chatClearConfirm)) return;
              await clearChatAction();
            }}
          >
            <Submit tone="gt-btn-red">
              <Icon name="trash" size={14} />
              {labels.chatClear}
            </Submit>
          </form>
        </div>
      </div>

      {/* Registration limit */}
      <div className="gt-panel p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="gt-h2">{labels.registration}</h3>
          <span className={`chip ${registration.open ? "border-grass-400/40 text-grass-400" : "border-lava-400/40 text-lava-400"}`}>{regStatus}</span>
        </div>
        <p className="mt-1.5 text-xs text-ink-500">{labels.registrationHint}</p>
        <p className="mt-3 font-mono text-lg font-bold tabular-nums">
          {labels.registrationUsed.replace("{used}", String(registration.used)).replace("{limit}", String(registration.limit))}
        </p>
        {registration.canEdit && (
          <form action={rAction} className="mt-3 flex flex-wrap items-center gap-2">
            <label className="text-xs text-ink-400" htmlFor="registration-limit">{labels.registrationLimit}</label>
            <input id="registration-limit" name="limit" type="number" inputMode="numeric" min={0} max={100000} step={1} required
              defaultValue={registration.limit} className="field w-28 text-sm" />
            <Submit>
              <Icon name="check" size={14} />
              {labels.registrationSave}
            </Submit>
          </form>
        )}
        <Notice state={rState} />
      </div>

      {/* Announcement */}
      <div className="gt-panel p-5">
        <h3 className="gt-h2">{labels.announce}</h3>
        <p className="mt-1.5 text-xs text-ink-500">{labels.announceHint}</p>
        <form action={aAction} className="mt-3 space-y-2">
          <textarea
            name="text"
            required
            minLength={3}
            maxLength={240}
            rows={2}
            placeholder={labels.announcePlaceholder}
            className="field w-full resize-none text-sm"
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-ink-400" htmlFor="announce-duration">{labels.announceDuration}</label>
            <select id="announce-duration" name="duration" defaultValue="24h" className="field text-sm">
              {(Object.keys(labels.durations) as (keyof typeof labels.durations)[]).map((k) => (
                <option key={k} value={k}>{labels.durations[k]}</option>
              ))}
            </select>
            <Submit>
              <Icon name="bell" size={14} />
              {labels.announceSend}
            </Submit>
          </div>
        </form>
        <Notice state={aState} />

        <p className="mt-4 gt-caption">{labels.announceActive}</p>
        {announcements.length === 0 ? (
          <p className="mt-1 text-sm text-ink-500">{labels.announceNone}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {announcements.map((a) => (
              <li key={a.id} className="flex items-start gap-2 rounded-lg border border-[color:var(--color-line)] p-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  {a.text}
                  <span className="mt-0.5 block text-[11px] text-ink-500" suppressHydrationWarning>
                    {a.author} · {labels.until} {new Date(a.expiresAt).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC"}
                  </span>
                </span>
                <form action={endAnnouncementAction}>
                  <input type="hidden" name="id" value={a.id} />
                  <button type="submit" className="text-ink-500 hover:text-lava-400" title={labels.announceEnd} aria-label={labels.announceEnd}>
                    <Icon name="close" size={14} />
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </div>

    </section>
  );
}
