import "server-only";
import { randomInt, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { supporterTier } from "@/lib/supporter-rules";

/**
 * DISCORD ACCOUNT LINKING.
 *
 * The player asks for a code in Settings (8 characters, 10 minutes) and types
 * `/link CODE` to the OldGrowtopia bot in Discord. The bot sends the code and
 * the Discord id here (src/app/api/discord/link); the account is linked and
 * the bot gives the rank and supporter roles. One Discord account per GrowID
 * and one GrowID per Discord account.
 *
 * The bot talks to the site over the internal network with a shared secret
 * (`BOT_API_SECRET`, header `x-bot-secret`); without it every /api/discord
 * route answers 404, as if it did not exist.
 */

/** No look-alike characters (0/O, 1/I/L): the code is read off one screen and typed into another. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const LINK_CODE_LENGTH = 8;
export const LINK_CODE_TTL_MS = 10 * 60_000;

/** A Discord snowflake: 17-20 digits today; a little slack either way. */
export const DISCORD_ID = /^\d{5,25}$/;

/** Is this request from the bot? Constant-time compare; no secret configured = nobody. */
export function botAuthorized(req: Request): boolean {
  const secret = process.env.BOT_API_SECRET ?? "";
  const given = req.headers.get("x-bot-secret") ?? "";
  const expected = Buffer.from(secret);
  const supplied = Buffer.from(given);
  return expected.length >= 16 && supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function makeCode(): string {
  let out = "";
  for (let i = 0; i < LINK_CODE_LENGTH; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

/** A fresh code for the account (the old one stops working). */
export async function newLinkCode(userId: string): Promise<{ code: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    try {
      await db.$transaction([
        db.discordLinkCode.deleteMany({ where: { userId } }),
        db.discordLinkCode.create({ data: { code, userId, expiresAt } }),
      ]);
      return { code, expiresAt };
    } catch {
      // @note a code that already exists (one in a billion): draw again
    }
  }
  throw new Error("could not make a link code");
}

/** The account's code while it is still valid (shown again after a reload). */
export async function activeLinkCode(userId: string): Promise<{ code: string; expiresAt: Date } | null> {
  const row = await db.discordLinkCode.findUnique({ where: { userId } });
  if (!row || row.expiresAt <= new Date()) return null;
  return { code: row.code, expiresAt: row.expiresAt };
}

export type LinkResult =
  | { ok: true; growId: string; role: string; supporterTier: number }
  | { ok: false; error: "invalid_code" | "expired" | "discord_taken" | "rate_limited" };

/** The bot's /link: the code from Settings + the Discord account that typed it. */
export async function linkDiscord(rawCode: string, discordId: string, discordTag: string): Promise<LinkResult> {
  /* Guessing codes through the bot: ten tries per Discord account per ten minutes */
  if (!rateLimit(`discord-link:${discordId}`, 10, 10 * 60_000).ok) return { ok: false, error: "rate_limited" };
  const code = rawCode.trim().toUpperCase();
  if (code.length !== LINK_CODE_LENGTH || [...code].some((c) => !CODE_ALPHABET.includes(c))) return { ok: false, error: "invalid_code" };

  const row = await db.discordLinkCode.findUnique({ where: { code }, include: { user: true } });
  if (!row) return { ok: false, error: "invalid_code" };
  if (row.expiresAt <= new Date()) {
    await db.discordLinkCode.deleteMany({ where: { code } });
    return { ok: false, error: "expired" };
  }
  const holder = await db.user.findFirst({ where: { discordId }, select: { id: true } });
  if (holder && holder.id !== row.userId) return { ok: false, error: "discord_taken" };

  await db.$transaction([
    db.user.update({
      where: { id: row.userId },
      data: { discordId, discordTag: discordTag.slice(0, 64) || null, discordLinkedAt: new Date() },
    }),
    db.discordLinkCode.deleteMany({ where: { userId: row.userId } }),
  ]);
  await db.activityLog.create({ data: { userId: row.userId, message: `Discord linked: ${discordTag.slice(0, 64)}`, kind: "SECURITY" } });
  return {
    ok: true,
    growId: row.user.growId,
    role: row.user.role,
    supporterTier: supporterTier(row.user),
  };
}

/** Unlink by the Discord side (the bot's /unlink); false when that Discord account was not linked. */
export async function unlinkDiscord(discordId: string): Promise<boolean> {
  const user = await db.user.findFirst({ where: { discordId }, select: { id: true } });
  if (!user) return false;
  await unlinkUser(user.id);
  return true;
}

/** Unlink by the site side (Settings). */
export async function unlinkUser(userId: string): Promise<void> {
  await db.user.update({ where: { id: userId }, data: { discordId: null, discordTag: null, discordLinkedAt: null } });
  await db.discordLinkCode.deleteMany({ where: { userId } });
  await db.activityLog.create({ data: { userId, message: "Discord unlinked", kind: "SECURITY" } });
}
