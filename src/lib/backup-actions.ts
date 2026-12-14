"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { comparePassword, requireUser } from "@/lib/auth";
import { isDeveloper } from "@/lib/roles";
import { getLocale } from "@/i18n";
import { backupLabels } from "@/i18n/backups";
import { rateLimit } from "@/lib/rate-limit";
import { reportEscalation } from "@/lib/security-signals";
import { RESTORE_PARTS, backupBusy, isBackupId, writeBackupRequest, type RestorePart } from "@/lib/backups";
import type { FormState } from "@/lib/actions";

/*
 * BACKUP REQUESTS (founder only). The backup agent does the work; these only
 * check who asks and write the signed request (src/lib/backups.ts).
 */

async function founder(action: string) {
  const user = await requireUser();
  const l = backupLabels(await getLocale());
  if (!isDeveloper(user.role)) {
    await reportEscalation(user, action, "founder");
    return { user: null, l };
  }
  return { user, l };
}

export async function requestBackupNowAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  const { user, l } = await founder("requestBackupNowAction");
  if (!user) return { error: l.founderOnly };
  if (!rateLimit(`backup:${user.id}`, 4, 10 * 60_000, 10 * 60_000).ok) return { error: l.throttled };
  if (backupBusy()) return { error: l.busy };
  writeBackupRequest({ action: "backup", by: user.growId });
  await db.adminLog.create({ data: { actorId: user.id, action: "BACKUP_REQUEST", detail: "manual backup" } });
  revalidatePath("/panel/admin/backups");
  return { ok: l.backupQueued };
}

/**
 * A rollback replaces live data, so the password is asked again: a stolen
 * session alone cannot do it. The typed word keeps it from being a misclick.
 */
export async function requestRestoreAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user, l } = await founder("requestRestoreAction");
  if (!user) return { error: l.founderOnly };
  if (!rateLimit(`restore:${user.id}`, 3, 10 * 60_000, 15 * 60_000).ok) return { error: l.throttled };

  const backup = String(formData.get("backup") ?? "");
  if (!isBackupId(backup)) return { error: l.unknownBackup };
  const parts = RESTORE_PARTS.filter((p) => formData.get(`part-${p}`) === "1") as RestorePart[];
  if (parts.length === 0) return { error: l.noParts };
  const word = String(formData.get("confirm") ?? "").trim().toLocaleUpperCase("tr-TR");
  if (word !== l.confirmWord.toLocaleUpperCase("tr-TR") && word !== "ROLLBACK") return { error: l.wrongConfirm };
  if (!(await comparePassword(String(formData.get("password") ?? "").slice(0, 1024), user.password))) return { error: l.wrongPassword };
  if (backupBusy()) return { error: l.busy };

  writeBackupRequest({ action: "restore", backup, parts, by: user.growId });
  await db.adminLog.create({ data: { actorId: user.id, action: "RESTORE_REQUEST", detail: `${backup}: ${parts.join(",")}`.slice(0, 190) } });
  revalidatePath("/panel/admin/backups");
  return { ok: l.requested };
}
