"use server";

import crypto from "node:crypto";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { msg } from "@/lib/messages";
import { comparePassword, hashPassword, logActivity, TIMING_DUMMY_HASH } from "@/lib/auth";
import { isLocale } from "@/i18n/config";
import { sendNoticeMail, sendResetMail } from "@/lib/mail";
import { reserveMail } from "@/lib/mail-budget";
import { LIMITS, clientIp, rateLimit } from "@/lib/rate-limit";
import { blindIndex, decrypt, encrypt } from "@/lib/crypto";
import { clearReset, readReset, startReset } from "@/lib/password-reset";
import type { FormState } from "@/lib/actions";

/*
  FORGOT PASSWORD.

  1. A GrowID or an e-mail. Whether or not it names an account with a
     verified e-mail, the answer is the same and the second step opens: the
     page never tells a stranger which accounts or addresses exist.
  2. The 6-digit code mailed to the verified address (10 minutes, 5 tries)
     and the new password. The new password ends every session of the
     account (sessionVersion) and the owner gets a "password changed" notice.
*/

const CODE_TTL_MS = 10 * 60_000;
const RESEND_MS = 60_000;
const PASSWORD_MAX = 128;

async function accountFor(who: string) {
  if (!who) return null;
  return who.includes("@")
    ? db.user.findFirst({ where: { emailKey: blindIndex(who) } })
    : db.user.findUnique({ where: { growIdKey: who } });
}

export async function requestPasswordResetAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const who = String(formData.get("who") ?? "").trim().toLowerCase();
  if (!who || who.length > 254) return { error: await msg("resetWhoRequired") };

  const ip = await clientIp();
  for (const key of [`reset:ip:${ip}`, `reset:who:${who}`]) {
    const limited = rateLimit(key, LIMITS.otpSend.limit, LIMITS.otpSend.windowMs, LIMITS.otpSend.blockMs);
    if (!limited.ok) return { error: await msg("otpRequestThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }) };
  }

  const user = await accountFor(who);
  const email = user ? decrypt(user.email) : null;
  if (user && email && user.emailVerified && !user.banned) {
    const recent = await db.emailOtp.findFirst({ where: { userId: user.id, purpose: "RESET", createdAt: { gt: new Date(Date.now() - RESEND_MS) } } });
    if (!recent) {
      const budget = await reserveMail(user, "RESET");
      if (budget.ok) {
        const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
        await db.emailOtp.updateMany({ where: { userId: user.id, purpose: "RESET", consumedAt: null }, data: { consumedAt: new Date() } });
        await db.emailOtp.create({
          data: { userId: user.id, purpose: "RESET", email: encrypt(email)!, codeHash: await hashPassword(code), expiresAt: new Date(Date.now() + CODE_TTL_MS) },
        });
        const locale = isLocale(user.locale) ? user.locale : "en";
        const sent = await sendResetMail(email, code, user.growId, locale);
        if (sent.sent) await logActivity(user.id, "Password reset code sent to the recovery email", "ACCOUNT");
      }
    }
  } else {
    // The same work as above, roughly: the answer time doesn't tell either
    await comparePassword("0", TIMING_DUMMY_HASH);
  }

  await startReset(who);
  redirect("/forgot/verify");
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const who = await readReset();
  if (!who) return { error: await msg("otpTimedOut") };

  const limited = rateLimit(`resetcode:${who}`, LIMITS.otpVerify.limit, LIMITS.otpVerify.windowMs, LIMITS.otpVerify.blockMs);
  if (!limited.ok) return { error: await msg("otpThrottled", { n: limited.retryAfterSeconds }) };

  const code = String(formData.get("code") ?? "").trim();
  const next = String(formData.get("next") ?? "");
  const again = String(formData.get("again") ?? "");
  if (!/^\d{6}$/.test(code)) return { error: await msg("otpSixDigits") };
  if (next.length < 8) return { error: await msg("newPasswordMin") };
  if (next.length > PASSWORD_MAX) return { error: await msg("passwordMax") };
  if (next !== again) return { error: await msg("passwordMismatch") };

  const user = await accountFor(who);
  const otp = user ? await db.emailOtp.findFirst({ where: { userId: user.id, purpose: "RESET", consumedAt: null }, orderBy: { createdAt: "desc" } }) : null;
  if (!user || !otp) return { error: await msg("resetCodeWrong") };
  if (otp.expiresAt < new Date()) return { error: await msg("otpCodeExpired") };

  /* The try is counted before the comparison, in one conditional write (parallel guesses can't pass 5) */
  const slot = await db.emailOtp.updateMany({ where: { id: otp.id, consumedAt: null, attempts: { lt: 5 } }, data: { attempts: { increment: 1 } } });
  if (slot.count !== 1) return { error: await msg("otpTooManyWrong") };
  if (!(await comparePassword(code, otp.codeHash))) return { error: await msg("otpWrong", { n: Math.max(5 - otp.attempts - 1, 0) }) };
  const email = decrypt(user.email);
  if (!email || decrypt(otp.email) !== email) return { error: await msg("resetCodeWrong") }; // @note the address changed since

  const claimed = await db.emailOtp.updateMany({ where: { id: otp.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
  if (claimed.count !== 1) return { error: await msg("otpCodeExpired") };

  await db.user.update({ where: { id: user.id }, data: { password: await hashPassword(next), sessionVersion: { increment: 1 } } });
  await logActivity(user.id, "Password reset with the code sent to the recovery email", "ACCOUNT");
  const locale = isLocale(user.locale) ? user.locale : "en";
  if ((await reserveMail(user, "NOTICE")).ok) await sendNoticeMail(email, user.growId, "password", locale);
  await clearReset();
  redirect("/login?reset=1");
}

/** Starts over from the first step. */
export async function cancelResetAction() {
  await clearReset();
  redirect("/forgot");
}
