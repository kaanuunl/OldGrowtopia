#pragma once

/*
  STORE PRODUCTS (resources/store.txt):

    tab|btn|name|texture|description|frame x|frame y|cost|items[|flags]

  Tabs follow Growtopia's store (btn_shop2.rttex): 1 Player Items, 2 World
  Building, 3 Activities, 4 Creativity, 5 Grow Tokens, 6 Grow Vouchers; 0 is
  sold only from the Gems & VIP page. The cost is in Gems, -n Growtokens on
  the Grow Tokens tab, vN Grow Vouchers. Items are id:amount, or a random pick
  ?k[*c]:id/id/... - k picks from the pool, c of each (a Superhero Pack's
  mask, a Painter's Pack's 20 buckets). The flag "once" allows one purchase an
  account (Pet Battle Pack); "soon" shows a product whose function isn't
  ready yet - its Buy says so and charges nothing (the Auction Block).
  "event:<key>" (a /event key: summerfest, valentines...) sells it only while
  that event runs, at the top of the Gems & VIP page (automate/event_goods.hpp).
  Several flags are separated by commas.
*/
enum class currency : u_char { GEMS, GROWTOKENS, VOUCHERS };

struct random_pick
{
    int picks{1};
    short each{1};
    std::vector<short> pool{};
};

class shouhin
{
public:
    std::string btn{};
    std::string name{};
    std::string rttx{};
    std::string description{};
    char tex1{};
    char tex2{}; // @todo may have to change variable type···
    int cost{};
    ::currency currency{ ::currency::GEMS };
    bool once{};
    bool soon{}; // @note flag "soon": shown, but its function isn't ready - Buy says so and takes nothing
    int event{-1}; // @note flag "event:<key>": sold only while that event runs (automate/events.hpp game_event)

    std::vector<std::pair<short, short>> items{}; // @note {id, amount}
    std::vector<random_pick> picks{};
};
extern std::vector<std::pair<short, shouhin>> shouhin_tachi; // @note {tab, shouhin}

extern void parse_store();

/** The product with this button name (nullptr when there is none). */
extern const shouhin *find_shouhin(const std::string &btn);
