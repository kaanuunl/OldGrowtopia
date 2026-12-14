#pragma once

/*
  FOSSILS (Growassic Park; Paleontologist's Kit - wiki "Fossil Rock", "Fossil",
  "Polished Fossil", "Rock Hammer", "Rock Chisel", "Fossil Brush", "Fossil Prep
  Station").

  A Fossil Rock appears in a loaded world in place of a Rock ("EVERY WORLD is
  equally likely, provided it's currently loaded" - one with a player and a
  Rock). Wear a Rock Hammer and tap it until "I unearthed a fossil!" - hit it
  again with the hammer and the fossil breaks. Then a Rock Chisel breaks the
  rock and the Fossil drops; without the tools the fossil is smashed and only
  the Rock is left. A Fossil Brush used on a fossil that dropped from the rock
  (never picked up) makes it a Polished Fossil. A Fossil Prep Station takes a
  fossil and dissolves the rock in an hour to a day (the light goes green when
  ready); punched then, it gives an Amber Block, an Ammonite Block, an Ancient
  Plant Seed, a Dino Ribcage, a Dinosaur Mask, an Extractium Shard, a
  Moyaimorph Mask, a Pet Rock, a Stone Spear or a T-Rex Skull - a polished
  fossil yields the better ones. Until then: "There's a fossil being prepared
  in there. You'll have to wait to break this or you'd lose the fossil!"
*/

/** Punching a Fossil Rock, a brush on a fossil, a fossil into / a punch on a Prep Station (true = handled). */
extern bool fossil_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** Fossil Rocks appear in loaded worlds (call often). */
extern void fossil_tick();

/** The Prep Station's tile data (extra 0x32): seconds until it is ready. */
extern void write_fossil_prep(::blob &blob, const ::world &world, int index);

/** A Prep Station placed / broken: empty. */
extern void fossil_prep_cleared(const ::world &world, int index);
