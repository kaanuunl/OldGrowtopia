import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getLocale, getT } from "@/i18n";
import { Logo } from "@/components/logo";
import { MobileNav } from "@/components/mobile-nav";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { GameText } from "@/components/game-text";
import { ROLE_META, asRole } from "@/lib/roles";

/**
 * Top bar of the public home page.
 *
 * Translucent (`.gt-sitebar`): at the top of the page the hero's sky shows
 * through it, like the game's title screen; once content scrolls under it,
 * it blurs. Links are quiet; the only coloured control is the small green
 * "Create GrowID" (or the panel button for a signed-in visitor).
 */
export async function SiteHeader() {
  const [user, t, locale] = await Promise.all([getCurrentUser(), getT(), getLocale()]);
  // The GrowID as everywhere else: the staff "@" first, in the game's name font
  const shownId = user ? `${ROLE_META[asRole(user.role)].prefix}${user.growId}` : undefined;

  const links = [
    { href: "/items", label: t.nav.prices },
    { href: "/market", label: t.nav.market },
    { href: "/connect", label: t.nav.connect },
    { href: "/pricing", label: t.nav.plans },
    { href: "/support", label: t.nav.support },
  ];

  return (
    <header className="gt-sitebar">
      <div className="shell topbar">
        <div className="flex min-w-0 items-center gap-2.5">
          <Logo height={42} priority href="/" />
          <span className="gt-beta gt-beta-sm self-start">{t.common.beta}</span>
        </div>

        <nav className="hidden items-center gap-7 lg:flex" aria-label={t.nav.panel}>
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="topnav-link">
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {/* The language switcher: a guest needs it as much as a member */}
          <div className="hidden sm:block">
            <LocaleSwitcher current={locale} />
          </div>

          {user ? (
            <Link href="/panel" className="gt-btn gt-btn-sm hidden sm:inline-flex">
              <GameText text={shownId ?? ""} />
            </Link>
          ) : (
            <>
              <Link href="/login" className="gt-text-btn hidden text-sm sm:inline-flex">
                {t.common.login}
              </Link>
              <Link href="/register" className="gt-btn gt-btn-sm hidden sm:inline-flex">
                {t.common.register}
              </Link>
            </>
          )}

          <MobileNav
            links={links}
            authed={Boolean(user)}
            growId={shownId}
            locale={locale}
            labels={{
              openMenu: t.nav.openMenu,
              login: t.common.login,
              register: t.common.register,
              panel: t.nav.panel,
            }}
          />
        </div>
      </div>
    </header>
  );
}
