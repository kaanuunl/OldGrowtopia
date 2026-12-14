import type { Locale } from "@/i18n/config";
import Link from "next/link";
import { timeAgo } from "@/lib/datetime";
import {
  REQUIRED_APPROVALS,
  SOURCE_META,
  STATUS_META,
  tallyVotes,
  type ProposalStatus,
} from "@/lib/pricing";
import {
  adminResolveProposalAction,
  adminSetPriceAction,
  proposePriceAction,
  votePriceAction,
} from "@/lib/actions";
import { ActionForm, SubmitButton } from "@/components/form";
import {wl} from "@/lib/format";
import { isStaff } from "@/lib/roles";
import { Icon } from "@/components/icon";

type Vote = { userId: string; approve: boolean };

type Proposal = {
  id: string;
  priceWl: number;
  oldPrice: number;
  note: string;
  status: string;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
  resolvedNote: string;
  userId: string;
  user: { growId: string };
  votes: Vote[];
};

export type GovernanceLabels = {
  title: string;
  body: string;
  proposeButton: string;
  newPrice: string;
  reason: string;
  reasonPlaceholder: string;
  openProposal: string;
  proposedBy: string;
  approvals: string;
  approve: string;
  reject: string;
  needMore: string;
  enough: string;
  ownProposal: string;
  alreadyVoted: string;
  loginToVote: string;
  loginToPropose: string;
  adminTitle: string;
  adminBody: string;
  adminApply: string;
  adminApproveNow: string;
  reject2: string;
  decisions: string;
  estimated: string;
  estimatedTitle: string;
  login: string;
  /** Source of the price: initial / community / staff */
  sourceSeed: string;
  sourceVote: string;
  sourceAdmin: string;
  /** Proposal status: voting / applied / rejected */
  statusOpen: string;
  statusApplied: string;
  statusRejected: string;
};

/** From a dictionary key to a label - the badges use this. */
function labelOf(labels: GovernanceLabels, key: string): string {
  return (labels as unknown as Record<string, string>)[key] ?? key;
}

export function PriceGovernance({
  item,
  open,
  history,
  user,
  labels,
  locale,
}: {
  item: { id: number; name: string; priceWl: number; priceSource: string; estimated: boolean; updatedAt: Date };
  open: Proposal | null;
  history: Proposal[];
  user: { id: string; role: string } | null;
  labels: GovernanceLabels;
  locale: Locale;
}) {
  const isAdmin = isStaff(user?.role);
  const source = SOURCE_META[item.priceSource] ?? SOURCE_META.SEED;

  return (
    <section className="gt-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="gt-h2">{labels.title}</h2>
        <div className="flex items-center gap-2">
          <span className={`chip ${source.className}`}>{labelOf(labels, source.key)}</span>
          {item.estimated && (
            <span className="chip border-gold-400/30 bg-gold-400/10 text-gold-400">
              {labels.estimated}
            </span>
          )}
        </div>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-ink-400">
{labels.body}
      </p>

      {/* ------------------------------------------------ Open proposal */}
      {/* Staff set and resolve prices in the staff panel below; proposing and voting are for players */}
      {open ? (
        <OpenProposal locale={locale} proposal={open} user={user} isAdmin={isAdmin} labels={labels} />
      ) : isAdmin ? null : (
        <div className="mt-4">
          {user ? (
            <ActionForm action={proposePriceAction} submitLabel={labels.proposeButton} resetOnSuccess>
              <input type="hidden" name="itemId" value={item.id} />
              <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                <div>
                  <label className="label" htmlFor="priceWl">
                    {labels.newPrice}
                  </label>
                  <input
                    id="priceWl"
                    name="priceWl"
                    type="number"
                    min={1}
                    required
                    defaultValue={item.priceWl}
                    className="field font-mono"
                  />
                </div>
                <div>
                  <label className="label" htmlFor="note">
                    {labels.reason}
                  </label>
                  <input
                    id="note"
                    name="note"
                    maxLength={200}
                    className="field"
                    placeholder={labels.reasonPlaceholder}
                  />
                </div>
              </div>
            </ActionForm>
          ) : (
            <div className="rounded-lg border border-white/8 bg-white/3 px-4 py-3 text-sm text-ink-400">
              {labels.loginToPropose}{" "}
              <Link href="/login" className="font-semibold text-grass-400 hover:underline">
                {labels.login}
              </Link>
            </div>
          )}
        </div>
      )}

      {/* ------------------------------------------------ Staff panel */}
      {isAdmin && (
        <div className="mt-5 rounded-lg border border-gold-400/25 bg-gold-400/8 p-4">
          <p className="gt-caption text-gold-400">
            {labels.adminTitle}
          </p>
          <p className="mt-1 text-xs text-ink-400">
            {labels.adminBody}
          </p>
          <div className="mt-3">
            <ActionForm action={adminSetPriceAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="itemId" value={item.id} />
              <div className="w-40">
                <label className="label" htmlFor="adminPrice">
                  {labels.newPrice}
                </label>
                <input
                  id="adminPrice"
                  name="priceWl"
                  type="number"
                  min={1}
                  required
                  defaultValue={item.priceWl}
                  className="field font-mono"
                />
              </div>
              <SubmitButton className="gt-btn" pendingLabel="...">
                {labels.adminApply}
              </SubmitButton>
            </ActionForm>
          </div>
        </div>
      )}

      {/* ------------------------------------------------ History */}
      {history.length > 0 && (
        <div className="mt-5 border-t border-white/8 pt-4">
          <p className="gt-caption">{labels.decisions}</p>
          <ul className="mt-3 space-y-2">
            {history.map((p) => {
              const meta = STATUS_META[p.status as ProposalStatus] ?? STATUS_META.REJECTED;
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`chip ${meta.className}`}>{labelOf(labels, meta.key)}</span>
                  <span className="font-mono text-ink-300">
                    {wl(p.oldPrice)} <Icon name="arrowRight" size={11} className="inline text-ink-500" /> {wl(p.priceWl)}
                  </span>
                  <span className="text-ink-500">
                    {p.user.growId} · {timeAgo(p.resolvedAt ?? p.createdAt, locale)}
                    {p.resolvedBy && ` · ${p.resolvedBy}`}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

function OpenProposal({
  proposal,
  user,
  isAdmin,
  labels,
  locale,
}: {
  proposal: Proposal;
  user: { id: string; role: string } | null;
  isAdmin: boolean;
  labels: GovernanceLabels;
  locale: Locale;
}) {
  const tally = tallyVotes(proposal.votes);
  const isOwn = user?.id === proposal.userId;
  const hasVoted = user ? proposal.votes.some((v) => v.userId === user.id) : false;
  const up = proposal.priceWl > proposal.oldPrice;

  return (
    <div className="mt-4 rounded-lg border border-gem-400/25 bg-gem-400/6 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="gt-caption text-gem-400">{labels.openProposal}</p>
          <p className="mt-1.5 font-mono text-lg font-extrabold">
            {wl(proposal.oldPrice)}{" "}
            <span className={up ? "text-grass-400" : "text-lava-400"}>
              <Icon name="arrowRight" size={13} className="inline" /> {wl(proposal.priceWl)}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-ink-500">
            <span className="font-mono">{proposal.user.growId}</span> {labels.proposedBy} · {timeAgo(proposal.createdAt, locale)}
          </p>
        </div>

        <div className="text-right">
          <p className="font-mono text-2xl font-extrabold text-grass-400">
            {tally.approvals}
            <span className="text-sm text-ink-500">/{REQUIRED_APPROVALS}</span>
          </p>
          <p className="text-[11px] text-ink-500">{labels.approvals}</p>
        </div>
      </div>

      {proposal.note && (
        <p className="mt-3 rounded-md bg-black/20 px-3 py-2 text-xs italic text-ink-300">“{proposal.note}”</p>
      )}

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8">
        <div
          className="h-full rounded-full bg-gradient-to-r from-grass-400 to-gem-400 transition-all"
          style={{ width: `${tally.progress}%` }}
        />
      </div>
      <p className="mt-1.5 text-[11px] text-ink-500">
        {tally.remaining > 0
          ? labels.needMore.replace("{n}", String(tally.remaining))
          : labels.enough}
      </p>

      {/* Voting */}
      <div className="mt-4 flex flex-wrap gap-2">
        {!user ? (
          <Link href="/login" className="gt-btn gt-btn-blue gt-btn-sm">
            {labels.loginToVote}
          </Link>
        ) : isAdmin ? null : isOwn ? (
          <span className="chip">{labels.ownProposal}</span>
        ) : hasVoted ? (
          <span className="chip border-grass-400/30 bg-grass-400/10 text-grass-400">{labels.alreadyVoted}</span>
        ) : (
          <>
            <ActionForm action={votePriceAction} className="contents">
              <input type="hidden" name="proposalId" value={proposal.id} />
              <input type="hidden" name="approve" value="1" />
              <SubmitButton className="gt-btn gt-btn-sm" pendingLabel="...">
                <Icon name="check" size={13} />
                {labels.approve}
              </SubmitButton>
            </ActionForm>
            <ActionForm action={votePriceAction} className="contents">
              <input type="hidden" name="proposalId" value={proposal.id} />
              <input type="hidden" name="approve" value="0" />
              <SubmitButton className="gt-btn gt-btn-red gt-btn-sm" pendingLabel="...">
                <Icon name="close" size={13} />
                {labels.reject}
              </SubmitButton>
            </ActionForm>
          </>
        )}
      </div>

      {/* Staff decisions */}
      {isAdmin && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-white/8 pt-3">
          <span className="chip border-gold-400/30 bg-gold-400/10 text-gold-400">{labels.adminTitle}</span>
          <ActionForm action={adminResolveProposalAction} className="contents">
            <input type="hidden" name="proposalId" value={proposal.id} />
            <input type="hidden" name="approve" value="1" />
            <SubmitButton className="gt-btn gt-btn-blue gt-btn-sm">{labels.adminApproveNow}</SubmitButton>
          </ActionForm>
          <ActionForm action={adminResolveProposalAction} className="contents">
            <input type="hidden" name="proposalId" value={proposal.id} />
            <input type="hidden" name="approve" value="0" />
            <SubmitButton className="gt-btn gt-btn-blue gt-btn-sm">{labels.reject2}</SubmitButton>
          </ActionForm>
        </div>
      )}
    </div>
  );
}

/** Small badge showing how reliable the price is. */
export function PriceSourceBadge({
  source,
  estimated,
  labels,
}: {
  source: string;
  estimated: boolean;
  labels: GovernanceLabels;
}) {
  const meta = SOURCE_META[source] ?? SOURCE_META.SEED;
  return (
    <span className="flex items-center gap-1.5">
      <span className={`chip ${meta.className}`}>{labelOf(labels, meta.key)}</span>
      {estimated && (
        <span
          className="chip border-gold-400/30 bg-gold-400/10 text-gold-400"
          title={labels.estimatedTitle}
        >
          {labels.estimated}
        </span>
      )}
    </span>
  );
}
