import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { isStaff } from "@/lib/roles";
import { hashPassword } from "@/lib/auth";

/**
 * DISCORD SUPPORT <-> THE WEBSITE'S SUPPORT TICKETS.
 *
 * A post in the Discord #support forum becomes a support ticket on the site
 * (the same list staff answer on the website); every message in that post
 * is added to the ticket. A staff reply written on the website is picked up
 * by the bot (outbox) and posted into the Discord post in the staff member's
 * name; a staff member answering inside the Discord post counts as a staff
 * reply on the site too.
 *
 * Linked members' tickets belong to their own account, so they also see them
 * on the website. An unlinked member's ticket belongs to the "discord" system
 * account (no password can open it) with their Discord name in the subject.
 *
 * Deleting stays in step both ways: a post deleted on Discord deletes its
 * ticket; a ticket deleted on the website leaves a note
 * (DiscordThreadDeletion) and the bot deletes the post.
 */

const MAX_SUBJECT = 120;
const MAX_TEXT = 2000;
const MAX_OPEN_PER_DISCORD_USER = 5;
const SYSTEM_GROWID = "discord-support"; // @note a dash: no real GrowID can ever be this

async function systemUser() {
  const found = await db.user.findFirst({ where: { growIdKey: SYSTEM_GROWID }, select: { id: true } });
  if (found) return found.id;
  /* A password nobody knows: the bcrypt hash of 32 random bytes that are never kept anywhere */
  const made = await db.user.create({
    data: { growId: SYSTEM_GROWID, growIdKey: SYSTEM_GROWID, role: "PLAYER", password: await hashPassword(randomBytes(32).toString("hex")) },
    select: { id: true },
  });
  return made.id;
}

function clean(text: unknown, max: number) {
  return String(text ?? "").replace(/\u0000/g, "").trim().slice(0, max);
}

export type OpenInput = { discordId: string; discordTag: string; threadId: string; subject: string; text: string; messageId: string };

/** A new #support post: a ticket (once per thread). */
export async function openFromDiscord(input: OpenInput): Promise<{ ok: true; ticketId: string; linked: boolean } | { ok: false; error: string }> {
  const existing = await db.supportTicket.findFirst({ where: { discordThreadId: input.threadId }, select: { id: true, userId: true } });
  if (existing) return { ok: true, ticketId: existing.id, linked: true };
  const linkedUser = await db.user.findFirst({ where: { discordId: input.discordId }, select: { id: true } });
  const open = await db.supportTicket.count({ where: { discordUserId: input.discordId, status: { not: "CLOSED" } } });
  if (open >= MAX_OPEN_PER_DISCORD_USER) return { ok: false, error: "too_many" };
  const tag = clean(input.discordTag, 64) || input.discordId;
  const userId = linkedUser?.id ?? (await systemUser());
  const subjectBase = clean(input.subject, MAX_SUBJECT) || "Discord support";
  const subject = (linkedUser ? `[Discord] ${subjectBase}` : `[Discord: ${tag}] ${subjectBase}`).slice(0, MAX_SUBJECT);
  const text = clean(input.text, MAX_TEXT) || "(no text)";
  const ticket = await db.supportTicket.create({
    data: {
      userId,
      subject,
      category: "GENERAL",
      discordThreadId: input.threadId,
      discordUserId: input.discordId,
      discordTag: tag,
      messages: { create: { userId, text, fromStaff: false, discordMessageId: input.messageId } },
    },
    select: { id: true },
  });
  return { ok: true, ticketId: ticket.id, linked: !!linkedUser };
}

export type MessageInput = { discordId: string; threadId: string; text: string; messageId: string };

/** A message in a #support post: added to its ticket; a linked staff member's message is a staff reply. */
export async function messageFromDiscord(input: MessageInput): Promise<{ ok: boolean; error?: string }> {
  const ticket = await db.supportTicket.findFirst({ where: { discordThreadId: input.threadId }, select: { id: true, userId: true, status: true } });
  if (!ticket) return { ok: false, error: "no_ticket" };
  if (await db.supportMessage.findFirst({ where: { discordMessageId: input.messageId }, select: { id: true } })) return { ok: true };
  const author = await db.user.findFirst({ where: { discordId: input.discordId }, select: { id: true, role: true } });
  const staff = !!author && isStaff(author.role);
  const userId = staff ? author!.id : ticket.userId;
  const text = clean(input.text, MAX_TEXT);
  if (!text) return { ok: false, error: "empty" };
  await db.$transaction([
    db.supportMessage.create({ data: { ticketId: ticket.id, userId, text, fromStaff: staff, discordMessageId: input.messageId } }),
    db.supportTicket.update({ where: { id: ticket.id }, data: { status: staff ? "ANSWERED" : "OPEN" } }),
  ]);
  if (staff) await db.adminLog.create({ data: { actorId: author!.id, action: "TICKET", targetId: ticket.userId, detail: "Support ticket answered on Discord" } });
  return { ok: true };
}

/** Staff replies written on the website that the Discord post hasn't got yet (oldest first). */
export async function supportOutbox(limit = 20) {
  const rows = await db.supportMessage.findMany({
    where: { fromStaff: true, discordMessageId: null, ticket: { discordThreadId: { not: null } } },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true, text: true, createdAt: true, user: { select: { growId: true } }, ticket: { select: { id: true, discordThreadId: true, status: true, discordUserId: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    threadId: r.ticket.discordThreadId!,
    ticketId: r.ticket.id,
    discordUserId: r.ticket.discordUserId,
    status: r.ticket.status,
    staff: r.user.growId,
    text: r.text,
    at: r.createdAt.toISOString(),
  }));
}

/** The bot posted a website reply: it is on Discord now. */
export async function markDelivered(id: string, messageId: string): Promise<boolean> {
  const r = await db.supportMessage.updateMany({ where: { id, discordMessageId: null }, data: { discordMessageId: messageId.slice(0, 32) } });
  return r.count === 1;
}

/** The #support post was deleted on Discord: its ticket goes too. */
export async function deletedOnDiscord(threadId: string): Promise<boolean> {
  const r = await db.supportTicket.deleteMany({ where: { discordThreadId: threadId } });
  await db.discordThreadDeletion.deleteMany({ where: { threadId } });
  return r.count > 0;
}

/** Tickets deleted on the website whose Discord post the bot still has to delete. */
export async function pendingThreadDeletions(limit = 20): Promise<string[]> {
  const rows = await db.discordThreadDeletion.findMany({ orderBy: { createdAt: "asc" }, take: limit, select: { threadId: true } });
  return rows.map((r) => r.threadId);
}

/** The bot deleted (or could not find) the post. */
export async function threadDeletionDone(threadId: string): Promise<void> {
  await db.discordThreadDeletion.deleteMany({ where: { threadId } });
}
