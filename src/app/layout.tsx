import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { getLocale, getT } from "@/i18n";
import { isRtl } from "@/i18n/config";
import { WorldBackdrop } from "@/components/world-backdrop";
import { DevtoolsGuard } from "@/components/devtools-guard";
import { CookieConsent } from "@/components/cookie-consent";
import "./globals.css";

/**
 * Fonts.
 *
 * Geist: narrow, neutral, tabular numerals - body text and tables. The mono
 * variant is loaded too so the digits line up in price tables.
 *
 * Fredoka: the round, chunky display face for headings, buttons and big
 * numbers - it echoes the bubble letters of the OldGrowtopia logo. The file
 * is a 32 KB subset (Latin, Turkish and the other Latin-script locales,
 * weights 500-700); other scripts fall back to Geist.
 *
 * Bundled fonts keep builds independent of Google connectivity and remain
 * served from our own origin under the `font-src 'self'` policy.
 */
const geistSans = localFont({
  src: "./fonts/Geist.ttf",
  weight: "100 900",
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/GeistMono.ttf",
  weight: "100 900",
  variable: "--font-geist-mono",
  display: "swap",
});

const fredoka = localFont({
  src: "./fonts/Fredoka.woff2",
  weight: "500 700",
  variable: "--font-fredoka",
  display: "swap",
});

/** The browser chrome on phones takes the colour of the grass top bar. */
export const viewport: Viewport = {
  themeColor: "#3f8023",
  colorScheme: "dark",
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? "https://oldgrowtopia.com"),
  title: {
    default: "OldGrowtopia - Growtopia Item Prices and Player Panel",
    template: "%s | OldGrowtopia",
  },
  description:
    "OldGrowtopia is a community server that keeps the old Growtopia feeling alive. Sign in with your GrowID, track item prices in WL / DL / BGL and manage your worlds.",
  keywords: [
    "growtopia",
    "growtopia prices",
    "growtopia item price",
    "world lock",
    "diamond lock",
    "growid",
    "oldgrowtopia",
    "oldtoken",
  ],
  openGraph: {
    title: "OldGrowtopia",
    description: "The old Growtopia feeling with a modern panel. Sign in with your GrowID and follow the market.",
    type: "website",
    images: [{ url: "/brand/og.png?v=2", width: 1200, height: 630, alt: "OldGrowtopia" }], // @note ?v=: Cloudflare keeps /brand files for a year - a new picture needs a new address
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /**
   * The page language must reflect the real choice.
   *
   * With a hard-coded "tr", screen readers pronounced the text of users viewing
   * the site in English or Indonesian with Turkish pronunciation, and search
   * engines indexed the page under the wrong language.
   */
  const [locale, t] = await Promise.all([getLocale(), getT()]);

  /*
   * The font variables sit on <html>, not <body>.
   *
   * Tailwind writes the theme (`--font-sans: var(--font-geist-sans), ...`) on
   * :root. A custom property is resolved on the element that declares it, so
   * with the variables on <body> the :root value referenced nothing, turned
   * invalid, and every page silently fell back to the system font.
   */
  return (
    // Arabic is written right to left; without `dir` the whole layout looks mirrored
    <html
      lang={locale}
      dir={isRtl(locale) ? "rtl" : "ltr"}
      className={`${geistSans.variable} ${geistMono.variable} ${fredoka.variable}`}
    >
      <body>
        <WorldBackdrop />
        {children}
        <DevtoolsGuard />
        <CookieConsent
          labels={{ title: t.cookies.bannerTitle, body: t.cookies.bannerBody, acceptAll: t.cookies.acceptAll, necessaryOnly: t.cookies.necessaryOnly, policy: t.cookies.policy }}
        />
      </body>
    </html>
  );
}
