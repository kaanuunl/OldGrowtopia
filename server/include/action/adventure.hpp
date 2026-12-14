#pragma once

/*
  ADVENTURE PACK (wiki "Gateway To Adventure", "Path Marker", "Adventure Item
  - Rope", "Adventure Barrier", "Adventure Brazier").

  Adventure Items (Rope, Key, Golden Idol, Banana, Torch, Pineapple, Crystal
  Goblet): "Players can pick it up by punching it. They lose it if they leave
  your world." (Those with access break them like blocks.)

  Gateway To Adventure: "set this door up like a Choose Your Own Adventure
  story! Type up to 5 lines of story, and then add up to 5 buttons for
  players to choose from, with Door IDs that they lead to." A line or button
  may start with a selector: + (only if the player has the item), - (only if
  not), # (a button that needs the item and uses it up), & then several
  +X/-X (all must hold); the item code follows: I Golden Idol, R Rope, T Torch,
  B Banana, K Key, G Crystal Goblet, P Pineapple.

  Path Marker: "Use these sort of like Doors - They have IDs, so Doors can lead
  to them, though you can't travel from them. Use your wrench to set their ID."

  Adventure Brazier: "When a player who has Adventure Item - Torch steps on
  this, their torch is used up to light all braziers for 10 seconds. While
  it's lit, all the Adventure Barriers in the world move in or out, just for
  that player."
*/

/** Punching an Adventure Item, wrenching a Gateway / Path Marker (true = handled). */
extern bool adventure_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** Walking into a Gateway To Adventure: its story instead of a walk through (true = handled). */
extern bool adventure_gateway(ENetEvent &event, ::world &world, const ::pos &at);

/** The player moved: a Brazier with a Torch. */
extern void adventure_step(ENetEvent &event, ::world &world);

/** The player left the world: their Adventure Items are gone. */
extern void adventure_left(const ::peer &p);

/** The Path Marker with this ID in a world (doors lead to it): its tile, false when there is none. */
extern bool path_marker_with_id(const ::world &world, std::string_view id, ::pos &at);

/** The windows ("adventure_gateway", "adventure_edit", "path_marker"). */
extern void adventure_return(ENetEvent &event, const ::hPipe &hPipe);
