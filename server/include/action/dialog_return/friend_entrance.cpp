#include "pch.hpp"
#include "friend_entrance.hpp"
#include "tools/social.hpp"

namespace
{
    bool may_edit(::world &world, const ::friend_entrance &door, const ::peer &player)
    {
        return player.role >= MODERATOR || is_world_owner(world, player) ||
            (door.owner == player.user_id && can_edit_tile(world, player, (int)door.pos.x, (int)door.pos.y));
    }
}

void show_friend_entrance(ENetEvent &event, ::world &world, const ::pos &at)
{
    auto door = std::ranges::find(world.friend_entrances, at, &::friend_entrance::pos);
    if (door == world.friend_entrances.end() || !may_edit(world, *door, *static_cast<::peer*>(event.peer->data))) return;
    refresh_friend_entrances(door->owner);
    const auto &block = world.blocks[cord(at.x, at.y)];
    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\nadd_label_with_icon|big|`wEdit Friends Entrance``|left|{}|\n"
        "embed_data|tilex|{}\nembed_data|tiley|{}\n"
        "add_textbox|This entrance gives access to its owner's friends and anyone with access to the lock here.|left|\n"
        "add_smalltext|{} friends have access. This updates when friendships change.|left|\n"
        "add_checkbox|checkbox_public|Is open to public|{}\nend_dialog|friends_entrance_edit|Cancel|OK|\n",
        block.fg, (int)at.x, (int)at.y, door->friends.size(), (block.state[2] & S_PUBLIC) ? 1 : 0) });
}

void friend_entrance_return(ENetEvent &event, const ::hPipe &fields)
{
    const auto *player = static_cast<::peer*>(event.peer->data);
    if (!player || player->netid == 0) return;
    auto world = std::ranges::find(worlds, player->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;
    const int x = atoi(fields["tilex"].c_str()), y = atoi(fields["tiley"].c_str());
    if (!in_world(x, y)) return;
    auto &block = world->blocks[cord(x, y)];
    if (id_to_item(block.fg).type != type::FRIEND_ENTRANCE) return;
    auto door = std::ranges::find(world->friend_entrances, ::pos{x, y}, &::friend_entrance::pos);
    if (door == world->friend_entrances.end() || !may_edit(*world, *door, *player)) return;
    if (fields["checkbox_public"] == "1") block.state[2] |= S_PUBLIC;
    else block.state[2] &= ~S_PUBLIC;
    refresh_friend_entrances(door->owner);
    world->save();
    send_tile_update(event, ::gamePacket{ .id = block.fg, .punch = ::pos{x, y} }, block, *world);
}
