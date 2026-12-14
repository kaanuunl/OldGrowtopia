import { Logo } from "@/components/logo";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { getLocale, getT } from "@/i18n";
import { Icon } from "@/components/icon";
import { DISCORD_INVITE, INSTAGRAM_URL } from "@/lib/social";

/**
 * Frame for the login and register screens. The logo leads back to the public
 * home page; the language switcher sits at the top right.
 *
 * Like the game's own login screen, the dialog sits in a world built like a
 * Dirt block: the grass bar on top, soil behind the dialog.
 *
 * Guests must not see support or chat links here (`scripts/test-smoke.ts`).
 */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);

  return (
    <div className="gt-sky relative flex min-h-dvh flex-col">
      <header className="gt-sitebar">
        <div className="shell flex items-center justify-between gap-3 py-3">
          <Logo height={42} priority href="/" />
          <LocaleSwitcher current={locale} />
        </div>
      </header>

      <main className="relative z-10 flex flex-1 items-start justify-center px-4 pb-10 pt-8 sm:items-center">
        <div className="w-full max-w-md">{children}</div>
      </main>

      <footer className="relative z-10">
        <div className="gt-ground" aria-hidden />
        <div className="bg-night-950 px-4 pb-6 pt-7 text-center">
          <div className="mb-3 flex items-center justify-center gap-2">
            <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer" className="gt-icon-btn" aria-label="Discord" title="Discord">
              <Icon name="discord" size={20} />
            </a>
            <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="gt-icon-btn" aria-label="Instagram" title="Instagram">
              <Icon name="instagram" size={20} />
            </a>
          </div>
          <p className="text-xs text-ink-400">{t.footer.independent}</p>
        </div>
      </footer>
    </div>
  );
}
