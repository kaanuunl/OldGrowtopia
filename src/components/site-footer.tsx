import { BrandIcon } from "@/components/brand-icon";
import Link from "next/link";
import { getT } from "@/i18n";
import { Logo } from "@/components/logo";
import { CookieSettingsButton } from "@/components/cookie-consent";
import { DISCORD_INVITE, INSTAGRAM_URL } from "@/lib/social";

/** `online`: the game server's live state (the home page passes it in). */
export async function SiteFooter({ online }: { online: boolean }) {
  const t = await getT();

  const columns = [
    {
      title: t.footer.product,
      links: [
        { href: "/items", label: t.footer.itemPrices },
        { href: "/market", label: t.nav.market },
        { href: "/pricing", label: t.nav.plans },
        { href: "/panel", label: t.footer.playerPanel },
      ],
    },
    {
      title: t.footer.server,
      links: [
        { href: "/connect", label: t.footer.howToConnect },
        { href: "/status", label: t.nav.status },
        { href: "/faq", label: t.nav.faq },
        { href: "/support", label: t.nav.support },
        { href: "/register", label: t.common.register },
      ],
    },
    {
      title: t.footer.legal,
      links: [
        { href: "/pricing", label: t.footer.tokenBilling },
        { href: "/terms", label: t.footer.terms },
        { href: "/terms#privacy", label: t.footer.privacy },
      ],
    },
  ];

  return (
    <footer className="mt-24 border-t border-[color:var(--color-rim)] bg-[#170f09]">
      <div className="shell py-12">
        <div className="grid gap-10 md:grid-cols-[1.2fr_2fr]">
          <div>
            <Logo height={40} href="/" />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-ink-400">{t.footer.about}</p>
            <div className="mt-5 flex items-center gap-2">
              <i className={`live-dot ${online ? "live-dot-pulse" : "opacity-40 grayscale"}`} />
              <span className="text-sm font-semibold text-ink-300">{online ? t.footer.online : t.footer.offline}</span>
            </div>
            {/* The community: the Discord server (a permanent invite) and Instagram */}
            <div className="mt-5 flex items-center gap-2">
              <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer" className="gt-icon-btn" aria-label="Discord" title="Discord">
                <BrandIcon brand="discord" size={20} />
              </a>
              <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="gt-icon-btn" aria-label="Instagram" title="Instagram">
                <BrandIcon brand="instagram" size={20} />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {columns.map((col) => (
              <div key={col.title}>
                <h3 className="text-sm text-ink-200">{col.title}</h3>
                <ul className="mt-3 space-y-0.5">
                  {col.links.map((l) => (
                    <li key={`${col.title}-${l.label}`}>
                      <Link
                        href={l.href}
                        className="inline-flex min-h-9 items-center text-sm text-ink-400 transition-colors hover:text-grass-400"
                      >
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-2 border-t border-[color:var(--color-line)] pt-6 text-xs text-ink-500 sm:flex-row sm:items-center">
          <p>
            &copy; {new Date().getFullYear()} OldGrowtopia. {t.footer.rights}
          </p>
          <p className="flex items-center gap-4">
            <CookieSettingsButton label={t.cookies.settings} className="transition-colors hover:text-grass-400" />
            <span>oldgrowtopia.com</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
