import { getT } from "@/i18n";

/**
 * Texts returned by server actions.
 *
 * Form errors ("Password must be at least 8 characters.") and confirmation
 * messages ("Your plan was updated.") are part of the interface too. As long as
 * they stayed embedded in the code, switching language was only half done: the
 * page turned German, but the error that came back after submitting the form
 * was Turkish.
 *
 * So actions carry KEYS, not TEXT; the key is turned into text in the
 * request's language here. `getT` is cached per request, so there is no
 * extra cost.
 *
 * Usage:
 *
 *     return { error: await msg("passwordMin") };
 *     return { ok: await msg("planActivated", { plan: plan.name, tokens: 5 }) };
 */
export async function msg(
  key: string,
  vars?: Record<string, string | number>,
): Promise<string> {
  const t = await getT();
  const path = `msg.${key}`;
  const value = t.x(path, vars);

  /*
   * If the key is not in the dictionary, `x` returns the path itself ("msg.foo").
   * Instead of showing that to the user we pass the incoming text through as it
   * is - so a single untranslated message does not break the page.
   */
  return value === path ? key : value;
}

/**
 * Translates a Zod validation error.
 *
 * Since the schemas are defined at module level they carry a key instead of
 * a message; the key of the first error is turned into text here.
 */
export async function msgFromIssue(message: string): Promise<string> {
  return msg(message);
}

/**
 * Date/time text - according to the active language.
 *
 * Ban and mute end times are shown to the user; the fixed `tr-TR` format
 * gave a Turkish date on the German page.
 */
export async function formatMoment(date: Date): Promise<string> {
  const t = await getT();
  return date.toLocaleString(t.locale === "en" ? "en-GB" : t.locale);
}
