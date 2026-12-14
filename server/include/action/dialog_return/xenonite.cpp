#include "pch.hpp"
#include "tools/create_dialog.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"

#include "xenonite.hpp"

/*
  XENONITE CRYSTAL (Growtopia): "This crystal can either grant or block super
  powers for all players in your world!" Only one per world, World-Locked
  worlds only (tile_change.cpp). The powers reach the players through their
  character state (onVariant/SetClothing.cpp):
    Double Jump   state bit 0x02 on / off
    High Jump     gravity 1000 -> 700
    Heat Resist   state bit 0x200 (fireproof) on / off
    Strong Punch  punch power 200 -> 500
    Long Punch    punch reach +2 tiles (blocked: back to normal)
    Speedy        speed 250 -> 310
    Long Build    build reach +1 tile (blocked: back to normal)
  "Block Use of Powerups" stops temporary powerups (none of them exist in
  OldGrowtopia yet).
*/
namespace
{
    constexpr short XENONITE_CRYSTAL = 2072;

    struct power { const char *name; const char *key; bool second; u_int force; u_int block; };
    constexpr power POWERS[]{
        { "Double Jump",  "dbl",  false, xeno::F_DOUBLE_JUMP,  xeno::B_DOUBLE_JUMP },
        { "High Jump",    "hig",  false, xeno::F_HIGH_JUMP,    xeno::B_HIGH_JUMP },
        { "Heat Resist",  "asb",  true,  xeno::F_HEAT_RESIST,  xeno::B_HEAT_RESIST },
        { "Strong Punch", "pun",  false, xeno::F_STRONG_PUNCH, xeno::B_STRONG_PUNCH },
        { "Long Punch",   "lng",  true,  xeno::F_LONG_PUNCH,   xeno::B_LONG_PUNCH },
        { "Speedy",       "spd",  false, xeno::F_SPEED,        xeno::B_SPEED },
        { "Long Build",   "lngb", true,  xeno::F_LONG_BUILD,   xeno::B_LONG_BUILD },
    };

    bool has(const ::world &w, const power &p, bool force)
    {
        const u_int bits = p.second ? w.xeno_flags2 : (u_int)w.xeno_flags;
        return (bits & (force ? p.force : p.block)) != 0;
    }

    ::world *world_of(const ::peer &p)
    {
        if (p.netid == 0 || p.recent_worlds.back().empty()) return nullptr;
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it != worlds.end() ? &*it : nullptr;
    }

    std::string changes(const ::world &world)
    {
        std::string out{};
        for (const power &p : POWERS)
        {
            if (has(world, p, true)) out += std::format("`2{} granted!`` ", p.name);
            else if (has(world, p, false)) out += std::format("`6{} blocked!`` ", p.name);
        }
        if (world.xeno_flags2 & xeno::B_POWERUPS) out += "`6Powerups blocked!`` ";
        if (!out.empty()) out.pop_back();
        return out;
    }
}

xeno::powers xeno::powers_for(const ::peer &p)
{
    const ::world *world = world_of(p);
    if (!world || (world->xeno_flags == 0 && world->xeno_flags2 == 0)) return {};
    /* The settings belong to the crystal: without one they do nothing */
    if (std::ranges::none_of(world->blocks, [](const ::block &b) { return b.fg == XENONITE_CRYSTAL; })) return {};
    return { world->xeno_flags, world->xeno_flags2 };
}

std::string xeno::summary(const ::world &world)
{
    if (world.xeno_flags == 0 && world.xeno_flags2 == 0) return "";
    if (std::ranges::none_of(world.blocks, [](const ::block &b) { return b.fg == XENONITE_CRYSTAL; })) return "";
    const std::string line = changes(world);
    return line.empty() ? "" : std::format("`5Xenonite Crystal:`` {}", line);
}

void xeno::show(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::create_dialog d{};
    d.set_default_color("`o")
        .add_label_with_icon("big", "`wXenonite Crystal``", XENONITE_CRYSTAL)
        .embed_data("tilex", (int)at.x)
        .embed_data("tiley", (int)at.y);

    if (!can_edit_tile(world, *pPeer, at.x, at.y))
    {
        for (const power &p : POWERS)
        {
            if (has(world, p, true)) d.add_textbox(std::format("`2{} power is given to all players.``", p.name));
            else if (has(world, p, false)) d.add_textbox(std::format("`6{} power is blocked for all players.``", p.name));
            else d.add_textbox(std::format("{} power can be used if equipped.", p.name));
        }
        if (world.xeno_flags2 & B_POWERUPS) d.add_textbox("`6Temporary powerups like Balloons and Coffee are not usable.``");
        return send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("xenonite_edit", "", "OK") });
    }

    d.add_textbox("This crystal can either grant or block super powers for all players in your world! Any power that's unchecked will work as normal - people will have the power if they equip an item with it.")
        .add_spacer("small");
    for (const power &p : POWERS)
        d.add_raw(std::format("add_checkbox|checkbox_force_{0}|Force {1}|{2}\nadd_checkbox|checkbox_block_{0}|Block {1}|{3}\n",
                p.key, p.name, has(world, p, true) ? 1 : 0, has(world, p, false) ? 1 : 0))
            .add_spacer("small");
    d.add_raw(std::format("add_checkbox|checkbox_block_pwr|Block Use of Powerups|{}\n", (world.xeno_flags2 & B_POWERUPS) ? 1 : 0))
        .add_spacer("small");
    send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("xenonite_edit", "Cancel", "Update") });
}

void xeno::dialog_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::world *world = world_of(*pPeer);
    if (!world) return;
    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    ::block &block = world->blocks[cord(x, y)];
    if (block.fg != XENONITE_CRYSTAL)
        return send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "Huh? The crystal is gone!", 0u, 1u });
    if (!can_edit_tile(*world, *pPeer, x, y)) return; // @note a visitor's "OK"
    if (hPipe["buttonClicked"] == "Cancel") return;

    u_char flags = 0;
    u_int flags2 = 0;
    for (const power &p : POWERS)
    {
        const bool force = hPipe[std::format("checkbox_force_{}", p.key)] == "1";
        const bool block_it = !force && hPipe[std::format("checkbox_block_{}", p.key)] == "1"; // @note both ticked: force wins
        if (p.second) { if (force) flags2 |= p.force; if (block_it) flags2 |= p.block; }
        else          { if (force) flags |= (u_char)p.force; if (block_it) flags |= (u_char)p.block; }
    }
    if (hPipe["checkbox_block_pwr"] == "1") flags2 |= B_POWERUPS;
    if (flags == world->xeno_flags && flags2 == world->xeno_flags2) return;

    world->xeno_flags = flags;
    world->xeno_flags2 = flags2;
    world->save();
    send_tile_update(event, ::gamePacket{ .id = block.fg, .punch = ::pos{ x, y } }, block, *world);
    refresh(*world, true);
}

void xeno::refresh(::world &world, bool announce)
{
    const std::string line = changes(world);
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        on::SetClothing(p); // @note clothing + character state (powers) to everyone in the world
        if (!announce) return;
        on::ConsoleMessage(&p, "The Xenonite Crystal has shifted...");
        if (!line.empty())
            send_varlist(&p, { "OnTalkBubble", static_cast<::peer*>(p.data)->netid, std::format("Xenonite has changed everyone's powers! {}", line), 0u, 1u });
    });
}
