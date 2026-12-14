import { cache } from "react";
import { cookies } from "next/headers";
import { en, type Dictionary } from "@/i18n/dictionaries/en";
import { tr } from "@/i18n/dictionaries/tr";
import { id } from "@/i18n/dictionaries/id";
import { es } from "@/i18n/dictionaries/es";
import { pt } from "@/i18n/dictionaries/pt";
import { fr } from "@/i18n/dictionaries/fr";
import { de } from "@/i18n/dictionaries/de";
import { ru } from "@/i18n/dictionaries/ru";
import { ar } from "@/i18n/dictionaries/ar";
import { zh } from "@/i18n/dictionaries/zh";
import { ja } from "@/i18n/dictionaries/ja";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from "@/i18n/config";
import { getCurrentUser } from "@/lib/auth";

/**
 * Registered dictionaries.
 *
 * English and Turkish are fully translated; the others carry the most visible
 * sections and fall back to English for missing keys.
 */
const DICTIONARIES: Record<Locale, Dictionary> = {
  en,
  tr,
  id,
  es,
  pt,
  fr,
  de,
  ru,
  ar,
  zh,
  ja,
};

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale] ?? en;
}

/** An item category (stored in English) in the reader's language; unknown names stay as they are. */
export function categoryLabel(t: Pick<Dictionary, "itemCategories">, category: string): string {
  return Object.hasOwn(t.itemCategories, category)
    ? t.itemCategories[category as keyof Dictionary["itemCategories"]]
    : category;
}

/**
 * Determines the active language:
 *   1. The signed-in user's preference on the account (User.locale)
 *   2. Cookie (guests and quick switching)
 *   3. The system's primary language (English) - the browser language is not consulted
 */
export const getLocale = cache(async (): Promise<Locale> => {
  // getCurrentUser is cached per request; we do not open a separate query.
  const user = await getCurrentUser();
  if (user && isLocale(user.locale)) return user.locale;

  const store = await cookies();
  const fromCookie = store.get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;

  /*
    The system's primary language is English: a visitor who has made no choice sees
    English regardless of the browser language. Another language is used only if the
    user chooses it (on the account or in the cookie).
  */
  return DEFAULT_LOCALE;
});

/** Fills placeholders like {n}. */
export function fill(template: string, vars?: Record<string, string | number>) {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    key in vars ? String(vars[key]) : match,
  );
}

export type Translator = Dictionary & {
  /** Usage with variables, like t.x("chat.tooLong", { n: 300 }) */
  x: (path: string, vars?: Record<string, string | number>) => string;
  /** Active language. Date and number formatting uses this. */
  locale: Locale;
};

/** In server components: const t = await getT(); t.nav.market */
export const getT = cache(async (): Promise<Translator> => {
  const locale = await getLocale();
  const dict = getDictionary(locale);

  const x = (path: string, vars?: Record<string, string | number>) => {
    const value = path.split(".").reduce<unknown>((acc, key) => {
      if (acc && typeof acc === "object" && key in acc) return (acc as Record<string, unknown>)[key];
      return undefined;
    }, dict);
    return typeof value === "string" ? fill(value, vars) : path;
  };

  return Object.assign({}, dict, { x, locale });
});
