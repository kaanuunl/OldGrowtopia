/** Whole-number form validation. Invalid values are review signals only: an
 * edited form, a stale client or a typing error does not prove abuse. */
export type IntField =
  | { ok: true; value: number }
  | { ok: false; forged: false; reason: "empty" }
  | { ok: false; forged: true; reason: string };

const INT32_MAX = 2_147_483_647;

export function intField(raw: FormDataEntryValue | null | undefined, options: { allowNegative?: boolean } = {}): IntField {
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    return { ok: false, forged: false, reason: "empty" };
  }
  if (typeof raw !== "string") return { ok: false, forged: true, reason: "a file instead of a number" };
  const value = Number(raw);
  const shown = JSON.stringify(raw.slice(0, 40));
  if (!Number.isFinite(value)) return { ok: false, forged: true, reason: `not a number ${shown}` };
  if (!Number.isInteger(value)) return { ok: false, forged: true, reason: `fractional value ${shown}` };
  if (value < 0 && !options.allowNegative) return { ok: false, forged: true, reason: `negative value ${shown}` };
  if (Math.abs(value) > INT32_MAX) return { ok: false, forged: true, reason: `out-of-range value ${shown}` };
  return { ok: true, value };
}

/** A cuid-style record id (what every hidden `id` field we render contains). */
export function isRecordId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]{20,40}$/i.test(value);
}

/** Internal path only: "/x", never "//host", "/\\host" or a scheme. */
export function safeInternalPath(value: unknown, fallback = "/panel"): string {
  if (typeof value !== "string") return fallback;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || path.length > 512) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return fallback;
  return path;
}
