import { num, wl, WL_PER_BGL, WL_PER_DL } from "@/lib/format";
import { GtIcon } from "@/components/gt-icon";
import { TokenIcon } from "@/components/logo";

export type CurrencyLabels = {
  title: string;
  note: string;
  gems: string;
  worldLocks: string;
  diamondLocks: string;
  blueGemLocks: string;
  oldToken: string;
  inGame: string;
};

/**
 * In-game currencies.
 *
 * Growtopia has a single balance: World Lock. Diamond Lock and Blue Gem
 * Lock are multiples of it (100 WL = 1 DL, 100 DL = 1 BGL), not a separate
 * account. So all of them are computed from the SAME balance; keeping
 * separate counters would produce numbers that do not agree with each other.
 *
 * Gem is a separate in-game unit. OldToken is the site currency.
 */
export function CurrencyPanel({
  worldLocks,
  gems,
  oldTokens,
  labels,
}: {
  worldLocks: number;
  gems: number;
  oldTokens: number;
  labels: CurrencyLabels;
}) {
  /*
    DL and BGL are derived from WL - there is no separate balance. Whole locks
    only, with what is left over written out (no rounded fractions):
    1,980,002 WL -> 19,800 DL + 2 WL, 198 BGL + 2 WL.
  */
  const whole = (div: number) => {
    const n = Math.floor(worldLocks / div), rest = worldLocks - n * div;
    const restDl = Math.floor(rest / WL_PER_DL), restWl = rest % WL_PER_DL;
    const extra = [restDl ? `${num(restDl)} DL` : "", restWl ? `${num(restWl)} WL` : ""].filter(Boolean).join(" ");
    return extra ? `${num(n)} + ${extra}` : num(n);
  };

  const rows: { key: string; label: string; value: string; icon: React.ReactNode }[] = [
    {
      key: "wl",
      label: labels.worldLocks,
      value: num(worldLocks),
      icon: <GtIcon name="worldLock" size="md" />,
    },
    {
      key: "dl",
      label: labels.diamondLocks,
      value: whole(WL_PER_DL),
      icon: <GtIcon name="diamondLock" size="md" />,
    },
    {
      key: "bgl",
      label: labels.blueGemLocks,
      value: whole(WL_PER_BGL),
      icon: <GtIcon name="blueGemLock" size="md" />,
    },
    {
      key: "gems",
      label: labels.gems,
      value: num(gems),
      icon: <GtIcon name="gems" size="md" />,
    },
    {
      key: "ot",
      label: labels.oldToken,
      value: num(oldTokens),
      icon: <TokenIcon size={22} />,
    },
  ];

  return (
    <section className="card p-5">
      <h2 className="gt-h2">{labels.title}</h2>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => (
          <li
            key={r.key}
            className="flex items-center gap-3 rounded-lg border border-[color:var(--color-line)] bg-night-900 px-3 py-2.5"
          >
            {r.icon}
            <div className="min-w-0">
              <p className="truncate gt-caption">{r.label}</p>
              <p className="font-mono text-base font-extrabold text-ink-100">{r.value}</p>
            </div>
          </li>
        ))}
      </ul>

      {/* The total broken down as in the game */}
      <p className="mt-3 font-mono text-xs text-ink-400">
        {labels.inGame}: <span className="text-grass-400">{wl(worldLocks)}</span>
      </p>
    </section>
  );
}
