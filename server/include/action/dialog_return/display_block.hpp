#pragma once

/** Who may fill or empty a Display Block: in a locked world only its owner (and staff). */
extern bool can_fill_display(const ::world &world, const ::peer &p);

/** The Display Block window (wrench): what is on display; its keeper can pick it up. */
extern void show_display(ENetEvent &event, ::world &world, const ::pos &at);

/** Answer of the `display_block` window. */
extern void display_block_return(ENetEvent &event, const ::hPipe &hPipe);
