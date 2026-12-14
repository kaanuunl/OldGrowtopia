import "server-only";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/site-settings";

/**
 * REGISTRATION LIMIT - how many GrowIDs the server takes.
 *
 * A GrowID plays on one device at a time, so the limit is also the most
 * players that can ever be online together: set it to what the server can
 * carry (default 100; the game host has 128 connection slots and a login
 * briefly uses two). Once it is reached the register page closes; deleting
 * an account frees its place. The founder changes it on the staff overview
 * (AppSetting `registration.limit`; 0 closes registration).
 */
export const DEFAULT_REGISTRATION_LIMIT = 100;
export const MAX_REGISTRATION_LIMIT = 100_000;

export function parseRegistrationLimit(raw: string | null): number {
  if (raw === null || !/^\d{1,6}$/.test(raw.trim())) return DEFAULT_REGISTRATION_LIMIT;
  const n = Number(raw.trim());
  return n <= MAX_REGISTRATION_LIMIT ? n : DEFAULT_REGISTRATION_LIMIT;
}

export async function registrationLimit(): Promise<number> {
  return parseRegistrationLimit(await getSetting("registration.limit"));
}

/** Accounts that take a place: every GrowID except system accounts (the chat bot's "!" password cannot log in). */
export function registeredAccounts(): Promise<number> {
  return db.user.count({ where: { password: { not: "!" } } });
}

export type RegistrationState = { limit: number; used: number; open: boolean; remaining: number };

export async function registrationState(): Promise<RegistrationState> {
  const [limit, used] = await Promise.all([registrationLimit(), registeredAccounts()]);
  return { limit, used, open: used < limit, remaining: Math.max(0, limit - used) };
}

/**
 * Runs `create` only while a place is free, or returns null.
 *
 * Sign-ups wait for each other inside the site process (it is a single
 * process), so two of them at the same moment cannot both take the last place.
 */
let queue: Promise<unknown> = Promise.resolve();
export function withRegistrationSlot<T>(create: () => Promise<T>): Promise<T | null> {
  const run = queue.then(async () => ((await registrationState()).open ? create() : null));
  queue = run.catch(() => undefined);
  return run;
}
