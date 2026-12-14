#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "area_lock.hpp" // @note growid_of()

#include "vip_entrance.hpp"

/*
  VIP ENTRANCE (Growtopia): "The only people getting through this door are the
  ones who are on The List. Wrench the door to add people to The List. Or
  remove them, if they have offended you in some way."

  It used to do nothing when wrenched and kept no list: the tile carried an
  empty owner/list, so nobody but lock admins could pass. The world owner now
  keeps The List (at most 26) here; the client opens the door for those on
  it from the tile data, and the server's own solidity check (blocks_player)
  follows the same rule.
*/

namespace
{
    ::vip_entrance &record_at(::world &world, const ::pos &at)
    {
        auto it = std::ranges::find(world.vip_entrances, at, &::vip_entrance::pos);
        if (it != world.vip_entrances.end()) return *it;
        return world.vip_entrances.emplace_back(::vip_entrance{ .pos = at, .owner = world.owner });
    }

    void tell(ENetEvent &event, const std::string &text)
    {
        const ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }
}

void show_vip_entrance(ENetEvent &event, ::world &world, const ::pos &at)
{
    const ::block &block = world.blocks[cord(at.x, at.y)];
    const ::vip_entrance &vip = record_at(world, at);

    std::string rows{};
    for (int uid : vip.list) rows += std::format("add_checkbox|checkbox_{}|{}|1\n", uid, growid_of(uid));
    if (rows.empty()) rows = "add_label|small|Nobody is on The List yet.``|left\n";

    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`wEdit {}``|left|{}|\n"
        "add_label|small|`wThe List:``|left\n"
        "embed_data|tilex|{}\n"
        "embed_data|tiley|{}\n"
        "add_spacer|small|\n"
        "{}"
        "add_spacer|small|\n"
        "{}"
        "add_checkbox|checkbox_public|Is open to public|{}\n"
        "add_smalltext|Only the people on The List (and anyone with access to the lock here) can walk through.|left|\n"
        "end_dialog|vip_edit|Cancel|OK|\n",
        id_to_item(block.fg).raw_name, block.fg, (int)at.x, (int)at.y, rows,
        vip.list.size() >= VIP_LIST_LIMIT ? std::string{"add_label|small|`4(max players added)``|left\n"} : std::string{"add_player_picker|playerNetID|`wAdd``|\n"},
        (block.state[2] & S_PUBLIC) ? 1 : 0) });
}

void vip_entrance_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end() || pPeer->netid == 0) return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    ::block &block = world->blocks[cord(x, y)];
    if (id_to_item(block.fg).type != type::VIP_ENTRANCE) return tell(event, "I was looking at a VIP Entrance but now it's gone.  Magic is real!");
    if (!is_world_owner(*world, *pPeer) && pPeer->role < MODERATOR) return; // @note only the world owner edits The List
    ::vip_entrance &vip = record_at(*world, ::pos{x, y});

    /* Untick to remove (the same rows the lock windows use) */
    std::vector<int> removed{};
    for (int uid : vip.list)
        if (hPipe[std::format("checkbox_{}", uid)] == "0") removed.push_back(uid);
    for (int uid : removed)
    {
        std::erase(vip.list, uid);
        on::ConsoleMessage(event.peer, std::format("`w{}`` was removed from The List.", growid_of(uid)));
    }

    if (const std::string picked = hPipe["playerNetID"]; !picked.empty())
    {
        const int netid = atoi(picked.c_str());
        ENetPeer *target = nullptr;
        peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            const ::peer *other = static_cast<::peer*>(p.data);
            if (other->netid == netid && !hidden_from(*other, *pPeer)) target = &p;
        });
        const ::peer *other = target ? static_cast<::peer*>(target->data) : nullptr;
        if (!other) tell(event, "Oops, it looks like that player has already left the world.");
        else if (other->user_id == world->owner || other->user_id == vip.owner) tell(event, "I already have access!");
        else if (std::ranges::find(vip.list, other->user_id) != vip.list.end()) tell(event, std::format("`w{}`` is already on The List.", other->growid));
        else if (vip.list.size() >= VIP_LIST_LIMIT) tell(event, "Unable to add, The List is full!");
        else
        {
            vip.list.push_back(other->user_id);
            on::ConsoleMessage(event.peer, std::format("`w{}`` was added to The List.", other->growid));
            on::ConsoleMessage(target, std::format("`w{}`` put you on The List of a `wVIP Entrance``.", pPeer->growid));
        }
    }

    if (atoi(hPipe["checkbox_public"].c_str()) != 0) block.state[2] |= S_PUBLIC;
    else block.state[2] &= ~S_PUBLIC;

    world->save();
    /* The tile carries The List: every client in the world re-checks who may pass */
    send_tile_update(event, ::gamePacket{ .id = block.fg, .punch = ::pos{x, y} }, block, *world);
}
