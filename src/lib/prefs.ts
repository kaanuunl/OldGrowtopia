import type { CurrencyUnit } from "@/lib/format";

/**
 * User interface preferences.
 *
 * The language was already written to the account in `User.locale`; the other
 * choices (price unit, page size, sort order, chat panel) were stored nowhere
 * and reset on every page refresh.
 *
 * All of them are written to the ACCOUNT, NOT A COOKIE: so a unit chosen on
 * the phone also applies on the computer. They live as JSON in the
 * `User.prefs` column.
 */

export type Prefs = {
  /** The unit prices are shown in; AUTO writes every item in its own unit. */
  unit: CurrencyUnit | "AUTO";
  /** Items per page in the catalogue. */
  perPage: 25 | 50 | 100;
  /** The catalogue's default sort order. */
  sort: "price" | "priceAsc" | "change" | "changeAsc" | "rarity" | "name";
  /** Show only items with a verified price. */
  onlyPriced: boolean;
  /**
   * Whether the chat panel is shown on open.
   *
   * Default is OFF: on a narrow screen the panel overlaps the content and
   * having it open on every page blocked reading. Whoever wants it turns it
   * on in settings.
   */
  chatOpen: boolean;
};

export const DEFAULT_PREFS: Prefs = {
  unit: "AUTO",
  perPage: 50,
  sort: "price",
  onlyPriced: false,
  chatOpen: false,
};

const UNITS = new Set(["AUTO", "WL", "DL", "BGL"]);
const PER_PAGE = new Set([25, 50, 100]);
const SORTS = new Set(["price", "priceAsc", "change", "changeAsc", "rarity", "name"]);

/**
 * Reads the stored JSON safely.
 *
 * A broken or hand-tampered value must not take the whole page down;
 * every unrecognised field falls back to its default.
 */
export function parsePrefs(raw: string | null | undefined): Prefs {
  if (!raw) return { ...DEFAULT_PREFS };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_PREFS };
  }

  if (!parsed || typeof parsed !== "object") return { ...DEFAULT_PREFS };
  const obj = parsed as Record<string, unknown>;

  return {
    unit: UNITS.has(String(obj.unit)) ? (obj.unit as Prefs["unit"]) : DEFAULT_PREFS.unit,
    perPage: PER_PAGE.has(Number(obj.perPage))
      ? (Number(obj.perPage) as Prefs["perPage"])
      : DEFAULT_PREFS.perPage,
    sort: SORTS.has(String(obj.sort)) ? (obj.sort as Prefs["sort"]) : DEFAULT_PREFS.sort,
    onlyPriced: typeof obj.onlyPriced === "boolean" ? obj.onlyPriced : DEFAULT_PREFS.onlyPriced,
    chatOpen: typeof obj.chatOpen === "boolean" ? obj.chatOpen : DEFAULT_PREFS.chatOpen,
  };
}

/** Validates the values coming from the form and merges them. */
export function prefsFromForm(current: Prefs, form: FormData): Prefs {
  const unit = String(form.get("unit") ?? "");
  const perPage = Number(form.get("perPage") ?? 0);
  const sort = String(form.get("sort") ?? "");

  return {
    unit: UNITS.has(unit) ? (unit as Prefs["unit"]) : current.unit,
    perPage: PER_PAGE.has(perPage) ? (perPage as Prefs["perPage"]) : current.perPage,
    sort: SORTS.has(sort) ? (sort as Prefs["sort"]) : current.sort,
    // Unchecked checkboxes do not appear in the form at all
    onlyPriced: form.has("prefsSubmitted") ? form.get("onlyPriced") === "on" : current.onlyPriced,
    chatOpen: form.has("prefsSubmitted") ? form.get("chatOpen") === "on" : current.chatOpen,
  };
}

export function serializePrefs(prefs: Prefs): string {
  return JSON.stringify(prefs);
}
