#pragma once

/*
  GROWSCAN 9000 (Growtopia, Item Of The Month May 2018): "Wrench this
  incredible invention and you'll instantly learn about every last block in
  your world - Check stats, find items and more with a flip of the wrench!"

  World Blocks: how many blocks, backgrounds and untradeable blocks make up
  the world, the super rare ones, the total block rarity and the list of
  every block (all / blocks / backgrounds / untradeable). Floating Items: how
  many items float in the world, their rarity, the super rare ones, the gems
  and the list (all / clothing / consumables / blocks / seeds / locks / other).
  50 to a page, with a search; picking an item takes you to it.
*/

/** The scanner's window (wrench on a GrowScan 9000). */
extern void show_growscan(ENetEvent &event, ::world &world, const ::pos &at);

/** Its answers (dialog "growscan"). */
extern void growscan_return(ENetEvent &event, const ::hPipe &hPipe);
