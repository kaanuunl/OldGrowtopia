"use server";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { msg } from "@/lib/messages";
import { parsePrefs, prefsFromForm, serializePrefs } from "@/lib/prefs";
import { comparePassword, getCurrentUser, hashPassword, logActivity, requireUser } from "@/lib/auth";
import { LOCALE_COOKIE, isLocale } from "@/i18n/config";
import { getT } from "@/i18n";
import { isMailConfigured, mailDevLog, sendOtpMail } from "@/lib/mail";
import { reserveMail } from "@/lib/mail-budget";
import { decrypt, encrypt } from "@/lib/crypto";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { safeInternalPath } from "@/lib/form-values";
import { describe, reportForged } from "@/lib/security-signals";
import { isStaff } from "@/lib/roles";
import { newLinkCode, unlinkUser } from "@/lib/discord-link";
import type { FormState } from "@/lib/actions";

/* ------------------------------------------------------------------ */
/* Language preference                                                 */
/* ------------------------------------------------------------------ */

/**
 * Changes the interface language.
 * If signed in it is saved to the account (remembered on every device), for a guest it is written to a cookie.
 */
export async function setLocaleAction(formData: FormData) {
  const value = String(formData.get("locale") ?? "");
  if (!isLocale(value)) return;

  const store = await cookies();
  store.set(LOCALE_COOKIE, value, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });

  const user = await getCurrentUser();
  if (user) await db.user.update({ where: { id: user.id }, data: { locale: value } });

  revalidatePath("/", "layout");

  // Same-site paths only: "//evil.example" or "/\\evil.example" would leave the site
  const next = formData.get("next");
  if (typeof next === "string" && next) redirect(safeInternalPath(next));
}

/* ------------------------------------------------------------------ */
/* Email OTP (optional)                                                */
/* ------------------------------------------------------------------ */

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_MS = 60 * 1000;

const makeOtp = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");

/** Codes the settings page can request: confirm the e-mail, or switch two-step login off. */
const SETTINGS_PURPOSES = new Set(["VERIFY", "DISABLE"]);

/** Can email sending be used on this server? */
export async function mailAvailableAction() {
  return isMailConfigured() || mailDevLog();
}

/** Generates a verification code and sends it to the user's email. */
export async function sendOtpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const t = await getT();
  const purpose = String(formData.get("purpose") ?? "VERIFY");
  if (!SETTINGS_PURPOSES.has(purpose)) {
    // LOGIN codes are only issued by the login form, never by the settings page
    await reportForged(user, "sendOtpAction", `purpose ${describe(purpose)}`);
    return { error: t.settings.otpSendCode };
  }

  const limited = rateLimit(`otp:${user.id}`, LIMITS.otpSend.limit, LIMITS.otpSend.windowMs, LIMITS.otpSend.blockMs);
  if (!limited.ok) {
    return { error: await msg("otpRequestThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }) };
  }

  if (!user.email) return { error: t.settings.otpNeedEmail };
  if (!(await mailAvailableAction())) return { error: t.settings.otpNotConfigured };

  // Prevent asking for codes too often
  const recent = await db.emailOtp.findFirst({
    where: { userId: user.id, purpose },
    orderBy: { createdAt: "desc" },
  });
  if (recent && Date.now() - recent.createdAt.getTime() < OTP_RESEND_MS) {
    const wait = Math.ceil((OTP_RESEND_MS - (Date.now() - recent.createdAt.getTime())) / 1000);
    return { error: `${wait}s` };
  }

  // Daily mail budget: per account, and site-wide so LOGIN codes keep room (mail-budget.ts)
  const budget = await reserveMail(user, purpose as "VERIFY" | "DISABLE");
  if (!budget.ok) return { error: await msg("otpRequestThrottled", { n: budget.retryMinutes }) };

  // Close the pending codes for the same purpose - only one active code
  await db.emailOtp.updateMany({
    where: { userId: user.id, purpose, consumedAt: null },
    data: { consumedAt: new Date() },
  });

  const code = makeOtp();
  await db.emailOtp.create({
    data: {
      userId: user.id,
      purpose,
      email: encrypt(user.email)!,
      codeHash: await hashPassword(code),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    },
  });

  const locale = isLocale(user.locale) ? user.locale : "en";
  const result = await sendOtpMail(user.email, code, user.growId, locale);

  if (!result.sent) {
    return { error: result.reason === "not-configured" ? t.settings.otpNotConfigured : await msg("mailError") };
  }

  await logActivity(user.id, "Verification code sent", "ACCOUNT");
  return { ok: `${user.email} · ${t.auth.otpExpires}` };
}

/** Verifies the code: verifies the email or turns off two-step login. */
export async function verifyOtpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const t = await getT();
  const code = String(formData.get("code") ?? "").trim();
  const purpose = String(formData.get("purpose") ?? "VERIFY");
  if (!SETTINGS_PURPOSES.has(purpose)) {
    await reportForged(user, "verifyOtpAction", `purpose ${describe(purpose)}`);
    return { error: t.settings.otpEnterCode };
  }

  const vLimited = rateLimit(`otpv:${user.id}`, LIMITS.otpVerify.limit, LIMITS.otpVerify.windowMs, LIMITS.otpVerify.blockMs);
  if (!vLimited.ok) {
    return { error: await msg("passwordThrottled", { n: Math.ceil(vLimited.retryAfterSeconds / 60) }) };
  }

  if (!/^\d{6}$/.test(code)) return { error: t.settings.otpEnterCode };

  const otp = await db.emailOtp.findFirst({
    where: { userId: user.id, purpose, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (!otp) return { error: t.settings.otpSendCode };
  /*
    A code proves access to the address it was SENT to. After an e-mail change
    an older code must not mark the new (unconfirmed) address as verified.
  */
  if (!user.email || decrypt(otp.email) !== user.email) {
    await db.emailOtp.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
    return { error: t.settings.otpSendCode };
  }
  if (otp.expiresAt < new Date()) return { error: t.auth.otpExpires };
  if (otp.attempts >= OTP_MAX_ATTEMPTS) return { error: t.auth.otpResend };

  // Count the attempt before comparing, in one conditional write (parallel guesses stay within the limit)
  const slot = await db.emailOtp.updateMany({
    where: { id: otp.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (slot.count !== 1) return { error: t.auth.otpResend };

  if (!(await comparePassword(code, otp.codeHash))) {
    return { error: `${Math.max(OTP_MAX_ATTEMPTS - otp.attempts - 1, 0)}` };
  }

  const consumed = await db.emailOtp.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
  if (consumed.count !== 1) return { error: t.settings.otpSendCode };

  if (purpose === "DISABLE") {
    await db.user.update({ where: { id: user.id }, data: { otpEnabled: false } });
    await logActivity(user.id, "Two-step login disabled", "ACCOUNT");
    revalidatePath("/panel/settings");
    return { ok: t.settings.otpDisabled };
  }

  await db.user.update({ where: { id: user.id }, data: { emailVerified: true } });
  await logActivity(user.id, "Email verified", "ACCOUNT");
  revalidatePath("/panel/settings");
  return { ok: t.settings.otpVerified };
}

/**
 * TURNS ON two-step login (the email must be verified).
 *
 * Switching it OFF needs the e-mailed DISABLE code (`verifyOtpAction`):
 * otherwise a borrowed session could remove the second factor with one
 * click. The settings page therefore only offers "enable" here.
 */
export async function toggleOtpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const t = await getT();
  const enable = String(formData.get("enable") ?? "");

  if (enable !== "1") {
    if (enable !== "0") await reportForged(user, "toggleOtpAction", `enable ${describe(enable)}`);
    return { error: t.settings.otpDisableNeedsCode };
  }
  if (!user.email || !user.emailVerified) {
    return { error: t.settings.otpNeedEmail };
  }

  await db.user.update({ where: { id: user.id }, data: { otpEnabled: true } });
  await logActivity(user.id, "Two-step login enabled", "ACCOUNT");
  revalidatePath("/panel/settings");

  return { ok: t.settings.otpEnabled };
}

/**
 * STAFF GAME LOGIN CODE (game-otp.ts): an e-mailed code at every game login.
 * Turning it on needs a verified e-mail; turning it off needs the password,
 * so a borrowed session can't remove it.
 */
export async function toggleGameOtpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const t = await getT();
  if (!isStaff(user.role)) return { error: t.settings.gameOtpStaffOnly };
  const enable = String(formData.get("enable") ?? "");

  if (enable === "1") {
    if (!user.email || !user.emailVerified) return { error: t.settings.otpNeedEmail };
    await db.user.update({ where: { id: user.id }, data: { gameOtp: true } });
    await logActivity(user.id, "Game login code turned on", "SECURITY");
    revalidatePath("/panel/settings");
    return { ok: t.settings.gameOtpOnDone };
  }
  if (enable !== "0") {
    await reportForged(user, "toggleGameOtpAction", `enable ${describe(enable)}`);
    return { error: t.settings.gameOtpWrongPassword };
  }
  const limited = rateLimit(`gameotp-off:${user.id}`, LIMITS.login.limit, LIMITS.login.windowMs, LIMITS.login.blockMs);
  if (!limited.ok) return { error: t.settings.gameOtpWrongPassword };
  const password = String(formData.get("password") ?? "");
  const fresh = await db.user.findUnique({ where: { id: user.id }, select: { password: true } });
  if (!password || password.length > 1024 || !fresh || !(await comparePassword(password, fresh.password)))
    return { error: t.settings.gameOtpWrongPassword };
  await db.user.update({ where: { id: user.id }, data: { gameOtp: false } });
  await logActivity(user.id, "Game login code turned off", "SECURITY");
  revalidatePath("/panel/settings");
  return { ok: t.settings.gameOtpOffDone };
}

/* ------------------------------------------------------------------ */
/* Discord (src/lib/discord-link.ts)                                   */
/* ------------------------------------------------------------------ */

/** A code to type into the bot's /link (10 minutes; a new one replaces the old). */
export async function discordCodeAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const t = await getT();
  if (user.discordId) return { error: t.settings.discordAlreadyLinked };
  if (!rateLimit(`discord-code:${user.id}`, 10, 10 * 60_000).ok) return { error: t.settings.discordTooMany };
  await newLinkCode(user.id);
  revalidatePath("/panel/settings");
  return { ok: t.settings.discordCodeMade };
}

/** Lets go of the linked Discord account; the bot takes the roles away on its next round. */
export async function discordUnlinkAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const t = await getT();
  if (!user.discordId) return { error: t.settings.discordNotLinked };
  await unlinkUser(user.id);
  revalidatePath("/panel/settings");
  return { ok: t.settings.discordUnlinked };
}

/* ------------------------------------------------------------------ */
/* Interface preferences                                               */
/* ------------------------------------------------------------------ */

/**
 * Writes the price unit, page size, sort order and chat panel to the account.
 *
 * Like the language, these are saved to the ACCOUNT, NOT A COOKIE: so a unit
 * chosen on the phone also applies on the computer. Before, none of it was
 * stored and it reset on every page refresh.
 */
export async function savePrefsAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();

  const current = parsePrefs(
    (await db.user.findUnique({ where: { id: user.id }, select: { prefs: true } }))?.prefs,
  );

  const next = prefsFromForm(current, formData);

  await db.user.update({
    where: { id: user.id },
    data: { prefs: serializePrefs(next) },
  });

  revalidatePath("/", "layout");

  return { ok: await msg("prefsSaved") };
}
