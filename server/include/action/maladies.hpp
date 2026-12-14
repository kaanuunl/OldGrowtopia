#pragma once

/*
  MALADIES (Growtopia's 2024 hospital update; wiki "Guide:Surgery", the items'
  own texts).

  A malady is a debuff that only surgery really cures, so it gets other players
  operating on each other. One at a time.

  Activity maladies, caught now and then while doing the thing:
    Torn Punching Muscle  punching            - punches do less damage
    Gem Cuts              picking up gems     - gems picked up are cut in half
    Broken Heart          performing surgery  - more skill fails in surgery
    Grumbleteeth          chatting            - what you say comes out as m's and f's
    Chicken Feet          walking             - you jump lower
  Vial maladies, thrown at someone with a Vile Vial (rarely the Vicious kind,
  harder to cure), or caught while doing the thing:
    Lupus (Wolf World), Moldy Guts (zombies), Ecto-Bones (catching ghosts),
    Chaos Infection (Startopia voyages), Fatty Liver (cooking),
    Brainworms (fishing - smaller fish).

  The wiki gives no durations or catch chances: a malady here lasts 4 hours
  (8 for a Vicious one) unless cured first. A cured patient recovers for 1 hour
  instead of 4, the surgeon gets Vaccine Drops, and the patient now and then
  gets the malady's own prize (Punchy Fist, Gem Hair... The Fattenator).
  The Med-A-Check tells whether someone has a malady.
*/

enum class malady : u_char
{
    NONE, TORN_PUNCHING_MUSCLE, GEM_CUTS, CHICKEN_FEET, GRUMBLETEETH, BROKEN_HEART,
    CHAOS_INFECTION, MOLDY_GUTS, BRAINWORMS, LUPUS, ECTO_BONES, FATTY_LIVER, COUNT
};

/** The malady the player has now (NONE when healthy). */
extern malady malady_of(const ::peer &p);

/** Is it the Vicious kind? */
extern bool malady_vicious(const ::peer &p);

/** "Torn Punching Muscle"... */
extern const char *malady_name(malady m);

/** The mod that carries it (mod_kind::MALADY_*). */
extern mod_kind malady_mod(malady m);

/** Afflict the player (false: they already have one). */
extern bool give_malady(ENetPeer &target, malady m, bool vicious);

/** Doing the thing: a 1-in-`one_in` chance to catch it (nothing when they already have one or are recovering). */
extern void maybe_catch_malady(ENetPeer &peer, malady m, int one_in);

/** Surgery cured it. */
extern void cure_malady(ENetPeer &peer);

/** The malady's own prize for a cured patient (Punchy Fist, Gem Hair...). */
extern short malady_prize(malady m);

/** A Vile Vial or the Med-A-Check used on a player (consumables). -1 = not one of them, 0 kept, 1 used. */
extern int malady_item(ENetEvent &event, ENetPeer *target, bool on_self, short item);
