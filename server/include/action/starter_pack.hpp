#pragma once

/*
  STARTER FARMER PACK (OldGrowtopia's own store pack, 2026-11-07).

  For the first month of an account the store's Home page shows it first in
  the featured row: 1 Gem, once every 24 hours. It holds 200 of each of the
  well-known farmables (the wiki's "Farmable" list - the items commonly
  farmed), a Pickaxe, 10 World Locks, 200 Wooden Platforms and Teeny Angel
  Wings. What doesn't fit in the backpack is put down next to the player.

  It is an ordinary gem button: a tap shows what it holds, Buy sends
  action|buy (the 5.61 client sends that only for a button with a gem cost -
  at 0 it would open a URL or start a real-money purchase, fn 0x100a02b47).
  The art is frame 1|2 of our store_buttons.rttex, drawn like the other item
  packs (scripts/store-frames.mjs).
*/

/** The account is younger than a month: the store shows the pack. */
extern bool starter_pack_shown(const ::peer &p);

/** The pack's store button (empty when not shown). */
extern std::string starter_pack_button(const ::peer &p);

/** action|buy item|starter_farmer_pack. */
extern void starter_pack_buy(ENetEvent &event);
