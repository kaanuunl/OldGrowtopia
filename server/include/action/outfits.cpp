#include "pch.hpp"
#include <unordered_map>
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "commands/punch.hpp" // @note get_punch_id()
#include "tools/social.hpp"
#include "tools/string.hpp"
#include "outfits.hpp"

namespace
{
    constexpr int SLOTS = 9; // @note hair, shirt, legs, feet, face, hand, back, head, charm

    struct outfit { std::array<short, SLOTS> worn{}; std::string text{}; };
    std::unordered_map<std::string, std::unordered_map<int, outfit>> outfits{}; // @note world -> tile

    std::unordered_map<int, outfit> &outfits_of(const std::string &world)
    {
        if (auto it = outfits.find(world); it != outfits.end()) return it->second;
        auto &m = outfits[world];
        for (const auto &row : social::query(std::format("SELECT idx, clothes, text FROM world_outfit WHERE world = '{}'", social::esc(world))))
        {
            if (row.size() < 3) continue;
            outfit o{};
            const std::vector<std::string> ids = readch(row[1], ',');
            for (int s = 0; s < SLOTS && s < (int)ids.size(); ++s)
                if (const int id = std::atoi(ids[s].c_str()); id > 0 && id_to_item((u_short)id).cloth_type == s) o.worn[s] = (short)id;
            o.text = row[2].substr(0, 128);
            m[std::atoi(row[0].c_str())] = o;
        }
        return m;
    }

    bool empty(const outfit &o) { return std::ranges::all_of(o.worn, [](short id) { return id == 0; }); }

    void save(const std::string &world, int index)
    {
        auto &m = outfits_of(world);
        auto it = m.find(index);
        if (it == m.end() || (empty(it->second) && it->second.text.empty()))
        {
            if (it != m.end()) m.erase(it);
            social::exec(std::format("DELETE FROM world_outfit WHERE world = '{}' AND idx = {}", social::esc(world), index));
            return;
        }
        std::string list{};
        for (int s = 0; s < SLOTS; ++s) list += std::format("{}{}", s ? "," : "", it->second.worn[s]);
        social::exec(std::format("INSERT INTO world_outfit (world, idx, clothes, text) VALUES ('{0}', {1}, '{2}', '{3}') "
            "ON DUPLICATE KEY UPDATE clothes = '{2}', text = '{3}'", social::esc(world), index, list, social::esc(it->second.text)));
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

    int have(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : it->count;
    }

    /* The backpack can take these items (one each), counting the ones that leave first */
    bool fits(const ::peer &p, const std::vector<short> &in, const std::vector<short> &out)
    {
        std::unordered_map<short, int> after{};
        for (const ::slot &s : p.slots) after[s.id] = s.count;
        for (short id : out) if (--after[id] <= 0) after.erase(id);
        for (short id : in) if (++after[id] > 200) return false;
        return (int)after.size() <= p.slot_size;
    }

    void dressed(ENetEvent &event, ::peer &p)
    {
        p.update_effects();
        if (const u_short punch = get_punch_id((u_int)p.clothing[clothing::HAND]); punch != 0 && !p.hand_owns_punch()) p.punch_effect = punch;
        on::SetClothing(*event.peer);
    }

    /* "Phone Booths are now only usable by the lock's actual owner" (Superhero Pack update); an unlocked world: anyone */
    bool booth_user(const ::world &w, const ::peer &p) { return w.owner == 0 || is_world_owner(w, p) || world_staff_override(w, p); }

    void swap_outfit(ENetEvent &event, ::world &w, int index)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        outfit &o = outfits_of(w.name)[index];
        std::vector<short> out{}, in{};
        std::array<short, SLOTS> worn{};
        /*
          In a world nobody owns anyone may use the booth: an untradeable piece
          left in it would pass to the next player (a way around "untradeable").
          There it stays on its wearer; whatever the booth holds for that slot
          stays in the booth.
        */
        const bool shared = w.owner == 0;
        std::array<bool, SLOTS> kept{};
        for (int s = 0; s < SLOTS; ++s)
        {
            const short id = (short)p->clothing[s];
            if (shared && id > 0 && (id_to_item(id).cat & CAT_UNTRADEABLE)) { kept[s] = true; worn[s] = o.worn[s]; continue; }
            if (id > 0 && have(*p, id) > 0) { worn[s] = id; out.push_back(id); }
            if (o.worn[s] > 0) in.push_back(o.worn[s]);
        }
        if (out.empty() && in.empty()) return say(event, "Wear some clothes, then hop in to store them!");
        if (!fits(*p, in, out)) return backpack_full(event, 0, "Make room for the outfit in the booth.");
        for (short id : out) modify_item_inventory(event, ::slot(id, -1));
        for (short id : in) modify_item_inventory(event, ::slot(id, 1));
        for (int s = 0; s < SLOTS; ++s) if (!kept[s]) p->clothing[s] = (float)o.worn[s];
        o.worn = worn;
        save(w.name, index);
        dressed(event, *p);
        p->persist();
        refresh(event, w, index);
        say(event, "`5Presto-Change-o!``");
    }

    void show_booth(ENetEvent &event, ::world &w, int x, int y)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const auto &m = outfits_of(w.name);
        const auto it = m.find(cord(x, y));
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wPhone Booth``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", 2208, x, y);
        d += "add_textbox|Hop inside with a punch to swap your entire outfit with the outfit stored inside. Presto-Change-o!|left|\n";
        if (it == m.end() || empty(it->second)) d += "add_textbox|`6It's empty.``|left|\nend_dialog|phone_booth|Close||\n";
        else
        {
            for (short id : it->second.worn) if (id > 0) d += std::format("add_label_with_icon|small|`w{}``|left|{}|\n", id_to_item(id).raw_name, id);
            d += booth_user(w, *p) ? "end_dialog|phone_booth|Close|Empty it|\n" : "end_dialog|phone_booth|Close||\n";
        }
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    void show_mannequin(ENetEvent &event, ::world &w, int x, int y)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        auto &m = outfits_of(w.name);
        const outfit none{};
        const outfit &o = m.contains(cord(x, y)) ? m.at(cord(x, y)) : none;
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wMannequin``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", w.blocks[cord(x, y)].fg, x, y);
        d += std::format("add_text_input|text|Sign:|{}|128|\n", o.text);
        bool any = false;
        for (int s = 0; s < SLOTS; ++s)
            if (o.worn[s] > 0) { if (!any) d += "add_textbox|It's wearing (tap to take off):|left|\n"; any = true; d += std::format("add_button_with_icon|off_{}|`w{}``|staticBlueFrame|{}||\n", s, id_to_item(o.worn[s]).raw_name, o.worn[s]); }
        if (any) d += "add_button_with_icon||END_LIST|noflags|0||\n";
        int n = 0;
        for (const ::slot &sl : p->slots)
        {
            const ::item &it = id_to_item(sl.id);
            if (sl.count <= 0 || it.cloth_type >= SLOTS || it.type != type::CLOTHING || (it.cat & CAT_UNTRADEABLE)) continue;
            if (n++ == 0) d += "add_textbox|Dress it (tap a piece of clothing):|left|\n";
            d += std::format("add_button_with_icon|on_{0}|`w{1}``|staticBlueFrame|{0}||\n", sl.id, it.raw_name);
            if (n >= 40) break;
        }
        if (n) d += "add_button_with_icon||END_LIST|noflags|0||\n";
        d += "end_dialog|mannequin|Close|Apply|\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    ::world *world_of(const ::peer &p)
    {
        if (p.netid == 0 || p.recent_worlds.back().empty()) return nullptr;
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it == worlds.end() ? nullptr : &*it;
    }
}

void write_phone_booth(::blob &blob, const ::world &world, int index)
{
    auto &m = outfits_of(world.name);
    const auto it = m.find(index);
    for (int s = 0; s < SLOTS; ++s) blob.i16(it == m.end() ? 0 : it->second.worn[s]);
}

void write_mannequin(::blob &blob, const ::world &world, int index)
{
    auto &m = outfits_of(world.name);
    const auto it = m.find(index);
    const std::string text = it == m.end() ? std::string{} : it->second.text;
    blob.i16((short)text.size());
    for (char c : text) blob.u8((u_char)c);
    blob.u8(0);
    blob.u32(0);
    for (int s = 0; s < SLOTS; ++s) blob.i16(it == m.end() ? 0 : it->second.worn[s]);
}

void outfit_cleared(const ::world &world, int index)
{
    outfits_of(world.name).erase(index);
    save(world.name, index);
}

bool outfit_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    const int index = cord(x, y);
    const ::item &item = id_to_item(world.blocks[index].fg);
    if (item.type != type::BOOTH && item.type != type::MANNEQUIN) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const auto &m = outfits_of(world.name);
    const bool holds = m.contains(index) && !empty(m.at(index));

    if (item.type == type::BOOTH)
    {
        if (packet.id == 32) { show_booth(event, world, x, y); return true; }
        if (packet.id != 18) return false;
        if (p->pos.by_32(true) == packet.punch) // @note "Hop inside with a punch"
        {
            if (!booth_user(world, *p)) { say(event, "Only the world owner can use this Phone Booth."); return true; }
            swap_outfit(event, world, index);
            return true;
        }
        if (holds) { say(event, "Empty the Phone Booth first (wrench it)."); return true; }
        return false;
    }
    /* Mannequin */
    if (packet.id == 32)
    {
        if (!tile_access(world, *p, x, y) && p->role < MODERATOR)
        {
            const outfit none{};
            const outfit &o = holds || m.contains(index) ? m.at(index) : none;
            say(event, o.text.empty() ? std::string{"A well-dressed mannequin."} : o.text);
            return true;
        }
        show_mannequin(event, world, x, y);
        return true;
    }
    if (packet.id == 18 && holds) { say(event, "Take the clothes off the mannequin first (wrench it)."); return true; }
    return false;
}

void phone_booth_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    ::world *w = p ? world_of(*p) : nullptr;
    if (!w) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || id_to_item(w->blocks[cord(x, y)].fg).type != type::BOOTH || !booth_user(*w, *p)) return;
    const int index = cord(x, y);
    outfit &o = outfits_of(w->name)[index];
    std::vector<short> in{};
    for (short id : o.worn) if (id > 0) in.push_back(id);
    if (in.empty()) return;
    if (!fits(*p, in, {})) return backpack_full(event, 0, "Make room for the outfit in the booth.");
    for (short id : in) modify_item_inventory(event, ::slot(id, 1));
    o.worn = {};
    save(w->name, index);
    p->persist();
    refresh(event, *w, index);
    say(event, "You empty the Phone Booth.");
}

void mannequin_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    ::world *w = p ? world_of(*p) : nullptr;
    if (!w) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || id_to_item(w->blocks[cord(x, y)].fg).type != type::MANNEQUIN) return;
    if (!tile_access(*w, *p, x, y) && p->role < MODERATOR) return;
    const int index = cord(x, y);
    outfit &o = outfits_of(w->name)[index];
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked.starts_with("on_"))
    {
        const short id = (short)std::atoi(clicked.c_str() + 3);
        const ::item &it = id_to_item(id);
        if (it.type != type::CLOTHING || it.cloth_type >= SLOTS || have(*p, id) <= 0) return;
        /* Anyone with access can take a mannequin's clothes: an untradeable piece on it would change hands (like Display Blocks, it is refused) */
        if (it.cat & CAT_UNTRADEABLE) return say(event, "You can't put untradeable items on a mannequin.");
        const short old = o.worn[it.cloth_type];
        if (old > 0 && !fits(*p, { old }, { id })) return backpack_full(event, old, "Make room for what the mannequin wears.");
        modify_item_inventory(event, ::slot(id, -1));
        if (old > 0) modify_item_inventory(event, ::slot(old, 1));
        o.worn[it.cloth_type] = id;
        if ((short)p->clothing[it.cloth_type] == id && have(*p, id) <= 0) { p->clothing[it.cloth_type] = 0; dressed(event, *p); }
    }
    else if (clicked.starts_with("off_"))
    {
        const int s = std::atoi(clicked.c_str() + 4);
        if (s < 0 || s >= SLOTS || o.worn[s] <= 0) return;
        if (!fits(*p, { o.worn[s] }, {})) return backpack_full(event, o.worn[s], "Make room for it.");
        modify_item_inventory(event, ::slot(o.worn[s], 1));
        o.worn[s] = 0;
    }
    else
    {
        std::string text = hPipe["text"];
        std::erase_if(text, [](char c) { return c == '|' || c == '\n' || c == '\r'; });
        o.text = text.substr(0, 128);
    }
    save(w->name, index);
    p->persist();
    refresh(event, *w, index);
}
