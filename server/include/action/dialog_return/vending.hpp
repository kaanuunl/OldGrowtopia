#pragma once

/** Opens the machine's window (owner: stock/price/collect, others: buy). */
extern void show_vending(ENetEvent& event, ::world &world, const ::pos &at);

/** Answer of the `vending` window. */
extern void vending_return(ENetEvent& event, const ::hPipe &hPipe);

/** Answer of the purchase confirmation (`vending_confirm`). */
extern void vending_confirm_return(ENetEvent& event, const ::hPipe &hPipe);

/** Vending Hub - Checkout Counter: the DigiVends of its row/column. */
extern bool show_vending_hub(ENetEvent &event, ::world &world, const ::pos &at, const std::string &search);
extern void vending_hub_return(ENetEvent &event, const ::hPipe &hPipe);

/** How many units are in the backpack. */
extern int inventory_count(const ::peer &p, short id);

/** How many more units of this item fit in the backpack (the 200 limit and free slots). */
extern int inventory_room(const ::peer &p, short id);
