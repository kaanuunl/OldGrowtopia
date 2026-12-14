#include "pch.hpp"
#include "tools/purchase_fx.hpp"
#include "tools/security.hpp"
#include "store.hpp"
#include "onVariant/SetBux.hpp"
#include "database/shouhin.hpp"
#include "action/dialog_return/achievements.hpp"
#include "starter_pack.hpp"
#include "buy.hpp"
#include "automate/events.hpp"


namespace
{
    constexpr short GROW_VOUCHER = 10858;

    /* Products with the "once" flag the account already bought (peer.store_once, comma-separated button names) */
    bool bought_once(const ::peer &p, const std::string &btn)
    {
        for (const std::string &b : readch(p.store_once, ',')) if (b == btn) return true;
        return false;
    }
}

void action::buy(ENetEvent& event, const std::string& header, const std::string_view selection = "")
{
    ::hPipe hPipe{ header };

    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    int No = (pPeer->slot_size - 16) / 10 + 1; // @note number of upgrades | credits: https://growtopia.fandom.com/wiki/Backpack_Upgrade
    int backpack_cost = (100 * No * No - 200 * No + 200);

    auto growtoken = std::ranges::find(pPeer->slots, 1486, &::slot::id);
    const auto voucher_count = [&] {
        int n = 0;
        for (const ::slot &s : pPeer->slots) if (s.id == GROW_VOUCHER) n += s.count;
        return n;
    };

    const std::string item = hPipe["item"];
    if (item == "starter_farmer_pack") return starter_pack_buy(event); // @note new accounts' daily pack (action/starter_pack.cpp)

    /*
      A tab button (<name>_menu): the client sends the name without "_menu".
      The tabs are Growtopia's current ones (action/store.cpp store_tabs); the
      old names still arrive from the client's own links ("item|locks
      selection|upgrade_backpack" when the backpack is full, "item|token
      selection|megaphone"...), so a link to a product opens that product's tab.
    */
    static const std::unordered_map<std::string, int> TABS{
        { "main", 0 }, { "player", 1 }, { "locks", 2 }, { "activities", 3 }, { "creativity", 4 }, { "token", 5 }, { "voucher", 6 },
        { "itempack", 3 }, { "bigitems", 1 }, { "weather", 2 },
    };
    if (const auto t = TABS.find(item); t != TABS.end())
    {
        int tab = t->second;
        if (!selection.empty())
            for (const auto &[_tab, product] : shouhin_tachi)
                if (product.btn == selection) { tab = _tab; break; }
        if (tab == 0) return store_home(event, selection);

        std::string StoreRequest{};
        switch (tab)
        {
            case 1: StoreRequest = "set_description_text|`2Player Items!``  Select the item you'd like more info on, or BACK to go back.\n"; break;
            case 2: StoreRequest = "set_description_text|`2World Building!``  Select the item you'd like more info on, or BACK to go back.\n"; break;
            case 3: StoreRequest = "set_description_text|`2Activities!``  Select the item you'd like more info on, or BACK to go back.\n"; break;
            case 4: StoreRequest = "set_description_text|`2Creativity!``  Select the item you'd like more info on, or BACK to go back.\n"; break;
            case 5: StoreRequest = std::format(
                "set_description_text|`2Spend your Growtokens!`` (You have `5{}``) You earn Growtokens from Crazy Jim and Sales-Man. Select the item you'd like more info on, or BACK to go back.\n",
                (growtoken != pPeer->slots.end()) ? growtoken->count : 0); break;
            case 6: StoreRequest = std::format(
                "set_description_text|`2Spend your Grow Vouchers!`` (You have `5{}``) Select the item you'd like more info on, or BACK to go back.\n", voucher_count()); break;
        }
        StoreRequest += store_tabs(tab);
        for (const auto &[_tab, product] : shouhin_tachi)
        {
            if (_tab != tab) continue;
            if (product.btn == "upgrade_backpack" && No > 38) continue; // @note hide upgrade_backpack in store if maxed out
            if (product.event >= 0 && !event_on((game_event)product.event)) continue; // @note an event pack only while its event runs
            StoreRequest += store_button(product, backpack_cost);
        }
        if (!selection.empty()) StoreRequest.append(std::format("select_item|{}\n", selection));

        on::SetVouchers(*event.peer); // @note the store header's Grow Voucher card
        send_varlist(event.peer, { "OnStoreRequest", StoreRequest });
        return;
    }
    for (auto &&[_tab, shouhin] : shouhin_tachi)
    {
        if (item != shouhin.btn) continue;

        /*
          STORE PURCHASE.

          The previous version called `shouhin.items.clear()` at the end of every
          purchase - on the SHARED product list. After the server started, the first
          buyer of a product got the item, and EVERYONE after that paid gems and got
          nothing. Random packs were also being added to that list.
          Also: if the backpack was full the item silently vanished, the Growtoken
          balance was deducted through an invalid iterator, and the upper limit for
          backpack upgrades was enforced only by hiding it in the list.

          Now: the items to give are in a LOCAL list; first the room check, then the
          payment, and the delivery last.
        */
        const bool growtoken_tab = shouhin.currency == ::currency::GROWTOKENS;
        const bool voucher_item = shouhin.currency == ::currency::VOUCHERS;
        const bool backpack = (shouhin.btn == "upgrade_backpack");
        if (backpack && pPeer->slot_size >= 396) return;
        const int cost = backpack ? backpack_cost : shouhin.cost;
        const int growtoken_cost = std::abs(shouhin.cost);
        const int growtokens = (growtoken != pPeer->slots.end()) ? growtoken->count : 0;
        const int vouchers = voucher_count();

        /* An event pack is sold only while its event runs (a store page left open past its end) */
        if (shouhin.event >= 0 && !event_on((game_event)shouhin.event))
        {
            send_varlist(event.peer, { "OnStorePurchaseResult", std::format("`0{}`` is only sold during `w{}``! It comes back on `w{}``. You have not been charged.",
                shouhin.name, event_name((game_event)shouhin.event), event_dates((game_event)shouhin.event)) });
            return;
        }
        if (shouhin.soon)
        {
            send_varlist(event.peer, { "OnStorePurchaseResult", std::format("`0{}`` is coming to OldGrowtopia soon! You have not been charged.", shouhin.name) });
            return;
        }
        /* "This pack can only be purchased once" (Pet Battle Pack) */
        if (shouhin.once && bought_once(*pPeer, shouhin.btn))
        {
            send_varlist(event.peer, { "OnStorePurchaseResult", std::format("You already bought `0{}``. This pack can only be purchased once.", shouhin.name) });
            return;
        }
        if (voucher_item ? (vouchers < cost) : growtoken_tab ? (growtokens < growtoken_cost) : (pPeer->gems < cost))
        {
            send_varlist(event.peer, { "OnStorePurchaseResult",
                voucher_item ? std::format("You can't afford `0{}``!  You're `${}`` `2Grow Vouchers`` short.", shouhin.name, cost - vouchers) :
                !growtoken_tab ?
                std::format("You can't afford `0{}``!  You're `${}`` Gems short.", shouhin.name, cost - pPeer->gems) :
                std::format("You can't afford `0{}``!  You're `${}`` `2Growtokens`` short.", shouhin.name, growtoken_cost - growtokens)
            });
            return;
        }

        std::vector<std::pair<short, short>> give = shouhin.items; // @note COPY - the store list does not change
        for (const ::random_pick &pick : shouhin.picks) // @note ?k[*c]:pool - a random mask, 20 random paint buckets...
            for (int i = 0; i < pick.picks; ++i) give.emplace_back(pick.pool[rand() % pick.pool.size()], pick.each);
        const auto random_pick = [&give](const std::vector<short> &pool, int n) {
            if (pool.empty()) return; // @note rand() % 0 on an empty pool would crash the server
            for (int i = 0; i < n; ++i) give.emplace_back(pool[rand() % pool.size()], 1);
        };
        if (shouhin.btn == "basic_splice") // @note source: https://growtopia.fandom.com/wiki/Basic_Splicing_Kit
        {
            give.emplace_back(11, 10);
            random_pick({3567, 2793, 57, 13, 17, 21, 101, 381, 1139}, 10);
        }
        else if (shouhin.btn == "rare_seed") // @note source: https://growtopia.fandom.com/wiki/Rare_Seed_Pack
        {
            std::vector<short> pool{};
            for (const ::item &it : items) if (it.type == type::SEED && it.rarity >= 13 && it.rarity <= 60) pool.emplace_back(it.id);
            random_pick(pool, 5);
        }
        else if (shouhin.btn == "clothes_pack") // @note source: https://growtopia.fandom.com/wiki/Clothes_Pack
        {
            std::vector<short> pool{};
            for (const ::item &it : items) if (it.type == type::CLOTHING && it.rarity <= 10) pool.emplace_back(it.id);
            random_pick(pool, 3);
        }
        else if (shouhin.btn == "rare_clothes_pack") // @note source: https://growtopia.fandom.com/wiki/Rare_Clothes_Pack
        {
            std::vector<short> pool{};
            for (const ::item &it : items) if (it.type == type::CLOTHING && it.rarity >= 11 && it.rarity <= 60) pool.emplace_back(it.id);
            random_pick(pool, 3);
        }

        /* The same item picked twice is one line (20 random paint buckets: a few colours, many of each) */
        {
            std::vector<std::pair<short, short>> merged{};
            for (const auto &[id, count] : give)
            {
                auto it = std::ranges::find(merged, id, &std::pair<short, short>::first);
                if (it == merged.end() || id == 9412) merged.emplace_back(id, count);
                else it->second = (short)(it->second + count);
            }
            give = std::move(merged);
        }

        /* Room check: new slot count and the 200 limit - BEFORE the payment is taken */
        {
            std::unordered_map<short, int> after{};
            for (const ::slot &s : pPeer->slots) after[s.id] = s.count;
            int new_slots = 0;
            for (const auto &[id, count] : give)
            {
                if (id == 9412) continue; // @note backpack upgrade: not an item
                if (!after.contains(id)) ++new_slots;
                after[id] += count;
            }
            const bool no_room = (int)pPeer->slots.size() + new_slots > pPeer->slot_size;
            const bool over_cap = std::ranges::any_of(after, [](const auto &e) { return e.second > 200; });
            if (no_room || over_cap)
            {
                send_varlist(event.peer, { "OnStorePurchaseResult",
                    std::format("You don't have enough room in your backpack for `0{}``!", shouhin.name) });
                backpack_full(event, 0, "Make room before buying this pack. You have not been charged.");
                return;
            }
        }

        const auto before_slots = pPeer->slots;
        const auto before_clothing = pPeer->clothing;
        const int before_gems = pPeer->gems, before_capacity = pPeer->slot_size;
        const std::string before_once = pPeer->store_once;
        db_transaction tx;
        if (!tx) return;
        /* Payment and delivery persist atomically before visual confirmation. */
        if (growtoken_tab) pPeer->emplace(::slot(1486, (short)-growtoken_cost));
        else if (voucher_item) pPeer->emplace(::slot(GROW_VOUCHER, (short)-cost));
        else
        {
            pPeer->gems -= cost;
            bump_stat(*event.peer, stat::SPENT_GEMS, cost); // @note Big Spender, Ol' Moneybags...
        }

        /* Then delivery */
        std::string received{};
        for (const auto &[id, count] : give)
        {
            if (id == 9412) // @note 9412 is the id for increase backpack sprite, but peer wont actually be given that item.
            {
                pPeer->slot_size = std::min(396, pPeer->slot_size + 10);
            }
            else pPeer->emplace(::slot(id, count));
            received.append(id == 9412 ? std::format("{}, ", id_to_item(id).raw_name) : std::format("{} {}, ", count, id_to_item(id).raw_name));
        }
        if (received.ends_with(", ")) received.resize(received.size() - 2);
        if (shouhin.once) pPeer->store_once += (pPeer->store_once.empty() ? "" : ",") + shouhin.btn;

        pPeer->persist();
        if (!tx.commit())
        {
            pPeer->slots = before_slots; pPeer->clothing = before_clothing;
            pPeer->gems = before_gems; pPeer->slot_size = before_capacity; pPeer->store_once = before_once;
            send_varlist(event.peer, {"OnStorePurchaseResult", "The purchase could not be saved. You were not charged."});
            return;
        }
        on::SetBux(event);
        if (voucher_item) on::SetVouchers(*event.peer); // @note the store header's Grow Voucher card
        send_inventory_state(event);
        for (const auto &[id, count] : give) purchase_effect(*event.peer, id, count);
        security_record(*event.peer, "STORE_PURCHASE", std::format("product={} cost={} currency={} backpack_capacity={}", shouhin.btn, cost,
            growtoken_tab ? "growtoken" : voucher_item ? "voucher" : "gems", pPeer->slot_size), true);
        if (voucher_item)
        {
            send_varlist(event.peer, { "OnStorePurchaseResult", std::format(
                "You've purchased `0{}`` for `${}`` `2Grow Vouchers``.\nYou have `${}`` `2Grow Vouchers`` left.\n\n`5Received: ```0{}``",
                shouhin.name, cost, vouchers - cost, received) });
            break;
        }
        send_varlist(event.peer, { "OnStorePurchaseResult", !growtoken_tab ?
            std::format(
                "You've purchased `0{}`` for `${}`` Gems.\nYou have `${}`` Gems left.\n\n`5Received: ```0{}``",
                shouhin.name, cost, pPeer->gems, received) :
            std::format(
                "You've purchased `0{}`` for `${}`` `2Growtokens``.\nYou have `${}`` `2Growtokens`` left.\n\n`5Received: ```0{}``",
                shouhin.name, growtoken_cost, growtokens - growtoken_cost, received)
        });
        if (backpack) action::buy(event, "item|locks", "upgrade_backpack");
        break;
    }
}
