#pragma once

/*
  FISHING (Growtopia wiki "Guide:Fishing", "Fishes").

  With a fishing rod in hand, use a bait on Water within a tile of you: the
  line goes out (GONE_FISHIN, 5.60 client). After a while the water
  splashes; punch then and the catch goes into your backpack. Punching at
  the wrong time or walking away loses the bait; a missed splash comes back
  after a while.

  Baits, from worst to best: Wiggly Worm, Shiny Flashy Thing, Salmon Eggs,
  Fishing Fly, Shrimp Lure, Whizmo Gizmo; better baits catch bigger fish
  and sometimes the next bait. Otherworldly baits catch Halloween fish,
  the Candy Cane Bait WinterFest fish. A fish is a stack of its pounds; one
  at its full size is "perfect" (and may bring a Vile Vial - Brainworms).
  Rods: the E-Z Rod keeps the fish on twice as long, the Licorice Rod
  bites twice as fast, the Goldenrod catches 25% larger, the Exquisite
  Anomarod 10% larger, the Thanksgiving Dinner Fishing Rod always lands a
  fish.
*/

/** A bait used on a tile: 1 = used (the line is out), 0 = kept, -1 = not a bait. */
extern int fishing_bait(ENetEvent &event, ::world &world, short item_id, const ::pos &tile);

/** A punch while fishing: reel in (true = handled, nothing else happens). */
extern bool fishing_punch(ENetEvent &event, ::world &world, bool from_movement = false);

/** Moved: walking away from the line loses the bait. */
extern void fishing_moved(ENetEvent &event);

/** Leaving the world ends the fishing. */
extern void fishing_stop(::peer &p);

/** Splashes and fish getting away. */
extern void fishing_tick();
