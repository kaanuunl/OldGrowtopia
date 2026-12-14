#include "pch.hpp"
#include "tools/anticheat.hpp"
#include "onVariant/SetClothing.hpp"
#include "commands/punch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "database/playmods.hpp"

#include "item_activate.hpp"

namespace
{
    /* Event currencies and their compressed form (worth 100) - double-tap to combine or break */
    struct event_pack { short small; short big; const char *many; const char *big_name; };
    constexpr event_pack EVENT_PACKS[]{
        { 4298, 4300, "Caducei", "Golden Caduceus" },
        { 4354, 4356, "Wolf Tickets", "Enchanted Wolf Ticket" },
        { 4450, 4452, "Zombie Brains", "Pile of Zombie Brains" },
        { 4612, 4614, "Mac n' Cheese Stars", "Plethora Of Mac n' Cheese Stars" },
        { 6418, 6734, "Buckazoids", "Mega Buckazoid" },
    };
}

/* Growtopia's mod message: "<text> (`$<mod name>`` mod added)" */
static std::string mod_message(const char *text, const char *label, bool added)
{
    return std::format("{}{}(`${}`` mod {})", text, *text ? " " : "", label, added ? "added" : "removed");
}

void item_activate(ENetEvent& event, ::gamePacket gamePacket)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    const ::item &item = id_to_item(gamePacket.id);
    if (item.cloth_type != clothing::NONE) 
    {
        // Only clothing in the backpack can be worn (taking it off is always allowed)
        float &worn = pPeer->clothing[item.cloth_type];
        const bool owned = std::ranges::find(pPeer->slots, (short)gamePacket.id, &::slot::id) != pPeer->slots.end();
        if (!owned && worn != gamePacket.id) return anticheat::not_owned(*event.peer, (short)gamePacket.id, "wear");

        float &current_cloth = pPeer->clothing[item.cloth_type]; // @note ID of the current clothing being changed

        const int before = (int)current_cloth;
        current_cloth = (current_cloth == gamePacket.id) ? 0 : gamePacket.id;
        const int after = (int)current_cloth;

        pPeer->update_effects();

        /*
          Mod messages (as in Growtopia): the mod of the old item in the same
          slot is removed first, then the mod of the new item is added.
        */
        if (before != after)
        {
            /* An item that gives several mods may have a single label on the wiki: the same label is written once */
            auto announce = [&](int id, bool added) {
                const playmod_item *mods[] = { double_jump_item(id), punch_damage_item(id), other_mod_item(id) };
                std::vector<std::string_view> said{};
                for (const playmod_item *mod : mods)
                {
                    if (!mod || std::ranges::find(said, std::string_view{mod->label}) != said.end()) continue;
                    said.emplace_back(mod->label);
                    on::ConsoleMessage(event.peer, mod_message(added ? mod->added : mod->removed, mod->label, added));
                }
            };
            announce(before, false);
            announce(after, true);
        }
        
        /* @note this is so we can add the latest punch effect (if any); a weapon in the hand keeps its own punch (peer::update_effects) */
        u_short punch_id = get_punch_id(static_cast<u_int>(current_cloth));
        if (punch_id != 0 && !pPeer->hand_owns_punch())
            pPeer->punch_effect = punch_id;

        send_varlist(event.peer, { "OnEquipNewItem", gamePacket.id }, pPeer->netid);
        on::SetClothing(*event.peer); // @todo
    }
    else 
    {
        const auto found = std::ranges::find(pPeer->slots, gamePacket.id, &::slot::id);
        if (found == pPeer->slots.end()) return anticheat::not_owned(*event.peer, (short)gamePacket.id, "use");
        /*
          A COPY is required: the `modify_item_inventory` below may add a new
          slot to the backpack and the vector gets reallocated; the old iterator
          becomes invalid and the ID of the item to be deleted would be read from
          garbage.
        */
        const ::slot snapshot = *found;
        const ::slot *item = &snapshot;
        
        if (item->id == 242 && item->count >= 100) 
        {
            const u_short nokori = modify_item_inventory(event, {1796, 1});
            if (nokori == 0) 
            {
                modify_item_inventory(event, {item->id, -100});
                const std::string compressed = "You compressed 100 `2World Locks`` into a `2Diamond Lock``!"; // @note Growtopia's wording: "World Locks"
                send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, compressed, 0u, 1u });
                on::ConsoleMessage(event.peer, compressed);
            }
            else backpack_full(event, 1796);
        }
        /* Diamond Locks never compress into a Blue Gem Lock here: the Sales-Man (Telephone 53785) sells it (Growtopia) */
        else if (item->id == 7188 && item->count >= 1)
        {
            /* Blue Gem Lock -> 100 Diamond Lock (if there is room in the backpack) */
            const u_short nokori = modify_item_inventory(event, {1796, 100});
            const short hyaku = 100 - nokori;
            if (hyaku == 100)
            {
                modify_item_inventory(event, {item->id, -1});
                const std::string shattered = "You shattered a `2Blue Gem Lock`` into 100 `2Diamond Locks``!";
                send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, shattered, 0u, 1u });
                on::ConsoleMessage(event.peer, shattered);
            }
            else
            {
                if (hyaku > 0) modify_item_inventory(event, ::slot(1796, -hyaku));
                backpack_full(event, 1796, "100 Diamond Locks must fit to shatter a Blue Gem Lock.");
            }
        }
        else if (item->id == 1796 && item->count >= 1)
        {
            const u_short nokori = modify_item_inventory(event, {242, 100});
            short hyaku = 100 - nokori;
            if (hyaku == 100) 
            {
                modify_item_inventory(event, {item->id, -1});
                const std::string shattered = "You shattered a `2Diamond Lock`` into 100 `2World Locks``!";
                send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, shattered, 0u, 1u });
                on::ConsoleMessage(event.peer, shattered);
            }
            else
            {
                if (hyaku > 0) modify_item_inventory(event, ::slot(242, -hyaku)); // @note return wls if can't hold 100
                backpack_full(event, 242, "100 World Locks must fit to shatter a Diamond Lock.");
            }
        }
        else if (auto pack = std::ranges::find(EVENT_PACKS, item->id, &event_pack::small); pack != std::end(EVENT_PACKS))
        {
            /* Event currencies (Sales-Man): 100 combine into one */
            if (item->count < 100) return;
            if (modify_item_inventory(event, {pack->big, 1}) == 0)
            {
                modify_item_inventory(event, {item->id, -100});
                const std::string combined = std::format("You compressed 100 `2{}`` into a `2{}``!", pack->many, pack->big_name);
                send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, combined, 0u, 1u });
                on::ConsoleMessage(event.peer, combined);
            }
            else backpack_full(event, pack->big);
        }
        else if (auto pack = std::ranges::find(EVENT_PACKS, item->id, &event_pack::big); pack != std::end(EVENT_PACKS))
        {
            /* ...and one breaks back into 100 (only when all 100 fit) */
            const short got = (short)(100 - modify_item_inventory(event, {pack->small, 100}));
            if (got == 100)
            {
                modify_item_inventory(event, {item->id, -1});
                const std::string broken = std::format("You broke a `2{}`` into 100 `2{}``!", pack->big_name, pack->many);
                send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, broken, 0u, 1u });
                on::ConsoleMessage(event.peer, broken);
            }
            else
            {
                if (got > 0) modify_item_inventory(event, ::slot(pack->small, (short)-got));
                backpack_full(event, pack->small, std::format("100 {} must fit.", pack->many));
            }
        }
        else if (item->id == 1486 && item->count >= 100) 
        {
            const u_short nokori = modify_item_inventory(event, {6802, 1});
            if (nokori == 0) 
                modify_item_inventory(event, {item->id, -100});
            else backpack_full(event, 6802);
        }
        else if (item->id == 6802 && item->count >= 1)
        {
            const u_short nokori = modify_item_inventory(event, {1486, 100});
            short hyaku = 100 - nokori;
            if (hyaku == 100) 
                modify_item_inventory(event, {item->id, -1});
            else 
            {
                if (hyaku > 0) modify_item_inventory(event, ::slot(1486, -hyaku)); // @note return growtoken if can't hold 100
                backpack_full(event, 1486, "100 Growtokens must fit.");
            }
        }
    }
}
