import type { IconName } from "@/components/icon";
import { coloredName, ROLE_STYLE } from "../../game/roles";
/**
 * Authority hierarchy.
 *
 *   FOUNDER    (top)  - the system account (OldGrowtopia): above everyone
 *   DEVELOPER         - can do everything except act on the founder
 *   ADMIN             - can only act on players
 *   PLAYER            - normal user
 *
 * Basic rule: staff can act only on someone of LOWER rank than themselves. So
 * admins cannot ban/mute each other (or a developer) or change their password.
 */
export const ROLES = ["PLAYER", "ADMIN", "DEVELOPER", "FOUNDER"] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<string, number> = {
  PLAYER: 1,
  ADMIN: 2,
  DEVELOPER: 3,
  FOUNDER: 4,
};

export function rank(role: string | null | undefined) {
  return RANK[role ?? "PLAYER"] ?? 1;
}

export function isStaff(role: string | null | undefined) {
  return rank(role) >= 2;
}

export function isDeveloper(role: string | null | undefined) {
  return rank(role) >= 3;
}

/** Can the actor act on the target? (acting on yourself is always forbidden) */
export function canActOn(
  actor: { id: string; role: string },
  target: { id: string; role: string },
) {
  if (actor.id === target.id) return false;
  return rank(actor.role) > rank(target.role);
}

/**
 * Can the actor edit this account on the site (OldToken, gems, GrowID, email,
 * password)? Everyone below them, as with `canActOn`; developers and the
 * founder also their own account and the founder's (the system account).
 * Bans, mutes, roles and deletion still follow `canActOn`.
 */
export function canEditAccount(
  actor: { id: string; role: string },
  target: { id: string; role: string },
) {
  if (canActOn(actor, target)) return true;
  return isDeveloper(actor.role) && (actor.id === target.id || target.role === "FOUNDER");
}

/** Can the actor assign this role? */
export function canAssignRole(actorRole: string, newRole: string) {
  // Nobody can assign a role equal to or above their own rank
  return rank(actorRole) > rank(newRole);
}

/**
 * Role appearance - SINGLE SOURCE FOR THE SITE AND THE GAME.
 *
 * Colours:
 *
 *   DEVELOPER  black
 *   ADMIN      purple
 *   PLAYER     white
 *
 * The colour paints both the NAME and the MESSAGE TEXT: in chat the founder's
 * whole line is black, staff's whole line purple, the player's whole line white.
 *
 * NO plate, badge or icon. A previous version put the name on a light plate to
 * make black readable on a dark background; that is not the intended look -
 * the colour must be flat.
 *
 * THE COLOUR COMES FROM A SINGLE PLACE: `ROLE_STYLE` in `game/roles.ts`.
 * The site's `hex` value and the game's colour code sit side by side there,
 * so the two cannot drift apart. For a while they were kept separate and
 * drifted: the site assumed `0 meant "black", but in the game `0 means "back to
 * default" and the founder's name was not painted at all.
 *
 * The site draws the colour in the client's palette exactly: founder `8 (#ff9445 orange),
 * staff `5 (#ebb7ff), player `w (#ffffff). (`8 is orange; for a while the
 * founder was written with it and appeared orange in the game.)
 *
 * `prefix` is the mark at the start of staff names - so that who is staff in
 * the game is clear at a glance.
 */
export const ROLE_META: Record<
  Role,
  {
    label: string;
    /** Badge class - only on the role label in the management panel. */
    className: string;
    /** Colour of the name and message text. */
    hex: string;
    chatColor: string;
    prefix: string;
  }
> = {
  PLAYER: {
    label: "Player",
    className: "border-white/12 text-ink-100",
    hex: ROLE_STYLE.PLAYER.hex,
    chatColor: ROLE_STYLE.PLAYER.color,
    prefix: ROLE_STYLE.PLAYER.prefix,
  },
  ADMIN: {
    label: "Moderator",
    className: "border-mythic-400/35 bg-mythic-400/12 text-mythic-400",
    hex: ROLE_STYLE.ADMIN.hex,
    chatColor: ROLE_STYLE.ADMIN.color,
    prefix: ROLE_STYLE.ADMIN.prefix,
  },
  DEVELOPER: {
    label: "Developer",
    className: "border-[#ff9445]/40 bg-[#ff9445]/12 text-[#ff9445]",
    hex: ROLE_STYLE.DEVELOPER.hex,
    chatColor: ROLE_STYLE.DEVELOPER.color,
    prefix: ROLE_STYLE.DEVELOPER.prefix,
  },
  FOUNDER: {
    label: "Founder",
    className: "border-ink-100/40 bg-black/60 text-ink-100",
    hex: ROLE_STYLE.FOUNDER.hex,
    chatColor: ROLE_STYLE.FOUNDER.color,
    prefix: ROLE_STYLE.FOUNDER.prefix,
  },
};

/** Reduces an unknown role string to a valid role. */
export function asRole(role: string | null | undefined): Role {
  return (ROLES as readonly string[]).includes(role ?? "") ? (role as Role) : "PLAYER";
}

/**
 * The name shown in the game and in chat.
 *
 * The colour code is in `game/roles.ts`; the game server reads the same
 * table, so the site and the game cannot drift apart again.
 */
export function gameName(growId: string, role: string | null | undefined) {
  return coloredName(growId, asRole(role));
}

/** The roles a staff member can assign. */
export function assignableRoles(actorRole: string): Role[] {
  return ROLES.filter((r) => canAssignRole(actorRole, r));
}
