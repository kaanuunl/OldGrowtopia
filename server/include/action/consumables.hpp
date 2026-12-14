#pragma once

/*
  CONSUMABLES AND THEIR MODS (Growtopia).

  Food, potions, wands and throwables either do something at once (a coin
  flip, a firework, a kill) or put a timed mod on a player: Frozen, Cursed,
  Feeling Blue, Lucky... A mod rides in the character state (state bits,
  speed, gravity) or the skin colour, writes Growtopia's console line when it
  starts and ends, and is saved with the player, so a relog does not end it.

  Character-state bits (official client): 0x40 devil horns, 0x80 golden halo,
  0x200 fireproof, 0x800 frozen, 0x1000 cursed, 0x10000 zombie,
  0x40000 haunted shadows. Second flag word (@12): 0x1000 mind control.
*/

constexpr const char *HELL_WORLD = "HELL";

/** The mod's effect on the character state: state bits, run speed, gravity. */
extern void apply_mods(const ::peer &p, int &state, float &speed, float &gravity);

/** The mods' bits of the character state's second flag word (@12): Mind Control. */
extern int mod_flags2(const ::peer &p);

/** The skin colour the player shows (a skin mod - Feeling Blue... - wins over their own). */
extern u_int shown_skin(const ::peer &p);

/** Puts `kind` on the target for `seconds` (a running one is extended) and tells them. */
extern void add_mod(ENetPeer &target, mod_kind kind, short item, int seconds);

/** Logging in: the Guild Potions the guild's leader drank while the player was away. */
extern void guild_buffs_on_login(ENetPeer &peer);

/** Ends every mod that ran out (console line, new character state); call after login too. */
extern void expire_mods(ENetPeer &peer);

/** "Active effects" lines for the wrench menu. */
extern std::string mod_effects(const ::peer &p);

/** "Active effects" lines for the mods of the worn items (Double Jump, Cheerful Giver...). */
extern std::string worn_mod_effects(const ::peer &p);

/**
 * A zombie's punch (Growtopia's g-Virus): a player standing on the punched
 * tile is infected too - the same 5 minutes, passed on bite by bite. Staff
 * and players already infected are left alone. Call on every movement packet.
 */
extern void zombie_bite(ENetEvent &event, ::world &world, int state, const ::pos &punch);

/** Why a cursed player can't enter `world` (empty when they can). */
extern std::string curse_refusal(const ::peer &p, const std::string &world);

enum class consumed : u_char { NOT_HANDLED, USED, KEPT };

/**
 * A consumable used on a tile: on yourself, on the player standing there, or
 * on the world. USED takes one from the backpack, KEPT leaves it (it did not
 * land), NOT_HANDLED means this item has no use here yet.
 */
extern consumed use_consumable(ENetEvent &event, ::world &world, const ::item &item, const ::pos &tile);
