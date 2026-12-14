import Link from "next/link";
import { ActionForm } from "@/components/form";
import { TokenIcon } from "@/components/logo";
import { sendTokensAction } from "@/lib/transfer-actions";
import { num } from "@/lib/format";

export type TransferLabels = {
  title: string;
  noteFriends: string;
  noteStaff: string;
  locked: string;
  seePlans: string;
  friend: string;
  growId: string;
  amount: string;
  send: string;
  sending: string;
  noFriends: string;
};

/**
 * "Send OldToken" box on the OldToken page (/panel/store).
 *
 * Super Supporter members pick one of their Super Supporter friends; staff type any GrowID.
 * The server action checks every rule again (transfer-actions.ts).
 */
export function TokenTransfer({
  rule,
  friends,
  balance,
  labels,
}: {
  rule: "ANYONE" | "PLAN_FRIENDS" | null;
  /** Friends who can receive (Super Supporter), for the Super Supporter picker. */
  friends: string[];
  balance: number;
  labels: TransferLabels;
}) {
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-bold">{labels.title}</h2>
        </div>
        <span className="flex items-center gap-1.5 rounded-lg border border-gold-400/25 bg-gold-400/8 px-2.5 py-1.5 font-mono text-xs font-bold text-gold-400">
          <TokenIcon size={16} />
          {num(balance)}
        </span>
      </div>

      {!rule ? (
        <Link href="/panel/plan" className="mt-3 inline-block text-xs font-semibold text-gold-400 hover:underline">
          {labels.seePlans}
        </Link>
      ) : rule === "PLAN_FRIENDS" && friends.length === 0 ? (
        <p className="mt-3 text-sm text-ink-500">{labels.noFriends}</p>
      ) : (
        <ActionForm
          action={sendTokensAction}
          submitLabel={labels.send}
          pendingLabel={labels.sending}
          className="mt-4 flex flex-wrap items-end gap-3"
          submitClassName="gt-btn"
          resetOnSuccess
          successAnimation={<TokenIcon size={36} />}
        >
          <div className="min-w-48 flex-1">
            <label className="label" htmlFor="transfer-to">
              {rule === "ANYONE" ? labels.growId : labels.friend}
            </label>
            {rule === "ANYONE" ? (
              <input id="transfer-to" name="to" required maxLength={32} autoComplete="off" className="field" />
            ) : (
              <select id="transfer-to" name="to" required className="field">
                {friends.map((name) => (
                  <option key={name} value={name} className="bg-night-850">
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="w-32">
            <label className="label" htmlFor="transfer-amount">
              {labels.amount}
            </label>
            <input id="transfer-amount" name="amount" inputMode="numeric" required className="field font-mono" />
          </div>
        </ActionForm>
      )}
    </section>
  );
}
