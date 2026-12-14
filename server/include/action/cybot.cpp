#include "pch.hpp"
#include <unordered_map>
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "tools/social.hpp"
#include "tools/string.hpp"
#include "cybot.hpp"

namespace
{
    constexpr std::size_t MAX_COMMANDS = 20;

    struct bot { std::vector<short> cmds{}; bool active{}; };
    std::unordered_map<std::string, std::unordered_map<int, bot>> bots{}; // @note world -> tile

    std::unordered_map<int, bot> &bots_of(const std::string &world)
    {
        if (auto it = bots.find(world); it != bots.end()) return it->second;
        auto &m = bots[world];
        for (const auto &row : social::query(std::format("SELECT idx, cmds, active FROM world_cybot WHERE world = '{}'", social::esc(world))))
        {
            if (row.size() < 3) continue;
            bot b{};
            for (const std::string &c : readch(row[1], ','))
                if (const int id = std::atoi(c.c_str()); id > 0 && id_to_item((u_short)id).type == type::CYBLOCK_COMMAND && b.cmds.size() < MAX_COMMANDS)
                    b.cmds.push_back((short)id);
            b.active = row[2] == "1";
            m[std::atoi(row[0].c_str())] = b;
        }
        return m;
    }
    void save(const std::string &world, int index)
    {
        auto &m = bots_of(world);
        auto it = m.find(index);
        if (it == m.end() || (it->second.cmds.empty() && !it->second.active))
        {
            if (it != m.end()) m.erase(it);
            social::exec(std::format("DELETE FROM world_cybot WHERE world = '{}' AND idx = {}", social::esc(world), index));
            return;
        }
        std::string list{};
        for (short c : it->second.cmds) list += std::format("{}{}", list.empty() ? "" : ",", c);
        social::exec(std::format("INSERT INTO world_cybot (world, idx, cmds, active) VALUES ('{0}', {1}, '{2}', {3}) "
            "ON DUPLICATE KEY UPDATE cmds = '{2}', active = {3}", social::esc(world), index, list, it->second.active ? 1 : 0));
    }

    bool is_bot(short fg) { return id_to_item(fg).type == type::CYBLOCK_BOT; }
    /* "This CyBot can take up to 5 commands" at Level 1, "each level up allows the bot to take an extra 5 commands" */
    std::size_t capacity(short fg)
    {
        const std::string &n = id_to_item(fg).raw_name;
        const std::size_t at = n.rfind("Level ");
        const int level = at == std::string::npos ? 1 : std::clamp(std::atoi(n.c_str() + at + 6), 1, 4);
        return (std::size_t)level * 5;
    }
    int have(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : it->count;
    }
    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }
    void redraw(ENetEvent &event, ::world &world, int index)
    {
        send_tile_update(event, ::gamePacket{ .punch = ::pos{ (float)(index % 100), (float)(index / 100) } }, world.blocks[index], world);
    }
    /* Back into the backpack, or onto the floor in front of the bot */
    void give_back(ENetEvent &event, ::world &world, short id, int index)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const bool new_slot = std::ranges::find(p->slots, id, &::slot::id) == p->slots.end();
        if (!(new_slot && (int)p->slots.size() >= p->slot_size) && inventory_room(*p, id) >= 1) { modify_item_inventory(event, ::slot(id, 1)); return; }
        object_source = "CyBot";
        add_object(event, ::slot(id, 1), ::pos{ (index % 100) * 32.0f, (index / 100) * 32.0f }, world);
    }
    bool add_command(ENetEvent &event, ::world &world, int index, short cmd)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const short fg = world.blocks[index].fg;
        if (id_to_item(cmd).type != type::CYBLOCK_COMMAND) { say(event, "That's not a CyBot Command!"); return false; }
        if (have(*p, cmd) < 1) return false;
        bot &b = bots_of(world.name)[index];
        if (b.cmds.size() >= capacity(fg)) { say(event, std::format("This CyBot can only take `w{}`` commands!", capacity(fg))); return false; }
        modify_item_inventory(event, ::slot(cmd, -1));
        b.cmds.push_back(cmd);
        save(world.name, index);
        redraw(event, world, index);
        say(event, std::format("`w{}`` added (`w{}``/`w{}``).", id_to_item(cmd).raw_name, b.cmds.size(), capacity(fg)));
        return true;
    }

    void show(ENetEvent &event, ::world &world, int x, int y)
    {
        const int index = cord(x, y);
        const short fg = world.blocks[index].fg;
        const bot *b = nullptr;
        auto &m = bots_of(world.name);
        if (auto it = m.find(index); it != m.end()) b = &it->second;
        const std::size_t n = b ? b->cmds.size() : 0;
        std::string d = std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`w{}``|left|{}|\nadd_spacer|small|\n"
            "add_textbox|Commands: `w{}``/`w{}``. It runs them in order, over and over, while it is switched on.|left|\n"
            "add_textbox|Status: {}|left|\nadd_spacer|small|\n",
            id_to_item(fg).raw_name, fg, n, capacity(fg), b && b->active ? "`2Running``" : "`4Stopped``");
        if (n > 0)
        {
            d += "add_textbox|Tap a command to take it out:|left|\n";
            for (std::size_t k = 0; k < n; ++k)
                d += std::format("add_button_with_icon|cmd_{0}|`w{1}. {2}``|staticBlueFrame|{3}||\n", k, k + 1, id_to_item(b->cmds[k]).raw_name, b->cmds[k]);
            d += "add_button_with_icon||END_LIST|noflags|0||\n";
        }
        if (n < capacity(fg)) d += "add_item_picker|add_cmd|`wAdd a Command``|Choose a CyBot Command|\n";
        d += "add_spacer|small|\n";
        if (n > 0) d += std::format("add_button|{}|{}|noflags|0|0|\n", b && b->active ? "stop" : "start", b && b->active ? "`4Stop``" : "`2Start``");
        if (n > 0) d += "add_button|clear|`wTake all commands out``|noflags|0|0|\n";
        d += std::format("embed_data|tilex|{}\nembed_data|tiley|{}\nadd_quick_exit|\nend_dialog|cybot_edit|Close||\n", x, y);
        send_varlist(event.peer, { "OnDialogRequest", d });
    }
}

bool cybot_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y) || !is_bot(world.blocks[cord(x, y)].fg)) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const int index = cord(x, y);
    const short id = (short)packet.id;
    const bool mine = tile_access(world, *p, x, y) || p->role >= MODERATOR;
    if (id == 32)
    {
        if (!mine) { say(event, "This CyBot isn't yours!"); return true; }
        show(event, world, x, y);
        return true;
    }
    if (id == 18)
    {
        auto &m = bots_of(world.name);
        if (auto it = m.find(index); it != m.end() && !it->second.cmds.empty())
        {
            say(event, "Take its commands out first! (Wrench it.)"); // @note the commands applied are not lost with the bot
            return true;
        }
        return false;
    }
    if (id_to_item(id).type == type::CYBLOCK_COMMAND)
    {
        if (!mine) { say(event, "This CyBot isn't yours!"); return true; }
        add_command(event, world, index, id);
        return true;
    }
    return false;
}

void cybot_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;
    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || !is_bot(world->blocks[cord(x, y)].fg)) return;
    if (!tile_access(*world, *p, x, y) && p->role < MODERATOR) return;
    const int index = cord(x, y);
    const std::string clicked = hPipe["buttonClicked"];
    if (const std::string pick = hPipe["add_cmd"]; !pick.empty())
    {
        add_command(event, *world, index, (short)atoi(pick.c_str()));
        return show(event, *world, x, y);
    }
    auto &m = bots_of(world->name);
    auto it = m.find(index);
    if (it == m.end()) return;
    bot &b = it->second;
    if (clicked.starts_with("cmd_"))
    {
        const std::size_t k = (std::size_t)atoi(clicked.c_str() + 4);
        if (k >= b.cmds.size()) return;
        const short cmd = b.cmds[k];
        b.cmds.erase(b.cmds.begin() + (long)k);
        if (b.cmds.empty()) b.active = false;
        give_back(event, *world, cmd, index);
    }
    else if (clicked == "clear")
    {
        for (short cmd : b.cmds) give_back(event, *world, cmd, index);
        b.cmds.clear();
        b.active = false;
    }
    else if (clicked == "start" && !b.cmds.empty()) b.active = true;
    else if (clicked == "stop") b.active = false;
    else return;
    save(world->name, index);
    redraw(event, *world, index);
    show(event, *world, x, y);
}

void cybot_placed(const ::world &world, int index)
{
    auto &m = bots_of(world.name);
    if (m.contains(index))
    {
        m.erase(index);
        social::exec(std::format("DELETE FROM world_cybot WHERE world = '{}' AND idx = {}", social::esc(world.name), index));
    }
}

void write_cybot(::blob &blob, const ::world &world, int index)
{
    const bot *b = nullptr;
    auto &m = bots_of(world.name);
    if (auto it = m.find(index); it != m.end()) b = &it->second;
    const std::size_t n = b ? b->cmds.size() : 0;
    blob.u32((u_int)n);
    for (std::size_t k = 0; k < n; ++k)
    {
        blob.u32((u_int)b->cmds[k]); // @note +0x20: the command
        blob.u8(0);                  // @note +0x24
        blob.u32(0);                 // @note +0x18
        blob.u32(0);                 // @note +0x1c
        blob.i16(0);                 // @note +0x00: an empty u16-length string
    }
    blob.u32(0);                     // @note +0x58
    blob.u32(b && b->active && n > 0 ? 1u : 0u); // @note +0x64: running
}
