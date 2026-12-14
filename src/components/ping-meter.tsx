"use client";

import { useEffect, useState } from "react";

/**
 * Real latency measurement: round-trip time from the browser to the /api/ping endpoint.
 * Open to everyone; shows how far the server is from you.
 */
export function PingMeter({
  interval = 10000,
  label = "ping",
  compact = false,
}: {
  interval?: number;
  label?: string;
  compact?: boolean;
}) {
  const [ms, setMs] = useState<number | null>(null);
  const [samples, setSamples] = useState<number[]>([]);

  useEffect(() => {
    let alive = true;

    const measure = async () => {
      const t0 = performance.now();
      try {
        await fetch(`/api/ping?t=${Date.now()}`, { cache: "no-store" });
        if (!alive) return;
        const value = Math.round(performance.now() - t0);
        setMs(value);
        setSamples((prev) => [...prev.slice(-19), value]);
      } catch {
        if (alive) setMs(null);
      }
    };

    void measure();
    const id = setInterval(measure, interval);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [interval]);

  const tone =
    ms === null ? "text-ink-500" : ms < 80 ? "text-grass-400" : ms < 200 ? "text-gold-400" : "text-lava-400";
  const dot =
    ms === null ? "bg-ink-500" : ms < 80 ? "bg-grass-400" : ms < 200 ? "bg-gold-400" : "bg-lava-400";

  const avg = samples.length ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length) : null;
  const best = samples.length ? Math.min(...samples) : null;

  if (compact) {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px]" title={`${label}: ${ms ?? "-"} ms`}>
        <span className={`h-1.5 w-1.5 rounded-full ${dot} ${ms !== null ? "blink" : ""}`} />
        <span className={tone}>{ms === null ? "-- ms" : `${ms} ms`}</span>
      </span>
    );
  }

  return (
    <div className="gt-panel p-5">
      <div className="flex items-center justify-between">
        <p className="gt-caption">{label}</p>
        <span className={`h-2 w-2 rounded-full ${dot} ${ms !== null ? "blink" : ""}`} />
      </div>

      <p className={`mt-2 font-mono text-3xl font-extrabold ${tone}`}>
        {ms === null ? "--" : ms}
        <span className="text-base font-semibold text-ink-500"> ms</span>
      </p>

      <p className="mt-1 text-[11px] text-ink-500">
        {avg !== null ? `ortalama ${avg} ms · en iyi ${best} ms` : "olculuyor..."}
      </p>

      {/* Mini chart of the latest measurements */}
      {samples.length > 1 && (
        <div className="mt-3 flex h-8 items-end gap-0.5">
          {samples.map((s, i) => {
            const max = Math.max(...samples, 1);
            const h = Math.max(8, (s / max) * 100);
            const color = s < 80 ? "bg-grass-400/70" : s < 200 ? "bg-gold-400/70" : "bg-lava-400/70";
            return <span key={i} className={`flex-1 rounded-sm ${color}`} style={{ height: `${h}%` }} />;
          })}
        </div>
      )}
    </div>
  );
}
