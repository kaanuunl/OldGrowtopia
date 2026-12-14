"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { lockBankLabels } from "@/i18n/lock-bank";
import { bankCredit, bankSpend, credit, runLedger, spend } from "@/lib/ledger";
import { flushLockDeltas } from "@/lib/lock-sync";
import type { FormState } from "@/lib/actions";

/*
  THE WORLD LOCK BANK on the website (User.lockBank; the game's window: wrench yourself > World
  Lock Bank, settled by src/lib/wl-bank.ts). The wallet (User.worldLocks) IS the backpack's locks
  (src/lib/lock-sync.ts) and holds at most 200 of each lock (WALLET_CAP); the bank keeps the rest.

    deposit   wallet -> bank: the locks leave the backpack through the lock wallet
    withdraw  bank -> wallet: the locks go into the backpack, as far as it has room

  Chance games pay into the wallet first and the rest into the bank, and take bets from the bank
  when the wallet runs out (src/lib/games-play.ts).
*/

const UNITS = { WL: 1, DL: 100, BGL: 10_000 } as const;

function amountOf(formData: FormData): number | null {
  const unit = String(formData.get("unit") ?? "WL") as keyof typeof UNITS;
  const n = Number(String(formData.get("amount") ?? "").trim());
  if (!Object.hasOwn(UNITS, unit) || !Number.isInteger(n) || n < 1 || n > 10_000_000) return null;
  const wls = n * UNITS[unit];
  return Number.isSafeInteger(wls) && wls <= 2_000_000_000 ? wls : null;
}

async function move(formData: FormData, deposit: boolean): Promise<FormState> {
  const user = await requireUser();
  const l = lockBankLabels((await getT()).locale);
  const wls = amountOf(formData);
  if (wls === null) return { error: l.invalid };
  const res = await runLedger(() =>
    db.$transaction(async (tx) => {
      if (deposit) {
        await spend(tx, user.id, "worldLocks", wls); // @note leaves the backpack through the lock wallet
        await bankCredit(tx, user.id, wls);
      } else {
        await bankSpend(tx, user.id, wls);
        await credit(tx, user.id, "worldLocks", wls); // @note "full" when the backpack can't take them
      }
      await tx.activityLog.create({
        data: { userId: user.id, kind: "WL", message: deposit ? `${wls} World Locks moved into the World Lock Bank` : `${wls} World Locks taken out of the World Lock Bank` },
      });
    }),
  );
  void flushLockDeltas().catch(() => 0);
  if (!res.ok) {
    if (res.reason === "insufficient") return { error: deposit ? l.notInWallet : l.notInBank };
    if (res.reason === "full") return { error: l.full };
    return { error: l.failed };
  }
  revalidatePath("/panel/games");
  revalidatePath("/market");
  return { ok: (deposit ? l.deposited : l.withdrew).replace("{n}", wls.toLocaleString("en-US")) };
}

export async function depositToBankAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return move(formData, true);
}

export async function withdrawFromBankAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return move(formData, false);
}
