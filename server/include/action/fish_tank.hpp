#pragma once

/*
  FISH TANK PORT (Fishin' Pack; wiki "Fish Tank Port").

  "A handy hole in a fish tank, through which you can insert or remove fish!
  Use your wrench to manage the fish, just like real fish. You can only place
  this on a fish tank." The world owner wrenches it to put fish (and crabs)
  from the backpack into the tanks, where they swim freely, and to take them
  back; at most 10. A co-owner only sees what is inside; punching it as anyone
  but the owner says "Only the world owner can mess with fishies!" and does no
  damage. "Perfect fish glow" makes the perfect ones glow.

  The client draws the fish itself from the tile data (extra 0x19, 5.61:
  u8 glow | u32 2n | n x (u32 fish, u32 pounds), parsed at fn 0x100b6453e).
*/

/** A punch or wrench on a Fish Tank Port (true = handled). */
extern bool fish_tank_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** Its window ("fish_tank"). */
extern void fish_tank_return(ENetEvent &event, const ::hPipe &hPipe);

/** The tile data for the client. */
extern void write_fish_tank(::blob &blob, const ::world &world, int index);

/** A Fish Tank Port was just placed: nothing in it. */
extern void fish_tank_placed(const ::world &world, int index);
