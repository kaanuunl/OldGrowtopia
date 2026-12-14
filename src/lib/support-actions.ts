"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { msg } from "@/lib/messages";
import { isStaff as isStaffRole } from "@/lib/roles";
import { requireUser } from "@/lib/auth";
import type { FormState } from "@/lib/actions";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { describe, reportEscalation, reportForeign, reportForged } from "@/lib/security-signals";

const MAX_SUBJECT = 120;
const MAX_MESSAGE = 2000;
const CATEGORIES = ["GENERAL", "ACCOUNT", "PAYMENT", "BUG", "REPORT"];

/** Opens a new support ticket and writes the first message. */
export async function createTicketAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();

  const subject = String(formData.get("subject") ?? "").trim().slice(0, MAX_SUBJECT);
  const text = String(formData.get("message") ?? "").trim().slice(0, MAX_MESSAGE);
  const category = String(formData.get("category") ?? "GENERAL");

  const limited = rateLimit(`ticket:${user.id}`, LIMITS.ticket.limit, LIMITS.ticket.windowMs, LIMITS.ticket.blockMs);
  if (!limited.ok) {
    return { error: await msg("ticketThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }) };
  }

  if (subject.length < 3) return { error: await msg("subjectMin") };
  if (text.length < 10) return { error: await msg("messageMin") };
  if (!CATEGORIES.includes(category)) {
    // The category is a <select> of exactly these values
    await reportForged(user, "createTicketAction", `category ${describe(category)}`);
    return { error: await msg("categoryInvalid") };
  }

  // Do not let too many tickets be open at the same time
  const open = await db.supportTicket.count({
    where: { userId: user.id, status: { not: "CLOSED" } },
  });
  if (open >= 5) return { error: await msg("ticketLimit") };

  const ticket = await db.supportTicket.create({
    data: {
      userId: user.id,
      subject,
      category,
      messages: { create: { userId: user.id, text, fromStaff: false } },
    },
  });

  revalidatePath("/support");
  redirect(`/support/${ticket.id}`);
}

/** Writes a reply to the ticket. If staff write, the status becomes "answered". */
export async function replyTicketAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const ticketId = String(formData.get("ticketId") ?? "").slice(0, 64);
  const text = String(formData.get("text") ?? "").trim().slice(0, MAX_MESSAGE);

  if (text.length < 2) return { error: await msg("writeSomething") };

  const limited = rateLimit(`ticket-reply:${user.id}`, LIMITS.ticketReply.limit, LIMITS.ticketReply.windowMs, LIMITS.ticketReply.blockMs);
  if (!limited.ok) {
    return { error: await msg("ticketThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }) };
  }

  const ticket = await db.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return { error: await msg("ticketNotFound") };

  const isStaff = isStaffRole(user.role);
  if (ticket.userId !== user.id && !isStaff) {
    // Players only ever see their own tickets
    await reportForeign(user, "replyTicketAction", `ticket ${ticketId} belongs to another player`, ticket.userId);
    return { error: await msg("ticketNoAccess") };
  }
  if (ticket.status === "CLOSED") return { error: await msg("ticketClosed") };

  await db.$transaction([
    db.supportMessage.create({ data: { ticketId, userId: user.id, text, fromStaff: isStaff } }),
    db.supportTicket.update({
      where: { id: ticketId },
      data: { status: isStaff ? "ANSWERED" : "OPEN" },
    }),
  ]);

  if (isStaff) {
    await db.adminLog.create({
      data: {
        actorId: user.id,
        action: "TICKET",
        targetId: ticket.userId,
        detail: `Support ticket answered: ${ticket.subject}`,
      },
    });
  }

  revalidatePath(`/support/${ticketId}`);
  revalidatePath("/support");
  return { ok: "" };
}

/** Closes or reopens the ticket. */
export async function setTicketStatusAction(formData: FormData) {
  const user = await requireUser();
  const ticketId = String(formData.get("ticketId") ?? "").slice(0, 64);
  const status = String(formData.get("status") ?? "");

  if (status !== "CLOSED" && status !== "OPEN") {
    await reportForged(user, "setTicketStatusAction", `status ${describe(status)}`);
    return;
  }

  const ticket = await db.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return;
  if (ticket.userId !== user.id && !isStaffRole(user.role)) {
    await reportForeign(user, "setTicketStatusAction", `ticket ${ticketId} belongs to another player`, ticket.userId);
    return;
  }

  await db.supportTicket.update({ where: { id: ticketId }, data: { status } });

  revalidatePath(`/support/${ticketId}`);
  revalidatePath("/support");
}

/**
 * Deletes a ticket for good (staff only). A ticket that came from the Discord
 * #support forum leaves a note for the bot, which deletes the post there too
 * (src/lib/discord-support.ts).
 */
export async function deleteTicketAction(formData: FormData) {
  const user = await requireUser();
  if (!isStaffRole(user.role)) {
    await reportEscalation(user, "deleteTicketAction", "staff");
    return;
  }
  if (formData.get("confirm") !== "1") return;
  const ticketId = String(formData.get("ticketId") ?? "").slice(0, 64);
  const ticket = await db.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return;
  await db.$transaction([
    ...(ticket.discordThreadId ? [db.discordThreadDeletion.upsert({ where: { threadId: ticket.discordThreadId }, create: { threadId: ticket.discordThreadId }, update: {} })] : []),
    db.supportTicket.delete({ where: { id: ticket.id } }),
  ]);
  await db.adminLog.create({
    data: { actorId: user.id, action: "TICKET", targetId: ticket.userId === user.id ? null : ticket.userId, detail: `Support ticket deleted: ${ticket.subject}`.slice(0, 300) },
  });
  revalidatePath("/support");
  redirect("/support");
}

/** Returns the ticket feed (for live refresh). */
export async function fetchTicketAction(ticketId: string) {
  const user = await requireUser();
  if (typeof ticketId !== "string" || ticketId.length > 64) return null;

  const ticket = await db.supportTicket.findUnique({
    where: { id: ticketId },
    include: {
      user: { select: { growId: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: { growId: true, role: true } } },
      },
    },
  });

  if (!ticket) return null;
  /*
    Not reported as tampering: this read runs for page views and for the
    6-second live refresh. A link to someone else's ticket, or an open ticket
    tab after switching accounts on the same browser, lands here without the
    player doing anything wrong. The answer is the same as for a missing ticket.
  */
  if (ticket.userId !== user.id && !isStaffRole(user.role)) return null;

  return {
    id: ticket.id,
    subject: ticket.subject,
    status: ticket.status,
    category: ticket.category,
    owner: ticket.user.growId,
    messages: ticket.messages.map((m) => ({
      id: m.id,
      text: m.text,
      fromStaff: m.fromStaff,
      growId: m.user.growId,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export type TicketView = NonNullable<Awaited<ReturnType<typeof fetchTicketAction>>>;
