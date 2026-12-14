#include "pch.hpp"
#include "database/combine_recipes.hpp"
#include "tools/random.hpp"
#include "action/dialog_return/achievements.hpp"
#include "combiner.hpp"

#include <map>

namespace
{
    constexpr short LABORATORY = 912, EZ_COOK_OVEN = 952, MICROWAVE = 1472, BARBECUE_GRILL = 1664, VEHICLE_REPLICATOR = 12148;
    constexpr short CAMPFIRE = 1048, ICY_IGLOO = 7454, CHEESEBURGER = 968;
    constexpr int SUMMER_GRILLIN = 66; // @note "Earned for cooking a Cheeseburger on a Barbecue Grill."

    bool is_combiner(short fg, combine_where where)
    {
        switch (where)
        {
            case LAB_ONLY: return fg == LABORATORY;
            case MICROWAVE_ONLY: return fg == MICROWAVE;
            case VEHICLE_ONLY: return fg == VEHICLE_REPLICATOR;
            case LAB_OR_MICROWAVE: return fg == LABORATORY || fg == MICROWAVE;
            case OVEN_ONLY: return fg == EZ_COOK_OVEN;
            default: return true;
        }
    }

    /* Why this recipe can't be made here ("" = it can; " " = it can't, nothing is said) */
    std::string refusal(const ::world &world, const ::block &block, const ::pos &at, const combine_recipe &r)
    {
        if (!is_combiner(block.fg, (combine_where)r.where))
        {
            if (r.where == MICROWAVE_ONLY) return "This recipe would melt the chocolate beyond recognition!";
            if (r.where == VEHICLE_ONLY) return "Vehicles can only be fabricated in a Vehicle Replicator!";
            return " ";
        }
        const int x = (int)at.x, y = (int)at.y;
        if ((r.needs & NEEDS_WATER) && !(block.state[3] & S_WATER)) return " ";
        if ((r.needs & NEEDS_CAMPFIRE) && (!in_world(x, y - 1) || world.blocks[cord(x, y - 1)].fg != CAMPFIRE)) return " ";
        if (r.needs & NEEDS_IGLOOS)
        {
            int igloos = 0;
            for (int dy = -1; dy <= 1; ++dy)
                for (int dx = -1; dx <= 1; ++dx)
                    if ((dx || dy) && in_world(x + dx, y + dy) && world.blocks[cord(x + dx, y + dy)].fg == ICY_IGLOO) ++igloos;
            if (igloos < 7) return " ";
        }
        return {};
    }
}

bool public_combiner(const ::block &block)
{
    return block.bg != 0 && id_to_item(block.bg).type == type::ART_WALL;
}

void combiner_punched(ENetEvent &event, ::world &world, const ::block &block, const ::pos &at)
{
    if (block.state[2] & S_TOGGLE) return; // @note opened: whatever was made lies inside

    /* Shut: the stacks inside, by item */
    std::map<short, int> inside{};
    for (const ::object &o : world.objects)
        if (o.pos.by_32(true) == at) inside[(short)o.id] += o.count;
    if (inside.size() != 3) return; // @note "It can only mix exactly 3 stacks."

    std::vector<const combine_recipe*> found{};
    for (const combine_recipe &r : COMBINE_RECIPES)
    {
        bool match = true;
        for (int k = 0; k < 3 && match; ++k)
        {
            auto it = inside.find(r.in[k]);
            match = it != inside.end() && it->second == r.count[k];
        }
        if (match) found.push_back(&r);
    }
    if (found.empty()) return; // @note "Most combinations will do nothing, so experiment!"

    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    std::vector<const combine_recipe*> usable{};
    std::string why{};
    for (const combine_recipe *r : found)
    {
        const std::string no = refusal(world, block, at, *r);
        if (no.empty()) usable.push_back(r);
        else if (why.empty() || why == " ") why = no;
    }
    if (usable.empty())
    {
        if (why != " ") send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, why, 0u, 1u });
        return;
    }
    const combine_recipe &r = *usable[(std::size_t)RandomRange(0, (int)usable.size())];

    /* The three stacks are used up... */
    std::vector<u_int> used{};
    for (const ::object &o : world.objects)
        if (o.pos.by_32(true) == at) used.push_back(o.uid);
    std::erase_if(world.objects, [&](const ::object &o) { return o.pos.by_32(true) == at; });
    for (u_int uid : used)
        item_change_object(event, ::gamePacket{ .netid = -2, .uid = -1, .id = (int)uid }); // @note -2: removed, nobody picks it up

    /* ...and the new stack lies inside */
    object_source = "Chemical Combiner";
    add_object(event, ::slot(r.out, r.yield), ::pos{ at.x * 32.0f + 8.0f, at.y * 32.0f + 8.0f }, world);
    std::printf("[combine] %s mixed %d x%d in %s at %d,%d\n", pPeer->growid.c_str(), r.out, r.yield, world.name.c_str(), (int)at.x, (int)at.y);

    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        const ::peer *viewer = static_cast<::peer*>(p.data);
        if (viewer && !hidden_from(*pPeer, *viewer)) send_varlist(&p, { "OnTalkBubble", pPeer->netid, "SCIENCE!" });
    });
    bump_stat(*event.peer, stat::MIXED); // @note SCIENCE! / SUPER SCIENCE!
    if (r.out == CHEESEBURGER && block.fg == BARBECUE_GRILL) earn_achievement(*event.peer, SUMMER_GRILLIN);
}
