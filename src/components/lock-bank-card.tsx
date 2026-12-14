import { db } from "@/lib/db";
import { WALLET_CAP } from "@/lib/ledger";
import { num, wl } from "@/lib/format";
import { ActionForm } from "@/components/form";
import { depositToBankAction, withdrawFromBankAction } from "@/lib/lock-bank";
import { lockBankLabels } from "@/i18n/lock-bank";

/**
 * The World Lock Bank on the website (src/lib/lock-bank.ts): the backpack (the lock wallet) and
 * the bank side by side, and the two moves between them. On the OldDice page and the market.
 */
export async function LockBankCard({ userId, locale }: { userId: string; locale: string }) {
  const l = lockBankLabels(locale as Parameters<typeof lockBankLabels>[0]);
  const user = await db.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
  const wallet = user?.worldLocks ?? 0;
  const bank = user?.lockBank ?? 0;
  const room = Math.max(0, WALLET_CAP - wallet);

  const form = (action: typeof depositToBankAction, label: string) => (
    <ActionForm action={action} submitLabel={label} pendingLabel={l.working} resetOnSuccess className="flex flex-wrap items-end gap-2" submitClassName="gt-btn gt-btn-sm">
      <label className="text-xs text-ink-400">
        {l.amount}
        <input name="amount" inputMode="numeric" pattern="\d{1,8}" required className="field mt-1 w-28 font-mono text-sm" />
      </label>
      <select name="unit" defaultValue="WL" className="field w-24 text-sm" aria-label="WL / DL / BGL">
        <option value="WL">WL</option>
        <option value="DL">DL</option>
        <option value="BGL">BGL</option>
      </select>
    </ActionForm>
  );

  return (
    <section className="gt-panel p-4" id="wl-bank">
      <div className="flex items-center gap-2">
        {/* The game's Safe Vault (item 8878): the bank's picture here and in the game's window */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/items/id/8878.png" alt="" width={28} height={28} className="[image-rendering:pixelated]" />
        <h2 className="gt-h2">{l.title}</h2>
      </div>
      <p className="mt-1 text-xs text-ink-400">{l.note}</p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-black/20 p-2">
          <dt className="text-[11px] text-ink-400">{l.backpack}</dt>
          <dd className="font-mono text-sm font-bold text-ink-100" title={`${num(wallet)} WL`}>{wl(wallet)}</dd>
        </div>
        <div className="rounded-lg bg-black/20 p-2">
          <dt className="text-[11px] text-ink-400">{l.bank}</dt>
          <dd className="font-mono text-sm font-bold text-grass-300" title={`${num(bank)} WL`}>{wl(bank)}</dd>
        </div>
        <div className="rounded-lg bg-black/20 p-2">
          <dt className="text-[11px] text-ink-400">{l.room}</dt>
          <dd className="font-mono text-sm font-bold text-ink-300" title={`${num(room)} WL`}>{wl(room)}</dd>
        </div>
      </dl>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {form(depositToBankAction, l.deposit)}
        {form(withdrawFromBankAction, l.withdraw)}
      </div>
    </section>
  );
}
