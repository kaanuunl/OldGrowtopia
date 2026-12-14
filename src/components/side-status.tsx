"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * Live server status under the menu.
 *
 * Shows three numbers and ALL THREE ARE MEASURED, none is fixed:
 *
 *   status - is the game server's heartbeat fresh (`GameHeartbeat`)
 *   player - the number of people in the game right now
 *   ping   - round-trip time from the browser to the server
 *
 * Ping is measured here because how far the server is from YOU differs from
 * user to user; a number measured by the server itself would not tell that.
 */

/** /api/status - general status (details only on the staff status page). */
type Status = {
  game: { online: boolean; players: number };
};

export type SideStatusLabels = {
  title: string;
  /** Label of the first row; it must not be the same word as the heading. */
  state: string;
  online: string;
  offline: string;
  players: string;
  ping: string;
  details: string;
};

export function SideStatus({ labels }: { labels: SideStatusLabels }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [ping, setPing] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;

    const read = async () => {
      try {
        const started = performance.now();
        const res = await fetch("/api/status", { cache: "no-store" });
        const rtt = Math.round(performance.now() - started);
        if (!alive) return;

        setPing(rtt);
        setStatus((await res.json()) as Status);
      } catch {
        if (alive) {
          setPing(null);
          setStatus(null);
        }
      }
    };

    void read();
    // 20 seconds: feels live but does not tax the server needlessly
    const id = setInterval(read, 20_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const up = status?.game.online ?? false;

  /** Latency tone: under 80 ms is good, over 200 ms is bad. */
  const pingTone =
    ping === null ? "text-ink-500" : ping < 80 ? "text-grass-400" : ping < 200 ? "text-gold-400" : "text-lava-400";

  return (
    <div className="card p-3.5">
      <p className="section-kicker mb-2">{labels.title}</p>

      <dl className="space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-ink-400">{labels.state}</dt>
          <dd className={`flex items-center gap-1.5 font-semibold ${up ? "text-grass-400" : "text-lava-400"}`}>
            <i
              className={`live-dot ${up ? "live-dot-pulse" : ""}`}
              style={{ background: "currentColor", boxShadow: "none" }}
            />
            {up ? labels.online : labels.offline}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-ink-400">{labels.players}</dt>
          <dd className="font-display font-semibold tabular-nums text-ink-100">
            {status ? status.game.players : "—"}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-ink-400">{labels.ping}</dt>
          <dd className={`font-display font-semibold tabular-nums ${pingTone}`}>{ping === null ? "—" : `${ping} ms`}</dd>
        </div>
      </dl>

      <Link
        href="/status"
        className="mt-3 flex min-h-9 items-center justify-center gap-1 rounded-lg border border-[color:var(--color-line)] text-xs font-semibold text-ink-300 transition hover:border-[#a57a4f] hover:text-ink-100"
      >
        {labels.details}
      </Link>
    </div>
  );
}
