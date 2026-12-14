#include "pch.hpp"
#include <unordered_map>
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "tools/social.hpp"
#include "tools/string.hpp"
#include "tools/security.hpp"
#include "fish_tank.hpp"

namespace
{
    constexpr short TANK_PORT_ID = 3002, FISH_TANK_ID = 3004;
    constexpr std::size_t MAX_FISH = 10; // @note "A Fish Tank Port can hold at most 10 fishes." (wiki)

    struct tank { std::vector<std::pair<short, short>> fish{}; bool glow{}; }; // @note {fish, pounds}
    std::unordered_map<std::string, std::unordered_map<int, tank>> tanks{};    // @note world -> tile

    std::unordered_map<int, tank> &tanks_of(const std::string &world)
    {
        if (auto it = tanks.find(world); it != tanks.end()) return it->second;
        auto &m = tanks[world];
        for (const auto &row : social::query(std::format("SELECT idx, fish, glow FROM world_fish_tank WHERE world = '{}'", social::esc(world))))
        {
            if (row.size() < 3) continue;
            tank t{};
            for (const std::string &e : readch(row[1], ','))
            {
                const std::vector<std::string> f = readch(e, ':');
                if (f.size() != 2) continue;
                const int id = std::atoi(f[0].c_str()), lb = std::atoi(f[1].c_str());
                if (id > 0 && lb > 0 && id_to_item((u_short)id).type == type::FISH && t.fish.size() < MAX_FISH) t.fish.emplace_back((short)id, (short)lb);
            }
            t.glow = row[2] == "1";
            m[std::atoi(row[0].c_str())] = t;
        }
        return m;
    }

    void save(const std::string &world, int index)
    {
        auto &m = tanks_of(world);
        auto it = m.find(index);
        if (it == m.end() || (it->second.fish.empty() && !it->second.glow))
        {
            if (it != m.end()) m.erase(it);
            social::exec(std::format("DELETE FROM world_fish_tank WHERE world = '{}' AND idx = {}", social::esc(world), index));
            return;
        }
        std::string list{};
        for (const auto &[id, lb] : it->second.fish) list += std::format("{}{}:{}", list.empty() ? "" : ",", id, lb);
        social::exec(std::format("INSERT INTO world_fish_tank (world, idx, fish, glow) VALUES ('{0}', {1}, '{2}', {3}) "
            "ON DUPLICATE KEY UPDATE fish = '{2}', glow = {3}", social::esc(world), index, list, it->second.glow ? 1 : 0));
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }

    void refresh(ENetEvent &event, ::world &w, int index)
    {
        ::block &b = w.blocks[index];
        send_tile_update(event, ::gamePacket{ .id = b.fg, .punch = ::pos{ index % 100, index / 100 } }, b, w);
    }

    void show(ENetEvent &event, ::world &w, int x, int y)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const bool owner = is_world_owner(w, *p) || world_staff_override(w, *p);
        const tank empty{};
        auto &m = tanks_of(w.name);
        const tank &t = m.contains(cord(x, y)) ? m.at(cord(x, y)) : empty;
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wFish Tank Port``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", TANK_PORT_ID, x, y);
        d += std::format("add_textbox|`w{}``/{} fish swim in this tank.|left|\n", t.fish.size(), MAX_FISH);
        for (std::size_t k = 0; k < t.fish.size(); ++k)
        {
            const auto &[id, lb] = t.fish[k];
            if (owner) d += std::format("add_button_with_icon|out_{}|`w{} lb {}``|staticBlueFrame|{}||\n", k, lb, id_to_item(id).raw_name, id);
            else d += std::format("add_label_with_icon|small|`w{} lb {}``|left|{}|\n", lb, id_to_item(id).raw_name, id);
        }
        if (owner && !t.fish.empty()) d += "add_button_with_icon||END_LIST|noflags|0||\nadd_smalltext|Tap a fish to take it out.|left|\n";
        if (owner)
        {
            d += "add_spacer|small|\n";
            int n = 0;
            if (t.fish.size() < MAX_FISH)
                for (const ::slot &s : p->slots)
                    if (s.count > 0 && id_to_item(s.id).type == type::FISH)
                    {
                        if (n++ == 0) d += "add_textbox|Put a fish in:|left|\n";
                        d += std::format("add_button_with_icon|in_{0}|`w{1} lb {2}``|staticBlueFrame|{0}||\n", s.id, s.count, id_to_item(s.id).raw_name);
                    }
            if (n) d += "add_button_with_icon||END_LIST|noflags|0||\n";
            else if (t.fish.size() < MAX_FISH) d += "add_textbox|`6You have no fish to put in. Go catch some!``|left|\n";
            d += std::format("add_checkbox|glow|Perfect fish glow|{}\n", t.glow ? 1 : 0);
            d += "end_dialog|fish_tank|Close|Apply|\n";
        }
        else d += "add_textbox|Only the world owner can mess with fishies!|left|\nend_dialog|fish_tank|Close||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }
}

void write_fish_tank(::blob &blob, const ::world &world, int index)
{
    auto &m = tanks_of(world.name);
    const auto it = m.find(index);
    const tank empty{};
    const tank &t = it == m.end() ? empty : it->second;
    blob.u8(t.glow ? 1 : 0);
    blob.u32((u_int)(t.fish.size() * 2));
    for (const auto &[id, lb] : t.fish) { blob.u32((u_int)id); blob.u32((u_int)lb); }
}

void fish_tank_placed(const ::world &world, int index)
{
    tanks_of(world.name).erase(index);
    save(world.name, index);
}

bool fish_tank_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const int index = cord(x, y);
    if (world.blocks[index].fg != TANK_PORT_ID)
    {
        /* "You can only place this on a fish tank." */
        if (packet.id == TANK_PORT_ID && world.blocks[index].fg == 0 && world.blocks[index].bg != FISH_TANK_ID)
        {
            say(event, "You can only place this on a fish tank.");
            return true;
        }
        return false;
    }
    const bool owner = is_world_owner(world, *p) || world_staff_override(world, *p);
    if (packet.id == 32) { show(event, world, x, y); return true; }
    if (packet.id == 18)
    {
        if (!owner) { say(event, "Only the world owner can mess with fishies!"); return true; } // @note no damage
        auto &m = tanks_of(world.name);
        if (auto it = m.find(index); it != m.end() && !it->second.fish.empty()) { say(event, "Take the fish out before breaking the port!"); return true; }
        return false;
    }
    return false;
}

void fish_tank_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->recent_worlds.back().empty()) return;
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || w->blocks[cord(x, y)].fg != TANK_PORT_ID) return;
    if (!is_world_owner(*w, *p) && !world_staff_override(*w, *p)) return;
    const int index = cord(x, y);
    tank &t = tanks_of(w->name)[index];
    const std::string clicked = hPipe["buttonClicked"];

    if (clicked.starts_with("in_"))
    {
        const short fish = (short)std::atoi(clicked.c_str() + 3);
        auto slot = std::ranges::find(p->slots, fish, &::slot::id);
        if (slot == p->slots.end() || slot->count <= 0 || id_to_item(fish).type != type::FISH) return;
        if (t.fish.size() >= MAX_FISH) { say(event, "The tank is full! It holds 10 fish."); return; }
        const short lb = slot->count; // @note a fish goes in whole (its pounds)
        modify_item_inventory(event, ::slot(fish, (short)-lb));
        t.fish.emplace_back(fish, lb);
        say(event, std::format("In goes your `w{} lb {}``!", lb, id_to_item(fish).raw_name));
    }
    else if (clicked.starts_with("out_"))
    {
        const std::size_t k = (std::size_t)std::atoi(clicked.c_str() + 4);
        if (k >= t.fish.size()) return;
        const auto [fish, lb] = t.fish[k];
        if (std::ranges::find(p->slots, fish, &::slot::id) != p->slots.end()) { say(event, std::format("You already have a `w{}`` in your backpack!", id_to_item(fish).raw_name)); return; }
        if ((int)p->slots.size() >= p->slot_size || inventory_room(*p, fish) < lb) { backpack_full(event, fish, "Make room for your fish."); return; }
        modify_item_inventory(event, ::slot(fish, lb));
        t.fish.erase(t.fish.begin() + (std::ptrdiff_t)k);
        say(event, std::format("You take out your `w{} lb {}``.", lb, id_to_item(fish).raw_name));
    }
    else
    {
        /* Apply: the glow checkbox */
        if (hPipe["glow"].empty()) return;
        t.glow = hPipe["glow"] == "1";
    }
    security_record(*event.peer, "FISH_TANK_ID", std::format("world={} tile={} fish={} glow={}", w->name, index, t.fish.size(), t.glow), false);
    save(w->name, index);
    p->persist();
    refresh(event, *w, index);
}
