import Link from "next/link";
import { gamesLabels } from "@/i18n/games";
import { getCurrentUser } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { getPlan } from "@/lib/plans";
import { getLocale, getT } from "@/i18n";
import { ROLE_META, asRole, isDeveloper, isStaff } from "@/lib/roles";
import { roleColor } from "@/components/role-name";
import { progressIn } from "../../game/levels";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Logo } from "@/components/logo";
import { SideNav } from "@/components/side-nav";
import { ChatRailHost } from "@/components/chat-rail-host";
import { NotificationBell } from "@/components/notification-bell";
import { AccountMenu } from "@/components/account-menu";
import { GtProfile } from "@/components/gt-profile";
import { db } from "@/lib/db";
import { gameView } from "@/lib/game-view";
import { avatarVersion, gameTitles } from "@/lib/game-db";
import { tokenBalance } from "@/lib/tokens";
import { AnnouncementBar } from "@/components/announcement-bar";
import { LiveRefresh } from "@/components/live-refresh";
import { applyLockMoves } from "@/lib/lock-sync";
import { operationLabels } from "@/i18n/operations";
import { opsLabels } from "@/i18n/ops-center";
import { backupLabels } from "@/i18n/backups";
import { censusLabels } from "@/i18n/census";

/**
 * APP FRAME - EVERY page on the site opens inside this.
 *
 * There used to be two separate views: panel pages in this frame with the side
 * menu, while pages such as market, prices, status and FAQ opened in a separate
 * site layout with a top menu. The user landed in a different interface on
 * every transition. Now there is a single frame: the top bar, side menu and
 * profile box are the same on every page.
 */
export async function AppShell({ children }: { children: React.ReactNode }) {
  const [maybeUser, t, locale] = await Promise.all([getCurrentUser(), getT(), getLocale()]);

  /*
    A guest can only see the public pages (terms of use) - the middleware decides
    which ones those are. They get a plain frame: logo and language
    switcher. The menu, balance and profile are for signed-in users only.
  */
  if (!maybeUser) {
    return (
      <div className="min-h-dvh">
        <AnnouncementBar />
        <header className="shell flex items-center justify-between gap-3 py-5">
          <Logo height={42} priority href="/login" />
          <LocaleSwitcher current={locale} />
        </header>
        <main id="main" className="shell max-w-3xl pb-16 pt-4">
          {children}
        </main>
      </div>
    );
  }
  const user = maybeUser;
  const plan = getPlan(user.plan);
  /* Staff use the player features too; their rank shows instead of the plan */
  const staff = isStaff(user.role);
  const staffRole = staff ? ROLE_META[asRole(user.role)] : null;

  // ONE LOCK WALLET: the game's latest backpack changes reach the balance before it is shown (src/lib/lock-sync.ts)
  await applyLockMoves(user.growId).catch(() => 0);
  const wallet =
    (await db.user.findUnique({ where: { id: user.id }, select: { oldTokens: true, tokenQuarters: true, tokenCents: true, worldLocks: true } })) ?? user;

  // The cart and unread notification counts appear as badges in the menu
  const [cartLines, unread, game] = await Promise.all([
    db.cartItem.count({ where: { userId: user.id } }),
    db.notification.count({ where: { userId: user.id, read: false } }),
    /*
      Level and XP come from the GAME.

      The profile box at the top of the panel showed the site's own counter;
      a player at level 5 in the game saw 1 in the panel. The game is the main
      source - this reads from it, and the site row is only a mirror.
    */
    gameView(user),
  ]);

  // Level and XP are computed from the same curve as the game server
  /*
   * `xp` is the experience WITHIN THE CURRENT LEVEL, not the total - the game
   * server resets it on level-up. The level lives in a separate column.
   */
  const progress = progressIn(game.level, game.xp);
  const [titleMap, avatarV] = await Promise.all([gameTitles([user.growId]), avatarVersion(user.growId)]);
  const myTitles = titleMap.get(user.growId.toLowerCase()) ?? 0;
  /*
    The lock balance in the profile is the World Lock wallet: the website balance and the game
    backpack's World/Diamond/Blue Gem Locks are ONE wallet, kept the same within a second in both
    directions (src/lib/lock-sync.ts). A bet in the chance games leaves it at once (the games page
    updates it live), so no separate backpack line is shown any more.
  */

  /*
   * Menu labels.
   *
   * EVERYTHING in the system is here: account pages, the market (prices,
   * market, token shop) and the server (status, connect, chat, support).
   * They used to be scattered across three separate places.
   */
  const navLabels = {
    sectionAccount: t.panel.sectionAccount,
    sectionMarket: t.panel.sectionMarket,
    sectionServer: t.panel.sectionServer,
    sectionAdmin: t.admin.title,

    overview: t.panel.overview,
    worlds: t.panel.worlds,
    inventory: t.panel.inventory,
    social: t.panel.social,
    listings: t.panel.listings,
    cart: t.cart.title,
    notifications: t.dock.notifications,
    activity: t.panel.activity,
    billing: t.panel.billing,
    settings: t.panel.settings,

    prices: t.nav.prices,
    market: t.nav.market,
    store: t.panel.store,
    games: gamesLabels(t.locale).nav,

    status: t.nav.status,
    connect: t.nav.connect,
    chat: t.nav.chat,
    support: t.nav.support,
    faq: t.nav.faq,
    news: t.nav.news,
    discord: "Discord",
    instagram: "Instagram",

    admin: t.admin.title,
    payments: operationLabels(t.locale).payments,
    quests: t.quests.title,
    security: operationLabels(t.locale).security,
    logs: opsLabels(t.locale).logs,
    backups: backupLabels(t.locale).title,
    visits: t.cookies.adminTitle,
    census: censusLabels(t.locale).title,
    critical: operationLabels(t.locale).critical,
  };

  return (
    <div className="min-h-dvh">
      {/* Keyboard users jump past the top bar and the menu */}
      <a
        href="#main"
        className="sr-only z-[70] rounded-lg bg-gold-400 px-4 py-2 font-semibold text-night-950 focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
      >
        {t.common.skipToContent}
      </a>

      {/* The staff announcement - the same text is also broadcast in the game */}
      <AnnouncementBar />

      {/* Top bar - the game's HUD: logo on the left, counters and buttons on the right */}
      <header className="gt-appbar">
        <div className="gt-appbar-row flex h-14 items-center justify-between gap-2 px-3 sm:px-4 xl:px-5">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <Logo height={40} priority />
            {/* Beta badge, small next to the logo; hidden below 384px to free up space */}
            <span className="gt-beta gt-beta-sm hidden self-start xs:inline-flex">{t.common.beta}</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* The OldToken balance is in the profile box, not repeated here */}
            {/* Cart (everyone, staff too) */}
            <Link href="/panel/cart" className="gt-icon-btn" aria-label={t.cart.title} title={t.cart.title}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/nav/cart.png" alt="" width={24} height={24} draggable={false} className="select-none [image-rendering:pixelated]" />
              {cartLines > 0 && <span className="gt-badge">{cartLines}</span>}
            </Link>

            {/* Notifications */}
            <NotificationBell
              labels={{
                notifications: t.dock.notifications,
                empty: t.dock.noNotifications,
                markAllRead: t.dock.markAllRead,
              }}
            />

            <div className="hidden lg:block">
              <LocaleSwitcher current={locale} />
            </div>

            {/* Plan, settings and logout sit under the account name */}
            <AccountMenu
              growId={user.growId}
              namePrefix={ROLE_META[asRole(user.role)].prefix}
              nameColor={roleColor(user.role)}
              planName={staffRole ? staffRole.label : plan.name}
              planColor={staffRole ? (user.role === "FOUNDER" ? "var(--color-ink-100)" : staffRole.hex) : plan.color}
              level={game.level}
              logout={logoutAction}
              labels={{
                billing: t.panel.billing,
                settings: t.panel.settings,
                support: t.nav.support,
                logout: t.common.logout,
                level: t.common.level,
              }}
            />
          </div>
        </div>

        {/* Phone navigation: one scrolling strip of tabs */}
        <div className="border-t border-[color:var(--color-line)] lg:hidden">
          <div className="mx-auto max-w-[1800px] px-4 py-1.5 sm:px-6">
            <SideNav
              labels={navLabels}
              isStaff={staff}
              isDeveloper={isDeveloper(user.role)}
              cartLines={cartLines}
              unread={unread}
              orientation="horizontal"
            />
          </div>
        </div>
      </header>

      {/* Wide screens use their width: the menu sits at the left edge, the page takes the rest (up to 1800 px) */}
      <div className="flex gap-6 px-3 pb-20 pt-4 sm:px-4 sm:pt-5 xl:gap-8 xl:px-5">
        {/* Side menu - scrolls on its own when it is taller than the screen */}
        <aside className="gt-side hidden w-60 shrink-0 lg:block">
          <div className="sticky top-[4.5rem] max-h-[calc(100dvh-5.5rem)] space-y-3 overflow-y-auto overscroll-contain pb-2 [scrollbar-width:thin]">
            {/*
              The profile box at the top left of the game.

              The previous version was a generic card and its XP bar divided by 1000;
              yet the level curve is the same as the game server's and asks for a
              different XP at every level. Now the real progress is shown.
            */}
            <GtProfile
              growId={user.growId}
              role={user.role}
              level={progress.level}
              xpInto={progress.into}
              xpNeeded={progress.needed}
              planName={plan.name}
              planColor={plan.color}
              oldTokens={tokenBalance(wallet)}
              gems={game.gems}
              gemsLabel={t.currency.gems}
              worldLocks={wallet.worldLocks}
              bagLocks={null}
              bagLabel={gamesLabels(t.locale).bagLine}
              bagHint={gamesLabels(t.locale).bagHint}
              levelLabel={t.panel.level}
              nextLabel={t.panel.nextLevel}
              lockHint={t.panel.lockCycleHint}
              titles={myTitles}
              avatarVersion={avatarV}
              staffRole={staffRole ? { label: staffRole.label, className: staffRole.className } : undefined}
            />

            <SideNav
              labels={navLabels}
              isStaff={staff}
              isDeveloper={isDeveloper(user.role)}
              cartLines={cartLines}
              unread={unread}
            />

          </div>
        </aside>

        <main id="main" className="min-w-0 max-w-[1560px] flex-1 scroll-mt-32">
          {children}
        </main>
      </div>

      {/* Chat and notifications stay next to it in the panel too */}
      <ChatRailHost />
      {/* Game data on every page (profile, locks, OldToken, backpack) follows the game within seconds */}
      <LiveRefresh everyMs={4000} />
    </div>
  );
}
