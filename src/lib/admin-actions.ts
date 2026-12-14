"use server";

import { tokenBalance, parseTokens } from "@/lib/tokens";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { msg, formatMoment } from "@/lib/messages";
import { hashPassword, requireUser } from "@/lib/auth";
import { blindIndex, decrypt, encrypt } from "@/lib/crypto";
import { canActOn, canAssignRole, canEditAccount, isDeveloper, isStaff, rank, type Role } from "@/lib/roles";
import { deleteGamePeer, forgetGameModeration, gameModeration, gamePeersByNames, gameWorldsOwnedBy, queueGrant, renameGamePeer, runStaffGameAction, setGameMute, setGameRole, type OwnedWorld, type StaffActionOutcome } from "@/lib/game-db";
import { fill, staffModerationLabels } from "@/i18n/staff-moderation";
import { getT } from "@/i18n";
import { flushModerationOutbox, queueGameModeration } from "@/lib/moderation-sync";
import { BAN_LIFTED_KIND, STAFF_BAN_KIND, describe, reportEscalation, reportForged } from "@/lib/security-signals";
import { isReservedGrowId } from "@/lib/reserved-names";
import { growIdLooksTaken } from "@/lib/growid-guard";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import { staffSecurityLabels } from "@/i18n/staff-security";
import type { FormState } from "@/lib/actions";

/* ------------------------------------------------------------------ */
/* Authorization check and audit record                                */
/* ------------------------------------------------------------------ */

/**
 * Requires the caller to be staff (ADMIN or DEVELOPER).
 *
 * The management panel is only rendered for staff, so a player reaching
 * these actions sent a forged request: it is reported as proven tampering.
 */
async function requireStaff(action: string) {
  const user = await requireUser();
  if (!isStaff(user.role)) {
    await reportEscalation(user, action, "staff");
    throw new Error("FORBIDDEN");
  }
  return user;
}

/**
 * Finds the target and verifies that the actor is allowed to act on it.
 * Admins cannot act on each other, on a developer, or on themselves.
 */
/** Was the target found? The `ok` discriminant is required for TypeScript narrowing. */
type TargetResult =
  | { ok: false; error: string }
  | { ok: true; target: NonNullable<Awaited<ReturnType<typeof db.user.findUnique>>> };

async function resolveTarget(
  actor: { id: string; role: string },
  where: { id?: string; growId?: string },
  /** Account edits: developers and the founder may also edit their own account and the founder's (`canEditAccount`) */
  accountEdit = false,
): Promise<TargetResult> {
  const target = where.id
    ? await db.user.findUnique({ where: { id: where.id } })
    : await db.user.findUnique({ where: { growIdKey: (where.growId ?? "").toLowerCase() } });

  if (!target) return { ok: false, error: "userNotFound" };
  if (accountEdit && canEditAccount(actor, target)) return { ok: true, target };

  if (target.id === actor.id) {
    return { ok: false, error: "cannotActOnSelf" };
  }
  if (!canActOn(actor, target)) {
    return {
      ok: false,
      error: rank(target.role) >= rank(actor.role) ? "rankTooLow" : "noPermissionOnUser",
    };
  }

  return { ok: true, target };
}

async function writeLog(
  actorId: string,
  action: string,
  target: { id?: string | null; name?: string } = {},
  detail = "",
) {
  await db.adminLog.create({
    data: {
      actorId,
      action,
      targetId: target.id ?? null,
      targetName: target.name ?? "",
      detail,
    },
  });
}

/** Duration choices offered by the ban/mute forms (hours; "0" = permanent). */
const DURATION_HOURS = new Set(["0", "1", "24", "168", "720"]);

/** Duration option -> end date. "0" = permanent. */
function until(hours: string): Date | null {
  const h = Number(hours);
  if (!Number.isFinite(h) || h <= 0) return null;
  return new Date(Date.now() + h * 3600 * 1000);
}

/** "Until 1 January 2027" / "permanent" - in the active language. */
const describeUntil = async (date: Date | null) =>
  date ? msg("untilDate", { date: await formatMoment(date) }) : msg("untilPermanent");

/* ------------------------------------------------------------------ */
/* Banning                                                             */
/* ------------------------------------------------------------------ */

export async function banUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("banUserAction");
  const growId = String(formData.get("growId") ?? "").trim().slice(0, 64);
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200);
  const hours = String(formData.get("hours") ?? "0");
  if (!DURATION_HOURS.has(hours)) {
    await reportForged(actor, "banUserAction", `duration ${describe(hours)} is not offered by the form`);
    return { error: await msg("noPermission") };
  }
  const expires = until(hours);

  const found = await resolveTarget(actor, { growId });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;

  /*
   * The ban is written to the GAME too.
   *
   * Both sides read the same row: the game server refreshes it every 10
   * seconds and kicks the player in the game at that moment. The game copy goes through
   * the durable outbox: if MariaDB is down it is retried, never lost.
   */
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { sessionVersion: { increment: 1 }, banned: true, bannedUntil: expires, banReason: reason || null },
    });
    await queueGameModeration(tx, { userId: target.id, action: "BAN", until: expires, reason: reason || null });
    await tx.securityOutbox.create({
      data: {
        kind: STAFF_BAN_KIND,
        critical: true,
        userId: target.id,
        growId: target.growId,
        actor: actor.growId,
        detail: `Banned ${expires ? `until ${expires.toISOString()}` : "permanently"}${reason ? `: ${reason}` : ""}`.slice(0, 768),
      },
    });
  });
  await flushModerationOutbox().catch(() => 0);
  await writeLog(
    actor.id,
    "BAN",
    { id: target.id, name: target.growId },
    `${await describeUntil(expires)}${reason ? ` - ${reason}` : ""}`,
  );

  revalidatePath("/panel/admin");
  return { ok: await msg("userBanned", { growId: target.growId, until: await describeUntil(expires) }) };
}

export async function unbanUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("unbanUserAction");
  const found = await resolveTarget(actor, { id: String(formData.get("id") ?? "") });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;

  /*
    Lifting a ban clears BOTH sides: the site row and the game account
    (`peer.banned_until`). The game copy is durable (retried while MariaDB is
    down) and ordered after any pending ban, so an automatic ban queued during
    an outage cannot re-ban the player after this unban. The critical
    BAN_LIFTED event also resets the automatic-ban evidence window.
  */
  const gameBanned = (await gameModeration(target))?.banned ?? false;
  const previous = target.banned
    ? `${target.banReason ?? "no reason"}${target.bannedUntil ? ` (until ${target.bannedUntil.toISOString()})` : " (permanent)"}`
    : gameBanned
      ? "game ban only"
      : "";
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { banned: false, bannedUntil: null, banReason: null },
    });
    await queueGameModeration(tx, { userId: target.id, action: "UNBAN" });
    if (previous) {
      await tx.securityOutbox.create({
        data: {
          kind: BAN_LIFTED_KIND,
          critical: true,
          userId: target.id,
          growId: target.growId,
          actor: actor.growId,
          detail: `Ban lifted on the website and in the game; previous: ${previous}`.slice(0, 768),
        },
      });
    }
  });
  await flushModerationOutbox().catch(() => 0);
  forgetGameModeration(target.id);
  await writeLog(actor.id, "UNBAN", { id: target.id, name: target.growId });

  revalidatePath("/panel/admin");
  return { ok: await msg("userUnbanned", { growId: target.growId }) };
}

/* ------------------------------------------------------------------ */
/* Muting                                                              */
/* ------------------------------------------------------------------ */

export async function muteUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("muteUserAction");
  const growId = String(formData.get("growId") ?? "").trim().slice(0, 64);
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200);
  const hours = String(formData.get("hours") ?? "24");
  if (!DURATION_HOURS.has(hours)) {
    await reportForged(actor, "muteUserAction", `duration ${describe(hours)} is not offered by the form`);
    return { error: await msg("noPermission") };
  }
  const expires = until(hours);

  const found = await resolveTarget(actor, { growId });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;

  const mutedUntil = expires ?? new Date(Date.now() + 100 * 365 * 86400 * 1000);
  await db.user.update({ where: { id: target.id }, data: { mutedUntil } });
  /* A mute also applies in the game - chat is closed in the game. */
  await setGameMute(target.growId, expires ?? "forever");
  await writeLog(
    actor.id,
    "MUTE",
    { id: target.id, name: target.growId },
    `${await describeUntil(expires)}${reason ? ` - ${reason}` : ""}`,
  );

  revalidatePath("/panel/admin");
  return { ok: await msg("userMuted", { growId: target.growId, until: await describeUntil(expires) }) };
}

export async function unmuteUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("unmuteUserAction");
  const found = await resolveTarget(actor, { id: String(formData.get("id") ?? "") });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;

  await db.user.update({ where: { id: target.id }, data: { mutedUntil: null } });
  await setGameMute(target.growId, null);
  await writeLog(actor.id, "UNMUTE", { id: target.id, name: target.growId });

  revalidatePath("/panel/admin");
  return { ok: await msg("userUnmuted", { growId: target.growId }) };
}

/* ------------------------------------------------------------------ */
/* Role change                                                         */
/* ------------------------------------------------------------------ */

export async function setRoleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("setRoleAction");
  const role = String(formData.get("role") ?? "") as Role;

  if (!["PLAYER", "ADMIN", "DEVELOPER"].includes(role)) {
    await reportForged(actor, "setRoleAction", `unknown role ${describe(role)}`);
    return { error: await msg("roleInvalid") };
  }
  if (!canAssignRole(actor.role, role)) {
    // The role buttons only list roles below the actor's own rank
    await reportEscalation(actor, `setRoleAction(${role})`, role === "DEVELOPER" ? "founder" : "staff");
    return { error: await msg("roleTooHigh") };
  }

  const found = await resolveTarget(actor, { id: String(formData.get("id") ?? "") });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;

  // A role change ends every open session: the old pages carry the old powers
  await db.user.update({ where: { id: target.id }, data: { role, sessionVersion: { increment: 1 } } });
  /*
   * The role is written to the game's record too.
   *
   * The role already travels in the signed token on every login; this write is
   * so that a change made WHILE THE PLAYER IS IN THE GAME also shows in the
   * record - otherwise the old role would be written back when they leave the game.
   */
  await setGameRole(target.growId, role);
  await writeLog(actor.id, "ROLE", { id: target.id, name: target.growId }, `${target.role} -> ${role}`);

  revalidatePath("/panel/admin");
  return { ok: await msg("roleSet", { growId: target.growId, role }) };
}

/* ------------------------------------------------------------------ */
/* Deleting a member                                                   */
/* ------------------------------------------------------------------ */

/**
 * Deletes a member for good: the website account (its sessions, tickets,
 * listings... follow by cascade) and the game account. Developers and the
 * founder only, never on an equal or higher rank (so nobody can delete the
 * founder), and only after the GrowID is typed again.
 */
export async function deleteUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("deleteUserAction");
  if (!isDeveloper(actor.role)) {
    await reportEscalation(actor, "deleteUserAction", "founder");
    return { error: await msg("noPermissionOnUser") };
  }
  const found = await resolveTarget(actor, { id: String(formData.get("id") ?? "") });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;
  if (String(formData.get("confirm") ?? "").trim().toLowerCase() !== target.growIdKey) return { error: await msg("userNotFound") };

  await deleteGamePeer(target.growId).catch(() => false);
  await writeLog(actor.id, "DELETE", { name: target.growId }, `Member deleted: ${target.growId} (${target.role})`);
  /* The GrowID stays taken: nobody can register it later and pass as the deleted member */
  await db.$transaction([
    db.deletedGrowId.upsert({ where: { growIdKey: target.growIdKey }, create: { growIdKey: target.growIdKey, growId: target.growId }, update: {} }),
    db.user.delete({ where: { id: target.id } }),
  ]);

  revalidatePath("/panel/admin");
  return { ok: `${target.growId} deleted.` };
}

/* ------------------------------------------------------------------ */
/* User editing (GrowID / OldToken / email / password)                 */
/* ------------------------------------------------------------------ */

const growIdSchema = z
  .string()
  .trim()
  .min(3, "growIdMin")
  .max(18, "growIdMax")
  .regex(/^[A-Za-z0-9_]+$/, "growIdChars");

/**
 * Edits a user's details as staff.
 * Fields left blank are not touched. Every change is written to the audit log.
 */
export async function editUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("editUserAction");

  const found = await resolveTarget(actor, { id: String(formData.get("id") ?? "") }, true);
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;

  const newGrowId = String(formData.get("growId") ?? "").trim();
  const tokensRaw = String(formData.get("oldTokens") ?? "").trim();
  const gemsRaw = String(formData.get("gemsAdd") ?? "").trim();
  const newEmail = String(formData.get("email") ?? "").trim().toLowerCase();
  const newPassword = String(formData.get("password") ?? "");
  const clearEmail = formData.get("clearEmail") === "1";

  // Check before any write, including a GrowID rename in the game database.
  const credentialRequested = Boolean(newPassword) || clearEmail ||
    (Boolean(newEmail) && blindIndex(newEmail) !== target.emailKey);
  if (credentialRequested && !isDeveloper(actor.role)) {
    await reportEscalation(actor, "editUserAction:credentials", "founder");
    return { error: await msg("noPermission") };
  }
  /*
    The system account's (FOUNDER) email and password never change from the
    site, whoever asks: a taken-over developer account must not be a way into
    it. Its password lives only on the VPS (shared/system-account.txt).
  */
  if (credentialRequested && target.role === "FOUNDER") {
    await reportEscalation(actor, "editUserAction:system-account-credentials", "founder");
    return { error: await msg("noPermission") };
  }

  const data: Record<string, unknown> = {};
  const changes: string[] = [];

  /* --- GrowID --- */
  // The system account keeps its name: the base worlds are found by it (special_world_owner)
  if (newGrowId && newGrowId !== target.growId && target.role === "FOUNDER") return { error: await msg("noPermission") };
  if (newGrowId && newGrowId !== target.growId) {
    const parsed = growIdSchema.safeParse(newGrowId);
    if (!parsed.success) return { error: await msg(parsed.error.issues[0].message) };
    if (isReservedGrowId(newGrowId) || (await growIdLooksTaken(newGrowId, target.id))) return { error: await msg("growIdAlreadyUsed", { growId: newGrowId }) };

    const taken = await db.user.findUnique({ where: { growIdKey: newGrowId.toLowerCase() } });
    if (taken && taken.id !== target.id) return { error: await msg("growIdAlreadyUsed", { growId: newGrowId }) };

    /*
     * The name must change IN THE GAME too.
     *
     * Game login is done by NAME: if the old row stays in place, when the
     * player logs in with the new name an empty account would be created, and
     * their gems and inventory would remain on the old row. If it cannot be
     * written in the game (the name belongs to someone else there) we do not change it
     * on the site either - the two sides must not diverge.
     */
    if (!(await renameGamePeer(target.growId, newGrowId))) {
      return { error: await msg("growIdAlreadyUsed", { growId: newGrowId }) };
    }

    data.growId = newGrowId;
    data.growIdKey = newGrowId.toLowerCase();
    changes.push(`GrowID: ${target.growId} -> ${newGrowId}`);
  }

  /* --- OldToken --- */
  // The form always sends the current balance; only a different value is a change
  if (tokensRaw !== "" && tokensRaw !== String(tokenBalance(target))) {
    const tokens = parseTokens(tokensRaw);
    if (tokens === null || tokens > 1_000_000) {
      return { error: await msg("tokensRange") };
    }
    /**
     * OldToken is under the founder's authority only.
     *
     * Admins can manage users but cannot mint currency; otherwise every admin
     * could hand out unlimited balance to their circle.
     */
    if (!isDeveloper(actor.role)) {
      return { error: await msg("tokensFounderOnly") };
    }
    if (tokens !== tokenBalance(target)) {
      data.oldTokens = Math.floor(tokens);
      data.tokenCents = Math.round(tokens * 100) % 100;
      data.tokenQuarters = 0;
      changes.push(`OldToken: ${tokenBalance(target)} -> ${tokens}`);
    }
  }

  /* --- Gems (added to the game balance through the delivery queue; developers and the founder) --- */
  let gemsAdd = 0;
  if (gemsRaw !== "" && gemsRaw !== "0") {
    const n = Number(gemsRaw);
    if (!Number.isInteger(n) || Math.abs(n) > 100_000_000) return { error: await msg("tokensRange") };
    if (!isDeveloper(actor.role)) return { error: await msg("tokensFounderOnly") };
    gemsAdd = n;
    changes.push(`Gems: ${n > 0 ? "+" : ""}${n}`);
  }

  /* --- Email --- */
  if (clearEmail) {
    if (target.email) {
      data.email = null;
      data.emailKey = null;
      data.emailVerified = false;
      data.otpEnabled = false;
      changes.push(await msg("emailRemovedLog"));
    }
  } else if (newEmail) {
    const valid = z.string().email().safeParse(newEmail);
    if (!valid.success) return { error: await msg("emailInvalid") };

    const key = blindIndex(newEmail);
    const taken = await db.user.findFirst({ where: { emailKey: key, NOT: { id: target.id } } });
    if (taken) return { error: await msg("emailTaken") };

    if (key !== target.emailKey) {
      data.email = encrypt(newEmail);
      data.emailKey = key;
      // When the email changes, verification is reset
      data.emailVerified = false;
      data.otpEnabled = false;
      changes.push(await msg("emailChangedLog"));
    }
  }

  /* --- Password --- */
  if (newPassword) {
    if (newPassword.length < 8) return { error: await msg("passwordMin") };
    if (newPassword.length > 128) return { error: await msg("passwordMax") };
    data.password = await hashPassword(newPassword);
    changes.push(await msg("passwordResetLog"));
  }

  if (changes.length === 0) return { error: await msg("noChanges") };
  const credentialsChanged = data.password !== undefined || data.email !== undefined;
  if (credentialsChanged) data.sessionVersion = { increment: 1 };

  /* Only gems: nothing to write on the site */
  if (Object.keys(data).length === 0) {
    if (!(await queueGrant({ growId: target.growId, gems: gemsAdd, reason: `staff:${actor.growId}` }))) return { error: await msg("gameUnreachable") };
    await writeLog(actor.id, "EDIT", { id: target.id, name: target.growId }, changes.join(" · "));
    revalidatePath("/panel");
    return { ok: await msg("changesApplied", { growId: target.growId, changes: changes.join(", ") }) };
  }

  /*
    The balance is written as an absolute value; the condition makes sure it
    is still the value the founder saw (a purchase in between would otherwise
    be silently overwritten).
  */
  const written = await db.$transaction(async (tx) => {
    const result = await tx.user.updateMany({
      where: { id: target.id, ...(data.oldTokens !== undefined ? { oldTokens: target.oldTokens, tokenQuarters: target.tokenQuarters, tokenCents: target.tokenCents } : {}) },
      data,
    });
    if (result.count === 1 && credentialsChanged) {
      await tx.emailOtp.deleteMany({ where: { userId: target.id } });
      const notice = staffSecurityLabels(target.locale);
      await tx.notification.create({ data: {
        userId: target.id, kind: "SYSTEM", key: "staffCredentialsChanged",
        title: notice.changedTitle, body: notice.changedBody, href: "/panel/settings",
      } });
    }
    return result;
  });
  if (written.count !== 1) return { error: await msg("balanceChanged") };
  if (gemsAdd !== 0 && !(await queueGrant({ growId: data.growId ? String(data.growId) : target.growId, gems: gemsAdd, reason: `staff:${actor.growId}` }))) {
    return { error: await msg("gameUnreachable") };
  }
  if (credentialsChanged) {
    const fields = [data.password !== undefined && "password", data.email !== undefined && "recovery email"].filter(Boolean).join(", ");
    await recordSiteSecurityEvent({
      kind: "STAFF_CREDENTIALS_CHANGED", critical: true, userId: target.id,
      growId: target.growId, actor: actor.growId,
      detail: `Founder updated account credentials: ${fields}. Existing sessions and pending verification codes revoked.`,
    });
  }
  await writeLog(actor.id, "EDIT", { id: target.id, name: target.growId }, changes.join(" · "));

  revalidatePath("/panel");
  revalidatePath("/panel/admin");
  return { ok: await msg("changesApplied", { growId: target.growId, changes: changes.join(", ") }) };
}

/* ------------------------------------------------------------------ */
/* Kick, freeze, nuke (carried out by the game: staff_queue)           */
/* ------------------------------------------------------------------ */

async function outcomeText(outcome: StaffActionOutcome | null, growId: string): Promise<FormState> {
  const l = staffModerationLabels((await getT()).locale);
  if (!outcome) return { error: l.gameDown };
  if (outcome.status === "DONE") return { ok: fill(l.done, { growId }) };
  if (outcome.status === "PENDING") return { ok: l.pending };
  if (outcome.status === "OFFLINE") return { error: fill(l.offline, { growId }) };
  return { error: fill(l.failed, { growId, note: outcome.note }) };
}

/**
 * KICK: out of the game, out of every website session, and - when the
 * account is linked - out of the Discord server (the bot does it within 15 s;
 * they can join again). Below the actor's rank only, like a ban.
 */
export async function kickUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("kickUserAction");
  const found = await resolveTarget(actor, { id: String(formData.get("id") ?? "") });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;
  const l = staffModerationLabels((await getT()).locale);

  const game = await runStaffGameAction({ action: "KICK", growId: target.growId, actor: actor.growId, actorRole: actor.role });
  await db.user.update({ where: { id: target.id }, data: { sessionVersion: { increment: 1 } } });
  const parts = [game?.status === "DONE" ? l.kickedGame : null, l.kickedSite];
  if (target.discordId) {
    await db.discordKick.create({ data: { discordId: target.discordId, growId: target.growId, reason: `kicked by ${actor.growId}` } });
    parts.push(l.kickedDiscord);
  }
  await writeLog(actor.id, "KICK", { id: target.id, name: target.growId }, parts.filter(Boolean).join(", "));
  revalidatePath("/panel");
  return { ok: fill(l.kicked, { growId: target.growId, parts: parts.filter(Boolean).join(", ") }) };
}

/** FREEZE / UNFREEZE in the game (a player who is in the game; below the actor's rank). */
export async function freezeUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("freezeUserAction");
  const found = await resolveTarget(actor, { id: String(formData.get("id") ?? "") });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;
  const unfreeze = formData.get("unfreeze") === "1";
  const minutes = Math.min(1440, Math.max(1, Math.trunc(Number(formData.get("minutes") ?? 5)) || 5));
  const outcome = await runStaffGameAction({ action: unfreeze ? "UNFREEZE" : "FREEZE", growId: target.growId, seconds: minutes * 60, actor: actor.growId, actorRole: actor.role });
  if (outcome?.status === "DONE") await writeLog(actor.id, unfreeze ? "UNFREEZE" : "FREEZE", { id: target.id, name: target.growId }, unfreeze ? "" : `${minutes} min`);
  return outcomeText(outcome, target.growId);
}

/** NUKE / UNNUKE one of the player's own worlds (below the actor's rank). */
export async function nukeWorldAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireStaff("nukeWorldAction");
  const found = await resolveTarget(actor, { id: String(formData.get("id") ?? "") });
  if (!found.ok) return { error: await msg(found.error) };
  const { target } = found;
  const l = staffModerationLabels((await getT()).locale);
  const world = String(formData.get("world") ?? "").trim().toUpperCase().slice(0, 24);
  const unnuke = formData.get("unnuke") === "1";
  const owned = await gameWorldsOwnedBy(target.growId);
  if (!owned) return { error: l.gameDown };
  if (!owned.some((w) => w.name.toUpperCase() === world)) return { error: l.notOwned };
  const outcome = await runStaffGameAction({ action: unnuke ? "UNNUKE" : "NUKE", world, actor: actor.growId, actorRole: actor.role });
  if (outcome?.status === "DONE") await writeLog(actor.id, unnuke ? "UNNUKE" : "NUKE", { id: target.id, name: target.growId }, world);
  revalidatePath("/panel");
  return outcomeText(outcome, world);
}

/** The worlds a player owns, for the staff edit panel (null: the game database can't be reached; [] for someone staff can't act on). */
export async function userWorldsAction(id: string): Promise<OwnedWorld[] | null> {
  const actor = await requireStaff("userWorldsAction");
  const found = await resolveTarget(actor, { id: String(id).slice(0, 64) });
  if (!found.ok) return [];
  return gameWorldsOwnedBy(found.target.growId);
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export async function searchUsersAction(query: string) {
  await requireStaff("searchUsersAction");
  const q = String(query ?? "").trim().slice(0, 64);

  const rows = await db.user.findMany({
    where: q ? { growId: { contains: q } } : {},
    orderBy: { createdAt: "desc" },
    take: 25,
    select: {
      id: true,
      growId: true,
      email: true,
      emailVerified: true,
      role: true,
      plan: true,
      banned: true,
      bannedUntil: true,
      banReason: true,
      mutedUntil: true,
      oldTokens: true, tokenQuarters: true, tokenCents: true,
      worldLocks: true,
      level: true,
      createdAt: true,
      lastSeen: true,
    },
  });

  /*
   * Game status from the MAIN SOURCE.
   *
   * Level and gems are produced in the game; showing the site's mirror in the
   * panel misled staff. Everything is read with a single query, and if the game
   * is down the list still works (the map comes back empty).
   */
  const inGame = await gamePeersByNames(rows.map((u) => u.growId));

  // Emails are stored encrypted; they are shown to staff decrypted
  return rows.map((u) => {
    const peer = inGame.get(u.growId.toLowerCase());
    return {
      ...u,
      email: decrypt(u.email),
      level: peer?.level ?? u.level,
      gems: peer?.gems ?? 0,
      /** Is the player in the game right now - `lastSeen` measures site visits, this measures the game. */
      inGame: peer?.online ?? false,
      /** Has the account ever entered the game. */
      hasGameAccount: peer !== undefined,
    };
  });
}

export type AdminUserRow = Awaited<ReturnType<typeof searchUsersAction>>[number];
