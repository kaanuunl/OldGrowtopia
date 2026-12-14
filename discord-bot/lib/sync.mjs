/**
 * WHAT THE BOT SHOULD CHANGE - pure decisions, no Discord calls.
 *
 * The bot keeps a linked member's Discord roles, timeout and ban in step with
 * their game account (the site's /api/discord/members). Only roles the bot
 * manages (plan.mjs ROLES) are touched, and only timeouts and bans the bot
 * itself applied are ever lifted.
 */
import { ROLES } from "./plan.mjs";

export const MANAGED_ROLE_KEYS = ROLES.filter((r) => r.managed).map((r) => r.key);

/** Discord's longest timeout: 28 days. */
export const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;

/** A timeout shorter than this (vs. what it should be) is renewed. */
export const RENEW_SLACK_MS = 10 * 60 * 1000;

/** The site role -> the rank role key (or null). */
export function rankRoleKey(role) {
  switch (String(role ?? "").toUpperCase()) {
    case "FOUNDER": return "founder";
    case "DEVELOPER": return "developer";
    case "ADMIN": return "moderator"; // @note the site's ADMIN rank is the game's Moderator (game/roles.ts)
    case "MODERATOR": return "moderator";
    default: return null;
  }
}

/** Supporter tier 2 / 1 -> role key (or null). */
export function supporterRoleKey(tier) {
  return tier >= 2 ? "super_supporter" : tier === 1 ? "supporter" : null;
}

/** The managed roles a linked member should have. */
export function desiredRoleKeys(member, now = Date.now()) {
  const keys = new Set(["verified"]);
  const rank = rankRoleKey(member.role);
  if (rank) keys.add(rank);
  const sup = supporterRoleKey(Number(member.supporterTier ?? 0));
  if (sup) keys.add(sup);
  if (isMuted(member, now)) keys.add("muted");
  return keys;
}

/**
 * The roles that come only from a linked account. An unlinked member loses
 * just these: staff and Muted roles the owner gave by hand in Discord stay.
 */
export const LINK_ROLE_KEYS = ["verified", "supporter", "super_supporter"];

/** What an unlinked member gives back: only the link's own roles. */
export function unlinkedDiff(currentKeys) {
  return { add: [], remove: [...currentKeys].filter((k) => LINK_ROLE_KEYS.includes(k)) };
}

/** What to add and remove: only managed keys are ever touched. */
export function roleDiff(currentKeys, desiredKeys) {
  const current = new Set([...currentKeys].filter((k) => MANAGED_ROLE_KEYS.includes(k)));
  const desired = new Set([...desiredKeys].filter((k) => MANAGED_ROLE_KEYS.includes(k)));
  return {
    add: [...desired].filter((k) => !current.has(k)),
    remove: [...current].filter((k) => !desired.has(k)),
  };
}

function time(value) {
  if (value === null || value === undefined || value === "") return null;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Muted in the game right now (a null `mutedUntil` with muted = forever). */
export function isMuted(member, now = Date.now()) {
  if (!member.muted) return false;
  const until = time(member.mutedUntil);
  return until === null || until > now;
}

/** Banned in the game right now (a null `bannedUntil` with banned = forever). */
export function isBanned(member, now = Date.now()) {
  if (!member.banned) return false;
  const until = time(member.bannedUntil);
  return until === null || until > now;
}

/**
 * Until when the Discord timeout should run: the mute's end, at most 28 days
 * from now (a longer or permanent mute is renewed on a later round); null when
 * not muted.
 */
export function timeoutUntil(member, now = Date.now()) {
  if (!isMuted(member, now)) return null;
  const until = time(member.mutedUntil);
  return Math.min(until ?? Number.POSITIVE_INFINITY, now + MAX_TIMEOUT_MS);
}

/**
 * The timeout step: "set" (with `until`), "clear", or null (nothing to do).
 * `current` = the member's timeout end now (ms or null); `ours` = the bot set it.
 */
export function timeoutAction(member, current, ours, now = Date.now()) {
  const want = timeoutUntil(member, now);
  const active = current !== null && current !== undefined && current > now;
  if (want !== null) {
    if (!active || current < want - RENEW_SLACK_MS) return { do: "set", until: want };
    return null;
  }
  if (active && ours) return { do: "clear" };
  return null;
}

/**
 * The ban step for a linked account: "ban", "unban" or null.
 * `bannedHere` = Discord has them banned; `ours` = the bot banned them.
 * A ban someone else made in Discord is never lifted by the bot.
 */
export function banAction(member, bannedHere, ours, now = Date.now()) {
  if (isBanned(member, now)) return bannedHere ? null : "ban";
  if (bannedHere && ours) return "unban";
  return null;
}

/** The news to post: the newest one, when it is not the last one posted. */
export function newsToPost(state, news) {
  if (!news || !news.id) return null;
  return state.lastNewsId === news.id ? null : news;
}

/**
 * Events that started and ended since the last round. The first round only
 * remembers what is running (no flood of "started" when the bot comes up).
 */
export function eventChanges(state, events) {
  const now = (events ?? []).map((e) => e.key);
  if (!Array.isArray(state.lastEvents)) return { started: [], ended: [], keys: now };
  const before = new Set(state.lastEvents);
  const after = new Set(now);
  return {
    started: (events ?? []).filter((e) => !before.has(e.key)),
    ended: state.lastEvents.filter((k) => !after.has(k)),
    keys: now,
  };
}
