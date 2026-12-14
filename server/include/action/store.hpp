#pragma once

class shouhin;

namespace action
{ 
    extern void store(ENetEvent& event, const std::string& header);
}

/** The Gems & VIP page (the store's first tab), with a product selected when given. */
extern void store_home(ENetEvent &event, std::string_view selection);

/** The tab row; `selected` 0 Gems & VIP, 1 Player Items, 2 World Building, 3 Activities, 4 Creativity, 5 Grow Tokens, 6 Grow Vouchers. */
extern std::string store_tabs(int selected);

/** A product's add_button line (Gems, Growtokens or Grow Vouchers). */
extern std::string store_button(const shouhin &product, int backpack_cost);
