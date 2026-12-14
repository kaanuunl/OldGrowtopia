/**
 * Version of the user agreement on /terms. Members accept it at sign-up; raising
 * it asks every member to accept again on their next visit to the panel.
 */
export const TERMS_VERSION = "2026-10-23";

export function acceptedCurrentTerms(user: { termsVersion: string | null }) {
  return user.termsVersion === TERMS_VERSION;
}
