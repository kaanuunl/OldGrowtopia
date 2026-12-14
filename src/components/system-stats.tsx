import { formatBytes, formatUptime, type SystemSnapshot } from "@/lib/system";
import { getLocale, getT } from "@/i18n";

function Bar({ percent, tone }: { percent: number; tone: "grass" | "gem" | "gold" | "lava" }) {
  const colors = {
    grass: "from-grass-400 to-grass-600",
    gem: "from-gem-400 to-[#3b82f6]",
    gold: "from-gold-400 to-[#d97706]",
    lava: "from-lava-400 to-[#b91c1c]",
  };
  const danger = percent >= 90 ? "lava" : percent >= 75 ? "gold" : tone;

  return (
    <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/8">
      <div
        className={`h-full rounded-full bg-gradient-to-r ${colors[danger]} transition-all`}
        style={{ width: `${Math.min(100, Math.max(2, percent))}%` }}
      />
    </div>
  );
}

function Metric({
  label,
  value,
  sub,
  percent,
  tone = "grass",
}: {
  label: string;
  value: string;
  sub?: string;
  percent?: number;
  tone?: "grass" | "gem" | "gold" | "lava";
}) {
  const colors = { grass: "text-grass-400", gem: "text-gem-400", gold: "text-gold-400", lava: "text-lava-400" };
  const danger = percent !== undefined && percent >= 90 ? "lava" : percent !== undefined && percent >= 75 ? "gold" : tone;

  return (
    <div className="gt-panel p-5">
      <p className="gt-caption">{label}</p>
      <p className={`mt-2 font-mono text-2xl font-extrabold ${colors[danger]}`}>{value}</p>
      {sub && <p className="mt-1 text-[11px] text-ink-500">{sub}</p>}
      {percent !== undefined && <Bar percent={percent} tone={tone} />}
    </div>
  );
}

/** Server hardware and network summary for the staff panel. */
export async function SystemStats({ snap }: { snap: SystemSnapshot }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const net = snap.network;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="CPU"
          value={`%${snap.cpu.percent}`}
          sub={`${snap.cpu.cores} ${t.admin.sysCores} · ${(snap.cpu.speedMhz / 1000).toFixed(1)} GHz`}
          percent={snap.cpu.percent}
          tone="grass"
        />
        <Metric
          label="RAM"
          value={`%${snap.memory.percent}`}
          sub={`${formatBytes(snap.memory.usedBytes)} / ${formatBytes(snap.memory.totalBytes)}`}
          percent={snap.memory.percent}
          tone="gem"
        />
        <Metric
          label={t.admin.sysStorage}
          value={snap.disk.available ? `%${snap.disk.percent}` : "-"}
          sub={
            snap.disk.available
              ? `${formatBytes(snap.disk.usedBytes)} / ${formatBytes(snap.disk.totalBytes)}`
              : t.admin.sysUnreadable
          }
          percent={snap.disk.available ? snap.disk.percent : undefined}
          tone="gold"
        />
        <Metric
          label={t.admin.sysLatency}
          value={`${snap.latency.eventLoopMs} ms`}
          sub={`${t.admin.sysDatabase} ${snap.latency.databaseMs} ms`}
          tone="grass"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Network */}
        <section className="gt-panel p-5">
          <h3 className="gt-h2">{t.admin.sysNetwork}</h3>
          <dl className="mt-4 space-y-3 text-sm">
            {[
              [t.admin.sysAdapter, net.interfaceName],
              [t.admin.sysLinkSpeed, net.linkSpeedMbps ? `${net.linkSpeedMbps.toLocaleString(locale)} Mbps` : t.admin.sysUnknown],
              [t.admin.sysDownloaded, net.receivedBytes !== null ? formatBytes(net.receivedBytes) : "-"],
              [t.admin.sysUploaded, net.sentBytes !== null ? formatBytes(net.sentBytes) : "-"],
              [t.admin.sysIp, net.addresses.join(", ") || "-"],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3">
                <dt className="text-ink-500">{k}</dt>
                <dd className="truncate font-mono text-xs font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {!net.available && (
            <p className="mt-3 text-[11px] text-ink-500">
              {net.measuring ? t.admin.sysMeasuring : t.admin.sysAdapterUnavailable}
            </p>
          )}
        </section>

        {/* Server */}
        <section className="gt-panel p-5">
          <h3 className="gt-h2">{t.admin.sysServer}</h3>
          <dl className="mt-4 space-y-3 text-sm">
            {[
              [t.admin.sysProcessor, snap.cpu.model],
              [t.admin.sysSystem, `${snap.host.platform} ${snap.host.release}`],
              ["Node", snap.host.nodeVersion],
              [t.admin.sysSystemUptime, formatUptime(snap.host.uptimeSeconds)],
              [t.admin.sysAppUptime, formatUptime(snap.host.processUptimeSeconds)],
              [t.admin.sysAppMemory, formatBytes(snap.memory.processBytes)],
              [t.admin.sysDbSize, formatBytes(snap.database.bytes)],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3">
                <dt className="shrink-0 text-ink-500">{k}</dt>
                <dd className="truncate text-right font-mono text-xs font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
