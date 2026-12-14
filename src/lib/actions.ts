"use server";

import crypto from "node:crypto";
import { redirect } from "next/navigation";
import { TERMS_VERSION } from "@/lib/terms";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { gameModeration } from "@/lib/game-db";
import { cancelListing, openListing, syncMarket } from "@/lib/market";
import { msg, formatMoment } from "@/lib/messages";
import { isStaff } from "@/lib/roles";
import { comparePassword, getCurrentUser, hashPassword, logActivity, requireUser, needsRehash, TIMING_DUMMY_HASH } from "@/lib/auth";
import { createSession, destroySession, readSession } from "@/lib/session";
import { revokeSession } from "@/lib/session-revocation";
import { registrationState } from "@/lib/registration";
import { PLANS, activePlan, type PlanId } from "@/lib/plans";
import { findTokenPack } from "@/lib/store-config";
import { REQUIRED_APPROVALS, tallyVotes, validateProposedPrice } from "@/lib/pricing";
import { isLocale } from "@/i18n/config";
import { sendNoticeMail, sendOtpMail } from "@/lib/mail";
import { createAccount } from "@/lib/signup";
import { getLocale } from "@/i18n";
import { reserveMail } from "@/lib/mail-budget";
import { clearPendingLogin, readPendingLogin, startPendingLogin } from "@/lib/login-otp";
import { LIMITS, clientIp, rateLimit, refundRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { blindIndex, decrypt, encrypt } from "@/lib/crypto";
import { intField } from "@/lib/form-values";
import { MAX_LISTING_AMOUNT, MAX_UNIT_PRICE } from "@/lib/market-config";
import { growIdLooksTaken } from "@/lib/growid-guard";
import {
  describe,
  noteBannedLogin,
  noteFailedLogin,
  noteFailedOtp,
  noteFailedPasswordCheck,
  noteLoginSuccess,
  reportEscalation,
  reportForeign,
  reportForged,
} from "@/lib/security-signals";

export type FormState = { error?: string; ok?: string };

/* ------------------------------------------------------------------ */
/* Authentication - with a GrowID, as in the game                      */
/* ------------------------------------------------------------------ */

/** The in-game GrowID rules: 3-18 characters, letters/digits/underscore. */
const growIdSchema = z
  .string()
  .trim()
  .min(3, "growIdMin")
  .max(18, "growIdMax")
  .regex(/^[A-Za-z0-9_]+$/, "growIdChars");

/** bcrypt only reads the first 72 bytes; longer input is refused instead of silently cut. */
const PASSWORD_MAX = 128;

const registerSchema = z
  .object({
    growId: growIdSchema,
    password: z.string().min(8, "passwordMin").max(PASSWORD_MAX, "passwordMax"),
    passwordAgain: z.string().max(PASSWORD_MAX, "passwordMax"),
    // Optional: kept unverified; the member verifies it later in Settings if they want to (signup.ts createAccount)
    email: z.union([z.literal(""), z.string().trim().toLowerCase().max(254, "emailInvalid").email("emailInvalid")]),
  })
  .refine((d) => d.password === d.passwordAgain, {
    message: "passwordMismatch",
    path: ["passwordAgain"],
  });

export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = registerSchema.safeParse({
    growId: formData.get("growId"),
    password: formData.get("password"),
    passwordAgain: formData.get("passwordAgain"),
    email: formData.get("email") ?? "",
  });

  if (!parsed.success) return { error: await msg(parsed.error.issues[0].message) };
  // The user agreement is part of the sign-up; the browser's `required` is not trusted.
  if (formData.get("acceptTerms") !== "1") return { error: await msg("termsRequired") };

  const ip = await clientIp();
  const limited = rateLimit(`register:${ip}`, LIMITS.register.limit, LIMITS.register.windowMs, LIMITS.register.blockMs);
  if (!limited.ok) {
    return { error: await msg("registerThrottled", { n: limited.retryAfterSeconds }) };
  }

  const { growId, password } = parsed.data;
  const email = parsed.data.email.trim().toLowerCase() || null;

  // The server takes a limited number of GrowIDs (registration.ts)
  const places = await registrationState();
  if (!places.open) return { error: await msg("registrationFull", { limit: places.limit }) };

  // GrowID is case-insensitive (as in the game)
  const growIdKey = growId.toLowerCase();
  if (await growIdLooksTaken(growId)) return { error: await msg("growIdTaken", { growId }) }; // @note reserved names and staff look-alikes (src/lib/growid-guard.ts)
  const existing = await db.user.findUnique({
    where: { growIdKey },
    select: { growId: true },
  });
  if (existing) return { error: await msg("growIdTaken", { growId }) };

  const emailKey = email ? blindIndex(email) : null;
  if (emailKey && (await db.user.findFirst({ where: { emailKey } }))) return { error: await msg("emailTaken") };
  // A GrowID still waiting for an old sign-up code stays reserved until it expires
  if (await db.pendingSignup.findFirst({ where: { growIdKey, expiresAt: { gt: new Date() } } })) return { error: await msg("growIdTaken", { growId }) };

  /* The account is created at once: verifying the e-mail is optional (Settings) */
  const made = await createAccount({ growId, growIdKey, password, email, emailKey, locale: await getLocale() });
  if (made === "taken") return { error: await msg("growIdTaken", { growId }) };
  if (!made) return { error: await msg("registrationFull", { limit: places.limit }) };
  redirect("/panel");
}


/** A member who signed up before the current user agreement accepts it (TermsGate). */
export async function acceptTermsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (formData.get("acceptTerms") !== "1") return { error: await msg("termsRequired") };
  await db.user.update({ where: { id: user.id }, data: { termsVersion: TERMS_VERSION, termsAcceptedAt: new Date() } });
  await logActivity(user.id, `User agreement ${TERMS_VERSION} accepted`, "ACCOUNT");
  redirect("/panel");
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const growId = String(formData.get("growId") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  // If unchecked the session lives 12 hours, if checked 60 days
  const remember = formData.get("remember") === "1";

  if (!growId || !password) return { error: await msg("credentialsRequired") };
  // No GrowID is longer than 18 characters and no password longer than 128
  if (growId.length > 32 || password.length > 1024) return { error: await msg("loginWrong") };

  // Against brute force: limit by both IP and account
  const ip = await clientIp();
  const ipKey = `login:ip:${ip}`;
  const userKey = `login:id:${growId.toLowerCase()}`;

  for (const key of [ipKey, userKey]) {
    const limited = rateLimit(key, LIMITS.login.limit, LIMITS.login.windowMs, LIMITS.login.blockMs);
    if (!limited.ok) {
      return { error: await msg("loginThrottled", { n: limited.retryAfterSeconds }) };
    }
  }

  const user = await db.user.findUnique({ where: { growIdKey: growId.toLowerCase() } });
  const passwordOk = await comparePassword(password, user?.password ?? TIMING_DUMMY_HASH);
  if (!user || !passwordOk) {
    await noteFailedLogin({ attempted: growId, user });
    // The same error message: whether the account exists is not leaked
    return { error: await msg("loginWrong") };
  }

  /*
    Only the account counter resets on success. The address counter keeps
    counting failures: resetting it let one valid account reset the limit for
    guesses against every other account from the same address.
  */
  resetRateLimit(userKey);
  refundRateLimit(ipKey);
  // An older, cheaper hash is replaced with today's cost (the password itself is unchanged)
  if (needsRehash(user.password)) {
    // A password change while hashing must win over this optional upgrade.
    await db.user.updateMany({
      where: { id: user.id, password: user.password },
      data: { password: await hashPassword(password) },
    }).catch(() => undefined);
  }
  if (user.banned) {
    // When it has expired the ban is lifted
    if (user.bannedUntil && user.bannedUntil < new Date()) {
      await db.user.update({
        where: { id: user.id },
        data: { banned: false, bannedUntil: null, banReason: null },
      });
    } else {
      const detail = (
        await Promise.all([
          user.banReason ? msg("banReason", { reason: user.banReason }) : null,
          user.bannedUntil
            ? msg("banUntil", { date: await formatMoment(user.bannedUntil) })
            : msg("banPermanent"),
        ])
      )
        .filter(Boolean)
        .join(" · ");
      await noteBannedLogin(user, "site ban");
      return { error: await msg("accountSuspended", { detail }) };
    }
  }

  /* A ban issued in the game also applies on the site */
  {
    const game = await gameModeration(user);
    if (game?.banned) {
      await noteBannedLogin(user, "game ban");
      const detail = (
        await Promise.all([
          game.banReason ? msg("banReason", { reason: game.banReason }) : null,
          game.bannedUntil ? msg("banUntil", { date: await formatMoment(game.bannedUntil) }) : msg("banPermanent"),
        ])
      )
        .filter(Boolean)
        .join(" · ");
      return { error: await msg("accountSuspended", { detail }) };
    }
  }

  // With two-step login on, the password alone is not enough: a code is sent to the email first.
  const userEmail = decrypt(user.email);
  if (user.otpEnabled && user.emailVerified && userEmail) {
    // Daily mail budget (mail-budget.ts): a known password must not become a mail cannon
    const budget = await reserveMail(user, "LOGIN");
    if (!budget.ok) return { error: await msg("otpRequestThrottled", { n: budget.retryMinutes }) };

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");

    await db.emailOtp.updateMany({
      where: { userId: user.id, purpose: "LOGIN", consumedAt: null },
      data: { consumedAt: new Date() },
    });
    await db.emailOtp.create({
      data: {
        userId: user.id,
        purpose: "LOGIN",
        email: encrypt(userEmail)!,
        codeHash: await hashPassword(code),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    const locale = isLocale(user.locale) ? user.locale : "en";
    const mail = await sendOtpMail(userEmail, code, user.growId, locale);
    if (!mail.sent) return { error: await msg("otpSendFailed") };

    await startPendingLogin(user.id, remember, user.sessionVersion);
    await logActivity(user.id, "Login verification code sent", "LOGIN");
    redirect("/login/verify");
  }

  await db.user.update({ where: { id: user.id }, data: { lastSeen: new Date() } });
  await logActivity(user.id, "Logged in to the panel", "LOGIN");
  await noteLoginSuccess(user);
  await createSession({ sub: user.id, growId: user.growId, role: user.role, sessionVersion: user.sessionVersion }, remember);

  redirect("/panel");
}

/** The second step of login: verifies the code sent to the email and opens the session. */
export async function verifyLoginOtpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const pending = await readPendingLogin();
  if (!pending) return { error: await msg("otpTimedOut") };
  const { userId, remember } = pending;

  const limited = rateLimit(`loginotp:${userId}`, LIMITS.otpVerify.limit, LIMITS.otpVerify.windowMs, LIMITS.otpVerify.blockMs);
  if (!limited.ok) {
    return { error: await msg("otpThrottled", { n: limited.retryAfterSeconds }) };
  }

  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) return { error: await msg("otpSixDigits") };

  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || user.banned || user.sessionVersion !== pending.sessionVersion || (await gameModeration(user))?.banned) return { error: await msg("accountNotFound") };

  const otp = await db.emailOtp.findFirst({
    where: { userId, purpose: "LOGIN", consumedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (!otp) return { error: await msg("otpNonePending") };
  if (otp.expiresAt < new Date()) return { error: await msg("otpCodeExpired") };
  if (otp.attempts >= 5) return { error: await msg("otpTooManyWrong") };

  /*
    The attempt is counted BEFORE the comparison, in one conditional write:
    parallel guesses cannot all read "attempts < 5" and exceed the limit.
  */
  const slot = await db.emailOtp.updateMany({
    where: { id: otp.id, consumedAt: null, attempts: { lt: 5 } },
    data: { attempts: { increment: 1 } },
  });
  if (slot.count !== 1) return { error: await msg("otpTooManyWrong") };

  if (!(await comparePassword(code, otp.codeHash))) {
    await noteFailedOtp(user);
    return { error: await msg("otpWrong", { n: Math.max(5 - otp.attempts - 1, 0) }) };
  }

  const claimed = await db.emailOtp.updateMany({ where: { id: otp.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
  if (claimed.count !== 1) return { error: await msg("otpCodeExpired") };
  await db.user.update({ where: { id: user.id }, data: { lastSeen: new Date() } });
  await clearPendingLogin();
  await logActivity(user.id, "Signed in with two-step verification", "LOGIN");
  await noteLoginSuccess(user);
  await createSession({ sub: user.id, growId: user.growId, role: user.role, sessionVersion: user.sessionVersion }, remember);

  redirect("/panel");
}

/** Cancels the pending login. */
export async function cancelPendingLoginAction() {
  await clearPendingLogin();
  redirect("/login");
}

/**
 * Signs out of THIS device.
 *
 * The player may be signed in on several devices at once; the others - and the
 * game's remembered login - stay signed in. This login's id is revoked, so a
 * copy of this cookie stops working as well (session-revocation.ts).
 */
export async function logoutAction() {
  const session = await readSession();
  if (session) await revokeSession(session.sid, (session.exp ?? 0) * 1000);
  await destroySession();
  await clearPendingLogin();
  redirect("/");
}

/**
 * Signs out everywhere: every browser and every remembered game login.
 *
 * Bumping `sessionVersion` ends every session of the account at once - the
 * answer to "someone else may have my session". The condition skips a stale
 * cookie, so an already-dead session cannot sign out a newer login.
 */
export async function logoutEverywhereAction() {
  const session = await readSession();
  if (session && (await getCurrentUser())) {
    await db.user.updateMany({
      where: { id: session.sub, sessionVersion: session.sessionVersion ?? 0 },
      data: { sessionVersion: { increment: 1 } },
    });
    await logActivity(session.sub, "Signed out of every device", "LOGIN");
  }
  await destroySession();
  await clearPendingLogin();
  redirect("/login");
}

/** Checks on the register form whether the GrowID is available. */
export async function checkGrowIdAction(growId: string): Promise<{ available: boolean; reason?: string }> {
  const ip = await clientIp();
  const limited = rateLimit(`growid:${ip}`, LIMITS.growIdCheck.limit, LIMITS.growIdCheck.windowMs, LIMITS.growIdCheck.blockMs);
  if (!limited.ok) return { available: false, reason: await msg("checkThrottled") };

  const parsed = growIdSchema.safeParse(growId);
  if (!parsed.success) return { available: false, reason: await msg(parsed.error.issues[0].message) };
  if (await growIdLooksTaken(parsed.data)) return { available: false, reason: await msg("growIdAlreadyTaken") };

  const taken = await db.user.findUnique({ where: { growIdKey: parsed.data.toLowerCase() }, select: { id: true } });
  return taken ? { available: false, reason: await msg("growIdAlreadyTaken") } : { available: true };
}

/* ------------------------------------------------------------------ */
/* Worlds                                                              */
/* ------------------------------------------------------------------ */

/**
 * Worlds are now locked only in the game.
 *
 * Creating, locking and deleting a world from the site was removed: ownership
 * is decided in a single place, the game server (by placing a World Lock). The
 * site only displays. The old server actions were deleted too - removing them
 * from the interface is not enough, they would remain as callable endpoints.
 */

/* ------------------------------------------------------------------ */
/* OldToken shop and membership (demo payment)                         */
/* ------------------------------------------------------------------ */

/**
 * NO LONGER INCREASES THE BALANCE.
 *
 * This action used to load the pack straight onto the account: anyone could
 * submit the form as many times as they wanted and mint themselves unlimited
 * OldToken. Loading now happens only with the founder's approval - the pack
 * is added to the cart and a request is created from the cart.
 *
 * The action stays so old call sites do not break; it directs the user to
 * the correct flow.
 */
export async function buyTokensAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const packId = String(formData.get("packId") ?? "");
  const pack = await findTokenPack(packId);
  if (!pack) {
    await reportForged(user, "buyTokensAction", `unknown pack ${describe(packId)}`);
    return { error: await msg("packInvalid") };
  }

  return {
    error: await msg("tokenDirectTopUp"),
  };
}

export async function changePlanAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const planId = String(formData.get("planId") ?? "") as PlanId;
  // Own keys only: "__proto__" or "constructor" must not resolve to an object
  const plan = Object.hasOwn(PLANS, planId) ? PLANS[planId] : undefined;
  if (!plan) {
    await reportForged(user, "changePlanAction", `unknown plan ${describe(planId)}`);
    return { error: await msg("planInvalid") };
  }
  /*
    Since 2026-11-21 memberships are not bought: the OldToken topped up in
    total unlocks them for good (lib/plans.ts, supporter.ts promoteByDeposits).
  */
  return { error: await msg("planByDeposit", { supporter: PLANS.VIP.deposit, super: PLANS.LEGEND.deposit }) };
}

/* ------------------------------------------------------------------ */
/* Market                                                              */
/* ------------------------------------------------------------------ */

export async function createListingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();

  // The plan limit restricts the number of open listings but it could be
  // flooded with an open/close loop; the hourly limit closes that hole.
  const limited = rateLimit(
    `listing:${user.id}`,
    LIMITS.listing.limit,
    LIMITS.listing.windowMs,
    LIMITS.listing.blockMs,
  );
  if (!limited.ok) {
    return {
      error: await msg("listingThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }),
    };
  }

  const itemField = intField(formData.get("itemId"));
  const amountField = intField(formData.get("amount"));
  const priceField = intField(formData.get("unitPrice"));

  for (const [name, field] of [["itemId", itemField], ["amount", amountField], ["unitPrice", priceField]] as const) {
    if (!field.ok && field.forged) {
      await reportForged(user, "createListingAction", `${name}: ${field.reason}`);
      return { error: await msg(name === "itemId" ? "itemNotSelected" : name === "amount" ? "amountRange" : "unitPriceMin") };
    }
  }
  if (!itemField.ok) return { error: await msg("itemNotSelected") };
  if (!amountField.ok || amountField.value < 1 || amountField.value > MAX_LISTING_AMOUNT) return { error: await msg("amountRange") };
  if (!priceField.ok || priceField.value < 1) return { error: await msg("unitPriceMin") };
  if (priceField.value > MAX_UNIT_PRICE) return { error: await msg("unitPriceMax", { n: MAX_UNIT_PRICE }) };
  const itemId = itemField.value;
  const amount = amountField.value;
  const unitPrice = priceField.value;

  const plan = activePlan(user);
  if (plan.listingLimit === 0) return { error: await msg("listingNotAllowed") };
  // A listing awaiting escrow also counts towards the limit - otherwise the limit would be exceeded
  const open = await db.listing.count({ where: { sellerId: user.id, status: { in: ["OPEN", "ESCROW"] } } });
  if (open >= plan.listingLimit) {
    return { error: await msg("listingLimit", { plan: plan.name, n: plan.listingLimit }) };
  }

  const item = await db.item.findUnique({ where: { id: itemId } });
  if (!item) return { error: await msg("itemNotFound") };
  // A catalogue record with no counterpart in the game cannot be delivered
  if (!item.itemId) return { error: await msg("itemNotTradeable") };

  await openListing({
    sellerId: user.id,
    sellerGrowId: user.growId,
    item: { id: item.id, itemId: item.itemId, name: item.name },
    amount,
    unitPrice,
  });
  await logActivity(user.id, `Listed ${amount} ${item.name} (waiting for escrow)`, "TRADE");
  await syncMarket(true);

  revalidatePath("/panel/market");
  revalidatePath("/market");
  return { ok: await msg("listingEscrow", { item: item.name, n: amount }) };
}

export async function cancelListingAction(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "").slice(0, 64);
  if (!id) return;

  // The cancel button is only rendered on the seller's own listings
  const owner = await db.listing.findUnique({ where: { id }, select: { sellerId: true } });
  if (owner && owner.sellerId !== user.id) {
    await reportForeign(user, "cancelListingAction", `listing ${id} belongs to another player`, owner.sellerId);
    return;
  }

  // The item in escrow is delivered back to the seller (see src/lib/market.ts)
  await cancelListing(id, user.id);
  revalidatePath("/panel/market");
  revalidatePath("/market");
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export async function updateProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const emailRaw = String(formData.get("email") ?? "").trim().toLowerCase();
  // Saving the existing address must preserve its verification and OTP.
  if (emailRaw === (user.email ?? "").toLowerCase()) return { ok: await msg(emailRaw ? "emailSaved" : "emailRemoved") };
  // Changing the address would otherwise bypass the e-mail code required
  // by the explicit two-step-disable action.
  if (user.otpEnabled) return { error: await msg("emailChangeNeedsOtpDisable") };

  // Each try answers "is this address registered?" (emailTaken): keep that slow
  const limited = rateLimit(`profile:${user.id}`, 10, 60 * 60_000, 30 * 60_000);
  if (!limited.ok) return { error: await msg("requestThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }) };

  /*
    The recovery address decides who can reset the password: a borrowed or
    stolen session must not be able to point it at another inbox. The
    current password is asked, as for a password change.
  */
  const current = String(formData.get("currentPassword") ?? "");
  if (!current) return { error: await msg("emailChangeNeedsPassword") };
  if (current.length > 1024 || !(await comparePassword(current, user.password))) {
    await noteFailedPasswordCheck(user, "email change");
    return { error: await msg("currentPasswordWrong") };
  }

  if (emailRaw) {
    const valid = z.string().email().safeParse(emailRaw);
    if (!valid.success) return { error: await msg("emailInvalid") };
    const taken = await db.user.findFirst({
      where: { emailKey: blindIndex(emailRaw), NOT: { id: user.id } },
    });
    if (taken) return { error: await msg("emailTaken") };
  }

  // The old verified address hears about it (it no longer gets the codes)
  const oldEmail = user.email && user.emailVerified ? user.email : null;
  // When the email changes, verification and two-step login are reset
  await db.user.update({
    where: { id: user.id },
    data: {
      email: emailRaw ? encrypt(emailRaw) : null,
      emailKey: emailRaw ? blindIndex(emailRaw) : null,
      emailVerified: false,
      otpEnabled: false,
    },
  });
  if (oldEmail && (await reserveMail(user, "NOTICE")).ok)
    await sendNoticeMail(oldEmail, user.growId, "email", isLocale(user.locale) ? user.locale : "en").catch(() => undefined);
  await logActivity(user.id, emailRaw ? "Recovery email changed" : "Recovery email removed", "ACCOUNT");
  revalidatePath("/panel/settings");
  return { ok: await msg(emailRaw ? "emailSaved" : "emailRemoved") };
}

export async function changePasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();

  // Prevents brute-forcing the current password with a stolen session
  const limited = rateLimit(
    `pwchange:${user.id}`,
    LIMITS.passwordChange.limit,
    LIMITS.passwordChange.windowMs,
    LIMITS.passwordChange.blockMs,
  );
  if (!limited.ok) {
    return {
      error: await msg("passwordThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }),
    };
  }

  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");

  if (next.length < 8) return { error: await msg("newPasswordMin") };
  if (next.length > PASSWORD_MAX) return { error: await msg("passwordMax") };
  if (current.length > 1024 || !(await comparePassword(current, user.password))) {
    await noteFailedPasswordCheck(user, "password change");
    return { error: await msg("currentPasswordWrong") };
  }

  /*
    The new password ends every other session (sessionVersion), this device
    gets a fresh session with the same "remember me" lifetime it had.
  */
  const remember = (await readSession())?.remember ?? false;
  const updated = await db.user.update({ where: { id: user.id }, data: { password: await hashPassword(next), sessionVersion: { increment: 1 } } });
  await createSession({ sub: updated.id, growId: updated.growId, role: updated.role, sessionVersion: updated.sessionVersion }, remember);
  await logActivity(user.id, await msg("passwordChangedLog"), "ACCOUNT");
  return { ok: await msg("passwordUpdated") };
}

/**
 * Deletes the account - only with the current password.
 *
 * A borrowed or stolen session must not be enough to destroy an account,
 * its balances and its history.
 */
export async function deleteAccountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const limited = rateLimit(`delete:${user.id}`, LIMITS.accountDelete.limit, LIMITS.accountDelete.windowMs, LIMITS.accountDelete.blockMs);
  if (!limited.ok) return { error: await msg("passwordThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }) };

  const password = String(formData.get("password") ?? "");
  if (!password || password.length > 1024 || !(await comparePassword(password, user.password))) {
    await noteFailedPasswordCheck(user, "account deletion");
    return { error: await msg("currentPasswordWrong") };
  }

  await db.user.delete({ where: { id: user.id } });
  await destroySession();
  redirect("/");
}

/* ------------------------------------------------------------------ */
/* Price governance: community proposal + unanimity, staff direct      */
/* ------------------------------------------------------------------ */

/**
 * Applies the price and records a REAL price point.
 *
 * Price history is not made up: only real price changes are recorded.
 * If several changes happen on the same day, that day's point is updated;
 * when a new day starts the old points are shifted back one day.
 */
async function applyPrice(itemId: number, priceWl: number, source: "VOTE" | "ADMIN") {
  const item = await db.item.findUnique({ where: { id: itemId } });
  if (!item) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const newest = await db.pricePoint.findFirst({
    where: { itemId },
    orderBy: { day: "asc" },
  });

  const sameDay = newest && newest.date.getTime() === today.getTime();

  if (sameDay) {
    await db.pricePoint.update({ where: { id: newest.id }, data: { price: priceWl } });
  } else {
    // New day: shift the existing points back one day, add today
    if (newest) {
      await db.$executeRaw`UPDATE PricePoint SET day = day + 1 WHERE itemId = ${itemId}`;
    }
    await db.pricePoint.create({ data: { itemId, day: 0, price: priceWl, date: today } });
  }

  // 24-hour change: relative to the real price of the previous day
  const previous = await db.pricePoint.findFirst({ where: { itemId, day: 1 } });
  const base = previous?.price ?? item.priceWl;
  const change = base > 0 ? ((priceWl - base) / base) * 100 : 0;

  await db.item.update({
    where: { id: itemId },
    data: {
      priceWl,
      change24h: Math.round(change * 100) / 100,
      updatedAt: new Date(),
      priceSource: source,
      estimated: false,
    },
  });

  revalidatePath(`/items/${item.slug}`);
  revalidatePath("/items");
  revalidatePath("/market");
}

export async function proposePriceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // Hidden field of the item page; anything but a positive whole number is no item at all
  const itemField = intField(formData.get("itemId"));
  if (!itemField.ok || itemField.value < 1) return { error: await msg("itemNotFound") };
  const itemId = itemField.value;
  const priceField = intField(formData.get("priceWl"));
  if (!priceField.ok && priceField.forged) {
    await reportForged(user, "proposePriceAction", `priceWl: ${priceField.reason}`);
    return { error: await msg("priceMin") };
  }
  const priceWl = priceField.ok ? priceField.value : NaN;
  const note = String(formData.get("note") ?? "").slice(0, 200);

  const limited = rateLimit(`price:${user.id}`, LIMITS.priceProposal.limit, LIMITS.priceProposal.windowMs, LIMITS.priceProposal.blockMs);
  if (!limited.ok) {
    return { error: await msg("proposalThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }) };
  }

  const item = await db.item.findUnique({ where: { id: itemId } });
  if (!item) return { error: await msg("itemNotFound") };

  // The jump limit does not apply to a first price (an item not yet priced)
  const check = validateProposedPrice(priceWl, item.priceWl, isStaff(user.role) || item.priceWl === 0);
  if (!check.ok) return { error: await msg(check.error, check.vars) };

  const open = await db.priceProposal.findFirst({ where: { itemId, status: "OPEN" } });
  if (open) return { error: await msg("proposalOpenExists") };

  await db.priceProposal.create({
    data: { itemId, userId: user.id, priceWl, oldPrice: item.priceWl, note },
  });
  await logActivity(user.id, `Proposed ${priceWl} WL for ${item.name}`, "PRICE");

  revalidatePath(`/items/${item.slug}`);
  return { ok: await msg("proposalOpened", { n: REQUIRED_APPROVALS }) };
}

export async function votePriceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();

  // Limits a single account's voting flow; the one-vote-per-proposal rule is enforced separately
  const limited = rateLimit(
    `pricevote:${user.id}`,
    LIMITS.priceVote.limit,
    LIMITS.priceVote.windowMs,
    LIMITS.priceVote.blockMs,
  );
  if (!limited.ok) {
    return {
      error: await msg("voteThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }),
    };
  }

  const proposalId = String(formData.get("proposalId") ?? "");
  const approve = String(formData.get("approve") ?? "") === "1";

  const proposal = await db.priceProposal.findUnique({
    where: { id: proposalId },
    include: { item: true, votes: true },
  });
  if (!proposal) return { error: await msg("proposalNotFound") };
  if (proposal.status !== "OPEN") return { error: await msg("proposalClosed") };
  if (proposal.userId === user.id) return { error: await msg("proposalOwn") };
  if (proposal.votes.some((v) => v.userId === user.id)) return { error: await msg("proposalVoted") };

  try {
    await db.priceVote.create({ data: { proposalId, userId: user.id, approve } });
  } catch (err) {
    // Double click: the (proposal, user) unique index already holds this vote
    if ((err as { code?: string }).code === "P2002") return { error: await msg("proposalVoted") };
    throw err;
  }
  // Tally from the stored votes, not the earlier read: a parallel vote counts too
  const votes = await db.priceVote.findMany({ where: { proposalId }, select: { approve: true } });
  const tally = tallyVotes(votes);

  // A single reject vote breaks unanimity -> the proposal drops
  if (!tally.unanimous) {
    await db.priceProposal.updateMany({
      where: { id: proposalId, status: "OPEN" },
      data: {
        status: "REJECTED",
        resolvedAt: new Date(),
        resolvedNote: "No consensus (a reject vote was cast).",
      },
    });
    revalidatePath(`/items/${proposal.item.slug}`);
    return { ok: await msg("rejectRecorded") };
  }

  if (tally.passed) {
    // Only the vote that closes the proposal applies the price, once
    const closed = await db.priceProposal.updateMany({
      where: { id: proposalId, status: "OPEN" },
      data: {
        status: "APPLIED",
        resolvedAt: new Date(),
        resolvedNote: `Consensus reached with ${tally.approvals} approvals.`,
      },
    });
    if (closed.count !== 1) return { error: await msg("proposalClosed") };
    await applyPrice(proposal.itemId, proposal.priceWl, "VOTE");
    await logActivity(
      proposal.userId,
      `${proposal.item.name} price set to ${proposal.priceWl} WL by community vote`,
      "PRICE",
    );
    return { ok: await msg("unanimity", { item: proposal.item.name, price: proposal.priceWl }) };
  }

  revalidatePath(`/items/${proposal.item.slug}`);
  return { ok: await msg("approveRecorded", { n: tally.remaining }) };
}

export async function adminSetPriceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isStaff(user.role)) {
    await reportEscalation(user, "adminSetPriceAction", "staff");
    return { error: await msg("noPermission") };
  }

  const itemField = intField(formData.get("itemId"));
  if (!itemField.ok || itemField.value < 1) return { error: await msg("itemNotFound") };
  const itemId = itemField.value;
  const priceField = intField(formData.get("priceWl"));
  if (!priceField.ok && priceField.forged) {
    await reportForged(user, "adminSetPriceAction", `priceWl: ${priceField.reason}`);
    return { error: await msg("priceMin") };
  }
  const priceWl = priceField.ok ? priceField.value : NaN;

  const item = await db.item.findUnique({ where: { id: itemId } });
  if (!item) return { error: await msg("itemNotFound") };

  const check = validateProposedPrice(priceWl, item.priceWl, true);
  if (!check.ok) return { error: await msg(check.error, check.vars) };

  // When staff change it directly, close the open proposal if there is one
  await db.priceProposal.updateMany({
    where: { itemId, status: "OPEN" },
    data: {
      status: "REJECTED",
      resolvedAt: new Date(),
      resolvedBy: user.growId,
      resolvedNote: "Staff updated the price directly.",
    },
  });

  await applyPrice(itemId, priceWl, "ADMIN");
  await logActivity(user.id, `${item.name} price set to ${priceWl} WL by staff`, "PRICE");

  return { ok: await msg("priceUpdated", { item: item.name, price: priceWl }) };
}

export async function adminResolveProposalAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isStaff(user.role)) {
    await reportEscalation(user, "adminResolveProposalAction", "staff");
    return { error: await msg("noPermission") };
  }

  const proposalId = String(formData.get("proposalId") ?? "");
  const approve = String(formData.get("approve") ?? "") === "1";

  const proposal = await db.priceProposal.findUnique({
    where: { id: proposalId },
    include: { item: true },
  });
  if (!proposal) return { error: await msg("proposalNotFound") };
  if (proposal.status !== "OPEN") return { error: await msg("proposalAlreadyClosed") };

  // Conditional: two staff members (or a vote) closing it at once decide only once
  const closed = await db.priceProposal.updateMany({
    where: { id: proposalId, status: "OPEN" },
    data: {
      status: approve ? "APPLIED" : "REJECTED",
      resolvedAt: new Date(),
      resolvedBy: user.growId,
      resolvedNote: approve ? "Approved by staff." : "Rejected by staff.",
    },
  });
  if (closed.count !== 1) return { error: await msg("proposalAlreadyClosed") };

  if (approve) {
    await applyPrice(proposal.itemId, proposal.priceWl, "ADMIN");
  }

  revalidatePath(`/items/${proposal.item.slug}`);
  return {
    ok: approve
      ? await msg("proposalApplied", { price: proposal.priceWl })
      : await msg("proposalDismissed"),
  };
}
