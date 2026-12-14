#include "pch.hpp"
#include "tools/random.hpp"
#include "action/ghosts.hpp"
#include "grow_pass.hpp"
#include "tools/create_dialog.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "life_goals.hpp"

#include "telephone.hpp"

#include <random>
#include "tools/string.hpp"

/*
  TELEPHONE (Growtopia).

  Wrench a Telephone and dial a 5-digit number:
    12345  Crazy Jim  - the Daily Quest: deliver today's two items through the
                        phone for 1 Growtoken. Everyone gets the same quest; it
                        resets at 00:00 UTC and pays once per player per day.
    52368  B.O.O.     - 15 World Locks and every ghost of the world is gone (wiki "Ghost")
    53785  Sales-Man  - "savior of the wealthy": Surgery, Wolfworld, Zombie
                        Defense, Cooking and Startopia items for their event
                        currencies (Caducei, Wolf Tickets, Zombie Brains,
                        Mac n' Cheese Stars, Buckazoids) and a Blue Gem Lock
                        for 100 Diamond Locks (it shatters back into 100
                        Diamond Locks from the backpack).
  Any other number is not in service.
*/
namespace
{
    constexpr short TELEPHONE = 3898, CRAZY_JIM = 3902, SALES_MAN = 4358;
    constexpr short GROWTOKEN = 1486, DIAMOND_LOCK = 1796, BLUE_GEM_LOCK = 7188;

    int count_of(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it != p.slots.end() ? std::max<int>(0, it->count) : 0;
    }

    int room_for(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        if (it != p.slots.end()) return std::max(0, 200 - (int)it->count);
        return ((int)p.slots.size() < p.slot_size) ? 200 : 0;
    }

    int today() { return (int)(std::time(nullptr) / 86400); }

    std::mt19937 &sales_rng() { static std::mt19937 r{ std::random_device{}() }; return r; }

    void dialog(ENetEvent &event, ::create_dialog &d, const std::string &name, const std::string &close)
    {
        send_varlist(event.peer, { "OnDialogRequest", d.end_dialog(name, close, "") });
    }

    /* Farmable, tradeable blocks and their seeds: the pool the Daily Quest picks from */
    const std::vector<short> &quest_pool()
    {
        static const std::vector<short> pool = [] {
            std::vector<short> out{};
            for (const ::item &it : items)
            {
                if ((it.type != type::FOREGROUND && it.type != type::BACKGROUND) || (it.cat & CAT_UNTRADEABLE)) continue;
                if (it.rarity < 2 || it.rarity > 40 || it.id + 1 >= (int)items.size()) continue;
                if (items[it.id + 1].type != type::SEED) continue; // @note it can be grown
                out.push_back((short)it.id);
                out.push_back((short)(it.id + 1)); // @note ...or its seed
            }
            return out;
        }();
        return pool;
    }

    struct daily_quest { short item[2]{}; short amount[2]{}; };

    /* The same quest for everyone on the same (UTC) day */
    daily_quest quest_of(int day)
    {
        daily_quest q{};
        const std::vector<short> &pool = quest_pool();
        if (pool.size() < 2) return q;
        std::mt19937 rng((u_int)day * 2654435761u + 12345u);
        std::uniform_int_distribution<std::size_t> pick(0, pool.size() - 1);
        q.item[0] = pool[pick(rng)];
        do q.item[1] = pool[pick(rng)]; while (q.item[1] == q.item[0] || q.item[1] == q.item[0] + 1 || q.item[1] + 1 == q.item[0]);
        for (int i = 0; i < 2; ++i)
        {
            const ::item &it = items[q.item[i]];
            const int rarity = it.type == type::SEED ? std::max<int>(1, items[q.item[i] - 1].rarity) : it.rarity;
            const int base = std::clamp(320 / (rarity + 4), 5, 200);
            std::uniform_int_distribution<int> spread(base * 3 / 4, base * 5 / 4);
            q.amount[i] = (short)std::clamp(spread(rng), 3, 200);
        }
        return q;
    }

    void show_crazy_jim(ENetEvent &event)
    {
        ::create_dialog d{};
        d.set_default_color("`o")
            .add_label_with_icon("big", "`wCrazy Jim's Quest Emporium``", CRAZY_JIM)
            .add_textbox("HEEEEYYY there Growtopian! I'm Crazy Jim, and my quests are so crazy they're KERRRRAAAAZZY!! What can I do ya for, partner?")
            .add_spacer("small")
            .add_button("dailyquest", "`wDaily Quest``")
            .add_button("lifegoals", "`wLife Goals``");
        dialog(event, d, "phone_crazyjim", "Hang Up");
    }

    void show_daily_quest(ENetEvent &event)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        ::create_dialog d{};
        d.set_default_color("`o").add_label_with_icon("big", "`wCrazy Jim's Daily Quest``", CRAZY_JIM);
        if (pPeer->quest_day == today())
        {
            d.add_textbox("You already finished my Daily Quest today, partner! Come back after midnight (UTC) for a brand new one.")
                .add_spacer("small")
                .add_button("back", "Back");
            return dialog(event, d, "phone_crazyjim", "Hang Up");
        }
        const daily_quest q = quest_of(today());
        const ::item &a = items[q.item[0]], &b = items[q.item[1]];
        const int have_a = count_of(*pPeer, q.item[0]), have_b = count_of(*pPeer, q.item[1]);
        d.add_textbox("I guess some people call me Crazy Jim because I'm a bit of a hoarder. But I'm very particular about what I want! And today, what I want is this:")
            .add_label_with_icon("small", std::format("`2{} {}``", q.amount[0], a.raw_name), q.item[0])
            .add_smalltext("and")
            .add_label_with_icon("small", std::format("`2{} {}``", q.amount[1], b.raw_name), q.item[1])
            .add_spacer("small")
            .add_smalltext("You shove all that through the phone (it works, I've tried it), and I will hand you one of the `2Growtokens`` from my personal collection!  But hurry, this offer is only good until midnight, and only one `2Growtoken`` per person!")
            .add_spacer("small")
            .add_smalltext(std::format("`6(You have {} {} and {} {})``", have_a, a.raw_name, have_b, b.raw_name))
            .add_spacer("small");
        if (have_a >= q.amount[0] && have_b >= q.amount[1])
            d.add_button("turnin", std::format("Deliver {} {} and {} {}", q.amount[0], a.raw_name, q.amount[1], b.raw_name));
        d.add_button("back", "Back");
        dialog(event, d, "phone_crazyjim", "Hang Up");
    }

    /*
      SALES-MAN'S SHOPS (Growtopia, 53785): event currencies buy event items,
      and every shop has its Growtoken price. Buying anything can bring a
      little bonus (Buddy Balloon, Sales Shades...).
    */
    struct ware { short item; int price; };
    struct shop { const char *title; short currency; const char *one; const char *currency_name; std::vector<ware> wares; };

    const std::array<shop, 5> &shops()
    {
        static const std::array<shop, 5> list{{
            { "Surgery Items", 4298, "Caduceus", "Caducei", {
                {8284, 13000}, {1252, 13000}, {10112, 2600}, {12450, 2600}, {1274, 1300}, {14678, 1000}, {8954, 800}, {1506, 800},
                {4990, 500}, {3790, 500}, {4080, 500}, {4176, 300}, {4322, 200}, {14688, 200}, {14690, 200}, {14686, 200}, {2976, 200},
                {GROWTOKEN, 100} } },
            { "Wolfworld Items", 4354, "Wolf Ticket", "Wolf Tickets", {
                {7146, 840}, {3176, 560}, {4344, 560}, {3774, 280}, {6842, 240}, {4350, 210}, {4348, 120}, {2984, 100}, {2986, 100},
                {2992, 100}, {GROWTOKEN, 20}, {3538, 20}, {4352, 20}, {8262, 1}, {8264, 1}, {8268, 1}, {8266, 1} } },
            { "Zombie Defense Items", 4450, "Zombie Brain", "Zombie Brains", {
                {4478, 2640}, {8950, 1320}, {4464, 525}, {4538, 525}, {13770, 525}, {GROWTOKEN, 300}, {4462, 260}, {4456, 130},
                {4458, 130}, {4460, 85}, {4472, 65}, {8980, 65}, {4466, 65}, {4482, 50}, {8982, 30}, {4494, 30}, {4492, 25} } },
            { "Cooking Items", 4612, "Mac n' Cheese Star", "Mac n' Cheese Stars", {
                {12280, 500}, {4506, 100}, {4498, 50}, {4502, 30}, {4500, 20}, {4504, 10}, {10784, 5}, {4616, 1} } },
            { "Startopia Items", 6418, "Buckazoid", "Buckazoids", {
                {8834, 10000}, {6376, 10000}, {6382, 10000}, {8586, 9000}, {6372, 6000}, {6374, 600}, {12504, 500}, {6426, 300},
                {6384, 120}, {6358, 120}, {GROWTOKEN, 100}, {6344, 60}, {6348, 60}, {6346, 60} } },
        }};
        return list;
    }

    /* The compressed form of an event currency (worth 100), see gamePacket/item_activate.cpp */
    short big_of(short currency)
    {
        switch (currency)
        {
            case 4298: return 4300; // @note Golden Caduceus
            case 4354: return 4356; // @note Enchanted Wolf Ticket
            case 4450: return 4452; // @note Pile of Zombie Brains
            case 4612: return 4614; // @note Plethora Of Mac n' Cheese Stars
            case 6418: return 6734; // @note Mega Buckazoid
            default: return 0;
        }
    }

    long long wallet(const ::peer &p, short currency)
    {
        const short big = big_of(currency);
        return count_of(p, currency) + (big ? 100LL * count_of(p, big) : 0LL);
    }

    /* Pays from the loose and the compressed currency; the change comes back loose. false: no room for the change */
    bool pay(ENetEvent &event, ::peer &p, short currency, long long cost)
    {
        const short big = big_of(currency);
        const int small_n = count_of(p, currency), big_n = big ? count_of(p, big) : 0;
        const long long left = small_n + 100LL * big_n - cost;
        if (left < 0) return false;
        const int big_after = (int)std::min<long long>(big_n, left / 100);
        const int small_after = (int)(left - 100LL * big_after);
        if (small_after > 200) return false;
        const bool frees_slot = big_n > 0 && big_after == 0;
        if (small_n == 0 && small_after > 0 && !frees_slot && room_for(p, currency) == 0) return false;
        if (big_after != big_n) modify_item_inventory(event, ::slot(big, (short)(big_after - big_n)));
        if (small_after != small_n) modify_item_inventory(event, ::slot(currency, (short)(small_after - small_n)));
        return true;
    }

    constexpr short SALES_BONUS[]{ 11180 /*Buddy Balloon*/, 4360 /*Sales Shades*/, 4358 /*Sales-Man Standee*/, 12500 /*Super Stylish Black Hair*/, 10100 /*Showman's Mustache*/ };

    std::string with_commas(long long n)
    {
        std::string digits = std::to_string(n), out{};
        for (std::size_t i = 0; i < digits.size(); ++i)
        {
            if (i != 0 && (digits.size() - i) % 3 == 0) out += ',';
            out += digits[i];
        }
        return out;
    }

    void show_sales_man(ENetEvent &event)
    {
        ::create_dialog d{};
        d.set_default_color("`o")
            .add_label_with_icon("big", "`wSales-Man``", SALES_MAN)
            .add_textbox("It is I, Sales-Man, savior of the wealthy! Let me rescue you from your riches. What would you like to buy?")
            .add_spacer("small");
        for (std::size_t k = 0; k < shops().size(); ++k)
            d.add_button(std::format("shop_{}", k), std::format("`w{}`` (for {})", shops()[k].title, shops()[k].currency_name));
        d.add_button("bglshop", "`wBlue Gem Lock`` (for 100 Diamond Locks)");
        dialog(event, d, "phone_salesman", "Hang Up");
    }

    void show_bgl(ENetEvent &event)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        const int dl = count_of(*pPeer, DIAMOND_LOCK);
        ::create_dialog d{};
        d.set_default_color("`o")
            .add_label_with_icon("big", "`wSales-Man``", SALES_MAN)
            .add_label_with_icon("small", "`wBlue Gem Lock`` - `2100 Diamond Locks`` each", BLUE_GEM_LOCK)
            .add_smalltext(std::format("A Blue Gem Lock locks an entire world and looks dazzling while doing it. It shatters back into 100 Diamond Locks from your backpack. `6(You have {} Diamond Locks)``", dl));
        if (dl >= 100)
            d.add_text_input("amount", "How many?", std::to_string(1), 3)
                .add_button("buybgl", "`wBuy Blue Gem Lock``");
        else
            d.add_smalltext("`4You need at least 100 Diamond Locks.``");
        d.add_button("back", "Back");
        dialog(event, d, "phone_salesman", "Hang Up");
    }

    void show_shop(ENetEvent &event, std::size_t k)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        const shop &s = shops()[k];
        ::create_dialog d{};
        d.set_default_color("`o")
            .add_label_with_icon("big", std::format("`w{}``", s.title), s.currency)
            .add_textbox(std::format("You have `2{}`` {}. What would you like?", with_commas(wallet(*pPeer, s.currency)), s.currency_name))
            .add_spacer("small");
        for (std::size_t i = 0; i < s.wares.size(); ++i)
        {
            const ware &w = s.wares[i];
            d.add_label_with_icon("small", std::format("`w{}`` - `2{} {}``", items[w.item].raw_name, with_commas(w.price), w.price == 1 ? s.one : s.currency_name), w.item)
                .add_button(std::format("buy_{}_{}", k, i), "Buy");
        }
        d.add_spacer("small").add_button("back", "Back");
        dialog(event, d, "phone_salesman", "Hang Up");
    }

    void show_buy(ENetEvent &event, std::size_t k, std::size_t i)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        const shop &s = shops()[k];
        const ware &w = s.wares[i];
        const long long have = wallet(*pPeer, s.currency);
        ::create_dialog d{};
        d.set_default_color("`o")
            .add_label_with_icon("big", std::format("`wBuy {}``", items[w.item].raw_name), w.item)
            .add_textbox(std::format("Each costs `2{} {}``. You have `2{}``.", with_commas(w.price), s.currency_name, with_commas(have)))
            .embed_data("shop", (int)k)
            .embed_data("ware", (int)i);
        if (have >= w.price)
            d.add_text_input("amount", "How many?", std::to_string(1), 3);
        else
            d.add_smalltext(std::format("`4You need {} more {}.``", with_commas(w.price - have), s.currency_name));
        d.add_button("back", "Back");
        send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("phone_salesman_buy", "Hang Up", have >= w.price ? "Buy" : "") });
    }
}

void show_crazy_jim_menu(ENetEvent &event) { show_crazy_jim(event); }

bool show_telephone(ENetEvent &event, const ::pos &at)
{
    ::create_dialog d{};
    d.set_default_color("`o")
        .add_label_with_icon("big", "`wTelephone``", TELEPHONE)
        .add_textbox("Dial a number to call somebody in Growtopia. Phone numbers have 5 digits, like 12345 (try it - you'd be crazy not to!). Most numbers are invalid.")
        .add_text_input("dial", "Number:", "", 5)
        .embed_data("tilex", (int)at.x)
        .embed_data("tiley", (int)at.y);
    send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("use_phone", "Hang Up", "`wDial``") });
    return true;
}

namespace
{
    constexpr int BOO_PRICE = 15; // @note World Locks (wiki: "calling 52368 on a Telephone and paying 15 World Locks")
    constexpr short WORLD_LOCK_ID = 242;

    ::world *world_of(ENetEvent &event)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
        return w == worlds.end() ? nullptr : &*w;
    }

    void show_boo(ENetEvent &event, const std::string &note = {})
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        ::world *w = world_of(event);
        const std::size_t ghosts = w ? ghosts_in(w->name) : 0;
        ::create_dialog d{};
        d.set_default_color("`o")
            .add_label_with_icon("big", "`wB.O.O. - Battlers Of the Otherworldly``", 3722)
            .add_textbox("Thank you for calling the B.O.O.! Spooky things in your world? For `w15 World Locks`` our professionals clear out every ghost in it - no questions asked.");
        if (!note.empty()) d.add_textbox(note);
        if (ghosts == 0) d.add_textbox("`2Our scanners show no ghosts in this world.``");
        else
        {
            d.add_textbox(std::format("Our scanners show `w{}`` ghost{} in this world.", ghosts, ghosts == 1 ? "" : "s"));
            if (count_of(*p, WORLD_LOCK_ID) >= BOO_PRICE) d.add_button("clear", std::format("Send the team (`w{} World Locks``)", BOO_PRICE));
            else d.add_textbox(std::format("`4You need {} World Locks for that.``", BOO_PRICE));
        }
        dialog(event, d, "phone_boo", "Hang Up");
    }
}

void boo_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (hPipe["buttonClicked"] != "clear") return;
    ::world *w = world_of(event);
    if (!w || ghosts_in(w->name) == 0) return show_boo(event);
    if (count_of(*p, WORLD_LOCK_ID) < BOO_PRICE) return show_boo(event, std::format("`4You need {} World Locks for that.``", BOO_PRICE));
    modify_item_inventory(event, ::slot(WORLD_LOCK_ID, (short)-BOO_PRICE));
    const std::size_t gone = clear_ghosts(*w);
    p->persist();
    const std::string line = std::format("`2The B.O.O. team swept through {}!`` {} ghost{} captured.", w->name, gone, gone == 1 ? "" : "s");
    peers(w->name, PEER_SAME_WORLD, [&](ENetPeer &o) { on::ConsoleMessage(&o, line); });
    send_varlist(event.peer, { "OnTalkBubble", p->netid, line, 0u, 1u });
}

void telephone_return(ENetEvent &event, const ::hPipe &hPipe)
{
    const std::string number = hPipe["dial"];
    if (number == "12345") return show_crazy_jim(event);
    if (number == "52368") return show_boo(event);
    if (number == "53785") return show_sales_man(event);
    ::create_dialog d{};
    d.set_default_color("`o")
        .add_label_with_icon("big", "`wTelephone``", TELEPHONE)
        .add_textbox(std::format("`4The number {} is not in service.`` Please check the number and try again.", number.substr(0, 5)));
    dialog(event, d, "phone_dead", "Hang Up");
}

void crazy_jim_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "dailyquest") return show_daily_quest(event);
    if (clicked == "lifegoals") return life::show_goals(event);
    if (clicked == "back") return show_crazy_jim(event);
    if (clicked != "turnin") return;

    if (pPeer->quest_day == today()) return show_daily_quest(event);
    const daily_quest q = quest_of(today());
    if (count_of(*pPeer, q.item[0]) < q.amount[0] || count_of(*pPeer, q.item[1]) < q.amount[1]) return show_daily_quest(event);
    /* Growlectables ("Food: Delectable"): a 25% chance of a second Growtoken */
    const int tokens = (has_mod(*pPeer, mod_kind::DELECTABLE) && RandomRange(0, 100) < 25) ? 2 : 1;
    if (room_for(*pPeer, GROWTOKEN) < tokens) return backpack_full(event, GROWTOKEN);

    pPeer->quest_day = today(); // @note first, so a double click cannot pay twice
    modify_item_inventory(event, ::slot(q.item[0], (short)-q.amount[0]));
    modify_item_inventory(event, ::slot(q.item[1], (short)-q.amount[1]));
    modify_item_inventory(event, ::slot(GROWTOKEN, (short)tokens));
    pPeer->persist();
    const std::string line = std::format("`6You jammed {} {} and {} {} into the phone, and {} `2Growtoken{}`` popped out!``",
        q.amount[0], items[q.item[0]].raw_name, q.amount[1], items[q.item[1]].raw_name, tokens, tokens == 1 ? "" : "s");
    on::ConsoleMessage(event.peer, line);
    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, line, 0u, 1u });
    grow_pass_earn(*pPeer, PASS_DAILY_QUEST); // @note Crazy Jim's Daily Quest: 40 Grow Pass Points
    life::growtoken_earned(event); // @note Token Bonus (30% Awesomeness)
}

void sales_man_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "back") return show_sales_man(event);
    if (clicked == "bglshop") return show_bgl(event);
    if (clicked.starts_with("shop_"))
    {
        const std::size_t k = (std::size_t)std::max(0, atoi(clicked.substr(5).c_str()));
        if (k < shops().size()) show_shop(event, k);
        return;
    }
    if (clicked.starts_with("buy_"))
    {
        const std::vector<std::string> parts = readch(clicked, '_');
        if (parts.size() != 3) return;
        const std::size_t k = (std::size_t)std::max(0, atoi(parts[1].c_str())), i = (std::size_t)std::max(0, atoi(parts[2].c_str()));
        if (k < shops().size() && i < shops()[k].wares.size()) show_buy(event, k, i);
        return;
    }
    if (clicked != "buybgl") return;
    const int amount = std::clamp(atoi(hPipe["amount"].c_str()), 1, 200);
    const int dl = count_of(*pPeer, DIAMOND_LOCK);
    if (dl < amount * 100)
        return send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, std::format("`wYou need {} Diamond Locks for that!``", amount * 100), 0u, 1u });
    if (room_for(*pPeer, BLUE_GEM_LOCK) < amount) return backpack_full(event, BLUE_GEM_LOCK);

    modify_item_inventory(event, ::slot(DIAMOND_LOCK, (short)-(amount * 100)));
    modify_item_inventory(event, ::slot(BLUE_GEM_LOCK, (short)amount));
    pPeer->persist();
    const std::string line = std::format("`2You bought {} Blue Gem Lock{} for {} Diamond Locks!``", amount, amount == 1 ? "" : "s", amount * 100);
    on::ConsoleMessage(event.peer, line);
    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, line, 0u, 1u });
    show_bgl(event);
}

void sales_man_buy_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::size_t k = (std::size_t)std::max(0, atoi(hPipe["shop"].c_str())), i = (std::size_t)std::max(0, atoi(hPipe["ware"].c_str()));
    if (k >= shops().size() || i >= shops()[k].wares.size()) return;
    const shop &s = shops()[k];
    const ware &w = s.wares[i];
    if (hPipe["buttonClicked"] == "back" || hPipe["amount"].empty()) return show_shop(event, k);
    const int amount = std::clamp(atoi(hPipe["amount"].c_str()), 1, 200);
    const long long cost = (long long)w.price * amount;
    if (wallet(*pPeer, s.currency) < cost)
        return send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, std::format("`wYou need {} {} for that!``", with_commas(cost), s.currency_name), 0u, 1u });
    if (room_for(*pPeer, w.item) < amount) return backpack_full(event, w.item);
    if (!pay(event, *pPeer, s.currency, cost)) return backpack_full(event, s.currency, "The change from a compressed currency has to fit.");
    modify_item_inventory(event, ::slot(w.item, (short)amount));
    std::string line = std::format("`2You bought {} {} for {} {}!``", amount, items[w.item].raw_name, with_commas(cost), s.currency_name);

    /* A little thank-you now and then */
    if (std::uniform_int_distribution<int>(1, 50)(sales_rng()) == 1)
    {
        const short bonus = SALES_BONUS[std::uniform_int_distribution<int>(0, (int)std::size(SALES_BONUS) - 1)(sales_rng())];
        if (room_for(*pPeer, bonus) >= 1)
        {
            modify_item_inventory(event, ::slot(bonus, 1));
            line += std::format(" Sales-Man threw in a free `2{}``!", items[bonus].raw_name);
        }
        else backpack_full(event, bonus, "Sales-Man's bonus gift did not fit in your backpack.");
    }
    pPeer->persist();
    on::ConsoleMessage(event.peer, line);
    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, line, 0u, 1u });
    if (w.item == GROWTOKEN) life::growtoken_earned(event); // @note Token Bonus
    show_shop(event, k);
}
