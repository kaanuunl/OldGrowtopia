#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "tools/string.hpp"
#include "tools/random.hpp"
#include "tools/purchase_fx.hpp"
#include "tools/security.hpp"
#include "onVariant/SetBux.hpp"
#include "action/dialog_return/achievements.hpp"
#include "starter_pack.hpp"

namespace
{
    constexpr long long SHOWN_FOR = 30ll * 86400; // @note "1 ay boyunca": the account's first 30 days
    constexpr long long EVERY = 86400;            // @note once every 24 hours
    constexpr int COST = 1;                       // @note 1 Gem: the client only buys a button with a gem cost

    /* In this order: what doesn't fit in the backpack (the last farmables first) goes on the floor. */
    constexpr std::pair<short, short> CONTENTS[]{
        {98, 1},     // Pickaxe
        {242, 10},   // World Lock
        {102, 200},  // Wooden Platform
        {2390, 1},   // Teeny Angel Wings
        /* The wiki's "Farmable" list (the items commonly farmed), 200 each */
        {340, 200},  // Chandelier
        {5666, 200}, // Laser Grid
        {4584, 200}, // Pepper Tree
        {526, 200},  // Pinball Bumper
        {3004, 200}, // Fish Tank
        {954, 200},  // Sugar Cane
        {3472, 200}, // Rice
        {454, 200},  // Venus Guytrap
        {596, 200},  // Treasure Chest
        {324, 200},  // High Tech Block
        {3838, 200}, // Sorcerer Stone
        {5990, 200}, // Magic Bell
    };

    long long now() { return (long long)std::time(nullptr); }

    long long wait_left(const ::peer &p) { return std::max(0ll, p.starter_pack_at + EVERY - now()); }

    std::string span(long long s)
    {
        const long long h = s / 3600, m = (s % 3600 + 59) / 60;
        if (h == 0) return std::format("{} minute{}", std::max(1ll, m), m == 1 ? "" : "s");
        return std::format("{}h {}m", h, m == 60 ? 59 : m);
    }

    ::world *world_of(const ::peer &p)
    {
        if (p.netid == 0 || p.recent_worlds.empty()) return nullptr;
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it != worlds.end() ? &*it : nullptr;
    }

    std::string contents_text()
    {
        return "200 each of 12 farmables (Chandelier, Laser Grid, Pepper Tree, Pinball Bumper and more), "
               "1 Pickaxe, 10 World Locks, 200 Wooden Platforms and 1 Teeny Angel Wings";
    }
}

bool starter_pack_shown(const ::peer &p)
{
    return p.created_at > 0 && now() - (long long)p.created_at < SHOWN_FOR;
}

/*
  The clock tag in the button's bottom-left corner (Growtopia's "15 Hours" on a
  limited item). add_button fields 18-21 (5.61 client, store button render
  ~0x1009fc43a): 18 an overlay texture, 19|20 its 256x160 frame (both >= 0),
  21 the text drawn on it ("disabledtext"). Frame 0|0 of
  gui_store_button_overlays11.rttex is the dark tag with the clock icon.
  (Field 22 is "disabledtime": a big text across the middle of the picture.)
  Here: the time until the pack can be bought again, "Ready!" when it can.
*/
static std::string clock_tag(long long left)
{
    if (left <= 0) return "Ready!";
    const long long hours = left / 3600;
    if (hours >= 1) return std::format("{} Hour{}", hours, hours == 1 ? "" : "s");
    const long long minutes = std::max(1ll, (left + 59) / 60);
    return std::format("{} Minute{}", minutes, minutes == 1 ? "" : "s");
}

std::string starter_pack_button(const ::peer &p)
{
    if (!starter_pack_shown(p)) return {};
    const long long left = wait_left(p);
    return std::format(
        "add_button|starter_farmer_pack|`oStarter Farmer Pack``|interface/large/store_buttons/store_buttons.rttex|"
        "`2You Get:`` {}.<CR><CR>`5Description:`` A head start for new farmers! It can be bought once every 24 hours during your first month.{}"
        "|1|2|{}|0|||-1|-1||-1|-1||1|interface/large/gui_store_button_overlays11.rttex|0|0|{}||0|0|CustomParams:|\n",
        contents_text(), left > 0 ? std::format("<CR><CR>`4Ready again in {}.``", span(left)) : std::string{"<CR><CR>`4Only once every 24 hours.``"}, COST, clock_tag(left));
}

void starter_pack_buy(ENetEvent &event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (!pPeer) return;
    const auto result = [&](const std::string &text) { send_varlist(event.peer, { "OnStorePurchaseResult", text }); };
    if (!starter_pack_shown(*pPeer))
        return result("`4The Starter Farmer Pack is only for accounts in their first month.``");
    if (const long long left = wait_left(*pPeer); left > 0)
        return result(std::format("You already bought the `0Starter Farmer Pack`` today. Come back in `w{}``.", span(left)));
    if (pPeer->gems < COST)
        return result(std::format("You can't afford `0Starter Farmer Pack``!  You're `${}`` Gems short.", COST - pPeer->gems));

    /* Into the backpack first; what doesn't fit is noted and put on the floor once the purchase is saved */
    const auto before_slots = pPeer->slots;
    const long long before_at = pPeer->starter_pack_at;
    const int before_gems = pPeer->gems;
    std::vector<std::pair<short, int>> spill{};
    for (const auto &[id, count] : CONTENTS)
        if (const u_short excess = pPeer->emplace(::slot(id, count)); excess > 0) spill.emplace_back(id, (int)excess);

    ::world *world = world_of(*pPeer);
    if (!spill.empty() && !world)
    {
        pPeer->slots = before_slots;
        return result("You don't have enough room in your backpack for `0Starter Farmer Pack``! Make room, or buy it inside a world - what doesn't fit is put down next to you. You have not been charged.");
    }

    const auto undo = [&] { pPeer->slots = before_slots; pPeer->starter_pack_at = before_at; pPeer->gems = before_gems; };
    pPeer->gems -= COST;
    pPeer->starter_pack_at = now();
    db_transaction tx;
    if (!tx) return undo();
    pPeer->persist();
    if (!tx.commit())
    {
        undo();
        return result("The purchase could not be saved. You were not charged.");
    }
    bump_stat(*event.peer, stat::SPENT_GEMS, COST);
    on::SetBux(event);
    send_inventory_state(event);

    int dropped = 0;
    if (!spill.empty() && world)
    {
        for (const auto &[id, count] : spill)
        {
            object_source = "starter farmer pack (backpack full)";
            add_object(event, ::slot(id, (short)count), ::pos{ pPeer->pos.x + (float)RandomRange(-24, 25), pPeer->pos.y }, *world);
            dropped += count;
        }
        world->save();
    }
    for (const auto &[id, count] : CONTENTS) purchase_effect(*event.peer, id, count);
    security_record(*event.peer, "STORE_PURCHASE", std::format("product=starter_farmer_pack cost={} currency=gems dropped={}", COST, dropped), true);

    std::string received{};
    for (const auto &[id, count] : CONTENTS) received += std::format("{}{} {}", received.empty() ? "" : ", ", count, id_to_item(id).raw_name);
    result(std::format("You've purchased `0Starter Farmer Pack`` for `${}`` Gems.\nYou have `${}`` Gems left.\n\n`5Received: ```0{}``{}",
        COST, pPeer->gems, received, dropped > 0 ? std::format("\n\n`4Your backpack was full:`` {} items were put down next to you.", dropped) : std::string{}));
    if (dropped > 0)
        on::ConsoleMessage(event.peer, std::format("`4Your backpack was full:`` {} item{} from the Starter Farmer Pack were put down next to you.", dropped, dropped == 1 ? "" : "s"));
}
