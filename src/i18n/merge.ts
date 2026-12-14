import type { Dictionary } from "@/i18n/dictionaries/en";

/**
 * Completes a missing translation with English.
 *
 * Waiting for ALL the texts of a language to be translated made adding a new
 * language impossible: a single missing key stopped the build. Now a new
 * language can be partial; an untranslated key shows its English counterpart
 * and is filled in over time.
 */

/** A dictionary where every level is optional. */
export type PartialDictionary = {
  [K in keyof Dictionary]?: Dictionary[K] extends Record<string, unknown>
    ? Partial<Dictionary[K]>
    : Dictionary[K];
};

/**
 * Two-level merge.
 *
 * The dictionary structure is fixed: sections at the top level, plain texts
 * under them. A deeper merge is not needed, so a simple structure-specific
 * merge is used instead of a general deep copier.
 */
export function withFallback(base: Dictionary, overrides: PartialDictionary): Dictionary {
  const out = { ...base } as Record<string, unknown>;

  for (const [section, value] of Object.entries(overrides)) {
    if (value === undefined) continue;

    const baseSection = (base as Record<string, unknown>)[section];

    if (
      baseSection &&
      typeof baseSection === "object" &&
      !Array.isArray(baseSection) &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      out[section] = { ...(baseSection as object), ...(value as object) };
    } else {
      out[section] = value;
    }
  }

  return out as Dictionary;
}
