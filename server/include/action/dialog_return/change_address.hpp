#pragma once

/** Change of Address (2580) used in a world the player owns: asks for the other world. */
extern void show_change_address(ENetEvent &event, const ::world &world);

/** Answer of the `change_address` window: checks, asks to confirm, then swaps the two names. */
extern void change_address_return(ENetEvent &event, const ::hPipe &hPipe);
