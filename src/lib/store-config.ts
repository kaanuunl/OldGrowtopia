import "server-only";
import { cache } from "react";
import { getSetting, setSetting } from "@/lib/site-settings";
import {
  DEFAULT_EXCHANGE_PACKS,
  EXCHANGE_KINDS,
  MAX_PACK_AMOUNT,
  type ExchangePack,
  isSoldKind,
} from "@/lib/exchange-config";
import { ADDED_TOKEN_PACK_IDS, DEFAULT_TOKEN_PACKS, EUR_PER_TOKEN, MIN_TOPUP_TOKENS, type TokenPack } from "@/lib/plans";
import { tokenCents } from "@/lib/tokens";
import { packValueWl, WL_PER_TOKEN } from "@/lib/exchange-config";

/**
 * The founder-editable store: OldToken prices of the in-game currency packs
 * and the EUR prices of the OldToken packs, kept in AppSetting as JSON.
 *
 * A missing or damaged setting falls back to the defaults, so the store never
 * breaks. Requests created earlier keep their own terms: a top-up request
 * stores its tokens and amount when it is filed.
 */
const EXCHANGE_KEY = "store.exchangePacks.eur1";
const TOKEN_KEY = "store.tokenPacks.eur1";

export const STORE_LIMITS = {
  /** Rows per list. */
  maxPacks: 24,
  /** OldToken price of one exchange pack / tokens in one OldToken pack. */
  maxTokens: 100_000,
  maxBonus: 100_000,
  maxEur: 100_000,
} as const;

const isInt = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;

const isId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9-]{1,40}$/.test(id);

export function validExchangePack(p: unknown): p is ExchangePack {
  if (!p || typeof p !== "object") return false;
  const pack = p as Record<string, unknown>;
  const kind = pack.kind as ExchangePack["kind"];
  return (
    isId(pack.id) &&
    (EXCHANGE_KINDS as readonly unknown[]).includes(kind) &&
    isInt(pack.amount, 1, MAX_PACK_AMOUNT[kind]) &&
    typeof pack.tokens === "number" && pack.tokens >= 0.01 && pack.tokens <= STORE_LIMITS.maxTokens &&
    tokenCents(pack.tokens) !== null &&
    packValueWl(kind, pack.amount as number) === tokenCents(pack.tokens)! * WL_PER_TOKEN / 100 &&
    typeof pack.enabled === "boolean"
  );
}

export function validTokenPack(p: unknown): p is TokenPack {
  if (!p || typeof p !== "object") return false;
  const pack = p as Record<string, unknown>;
  return (
    isId(pack.id) &&
    isInt(pack.tokens, MIN_TOPUP_TOKENS, STORE_LIMITS.maxTokens) &&
    pack.bonus === 0 &&
    typeof pack.priceEur === "number" &&
    Number.isFinite(pack.priceEur) &&
    pack.priceEur > 0 &&
    pack.priceEur <= STORE_LIMITS.maxEur &&
    pack.priceEur === (pack.tokens as number) * EUR_PER_TOKEN &&
    Math.abs(Math.round(pack.priceEur * 100) - pack.priceEur * 100) < 1e-6 &&
    typeof pack.enabled === "boolean"
  );
}

function validList<T extends { id: string }>(list: unknown, valid: (p: unknown) => p is T): list is T[] {
  return (
    Array.isArray(list) &&
    list.length <= STORE_LIMITS.maxPacks &&
    list.every(valid) &&
    new Set(list.map((p) => p.id)).size === list.length
  );
}

function parseList<T extends { id: string }>(raw: string | null, valid: (p: unknown) => p is T, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const list: unknown = JSON.parse(raw);
    if (validList(list, valid)) return list;
  } catch {
    /* damaged setting: defaults */
  }
  return fallback;
}

/** Every exchange pack (disabled ones too: the editor shows them). */
export const getExchangePacks = cache(async (): Promise<ExchangePack[]> =>
  parseList(await getSetting(EXCHANGE_KEY), validExchangePack, DEFAULT_EXCHANGE_PACKS),
);

/** Every OldToken pack (disabled ones too: the editor shows them), sorted by size. */
export const getTokenPacks = cache(async (): Promise<TokenPack[]> => {
  const raw = await getSetting(TOKEN_KEY);
  let list = parseList(raw, validTokenPack, DEFAULT_TOKEN_PACKS);
  // Once: the packs added later join a price list the founder saved before (kept if they remove them afterwards)
  if (raw && (await getSetting("store.tokenPacks.added1")) !== "1") {
    const extra = DEFAULT_TOKEN_PACKS.filter((p) => ADDED_TOKEN_PACK_IDS.includes(p.id) && !list.some((q) => q.id === p.id));
    const merged = [...list, ...extra].sort((a, b) => a.tokens - b.tokens).slice(0, STORE_LIMITS.maxPacks);
    if (await saveTokenPacks(merged)) list = merged;
    await setSetting("store.tokenPacks.added1", "1");
  }
  return list;
});

/** A pack that can be bought now: it exists and is enabled. */
export async function findExchangePack(id: string): Promise<ExchangePack | undefined> {
  return (await getExchangePacks()).find((p) => p.id === id && p.enabled && isSoldKind(p.kind));
}

export async function findTokenPack(id: string): Promise<TokenPack | undefined> {
  return (await getTokenPacks()).find((p) => p.id === id && p.enabled);
}

export async function saveExchangePacks(list: ExchangePack[]): Promise<boolean> {
  if (!validList(list, validExchangePack)) return false;
  await setSetting(EXCHANGE_KEY, JSON.stringify(list));
  return true;
}

export async function saveTokenPacks(list: TokenPack[]): Promise<boolean> {
  if (!validList(list, validTokenPack)) return false;
  await setSetting(TOKEN_KEY, JSON.stringify(list));
  return true;
}
