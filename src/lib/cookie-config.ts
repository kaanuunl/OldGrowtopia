/**
 * Cookie security settings.
 *
 * The browser accepts the `__Host-` prefix only over HTTPS. If the prefix is
 * used in a deployment running over HTTP, the browser silently rejects the
 * cookie and login never works. So the prefix depends on an explicit setting
 * that says the site really serves HTTPS.
 *
 * .env:
 *   SECURE_COOKIES="true"   # if the site is served over HTTPS
 */
export const useSecureCookies =
  String(process.env.SECURE_COOKIES ?? "").toLowerCase() === "true";

/** `__Host-` prefixed over HTTPS, a plain name otherwise. */
export function cookieName(base: string) {
  return useSecureCookies ? `__Host-${base}` : base;
}

export const SESSION_COOKIE_NAME = cookieName("ogt_session");
export const PENDING_COOKIE_NAME = cookieName("ogt_pending");

/** Options shared by all session cookies. */
export const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: useSecureCookies,
  path: "/",
};

/*
 * COOKIE PER REQUEST.
 *
 * Even with SECURE_COOKIES on, the site is sometimes opened over HTTP (for
 * example http://localhost:3111 on a Mac or a local network address). The
 * browser (Safari especially) does NOT store a `__Host-` / Secure cookie over
 * HTTP: login looks successful but there is no session on the next page -
 * every navigation goes back to login, and images that need a session
 * (the profile picture) do not load either.
 *
 * Fix: if the request really is HTTPS (directly or through a proxy/Cloudflare
 * `x-forwarded-proto: https`) use the secure cookie, otherwise a plain one.
 * When reading, both are checked.
 */
export const SESSION_COOKIE_NAMES = ["__Host-ogt_session", "ogt_session"] as const;
export const PENDING_COOKIE_NAMES = ["__Host-ogt_pending", "ogt_pending"] as const;
/** Signed list of accounts recently signed in on this browser (see `browserAccounts`). */
export const SEEN_COOKIE_NAMES = ["__Host-ogt_seen", "ogt_seen"] as const;
/** The password reset in progress (see `password-reset.ts`). */
export const RESET_COOKIE_NAMES = ["__Host-ogt_reset", "ogt_reset"] as const;
/** The sign-up waiting for its e-mail code (see `signup-actions.ts`). */
export const SIGNUP_COOKIE_NAMES = ["__Host-ogt_signup", "ogt_signup"] as const;
/** A staff game login waiting for its e-mail code (see `game-otp.ts`). */
export const GAME_OTP_COOKIE_NAMES = ["__Host-ogt_gotp", "ogt_gotp"] as const;

/** Is the request HTTPS (behind a proxy, `x-forwarded-proto`). */
export function isHttpsRequest(h: { get(name: string): string | null }): boolean {
  const proto = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  if (proto) return proto === "https";
  const origin = h.get("origin") ?? h.get("referer") ?? "";
  return origin.startsWith("https://");
}

/** The name and options to use for this request. */
export function cookieFor(base: "ogt_session" | "ogt_pending" | "ogt_seen" | "ogt_reset" | "ogt_signup" | "ogt_gotp", https: boolean) {
  const secure = useSecureCookies && https;
  return {
    name: secure ? `__Host-${base}` : base,
    options: { httpOnly: true, sameSite: "lax" as const, secure, path: "/" },
  };
}
