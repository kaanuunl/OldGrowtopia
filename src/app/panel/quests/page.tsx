import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { canDoQuests } from "@/lib/membership";
import { questBoard, type QuestId } from "@/lib/quests";
import { gamePeer } from "@/lib/game-db";
import { claimQuestAction } from "@/lib/quest-actions";
import { ActionForm } from "@/components/form";
import { PlanLocked } from "@/components/plan-locked";
import { TokenIcon } from "@/components/logo";
import { Icon } from "@/components/icon";
import { num } from "@/lib/format";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.quests.title };
}
export const dynamic = "force-dynamic";

/** Dictionary keys of a quest's title and description. */
const TEXT: Record<QuestId, { title: string; body: string }> = {
  "login-streak": { title: "streakTitle", body: "streakBody" },
  "level-10": { title: "level10Title", body: "levelBody" },
  "level-25": { title: "level25Title", body: "levelBody" },
  "level-50": { title: "level50Title", body: "levelBody" },
  "sale-1": { title: "sale1Title", body: "sale1Body" },
  "sale-10": { title: "sale10Title", body: "sale10Body" },
  "member-3": { title: "memberTitle", body: "memberBody" },
};

export default async function QuestsPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);

  const header = (
    <header>
      <h1 className="gt-title text-2xl sm:text-3xl">{t.quests.title}</h1>
    </header>
  );
  if (!canDoQuests(user)) {
    return (
      <div className="space-y-6">
        {header}
        <PlanLocked title={t.membership.lockedQuestsTitle} body={t.membership.lockedQuestsBody} cta={t.membership.seePlans} />
      </div>
    );
  }

  const [board, peer] = await Promise.all([questBoard(user), gamePeer(user).catch(() => null)]);

  return (
    <div className="space-y-6">
      {header}
      {!peer && (
        <p className="rounded-xl border border-gold-400/25 bg-gold-400/8 px-4 py-3 text-sm text-ink-300">{t.quests.gameNeeded}</p>
      )}
      {board.length === 0 ? (
        <p className="card p-6 text-sm text-ink-400">{t.quests.none}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {board.map((quest) => {
            const keys = TEXT[quest.id];
            const title = t.x(`quests.${keys.title}`);
            const body = t.x(`quests.${keys.body}`, { n: quest.target });
            const percent = Math.round((quest.progress / quest.target) * 100);
            return (
              <li key={quest.id} className="card flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-bold">{title}</h2>
                    <p className="mt-1 text-sm text-ink-400">{body}</p>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 rounded-lg border border-gold-400/25 bg-gold-400/8 px-2 py-1 font-mono text-xs font-bold text-gold-400">
                    <TokenIcon size={14} />+{num(quest.reward / 4)}
                  </span>
                </div>

                <div className="mt-4 h-2 overflow-hidden rounded-full bg-night-900" role="progressbar" aria-valuemin={0} aria-valuemax={quest.target} aria-valuenow={quest.progress}>
                  <div className="h-full rounded-full bg-grass-400" style={{ width: `${percent}%` }} />
                </div>
                <p className="mt-1.5 flex justify-between font-mono text-[11px] text-ink-500">
                  <span>{num(quest.progress)} / {num(quest.target)}</span>
                  <span>{quest.repeatable ? t.x("quests.claimedTimes", { n: quest.claimedTimes }) : ""}</span>
                </p>

                <div className="mt-auto pt-4">
                  {quest.period ? (
                    <ActionForm
                      action={claimQuestAction}
                      submitLabel={t.quests.claim}
                      pendingLabel={t.quests.claiming}
                      className=""
                      submitClassName="gt-btn gt-btn-block"
                      successAnimation={<TokenIcon size={36} />}
                    >
                      <input type="hidden" name="questId" value={quest.id} />
                    </ActionForm>
                  ) : quest.done ? (
                    <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-grass-400">
                      <Icon name="check" size={14} />
                      {t.quests.done}
                    </p>
                  ) : (
                    <p className="text-center text-sm text-ink-500">{t.quests.inProgress}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
