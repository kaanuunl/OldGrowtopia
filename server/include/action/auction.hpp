#pragma once

/*
  AUCTION BLOCK (World Building; wiki "Auction Block", update of September 10,
  2025).

  "Put your items up for auction with this Auction Block. Set the starting
  price and the duration for the auction. When the auction ends, whatever the
  final bid is will be the sale price so choose your starting price carefully.
  While an auction is running you will not be able to edit the world. This
  block is a one time use, upon a successful sale the block will become
  unusable."

  The world owner places it (one per world), picks a tradeable item, a whole
  starting price in World Locks and 1, 3 or 12 hours. Others wrench the block
  and raise the price by 1, 10 or 100 World Locks; the bid is held until the
  auction ends and the outbid player gets theirs back. A bid in the last
  minute puts the clock back to one minute. At the end the winner gets the
  item and the owner the World Locks (delivered like store deliveries: in the
  backpack when there is room, in a world); the block turns into an Auction
  Block - Sold Out. With no bid the item goes back to the owner. While it runs
  nobody can build, break or use items in the world.

  Growtopia takes bids from the World Lock Bank; OldGrowtopia's bank is the
  website's balance, so a bid is paid with the locks the bidder carries
  (World, Diamond and Blue Gem Locks, with change), and its own windows stand
  in for the client's auction screens.
*/

/** A wrench on an Auction Block, placing one, or editing a world with an auction running (true = handled). */
extern bool auction_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** The window ("auction"). */
extern void auction_return(ENetEvent &event, const ::hPipe &hPipe);

/** Auctions whose time is up are settled (call often). */
extern void auction_tick();

/** /endauction (staff): the auction in the staff member's world ends now and is settled. */
extern void cmd_endauction(ENetEvent &event, const std::string_view text);

/** A world with an auction running: nothing may be edited in it. */
extern bool auction_running(const ::world &world);
