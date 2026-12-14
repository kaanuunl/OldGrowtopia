import "server-only";

import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { systemSnapshot } from "@/lib/system";
import { getT } from "@/i18n";
import { playerDetailLabels } from "@/i18n/player-details";
import { activeAnnouncements, gameControl, gameEvents, gameOnlinePeers, gameServerStatus, gameTitles } from "@/lib/game-db";
import { EventControls } from "@/components/event-controls";
import { chatEnabled } from "@/lib/site-settings";
import { registrationState } from "@/lib/registration";
import { num } from "@/lib/format";
import { isDeveloper, isStaff } from "@/lib/roles";
import { searchUsersAction } from "@/lib/admin-actions";
import { timeAgo } from "@/lib/datetime";
import { operationLabels } from "@/i18n/operations";
import { staffSectionLabels } from "@/i18n/staff-sections";
import { StaffControls } from "@/components/staff-controls";
import { SystemStats } from "@/components/system-stats";
import { AdminUsers } from "@/components/admin-users";
import { LiveRefresh } from "@/components/live-refresh";
import { GtIcon } from "@/components/gt-icon";
import { Icon, type IconName } from "@/components/icon";
import { RoleName } from "@/components/role-name";
import { securitySummary, worldSummary } from "@/components/staff/queries";

type Translator = Awaited<ReturnType<typeof getT>>;

/** Audit log action colours; the label comes from the dictionary when there is one. */
const ACTION_TONE: Record<string, string> = {
  BAN: "border-lava-400/30 bg-lava-400/10 text-lava-400",
  UNBAN: "border-grass-400/30 bg-grass-400/10 text-grass-400",
  MUTE: "border-gold-400/30 bg-gold-400/10 text-gold-400",
  UNMUTE: "border-grass-400/30 bg-grass-400/10 text-grass-400",
  ROLE: "border-gem-400/30 bg-gem-400/10 text-gem-400",
  EDIT: "border-gem-400/30 bg-gem-400/10 text-gem-400",
  MAINTENANCE: "border-lava-400/30 bg-lava-400/10 text-lava-400",
  ANNOUNCE: "border-gold-400/30 bg-gold-400/10 text-gold-400",
  DAILY: "border-gold-400/30 bg-gold-400/10 text-gold-400",
  CHAT_CLEAR: "border-lava-400/30 bg-lava-400/10 text-lava-400",
};

const ACTION_KEY: Record<string, keyof Translator["admin"]> = {
  BAN: "actionBan",
  UNBAN: "actionUnban",
  MUTE: "actionMute",
  UNMUTE: "actionUnmute",
  ROLE: "actionRole",
  PRICE: "actionPrice",
  CHAT_DELETE: "actionChatDelete",
  TICKET: "actionTicket",
  EDIT: "actionEdit",
};

type Attention = {
  key: string;
  label: string;
  /** null = the source (game database) could not be read. */
  value: number | null;
  /** Highlighted when staff have something to do here. */
  active: boolean;
  note: string;
  href: string;
  icon: IconName;
  tone: "gold" | "lava" | "gem";
};

/**
 * STAFF OVERVIEW - what staff (ADMIN) and the founder (DEVELOPER) see at /panel.
 *
 * Every part is one full-width collapsible row (game server, what needs
 * attention, staff tools, user management, controls, events, live game and
 * logs, host diagnostics), so the page stays one screen tall until staff open
 * one. "Needs attention" opens by itself when something waits for a decision.
 * Payments are founder-only.
 */
export async function AdminOverview({ initialPlayer = "" }: { initialPlayer?: string } = {}) {
  const user = await requireUser();
  if (!isStaff(user.role)) return null;

  const t = await getT();
  const l = t.staffOverview;
  const ops = operationLabels(t.locale);
  const sl = staffSectionLabels(t.locale);
  const founder = isDeveloper(user.role);

  const [
    server,
    security,
    [openTickets, awaitingTickets],
    payments,
    [totalUsers, bannedUsers, mutedUsers],
    control,
    announcements,
    chatOpen,
    snap,
    users,
    logs,
    activity,
    online,
    chatMessages,
    openProposals,
    registration,
  ] = await Promise.all([
    gameServerStatus(),
    securitySummary(),
    Promise.all([
      db.supportTicket.count({ where: { status: { not: "CLOSED" } } }),
      db.supportTicket.count({ where: { status: "OPEN" } }),
    ]),
    // Payment counts and the payment route are founder-only.
    founder
      ? Promise.all([
          db.topUpRequest.count({ where: { status: "PENDING" } }),
          db.payout.count({ where: { status: "PENDING" } }),
        ])
      : Promise.resolve(null),
    Promise.all([
      db.user.count(),
      db.user.count({ where: { banned: true } }),
      db.user.count({ where: { mutedUntil: { gt: new Date() } } }),
    ]),
    gameControl(),
    activeAnnouncements(),
    chatEnabled(),
    systemSnapshot(),
    // Same source as the search box, so the first list matches a search result.
    searchUsersAction(initialPlayer),
    db.adminLog.findMany({ orderBy: { createdAt: "desc" }, take: 40, include: { actor: { select: { growId: true, role: true } } } }),
    db.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: 25, include: { user: { select: { growId: true, role: true } } } }),
    // Who is in game comes from the game's own record, not the site's old `online` column.
    gameOnlinePeers(),
    db.chatMessage.count({ where: { deleted: false } }),
    db.priceProposal.count({ where: { status: "OPEN" } }),
    registrationState(),
  ]);
  const [titles, worlds, events] = await Promise.all([gameTitles(online.map((p) => p.growId)), worldSummary(online), gameEvents()]);

  const maintenance = control?.maintenance ?? false;
  const state = server.online ? "online" : server.ageMs === null ? "unknown" : "offline";
  const heartbeat =
    server.ageMs === null || server.ageMs < 0 ? l.noHeartbeat : timeAgo(new Date(Date.now() - server.ageMs), t.locale);

  const attention: Attention[] = [
    ...(payments
      ? [{
          key: "payments",
          label: l.pendingPayments,
          value: payments[0] + payments[1],
          active: payments[0] + payments[1] > 0,
          note: t.x("staffOverview.paymentsSplit", { a: num(payments[0]), b: num(payments[1]) }),
          href: "/panel/admin/payments",
          icon: "gem" as const,
          tone: "gold" as const,
        }]
      : []),
    {
      key: "security",
      label: l.suspiciousEvents,
      value: security?.open ?? null,
      active: (security?.open ?? 0) > 0,
      note: l.reviewEvidence,
      href: "/panel/admin/security?status=OPEN",
      icon: "shield",
      tone: "lava",
    },
    {
      key: "auto-bans",
      label: l.autoBans,
      value: security?.autoBans ?? null,
      active: (security?.autoBans ?? 0) > 0,
      note: l.last24Hours,
      // AUTO_BAN events are critical records, listed under Critical operations.
      href: "/panel/admin/audit",
      icon: "lock",
      tone: "lava",
    },
    {
      key: "tickets",
      label: t.admin.statOpenTickets,
      value: openTickets,
      active: awaitingTickets > 0,
      note: t.x("staffOverview.ticketsAwaiting", { n: num(awaitingTickets) }),
      href: "/support",
      icon: "headset",
      tone: "gem",
    },
  ];

  const tools: { href: string; label: string; icon: IconName }[] = [
    { href: "/panel/admin/security", label: ops.security, icon: "shield" },
    { href: "/panel/admin/audit", label: ops.critical, icon: "clock" },
    ...(founder ? [{ href: "/panel/admin/payments", label: ops.payments, icon: "gem" as const }] : []),
    { href: "/support", label: t.admin.supportTickets, icon: "headset" },
  ];

  return (
    <div className="staff-overview">
      <LiveRefresh everyMs={30_000} />
      {/* A staff account protected by its password alone: a reminder at every visit */}
      {(!user.emailVerified || !user.otpEnabled || !user.gameOtp) && (
        <div className="mb-4 rounded-xl border border-lava-400/40 bg-lava-400/10 px-4 py-3 text-sm text-ink-200" role="alert" data-staff-security="warn">
          {t.panel.staffSecurityWarn}{" "}
          <Link href="/panel/settings" className="font-semibold text-gold-300 underline">{t.panel.staffSecurityFix}</Link>
        </div>
      )}

      <header className="staff-head">
        <div className="min-w-0">
          <p className="eyebrow text-gold-400">{t.admin.eyebrow}</p>
          <h1 className="gt-title mt-1 text-xl sm:text-2xl">{t.staff.overviewTitle}</h1>
        </div>
      </header>

      <div className="staff-sections">
        <Section
          id="staff-server"
          icon="world"
          title={l.gameServer}
          hint={sl.serverHint}
          aside={
            <>
              <span className="chip staff-state-chip" data-state={state}>
                <span className="staff-dot" data-state={state} aria-hidden="true" />
                {state === "online" ? l.online : state === "unknown" ? l.unavailable : l.offline}
              </span>
              {maintenance && <span className="chip border-gold-400/30 text-gold-400">{t.staffControls.maintenanceOn}</span>}
              {server.online && <Figure label={t.admin.liveOnline} value={server.players} tone="grass" />}
            </>
          }
        >
          <dl className="staff-figures">
            <div>
              <dt>{t.admin.liveOnline}</dt>
              <dd>{server.online ? num(server.players) : "—"}</dd>
            </div>
            <div>
              <dt>{t.admin.liveWorlds}</dt>
              <dd>{server.online ? num(server.worlds) : "—"}</dd>
            </div>
            <div>
              <dt>{l.heartbeat}</dt>
              <dd>{heartbeat}</dd>
            </div>
          </dl>
          <Link href="/status" className="staff-link mt-3">
            {t.common.status}
            <Icon name="arrowRight" size={13} />
          </Link>
        </Section>

        <Section
          id="staff-attention"
          icon="bell"
          title={l.attention}
          hint={sl.attentionHint}
          open={attention.some((a) => a.active)}
          aside={attention
            .filter((a) => a.active)
            .map((a) => (
              <span key={a.key} className={`chip ${{ gold: "border-gold-400/30 text-gold-400", lava: "border-lava-400/30 text-lava-400", gem: "border-gem-400/30 text-gem-400" }[a.tone]}`}>
                {a.label}
                <b className="font-bold text-ink-100">{a.value === null ? "—" : num(a.value)}</b>
              </span>
            ))}
        >
          <ul className="staff-attention" data-count={attention.length}>
            {attention.map((item) => (
              <li key={item.key}>
                <Link href={item.href} className="staff-card" data-tone={item.tone} data-active={item.active || undefined}>
                  <span className="staff-card-top">
                    <span>{item.label}</span>
                    <Icon name={item.icon} size={15} />
                  </span>
                  <strong className="staff-card-value">{item.value === null ? "—" : num(item.value)}</strong>
                  <span className="staff-card-note">{item.value === null ? l.dataUnavailable : item.note}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="staff-tools" icon="wrench" title={l.operations} hint={sl.toolsHint}>
          <nav className="staff-tools" aria-label={l.operations}>
            {tools.map((tool) => (
              <Link key={tool.href} href={tool.href}>
                <Icon name={tool.icon} size={15} />
                {tool.label}
              </Link>
            ))}
          </nav>
        </Section>

        <Section
          id="staff-users"
          open={!!initialPlayer}
          icon="users"
          title={t.admin.usersTitle}
          hint={l.usersHint}
          aside={
            <>
              <Figure label={t.admin.statUsers} value={totalUsers} />
              <Figure label={t.admin.statBanned} value={bannedUsers} tone="lava" />
              <Figure label={t.admin.statMuted} value={mutedUsers} tone="gold" />
            </>
          }
        >
          <div className="staff-embed staff-users">
            <AdminUsers key={initialPlayer} locale={t.locale} initial={users} initialQuery={initialPlayer} me={{ id: user.id, role: user.role }} labels={t.admin} />
          </div>
        </Section>

        <Section
          id="staff-controls"
          icon="gear"
          title={t.staffControls.title}
          hint={l.controlsHint}
          aside={
            <>
              {maintenance && <span className="chip border-lava-400/30 text-lava-400">{t.staffControls.maintenanceOn}</span>}
              {!chatOpen && <span className="chip border-gold-400/30 text-gold-400">{t.staffControls.chat}: {t.staffControls.chatClosed}</span>}
              {announcements.length > 0 && <span className="chip">{t.staffControls.announceActive}: {num(announcements.length)}</span>}
            </>
          }
        >
          <StaffControls
            labels={{
              ...t.staffControls,
              durations: {
                "1h": t.staffControls.dur1h,
                "6h": t.staffControls.dur6h,
                "24h": t.staffControls.dur24h,
                "3d": t.staffControls.dur3d,
                "7d": t.staffControls.dur7d,
              },
            }}
            maintenance={{ known: control !== null, on: maintenance, message: control?.maintenanceMessage ?? "" }}
            announcements={announcements.map((a) => ({ id: a.id, text: a.text, author: a.author, expiresAt: a.expiresAt.toISOString() }))}
            chatOpen={chatOpen}
            registration={{ ...registration, canEdit: founder }}
          />
        </Section>

        <Section id="staff-events" icon="star" title={t.staffControls.events} hint={t.staffControls.eventsHint}>
          <EventControls modes={events?.modes ?? ""} live={events?.live ?? ""} labels={t.staffControls} />
        </Section>

        <Section
          id="staff-activity"
          icon="world"
          title={l.activity}
          hint={l.activityHint}
          aside={
            <>
              <Figure label={t.admin.liveOnline} value={online.length} tone="grass" />
              <Figure label={t.admin.liveWorlds} value={worlds.active.length} />
            </>
          }
        >
          <dl className="staff-figures">
            <div>
              <dt>{t.admin.liveTotalWorlds}</dt>
              <dd>{worlds.total === null ? "—" : num(worlds.total)}</dd>
            </div>
            <div>
              <dt>{t.admin.liveLockedWorlds}</dt>
              <dd>{worlds.locked === null ? "—" : num(worlds.locked)}</dd>
            </div>
            <div>
              <dt>{t.admin.statChat}</dt>
              <dd>{num(chatMessages)}</dd>
            </div>
            <div>
              <dt>{t.admin.statOpenProposals}</dt>
              <dd>{num(openProposals)}</dd>
            </div>
          </dl>

          <div className="staff-columns">
            <div>
              <h3 className="staff-subhead">
                {t.admin.liveOnline}
                <span>{num(online.length)}</span>
              </h3>
              {online.length === 0 ? (
                <p className="staff-empty">{server.online ? t.admin.liveNoPlayers : t.admin.liveServerOffline}</p>
              ) : (
                <ul className="staff-list">
                  {online.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="live-dot self-center" aria-hidden="true" />
                      {founder ? <Link href={`/panel/admin/players/${encodeURIComponent(p.growId)}`} title={playerDetailLabels(t.locale).details}><RoleName growId={p.growId} role={p.role} size="xs" titles={titles.get(p.growId.toLowerCase())} /></Link> : <RoleName growId={p.growId} role={p.role} size="xs" titles={titles.get(p.growId.toLowerCase())} />}
                      <span className="break-all text-ink-500">{p.lastWorld ? `${t.admin.liveInWorld} ${p.lastWorld}` : t.admin.liveLobby}</span>
                      <span className="ml-auto shrink-0 text-[10px] text-ink-600">{timeAgo(p.lastSeen, t.locale)}</span>
                    </li>
                  ))}
                </ul>
              )}

              <h3 className="staff-subhead mt-5">
                {t.admin.liveWorlds}
                <span>{num(worlds.active.length)}</span>
              </h3>
              {worlds.active.length === 0 ? (
                <p className="staff-empty">{t.admin.liveNoWorlds}</p>
              ) : (
                <ul className="staff-list">
                  {worlds.active.map((w) => (
                    <li key={w.name} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-mono font-bold text-ink-100">{w.name}</span>
                      {w.locked && <GtIcon name="worldLock" size="sm" />}
                      <span className="text-ink-500">
                        {t.admin.liveOwner}: {w.owner ?? t.admin.liveUnowned}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-grass-400">
                        {num(w.players.length)} {t.admin.livePlayers}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="staff-subhead">{t.admin.auditLog}</h3>
              {logs.length === 0 ? (
                <p className="staff-empty">{t.admin.auditEmpty}</p>
              ) : (
                <ul className="staff-list">
                  {logs.map((log) => {
                    const key = ACTION_KEY[log.action];
                    return (
                      <li key={log.id}>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className={`chip ${ACTION_TONE[log.action] ?? ""}`}>{key ? t.admin[key] : log.action}</span>
                          <RoleName growId={log.actor.growId} role={log.actor.role} size="xs" />
                          {log.targetName && (
                            <>
                              <Icon name="arrowRight" size={12} className="text-ink-600" />
                              <span className="break-all font-mono text-ink-300">{log.targetName}</span>
                            </>
                          )}
                          <span className="ml-auto shrink-0 text-[10px] text-ink-600">{timeAgo(log.createdAt, t.locale)}</span>
                        </div>
                        {log.detail && <p className="mt-1 break-words text-ink-500">{log.detail}</p>}
                      </li>
                    );
                  })}
                </ul>
              )}

              <h3 className="staff-subhead mt-5">{t.admin.activityLog}</h3>
              {activity.length === 0 ? (
                <p className="staff-empty">{t.admin.activityEmpty}</p>
              ) : (
                <ul className="staff-list">
                  {activity.map((a) => (
                    <li key={a.id}>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="chip">{a.kind.toLowerCase()}</span>
                        {founder ? <Link href={`/panel/admin/players/${encodeURIComponent(a.user.growId)}`} title={playerDetailLabels(t.locale).details}><RoleName growId={a.user.growId} role={a.user.role} size="xs" /></Link> : <RoleName growId={a.user.growId} role={a.user.role} size="xs" />}
                        <span className="ml-auto shrink-0 text-[10px] text-ink-600">{timeAgo(a.createdAt, t.locale)}</span>
                      </div>
                      <p className="mt-1 break-words text-ink-400">{a.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Section>

        <Section
          id="staff-diagnostics"
          icon="chart"
          title={l.diagnostics}
          hint={l.diagnosticsHint}
          aside={<span className="font-mono text-[11px] text-ink-500">CPU {snap.cpu.percent}% · RAM {snap.memory.percent}%</span>}
        >
          <SystemStats snap={snap} />
        </Section>
      </div>
    </div>
  );
}

/** Collapsible workspace section; native <details>, so it works without JavaScript and survives live refreshes. */
function Section({
  id,
  icon,
  title,
  hint,
  aside,
  children,
  open,
}: {
  id: string;
  icon: IconName;
  title: string;
  hint: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  open?: boolean;
}) {
  return (
    <details className="gt-panel staff-disclosure" id={id} open={open}>
      <summary>
        <span className="staff-disclosure-icon" aria-hidden="true">
          <Icon name={icon} size={16} />
        </span>
        <span className="staff-disclosure-text">
          <strong>{title}</strong>
          <span>{hint}</span>
        </span>
        {aside && <span className="staff-disclosure-aside">{aside}</span>}
        <Icon name="chevronDown" size={15} className="staff-disclosure-chevron" />
      </summary>
      <div className="staff-disclosure-body">{children}</div>
    </details>
  );
}

/** Label + number chip; the tone only shows when the number is not zero. */
function Figure({ label, value, tone }: { label: string; value: number; tone?: "lava" | "gold" | "grass" }) {
  const colour =
    value > 0 && tone ? { lava: "border-lava-400/30 text-lava-400", gold: "border-gold-400/30 text-gold-400", grass: "border-grass-400/30 text-grass-400" }[tone] : "";
  return (
    <span className={`chip ${colour}`}>
      {label}
      <b className="font-bold text-ink-100">{num(value)}</b>
    </span>
  );
}
