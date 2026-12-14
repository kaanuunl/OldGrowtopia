#pragma once

/*
  THE GROWCH (Growtopia wiki "Growch"), WinterFest.

  The Growch sits in GROWCH (and GROWCH1-9) with a teeny tiny black heart.
  Everyone together gives him Winter Gifts by tapping him with one; every
  gift grows his heart a little. When it grows a size he leaps for joy for an
  hour (the happy sky, gifts are handed back) and the next set of WinterFest
  items is unlocked: from then on a Winter Gift may hold them. Eleven sizes,
  and the count starts over every WinterFest. Other consumables in his world:
  "The Growch says NO."

  The heart is kept in server_control (growch_heart, growch_points,
  growch_happy_until, growch_season).
*/

constexpr short WINTER_GIFT = 1360;

/** GROWCH -> 0, GROWCH1-9 -> 1-9, anything else -1. */
extern int growch_number(const std::string &name);

/** The sky of a Growch world (12 angry, 13 leaping for joy); -1 for other worlds or out of season. */
extern int growch_sky(const ::world &world);

/** A consumable used in a Growch world: 1 used, 0 kept, -1 not the Growch's business. */
extern int growch_consumable(ENetEvent &event, ::world &world, short item_id, const ::pos &tile, bool on_self);

/** A Winter Gift opened: now and then one of the unlocked WinterFest items (0 = the usual prize). */
extern short growch_unlocked_prize();

/** Every second: the joy wears off, the sky follows. */
extern void growch_tick();

/** The heart's size now (0-11). */
extern int growch_heart();
