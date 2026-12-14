import Link from "next/link";
import { TokenIcon } from "@/components/logo";
import { RoleName } from "@/components/role-name";
import { num, wl } from "@/lib/format";
import { CurrencyCycle } from "@/components/currency-cycle";
import { LiveAvatar } from "@/components/live-avatar";
import { GtIcon } from "@/components/gt-icon";

/**
 * The profile box at the top left.
 *
 * The previous version imitated the game's blue interface: thick border,
 * gradient fill, inner shadow. Since the new design language is built on a
 * single accent colour and hairline borders, that box looked foreign on
 * the screen.
 *
 * The current layout:
 *
 *   - the game's square blue portrait box, its frame filled with the level
 *     progress (conic-gradient)
 *   - the name in the role colour (founder orange, staff purple, player white)
 *   - the balances at the bottom: OldToken and the locks (WL / DL / BGL), the gems (purple) under them
 *
 * The XP percentage comes from the SAME curve as the game server (`game/levels.ts`).
 */
export function GtProfile({
  growId,
  role,
  level,
  xpInto,
  xpNeeded,
  planName,
  planColor,
  oldTokens,
  gems,
  gemsLabel,
  worldLocks,
  bagLocks = null,
  bagLabel = "",
  bagHint = "",
  levelLabel,
  nextLabel,
  lockHint,
  titles = 0,
  avatarVersion = "",
  staffRole,
}: {
  growId: string;
  role: string;
  level: number;
  /** XP earned at this level. */
  xpInto: number;
  /** XP needed for the next level. */
  xpNeeded: number;
  planName: string;
  planColor: string;
  oldTokens: number;
  /** Gems in the game */
  gems: number;
  gemsLabel: string;
  worldLocks: number;
  /** Locks in the in-game backpack (null: the game has no record of the player) */
  bagLocks?: number | null;
  bagLabel?: string;
  bagHint?: string;
  levelLabel: string;
  nextLabel: string;
  /** "Click to switch between WL / DL / BGL" */
  lockHint: string;
  /** Titles from the game */
  titles?: number;
  /** Changes when the clothing changes in the game; appended to the image address (so the cache does not show the old picture). */
  avatarVersion?: string;
  /** A staff account: its rank badge instead of the plan; the OldToken balance is shown without the store link. */
  staffRole?: { label: string; className: string };
}) {
  const percent = xpNeeded > 0 ? Math.min(Math.round((xpInto / xpNeeded) * 100), 100) : 100;

  return (
    <div className="gt-panel overflow-hidden">
      <div className="flex items-center gap-3 p-3.5">
        {/*
          The game's portrait box, with the level progress as its frame.

          In the game the head sits in a square blue box (not a circle) and is
          drawn at 1.5x: the picture is 33 x 33 game pixels, so it is shown at
          50 x 50 here, with the same margin around it, on the site's light
          brown (the game's blue looked out of place on the page). The
          frame fills with the level progress; the level number is in the
          badge under it.
        */}
        <span
          className="relative grid h-[62px] w-[62px] shrink-0 place-items-center rounded-[12px]"
          style={{
            background: `conic-gradient(var(--color-grass-400) 0 ${percent}%, #170f09 ${percent}% 100%)`,
          }}
          title={`${levelLabel} ${level} · ${xpInto}/${xpNeeded} XP`}
        >
          <span
            className="absolute inset-[3px] grid place-items-center overflow-hidden rounded-[9px]"
            style={{ background: "#a57a4f" }} // @note light brown: the site's own wood tone, so the moving picture sits with the page
          >
            {/* The in-game profile picture: same textures, same clothing, same window; follows the game within seconds */}
            <LiveAvatar growId={growId} version={avatarVersion} size={50} className="h-[50px] w-[50px] select-none" />
          </span>
          <span className="gt-level-badge absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-[#8a6038] bg-night-900 px-1.5 font-display text-[11px] font-bold leading-4 text-grass-300">
            {level}
          </span>
        </span>

        {/* The GrowID larger and centred in the box (owner, 2026-11-22) */}
        <div className="min-w-0 flex-1 text-center">
          <RoleName growId={growId} role={role} size="md" titles={titles} className="!text-[1.15rem]" />
          <p className="mt-1.5 flex items-center justify-center gap-1.5 whitespace-nowrap text-xs">
            {staffRole ? (
              <span className={`chip px-1.5 py-0 text-[11px] font-semibold ${staffRole.className}`}>{staffRole.label}</span>
            ) : (
              <span className="font-semibold" style={{ color: planColor }}>
                {planName}
              </span>
            )}
            <span className="text-ink-600" aria-hidden>·</span>
            <span className="shrink-0 text-ink-400">
              {levelLabel} {level}
            </span>
          </p>
        </div>
      </div>

      {/* XP row - the numeric counterpart of the progress in the ring; at the top level there is nothing left to count (the level is already shown above) */}
      {xpNeeded > 0 && (
        <p className="px-3.5 pb-3 text-[11px] text-ink-400">
          {num(xpInto)} / {num(xpNeeded)} XP · {nextLabel}
        </p>
      )}

      {/* Balances (everyone: players and staff): OldToken and the locks, the gems under them */}
      <div className="gt-balances grid grid-cols-2 border-t border-[color:var(--color-line)] bg-[#2c1d12] text-center">
        {/* Opens the OldToken page (buy, send, withdraw), like the top bar balance - for staff too */}
        <Link href="/panel/store" title="OldToken" className="border-e border-[color:var(--color-line)] py-2.5 transition hover:bg-white/5">
          <TokenBalance oldTokens={oldTokens} />
        </Link>
        {/* On click WL -> DL -> BGL */}
        <CurrencyCycle worldLocks={worldLocks} hint={lockHint} live compact />
        {/* The in-game backpack's locks: not the site balance (deposit them with the World Lock Bank in the game) */}
        {bagLocks !== null && (
          <div title={bagHint} className="col-span-2 border-t border-[color:var(--color-line)] px-2 py-1.5 text-[11px] text-ink-400">
            🎒 {bagLabel}: <span className="font-mono font-semibold text-ink-200">{wl(bagLocks)}</span>
          </div>
        )}
        {/* Gems, from the game */}
        <div title={gemsLabel} className="col-span-2 border-t border-[color:var(--color-line)] py-2.5">
          <span className="flex items-center justify-center gap-1.5 font-display text-base font-bold tabular-nums text-mythic-400">
            <GtIcon name="gems" size="sm" />
            <span title={num(gems)}>{short(gems)}</span>
          </span>
          <span className="mt-0.5 block text-[11px] text-ink-400">{gemsLabel}</span>
        </div>
      </div>
    </div>
  );
}

function TokenBalance({ oldTokens }: { oldTokens: number }) {
  return (
    <>
      <span className="flex items-center justify-center gap-1.5 font-display text-base font-bold tabular-nums text-gold-300">
        <TokenIcon size={18} />
        <span title={num(oldTokens)}>{short(oldTokens)}</span>
      </span>
      <span className="mt-0.5 block text-[11px] text-ink-400">OldToken</span>
    </>
  );
}

/** 16414369 -> "16.4M": the side column has room for short numbers only (the exact one is the title). */
function short(n: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: n >= 1e6 ? 2 : 1 }).format(n);
}
