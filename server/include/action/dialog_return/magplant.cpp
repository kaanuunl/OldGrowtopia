#include "pch.hpp"
#include "tools/create_dialog.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "vending.hpp"

#include "magplant.hpp"

/*
  MAGPLANT 5000.

  The machine used to be like an ordinary block: it did not open with the
  wrench, did not collect items, and its remote did not work. As in Growtopia:

    - the manager (world owner / someone with access) picks the item the
      machine will COLLECT; when that item drops naturally in the world (tree
      harvest, broken block, provider) it goes into the machine instead of onto
      the ground - at most 5000
    - the same items in the backpack can be added to the machine and taken back
    - "Get Remote" gives a Magplant 5000 Remote; while the remote is held,
      every block that is built comes from the machine. The remote disappears
      when the player leaves the world
    - a machine with contents cannot be broken (tile_change) - so items do not
      vanish

  Every action is re-verified on the server: the coordinate, that the block
  really is a magplant, permission, count and room in the backpack.
*/

namespace
{
    void refresh(ENetEvent &event, ::world &world, const ::pos &at)
    {
        ::block &block = world.blocks[cord(at.x, at.y)];
        send_tile_update(event, ::gamePacket{.id = block.fg, .punch = at}, block, world);
    }

    void tell(ENetEvent &event, const std::string &text)
    {
        send_varlist(event.peer, { "OnTalkBubble", static_cast<::peer*>(event.peer->data)->netid, text, 0u, 1u });
    }

    /* Items that cannot be put into the machine: untradeable ones, gems, locks, the machine itself. */
    bool collectable(const ::item &item)
    {
        if (item.id <= 0 || item.id == 112/*gem*/) return false;
        if (item.cat & CAT_UNTRADEABLE) return false;
        switch (item.type)
        {
            case type::FIST: case type::WRENCH: case type::LOCK:
            case type::MAGPLANT: case type::MAGPLANT_REMOTE:
                return false;
        }
        return true;
    }
}

/*
  Growtopia: a machine inside a Builder's Lock area hands its remote to anyone
  that lock lets build there ("Allow anyone to Build" with "Only Allow
  Building", or its access list) - they build with the machine's blocks but
  cannot touch its settings or contents.
*/
/* Growtopia: only the MAGPLANT 5000 has a remote - Gaia's Beacon and the Unstable Tesseract are filled by their own machines */
constexpr short MAGPLANT_5000 = 5638;
static bool has_remote(const ::world &world, const ::pos &at) { return world.blocks[cord(at.x, at.y)].fg == MAGPLANT_5000; }

static bool remote_for_builders(::world &world, const ::pos &at, const ::peer &p)
{
    if (!has_remote(world, at)) return false;
    constexpr short BUILDERS_LOCK = 4994;
    const ::area_lock *area = area_lock_at(world, (int)at.x, (int)at.y);
    if (!area || world.blocks[cord(area->pos.x, area->pos.y)].fg != BUILDERS_LOCK) return false;
    return can_build_in_area(world, *area, p, false, true);
}

void link_magplant_remote(ENetPeer *peer, int item, const ::pos &at)
{
    send_varlist(peer, { "OnPlanterActivated", item, (int)at.x, (int)at.y });
}

void drop_magplant_remote(ENetEvent& event, bool notify_client)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const bool linked = !pPeer->remote_world.empty();
    pPeer->remote_world.clear();
    pPeer->remote_pos = ::pos{-1, -1};
    if (notify_client && linked) link_magplant_remote(event.peer, 0, ::pos{0, 0});

    const int have = inventory_count(*pPeer, MAGPLANT_REMOTE_ID);
    if (have <= 0) return;
    if (notify_client) modify_item_inventory(event, ::slot(MAGPLANT_REMOTE_ID, (short)-have));
    else pPeer->emplace(::slot(MAGPLANT_REMOTE_ID, (short)-have));
}

void relink_magplant_remotes(::world &world, const ::pos &at, int item)
{
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        ::peer *other = static_cast<::peer*>(p.data);
        if (other->remote_world != world.name || other->remote_pos != at) return;
        if (item == 0)
        {
            ENetEvent fake{ .peer = &p };
            drop_magplant_remote(fake, true);
        }
        else link_magplant_remote(&p, item, at);
    });
}

void show_magplant(ENetEvent& event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const ::block &block = world.blocks[cord(at.x, at.y)];
    const ::item &machine_item = id_to_item(block.fg);
    const ::magplant *m = magplant_at(world, at);
    const bool editor = can_manage_magplant(world, m, *pPeer);

    ::create_dialog dialog{};
    dialog.set_default_color("`o")
        .add_label_with_icon("big", std::format("`w{}``", machine_item.raw_name), block.fg)
        .add_spacer("small")
        .embed_data("tilex", (int)at.x)
        .embed_data("tiley", (int)at.y);

    if (!m || m->item == 0)
    {
        if (!editor)
        {
            dialog.add_textbox("This machine is empty.");
            return send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("magplant", "Close", "") });
        }
        dialog.add_textbox(std::format("This machine is empty. Choose an item and it will collect every one that drops in this world, up to `w{}``.{}", magplant_capacity(block.fg),
                block.fg == GAIAS_BEACON ? " It only collects seeds." : block.fg == UNSTABLE_TESSERACT ? " It only collects blocks." : ""))
            .add_item_picker("magitem", "`wChoose Item``", "Choose the item this machine should collect!")
            .add_spacer("small");
        return send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("magplant", "Close", "") });
    }

    const ::item &goods = id_to_item(m->item);
    dialog.add_label_with_icon("small", std::format("`w{}``: `2{}`` / {}", goods.raw_name, m->amount, magplant_capacity(block.fg)), m->item)
        .add_textbox(std::format("Collecting `w{}`` that drops in this world.", goods.raw_name));

    if (!editor)
    {
        if (remote_for_builders(world, at, *pPeer)) dialog.add_spacer("small").add_button("getremote", "`wGet Remote``");
        dialog.add_spacer("small");
        return send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("magplant", "Close", "") });
    }

    dialog.add_spacer("small");
    if (const int have = inventory_count(*pPeer, m->item); have > 0 && m->amount < magplant_capacity(block.fg))
        dialog.add_button("additems", std::format("`wAdd {} from backpack``", std::min(have, magplant_capacity(block.fg) - m->amount)));
    if (m->amount > 0)
        dialog.add_button("retrieve", "`wRetrieve Items``");
    if (has_remote(world, at)) dialog.add_button("getremote", "`wGet Remote``");
    if (m->amount == 0)
        dialog.add_button("clearitem", "`wChange Item``");
    dialog.add_spacer("small");
    send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("magplant", "Close", "") });
}

void magplant_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    const int x = atoi(hPipe["tilex"].c_str());
    const int y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    const ::pos at{x, y};

    ::block &block = world->blocks[cord(x, y)];
    if (id_to_item(block.fg).type != type::MAGPLANT) return;

    ::magplant *m = magplant_at(*world, at);
    const std::string clicked = hPipe["buttonClicked"];
    const bool manager = can_manage_magplant(*world, m, *pPeer);
    /* Builders in a Builder's Lock area may only take the remote */
    if (!manager && !(clicked == "getremote" && hPipe["magitem"].empty() && remote_for_builders(*world, at, *pPeer))) return;

    /* --- choose item --- */
    if (!hPipe["magitem"].empty() && (!m || m->item == 0))
    {
        const short id = (short)atoi(hPipe["magitem"].c_str());
        const ::item &goods = id_to_item(id);
        if (!collectable(goods) || !magplant_accepts(block.fg, goods)) return tell(event, "`wThis machine can't collect that.``");

        if (!m) m = &world->magplants.emplace_back(::magplant{ .pos = at });
        m->item = id;
        m->amount = 0;
        m->owner = pPeer->user_id;
        refresh(event, *world, at);
        relink_magplant_remotes(*world, at, id);
        return show_magplant(event, *world, at);
    }

    if (!m || m->item == 0) return;

    if (clicked == "additems")
    {
        const int moved = std::min(inventory_count(*pPeer, m->item), magplant_capacity(block.fg) - m->amount);
        if (moved <= 0) return;
        modify_item_inventory(event, ::slot(m->item, (short)-moved));
        m->amount += moved;
        refresh(event, *world, at);
        return show_magplant(event, *world, at);
    }
    if (clicked == "retrieve")
    {
        if (m->amount <= 0) return tell(event, "`wThe machine is empty.``");
        const int moved = std::min(m->amount, inventory_room(*pPeer, m->item));
        if (moved <= 0) return backpack_full(event, m->item);
        modify_item_inventory(event, ::slot(m->item, (short)moved));
        m->amount -= moved;
        refresh(event, *world, at);
        if (m->amount > 0) backpack_full(event, m->item, "The remaining items stay in the machine.");
        return show_magplant(event, *world, at);
    }
    if (clicked == "clearitem" && m->amount == 0)
    {
        m->item = 0;
        m->owner = 0;
        relink_magplant_remotes(*world, at, 0); // @note all remotes linked to this machine are taken
        refresh(event, *world, at);
        return show_magplant(event, *world, at);
    }
    if (clicked == "getremote" && has_remote(*world, at))
    {
        /* A single remote: the new one replaces the old one, there is no second copy in the backpack. */
        if (inventory_count(*pPeer, MAGPLANT_REMOTE_ID) <= 0)
        {
            if (inventory_room(*pPeer, MAGPLANT_REMOTE_ID) < 1) return backpack_full(event, MAGPLANT_REMOTE_ID);
            modify_item_inventory(event, ::slot(MAGPLANT_REMOTE_ID, 1));
        }
        pPeer->remote_world = world->name;
        pPeer->remote_pos = at;
        refresh(event, *world, at); // @note so the client pairs the remote with the machine: the machine data arrives again while the remote is in the backpack
        link_magplant_remote(event.peer, m->item, at);
        const ::item &goods = id_to_item(m->item);
        on::ConsoleMessage(event.peer, std::format("`wYou received a `2MAGPLANT 5000 Remote`` for `w{}``. Hold it to build straight from the machine. It disappears when you leave the world.``", goods.raw_name));
        return;
    }
}
