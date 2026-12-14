#pragma once

/*
  COOKING (Growtopia's Cooking update, April 1 2017; wiki "Guide:Cooking",
  "Cooking Oven", the oven's own manual, the recipe pages).

  "Cooking is easy! Just use ingredients on your oven! The first ingredient you
  put in asks you to choose Low, Medium, or High heat ... higher heat gets the
  job done more quickly, but that also makes it harder to be accurate with your
  timing. When you think your food is perfectly cooked, just punch the oven to
  collect the results!"

  Every ingredient's cook time is in items.dat (the value the server calls
  item.ingredient): at Low heat 3 of it a second - an Apple (250) is perfect
  after 83 s, Dough and an Egg (180) after 60 s, Bacon (150) after 50 s, Milk
  (100) after 33 s, which is how the wiki's recipe timings line up. 0 "doesn't
  cook at all" (Flour, Honey, the spices); below 0 "should not be cooked" - it
  is perfect at once and "only goes downhill" (Lettuce, Avocado, Lemon...).
  Sugar, Salt and Pepper are the spices; Water Bucket and Flour put in one
  right after the other make Dough.

  The dish is the recipe whose ingredients are exactly what went in (28 from
  the wiki). Quality is how perfect each ingredient was, less a bit for each
  wrong spice; under 60% (a Master Chef's Oven: 50%) the food is ruined.
  A Replicator doubles it 1 time in 20; a Dumplings Hat (+3%) and an Exquisite
  Rolling Pin (+2%) help, Fatty Liver (a malady caught cooking) hurts.
  Medium heat cooks twice as fast and High three times (the wiki does not say
  how much faster). An oven with burnt food in it may catch fire unless water
  is on it.
*/

/** An ingredient used on an oven, a punch (collect) or the wrench (what is inside): true when handled. */
extern bool cooking_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** The oven's heat a second (0 idle, 3 Low, 6 Medium, 9 High). */
extern u_int oven_heat(const ::world &world, int index);

/**
  The oven's tile data for the client (extra type 0x37, 5.61): u32 heat a second | u32 2n | n x (u32 ingredient,
  u32 heat taken) | u32 0. The client shows "Cooking on Low/Medium/High" and each ingredient as Raw, Cold,
  Uncooked, Underdone, Cooked, Perfect (95-104%), Well-Done, Overcooked or Burnt (fn 0x100b542b6).
*/
extern void write_oven(::blob &blob, const ::world &world, int index);

/** An oven was just placed: nothing in it. */
extern void oven_placed(const ::world &world, int index);

/** The heat window ("cooking_heat"). */
extern void cooking_return(ENetEvent &event, const ::hPipe &hPipe);
