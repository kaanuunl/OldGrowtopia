/**
 * Multi-language support.
 *
 * The system's primary language is English. The user's language is saved to the
 * account (User.locale) and remembered on every device when signed in. For guests
 * the choice is kept in the `ogt_lang` cookie.
 *
 * The languages were chosen according to those Growtopia supports. A new language
 * does not have to have ALL its texts translated: a missing key falls back to
 * its English counterpart (see i18n/index.ts). So a language becomes usable
 * even while half-translated.
 */
export const LOCALES = [
  "en",
  "tr",
  "id",
  "es",
  "pt",
  "fr",
  "de",
  "ru",
  "ar",
  "zh",
  "ja",
] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "ogt_lang";

export const LOCALE_META: Record<
  Locale,
  { label: string; short: string; /** Right-to-left language */ rtl?: boolean }
> = {
  en: { label: "English", short: "EN" },
  tr: { label: "Türkçe", short: "TR" },
  id: { label: "Bahasa Indonesia", short: "ID" },
  es: { label: "Español", short: "ES" },
  pt: { label: "Português", short: "PT" },
  fr: { label: "Français", short: "FR" },
  de: { label: "Deutsch", short: "DE" },
  ru: { label: "Русский", short: "RU" },
  ar: { label: "العربية", short: "AR", rtl: true },
  zh: { label: "中文", short: "ZH" },
  ja: { label: "日本語", short: "JA" },
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Is it a right-to-left language? The page's `dir` attribute uses this. */
export function isRtl(locale: Locale) {
  return LOCALE_META[locale]?.rtl === true;
}

/** Picks the best language from the Accept-Language header. */
export function matchLocale(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  for (const part of header.split(",")) {
    const tag = part.split(";")[0].trim().toLowerCase();
    const base = tag.split("-")[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}
