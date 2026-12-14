import "server-only";
import nodemailer from "nodemailer";
import type { Locale } from "@/i18n/config";

/**
 * Sending email.
 *
 * SMTP settings are read from the .env file. If there are none the system
 * stays in the "not configured" state: the OTP feature looks disabled in the
 * interface and the code is sent nowhere. During development the code can be
 * printed to the server console with MAIL_DEV_LOG=true.
 *
 * .env example:
 *   SMTP_HOST="smtp.example.com"
 *   SMTP_PORT="587"
 *   SMTP_USER="no-reply@oldgrowtopia.com"
 *   SMTP_PASS="..."
 *   SMTP_FROM="OldGrowtopia <no-reply@oldgrowtopia.com>"
 *   SMTP_SECURE="false"        # true if you use 465
 *   MAIL_DEV_LOG="true"        # development only
 */

export function mailConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT ?? 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM ?? (user ? `OldGrowtopia <${user}>` : "");
  const secure = String(process.env.SMTP_SECURE ?? "").toLowerCase() === "true" || port === 465;

  return { host, port, user, pass, from, secure };
}

/** Are the SMTP settings complete? The interface uses this to enable/disable OTP. */
export function isMailConfigured() {
  const c = mailConfig();
  return Boolean(c.host && c.user && c.pass && c.from);
}

/**
 * MAIL_DEV_LOG prints codes to the console instead of mailing them. In
 * production the console is the PM2 log, which ops-monitor copies to
 * logs/site and the Logs page: a forgotten MAIL_DEV_LOG=true there would turn
 * every login code into a log line. So production honours it only in the
 * isolated test environment (TEST_ISOLATED, scripts/test-vps.ts).
 */
export function mailDevLog(env: Record<string, string | undefined> = process.env) {
  if (String(env.MAIL_DEV_LOG ?? "").toLowerCase() !== "true") return false;
  return env.NODE_ENV !== "production" || env.TEST_ISOLATED === "true";
}

/** Text placed into the HTML mail; GrowIDs are [A-Za-z0-9_] today, this keeps it that way. */
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

function getTransporter() {
  if (transporter) return transporter;
  const c = mailConfig();
  transporter = nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: c.secure,
    auth: { user: c.user, pass: c.pass },
  });
  return transporter;
}

export type MailResult = { sent: boolean; reason?: "not-configured" | "error"; detail?: string };

export async function sendMail(to: string, subject: string, html: string, text: string): Promise<MailResult> {
  if (!isMailConfigured()) {
    if (mailDevLog()) {
      console.log(`\n[mail:dev] -> ${to}\n[mail:dev] ${subject}\n[mail:dev] ${text}\n`);
      return { sent: true };
    }
    return { sent: false, reason: "not-configured" };
  }

  try {
    await getTransporter().sendMail({ from: mailConfig().from, to, subject, html, text });
    return { sent: true };
  } catch (err) {
    console.error("[mail] failed to send:", err);
    return { sent: false, reason: "error", detail: err instanceof Error ? err.message : String(err) };
  }
}

/* ------------------------------------------------------------------ */
/* Templates - by the user's language                                  */
/* ------------------------------------------------------------------ */

/**
 * Texts of the verification email.
 *
 * A missing language falls back to English; email can still be sent even if
 * this is not updated when a new language is added.
 */
const OTP_TEXT: Partial<
  Record<Locale, { subject: string; intro: string; expires: string; ignore: string }>
> = {
  en: {
    subject: "Your OldGrowtopia verification code",
    intro: "Here is your one-time verification code:",
    expires: "The code is valid for 10 minutes.",
    ignore: "If you did not request this, you can safely ignore this email.",
  },
  tr: {
    subject: "OldGrowtopia doğrulama kodun",
    intro: "Tek kullanımlık doğrulama kodun:",
    expires: "Kod 10 dakika geçerlidir.",
    ignore: "Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.",
  },
  id: {
    subject: "Kode verifikasi OldGrowtopia kamu",
    intro: "Ini kode verifikasi sekali pakai kamu:",
    expires: "Kode berlaku 10 menit.",
    ignore: "Jika kamu tidak meminta ini, abaikan saja email ini.",
  },
  es: {
    subject: "Tu código de verificación de OldGrowtopia",
    intro: "Este es tu código de un solo uso:",
    expires: "El código es válido durante 10 minutos.",
    ignore: "Si no lo solicitaste, puedes ignorar este correo.",
  },
  pt: {
    subject: "Seu código de verificação do OldGrowtopia",
    intro: "Este é o seu código de uso único:",
    expires: "O código vale por 10 minutos.",
    ignore: "Se você não pediu isso, pode ignorar este e-mail.",
  },
  fr: {
    subject: "Votre code de vérification OldGrowtopia",
    intro: "Voici votre code à usage unique :",
    expires: "Le code est valable 10 minutes.",
    ignore: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.",
  },
  de: {
    subject: "Dein OldGrowtopia-Bestätigungscode",
    intro: "Hier ist dein Einmalcode:",
    expires: "Der Code ist 10 Minuten gültig.",
    ignore: "Wenn du das nicht angefordert hast, kannst du diese E-Mail ignorieren.",
  },
  ru: {
    subject: "Ваш код подтверждения OldGrowtopia",
    intro: "Ваш одноразовый код подтверждения:",
    expires: "Код действует 10 минут.",
    ignore: "Если вы это не запрашивали, просто проигнорируйте письмо.",
  },
  ar: {
    subject: "رمز التحقق الخاص بك في OldGrowtopia",
    intro: "هذا رمز التحقق لمرة واحدة:",
    expires: "الرمز صالح لمدة 10 دقائق.",
    ignore: "إذا لم تطلب هذا، يمكنك تجاهل هذا البريد.",
  },
  zh: {
    subject: "你的 OldGrowtopia 验证码",
    intro: "这是你的一次性验证码：",
    expires: "验证码 10 分钟内有效。",
    ignore: "如果不是你本人操作，可以忽略这封邮件。",
  },
  ja: {
    subject: "OldGrowtopia の確認コード",
    intro: "ワンタイム確認コードはこちらです:",
    expires: "コードの有効期限は10分です。",
    ignore: "心当たりがない場合は、このメールを無視してください。",
  },
};

export async function sendOtpMail(to: string, code: string, growId: string, locale: Locale) {
  const t = OTP_TEXT[locale] ?? OTP_TEXT.en!;

  const text = `${growId},\n\n${t.intro}\n\n${code}\n\n${t.expires}\n${t.ignore}\n\nOldGrowtopia`;

  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#070b10;color:#eaf2f8;padding:32px">
  <div style="max-width:480px;margin:0 auto;background:#0f1720;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:28px">
    <p style="margin:0 0 4px;font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#5ee08a;font-weight:700">OldGrowtopia</p>
    <p style="margin:0 0 20px;font-size:15px;color:#a9bacb">${escapeHtml(growId)}, ${t.intro}</p>
    <p style="margin:0 0 20px;font-family:ui-monospace,Consolas,monospace;font-size:34px;font-weight:800;letter-spacing:.28em;color:#5ee08a">${escapeHtml(code)}</p>
    <p style="margin:0 0 6px;font-size:13px;color:#7d90a3">${t.expires}</p>
    <p style="margin:0;font-size:13px;color:#5b6e81">${t.ignore}</p>
  </div>
</div>`;

  return sendMail(to, t.subject, html, text);
}

/* ------------------------------------------------------------------ */
/* Password reset and account notices                                  */
/* ------------------------------------------------------------------ */

const RESET_TEXT: Partial<Record<Locale, { subject: string; intro: string }>> = {
  en: { subject: "Reset your OldGrowtopia password", intro: "someone asked to reset your password. Your reset code:" },
  tr: { subject: "OldGrowtopia şifre sıfırlama", intro: "şifreni sıfırlamak için bir istek geldi. Sıfırlama kodun:" },
  id: { subject: "Atur ulang kata sandi OldGrowtopia", intro: "ada permintaan untuk mengatur ulang kata sandimu. Kode atur ulang:" },
};

/** The password reset code (Forgot password?). The same look as the verification code. */
export async function sendResetMail(to: string, code: string, growId: string, locale: Locale) {
  const r = RESET_TEXT[locale] ?? RESET_TEXT.en!;
  const t = OTP_TEXT[locale] ?? OTP_TEXT.en!;
  const text = `${growId},\n\n${r.intro}\n\n${code}\n\n${t.expires}\n${t.ignore}\n\nOldGrowtopia`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#070b10;color:#eaf2f8;padding:32px">
  <div style="max-width:480px;margin:0 auto;background:#0f1720;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:28px">
    <p style="margin:0 0 4px;font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#5ee08a;font-weight:700">OldGrowtopia</p>
    <p style="margin:0 0 20px;font-size:15px;color:#a9bacb">${escapeHtml(growId)}, ${r.intro}</p>
    <p style="margin:0 0 20px;font-family:ui-monospace,Consolas,monospace;font-size:34px;font-weight:800;letter-spacing:.28em;color:#5ee08a">${escapeHtml(code)}</p>
    <p style="margin:0 0 6px;font-size:13px;color:#7d90a3">${t.expires}</p>
    <p style="margin:0;font-size:13px;color:#5b6e81">${t.ignore}</p>
  </div>
</div>`;
  return sendMail(to, r.subject, html, text);
}

export type NoticeKind = "password" | "email";

const NOTICE_TEXT: Partial<Record<Locale, Record<NoticeKind, { subject: string; body: string }> & { warn: string }>> = {
  en: {
    password: { subject: "Your OldGrowtopia password was changed", body: "the password of your account was just changed." },
    email: { subject: "Your OldGrowtopia email was changed", body: "the recovery email of your account was just changed. This address will no longer receive its codes." },
    warn: "If this wasn't you, contact OldGrowtopia support right away.",
  },
  tr: {
    password: { subject: "OldGrowtopia şifren değiştirildi", body: "hesabının şifresi az önce değiştirildi." },
    email: { subject: "OldGrowtopia e-postan değiştirildi", body: "hesabının kurtarma e-postası az önce değiştirildi. Bu adrese artık kod gelmeyecek." },
    warn: "Bunu sen yapmadıysan hemen OldGrowtopia destek ile iletişime geç.",
  },
  id: {
    password: { subject: "Kata sandi OldGrowtopia-mu diubah", body: "kata sandi akunmu baru saja diubah." },
    email: { subject: "Email OldGrowtopia-mu diubah", body: "email pemulihan akunmu baru saja diubah. Alamat ini tidak akan menerima kode lagi." },
    warn: "Jika ini bukan kamu, segera hubungi dukungan OldGrowtopia.",
  },
};

/** "Your password / email was changed" to the account's (old) address. */
export async function sendNoticeMail(to: string, growId: string, kind: NoticeKind, locale: Locale) {
  const n = NOTICE_TEXT[locale] ?? NOTICE_TEXT.en!;
  const text = `${growId},\n\n${n[kind].body}\n\n${n.warn}\n\nOldGrowtopia`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#070b10;color:#eaf2f8;padding:32px">
  <div style="max-width:480px;margin:0 auto;background:#0f1720;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:28px">
    <p style="margin:0 0 4px;font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#5ee08a;font-weight:700">OldGrowtopia</p>
    <p style="margin:0 0 14px;font-size:15px;color:#a9bacb">${escapeHtml(growId)}, ${n[kind].body}</p>
    <p style="margin:0;font-size:13px;color:#f0a35e">${n.warn}</p>
  </div>
</div>`;
  return sendMail(to, n[kind].subject, html, text);
}
