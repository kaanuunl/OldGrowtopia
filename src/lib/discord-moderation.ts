import "server-only";
import { db } from "@/lib/db";
import { canActOn, isStaff, rank } from "@/lib/roles";
import { forgetGameModeration, gameModeration, setGameMute, writeGameBan } from "@/lib/game-db";
import { flushModerationOutbox, queueGameModeration } from "@/lib/moderation-sync";
import { BAN_LIFTED_KIND, STAFF_BAN_KIND } from "@/lib/security-signals";

/**
 * MODERATION FROM DISCORD (the bot's /ban /unban /mute /unmute /kick).
 *
 * The same rules and the same effects as the staff panel
 * (src/lib/admin-actions.ts): only staff, only on a lower rank, never on
 * themselves; a ban goes to the site and through the durable outbox to the
 * game, a mute to both, every decision into the AdminLog. The actor is the
 * site account linked to the Discord account that typed the command - Discord
 * roles prove nothing on their own.
 *
 * A kick has no site-to-game channel of its own: it is a one-minute game ban,
 * which the game applies within 10 seconds (the player is thrown out and may
 * come back a minute later). The site account is not touched.
 */

export type DiscordAction = "ban" | "unban" | "mute" | "unmute" | "kick";
export const DISCORD_ACTIONS: readonly DiscordAction[] = ["ban", "unban", "mute", "unmute", "kick"];

const KICK_MS = 60_000;
/** A permanent site mute is stored this far ahead (as in admin-actions). */
const PERMANENT_MUTE_MS = 100 * 365 * 86400_000;
const MAX_MINUTES = 10 * 365 * 24 * 60;

type Result = { ok: boolean; message: string };

const describeUntil = (until: Date | null) => (until ? `until ${until.toISOString().slice(0, 16).replace("T", " ")} UTC` : "permanently");

export async function moderateFromDiscord(input: {
  actorDiscordId: string;
  action: DiscordAction;
  growId: string;
  minutes: number;
  reason: string;
}): Promise<Result> {
  const actor = await db.user.findFirst({ where: { discordId: input.actorDiscordId } });
  if (!actor || !isStaff(actor.role)) return { ok: false, message: "Only staff with a linked OldGrowtopia account can do that." };

  const name = input.growId.trim().toLowerCase();
  const target = /^[a-z0-9_]{3,18}$/.test(name) ? await db.user.findUnique({ where: { growIdKey: name } }) : null;
  if (!target) return { ok: false, message: `No player called ${input.growId.slice(0, 18)}.` };
  if (target.id === actor.id) return { ok: false, message: "You can't do that to yourself." };
  if (!canActOn(actor, target))
    return { ok: false, message: rank(target.role) >= rank(actor.role) ? `${target.growId} has the same rank as you or higher.` : "You have no permission on that player." };

  const reason = input.reason.trim().slice(0, 200);
  const minutes = Math.max(0, Math.min(MAX_MINUTES, Math.floor(Number(input.minutes) || 0)));
  const until = minutes > 0 ? new Date(Date.now() + minutes * 60_000) : null;
  const log = (action: string, detail = "") =>
    db.adminLog.create({ data: { actorId: actor.id, action, targetId: target.id, targetName: target.growId, detail: `${detail}${detail ? " " : ""}(Discord)`.slice(0, 500) } });

  switch (input.action) {
    case "ban": {
      /* As banUserAction: the site row, the game copy through the outbox, a critical security event */
      await db.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.id },
          data: { sessionVersion: { increment: 1 }, banned: true, bannedUntil: until, banReason: reason || null },
        });
        await queueGameModeration(tx, { userId: target.id, action: "BAN", until, reason: reason || null });
        await tx.securityOutbox.create({
          data: {
            kind: STAFF_BAN_KIND,
            critical: true,
            userId: target.id,
            growId: target.growId,
            actor: actor.growId,
            detail: `Banned from Discord ${until ? `until ${until.toISOString()}` : "permanently"}${reason ? `: ${reason}` : ""}`.slice(0, 768),
          },
        });
      });
      await flushModerationOutbox().catch(() => 0);
      await log("BAN", `${describeUntil(until)}${reason ? ` - ${reason}` : ""}`);
      return { ok: true, message: `${target.growId} is banned ${describeUntil(until)}.` };
    }
    case "unban": {
      const gameBanned = (await gameModeration(target))?.banned ?? false;
      const previous = target.banned
        ? `${target.banReason ?? "no reason"}${target.bannedUntil ? ` (until ${target.bannedUntil.toISOString()})` : " (permanent)"}`
        : gameBanned
          ? "game ban only"
          : "";
      await db.$transaction(async (tx) => {
        await tx.user.update({ where: { id: target.id }, data: { banned: false, bannedUntil: null, banReason: null } });
        await queueGameModeration(tx, { userId: target.id, action: "UNBAN" });
        if (previous) {
          await tx.securityOutbox.create({
            data: {
              kind: BAN_LIFTED_KIND,
              critical: true,
              userId: target.id,
              growId: target.growId,
              actor: actor.growId,
              detail: `Ban lifted from Discord on the website and in the game; previous: ${previous}`.slice(0, 768),
            },
          });
        }
      });
      await flushModerationOutbox().catch(() => 0);
      forgetGameModeration(target.id);
      await log("UNBAN");
      return { ok: true, message: `${target.growId} is no longer banned.` };
    }
    case "mute": {
      await db.user.update({ where: { id: target.id }, data: { mutedUntil: until ?? new Date(Date.now() + PERMANENT_MUTE_MS) } });
      await setGameMute(target.growId, until ?? "forever");
      forgetGameModeration(target.id);
      await log("MUTE", `${describeUntil(until)}${reason ? ` - ${reason}` : ""}`);
      return { ok: true, message: `${target.growId} is muted ${describeUntil(until)}.` };
    }
    case "unmute": {
      await db.user.update({ where: { id: target.id }, data: { mutedUntil: null } });
      await setGameMute(target.growId, null);
      forgetGameModeration(target.id);
      await log("UNMUTE");
      return { ok: true, message: `${target.growId} is no longer muted.` };
    }
    case "kick": {
      const done = await writeGameBan(target, new Date(Date.now() + KICK_MS), `Kicked by ${actor.growId}${reason ? `: ${reason}` : ""}`, false);
      if (!done) return { ok: false, message: "The game database can't be reached right now." };
      await log("KICK", reason);
      return { ok: true, message: `${target.growId} is kicked from the game (back in a minute).` };
    }
    default:
      return { ok: false, message: "Unknown action." };
  }
}
