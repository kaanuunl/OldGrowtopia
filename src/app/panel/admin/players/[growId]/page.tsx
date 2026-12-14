import { tokenBalance } from "@/lib/tokens";
import Link from "next/link";
import { playerDetails } from "@/lib/player-details";
import { getT } from "@/i18n";
import { playerDetailLabels } from "@/i18n/player-details";
import { LiveRefresh } from "@/components/live-refresh";
import { activePlan } from "@/lib/plans";
import { PlayerInventory } from "@/components/player-inventory";

export const dynamic = "force-dynamic";
export const metadata = { title: "Player details", robots: { index: false, follow: false } };
function Card({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return <section id={id} className="gt-panel min-w-0 p-4 sm:p-5"><h2 className="gt-h2">{title}</h2><div className="mt-4 space-y-3">{children}</div></section>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-ink-500">{label}</dt><dd className="mt-1 break-words text-sm text-ink-100">{children}</dd></div>;
}
const profile = (name: string) => `/panel/admin/players/${encodeURIComponent(name)}`;
export default async function PlayerDetailsPage({ params, searchParams }: {
  params: Promise<{ growId: string }>; searchParams: Promise<{ before?: string }>;
}) {
  const [{ growId }, query, t] = await Promise.all([params, searchParams, getT()]);
  const data = await playerDetails(growId, query.before);
  const l = playerDetailLabels(t.locale), p = data.game.ok ? data.game.value : null, site = data.site;
  const moment = (value: Date | null) => value ? new Intl.DateTimeFormat(t.locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" }).format(value) + " (UTC+3)" : "—";
  const expiry = (value: Date | null, forever = false) => forever ? l.permanent : value && value.getTime() > Date.now() ? moment(value) : l.none;
  const online = data.presence.ok && data.presence.value && p?.online;
  const availability = !data.presence.ok || !data.presence.value ? l.unknown : online ? l.online : l.offline;
  const name = site?.growId ?? p?.growId ?? growId;
  const issue = <p className="text-sm text-gold-400">{l.unavailable}</p>;
  const noGame = <p className="text-sm text-ink-400">{l.noGame}</p>;
  const missing = p || !data.game.ok ? issue : noGame;
  /* The game's memberships: what the server counts (supporter_tier) - staff and subscribers are Super Supporters, a Royal Grow Pass makes a Supporter */
  const gamePerks = (g: NonNullable<typeof p>) => {
    const active = (d: Date | null) => !!d && d.getTime() > Date.now();
    const sub = active(g.perks.subUntil), royal = active(g.perks.royalUntil);
    const tier = g.role !== "PLAYER" || sub ? 2 : Math.max(g.perks.supporter, royal ? 1 : 0);
    const parts = [tier === 2 ? l.superSupporter : tier === 1 ? l.supporter : null,
      sub ? `${l.subscription} · ${l.until} ${moment(g.perks.subUntil)}` : null,
      royal ? `${l.royalPass} · ${l.until} ${moment(g.perks.royalUntil)}` : null].filter(Boolean);
    return parts.length ? parts.join(" · ") : l.noPerks;
  };
  const memberLink = (member: { uid: number; growId: string }) => <Link className="break-all font-mono text-grass-400 underline-offset-4 hover:underline" href={profile(member.growId)}>{member.growId}</Link>;
  return <div className="space-y-5" data-player-details>
    <LiveRefresh everyMs={15000} />
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0"><p className="eyebrow text-grass-400">{l.founder} · {l.title}</p><h1 className="gt-title mt-2 break-all text-3xl">{name}</h1><p className="mt-2 text-xs text-ink-400">{l.refreshed}: {moment(data.at)}</p></div>
      <nav aria-label={l.title} className="flex flex-wrap gap-2"><Link className="gt-btn gt-btn-sm" href="/panel#staff-users">{l.overview}</Link><Link className="gt-btn gt-btn-sm" href="/panel#staff-activity">{l.live}</Link></nav>
    </header>
    <p className="text-sm text-ink-400">{l.refreshNote}</p>
    {!data.game.ok ? issue : !p ? noGame : <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[[l.gems, p.gems.toLocaleString(t.locale)], [l.level, `${p.level} · ${p.xp.toLocaleString(t.locale)} XP`], [l.currentWorld, online ? p.world || l.menu : "—"], [l.online, availability]].map(([label, value]) => <div key={label} className="gt-panel min-w-0 p-4"><dt className="text-xs text-ink-400">{label}</dt><dd className="mt-2 break-words font-mono text-xl font-bold text-grass-400">{value}</dd></div>)}
    </dl>}
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={l.account}>
        {site ? <dl className="grid gap-4 sm:grid-cols-2">
          <Field label={l.growRole}>{site.growId} · {l.roleNames[site.role] ?? site.role}</Field><Field label={l.created}>{moment(site.createdAt)}</Field>
          <Field label={l.email}>{site.email ?? "—"}{site.email ? ` · ${site.emailVerified ? l.verified : l.unverified}` : ""}</Field><Field label={l.twoStep}>{site.otpEnabled ? l.enabled : l.disabled}</Field>
          <Field label={l.lastSeen}>{moment(site.lastSeen)}</Field><Field label={l.plan}>{activePlan(site).name}{activePlan(site).tokens > 0 && site.planUntil ? ` · ${l.until} ${moment(site.planUntil)}` : ""}</Field>
          <Field label="OldToken">{tokenBalance(site)}</Field><Field label={l.wallet}>{site.worldLocks}</Field>
          <Field label={l.siteBan}>{site.banned ? expiry(site.bannedUntil, !site.bannedUntil) : l.none}{site.banned && site.banReason ? ` · ${site.banReason}` : ""}</Field>
        </dl> : <p className="text-sm text-ink-400">{l.noSite}</p>}
        {p ? <dl className="grid gap-4 border-t border-white/10 pt-4 sm:grid-cols-2"><Field label={l.gameRole}>{p.uid} · {l.roleNames[p.role] ?? p.role}</Field><Field label={l.perks}>{gamePerks(p)}</Field><Field label={l.gameSeen}>{moment(p.lastSeen)}</Field><Field label={l.ban}>{expiry(p.bannedUntil, p.bannedForever)}{p.banReason && (p.bannedForever || (p.bannedUntil && p.bannedUntil.getTime() > Date.now())) ? ` · ${p.banReason}` : ""}</Field><Field label={l.mute}>{expiry(p.mutedUntil, p.mutedForever)}</Field></dl> : null}
        <p className="border-t border-white/10 pt-4 text-sm text-ink-400">{l.passwordNote}</p>
        <div className="flex flex-wrap gap-2">{data.canEdit ? <Link className="gt-btn gt-btn-sm" href={`/panel?player=${encodeURIComponent(name)}#staff-users`}>{l.edit}</Link> : data.isSelf ? <Link className="gt-btn gt-btn-sm" href="/panel/settings">{l.ownSettings}</Link> : null}<Link className="gt-btn gt-btn-sm" href={`/panel/admin/security?q=${encodeURIComponent(name)}`}>{l.security}</Link></div>
      </Card>
      <div className="space-y-5">
        <Card title={l.worlds}>{data.worlds?.ok ? data.worlds.value.length ? <ul className="max-h-64 space-y-2 overflow-y-auto">{data.worlds.value.map(w => <li key={w.name} className="flex flex-wrap justify-between gap-2 border-b border-white/8 py-2"><strong className="break-all font-mono">{w.name}</strong><span className="text-xs text-ink-400">{Number(w.is_public) ? l.public : l.locked}</span></li>)}{data.worlds.value.length === 1000 ? <li className="text-xs text-ink-400">{l.limit}</li> : null}</ul> : <p className="text-sm text-ink-400">{l.emptyWorlds}</p> : missing}</Card>
        <Card title={l.recent}><p className="text-xs text-ink-400">{l.recentNote}</p>{p ? p.recentWorlds.length ? <ol className="flex flex-wrap gap-2">{p.recentWorlds.map((w, i) => <li key={`${w}-${i}`} className="chip break-all">{i + 1}. {w}</li>)}</ol> : <p className="text-sm text-ink-400">{l.emptyRecent}</p> : missing}</Card>
      </div>
    </div>
    <Card title={`${l.backpack}${p?.inventory ? ` · ${p.inventory.items.length} / ${p.inventory.slotSize} ${l.slots}` : ""}`}>
      {p?.inventory ? <PlayerInventory items={p.inventory.items} searchLabel={l.search} emptyLabel={l.emptyItems} /> : missing}
    </Card>
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={`${l.friends}${data.friends?.ok ? ` · ${data.friends.value.length}` : ""}`}>
        {data.friends?.ok ? data.friends.value.length ? <ul className="max-h-80 space-y-2 overflow-y-auto">{data.friends.value.map(f => <li key={f.uid} className="flex flex-wrap justify-between gap-2 border-b border-white/8 py-2">{memberLink(f)}<span className="text-xs text-ink-400">{data.presence.ok && data.presence.value ? f.online ? `${l.online} · ${f.world || l.menu}` : l.offline : l.unknown}</span></li>)}{data.friends.value.length === 1000 ? <li>{l.limit}</li> : null}</ul> : <p className="text-sm text-ink-400">{l.emptyFriends}</p> : missing}
      </Card>
      <Card title={l.guild}>
        {data.guild?.ok ? data.guild.value ? <><div><h3 className="break-words text-lg font-bold text-grass-400">{data.guild.value.name}</h3><p className="mt-1 text-sm text-ink-400">{l.ranks[data.guild.value.rank] ?? "—"} · {l.home}: {data.guild.value.homeWorld || "—"}</p><p className="mt-2 break-words text-sm">{data.guild.value.statement}</p></div><h3 className="text-xs text-ink-400">{l.members} · {data.guild.value.members.length}</h3><ul className="max-h-64 space-y-2 overflow-y-auto">{data.guild.value.members.map(m => <li key={m.uid} className="flex flex-wrap justify-between gap-2 border-b border-white/8 py-2">{memberLink(m)}<span className="text-xs text-ink-400">{l.ranks[m.rank] ?? "—"}</span></li>)}</ul></> : <p className="text-sm text-ink-400">{l.emptyGuild}</p> : missing}
      </Card>
    </div>
    <Card title={l.chat} id="public-messages">
      <p className="text-xs leading-relaxed text-ink-400">{l.chatNote}</p>
      {data.chat?.ok ? <>
        <p className="text-xs text-ink-500">{l.started}: {moment(data.chat.value.enabledAt)}</p>
        {!data.chat.value.healthy ? <p className="text-sm text-gold-400">{l.chatStale}</p> : null}
        {data.chat.value.dropped > 0 ? <p className="text-sm text-gold-400">{l.chatDropped} ({data.chat.value.dropped})</p> : null}
        {data.chat.value.messages.length ? <ol className="divide-y divide-white/10">{data.chat.value.messages.map(m => <li key={m.id} className="py-3"><div className="flex flex-wrap items-center gap-2 text-xs text-ink-400"><span className="chip">{m.kind === "BROADCAST" ? l.broadcast : m.kind === "ACTION" ? l.action : l.world}</span><span className="break-all font-mono">{m.world}</span><time className="sm:ml-auto" dateTime={m.at?.toISOString()}>{moment(m.at)}</time></div><p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-100">{m.text}</p></li>)}</ol> : <p className="text-sm text-ink-400">{l.chatEmpty}</p>}
        <nav className="flex flex-wrap gap-2" aria-label={l.chat}>{query.before ? <Link className="gt-btn gt-btn-sm" href={`${profile(name)}#public-messages`}>{l.newest}</Link> : null}{data.chat.value.more ? <Link className="gt-btn gt-btn-sm" href={`${profile(name)}?before=${data.chat.value.messages.at(-1)!.id}#public-messages`}>{l.older}</Link> : null}</nav>
      </> : missing}
    </Card>
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={l.activity}>{data.activity.length ? <ul className="max-h-96 space-y-4 overflow-y-auto">{data.activity.map(a => <li key={a.id}><p className="text-xs text-ink-500">{a.kind} · {moment(a.createdAt)}</p><p className="mt-1 break-words text-sm">{a.message}</p></li>)}</ul> : <p className="text-sm text-ink-400">{l.emptyActivity}</p>}</Card>
      <Card title={l.staffActions}>{data.adminLog.length ? <ul className="max-h-96 space-y-4 overflow-y-auto">{data.adminLog.map(a => <li key={a.id}><p className="text-xs text-ink-500">{a.action} · {a.actor.growId} · {moment(a.createdAt)}</p><p className="mt-1 break-words text-sm">{a.detail}</p></li>)}</ul> : <p className="text-sm text-ink-400">{l.emptyActivity}</p>}</Card>
    </div>
  </div>;
}
