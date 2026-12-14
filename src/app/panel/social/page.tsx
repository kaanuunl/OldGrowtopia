import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { gamePeer } from "@/lib/game-db";
import { gameFriends, gameFriendRequests, gameGuild, type SocialPlayer } from "@/lib/game-social";
import { GUILD_RANKS } from "@/lib/game-social-shared";
import { RoleName } from "@/components/role-name";
import { getT } from "@/i18n";
import { timeAgo } from "@/lib/datetime";
import { LiveRefresh } from "@/components/live-refresh";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.social.title };
}
export const dynamic = "force-dynamic";

/**
 * FRIENDS AND GUILD - from the game, information only.
 *
 * Adding/removing friends and managing the guild happen IN THE GAME (the Social
 * Portal and the player's wrench menu). The site reads and shows the same tables.
 */
export default async function SocialPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  const peer = await gamePeer(user);
  const [friends, requests, guild] = peer
    ? await Promise.all([gameFriends(peer.uid), gameFriendRequests(peer.uid), gameGuild(peer.uid)])
    : [[], [], null];

  const status = (p: SocialPlayer) =>
    p.online ? (
      <span className="text-grass-400">
        ● {t.social.online}
        {p.world ? ` · ${t.x("social.inWorld", { world: p.world })}` : ""}
      </span>
    ) : (
      <span className="text-ink-500">
        ○ {p.lastSeen ? t.x("social.lastSeen", { when: timeAgo(p.lastSeen, t.locale) }) : t.social.offline}
      </span>
    );

  return (
    <div className="space-y-6">
      <LiveRefresh />
      <header>
        <h1 className="gt-title text-2xl sm:text-3xl">{t.social.title}</h1>
      </header>

      {!peer ? (
        <div className="card p-10 text-center text-sm text-ink-400">{t.social.notLinked}</div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="card p-5">
            <h2 className="font-bold">
              {t.social.friends} <span className="text-ink-500">({friends.length})</span>
            </h2>
            {friends.length === 0 ? (
              <p className="mt-3 text-sm text-ink-400">{t.social.noFriends}</p>
            ) : (
              <ul className="mt-3 divide-y divide-[color:var(--color-line)]">
                {friends.map((f) => (
                  <li key={f.uid} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <RoleName growId={f.growId} role={f.role} size="sm" titles={f.titles} />
                    <span className="text-xs">{status(f)}</span>
                  </li>
                ))}
              </ul>
            )}

            {requests.length > 0 && (
              <div className="mt-5 border-t border-[color:var(--color-line)] pt-4">
                <h3 className="text-sm font-bold">{t.social.requests}</h3>
                <ul className="mt-2 space-y-1.5">
                  {requests.map((r) => (
                    <li key={r.uid}>
                      <RoleName growId={r.growId} role={r.role} size="sm" titles={r.titles} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="card p-5">
            <h2 className="font-bold">{t.social.guild}</h2>
            {!guild ? (
              <p className="mt-3 text-sm text-ink-400">{t.social.noGuild}</p>
            ) : (
              <>
                <p className="mt-2 font-mono text-xl font-extrabold text-grass-400">{guild.name}</p>
                {guild.statement && <p className="mt-1 text-sm text-ink-300">{guild.statement}</p>}
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-ink-500">{t.social.homeWorld}</dt>
                    <dd className="font-mono font-bold">{guild.homeWorld || "-"}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-500">{t.social.yourRank}</dt>
                    <dd className="font-bold">{GUILD_RANKS[guild.myRank] ?? GUILD_RANKS[0]}</dd>
                  </div>
                  {guild.createdAt && (
                    <div>
                      <dt className="text-ink-500">{t.social.founded}</dt>
                      <dd>{timeAgo(guild.createdAt, t.locale)}</dd>
                    </div>
                  )}
                </dl>
                <h3 className="mt-4 text-sm font-bold">
                  {t.social.members} <span className="text-ink-500">({guild.members.length})</span>
                </h3>
                <ul className="mt-2 divide-y divide-[color:var(--color-line)]">
                  {guild.members.map((m) => (
                    <li key={m.uid} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="flex items-center gap-2">
                        <RoleName growId={m.growId} role={m.role} size="sm" titles={m.titles} />
                        <span className="chip text-[10px]">{GUILD_RANKS[m.rank] ?? GUILD_RANKS[0]}</span>
                      </span>
                      <span className="text-xs">{status(m)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
