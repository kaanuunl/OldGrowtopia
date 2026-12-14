#include "pch.hpp"
#include <unordered_map>
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "tools/social.hpp"
#include "tools/security.hpp"
#include "auction.hpp"

namespace
{
    constexpr short AUCTION_BLOCK = 15546, SOLD_OUT = 15610;
    constexpr short WORLD_LOCK = 242, DIAMOND_LOCK = 1796, BLUE_GEM_LOCK = 7188;
    constexpr int DURATIONS[] = { 1, 3, 12 };   // @note hours
    constexpr long long LAST_MINUTE = 60;       // @note "less than one minute remaining ... the timer will reset to one minute"

    struct auction
    {
        std::string world{};
        int idx{};
        std::string owner{};
        short item{};
        int count{};
        long long price{};   // @note the starting price
        long long end_at{};
        std::string top{};   // @note the highest bidder
        long long bid{};     // @note their bid (held)
    };
    std::vector<auction> running{};
    std::vector<std::pair<std::string, int>> sold_closed{}; // @note sold while their world was closed: turned when it is next used
    bool loaded{};
    long long last_tick{};

    long long now() { return (long long)std::time(nullptr); }

    void load()
    {
        if (loaded) return;
        loaded = true;
        for (const auto &r : social::query("SELECT world, idx, owner, item, count, price, end_at, top, bid FROM world_auction"))
        {
            if (r.size() < 9) continue;
            running.push_back(auction{ r[0], std::atoi(r[1].c_str()), r[2], (short)std::atoi(r[3].c_str()), std::atoi(r[4].c_str()),
                std::atoll(r[5].c_str()), std::atoll(r[6].c_str()), r[7], std::atoll(r[8].c_str()) });
        }
        for (const auto &r : social::query("SELECT world, idx FROM world_auction_sold"))
            if (r.size() >= 2) sold_closed.emplace_back(r[0], std::atoi(r[1].c_str()));
    }

    auction *find(const std::string &world, int idx)
    {
        load();
        auto it = std::ranges::find_if(running, [&](const auction &a) { return a.world == world && a.idx == idx; });
        return it == running.end() ? nullptr : &*it;
    }

    void save(const auction &a)
    {
        social::exec(std::format("INSERT INTO world_auction (world, idx, owner, item, count, price, end_at, top, bid) VALUES ('{0}', {1}, '{2}', {3}, {4}, {5}, {6}, '{7}', {8}) "
            "ON DUPLICATE KEY UPDATE owner = '{2}', item = {3}, count = {4}, price = {5}, end_at = {6}, top = '{7}', bid = {8}",
            social::esc(a.world), a.idx, social::esc(a.owner), a.item, a.count, a.price, a.end_at, social::esc(a.top), a.bid));
    }

    /* Not "erase": with a std::string argument ADL picks C++20's std::erase(string&, value) instead */
    void forget(const std::string &world, int idx)
    {
        std::erase_if(running, [&](const auction &a) { return a.world == world && a.idx == idx; });
        social::exec(std::format("DELETE FROM world_auction WHERE world = '{}' AND idx = {}", social::esc(world), idx));
    }

    /* Delivered like the store's deliveries (grant_queue): in the backpack when the player is in a world and has room */
    void deliver(const std::string &growid, short item, long long count, const std::string &reason)
    {
        while (count > 0)
        {
            const long long n = std::min<long long>(count, 200);
            social::exec(std::format("INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at) VALUES ('{}', 0, {}, {}, '{}', {})",
                social::esc(growid), item, n, social::esc(reason), now()));
            count -= n;
        }
    }
    void deliver_locks(const std::string &growid, long long wls, const std::string &reason)
    {
        if (wls <= 0) return;
        deliver(growid, BLUE_GEM_LOCK, wls / 10000, reason);
        deliver(growid, DIAMOND_LOCK, (wls % 10000) / 100, reason);
        deliver(growid, WORLD_LOCK, wls % 100, reason);
    }

    int carried(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : std::max<int>(0, it->count);
    }
    long long lock_value(const ::peer &p) { return carried(p, WORLD_LOCK) + carried(p, DIAMOND_LOCK) * 100ll + carried(p, BLUE_GEM_LOCK) * 10000ll; }

    /* Takes `wls` World Locks' worth from the backpack (World Locks first, then Diamond and Blue Gem Locks), the change goes back */
    bool take_locks(ENetEvent &event, long long wls)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        if (lock_value(*p) < wls) return false;
        const long long wl = carried(*p, WORLD_LOCK), dl = carried(*p, DIAMOND_LOCK), bgl = carried(*p, BLUE_GEM_LOCK);
        long long take_wl = std::min(wl, wls), left = wls - take_wl;
        long long take_dl = std::min(dl, (left + 99) / 100);
        left = std::max(0ll, left - take_dl * 100);
        const long long take_bgl = std::min(bgl, (left + 9999) / 10000);
        long long change = take_wl + take_dl * 100 + take_bgl * 10000 - wls;
        if (take_wl) modify_item_inventory(event, ::slot(WORLD_LOCK, (short)-take_wl));
        if (take_dl) modify_item_inventory(event, ::slot(DIAMOND_LOCK, (short)-take_dl));
        if (take_bgl) modify_item_inventory(event, ::slot(BLUE_GEM_LOCK, (short)-take_bgl));
        if (change > 0)
        {
            const short dls = (short)(change / 100), wls_back = (short)(change % 100);
            if (dls && modify_item_inventory(event, ::slot(DIAMOND_LOCK, dls)) != 0) deliver(p->growid, DIAMOND_LOCK, dls, "Auction bid change");
            if (wls_back && modify_item_inventory(event, ::slot(WORLD_LOCK, wls_back)) != 0) deliver(p->growid, WORLD_LOCK, wls_back, "Auction bid change");
        }
        return true;
    }

    std::string left_text(long long s)
    {
        s = std::max(0ll, s);
        if (s >= 3600) return std::format("{}h {}m", s / 3600, (s % 3600) / 60);
        if (s >= 60) return std::format("{}m {}s", s / 60, s % 60);
        return std::format("{}s", s);
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }

    void tell_world(const std::string &world, const std::string &text)
    {
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, text); });
    }

    ::world *loaded_world(const std::string &name)
    {
        auto it = std::ranges::find(worlds, name, &::world::name);
        return it == worlds.end() ? nullptr : &*it;
    }

    void dialog(ENetEvent &event, const std::string &d) { send_varlist(event.peer, { "OnDialogRequest", d }); }

    std::string head(int x, int y, short fg)
    {
        return std::format("set_default_color|`o\nadd_label_with_icon|big|`wAuction Block``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", fg, x, y);
    }

    void show(ENetEvent &event, ::world &w, int x, int y)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const int index = cord(x, y);
        const short fg = w.blocks[index].fg;
        std::string d = head(x, y, fg);
        if (fg == SOLD_OUT) { dialog(event, d + "add_textbox|This Auction Block is sold out and can no longer be used.|left|\nend_dialog|auction|Close||\n"); return; }
        const bool owner = is_world_owner(w, *p);
        if (auction *a = find(w.name, index))
        {
            const long long current = a->bid > 0 ? a->bid : a->price;
            d += std::format("add_label_with_icon|small|`w{} {}``|left|{}|\n", a->count, id_to_item(a->item).raw_name, a->item);
            d += std::format("add_textbox|Seller: `w{}``|left|\n", a->owner);
            d += a->bid > 0 ? std::format("add_textbox|Highest bid: `2{} World Locks`` by `w{}``|left|\n", a->bid, a->top)
                            : std::format("add_textbox|Starting price: `2{} World Locks`` - no bids yet.|left|\n", a->price);
            d += std::format("add_textbox|Ends in `w{}``.|left|\n", left_text(a->end_at - now()));
            if (owner || p->growid == a->owner) d += "add_smalltext|It's your auction. When it ends you get the World Locks, the winner gets the item.|left|\n";
            else
            {
                d += std::format("add_smalltext|You carry `w{}`` World Locks' worth of locks. Your bid is held until the auction ends; if someone outbids you, you get it back.|left|\n", lock_value(*p));
                if (a->bid == 0) d += std::format("add_button|bid_0|`2Bid {} World Locks``|noflags|0|0|\n", a->price);
                else for (int step : { 1, 10, 100 }) d += std::format("add_button|bid_{0}|`2Raise by {0}`` ({1} World Locks)|noflags|0|0|\n", step, current + step);
            }
            d += "end_dialog|auction|Close||\n";
            dialog(event, d);
            return;
        }
        if (!owner)
        {
            dialog(event, d + "add_textbox|Only the world owner can start an auction here.|left|\nend_dialog|auction|Close||\n");
            return;
        }
        d += "add_textbox|Put an item up for auction: choose it, then the starting price and how long the auction runs. When it ends, whatever the final bid is will be the sale price!|left|\n";
        d += "add_smalltext|`4While an auction is running nobody can edit this world.``|left|\n";
        int n = 0;
        for (const ::slot &s : p->slots)
        {
            const ::item &it = id_to_item(s.id);
            if (s.count <= 0 || (it.cat & CAT_UNTRADEABLE) || s.id == 18 || s.id == 32 || s.id == WORLD_LOCK || s.id == DIAMOND_LOCK || s.id == BLUE_GEM_LOCK) continue;
            if (n++ == 0) d += "add_textbox|Choose the item:|left|\n";
            d += std::format("add_button_with_icon|item_{0}|`w{1}`` (x{2})|staticBlueFrame|{0}||\n", s.id, it.raw_name, s.count);
            if (n >= 60) break;
        }
        d += n ? "add_button_with_icon||END_LIST|noflags|0||\n" : "add_textbox|`6You have no tradeable item to auction.``|left|\n";
        d += "end_dialog|auction|Close||\n";
        dialog(event, d);
    }

    void show_setup(ENetEvent &event, int x, int y, short item, const std::string &note = {})
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        std::string d = head(x, y, AUCTION_BLOCK);
        d += std::format("embed_data|item|{}\n", item);
        d += std::format("add_label_with_icon|small|`w{}`` (you have {})|left|{}|\n", id_to_item(item).raw_name, carried(*p, item), item);
        if (!note.empty()) d += std::format("add_textbox|{}|left|\n", note);
        d += std::format("add_text_input|count|Amount:|{}|3|\n", carried(*p, item));
        d += "add_text_input|price|Start Price (World Locks):||7|\n";
        d += "add_textbox|Duration:|left|\n";
        for (int h : DURATIONS) d += std::format("add_button|start_{0}|`2Start Auction`` - {0} Hr|noflags|0|0|\n", h);
        d += "end_dialog|auction|Cancel||\n";
        dialog(event, d);
    }

    void settle(auction a)
    {
        ::world *w = loaded_world(a.world);
        if (a.bid > 0)
        {
            deliver(a.top, a.item, a.count, std::format("Won the auction in {}", a.world));
            deliver_locks(a.owner, a.bid, std::format("Auction sale in {}", a.world));
            if (w && a.idx >= 0 && a.idx < (int)w->blocks.size() && w->blocks[a.idx].fg == AUCTION_BLOCK)
            {
                w->blocks[a.idx].fg = SOLD_OUT; // @note "the Auction Block will turn into an Auction Block - Sold Out"
                w->save();
                ::block &b = w->blocks[a.idx];
                const ::pos at{ a.idx % 100, a.idx / 100 };
                peers(w->name, PEER_SAME_WORLD, [&](ENetPeer &p) { ENetEvent e{ .peer = &p }; send_tile_update(e, ::gamePacket{ .id = b.fg, .punch = at }, b, *w); });
            }
            else if (!w)
            {
                sold_closed.emplace_back(a.world, a.idx);
                social::exec(std::format("INSERT INTO world_auction_sold (world, idx) VALUES ('{}', {})", social::esc(a.world), a.idx)); // @note turned when the world opens
            }
            tell_world(a.world, std::format("`5[``Auction: `w{}`` won `w{} {}`` for `2{} World Locks``!`5]``", a.top, a.count, id_to_item(a.item).raw_name, a.bid));
        }
        else
        {
            deliver(a.owner, a.item, a.count, std::format("Auction in {} ended with no bids", a.world));
            tell_world(a.world, std::format("`5[``Auction: no bids for `w{} {}``; it goes back to `w{}```5]``", a.count, id_to_item(a.item).raw_name, a.owner));
        }
        forget(a.world, a.idx);
    }
}

bool auction_running(const ::world &world)
{
    load();
    return std::ranges::any_of(running, [&](const auction &a) { return a.world == world.name; });
}

bool auction_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const int index = cord(x, y);
    const short fg = world.blocks[index].fg;

    /* A Sold Out block left over from an auction that ended while the world was closed */
    load();
    if (!sold_closed.empty())
        std::erase_if(sold_closed, [&](const std::pair<std::string, int> &e) {
            if (e.first != world.name) return false;
            if (e.second >= 0 && e.second < (int)world.blocks.size() && world.blocks[e.second].fg == AUCTION_BLOCK) { world.blocks[e.second].fg = SOLD_OUT; world.save(); }
            social::exec(std::format("DELETE FROM world_auction_sold WHERE world = '{}' AND idx = {}", social::esc(world.name), e.second));
            return true;
        });

    if (packet.id == 32 && (fg == AUCTION_BLOCK || fg == SOLD_OUT)) { show(event, world, x, y); return true; }
    if (packet.id == AUCTION_BLOCK && fg == 0)
    {
        if (!is_world_owner(world, *p)) { say(event, "Only the world owner can place an Auction Block."); return true; }
        if (std::ranges::any_of(world.blocks, [](const ::block &b) { return b.fg == AUCTION_BLOCK || b.fg == SOLD_OUT; })) { say(event, "You can only have one Auction Block in a world."); return true; }
        return false;
    }
    /* "While an auction is running you will not be able to edit the world" */
    if (auction_running(world) && packet.id != 32 && p->role < MODERATOR)
    {
        say(event, "You can't edit the world while an auction is running!");
        return true;
    }
    return false;
}

void auction_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->recent_worlds.back().empty()) return;
    ::world *w = loaded_world(p->recent_worlds.back());
    if (!w) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || w->blocks[cord(x, y)].fg != AUCTION_BLOCK) return;
    const int index = cord(x, y);
    const std::string clicked = hPipe["buttonClicked"];

    if (clicked.starts_with("item_"))
    {
        if (!is_world_owner(*w, *p) || find(w->name, index)) return;
        const short item = (short)std::atoi(clicked.c_str() + 5);
        if (carried(*p, item) <= 0 || (id_to_item(item).cat & CAT_UNTRADEABLE)) return;
        return show_setup(event, x, y, item);
    }
    if (clicked.starts_with("start_"))
    {
        if (!is_world_owner(*w, *p) || find(w->name, index)) return;
        const short item = (short)std::atoi(hPipe["item"].c_str());
        const int hours = std::atoi(clicked.c_str() + 6);
        const int count = std::atoi(hPipe["count"].c_str());
        const std::string price_text = hPipe["price"];
        const long long price = std::atoll(price_text.c_str());
        if (std::ranges::find(DURATIONS, hours) == std::end(DURATIONS) || item <= 0 || (id_to_item(item).cat & CAT_UNTRADEABLE)) return;
        if (count <= 0 || count > carried(*p, item)) return show_setup(event, x, y, item, "`4Enter an amount you have.``");
        if (price <= 0 || price > 9'999'999 || price_text.find_first_not_of("0123456789") != std::string::npos)
            return show_setup(event, x, y, item, "`4The starting price must be a whole number of World Locks.``");
        modify_item_inventory(event, ::slot(item, (short)-count));
        auction a{ w->name, index, p->growid, item, count, price, now() + hours * 3600ll, "", 0 };
        running.push_back(a);
        save(a);
        p->persist();
        security_record(*event.peer, "AUCTION_START", std::format("world={} item={} x{} price={} hours={}", w->name, item, count, price, hours), true);
        tell_world(w->name, std::format("`5[```w{}`` put `w{} {}`` up for auction! Starting price `2{} World Locks``, {} Hr. Wrench the Auction Block to bid.`5]``",
            p->growid, count, id_to_item(item).raw_name, price, hours));
        return;
    }
    if (clicked.starts_with("bid_"))
    {
        auction *a = find(w->name, index);
        if (!a || a->owner == p->growid || is_world_owner(*w, *p)) return;
        if (a->end_at <= now()) return say(event, "This auction has ended.");
        const int step = std::atoi(clicked.c_str() + 4);
        if (step != 0 && step != 1 && step != 10 && step != 100) return;
        if ((step == 0) != (a->bid == 0)) return show(event, *w, x, y); // @note the price moved meanwhile
        const long long amount = a->bid == 0 ? a->price : a->bid + step;
        if (a->top == p->growid) return say(event, "You already have the highest bid!");
        if (!take_locks(event, amount)) return say(event, std::format("You need `2{} World Locks`` (in World, Diamond or Blue Gem Locks) to bid.", amount));
        if (a->bid > 0) deliver_locks(a->top, a->bid, std::format("Outbid in the auction in {}", w->name)); // @note the outbid player's locks come back
        a->top = p->growid;
        a->bid = amount;
        if (a->end_at - now() < LAST_MINUTE) a->end_at = now() + LAST_MINUTE;
        save(*a);
        p->persist();
        security_record(*event.peer, "AUCTION_BID", std::format("world={} item={} bid={}", w->name, a->item, amount), true);
        tell_world(w->name, std::format("`5[```w{}`` bids `2{} World Locks`` on `w{} {}``!`5]``", p->growid, amount, a->count, id_to_item(a->item).raw_name));
        return show(event, *w, x, y);
    }
}

void cmd_endauction(ENetEvent &event, const std::string_view)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->recent_worlds.back().empty()) return;
    load();
    auto it = std::ranges::find_if(running, [&](const auction &a) { return a.world == p->recent_worlds.back(); });
    if (it == running.end()) return on::ConsoleMessage(event.peer, "There is no auction running in this world.");
    security_record(*event.peer, "AUCTION_END_STAFF", std::format("world={} item={} bid={}", it->world, it->item, it->bid), true);
    settle(*it);
    on::ConsoleMessage(event.peer, "`2The auction was ended and settled.``");
}

void auction_tick()
{
    const long long t = now();
    if (t == last_tick) return;
    last_tick = t;
    load();
    std::vector<auction> due{};
    for (const auction &a : running) if (a.end_at <= t) due.push_back(a);
    for (const auction &a : due) settle(a);
}
