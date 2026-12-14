#pragma once

/*
  FORGING (Growtopia wiki "Guide:Forging", "Anvil", "Forge"): with a Ring Of
  Smithing and a Blacksmith's Apron on, heat a Forge to 1,000 degrees with
  Nuclear Fuel (100 degrees each; it cools a degree a second), then tap the
  materials on an Anvil next to it: 100 Tempered Steel Fragments become a
  Sword Blade, 100 Deep Iron Ingots a Pick Blade (an Iron Buckle with a
  Buckle Design in the backpack)... Each forging uses one Crystal Smithing
  Tools and drains the Forge to 0.
*/

/** Nuclear Fuel or a punch on a Forge, materials on an Anvil (true = handled). */
extern bool forging_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);
