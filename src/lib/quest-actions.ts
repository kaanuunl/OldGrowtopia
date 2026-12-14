"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { msg } from "@/lib/messages";
import { canDoQuests } from "@/lib/membership";
import { claimQuest, isQuestId } from "@/lib/quests";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import { describe, reportForged } from "@/lib/security-signals";
import type { FormState } from "@/lib/actions";

/** Claims a ready quest reward (Supporter and Super Supporter only). */
export async function claimQuestAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canDoQuests(user)) return { error: await msg("questsLocked") };

  const id = String(formData.get("questId") ?? "");
  if (!isQuestId(id)) {
    await reportForged(user, "claimQuestAction", `unknown quest ${describe(id)}`);
    return { error: await msg("questNotReady") };
  }
  const limited = rateLimit(`quest:${user.id}`, LIMITS.questClaim.limit, LIMITS.questClaim.windowMs, LIMITS.questClaim.blockMs);
  if (!limited.ok) return { error: await msg("questNotReady") };

  const result = await claimQuest(user, id);
  if (!result.ok) return { error: await msg(result.reason === "claimed" ? "questClaimed" : "questNotReady") };

  await recordSiteSecurityEvent({
    kind: "QUEST_REWARD",
    critical: true,
    userId: user.id,
    growId: user.growId,
    actor: user.growId,
    detail: `${id}: +${result.quarters / 4} OldToken`,
  });
  revalidatePath("/panel/quests");
  revalidatePath("/panel");
  return { ok: await msg("questRewarded", { n: result.quarters / 4 }) };
}
