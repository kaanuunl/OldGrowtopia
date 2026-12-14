#pragma once

/** Wrench on a Telephone: the dial window. */
extern bool show_telephone(ENetEvent &event, const ::pos &at);

/** Crazy Jim's menu (Daily Quest, Life Goals) - also the Life Goals' "Back". */
extern void show_crazy_jim_menu(ENetEvent &event);

extern void telephone_return(ENetEvent &event, const ::hPipe &hPipe);   // @note "use_phone"
extern void crazy_jim_return(ENetEvent &event, const ::hPipe &hPipe);   // @note "phone_crazyjim"
extern void boo_return(ENetEvent &event, const ::hPipe &hPipe);         // @note "phone_boo" (52368)
extern void sales_man_return(ENetEvent &event, const ::hPipe &hPipe);   // @note "phone_salesman"
extern void sales_man_buy_return(ENetEvent &event, const ::hPipe &hPipe); // @note "phone_salesman_buy"
