"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { msg } from "@/lib/messages";
import { comparePassword, hashPassword } from "@/lib/auth";
import { decrypt } from "@/lib/crypto";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { registrationState } from "@/lib/registration";
import { isLocale } from "@/i18n/config";
import { SIGNUP_MAX_SENDS, SIGNUP_RESEND_MS, clearSignup, createVerifiedAccount, mailSignupCode, makeSignupCode, readSignup } from "@/lib/signup";
import type { FormState } from "@/lib/actions";

/** The second step of signing up: the code from the e-mail creates the account. */
export async function verifySignupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = await readSignup();
  if (!id) return { error: await msg("signupTimedOut") };

  const limited = rateLimit(`signupcode:${id}`, LIMITS.otpVerify.limit, LIMITS.otpVerify.windowMs, LIMITS.otpVerify.blockMs);
  if (!limited.ok) return { error: await msg("otpThrottled", { n: limited.retryAfterSeconds }) };

  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) return { error: await msg("otpSixDigits") };

  const pending = await db.pendingSignup.findUnique({ where: { id } });
  if (!pending || pending.expiresAt < new Date()) return { error: await msg("signupTimedOut") };
  if (pending.attempts >= 5) return { error: await msg("otpTooManyWrong") };

  /* The try is counted before the comparison, in one conditional write */
  const slot = await db.pendingSignup.updateMany({ where: { id, attempts: { lt: 5 } }, data: { attempts: { increment: 1 } } });
  if (slot.count !== 1) return { error: await msg("otpTooManyWrong") };
  if (!(await comparePassword(code, pending.codeHash))) return { error: await msg("otpWrong", { n: Math.max(5 - pending.attempts - 1, 0) }) };

  // The row is taken first: two clicks can't make two accounts
  const claimed = await db.pendingSignup.deleteMany({ where: { id } });
  if (claimed.count !== 1) return { error: await msg("signupTimedOut") };
  const user = await createVerifiedAccount(pending);
  await clearSignup();
  if (user === "taken") return { error: await msg("growIdTaken", { growId: pending.growId }) };
  if (!user) return { error: await msg("registrationFull", { limit: (await registrationState()).limit }) };
  redirect("/panel");
}

/** A new code (at most once a minute, five times). */
export async function resendSignupAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  const id = await readSignup();
  const pending = id ? await db.pendingSignup.findUnique({ where: { id } }) : null;
  if (!pending || pending.expiresAt < new Date()) return { error: await msg("signupTimedOut") };
  if (pending.sends >= SIGNUP_MAX_SENDS) return { error: await msg("otpRequestThrottled", { n: 15 }) };
  if (Date.now() - pending.sentAt.getTime() < SIGNUP_RESEND_MS) return { error: await msg("otpWait", { n: Math.ceil((SIGNUP_RESEND_MS - (Date.now() - pending.sentAt.getTime())) / 1000) }) };
  const email = decrypt(pending.email);
  if (!email) return { error: await msg("signupTimedOut") };
  const code = makeSignupCode();
  await db.pendingSignup.update({ where: { id: pending.id }, data: { codeHash: await hashPassword(code), attempts: 0, sends: { increment: 1 }, sentAt: new Date() } });
  const mail = await mailSignupCode(pending, email, code, isLocale(pending.locale) ? pending.locale : "en");
  if (!mail.sent) return { error: mail.retryMinutes ? await msg("otpRequestThrottled", { n: mail.retryMinutes }) : await msg("otpSendFailed") };
  return { ok: await msg("signupCodeResent") };
}

/** Gives up the sign-up: the GrowID is free again. */
export async function cancelSignupAction() {
  const id = await readSignup();
  if (id) await db.pendingSignup.deleteMany({ where: { id } });
  await clearSignup();
  redirect("/register");
}
