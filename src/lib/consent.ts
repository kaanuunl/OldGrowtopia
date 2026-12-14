/**
 * Cookie consent (the banner) and the first-party page count it allows.
 *
 * `ogt_consent` holds "all.<version>" or "necessary.<version>"; a choice made
 * for an older version counts as no choice, so the banner asks again. Only
 * with "all" does the site set `ogt_vid` (a random visitor ID) and count
 * page views on its own server (src/app/api/pv). Shared by client and server.
 */
export const CONSENT_COOKIE = "ogt_consent";
export const CONSENT_VERSION = "1";
export const VISITOR_COOKIE = "ogt_vid";
export const CONSENT_MAX_AGE = 365 * 24 * 60 * 60;

export type ConsentChoice = "all" | "necessary";

export function parseConsent(value: string | null | undefined): ConsentChoice | null {
  const [choice, version] = String(value ?? "").split(".");
  return version === CONSENT_VERSION && (choice === "all" || choice === "necessary") ? choice : null;
}

/** Same-site browser requests only; the beacon and banner never come from elsewhere. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "same-origin";
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}
