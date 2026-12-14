import { setEventModeAction } from "@/lib/staff-actions";
import { GAME_EVENTS } from "@/lib/game-events";

export type EventControlLabels = {
  eventAuto: string;
  eventOn: string;
  eventOff: string;
  eventRunning: string;
  eventStopped: string;
  eventUnknown: string;
  eventStaffOnly: string;
};

/**
 * Growtopia's events on the Staff panel: Auto (the game's calendar), On or Off
 * per event. The game reads the switches every 10 seconds and reports which
 * events run (server_control.events / events_live).
 */
export function EventControls({ modes, live, labels }: { modes: string; live: string; labels: EventControlLabels }) {
  const options = [
    ["auto", 0, labels.eventAuto],
    ["on", 1, labels.eventOn],
    ["off", 2, labels.eventOff],
  ] as const;
  return (
    <ul className="divide-y divide-white/8">
      {GAME_EVENTS.map((e, i) => {
        const mode = Number(modes[i] ?? "0") || 0;
        const known = live.length > i;
        const running = live[i] === "1";
        return (
          <li key={e.key} className="flex flex-wrap items-center justify-between gap-3 py-2.5" data-event={e.key} data-mode={mode}>
            <div className="min-w-0">
              <p className="font-semibold text-ink-100">{e.name}</p>
              <p className="text-xs text-ink-500">{e.dates === "staff" ? labels.eventStaffOnly : e.dates}</p>
              {e.brings && <p className="text-xs text-ink-400">{e.brings}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`chip ${running ? "border-grass-400/40 text-grass-400" : "border-white/10 text-ink-500"}`}>
                {!known ? labels.eventUnknown : running ? labels.eventRunning : labels.eventStopped}
              </span>
              <form action={setEventModeAction} className="flex gap-1">
                <input type="hidden" name="key" value={e.key} />
                {options.map(([value, n, label]) => (
                  <button key={value} name="mode" value={value} aria-pressed={mode === n} className={`btn btn-sm ${mode === n ? "btn-primary" : ""}`}>
                    {label}
                  </button>
                ))}
              </form>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
