#pragma once

/*
  GEIGER COUNTER (Growtopia wiki "Geiger Counter").

  Each world hides one radioactive source. A player holding a Geiger Counter
  gets its signal every moment, moving or standing still: nothing when very far, red 15-30 tiles away,
  yellow 7.5-15, green 4-7.5, rapid green within 4. Standing on the source for
  a few moments finds a radioactive item (into the backpack, or dropped when
  it is full); the finder is Irradiated for 30 minutes and the counter turns
  into a Dead Geiger Counter, which charges again while it is held (30 min)
  or at once with a Hot Chocolate. A new source appears.
*/

constexpr short GEIGER_COUNTER = 2204, DEAD_GEIGER_COUNTER = 2286;

/** The player moved in `world`: the signal, and the find. */
extern void geiger_step(ENetEvent &event, ::world &world);

/** /geiger (developers): where this world's radioactive source is. */
extern void cmd_geiger(ENetEvent &event, const std::string_view text);

/** A Hot Chocolate: the Dead Geiger Counter is charged at once. */
extern void geiger_recharge(ENetEvent &event);

/** Every 250 ms: the rings keep coming while a player stands still, the find, a Dead Geiger Counter charging in the hand. */
extern void geiger_tick();

/*
  GEIGER CHARGER (4654, wiki "Geiger Charger"): the world owner taps a Dead
  Geiger Counter in; it charges at half the hand's speed (1 hour, 30 minutes on
  Geiger Day); a punch takes it out when it is done ("That's not done
  charging!", "No room to pick it up!"); one at a time ("That charger is
  already in use!"). Tile extra 0x39 (5.61): u32, the seconds it has charged.
*/
constexpr short GEIGER_CHARGER_ID = 4654;

/** The charger's tile data: seconds charged (0 = empty). */
extern u_int geiger_charger_seconds(const ::world &world, int index);

/** A charger was placed: it starts empty. */
extern void geiger_charger_placed(const ::world &world, int index);

/** A punch or a Geiger Counter tapped on a charger (true = handled). */
extern bool geiger_charger_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);
