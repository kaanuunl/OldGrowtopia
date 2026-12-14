"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TokenIcon } from "@/components/logo";
import { Icon, type IconName } from "@/components/icon";
import { BrandIcon } from "@/components/brand-icon";
import { DISCORD_INVITE, INSTAGRAM_URL } from "@/lib/social";
import { OLDDICE_PUBLIC } from "@/lib/features";

/**
 * Side menu - EVERYTHING in the system.
 *
 * The previous menu listed only the panel pages; item prices, the in-game
 * market, server status and the connection guide lived elsewhere, and users
 * had to look at the top bar or the footer to find them. Now there is a
 * single list, divided into sections:
 *
 *   Account    - everything personal
 *   Market     - prices, market, token shop
 *   Server     - status, connection, FAQ
 *
 * Pages that are ALREADY in the top bar or the bottom-right corner are not
 * repeated here: cart and notifications are in the top bar, support and chat
 * at the bottom right.
 *   Staff      - staff see only this and Server: their overview, the staff
 *                tools, prices and settings (player pages are not theirs)
 */

export type SideNavLabels = Record<
  | "sectionAccount"
  | "sectionMarket"
  | "sectionServer"
  | "sectionAdmin"
  | "overview"
  | "worlds"
  | "listings"
  | "cart"
  | "billing"
  | "activity"
  | "notifications"
  | "settings"
  | "prices"
  | "market"
  | "store"
  | "games"
  | "inventory"
  | "social"
  | "status"
  | "connect"
  | "chat"
  | "support"
  | "faq"
  | "news"
  | "discord"
  | "instagram"
  | "admin"
  | "payments"
  | "quests"
  | "security"
  | "critical"
  | "logs"
  | "backups"
  | "visits"
  | "census",
  string
>;

type Item = {
  key: keyof SideNavLabels;
  href: string;
  icon?: IconName;
  /** A Growtopia item's sprite instead of the line icon (public/nav, scripts/extract-nav-icons.py). */
  sprite?: string;
  /** The real Discord / Instagram logo. */
  logo?: "discord" | "instagram";
  /** The OldToken coin instead of an icon. */
  brand?: boolean;
  /** Counter badge (cart row, unread notifications). */
  badge?: number;
  /** Another site (Discord, Instagram): opens in a new tab. */
  external?: boolean;
};

type Section = { title: keyof SideNavLabels; items: Item[] };

function sections(counts: { cart: number; unread: number }, isStaff: boolean, isDeveloper: boolean): Section[] {
  /* The server status itself is the box under the menu (its details link opens /status), so it is not listed again */
  const server: Section = {
    title: "sectionServer",
    items: [
      { key: "connect", href: "/connect", icon: "door", sprite: "connect" },
      { key: "news", href: "/news", icon: "bell", sprite: "news" },
      { key: "faq", href: "/faq", icon: "question", sprite: "faq" },
      { key: "discord", href: DISCORD_INVITE, logo: "discord", external: true },
      { key: "instagram", href: INSTAGRAM_URL, logo: "instagram", external: true },
    ],
  };

  /* The player pages (everyone, staff too); the overview row is the staff overview's for staff */
  const account: Section = {
    title: "sectionAccount",
    items: [
      ...(isStaff ? [] : [{ key: "overview" as const, href: "/panel", icon: "target" as const, sprite: "overview" }]),
      { key: "worlds", href: "/panel/worlds", icon: "lock", sprite: "worlds" },
      { key: "inventory", href: "/panel/inventory", icon: "pack", sprite: "inventory" },
      { key: "social", href: "/panel/social", icon: "users", sprite: "social" },
      { key: "listings", href: "/panel/market", icon: "tag", sprite: "listings" },
      { key: "activity", href: "/panel/activity", icon: "clock", sprite: "activity" },
      { key: "quests", href: "/panel/quests", icon: "rocket", sprite: "quests" },
      { key: "billing", href: "/panel/plan", icon: "star", sprite: "billing" },
      { key: "settings", href: "/panel/settings", icon: "gear", sprite: "settings" },
    ],
  };
  const market: Section = {
    title: "sectionMarket",
    items: [
      { key: "prices", href: "/items", icon: "chart", sprite: "prices" },
      { key: "market", href: "/market", icon: "sign", sprite: "market" },
      { key: "store", href: "/panel/store", brand: true },
      ...(OLDDICE_PUBLIC ? [{ key: "games" as const, href: "/panel/games", icon: "bolt" as const, sprite: "games" }] : []),
    ],
  };

  /*
    Staff: their overview (/panel) and the staff tools first, then every
    player feature like any other account (src/middleware.ts closes none).
  */
  if (isStaff) {
    return [
      {
        title: "sectionAdmin",
        items: [
          { key: "overview", href: "/panel", icon: "target", sprite: "overview" },
          { key: "security", href: "/panel/admin/security", icon: "shield", sprite: "security" },
          { key: "critical", href: "/panel/admin/audit", icon: "clock", sprite: "critical" },
          { key: "census", href: "/panel/admin/census", icon: "chart", sprite: "i-chart" },
          ...(isDeveloper ? [
            { key: "payments" as const, href: "/panel/admin/payments", icon: "gem" as const, sprite: "payments" },
            { key: "logs" as const, href: "/panel/admin/logs", icon: "clock" as const, sprite: "logs" },
            { key: "backups" as const, href: "/panel/admin/backups", icon: "refresh" as const, sprite: "backups" },
            { key: "visits" as const, href: "/panel/admin/visits", icon: "chart" as const, sprite: "visits" },
          ] : []),
        ],
      },
      account,
      market,
      server,
    ];
  }

  return [account, market, server];
}

function Glyph({ item, size }: { item: Item; size: number }) {
  if (item.brand) return <TokenIcon size={size} />;
  if (item.logo) return <BrandIcon brand={item.logo} size={size} />;
  // eslint-disable-next-line @next/next/no-img-element
  if (item.sprite) return <img src={`/nav/${item.sprite}.png`} alt="" width={size} height={size} draggable={false} className="shrink-0 select-none [image-rendering:pixelated]" />;
  return item.icon ? <Icon name={item.icon} size={size} /> : null;
}

export function SideNav({
  labels,
  isStaff = false,
  isDeveloper = false,
  cartLines = 0,
  unread = 0,
  orientation = "vertical",
}: {
  labels: SideNavLabels;
  isStaff?: boolean;
  isDeveloper?: boolean;
  cartLines?: number;
  unread?: number;
  orientation?: "vertical" | "horizontal";
}) {
  const pathname = usePathname();
  const groups = sections({ cart: cartLines, unread }, isStaff, isDeveloper);

  /**
   * Active row.
   *
   * Exact equality is not enough: on sub-pages like `/panel/worlds/abc` the
   * parent row must stay highlighted too. Because `/panel` is a prefix of
   * everything, exact equality is required for it.
   */
  const isActive = (href: string) =>
    href === "/panel" ? pathname === "/panel" : pathname === href || pathname.startsWith(`${href}/`);

  if (orientation === "horizontal") {
    const flat = groups.flatMap((g) => g.items);
    return (
      <nav className="scroll-x -mx-1 flex gap-1 px-1">
        {flat.map((item) =>
          item.external ? (
            <a key={item.key} href={item.href} target="_blank" rel="noopener noreferrer" className="gt-tab">
              <Glyph item={item} size={16} />
              {labels[item.key]}
            </a>
          ) : (
            <Link
              key={item.key}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className="gt-tab"
            >
              <Glyph item={item} size={16} />
              {labels[item.key]}
              {item.badge ? <span className="gt-badge">{item.badge}</span> : null}
            </Link>
          ),
        )}
      </nav>
    );
  }

  return (
    <nav className="space-y-5">
      {groups.map((group) => (
        <div key={group.title}>
          <p className="section-kicker mb-1.5 px-3">
            {labels[group.title]}
          </p>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              if (item.external)
                return (
                  <a key={item.key} href={item.href} target="_blank" rel="noopener noreferrer" className="gt-nav-link">
                    <span className="grid h-5 w-5 shrink-0 place-items-center">
                      <Glyph item={item} size={18} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{labels[item.key]}</span>
                    <Icon name="external" size={13} className="opacity-60" />
                  </a>
                );
              const active = isActive(item.href);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className="gt-nav-link"
                >
                  <span className="grid h-5 w-5 shrink-0 place-items-center">
                    <Glyph item={item} size={18} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{labels[item.key]}</span>
                  {item.badge ? (
                    <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#d63a30] px-1 font-display text-[11px] font-bold text-white">
                      {item.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
