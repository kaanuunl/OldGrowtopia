#pragma once

/*
  MAILBOX, BULLETIN BOARD, DONATION BOX (see world.hpp `board`).
*/

/** The tile's record; created if it does not exist. */
extern ::board &board_at(::world &world, const ::pos &at);

/** Number of entries on this tile (for "how many letters are there" on a punch). */
extern std::size_t board_count(const ::world &world, const ::pos &at);

extern void show_mailbox(ENetEvent& event, ::world &world, const ::pos &at);
extern void show_bulletin(ENetEvent& event, ::world &world, const ::pos &at);
extern void show_donation(ENetEvent& event, ::world &world, const ::pos &at);

extern void mailbox_return(ENetEvent& event, const ::hPipe &hPipe);
extern void bulletin_return(ENetEvent& event, const ::hPipe &hPipe);
extern void donation_return(ENetEvent& event, const ::hPipe &hPipe);
extern void donation_confirm(ENetEvent& event, const ::hPipe &hPipe);
