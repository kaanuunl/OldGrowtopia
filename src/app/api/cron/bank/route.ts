import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { settleWlBank } from "@/lib/wl-bank";
import { syncLocks } from "@/lib/lock-sync";
import { resetFullLimitsOnce } from "@/lib/games";

export const dynamic = "force-dynamic";

/**
 * The World Lock Bank job - `src/instrumentation.ts` calls it every 5 seconds:
 * the game's deposits and withdrawals are settled against the website balance
 * and every balance is mirrored back to the game (src/lib/wl-bank.ts), and the
 * one lock wallet is kept in step with the backpacks (src/lib/lock-sync.ts).
 * Only the server itself (AUTH_SECRET header) can call it.
 */
export async function POST(req: Request) {
  const secret = process.env.AUTH_SECRET ?? "";
  const given = req.headers.get("x-cron-secret") ?? "";
  const expected = Buffer.from(secret);
  const supplied = Buffer.from(given);
  const ok = expected.length > 0 && supplied.length === expected.length && timingSafeEqual(supplied, expected);
  if (!ok) return new NextResponse(null, { status: 404 });
  const bank = await settleWlBank().catch(() => null);
  const locks = await syncLocks().catch(() => null); // @note one lock wallet: backpack <-> website balance
  await resetFullLimitsOnce().catch(() => 0); // @note once: used-up daily loss limits start from zero
  return NextResponse.json({ bank, locks });
}
