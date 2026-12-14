#pragma once

/*
  STEAM (Steampack, Anniversary Week 2016; the items' own texts; Growtopia 5.61
  client, traced).

  A Steam Stomper landed on shoots a jet down, a Steam Revolver run through
  shoots one up (the client sends PACKET_TILE_ACTIVATE_REQUEST for both). The
  jet moves a tile every 100 ms through steam blocks: straight when it can,
  else right, else left; funnels, crossovers, cranks and valves bend it, a
  scrambler sends it a random way, a collector holds jets until it has one for
  every output. The clients run the same flow to draw it; the server runs it
  too and tells them what only it decides (valves, scramblers, collectors)
  and what the steam does at the end of its way: doors open or shut,
  launchers charge, lamps light, spikes rise, vents get hot - and a Spirit
  Storage Unit stores the Ghosts-In-A-Jar dropped on it (5% each; past 100%
  each one may overload it into a prize).

  PACKET_STEAM (0x20): @3 what, @0x2c/@0x30 the tile. Directions: 0 right,
  1 down, 2 left, 3 up.
*/

/** A tile activated: a Steam Stomper or a Steam Revolver shoots a jet. True if it was one. */
extern bool steam_activate(ENetEvent &event, ::world &world, const ::pos &tile);

/** The ghosts stored in the Spirit Storage Unit at `index` (its tile data: the client shows 5% a ghost). */
extern u_int ssu_ghosts(const ::world &world, int index);

/** A Spirit Storage Unit was placed at `index`: it starts empty. */
extern void ssu_placed(const ::world &world, int index);

/** A Steam Engine's temperature now (its tile data: the client cools it a degree a second). */
extern u_int steam_engine_temp(const ::world &world, int index);

/** A Steam Engine was placed: it starts cold. */
extern void steam_engine_placed(const ::world &world, int index);

/** Nuclear Fuel used on a tile: -1 not a Steam Engine, 0 refused, 1 burned (+100 degrees). */
extern int steam_engine_fuel(ENetEvent &event, ::world &world, const ::pos &tile, short item);

/** Moves the jets (call often); hot Steam Engines puff every second. */
extern void steam_tick();
