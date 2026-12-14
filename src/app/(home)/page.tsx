import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { num } from "@/lib/format";
import { landingStats } from "@/lib/landing-stats";
import { gameEvents } from "@/lib/game-db";
import { gazetteBanner, liveEvents } from "@/lib/game-events";
import { UPDATES, noteFor } from "@/lib/updates";
import { DISCORD_INVITE } from "@/lib/social";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { Icon } from "@/components/icon";
import { GtText } from "@/components/gt-text";
import { HomeFx } from "@/components/home-fx";
import { homeExtraLabels } from "@/i18n/home-extra";

/**
 * The public home page: the way in for new players.
 *
 * A dig through a Growtopia world, top to bottom. The hero is the sky of a
 * fresh world in full colour - sun rays, drifting clouds, purple hills, the
 * logo floating among the game's most wanted items (they follow the mouse a
 * little, components/home-fx.tsx) and gems rising off the grass. Under the
 * grass the page turns to soil: the event running now with the same banner
 * as the in-game gazette, live numbers that count up, the item strip, what
 * the server has, how to start on each device, the community and the
 * questions; the bottom is a cave with the last call to play.
 *
 * Every number is real (lib/landing-stats.ts); motion stops for reduced
 * motion (globals.css "Home page").
 */

/** Items floating round the logo: [item id, left %, top %, size px, depth (parallax), delay s] */
const SCENE: [number, number, number, number, number, number][] = [
  [242, 2, 8, 64, 1.6, 0], [1796, 84, 4, 58, 1.2, -1.4], [7188, 90, 58, 62, 1.8, -2.2], [1784, -4, 54, 78, 2.2, -0.8],
  [1458, 46, -6, 46, 0.8, -2.8], [1486, 14, 84, 50, 1.4, -1.9], [1836, 72, 84, 54, 1.9, -0.4],
];
const SPARKLES: [number, number, number][] = [[24, 30, 0], [76, 24, -0.8], [62, 70, -1.6], [10, 46, -1.1], [90, 40, -2], [36, 78, -0.4]];
/** Gems rising off the grass: [left %, size px, duration s, delay s] */
const GEMS: [number, number, number, number][] = [[6, 28, 7, 0], [18, 22, 9, -3], [31, 30, 8, -5], [47, 24, 10, -1], [58, 32, 7.5, -6], [71, 22, 9.5, -2], [83, 28, 8.5, -4], [94, 22, 11, -7]];
/** Clouds: [top %, scale, duration s, delay s, opacity] */
const CLOUDS: [number, number, number, number, number][] = [[8, 1.1, 80, -10, 0.95], [22, 0.7, 110, -60, 0.8], [40, 0.9, 95, -30, 0.7], [14, 0.55, 130, -95, 0.65], [52, 0.6, 120, -80, 0.55]];
/** The showcase strips: wings, hands, tools, locks and rare drops everyone knows */
const SHOWCASE = [1784, 1460, 362, 156, 9760, 8286, 8302, 1674, 5480, 900, 1378, 1204];
const SHOWCASE_2 = [1836, 4956, 1438, 1738, 1458, 242, 1796, 7188, 1486, 2978, 1680, 718];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: { absolute: `OldGrowtopia - ${t.home.metaTitle}` }, description: t.home.lead };
}

export default async function HomePage() {
  const [t, user, stats, ev] = await Promise.all([getT(), getCurrentUser(), landingStats(), gameEvents().catch(() => null)]);
  const h = t.home;
  const x = homeExtraLabels(t.locale);
  const events = liveEvents(ev?.live ?? "");
  const event = events[0] ?? null;
  const latest = UPDATES[0] ? noteFor(UPDATES[0], t.locale) : null;

  const features: { sprite: string; title: string; body: string; glow: string }[] = [
    { sprite: "/items/id/242.png", title: h.fWorlds, body: h.fWorldsBody, glow: "#ffd04a" },
    { sprite: "/nav/i-mobile.png", title: h.fPhone, body: h.fPhoneBody, glow: "#62d5ff" },
    { sprite: "/items/id/2978.png", title: h.fVending, body: h.fVendingBody, glow: "#86d94f" },
    { sprite: "/nav/market.png", title: h.fMarket, body: h.fMarketBody, glow: "#ff8a7a" },
    { sprite: "/brand/oldtoken-v2-64.png", title: h.fToken, body: h.fTokenBody, glow: "#c4a8ff" },
    { sprite: "/nav/i-shield.png", title: h.fFair, body: h.fFairBody, glow: "#9fd6ff" },
  ];
  const steps = [
    { sprite: "/items/id/6.png", title: h.step1, body: h.step1Body },
    { sprite: "/nav/connect.png", title: h.step2, body: h.step2Body },
    { sprite: "/items/id/242.png", title: h.step3, body: h.step3Body },
  ];
  const devices: { icon: "apple" | "android" | "windows" | "desktop"; label: string }[] = [
    { icon: "apple", label: "iPhone / iPad" },
    { icon: "android", label: "Android" },
    { icon: "windows", label: "Windows" },
    { icon: "desktop", label: "Mac" },
  ];
  const faq = [
    { q: h.faq1Q, a: h.faq1A },
    { q: h.faq2Q, a: h.faq2A },
    { q: h.faq3Q, a: h.faq3A },
    { q: h.faq4Q, a: h.faq4A },
  ];
  const numbers = [
    { label: h.statPlayers, value: stats.online ? stats.players : null, sprite: "/items/id/1486.png", live: true },
    { label: h.statGrowIds, value: stats.growIds, sprite: "/items/id/6.png" },
    { label: h.statWorlds, value: stats.worlds, sprite: "/items/id/242.png" },
    { label: h.statItems, value: stats.items, sprite: "/items/id/2.png" },
  ];

  return (
    <div className="relative flex min-h-dvh flex-col">
      <SiteHeader />

      <main className="relative z-10 flex-1">
        {/* ============ THE SKY ============ */}
        <section className="hx-hero gt-under-bar">
          <div className="hx-sky" aria-hidden>
            <div className="hx-sun">
              <span className="hx-sun-rays" />
              <span className="hx-sun-disc" />
            </div>
            {CLOUDS.map(([top, scale, dur, delay, op], i) => (
              <svg key={i} className="hx-cloud" viewBox="-50 -40 100 60" style={{ top: `${top}%`, scale: String(scale), opacity: op, animationDuration: `${dur}s`, animationDelay: `${delay}s` }}>
                <rect x="-46" y="-6" width="92" height="22" rx="11" />
                <circle cx="-20" cy="-6" r="17" />
                <circle cx="8" cy="-14" r="22" />
                <circle cx="32" cy="-2" r="14" />
              </svg>
            ))}
            <svg className="hx-hills hx-hills-far" viewBox="0 0 1440 260" preserveAspectRatio="none">
              <path d="M0 150 Q120 60 250 120 T520 100 T800 110 T1080 90 T1440 120 L1440 260 L0 260 Z" />
            </svg>
            <svg className="hx-hills hx-hills-mid" viewBox="0 0 1440 260" preserveAspectRatio="none">
              <path d="M0 190 Q160 120 330 175 T680 160 T1020 170 T1440 150 L1440 260 L0 260 Z" />
            </svg>
            <svg className="hx-hills hx-hills-near" viewBox="0 0 1440 260" preserveAspectRatio="none">
              <path d="M0 230 Q200 185 420 222 T860 210 T1240 220 T1440 205 L1440 260 L0 260 Z" />
            </svg>
            {GEMS.map(([left, size, dur, delay], i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src="/currency/gems-purple.png" alt="" width={size} height={size} className="hx-gem" style={{ left: `${left}%`, animationDuration: `${dur}s`, animationDelay: `${delay}s` }} />
            ))}
          </div>

          <div className="shell hx-hero-grid">
            <div className="hx-copy">
              {event ? (
                <Link href="/news" className="hx-pill hx-pill-event home-enter">
                  <span className="hx-pill-dot" />
                  <span>{x.eventLive}: <b>{event.name}</b></span>
                  <Icon name="arrowRight" size={14} />
                </Link>
              ) : (
                <span className="hx-pill home-enter">
                  <i className={`live-dot ${stats.online ? "live-dot-pulse" : "opacity-40 grayscale"}`} />
                  <span>{stats.online ? h.serverOnline : h.serverOffline}</span>
                </span>
              )}

              <h1 className="hx-title home-enter">
                {h.title} <span className="hx-title-accent">{h.titleAccent}</span>
              </h1>
              <p className="hx-lead home-enter home-enter-2">{h.lead}</p>

              <div className="hx-ctas home-enter home-enter-2">
                {user ? (
                  <Link href="/panel" className="gt-btn gt-btn-lg hx-shine">
                    <Icon name="door" size={18} />
                    {h.ctaPanel}
                  </Link>
                ) : (
                  <Link href="/register" className="gt-btn gt-btn-lg hx-shine hx-cta-main">
                    <Icon name="rocket" size={18} />
                    {x.ctaPlay}
                  </Link>
                )}
                <Link href="/connect" className="gt-btn gt-btn-lg hx-btn-sky">
                  <Icon name="mobile" size={18} />
                  {x.ctaHow}
                </Link>
                {!user && (
                  <Link href="/login" className="hx-login">
                    {h.ctaLogin}
                  </Link>
                )}
              </div>

              <p className="hx-kicker home-enter home-enter-3">{x.heroKicker}</p>

              <div className="hx-mini home-enter home-enter-3">
                <span className="hx-mini-stat">
                  <i className={`live-dot ${stats.online ? "live-dot-pulse" : "opacity-40 grayscale"}`} />
                  <b data-count={stats.online ? stats.players : undefined}>{stats.online ? num(stats.players) : "-"}</b> {h.statPlayers}
                </span>
                <span className="hx-mini-stat">
                  <b data-count={stats.growIds}>{num(stats.growIds)}</b> {h.statGrowIds}
                </span>
              </div>
            </div>

            {/* The logo among the items; deeper layers move further with the mouse */}
            <div className="hx-stage home-enter home-enter-3" aria-hidden>
              <div className="hx-stage-rays" />
              <div className="hx-stage-glow" />
              {SCENE.map(([id, left, top, size, depth, delay]) => (
                <span key={id} className="hx-float-wrap" style={{ left: `${left}%`, top: `${top}%`, ["--d" as string]: depth }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/items/id/${id}.png`} alt="" width={size} height={size} className="hx-float" style={{ animationDelay: `${delay}s` }} />
                </span>
              ))}
              <div className="hx-logo-wrap">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/logo-640.png" alt={x.sceneAlt} width={640} height={275} className="hx-logo select-none" draggable={false} />
              </div>
              {SPARKLES.map(([left, top, delay], i) => (
                <span key={i} className="home-sparkle" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${delay}s` }} />
              ))}
            </div>
          </div>

          <a href="#event" className="hx-dig" aria-label={x.scrollHint}>
            <span>{x.scrollHint}</span>
            <Icon name="chevronDown" size={18} />
          </a>
          <div className="gt-ground hx-ground" aria-hidden />
        </section>

        {/* ============ UNDER THE GRASS ============ */}

        {/* The event running now: the in-game gazette's own banner */}
        <section id="event" className="shell home-reveal mt-14 scroll-mt-24">
          <div className={`hx-event ${event ? "hx-event-live" : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={gazetteBanner(event?.key)} alt={event ? event.name : "OldGrowtopia"} width={985} height={256} className="hx-event-banner" />
            <div className="hx-event-copy">
              {event ? (
                <>
                  <span className="hx-live"><span className="hx-pill-dot" />{x.eventLive}</span>
                  <h2 className="gt-title text-2xl sm:text-3xl">{event.name}</h2>
                  <p className="hx-event-greet"><GtText text={event.greeting} /></p>
                  {event.brings && <p className="text-sm leading-relaxed text-ink-300">{event.brings}</p>}
                </>
              ) : (
                <>
                  <h2 className="gt-title text-2xl sm:text-3xl">{x.noEventTitle}</h2>
                  <p className="text-sm leading-relaxed text-ink-300">{latest?.title ?? x.noEventBody}</p>
                </>
              )}
              <Link href="/news" className="gt-btn gt-btn-sm mt-1 self-start">
                <Icon name="book" size={14} />
                {x.eventCta}
              </Link>
            </div>
          </div>
        </section>

        {/* Live numbers */}
        <section className="shell home-reveal mt-16">
          <h2 className="gt-title text-2xl sm:text-3xl">{x.statsTitle}</h2>
          <p className="mt-1 text-sm text-ink-300">{x.statsBody}</p>
          <dl className="hx-stats mt-6">
            {numbers.map((n) => (
              <div key={n.label} className="hx-stat">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={n.sprite} alt="" width={40} height={40} className="hx-stat-icon" />
                <dd className="hx-stat-value" data-count={n.value ?? undefined}>{n.value === null ? "-" : num(n.value)}</dd>
                <dt className="hx-stat-label">
                  {n.live && <i className={`live-dot ${stats.online ? "live-dot-pulse" : "opacity-40 grayscale"}`} />}
                  {n.label}
                </dt>
              </div>
            ))}
          </dl>
        </section>

        {/* The items everyone is hunting: two strips going opposite ways (they stop under the pointer) */}
        <section className="home-reveal mt-16" aria-label={x.showcaseTitle}>
          <div className="shell">
            <h2 className="gt-title text-2xl sm:text-3xl">{x.showcaseTitle}</h2>
            <p className="mt-1 text-sm text-ink-300">{x.showcaseBody}</p>
          </div>
          {[SHOWCASE, SHOWCASE_2].map((row, r) => (
            <div key={r} className={`home-marquee hx-marquee mt-5 ${r ? "hx-marquee-back" : ""}`}>
              <div className="home-marquee-track">
                {[...row, ...row].map((id, i) => (
                  <span key={i} className="home-slot hx-slot" aria-hidden={i >= row.length}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/items/id/${id}.png`} alt="" width={48} height={48} loading="lazy" />
                  </span>
                ))}
              </div>
            </div>
          ))}
        </section>

        {/* What the server has */}
        <section id="features" className="shell home-reveal mt-20 scroll-mt-24">
          <h2 className="gt-title max-w-2xl text-2xl sm:text-3xl">{h.featuresTitle}</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <article key={f.title} className="hx-card gt-panel" style={{ ["--glow" as string]: f.glow }}>
                <span className="hx-card-icon">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.sprite} alt="" width={44} height={44} />
                </span>
                <h3 className="mt-4 text-lg text-ink-100">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-300">{f.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* How to start: numbered steps and the devices */}
        <section id="how" className="shell home-reveal mt-20 scroll-mt-24">
          <h2 className="gt-title text-2xl sm:text-3xl">{h.stepsTitle}</h2>
          <ol className="hx-steps mt-8">
            {steps.map((s, i) => (
              <li key={s.title} className="hx-step gt-panel">
                <span className="hx-step-num" aria-hidden>{i + 1}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.sprite} alt="" width={40} height={40} className="hx-step-icon" />
                <h3 className="mt-3 text-lg text-ink-100">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-300">{s.body}</p>
              </li>
            ))}
          </ol>
          <div className="hx-devices mt-6">
            <div className="min-w-0">
              <h3 className="text-lg text-ink-100">{x.devicesTitle}</h3>
              <p className="mt-1 text-sm text-ink-300">{x.devicesBody}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {devices.map((d) => (
                <Link key={d.icon} href="/connect" className="hx-device">
                  <Icon name={d.icon} size={18} />
                  {d.label}
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* The community */}
        <section className="shell home-reveal mt-20">
          <div className="hx-community">
            <div className="hx-community-art" aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/discord-icon.png?v=4" alt="" width={120} height={120} className="hx-community-icon" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="gt-title text-2xl sm:text-3xl">{x.communityTitle}</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-200">{x.communityBody}</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer" className="gt-btn hx-discord">
                  <Icon name="discord" size={18} />
                  {x.discordCta}
                </a>
                <Link href="/items" className="gt-btn gt-btn-blue">
                  <Icon name="chart" size={18} />
                  {x.marketCta}
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Questions - a plain list, no boxes */}
        <section id="faq" className="shell home-reveal mt-20 scroll-mt-24">
          <h2 className="gt-title text-2xl sm:text-3xl">{h.faqTitle}</h2>
          <div className="mt-6 max-w-3xl divide-y divide-[color:var(--color-line)] border-y border-[color:var(--color-line)]">
            {faq.map((f) => (
              <details key={f.q} className="group">
                <summary className="flex min-h-14 list-none items-center justify-between gap-4 py-4 text-base font-semibold text-ink-100 [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <Icon name="plus" size={18} className="shrink-0 text-ink-400 transition-transform group-open:rotate-45" />
                </summary>
                <p className="pb-5 text-sm leading-relaxed text-ink-300">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* The bottom of the world: a cave and the last call */}
        <section className="home-reveal mt-20">
          <div className="hx-final">
            <div className="shell hx-final-inner">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/logo-640.png" alt="" width={320} height={137} className="hx-final-logo" />
              <h2 className="hx-final-title">{user ? h.ctaTitle : x.finalTitle}</h2>
              <p className="mt-2 text-ink-200">{user ? h.ctaBody : x.finalBody}</p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                {user ? (
                  <Link href="/panel" className="gt-btn gt-btn-lg hx-shine">{h.ctaPanel}</Link>
                ) : (
                  <>
                    <Link href="/register" className="gt-btn gt-btn-lg hx-shine">
                      <Icon name="rocket" size={18} />
                      {x.ctaPlay}
                    </Link>
                    <Link href="/login" className="gt-btn gt-btn-blue gt-btn-lg">{h.ctaLogin}</Link>
                  </>
                )}
              </div>
            </div>
            <div className="hx-bedrock" aria-hidden />
          </div>
        </section>
      </main>

      <SiteFooter online={stats.online} />
      <HomeFx locale={t.locale} />
    </div>
  );
}
