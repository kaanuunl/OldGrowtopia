import type { Locale } from "@/i18n/config";

/**
 * Date and time formatting.
 *
 * Every page used to write dates with a fixed "tr-TR"; a user viewing the site
 * in English or Indonesian saw Turkish month names. In two places no language
 * had been passed at all - then the runtime's language is used and the result
 * changed with the server's settings.
 *
 * The formatters are cached: creating a new Intl object on every call is
 * needless cost in lists.
 */

/**
 * BCP-47 tag from a language code.
 *
 * A missing language falls back to English: even if this is not updated when a
 * new language is added, dates are still written correctly.
 */
const TAG: Partial<Record<Locale, string>> = {
  en: "en-GB",
  tr: "tr-TR",
  id: "id-ID",
  es: "es-ES",
  pt: "pt-BR",
  fr: "fr-FR",
  de: "de-DE",
  ru: "ru-RU",
  ar: "ar-SA",
  zh: "zh-CN",
  ja: "ja-JP",
};

const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: Locale, options: Intl.DateTimeFormatOptions, key: string) {
  const id = `${locale}:${key}`;
  let f = cache.get(id);
  if (!f) {
    f = new Intl.DateTimeFormat(TAG[locale] ?? "en-GB", options);
    cache.set(id, f);
  }
  return f;
}

/** 31.08.2026 / 31/08/2026 - short date. */
export const shortDate = (date: Date, locale: Locale) =>
  formatter(locale, { day: "2-digit", month: "2-digit", year: "numeric" }, "short").format(date);

/** 31 Aug - for narrow places like a chart axis. */
export const dayMonth = (date: Date, locale: Locale) =>
  formatter(locale, { day: "2-digit", month: "short" }, "dayMonth").format(date);

/** 14:05 - time only. */
export const clock = (date: Date, locale: Locale) =>
  formatter(locale, { hour: "2-digit", minute: "2-digit" }, "clock").format(date);

/** 31.08.2026 14:05 - date and time. */
export const dateTime = (date: Date, locale: Locale) =>
  formatter(
    locale,
    { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" },
    "dateTime",
  ).format(date);

const relativeCache = new Map<Locale, Intl.RelativeTimeFormat>();

/**
 * "5 minutes ago" / "in 3 hours" - relative time according to the language.
 *
 * The `relative()` in `format.ts` used to be hard-coded Turkish in every language
 * and written without Turkish characters ("5 dk once"); it also showed a future
 * date (the end of a ban) as "once" (ago). Intl writes both directions correctly.
 */
export function timeAgo(date: Date, locale: Locale): string {
  let f = relativeCache.get(locale);
  if (!f) {
    f = new Intl.RelativeTimeFormat(TAG[locale] ?? "en-GB", { numeric: "auto", style: "short" });
    relativeCache.set(locale, f);
  }
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return f.format(0, "second");
  if (abs < 3600) return f.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return f.format(Math.round(seconds / 3600), "hour");
  if (abs < 86400 * 30) return f.format(Math.round(seconds / 86400), "day");
  return shortDate(date, locale);
}
