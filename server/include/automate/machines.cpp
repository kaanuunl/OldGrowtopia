#include "pch.hpp"
#include <chrono>
#include "tools/random.hpp"
#include "tools/time.hpp"
#include "tools/security.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()

#include "machines.hpp"

namespace
{
    constexpr auto BEAT = std::chrono::milliseconds(1500);

    bool is_machine(short fg) noexcept { return fg == HEART_OF_GAIA || fg == TESSERACT_MANIPULATOR || fg == TECHNO_ORGANIC_ENGINE; }

    bool harvests(short fg, const ::machine &m) noexcept { return fg == HEART_OF_GAIA || (fg == TECHNO_ORGANIC_ENGINE && m.trees); }

    /* A block the machine may break: plain blocks and backgrounds (no locks, doors, machines, bedrock, seeds, clothes...) */
    bool breakable(const ::item &it) noexcept
    {
        if (it.id == 0 || get_type(it) != '\x00') return false;
        switch (it.type)
        {
            case type::LOCK: case type::MAIN_DOOR: case type::STRONG: case type::SEED: case type::CLOTHING:
            case type::CONSUMEABLE: case type::GEM: case type::FIST: case type::WRENCH:
                return false;
            default:
                return it.hits > 0 && !(it.cat & CAT_RETURN);
        }
    }

    bool tree_ready(::world &w, const ::pos &at, const ::item &seed)
    {
        auto tree = std::ranges::find(w.trees, at, &::tree::pos);
        return tree != w.trees.end() && ticks() - tree->tick >= (u_int)std::max(seed.tick, 0);
    }

    /* A natural drop; the Techno-Organic Engine keeps its chosen item (up to 3,000), the rest falls */
    void drop(ENetEvent &ev, ::world &w, ::machine &m, short fg, ::slot s, const ::pos &px)
    {
        if (s.count <= 0) return;
        if (fg == TECHNO_ORGANIC_ENGINE && m.collect != 0 && s.id == m.collect)
        {
            const int keep = std::min<int>(s.count, TECHNO_CAPACITY - m.collected);
            m.collected += keep;
            s.count = (short)(s.count - keep);
            if (keep > 0) send_tile_update(ev, ::gamePacket{ .id = fg, .punch = m.pos }, w.blocks[cord(m.pos.x, m.pos.y)], w);
        }
        if (s.count > 0) { object_source = fg == HEART_OF_GAIA ? "Heart of Gaia" : fg == TESSERACT_MANIPULATOR ? "Tesseract Manipulator" : "Techno-Organic Engine"; add_drop(ev, s, px, w); }
    }

    void harvest(ENetEvent &ev, ::world &w, ::machine &m, short fg, int index)
    {
        ::block &b = w.blocks[index];
        const ::pos at{ (float)(index % 100), (float)(index / 100) };
        const ::pos px = at.by_32();
        const ::item &seed = id_to_item(b.fg);
        auto tree = std::ranges::find(w.trees, at, &::tree::pos);
        const int fruit = tree != w.trees.end() ? std::max<int>(1, tree->fruit) : 1;
        drop(ev, w, m, fg, ::slot(seed.id - 1, (short)RandomRange(1, fruit)), px);
        u_char gems = RandomRange(1, rarity_to_gems(seed.rarity));
        for (short g : { 10, 5, 1 })
            for (; gems >= g; gems -= g) drop(ev, w, m, fg, ::slot(112, g), px);
        if (!RandomRange(0, 3)) drop(ev, w, m, fg, ::slot(seed.id, 1), px); // @note 25% seed
        b.fg = 0;
        b.hits[0] = 0;
        b.state[2] = 0x00;
        std::erase_if(w.trees, [&](const ::tree &t) { return t.pos == at; });
        send_tile_update(ev, ::gamePacket{ .id = 0, .punch = at }, b, w);
    }

    /* "Blocks broken by this device will not drop gems!" */
    void smash(ENetEvent &ev, ::world &w, ::machine &m, short fg, int index, bool background)
    {
        ::block &b = w.blocks[index];
        const ::pos at{ (float)(index % 100), (float)(index / 100) };
        const ::pos px = at.by_32();
        const ::item &it = id_to_item(background ? b.bg : b.fg);
        const bool farmable = rarity_to_gems(it.rarity) > 1;
        if (!RandomRange(0, farmable ? 2 : 4)) drop(ev, w, m, fg, ::slot(it.id + 1, 1), px);       // @note its seed
        else if (!RandomRange(0, farmable ? 4 : 8)) drop(ev, w, m, fg, ::slot(it.id, 1), px);      // @note the block itself
        if (background) { b.bg = 0; b.hits[1] = 0; }
        else { b.fg = 0; b.hits[0] = 0; b.state[2] = 0x00; }
        send_tile_update(ev, ::gamePacket{ .id = 0, .punch = at }, b, w);
    }

    /* One action: the next target from the cursor on; true if it worked (a gem is spent) */
    bool step(ENetEvent &ev, ::world &w, ::machine &m, short fg)
    {
        const ::item &target = id_to_item(m.target);
        const bool trees = harvests(fg, m);
        if (trees ? target.type != type::SEED : !breakable(target)) return false;
        for (int k = 0; k < 6000; ++k)
        {
            const int i = (m.cursor + k) % 6000;
            ::block &b = w.blocks[i];
            const ::pos at{ (float)(i % 100), (float)(i / 100) };
            if (at == m.pos) continue;
            if (trees)
            {
                if (b.fg != m.target || !tree_ready(w, at, target)) continue;
                harvest(ev, w, m, fg, i);
            }
            else if (b.fg == m.target) smash(ev, w, m, fg, i, false);
            else if (b.bg == m.target && (b.fg == 0 || id_to_item(b.fg).collision != collision::FULL)) smash(ev, w, m, fg, i, true); // @note not behind a solid block
            else continue;
            m.cursor = (u_short)((i + 1) % 6000);
            return true;
        }
        return false;
    }

    bool may_use(::world &w, const ::peer &p, int x, int y)
    {
        return in_world(x, y) && is_machine(w.blocks[cord(x, y)].fg) && tile_access(w, p, x, y);
    }

    const char *about(short fg)
    {
        return fg == HEART_OF_GAIA ? "Give it Gems and a tree to target, and it harvests every grown one in the world, top-left to bottom-right."
             : fg == TESSERACT_MANIPULATOR ? "Give it Gems and a block to target, and it breaks every one in the world, top-left to bottom-right. Blocks it breaks drop no gems."
             : "Give it Gems, choose trees or blocks and a target, and it works through the world, top-left to bottom-right - keeping one kind of drop (3,000 at most). Blocks it breaks drop no gems.";
    }
}

::machine *machine_record(::world &w, const ::pos &at, int owner)
{
    if (::machine *m = auto_machine_at(w, at)) return m;
    return &w.machines.emplace_back(::machine{ .pos = at, .owner = owner });
}

void machines_tick()
{
    static auto last = std::chrono::steady_clock::now();
    const auto now = std::chrono::steady_clock::now();
    if (now - last < BEAT) return;
    last = now;
    for (::world &w : worlds)
    {
        if (w.machines.empty()) continue;
        ENetPeer *any = nullptr;
        peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &p) { if (!any) any = &p; });
        if (!any) continue;
        ENetEvent ev{ .peer = any };
        std::erase_if(w.machines, [&](const ::machine &m) { return !in_world((int)m.pos.x, (int)m.pos.y) || !is_machine(w.blocks[cord(m.pos.x, m.pos.y)].fg); });
        for (::machine &m : w.machines)
        {
            if (m.target == 0 || m.gems <= 0) continue;
            const short fg = w.blocks[cord(m.pos.x, m.pos.y)].fg;
            if (step(ev, w, m, fg)) --m.gems;
        }
    }
}

std::string machine_break_refusal(::world &world, const ::pos &at)
{
    const ::machine *m = auto_machine_at(world, at);
    if (m && (m->gems > 0 || m->collected > 0)) return "Empty the machine first (wrench it and take the gems and items back).";
    return {};
}

void show_machine(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!may_use(world, *p, (int)at.x, (int)at.y)) return on::ConsoleMessage(event.peer, "`4Only those with access can use this machine.``");
    const short fg = world.blocks[cord(at.x, at.y)].fg;
    const ::machine none{};
    const ::machine *m = auto_machine_at(world, at);
    if (!m) m = &none;
    const bool trees = harvests(fg, *m);

    std::string d = std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`w{}``|left|{}|\n"
        "add_spacer|small|\n"
        "add_textbox|{}|left|\n"
        "add_spacer|small|\n"
        "add_textbox|Gems inside: `w{}``. One gem an action, an action every 1.5 seconds.|left|\n"
        "add_textbox|Target: {}|left|\n",
        id_to_item(fg).raw_name, fg, about(fg), m->gems,
        m->target ? std::format("`w{}``", id_to_item(m->target).raw_name) : std::string{"`4none - choose one``"});
    if (fg == TECHNO_ORGANIC_ENGINE)
        d += std::format("add_checkbox|mode_trees|Harvest trees (off: break blocks)|{}\n", trees ? 1 : 0);
    d += std::format("add_item_picker|target|`wChoose the {}``|Choose the {} it works on|\n", trees ? "tree" : "block", trees ? "seed of the tree" : "block");
    if (fg == TECHNO_ORGANIC_ENGINE)
    {
        d += std::format("add_spacer|small|\nadd_textbox|Keeps: {} (`w{}``/`w{}``)|left|\n",
            m->collect ? std::format("`w{}``", id_to_item(m->collect).raw_name) : std::string{"`4nothing - choose a drop``"}, m->collected, TECHNO_CAPACITY);
        d += "add_item_picker|collect|`wChoose what it keeps``|Choose the drop it collects|\n";
        if (m->collected > 0) d += "add_button|retrieve|`wRetrieve items``|noflags|0|0|\n";
    }
    d += std::format(
        "add_spacer|small|\n"
        "add_text_input|gems|Gems:||7|\n"
        "add_button|add_gems|`2Add Gems``|noflags|0|0|\n"
        "add_button|take_gems|`5Take Gems back``|noflags|0|0|\n"
        "embed_data|tilex|{}\nembed_data|tiley|{}\n"
        "add_quick_exit|\nend_dialog|auto_machine|Close|{}|\n",
        (int)at.x, (int)at.y, fg == TECHNO_ORGANIC_ENGINE ? "Update" : "");
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void machine_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;
    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!may_use(*world, *p, x, y)) return;
    const ::pos at{ (float)x, (float)y };
    const short fg = world->blocks[cord(x, y)].fg;
    ::machine &m = *machine_record(*world, at, p->user_id);
    const std::string clicked = hPipe["buttonClicked"];

    if (fg == TECHNO_ORGANIC_ENGINE && clicked != "add_gems" && clicked != "take_gems" && clicked != "retrieve")
    {
        const bool trees = hPipe["mode_trees"] == "1";
        if (trees != m.trees) { m.trees = trees; m.target = 0; m.cursor = 0; }
    }
    if (const std::string t = hPipe["target"]; !t.empty())
    {
        const ::item &it = id_to_item((u_short)atoi(t.c_str()));
        if (harvests(fg, m) ? it.type != type::SEED : !breakable(it))
            on::ConsoleMessage(event.peer, harvests(fg, m) ? "`4Choose the seed of a tree.``" : "`4This machine can't break that.``");
        else { m.target = (short)it.id; m.cursor = 0; }
    }
    if (const std::string c = hPipe["collect"]; fg == TECHNO_ORGANIC_ENGINE && !c.empty())
    {
        const ::item &it = id_to_item((u_short)atoi(c.c_str()));
        if (m.collected > 0 && it.id != m.collect) on::ConsoleMessage(event.peer, "`4Retrieve what it holds before choosing another drop.``");
        else if (it.id > 0 && it.id != 112 && !(it.cat & CAT_UNTRADEABLE)) m.collect = (short)it.id;
    }

    const std::string amount = hPipe["gems"];
    const long long n = (!amount.empty() && amount.size() <= 7 && std::ranges::all_of(amount, [](char c) { return std::isdigit((u_char)c); })) ? std::stoll(amount) : 0;
    const int before_gems = p->gems, before_fuel = m.gems;
    if (clicked == "add_gems")
    {
        const int give = (int)std::min<long long>({ n, (long long)std::max(0, p->gems), (long long)(MACHINE_GEM_LIMIT - m.gems) });
        if (give <= 0) return on::ConsoleMessage(event.peer, "`4Enter how many Gems to add (you need that many).``");
        p->gems -= give;
        m.gems += give;
    }
    else if (clicked == "take_gems")
    {
        const int take = (int)std::min<long long>(n > 0 ? n : m.gems, m.gems);
        if (take <= 0) return on::ConsoleMessage(event.peer, "`4The machine has no Gems.``");
        p->gems = (int)std::min<long long>((long long)p->gems + take, std::numeric_limits<int>::max());
        m.gems -= take;
    }
    else if (clicked == "retrieve" && fg == TECHNO_ORGANIC_ENGINE && m.collect != 0)
    {
        const int moved = std::min(m.collected, inventory_room(*p, m.collect));
        if (moved <= 0) return backpack_full(event, m.collect);
        modify_item_inventory(event, ::slot(m.collect, (short)moved));
        m.collected -= moved;
    }
    if (p->gems != before_gems)
    {
        bool saved = false;
        { db_transaction tx; if (tx) { p->persist(); world->save(); saved = tx.commit(); } }
        if (!saved) { p->gems = before_gems; m.gems = before_fuel; return on::ConsoleMessage(event.peer, "`4That could not be saved. Your Gems are kept.``"); }
        on::SetBux(event);
        security_record(*event.peer, "MACHINE_GEMS", std::format("world={} machine={} gems_inside={} change={}", world->name, fg, m.gems, before_gems - p->gems), false);
    }
    else world->save();
    send_tile_update(event, ::gamePacket{ .id = fg, .punch = at }, world->blocks[cord(x, y)], *world);
    show_machine(event, *world, at);
}
