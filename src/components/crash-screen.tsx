"use client";

import { LOCALES, DEFAULT_LOCALE, type Locale } from "@/i18n/config";

/**
 * Texts of the error screen.
 *
 * Error boundaries have to be client components; they cannot call the
 * server-side dictionary loader. So the three texts needed live here, and the
 * language is read from the `lang` value on the root tag.
 */
const TEXT: Partial<Record<Locale, { title: string; body: string; retry: string; home: string }>> = {
  en: {
    title: "Something broke here",
    body: "An unexpected error stopped this page. Trying again usually fixes it.",
    retry: "Try again",
    home: "Home",
  },
  tr: {
    title: "Burada bir şey bozuldu",
    body: "Beklenmedik bir hata bu sayfayı durdurdu. Tekrar denemek çoğu zaman yeterli oluyor.",
    retry: "Tekrar dene",
    home: "Ana sayfa",
  },
  id: {
    title: "Ada yang rusak di sini",
    body: "Kesalahan tak terduga menghentikan halaman ini. Coba lagi biasanya cukup.",
    retry: "Coba lagi",
    home: "Beranda",
  },
};

function readLocale(): Locale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  const lang = document.documentElement.lang;
  return (LOCALES as readonly string[]).includes(lang) ? (lang as Locale) : DEFAULT_LOCALE;
}

/**
 * The screen shown on an unexpected error.
 *
 * `digest` is the id of the record in the server log; it is shown because
 * quoting it in a support ticket makes the error easier to find.
 */
export function CrashScreen({ reset, digest }: { reset: () => void; digest?: string }) {
  // A language without a translation sees the English text
  const t = TEXT[readLocale()] ?? TEXT.en!;

  return (
    <div className="gt-sky relative flex min-h-dvh flex-col items-center justify-center px-4 pb-28 text-center">
      <p className="display text-gold-300" aria-hidden>500</p>
      <h1 className="gt-title mt-3 text-2xl">{t.title}</h1>
      <p className="mt-3 max-w-md text-sm text-ink-200">{t.body}</p>

      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="gt-btn">
          {t.retry}
        </button>
        <a href="/" className="gt-btn gt-btn-blue">
          {t.home}
        </a>
      </div>

      {digest && (
        <p className="mt-6 font-mono text-[11px] text-ink-300">
          <span className="opacity-60">ref</span> {digest}
        </p>
      )}
      <div className="gt-ground absolute inset-x-0 bottom-0" aria-hidden />
    </div>
  );
}
