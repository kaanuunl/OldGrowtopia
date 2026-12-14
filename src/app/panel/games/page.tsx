import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OLDDICE_PUBLIC } from "@/lib/features";
import { LockBankCard } from "@/components/lock-bank-card";
import { requireUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { db } from "@/lib/db";
import { fill, gamesLabels } from "@/i18n/games";
import { EXCLUSION_DAYS, MAX_DAILY_LIMIT, gameProfile, gamesEnabled, isExcluded, netLoss24h } from "@/lib/games";
import { seedOf } from "@/lib/games-fair";
import { activeCrash, activeStep } from "@/lib/games-play";
import type { GameKind } from "@/lib/games-config";
import {
  confirmAdultAction, rotateSeedAction, selfExcludeAction, setClientSeedAction, setDailyLimitAction, setLossLimitOnAction,
} from "@/lib/games-actions";
import { ActionForm } from "@/components/form";
import { GamesBoard, type HistoryRow } from "@/components/games/games-board";
import { FairVerify } from "@/components/games/fair-verify";
import { dateTime } from "@/lib/datetime";
import { wl } from "@/lib/format";

export async function generateMetadata(): Promise<Metadata> {
  return { title: gamesLabels((await getT()).locale).title };
}
export const dynamic = "force-dynamic";

/**
 * Chance games: twelve games in a lobby (src/lib/games-*.ts, src/components/games).
 * World Locks only - never OldToken; 18+ confirmation, daily loss limit, self-exclusion.
 */
export default async function GamesPage() {
  if (!OLDDICE_PUBLIC) notFound(); // @note OldDice is off the website for now (src/lib/features.ts)
  const [user, t] = await Promise.all([requireUser(), getT()]);
  const L = gamesLabels(t.locale);

  const header = (
    <header>
      <h1 className="gt-title text-2xl sm:text-3xl">{L.title}</h1>
    </header>
  );

  if (!(await gamesEnabled())) {
    return (
      <div className="space-y-6">
        {header}
        <p className="card p-6 text-sm text-ink-300">{L.errors.disabled}</p>
      </div>
    );
  }

  const profile = await gameProfile(user.id);

  if (!profile.adultAt) {
    return (
      <div className="space-y-6">
        {header}
        <section className="card max-w-2xl space-y-4 p-5">
          <h2 className="gt-h2">{L.adultTitle}</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-300">
            {L.adultBody.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <ActionForm action={confirmAdultAction} submitLabel={L.adultConfirm}>
            <label className="flex items-start gap-2.5 text-sm text-ink-200">
              <input type="checkbox" name="adult" required className="mt-0.5 h-4 w-4 accent-[var(--color-grass-500)]" />
              <span>{L.adultCheck}</span>
            </label>
          </ActionForm>
        </section>
      </div>
    );
  }

  // A live Crash round still flying flies on after a reload (one whose time ran out is ended first)
  const crash = await activeCrash(user.id);
  const [fresh, seed, net24h, rounds, step] = await Promise.all([
    db.user.findUnique({ where: { id: user.id }, select: { worldLocks: true, lockBank: true } }),
    seedOf(db, user.id),
    netLoss24h(db, user.id),
    db.gameRound.findMany({ where: { userId: user.id, status: "DONE" }, orderBy: { createdAt: "desc" }, take: 25 }),
    activeStep(user.id),
  ]);
  const history: HistoryRow[] = rounds.map((r) => ({
    id: r.id, game: r.game as GameKind, bet: r.bet, payout: r.payout, choice: r.choice, result: r.result, nonce: r.nonce, at: r.createdAt.toISOString(),
  }));
  const excluded = isExcluded(profile);

  return (
    <div className="space-y-6">
      {header}

      {excluded && step?.status !== "ACTIVE" && !crash ? (
        <p className="card border-gold-400/30 p-5 text-sm text-gold-300">{fill(L.excluded, { date: dateTime(profile.blockedUntil!, t.locale) })}</p>
      ) : (
        <GamesBoard
          labels={L}
          initialBalance={(fresh?.worldLocks ?? 0) + (fresh?.lockBank ?? 0)}
          initialBank={fresh?.lockBank ?? 0}
          initialHistory={history}
          initialStep={step}
          seed={{ serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce }}
        />
      )}

      {/* The World Lock Bank: winnings above the backpack's 200 of each, bets when the backpack is empty */}
      <LockBankCard userId={user.id} locale={t.locale} />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-4 p-5">
          <h2 className="gt-h2">{L.fairTitle}</h2>
          <dl className="space-y-2 text-xs">
            <div>
              <dt className="text-ink-500">{L.serverHash}</dt>
              <dd className="break-all font-mono text-ink-200">{seed.serverSeedHash}</dd>
            </div>
            <div>
              <dt className="text-ink-500">{L.nonce}</dt>
              <dd className="font-mono text-ink-200">{seed.nonce}</dd>
            </div>
            {seed.previousServerSeed && (
              <>
                <div>
                  <dt className="text-ink-500">{L.previousSeed}</dt>
                  <dd className="break-all font-mono text-ink-200">{seed.previousServerSeed}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">{L.previousClient}</dt>
                  <dd className="break-all font-mono text-ink-200">{seed.previousClientSeed}</dd>
                </div>
              </>
            )}
          </dl>
          <ActionForm action={setClientSeedAction} submitLabel={L.saveSeed} className="space-y-2" submitClassName="btn btn-ghost btn-sm">
            <label className="block text-xs">
              <span className="mb-1 block font-semibold text-ink-400">{L.clientSeed}</span>
              <input name="clientSeed" defaultValue={seed.clientSeed} maxLength={32} required className="field w-full font-mono text-xs" />
            </label>
          </ActionForm>
          <ActionForm action={rotateSeedAction} submitLabel={L.rotate} className="" submitClassName="btn btn-ghost btn-sm">
            <span />
          </ActionForm>
          <FairVerify L={L} previous={{ serverSeed: seed.previousServerSeed, clientSeed: seed.previousClientSeed }} />
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="gt-h2">{L.responsibleTitle}</h2>
          <p className="text-sm text-ink-300">
            {L.net24}: <span className={`font-mono font-bold ${net24h > 0 ? "text-lava-300" : "text-grass-300"}`}>{net24h > 0 ? "-" : "+"}{wl(Math.abs(net24h))}</span>
            {" · "}
            {L.limit}: {profile.lossLimitOn
              ? <span className="font-mono font-bold text-ink-100">{wl(profile.dailyLossLimit)}</span>
              : <span className="font-bold text-ink-500">{L.limitOff}</span>}
          </p>
          {/* The switch: the limit counts only while it is on (off for everyone at first) */}
          <ActionForm
            action={setLossLimitOnAction}
            submitLabel={profile.lossLimitOn ? L.limitTurnOff : L.limitTurnOn}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-night-700 bg-night-900/40 px-3 py-2"
            submitClassName={`btn btn-sm ${profile.lossLimitOn ? "btn-ghost" : "btn-primary"}`}
          >
            <input type="hidden" name="on" value={profile.lossLimitOn ? "0" : "1"} />
            <span className="flex items-center gap-2 text-sm text-ink-200">
              <span aria-hidden className={`relative inline-block h-5 w-9 rounded-full transition ${profile.lossLimitOn ? "bg-grass-500" : "bg-night-700"}`}>
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-ink-100 transition-all ${profile.lossLimitOn ? "left-[18px]" : "left-0.5"}`} />
              </span>
              {L.limitSwitch}: <b className={profile.lossLimitOn ? "text-grass-300" : "text-ink-500"}>{profile.lossLimitOn ? L.on : L.off}</b>
            </span>
          </ActionForm>
          {profile.pendingLimit !== null && profile.pendingLimitAt && (
            <p className="text-xs text-gold-300">{fill(L.pendingLimit, { limit: wl(profile.pendingLimit), date: dateTime(profile.pendingLimitAt, t.locale) })}</p>
          )}
          <ActionForm action={setDailyLimitAction} submitLabel={L.saveLimit} className="space-y-2" submitClassName="btn btn-ghost btn-sm">
            <label className="block text-xs">
              <span className="mb-1 block font-semibold text-ink-400">{L.limit}</span>
              <input name="limit" type="number" min={0} max={MAX_DAILY_LIMIT} step={1} defaultValue={profile.dailyLossLimit} required className="field w-full font-mono" />
            </label>
          </ActionForm>
          <div className="space-y-2 border-t border-night-700 pt-4">
            <h3 className="text-sm font-bold text-ink-200">{L.exclude}</h3>
            <ActionForm action={selfExcludeAction} submitLabel={L.exclude} className="space-y-2" submitClassName="btn btn-danger btn-sm">
              <div className="flex flex-wrap gap-3 text-sm text-ink-200">
                {EXCLUSION_DAYS.map((days, i) => (
                  <label key={days} className="flex items-center gap-1.5">
                    <input type="radio" name="days" value={days} defaultChecked={i === 0} />
                    {L.excludeDays[days]}
                  </label>
                ))}
              </div>
              <label className="flex items-start gap-1.5 text-xs text-ink-400">
                <input type="checkbox" required className="mt-0.5" />
                <span>{L.excludeConfirm}</span>
              </label>
            </ActionForm>
          </div>
        </section>
      </div>
    </div>
  );
}
