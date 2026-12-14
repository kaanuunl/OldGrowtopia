#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "vending.hpp" // @note inventory_room()

#include "display_block.hpp"

/*
  DISPLAY BLOCK (Growtopia): use an item on it to put one on display; wrench
  it to see what is shown, and its keeper picks the item back up from there.

  The wrench used to take the item off at once with no window - one stray
  wrench emptied the display - and visitors only got a bubble.
*/

bool can_fill_display(const ::world &world, const ::peer &p)
{
    return can_edit_world(world, p) && (world.owner == 0 || is_world_owner(world, p) || world_staff_override(world, p));
}

void show_display(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const ::block &block = world.blocks[cord(at.x, at.y)];
    const auto shown = std::ranges::find(world.displays, at, &::display::pos);
    const bool keeper = can_fill_display(world, *pPeer);

    std::string body{};
    if (shown == world.displays.end())
        body = keeper ? "add_textbox|This Display Block is empty. Use an item on it to put it on display.|left|\n"
                      : "add_textbox|This Display Block is empty.|left|\n";
    else
    {
        const ::item &item = id_to_item((u_short)shown->id);
        body = std::format("add_label_with_icon|small|`w{}``|left|{}|\nadd_textbox|A `w{}`` is on display here.|left|\n", item.raw_name, item.id, item.raw_name);
        if (keeper) body += "add_button|pickup|`wPick it up``|noflags|0|0|\n";
    }
    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`w{}``|left|{}|\n"
        "add_spacer|small|\n"
        "{}"
        "embed_data|tilex|{}\n"
        "embed_data|tiley|{}\n"
        "add_spacer|small|\n"
        "end_dialog|display_block|Close||\n",
        id_to_item(block.fg).raw_name, block.fg, body, (int)at.x, (int)at.y) });
}

void display_block_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end() || pPeer->netid == 0 || hPipe["buttonClicked"] != "pickup") return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    ::block &block = world->blocks[cord(x, y)];
    if (id_to_item(block.fg).type != type::DISPLAY_BLOCK || !can_fill_display(*world, *pPeer)) return;
    const auto shown = std::ranges::find(world->displays, ::pos{x, y}, &::display::pos);
    if (shown == world->displays.end()) return;

    const short id = (short)shown->id;
    if (inventory_room(*pPeer, id) < 1) return backpack_full(event, id);
    modify_item_inventory(event, ::slot(id, 1));
    world->displays.erase(shown);
    world->save();
    send_tile_update(event, ::gamePacket{ .id = block.fg, .punch = ::pos{x, y} }, block, *world);
    on::ConsoleMessage(event.peer, std::format("`wYou picked up the `2{}`` from the Display Block.``", id_to_item(id).raw_name));
}
