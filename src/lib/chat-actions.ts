"use server";

import { db } from "@/lib/db";
import { msg, formatMoment } from "@/lib/messages";
import { canActOn } from "@/lib/roles";
import { getCurrentUser } from "@/lib/auth";
import { gameModeration, gameTitles } from "@/lib/game-db";
import { chatEnabled } from "@/lib/site-settings";
import { isStaff } from "@/lib/roles";
import { after } from "next/server";
import { maybeBotReply } from "@/lib/chat-bot";
import { getT } from "@/i18n";
import { isLocale } from "@/i18n/config";
import type { FormState } from "@/lib/actions";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { reportForeign } from "@/lib/security-signals";
import {
  CHAT_COOLDOWN_MS,
  CHAT_MAX_LENGTH,
  CHAT_PAGE_SIZE,
  type ChatFeed,
  type ChatPulse,
} from "@/lib/chat-config";

/*
 * CHAT IS OPEN ONLY TO SIGNED-IN USERS.
 *
 * Server actions are POST endpoints independent of the page: the middleware
 * does not stop a request that arrives at an open page such as `/login`, so a
 * guest who knew the `Next-Action` header COULD READ the chat (the old
 * `fetchChatAction` never asked for a session). Each action does its own
 * check; a guest gets an empty answer and no redirect is done - so the client
 * poll does not fail with a `redirect` error.
 */

const EMPTY_FEED: ChatFeed = { messages: [], activeCount: 0, signedIn: false };

/** Sends a message to the global chat. */
export async function sendChatAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  const t = await getT();
  if (!user) return { error: t.dock.loginToChat };

  const text = String(formData.get("text") ?? "")
    .trim()
    .replace(/\s+/g, " ");

  // A muted user cannot write
  if (user.mutedUntil && user.mutedUntil > new Date()) {
    const until =
      user.mutedUntil.getTime() - Date.now() > 50 * 365 * 86400 * 1000
        ? await msg("chatMutedPermanent")
        : await msg("chatMutedUntil", { date: await formatMoment(user.mutedUntil) });
    return { error: await msg("chatMuted", { until }) };
  }

  /* If staff closed the chat only staff can write */
  if (!isStaff(user.role) && !(await chatEnabled())) return { error: t.chat.closedByStaff };

  /* A player muted in the game cannot write on the site either */
  const game = await gameModeration(user);
  if (game?.muted) {
    const until = game.mutedUntil
      ? await msg("chatMutedUntil", { date: await formatMoment(game.mutedUntil) })
      : await msg("chatMutedPermanent");
    return { error: await msg("chatMuted", { until }) };
  }

  if (!text) return { error: t.chat.empty2 };
  if (text.length > CHAT_MAX_LENGTH) return { error: t.x("chat.tooLong", { n: CHAT_MAX_LENGTH }) };

  /*
    Spam protection, two layers: the in-memory limiter is checked and counted
    synchronously, so a burst of parallel requests cannot all pass the
    database cooldown read below at the same time.
  */
  if (!rateLimit(`chat:${user.id}`, LIMITS.chat.limit, LIMITS.chat.windowMs, LIMITS.chat.blockMs).ok) {
    return { error: t.chat.slowDown };
  }
  const last = await db.chatMessage.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (last && Date.now() - last.createdAt.getTime() < CHAT_COOLDOWN_MS) {
    return { error: t.chat.slowDown };
  }

  const locale = isLocale(user.locale) ? user.locale : "en";
  await db.chatMessage.create({
    data: { userId: user.id, text, locale },
  });

  /* OldBot: a message starting with @bot gets a reply in the background (the sender does not wait) */
  after(() => maybeBotReply({ userId: user.id, growId: user.growId, text, locale }).catch(() => {}));

  return { ok: "" };
}

/**
 * Deletes a message.
 *
 * Anyone can delete their own message. Someone else's can only be deleted by
 * staff of HIGHER RANK than the author - the hierarchy rule is the same on the
 * site and in the game: staff cannot touch each other, nobody can touch the founder.
 */
export async function deleteChatAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const message = await db.chatMessage.findUnique({
    where: { id },
    select: { id: true, deleted: true, userId: true, user: { select: { role: true } } },
  });
  if (!message || message.deleted) return;

  const own = message.userId === user.id;
  if (!own && !canActOn(user, { id: message.userId, role: message.user.role })) {
    // Players only get a delete button on their own messages; staff may just be looking at a stale rank
    if (!isStaff(user.role)) await reportForeign(user, "deleteChatAction", `message ${id} belongs to another player`, message.userId);
    return;
  }

  await db.chatMessage.update({
    where: { id },
    data: { deleted: true, deletedBy: user.growId },
  });
}

/** The chat feed (fetched at intervals while the window is open). */
export async function fetchChatAction(): Promise<ChatFeed> {
  const user = await getCurrentUser();
  if (!user) return EMPTY_FEED;

  const since = new Date(Date.now() - 10 * 60 * 1000);
  const [messages, active, open] = await Promise.all([
    db.chatMessage.findMany({
      orderBy: { createdAt: "desc" },
      take: CHAT_PAGE_SIZE,
      select: {
        id: true,
        text: true,
        deleted: true,
        createdAt: true,
        userId: true,
        user: { select: { growId: true, role: true } },
      },
    }),
    db.chatMessage.groupBy({ by: ["userId"], where: { createdAt: { gte: since } } }),
    chatEnabled(),
  ]);

  const titles = await gameTitles(messages.map((m) => m.user.growId));

  return {
    signedIn: true,
    closed: !open,
    activeCount: active.length,
    messages: messages.reverse().map((m) => ({
      id: m.id,
      // The text of a deleted message NEVER goes to the client
      text: m.deleted ? "" : m.text,
      deleted: m.deleted,
      createdAt: m.createdAt.toISOString(),
      growId: m.user.growId,
      role: m.user.role,
      userId: m.userId,
      titles: titles.get(m.user.growId.toLowerCase()) ?? 0,
    })),
  };
}

/**
 * Light poll: only the id of the newest message.
 *
 * Used for the unread badge while the window is closed; one row is read
 * instead of carrying 60 messages every round.
 */
export async function chatPulseAction(): Promise<ChatPulse> {
  const user = await getCurrentUser();
  if (!user) return { latestId: null, latestAt: null };

  const latest = await db.chatMessage.findFirst({
    where: { deleted: false },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, userId: true },
  });
  if (!latest) return { latestId: null, latestAt: null };

  return {
    latestId: latest.id,
    latestAt: latest.createdAt.toISOString(),
    mine: latest.userId === user.id,
  };
}
