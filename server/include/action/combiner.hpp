#pragma once

/*
  CHEMICAL COMBINERS (Growtopia: Laboratory, E-Z Cook Oven, Microwave,
  Barbecue Grill, Vehicle Replicator).

  "Drop three stacks of items on this, then punch it to attempt to process
  them into a fabulous new item! It can only mix exactly 3 stacks." A punch
  opens or closes it (the client flips the tile itself on the damage packet).
  Open it lets things fall in and is walked through; closed it is solid and
  what is inside can't be reached. Punching it shut on three stacks that make
  something: the player says "SCIENCE!", the stacks are used up and the new
  stack lies inside, ready when it is opened. An Art Wall behind it lets
  anyone use it.
*/

/** The combiner at `at` was punched (its open flag already flipped). */
extern void combiner_punched(ENetEvent &event, ::world &world, const ::block &block, const ::pos &at);

/** Anyone may punch it open or shut: there is an Art Wall behind it. */
extern bool public_combiner(const ::block &block);
