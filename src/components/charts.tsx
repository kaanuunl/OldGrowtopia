import { convert, type CurrencyUnit } from "@/lib/format";
import { Icon } from "@/components/icon";

/** No data, or one point: a flat line (owner, 2026-11-22) - never an empty chart. */
const atLeastTwo = (values: number[]) => (values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0]);

function buildPath(raw: number[], width: number, height: number, pad = 2) {
  const values = atLeastTwo(raw);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const stepX = (width - pad * 2) / Math.max(values.length - 1, 1);

  const pts = values.map((v, i) => {
    const x = pad + i * stepX;
    // A flat series runs through the middle, not along the floor
    const y = max === min ? height / 2 : pad + (height - pad * 2) * (1 - (v - min) / span);
    return [x, y] as const;
  });

  const line = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(2)},${height} L${pts[0][0].toFixed(2)},${height} Z`;
  return { line, area, min, max };
}

export function Sparkline({
  values,
  width = 120,
  height = 34,
  positive,
}: {
  values: number[];
  width?: number;
  height?: number;
  positive?: boolean;
}) {
  const { line, area } = buildPath(values, width, height);
  const up = positive ?? (values[values.length - 1] ?? 0) >= (values[0] ?? 0);
  const color = up ? "#7ddc55" : "#ff7a6b";
  const id = `spark-${up ? "up" : "down"}`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Short number for an axis label: 12,500 -> 12.5K */
function axisLabel(valueWl: number, unit: CurrencyUnit) {
  const v = convert(valueWl, unit);
  const fmt = (n: number, d = 0) => new Intl.NumberFormat("en-GB", { maximumFractionDigits: d }).format(n);
  if (v >= 1_000_000) return `${fmt(v / 1_000_000, 1)}M`;
  if (v >= 1000) return `${fmt(v / 1000, 1)}K`;
  if (v >= 10) return fmt(v);
  return fmt(v, 2);
}

export function PriceChart({
  values,
  labels,
  unit = "WL",
  height = 280,
  aria = "Price chart",
}: {
  values: number[];
  labels: string[];
  unit?: CurrencyUnit;
  height?: number;
  /** Screen reader label - the caller passes it from the dictionary. */
  aria?: string;
}) {
  const width = 760;
  const { line, area, min, max } = buildPath(values, width, height, 12);
  const up = (values[values.length - 1] ?? 0) >= (values[0] ?? 0);
  const color = up ? "#7ddc55" : "#ff7a6b";
  const gridLines = 4;

  return (
    <div className="w-full overflow-x-auto">
      <div className="min-w-[560px]">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={aria}>
          <defs>
            <linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.26" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>

          {Array.from({ length: gridLines + 1 }, (_, i) => {
            const y = 12 + ((height - 24) / gridLines) * i;
            const value = max - ((max - min) / gridLines) * i;
            return (
              <g key={i}>
                <line x1="12" y1={y} x2={width - 12} y2={y} stroke="rgba(255,233,200,0.1)" strokeWidth="1" />
                <text x={width - 8} y={y - 5} fill="#bca27e" fontSize="11" textAnchor="end" fontFamily="monospace">
                  {axisLabel(value, unit)}
                </text>
              </g>
            );
          })}

          <path d={area} fill="url(#chart-fill)" />
          <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>

        <div className="mt-1.5 flex justify-between px-3 pb-2 font-mono text-[11px] text-ink-400">
          {labels.map((l, i) => (
            <span key={`${l}-${i}`}>{l}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function StatTile({
  label,
  value,
  sub,
  accent = "grass",
  icon,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  accent?: "grass" | "gem" | "gold" | "lava" | "mythic";
  icon?: React.ReactNode;
}) {
  const accents: Record<string, string> = {
    grass: "text-grass-400",
    gem: "text-gem-400",
    gold: "text-gold-400",
    lava: "text-lava-400",
    mythic: "text-mythic-400", // @note gems: the site's gem colour is purple
  };
  return (
    <div className="gt-panel min-w-0 p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="gt-caption">{label}</p>
        {icon && <span className={`shrink-0 ${accents[accent]}`}>{icon}</span>}
      </div>
      <div className={`mt-1.5 font-display text-xl font-bold tabular-nums sm:text-[1.4rem] ${accents[accent]}`}>{value}</div>
      {sub && <p className="mt-1 truncate text-xs text-ink-400">{sub}</p>}
    </div>
  );
}

export function ChangeBadge({ value }: { value: number }) {
  const up = value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-xs font-bold ${
        up ? "bg-grass-500/12 text-grass-400" : "bg-lava-400/12 text-lava-400"
      }`}
    >
      <Icon name={up ? "arrowUp" : "arrowDown"} size={11} strokeWidth={2.2} />
      {Math.abs(value).toFixed(2)}%
    </span>
  );
}
