/**
 * GrowIDs nobody may register or be renamed to.
 *
 * `OldBot` is the chat assistant's own account (`src/lib/chat-bot.ts`); if a
 * player registered it first, every bot answer would be posted under that
 * player's account and the player could speak as the bot. `OldGrowtopia` is
 * the system account (the FOUNDER rank), `Growtopia` and the others are the
 * game's brand and system voices.
 */
const RESERVED = new Set([
  "oldbot", "system", "oldgrowtopia", "growtopia", "seth", "hamumu", "ubisoft",
  "admin", "administrator", "moderator", "mod", "staff", "support", "developer", "founder", "owner",
  "kurucu", "yetkili", "yonetici", "destek", "sistem",
]);

export function isReservedGrowId(growId: string): boolean {
  return RESERVED.has(growId.trim().toLowerCase());
}

/*
  LOOK-ALIKES.

  "Founder" must not be imitated by "Founder1", "F0under", "Founderr",
  "Founder_" or "realfounder". Both names are reduced to a skeleton -
  lowercase, look-alike digits and letters folded together (0->o, 1/i/l/!->l,
  3->e, 4/@->a, 5/$->s, 7->t, 8->b, 9->g, rn->m, vv->w), everything else that
  isn't a letter dropped, doubled letters collapsed - and then compared:
    - the same skeleton,
    - one contains the other (for skeletons of 5 letters or more),
    - one letter apart (for skeletons of 5 letters or more).
  Short names (under 4 letters) only block their exact skeleton, so ordinary
  players are not caught by accident.
*/
export function skeleton(name: string): string {
  let s = name.toLowerCase();
  s = s.replace(/rn/g, "m").replace(/vv/g, "w");
  const fold: Record<string, string> = { "0": "o", "1": "l", i: "l", "!": "l", "|": "l", "3": "e", "4": "a", "@": "a", "5": "s", $: "s", "7": "t", "8": "b", "9": "g" };
  s = [...s].map((c) => fold[c] ?? c).join("");
  s = s.replace(/[^a-z]/g, "");
  return s.replace(/(.)\1+/g, "$1");
}

function oneApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Is `growId` a look-alike of `protectedName`? (the protected account itself is not) */
export function looksLike(growId: string, protectedName: string): boolean {
  if (growId.toLowerCase() === protectedName.toLowerCase()) return false; // @note the same account, decided by the caller
  const a = skeleton(growId), b = skeleton(protectedName);
  if (!a || !b) return false;
  if (a === b) return true;
  if (b.length < 5 || a.length < 4) return false;
  return a.includes(b) || b.includes(a) || oneApart(a, b);
}

/** A reserved name or a look-alike of one ("Gr0wtopia", "OldGrowtopia1", "Growtopiaa"). */
export function looksReserved(growId: string): boolean {
  if (isReservedGrowId(growId)) return true;
  return [...RESERVED].filter((r) => r.length >= 6).some((r) => looksLike(growId, r));
}
