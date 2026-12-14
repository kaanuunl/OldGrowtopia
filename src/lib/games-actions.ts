"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { fill, gamesLabels } from "@/i18n/games";
import { dateTime } from "@/lib/datetime";
import { wl } from "@/lib/format";
import { rateLimit } from "@/lib/rate-limit";
import { LedgerAbort } from "@/lib/ledger";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import type { FormState } from "@/lib/actions";
import {
  BACCARAT_SIDES, type BaccaratSide, slotMachineOf, isCaseId, COIN_SIDES, CRASH_MAX_TARGET, CRASH_MIN_TARGET, MAX_BET, MAX_CASES_AT_ONCE, MIN_BET, MINES_MAX, MINES_MIN,
  PLINKO_RISKS, PLINKO_ROWS, ROULETTE_COLORS, TOWER_LEVEL_IDS, WHEEL_RISKS, diceValid, kenoValid, maxBetFor, topMultOf,
  type CaseId, type CoinSide, type PlinkoRisk, type PlinkoRows, type RouletteColor, type RoundInput, type StepInput,
  type TowerLevel, type WheelRisk,
} from "@/lib/games-config";
import { cleanClientSeed, rotateSeed } from "@/lib/games-fair";
import {
  EXCLUSION_DAYS, MAX_DAILY_LIMIT, RAISE_DELAY_MS, effectiveLimit, gameProfile, gamesEnabled, isExcluded,
} from "@/lib/games";
import {
  LimitAbort, StepAbort, cashOutCrash, cashOutShared, cashOutStep, crashStatus, hasActiveStep, liveFeed, pickStep, placeSharedBet,
  playInstant, sharedCrashState, startCrash, startStep,
  type CrashView, type FeedRow, type PlayedRound, type SharedCrashView, type StepView,
} from "@/lib/games-play";

export type PlayResult =
  | { ok: true; rounds: PlayedRound[]; balance: number; bank?: number; net24h: number }
  | { ok: false; error: string };

export type StepResult =
  | { ok: true; view: StepView; balance: number; bank?: number }
  | { ok: false; error: string; view?: StepView | null };

export type CrashResult =
  | { ok: true; view: CrashView; balance: number; bank?: number }
  | { ok: false; error: string };

/** A big win goes to the security log (Security Center), like other large balance moves. */
const BIG_WIN = 10_000;

const int = (v: unknown) => (typeof v === "number" ? v : Number(v));

/** The round the page asked for, or null. The bet must fit the setting's max bet (MAX_WIN). */
function parseInput(raw: unknown): RoundInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const bet = int(r.bet);
  let input: RoundInput | null = null;
  switch (r.game) {
    case "ROULETTE":
      if (ROULETTE_COLORS.includes(r.color as never)) input = { game: "ROULETTE", bet, color: r.color as RouletteColor };
      break;
    case "WHEEL":
      if (WHEEL_RISKS.includes(r.risk as never)) input = { game: "WHEEL", bet, risk: r.risk as WheelRisk };
      break;
    case "CASE":
      if (isCaseId(r.caseId)) return { game: "CASE", caseId: r.caseId as CaseId };
      return null;
    case "DICE": {
      const target = int(r.target);
      const over = r.over === true;
      if (diceValid(target, over)) input = { game: "DICE", bet, target, over };
      break;
    }
    case "CRASH":
    case "LIMBO": {
      const target = int(r.target);
      if (Number.isInteger(target) && target >= CRASH_MIN_TARGET && target <= CRASH_MAX_TARGET) input = { game: r.game, bet, target };
      break;
    }
    case "PLINKO": {
      const rows = int(r.rows);
      if (PLINKO_ROWS.includes(rows as never) && PLINKO_RISKS.includes(r.risk as never)) {
        input = { game: "PLINKO", bet, rows: rows as PlinkoRows, risk: r.risk as PlinkoRisk };
      }
      break;
    }
    case "COINFLIP":
      if (COIN_SIDES.includes(r.side as never)) input = { game: "COINFLIP", bet, side: r.side as CoinSide };
      break;
    case "REME":
      input = { game: "REME", bet };
      break;
    case "KENO":
      if (kenoValid(r.picks)) input = { game: "KENO", bet, picks: [...(r.picks as number[])] };
      break;
    case "SLOTS":
      input = { game: "SLOTS", bet, machine: slotMachineOf(String(r.machine ?? "CLASSIC")) };
      break;
    case "BACCARAT":
      if (BACCARAT_SIDES.includes(r.side as never)) input = { game: "BACCARAT", bet, side: r.side as BaccaratSide };
      break;
  }
  if (!input) return null;
  const max = maxBetFor(topMultOf(input));
  return Number.isInteger(bet) && bet >= MIN_BET && bet <= max ? input : null;
}

function parseStep(raw: unknown): StepInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const bet = int(r.bet);
  if (!Number.isInteger(bet) || bet < MIN_BET || bet > MAX_BET) return null;
  if (r.game === "MINES") {
    const mines = int(r.mines);
    return Number.isInteger(mines) && mines >= MINES_MIN && mines <= MINES_MAX ? { game: "MINES", bet, mines } : null;
  }
  if (r.game === "TOWERS" && TOWER_LEVEL_IDS.includes(r.level as TowerLevel)) return { game: "TOWERS", bet, level: r.level as TowerLevel };
  if (r.game === "HILO" && bet <= maxBetFor(200)) return { game: "HILO", bet };
  return null;
}

/** Signed in, games open, 18+ confirmed, not excluded: the profile; otherwise the error text. */
type Locale = Awaited<ReturnType<typeof getT>>["locale"];

async function gate(userId: string, locale: Locale): Promise<{ ok: true; limit: number } | { ok: false; error: string }> {
  const L = gamesLabels(locale);
  if (!(await gamesEnabled())) return { ok: false, error: L.errors.disabled };
  const profile = await gameProfile(userId);
  if (!profile.adultAt) return { ok: false, error: L.errors.adult };
  if (isExcluded(profile)) return { ok: false, error: fill(L.errors.blocked, { date: dateTime(profile.blockedUntil!, locale) }) };
  return { ok: true, limit: effectiveLimit(profile) };
}

async function bigWin(user: { id: string; growId: string }, game: string, choice: string, bet: number, payout: number, nonce: number) {
  if (payout - bet < BIG_WIN) return;
  await recordSiteSecurityEvent({
    kind: "GAME_BIG_WIN",
    userId: user.id,
    growId: user.growId,
    actor: user.growId,
    detail: `${game} ${choice}: bet ${bet} WL -> ${payout} WL (round ${nonce})`,
  }).catch(() => {});
}

/** A ledger refusal as the player reads it ("full" = the backpack's 200-of-each limit). */
function reasonText(L: ReturnType<typeof gamesLabels>, reason: string) {
  return reason === "insufficient" ? L.errors.notEnough : reason === "full" ? L.errors.full : L.errors.busy;
}

function ledgerError(L: ReturnType<typeof gamesLabels>, err: unknown): string | null {
  if (err instanceof LimitAbort) return fill(L.errors.limit, { left: wl(err.left) });
  if (err instanceof LedgerAbort) return reasonText(L, err.reason);
  if (err instanceof StepAbort) {
    if (err.why === "active") return L.errors.active;
    if (err.why === "early") return L.errors.early;
    if (err.why === "none") return L.errors.noRound;
    if (err.why === "world") return L.errors.inWorld;
    return L.errors.busy;
  }
  return null;
}

/** Instant rounds: one, or 1-4 of the same case at once (`count`). */
export async function playRoundAction(raw: unknown): Promise<PlayResult> {
  const user = await requireUser();
  const { locale } = await getT();
  const L = gamesLabels(locale);

  const g = await gate(user.id, locale);
  if (!g.ok) return { ok: false, error: g.error };
  const input = parseInput(raw);
  if (!input) return { ok: false, error: fill(L.errors.invalid, { min: MIN_BET, max: wl(MAX_BET) }) };
  const count = input.game === "CASE" ? Math.max(1, Math.min(MAX_CASES_AT_ONCE, Math.floor(int((raw as { count?: unknown }).count) || 1))) : 1;

  // Rounds follow each other (the animations take a moment anyway); Plinko balls may overlap a little.
  if (!rateLimit(`games:${user.id}`, 3, 1500, 1500).ok) return { ok: false, error: L.errors.tooFast };

  let result;
  try {
    result = await playInstant(user.id, user.growId, Array.from({ length: count }, () => input), g.limit);
  } catch (err) {
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
  if (!result.ok) return { ok: false, error: reasonText(L, result.reason) };

  for (const r of result.value.rounds) {
    await bigWin(user, r.outcome.game, r.outcome.choice, r.outcome.bet, r.outcome.payout, r.nonce);
  }
  return { ok: true, ...result.value };
}

/** Mines/Towers: stake the bet, the board is fixed by the round's roll. */
export async function startStepAction(raw: unknown): Promise<StepResult> {
  const user = await requireUser();
  const { locale } = await getT();
  const L = gamesLabels(locale);
  const g = await gate(user.id, locale);
  if (!g.ok) return { ok: false, error: g.error };
  const input = parseStep(raw);
  if (!input) return { ok: false, error: fill(L.errors.invalid, { min: MIN_BET, max: wl(MAX_BET) }) };
  if (!rateLimit(`games:${user.id}`, 3, 1500, 1500).ok) return { ok: false, error: L.errors.tooFast };
  try {
    const res = await startStep(user.id, user.growId, input, g.limit);
    if (!res.ok) return { ok: false, error: reasonText(L, res.reason) };
    return { ok: true, ...res.value };
  } catch (err) {
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
}

/** One tile. Picking and cashing out work even if the games were closed mid-round (the stake is already in). */
export async function pickStepAction(roundId: string, tile: number): Promise<StepResult> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  if (!rateLimit(`games-step:${user.id}`, 8, 2000, 2000).ok) return { ok: false, error: L.errors.tooFast };
  try {
    const res = await pickStep(user.id, String(roundId), int(tile));
    if (!res.ok) return { ok: false, error: L.errors.busy };
    const v = res.value.view;
    if (v.status === "DONE") await bigWin(user, v.game, v.choice, v.bet, v.payout, v.nonce);
    return { ok: true, view: v, balance: res.value.balance, bank: res.value.bank };
  } catch (err) {
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
}

export async function cashOutStepAction(roundId: string): Promise<StepResult> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  if (!rateLimit(`games-step:${user.id}`, 8, 2000, 2000).ok) return { ok: false, error: L.errors.tooFast };
  try {
    const res = await cashOutStep(user.id, String(roundId));
    if (!res.ok) return { ok: false, error: L.errors.busy };
    const v = res.value.view;
    await bigWin(user, v.game, v.choice, v.bet, v.payout, v.nonce);
    return { ok: true, view: v, balance: res.value.balance, bank: res.value.bank };
  } catch (err) {
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
}

/** Live Crash (auto cash out off): stake the bet, the rocket starts on the server's clock. */
export async function startCrashAction(rawBet: unknown): Promise<CrashResult> {
  const user = await requireUser();
  const { locale } = await getT();
  const L = gamesLabels(locale);
  const g = await gate(user.id, locale);
  if (!g.ok) return { ok: false, error: g.error };
  const bet = int(rawBet);
  const top = maxBetFor(200); // @note the win is capped (crashCapOf), at 2x or more for any allowed stake
  if (!Number.isInteger(bet) || bet < MIN_BET || bet > top) return { ok: false, error: fill(L.errors.invalid, { min: MIN_BET, max: wl(top) }) };
  if (!rateLimit(`games:${user.id}`, 3, 1500, 1500).ok) return { ok: false, error: L.errors.tooFast };
  try {
    const res = await startCrash(user.id, user.growId, bet, g.limit);
    if (!res.ok) return { ok: false, error: reasonText(L, res.reason) };
    return { ok: true, ...res.value };
  } catch (err) {
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
}

/** The cash-out click; `claimed` = the multiplier (x100) the page showed. Works even if the games were closed mid-flight. */
export async function cashOutCrashAction(roundId: string, claimed: number): Promise<CrashResult> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  if (!rateLimit(`games-step:${user.id}`, 8, 2000, 2000).ok) return { ok: false, error: L.errors.tooFast };
  try {
    const res = await cashOutCrash(user.id, String(roundId), int(claimed));
    if (!res.ok) return { ok: false, error: L.errors.busy };
    const v = res.value.view;
    if (v.status === "DONE") await bigWin(user, "CRASH", `M${v.cashedAt}`, v.bet, v.payout, v.nonce);
    return { ok: true, view: v, balance: res.value.balance, bank: res.value.bank };
  } catch (err) {
    if (err instanceof StepAbort && err.why === "early") return { ok: false, error: L.errors.crashEarly };
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
}

/** The page asks twice a second while flying: has it crashed? */
export async function crashStatusAction(roundId: string): Promise<CrashResult> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  if (!rateLimit(`games-poll:${user.id}`, 12, 2000, 2000).ok) return { ok: false, error: L.errors.tooFast };
  try {
    const res = await crashStatus(user.id, String(roundId));
    const v = res.view;
    if (v.status === "DONE" && v.payout > 0) await bigWin(user, "CRASH", `M${v.cashedAt}`, v.bet, v.payout, v.nonce);
    return { ok: true, view: v, balance: res.balance, bank: res.bank };
  } catch (err) {
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
}

/* ---------------------------- shared Crash ---------------------------- */

export type SharedStateResult = { ok: true; state: SharedCrashView } | { ok: false; error: string };
export type SharedBetResult = { ok: true; balance: number; bank?: number; payout?: number; cashedAt?: number } | { ok: false; error: string };

/** The round everyone plays: phase, times, the bets in it (names partly hidden), the last points. */
export async function sharedCrashStateAction(): Promise<SharedStateResult> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  if (!rateLimit(`games-poll:${user.id}`, 14, 2000, 2000).ok) return { ok: false, error: L.errors.tooFast };
  return { ok: true, state: await sharedCrashState(user.id) };
}

/** A bet in the round that is taking bets; `auto` x100 (0 = cash out by hand). */
export async function placeSharedBetAction(rawBet: unknown, rawAuto: unknown): Promise<SharedBetResult> {
  const user = await requireUser();
  const { locale } = await getT();
  const L = gamesLabels(locale);
  const g = await gate(user.id, locale);
  if (!g.ok) return { ok: false, error: g.error };
  const bet = int(rawBet), auto = int(rawAuto);
  const top = maxBetFor(200);
  if (!Number.isInteger(bet) || bet < MIN_BET || bet > top) return { ok: false, error: fill(L.errors.invalid, { min: MIN_BET, max: wl(top) }) };
  if (!Number.isInteger(auto) || (auto !== 0 && (auto < CRASH_MIN_TARGET || auto > CRASH_MAX_TARGET))) return { ok: false, error: L.errors.busy };
  if (!rateLimit(`games:${user.id}`, 3, 1500, 1500).ok) return { ok: false, error: L.errors.tooFast };
  try {
    const res = await placeSharedBet(user.id, user.growId, bet, auto, g.limit);
    if (!res.ok) return { ok: false, error: reasonText(L, res.reason) };
    return { ok: true, balance: res.value.balance, bank: res.value.bank };
  } catch (err) {
    if (err instanceof StepAbort && err.why === "early") return { ok: false, error: L.errors.betsClosed };
    if (err instanceof StepAbort && err.why === "active") return { ok: false, error: L.errors.alreadyIn };
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
}

/** The hand cash out; `claimed` = the multiplier (x100) the page showed. */
export async function cashOutSharedAction(claimed: unknown): Promise<SharedBetResult> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  if (!rateLimit(`games-step:${user.id}`, 8, 2000, 2000).ok) return { ok: false, error: L.errors.tooFast };
  try {
    const res = await cashOutShared(user.id, int(claimed));
    if (!res.ok) return { ok: false, error: L.errors.busy };
    const v = res.value;
    if (v.payout > 0) await bigWin(user, "CRASH", `S${v.cashedAt}`, v.bet, v.payout, 0);
    return { ok: true, balance: v.balance, bank: v.bank, payout: v.payout, cashedAt: v.cashedAt };
  } catch (err) {
    if (err instanceof StepAbort && err.why === "early") return { ok: false, error: L.errors.crashEarly };
    const text = ledgerError(L, err);
    if (text) return { ok: false, error: text };
    throw err;
  }
}

/** The live feed under the games: every player's latest rounds, names partly hidden. */
export async function liveFeedAction(): Promise<FeedRow[]> {
  const user = await requireUser();
  if (!rateLimit(`games-feed:${user.id}`, 6, 4000, 4000).ok) return [];
  return liveFeed();
}

/** The one-time 18+ confirmation. */
export async function confirmAdultAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  if (formData.get("adult") !== "on") return { error: L.errors.adult };
  await gameProfile(user.id);
  await db.gameProfile.update({ where: { userId: user.id }, data: { adultAt: new Date() } });
  revalidatePath("/panel/games");
  return { ok: L.adultConfirm };
}

/** A new client seed rotates the pair (the old server seed is revealed). */
export async function setClientSeedAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  const seed = cleanClientSeed(String(formData.get("clientSeed") ?? ""));
  if (!seed) return { error: L.seedHint };
  // Rotating reveals the server seed: it would show the board of an open Mines/Towers round.
  if (await hasActiveStep(user.id)) return { error: L.errors.activeSeed };
  await db.$transaction((tx) => rotateSeed(tx, user.id, seed));
  revalidatePath("/panel/games");
  return { ok: L.saveSeed };
}

export async function rotateSeedAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  if (await hasActiveStep(user.id)) return { error: L.errors.activeSeed };
  await db.$transaction((tx) => rotateSeed(tx, user.id));
  revalidatePath("/panel/games");
  return { ok: L.rotate };
}

/** The daily loss limit on or off (off for everyone at first); either way at once. */
export async function setLossLimitOnAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const L = gamesLabels((await getT()).locale);
  const on = formData.get("on") === "1";
  await gameProfile(user.id);
  await db.gameProfile.update({ where: { userId: user.id }, data: { lossLimitOn: on } });
  revalidatePath("/panel/games");
  return { ok: on ? L.limitOnSaved : L.limitOffSaved };
}

/** Lowering applies at once; raising waits 24 hours. */
export async function setDailyLimitAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const { locale } = await getT();
  const L = gamesLabels(locale);
  const limit = Number(formData.get("limit"));
  if (!Number.isInteger(limit) || limit < 0 || limit > MAX_DAILY_LIMIT) {
    return { error: fill(L.errors.invalid, { min: 0, max: wl(MAX_DAILY_LIMIT) }) };
  }
  const p = await gameProfile(user.id);
  if (limit <= p.dailyLossLimit) {
    await db.gameProfile.update({ where: { userId: user.id }, data: { dailyLossLimit: limit, pendingLimit: null, pendingLimitAt: null } });
    revalidatePath("/panel/games");
    return { ok: L.limitSaved };
  }
  const at = new Date(Date.now() + RAISE_DELAY_MS);
  await db.gameProfile.update({ where: { userId: user.id }, data: { pendingLimit: limit, pendingLimitAt: at } });
  revalidatePath("/panel/games");
  return { ok: fill(L.pendingLimit, { limit: wl(limit), date: dateTime(at, locale) }) };
}

/** Self-exclusion: only ever extends, never shortens. */
export async function selfExcludeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const { locale } = await getT();
  const L = gamesLabels(locale);
  const days = Number(formData.get("days"));
  if (!EXCLUSION_DAYS.includes(days as never)) return { error: L.excludeNote };
  const p = await gameProfile(user.id);
  const until = new Date(Date.now() + days * 24 * 60 * 60_000);
  const end = p.blockedUntil && p.blockedUntil > until ? p.blockedUntil : until;
  await db.gameProfile.update({ where: { userId: user.id }, data: { blockedUntil: end } });
  revalidatePath("/panel/games");
  return { ok: fill(L.excluded, { date: dateTime(end, locale) }) };
}
