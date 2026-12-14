#pragma once

/*
  FISH TRAINING (Growtopia wiki "Guide:Fish Training"): a Training Port on a
  Fish Tank takes a perfect fish (a whole fish at its full size). Feed it its
  foods (other fish, xp per pound), Fish Chunks (1 XP) or Fish Flakes (50 XP)
  to level it up: 100, 150, 175, 250, 350, 450, 600, 750, 1,000 and 1,500 XP.
  Keep it fed but not overfed: it goes from Starving to Super Full; too much
  makes it Sick (Fish Medicine), starving too long kills it (Fish Reviver).
  At level 10 its reward (a leash, a ride...) is yours.
*/

/** A wrench or an item on a Training Port; breaking one with a fish in it (true = handled). */
extern bool fish_port_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** Its window (dialog "fish_port"). */
extern void fish_port_return(ENetEvent &event, const ::hPipe &hPipe);

/** The Training Port's tile data for the client (extra 0x3d). */
extern void write_fish_port(::blob &blob, const ::world &world, const ::pos &at);
