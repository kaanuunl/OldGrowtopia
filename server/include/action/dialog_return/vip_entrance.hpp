#pragma once

/** The VIP Entrance window for the world owner: The List (untick to remove), Add, "Is open to public". */
extern void show_vip_entrance(ENetEvent &event, ::world &world, const ::pos &at);

/** Answer of the `vip_edit` window. */
extern void vip_entrance_return(ENetEvent &event, const ::hPipe &hPipe);
