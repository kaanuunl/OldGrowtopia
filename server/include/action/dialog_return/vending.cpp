#include "pch.hpp"
#include "tools/market_price.hpp"
#include "tools/anticheat.hpp"
#include "tools/create_dialog.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"

#include "vending.hpp"

/*
  VENDING MACHINE, DIGIVEND MACHINE, VENDING HUB (Growtopia).

  Vending Machine (2978) / DigiVend Machine (9268):
    - whoever may edit the world (owner, access list, staff) puts a TRADEABLE
      item in ("Put an item in" - the whole backpack stack goes in), sets the
      price either as World Locks per item or as items per World Lock (a price
      of 0 takes the machine off sale), adds stock, empties the machine and
      collects the World Locks it earned
    - everyone else buys with the World Locks in their backpack: amount, then a
      "Purchase Confirmation" (you'll give / you'll get)
    - a Vending Machine upgrades to a DigiVend for 4,000 Gems
    - a machine with stock or earnings cannot be broken (tile_change)
  Vending Hub - Checkout Counter (9270), in a World-Locked world: lists every
  DigiVend in its row or column (the owner picks which) and sells from them.

  The tile data (world.cpp, extra 0x18) carries the item and the price -
  negative = items per World Lock - so the client draws the machine.
  Every action is re-checked here: coordinates, machine type, permission,
  stock, price, balance and backpack room. The windows are only requests.
*/

namespace
{
    constexpr short WORLD_LOCK = 242, VENDING = 2978, DIGIVEND = 9268, HUB = 9270;
    constexpr int MAX_PRICE = 1'000'000;   // @note World Locks per item
    constexpr int MAX_PER_LOCK = 200;      // @note items per World Lock
    constexpr int MAX_STOCK = 20'000;
    constexpr int DIGIVEND_UPGRADE = 4'000; // @note Gems

    ::vending *machine_at(::world &world, const ::pos &at)
    {
        auto it = std::ranges::find(world.vendings, at, &::vending::pos);
        return it != world.vendings.end() ? &*it : nullptr;
    }

    void refresh(ENetEvent &event, ::world &world, const ::pos &at)
    {
        ::block &block = world.blocks[cord(at.x, at.y)];
        send_tile_update(event, ::gamePacket{.id = block.fg, .punch = at}, block, world);
    }

    void tell(ENetEvent &event, const std::string &text)
    {
        send_varlist(event.peer, { "OnTalkBubble", static_cast<::peer*>(event.peer->data)->netid, text, 0u, 1u });
    }

    std::string plural(int n, const std::string &word) { return std::format("{} {}{}", n, word, n == 1 ? "" : "s"); }

    /* "3 World Locks per item" / "200 per World Lock" */
    std::string price_text(int price)
    {
        if (price > 0) return std::format("`${}`` per item", plural(price, "World Lock"));
        if (price < 0) return std::format("`${}`` per World Lock", -price);
        return "`4not for sale``";
    }

    std::string machine_name(short fg) { return fg == DIGIVEND ? "DigiVend Machine" : "Vending Machine"; }

    /* World Locks for `count` items; for items-per-lock machines `count` must be whole lots */
    long long cost_of(const ::vending &m, int count)
    {
        if (m.price > 0) return (long long)count * m.price;
        if (m.price < 0) return (count % -m.price == 0) ? count / -m.price : -1;
        return -1;
    }
}

/*
  PAYING WITH ANY LOCK (Growtopia).

  A purchase used to take World Locks only: a stack holds 200, so nothing over
  200 World Locks could be bought, and Diamond Locks / Blue Gem Locks were no
  use. Now the price is paid from all three - World Locks first, then a Diamond
  Lock (100) or a Blue Gem Lock (10,000) is broken and the change comes back -
  and the takings are collected in the largest locks that fit.
*/
namespace
{
    constexpr short DIAMOND_LOCK = 1796, BLUE_GEM_LOCK = 7188;
    struct lock_purse { long long wl{}, dl{}, bgl{}; };

    lock_purse purse_of(const ::peer &p) { return { inventory_count(p, WORLD_LOCK), inventory_count(p, DIAMOND_LOCK), inventory_count(p, BLUE_GEM_LOCK) }; }
    long long wealth(const lock_purse &l) { return l.wl + 100 * l.dl + 10000 * l.bgl; }

    /* The purse after paying `cost` World Locks (stacks kept within 200), or nothing if it can't be paid */
    std::optional<lock_purse> after_paying(const ::peer &p, long long cost)
    {
        lock_purse l = purse_of(p);
        if (cost < 0 || wealth(l) < cost) return std::nullopt;
        long long need = cost;
        const long long wl = std::min(l.wl, need); l.wl -= wl; need -= wl;
        if (need > 0) { const long long dl = std::min(l.dl, (need + 99) / 100); l.dl -= dl; need -= dl * 100; }
        if (need > 0) { const long long bgl = (need + 9999) / 10000; l.bgl -= bgl; need -= bgl * 10000; }
        const long long change = -need; // @note what a broken lock gives back
        l.dl += change / 100; l.wl += change % 100;
        while (l.wl > 200) { l.wl -= 100; ++l.dl; }
        while (l.dl > 200) { l.dl -= 100; ++l.bgl; }
        if (l.bgl > 200 || l.bgl < 0) return std::nullopt;
        return l;
    }

    /* Backpack slots after the purse changes (and `item` arrives, if given) */
    int slots_after(const ::peer &p, const lock_purse &after, short item)
    {
        int slots = (int)p.slots.size();
        const auto have = [&](short id) { return std::ranges::find(p.slots, id, &::slot::id) != p.slots.end(); };
        for (const auto &[id, count] : { std::pair{WORLD_LOCK, after.wl}, std::pair{DIAMOND_LOCK, after.dl}, std::pair{BLUE_GEM_LOCK, after.bgl} })
        {
            if (have(id) && count == 0) --slots;
            if (!have(id) && count > 0) ++slots;
        }
        if (item != 0 && !have(item)) ++slots;
        return slots;
    }

    void pay(ENetEvent &event, const lock_purse &after)
    {
        const lock_purse before = purse_of(*static_cast<::peer*>(event.peer->data));
        for (const auto &[id, from, to] : { std::tuple{WORLD_LOCK, before.wl, after.wl}, std::tuple{DIAMOND_LOCK, before.dl, after.dl}, std::tuple{BLUE_GEM_LOCK, before.bgl, after.bgl} })
            if (to != from) modify_item_inventory(event, ::slot(id, (short)(to - from)));
    }

    /* Takings into the backpack, largest locks first; returns the World Locks moved */
    long long collect_locks(ENetEvent &event, long long earned)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        long long moved = 0;
        for (const auto &[id, value] : { std::pair{BLUE_GEM_LOCK, 10000LL}, std::pair{DIAMOND_LOCK, 100LL}, std::pair{WORLD_LOCK, 1LL} })
        {
            const long long units = std::min<long long>((earned - moved) / value, inventory_room(*p, id));
            if (units <= 0) continue;
            modify_item_inventory(event, ::slot(id, (short)units));
            moved += units * value;
        }
        return moved;
    }

    std::string locks_text(long long wl)
    {
        if (wl >= 10000 && wl % 100 == 0) return std::format("{} World Locks (`${}`` Blue Gem, `${}`` Diamond)", wl, wl / 10000, wl % 10000 / 100);
        if (wl >= 100) return std::format("{} World Locks (`${}`` Diamond Lock{}, `${}`` World Lock{})", wl, wl / 100, wl / 100 == 1 ? "" : "s", wl % 100, wl % 100 == 1 ? "" : "s");
        return plural((int)wl, "World Lock");
    }
}

int inventory_count(const ::peer &p, short id)
{
    auto it = std::ranges::find(p.slots, id, &::slot::id);
    return it != p.slots.end() ? std::max<int>(0, it->count) : 0;
}

int inventory_room(const ::peer &p, short id)
{
    auto it = std::ranges::find(p.slots, id, &::slot::id);
    if (it != p.slots.end()) return std::max(0, 200 - (int)it->count);
    return ((int)p.slots.size() < p.slot_size) ? 200 : 0;
}

void show_vending(ENetEvent& event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const ::block &block = world.blocks[cord(at.x, at.y)];
    const ::vending *machine = machine_at(world, at);
    const bool editor = can_manage_vending(world, machine, *pPeer);
    const bool stocked = machine && machine->item != 0 && machine->stock > 0 && (machine->price >= 0 || machine->stock >= -machine->price);

    ::create_dialog dialog{};
    dialog.set_default_color("`o")
        .add_label_with_icon("big", std::format("`w{}``", machine_name(block.fg)), block.fg)
        .add_spacer("small")
        .embed_data("tilex", (int)at.x)
        .embed_data("tiley", (int)at.y);

    if (editor)
    {
        if (!machine || machine->item == 0)
        {
            dialog.add_textbox("This machine is empty.")
                .add_item_picker("stockitem", "`wPut an item in``", "Choose an item to put in the machine!");
        }
        else
        {
            const ::item &goods = id_to_item(machine->item);
            dialog.add_label_with_icon("small", std::format("The machine contains a total of {} `2{}``.", machine->stock, goods.raw_name), machine->item);
            if (inventory_count(*pPeer, machine->item) > 0)
                dialog.add_button("addstock", std::format("`wAdd {} from your backpack``", inventory_count(*pPeer, machine->item)));
            if (machine->stock > 0)
                dialog.add_button("pullstock", "`wEmpty the machine``");
            dialog.add_spacer("small")
                .add_smalltext("Setting a price of `$0`` takes the machine off sale.")
                .add_text_input("setprice", "Price:", std::to_string(std::abs(machine->price)), 7)
                .add_raw(std::format("add_checkbox|chk_peritem|World Locks per Item|{}\nadd_checkbox|chk_perlock|Items per World Lock|{}\n",
                    machine->price >= 0 ? 1 : 0, machine->price < 0 ? 1 : 0));
            if (block.fg == DIGIVEND && machine->price != 0) // @note connected to the multiversal economy
                dialog.add_smalltext(market::price_check(machine->item, machine->price));
        }
        if (machine && machine->earned > 0)
            dialog.add_spacer("small")
                .add_textbox(std::format("You have earned `${}``.", plural(machine->earned, "World Lock")))
                .add_button("collect", "`wCollect World Locks``");
        if (block.fg == VENDING)
            dialog.add_spacer("small")
                .add_button("upgradedigital", std::format("`wUpgrade to a DigiVend Machine`` ({} Gems)", DIGIVEND_UPGRADE));
        dialog.add_spacer("small");
        return send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("vending", "Close", (machine && machine->item) ? "Update" : "") });
    }

    if (!stocked || machine->price == 0)
    {
        dialog.add_textbox(stocked ? "This machine is not selling right now."
                         : machine && machine->item != 0 ? std::format("`4OUT OF STOCK`` - this machine has no more `2{}``.", id_to_item(machine->item).raw_name)
                         : std::string{"`4OUT OF ORDER`` - this machine is empty."});
        return send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("vending", "Close", "") });
    }

    const ::item &goods = id_to_item(machine->item);
    dialog.add_label_with_icon("small", std::format("The machine contains a total of {} `2{}``.", machine->stock, goods.raw_name), machine->item)
        .add_textbox(machine->price > 0
            ? std::format("The cost is {}.", price_text(machine->price))
            : std::format("You will get `${}`` for 1 World Lock.", plural(-machine->price, goods.raw_name)));
    if (block.fg == DIGIVEND) dialog.add_smalltext(market::price_check(machine->item, machine->price));
    dialog.add_text_input("buycount", machine->price > 0 ? "How many would you like to buy?" : "How many items? (whole lots)",
            std::to_string(machine->price > 0 ? 1 : -machine->price), 5)
        .add_textbox(std::format("You have `${}``.", plural(inventory_count(*pPeer, WORLD_LOCK), "World Lock")))
        .embed_data("expectprice", machine->price)
        .embed_data("expectitem", (int)machine->item);
    send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("vending", "Cancel", "Buy") });
}

namespace
{
    /* Step 2 of a purchase: you'll give / you'll get */
    void confirm_purchase(ENetEvent &event, ::world &world, const ::pos &at, const ::vending &m, int count)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        const long long cost = cost_of(m, count);
        if (cost <= 0) return tell(event, std::format("`wThis machine sells {} per World Lock - buy whole lots.``", -m.price));
        if (count > m.stock) return tell(event, std::format("`wThe machine only has {} left.``", m.stock));
        const auto after = after_paying(*pPeer, cost);
        if (!after) return tell(event, std::format("`wYou can't afford that! You need `4{}``.``", locks_text(cost)));
        if (inventory_room(*pPeer, m.item) < count || slots_after(*pPeer, *after, m.item) > pPeer->slot_size) return backpack_full(event, m.item);

        const ::item &goods = id_to_item(m.item);
        ::create_dialog dialog{};
        dialog.set_default_color("`o")
            .add_label_with_icon("big", "`wPurchase Confirmation``", world.blocks[cord(at.x, at.y)].fg)
            .add_spacer("small")
            .add_textbox("`4You'll give:``")
            .add_label_with_icon("small", std::format("(`w{}``) World Locks", cost), cost >= 10000 ? BLUE_GEM_LOCK : cost >= 100 ? DIAMOND_LOCK : WORLD_LOCK)
            .add_spacer("small")
            .add_textbox("`2You'll get:``")
            .add_label_with_icon("small", std::format("(`w{}``) {}", count, goods.raw_name), m.item)
            .add_spacer("small")
            .add_textbox("Are you sure you want to make this purchase?")
            .embed_data("tilex", (int)at.x)
            .embed_data("tiley", (int)at.y)
            .embed_data("buycount", count)
            .embed_data("expectprice", m.price)
            .embed_data("expectitem", (int)m.item);
        send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("vending_confirm", "Cancel", "OK") });
    }
}

void vending_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    const int x = atoi(hPipe["tilex"].c_str());
    const int y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    const ::pos at{x, y};

    ::block &block = world->blocks[cord(x, y)];
    if (id_to_item(block.fg).type != type::VENDING_MACHINE) return;

    ::vending *machine = machine_at(*world, at);
    const bool editor = can_manage_vending(*world, machine, *pPeer);
    const std::string clicked = hPipe["buttonClicked"];

    /* --- Owner: put an item in --- */
    if (editor && !hPipe["stockitem"].empty() && (!machine || machine->item == 0))
    {
        const short id = (short)atoi(hPipe["stockitem"].c_str());
        const ::item &goods = id_to_item(id);
        const int have = inventory_count(*pPeer, id);
        if (id <= 0) return;
        if (have <= 0) return anticheat::not_owned(*event.peer, id, "stock a vending machine");
        if ((goods.cat & CAT_UNTRADEABLE) || id == WORLD_LOCK || goods.type == type::FIST || goods.type == type::WRENCH ||
            goods.type == type::LOCK)
            return tell(event, "`wYou can't sell that.``");

        if (!machine) machine = &world->vendings.emplace_back(::vending{ .pos = at });
        const int moved = std::min(have, MAX_STOCK);
        modify_item_inventory(event, ::slot(id, (short)-moved));
        machine->item = id;
        machine->stock = moved;
        machine->owner = pPeer->user_id; // @note whoever puts in the stock becomes the machine's owner
        if (machine->price == 0) machine->price = 1;
        refresh(event, *world, at);
        return show_vending(event, *world, at);
    }

    if (editor && clicked == "upgradedigital" && block.fg == VENDING)
    {
        if (pPeer->gems < DIGIVEND_UPGRADE) return tell(event, std::format("`wYou need {} Gems to upgrade.``", DIGIVEND_UPGRADE));
        pPeer->gems -= DIGIVEND_UPGRADE;
        on::SetBux(event);
        block.fg = DIGIVEND; // @note stock, price and earnings stay (same position)
        refresh(event, *world, at);
        on::ConsoleMessage(event.peer, std::format("`wYour Vending Machine is now a `2DigiVend Machine``! (-{} Gems)``", DIGIVEND_UPGRADE));
        return show_vending(event, *world, at);
    }

    if (!machine) return;

    if (editor)
    {
        if (clicked == "addstock" && machine->item != 0)
        {
            const int have = inventory_count(*pPeer, machine->item);
            const int moved = std::min(have, MAX_STOCK - machine->stock);
            if (moved <= 0) return;
            modify_item_inventory(event, ::slot(machine->item, (short)-moved));
            machine->stock += moved;
            refresh(event, *world, at);
            return show_vending(event, *world, at);
        }
        if ((clicked == "pullstock" || clicked == "withdraw") && machine->item != 0)
        {
            if (machine->stock <= 0) return tell(event, "`wThe machine is empty.``");
            const int moved = std::min(machine->stock, inventory_room(*pPeer, machine->item));
            if (moved <= 0) return backpack_full(event, machine->item);
            modify_item_inventory(event, ::slot(machine->item, (short)moved));
            machine->stock -= moved;
            if (machine->stock == 0)
            {
                machine->item = 0; // @note so another item can be put into an empty machine
                if (machine->earned == 0) machine->owner = 0; // @note completely emptied: no owner
            }
            refresh(event, *world, at);
            if (machine->stock > 0) backpack_full(event, machine->item, "The remaining stock stays in the machine.");
            return show_vending(event, *world, at);
        }
        if (clicked == "collect" && machine->earned > 0)
        {
            const long long moved = collect_locks(event, machine->earned);
            if (moved <= 0) return backpack_full(event, WORLD_LOCK);
            machine->earned -= (int)moved;
            on::ConsoleMessage(event.peer, std::format("`wCollected `2{}`` from the machine.``", locks_text(moved)));
            if (machine->earned > 0) backpack_full(event, WORLD_LOCK, "The remaining World Locks stay in the machine.");
            refresh(event, *world, at); // @note the lock on the machine goes out when it is empty
            return show_vending(event, *world, at);
        }
        /* Update: the price and its mode (World Locks per item / items per World Lock) */
        if ((clicked.empty() || clicked == "updateprice" || clicked == "Update") && !hPipe["setprice"].empty() && machine->item != 0)
        {
            const int amount = atoi(hPipe["setprice"].c_str());
            const bool per_lock = hPipe["chk_perlock"] == "1" && hPipe["chk_peritem"] != "1";
            if (amount < 0 || amount > (per_lock ? MAX_PER_LOCK : MAX_PRICE))
                return tell(event, per_lock ? std::format("`wYou can sell 1 - {} items per World Lock.``", MAX_PER_LOCK)
                                            : std::format("`wPrice must be 0 - {} World Locks.``", MAX_PRICE));
            machine->price = per_lock ? -amount : amount;
            refresh(event, *world, at);
            return tell(event, amount == 0 ? std::string{"`wThe machine is off sale.``"}
                                           : std::format("`wPrice set to {}.``", price_text(machine->price)));
        }
        return;
    }

    /* --- Buyer: amount -> confirmation --- */
    if ((clicked.empty() || clicked == "buy" || clicked == "Buy") && machine->item != 0 && machine->stock > 0 && machine->price != 0)
    {
        /* The machine changed while the window was open: show it again instead of buying something else */
        if (atoi(hPipe["expectprice"].c_str()) != machine->price || atoi(hPipe["expectitem"].c_str()) != machine->item)
            return show_vending(event, *world, at);
        const int count = std::clamp(atoi(hPipe["buycount"].c_str()), 1, 200);
        confirm_purchase(event, *world, at, *machine, count);
    }
}

void vending_confirm_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    const ::pos at{x, y};
    if (id_to_item(world->blocks[cord(x, y)].fg).type != type::VENDING_MACHINE) return;
    ::vending *machine = machine_at(*world, at);
    if (!machine || machine->item == 0 || machine->price == 0) return;
    if (atoi(hPipe["expectprice"].c_str()) != machine->price || atoi(hPipe["expectitem"].c_str()) != machine->item)
        return tell(event, "`wThe machine changed - check the new price.``");

    const int count = std::clamp(atoi(hPipe["buycount"].c_str()), 1, 200);
    const long long cost = cost_of(*machine, count);
    if (cost <= 0 || count > machine->stock) return tell(event, "`wThat many are not available.``");
    const auto after = after_paying(*pPeer, cost);
    if (!after) return tell(event, std::format("`wYou can't afford that! You need `4{}``.``", locks_text(cost)));
    if (inventory_room(*pPeer, machine->item) < count || slots_after(*pPeer, *after, machine->item) > pPeer->slot_size) return backpack_full(event, machine->item);
    if ((long long)machine->earned + cost > std::numeric_limits<int>::max()) return tell(event, "`wThis machine is full. Ask the owner to collect.``");

    pay(event, *after);
    modify_item_inventory(event, ::slot(machine->item, (short)count));
    machine->stock -= count;
    machine->earned += (int)cost;
    market::record_sale(machine->item, count, cost, "vend");

    const std::string name = id_to_item(machine->item).raw_name;
    on::ConsoleMessage(event.peer, std::format("`wYou bought `2{} {}`` for `2{}``.``", count, name, locks_text(cost)));
    refresh(event, *world, at);
}

/* ------------------------------ Vending Hub ------------------------------ */

namespace
{
    ::hub_setting &hub_at(::world &world, const ::pos &at)
    {
        auto it = std::ranges::find(world.hubs, at, &::hub_setting::pos);
        if (it != world.hubs.end()) return *it;
        ::hub_setting fresh{ .pos = at };
        return world.hubs.emplace_back(fresh);
    }

    /* DigiVends with stock on the hub's row (or column), nearest first */
    std::vector<::vending*> hub_machines(::world &world, const ::pos &at, bool column, const std::string &search)
    {
        std::string needle = search;
        std::ranges::transform(needle, needle.begin(), ::tolower);
        std::vector<::vending*> out{};
        for (::vending &v : world.vendings)
        {
            if (world.blocks[cord(v.pos.x, v.pos.y)].fg != DIGIVEND || v.item == 0 || v.stock <= 0 || v.price == 0) continue;
            if (column ? v.pos.x != at.x : v.pos.y != at.y) continue;
            if (!needle.empty())
            {
                std::string name = id_to_item(v.item).raw_name;
                std::ranges::transform(name, name.begin(), ::tolower);
                if (name.find(needle) == std::string::npos) continue;
            }
            out.push_back(&v);
        }
        std::ranges::sort(out, [&](const ::vending *a, const ::vending *b) {
            return std::abs(a->pos.x - at.x) + std::abs(a->pos.y - at.y) < std::abs(b->pos.x - at.x) + std::abs(b->pos.y - at.y);
        });
        if (out.size() > 60) out.resize(60);
        return out;
    }
}

bool show_vending_hub(ENetEvent &event, ::world &world, const ::pos &at, const std::string &search)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::create_dialog dialog{};
    dialog.set_default_color("`o")
        .add_label_with_icon("big", "`wVending Hub - Checkout Counter``", HUB)
        .add_spacer("small");
    if (!world.owner)
    {
        dialog.add_textbox("The Vending Hub only works in a World-Locked world.");
        send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("vending_hub", "Close", "") });
        return true;
    }

    const ::hub_setting &hub = hub_at(world, at);
    const bool owner = is_world_owner(world, *pPeer) || has_world_access(world, *pPeer);
    if (owner)
        dialog.add_raw(std::format("add_checkbox|chk_column|Collect the DigiVends in my column (instead of my row)|{}\n", hub.column ? 1 : 0));
    dialog.add_text_input("search", "Search:", search, 24)
        .add_button("dosearch", "`wSearch``")
        .add_spacer("small");

    const auto machines = hub_machines(world, at, hub.column, search);
    if (machines.empty())
        dialog.add_textbox(std::format("No DigiVend Machines with stock in this {}.", hub.column ? "column" : "row"));
    for (const ::vending *v : machines)
    {
        const ::item &goods = id_to_item(v->item);
        dialog.add_label_with_icon("small", std::format("`w{}`` - {} `o({} left)``", goods.raw_name, price_text(v->price), v->stock), v->item)
            .add_button(std::format("vend_{}_{}", v->pos.x, v->pos.y), "`wBuy``");
    }
    dialog.add_spacer("small")
        .embed_data("tilex", (int)at.x)
        .embed_data("tiley", (int)at.y);
    send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("vending_hub", "Close", owner ? "Save" : "") });
    return true;
}

void vending_hub_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end() || !world->owner) return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || world->blocks[cord(x, y)].fg != HUB) return;
    const ::pos at{x, y};
    const std::string clicked = hPipe["buttonClicked"];

    if (clicked.starts_with("vend_"))
    {
        int vx = -1, vy = -1;
        if (std::sscanf(clicked.c_str(), "vend_%d_%d", &vx, &vy) != 2 || !in_world(vx, vy)) return;
        /* Only a DigiVend of this hub's line can be reached from here */
        const ::hub_setting &hub = hub_at(*world, at);
        if (world->blocks[cord(vx, vy)].fg != DIGIVEND || (hub.column ? vx != x : vy != y)) return;
        return show_vending(event, *world, ::pos{vx, vy});
    }
    if ((is_world_owner(*world, *pPeer) || has_world_access(*world, *pPeer)) && clicked != "dosearch")
        hub_at(*world, at).column = hPipe["chk_column"] == "1";
    show_vending_hub(event, *world, at, hPipe["search"].substr(0, 24));
}
