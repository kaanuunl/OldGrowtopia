#include "pch.hpp"
#include <unordered_map>
#include <optional>
#include "onVariant/ConsoleMessage.hpp"
#include "automate/scheduler.hpp"
#include "action/doors.hpp"
#include "tools/social.hpp"
#include "tools/string.hpp"
#include "adventure.hpp"

namespace
{
    constexpr short GATEWAY = 1682, PATH_MARKER = 1684, BRAZIER = 4704, BARRIER = 4706, TORCH = 1702;
    struct code { char letter; short item; };
    constexpr code CODES[] = { { 'I', 1698 }, { 'R', 1694 }, { 'T', 1702 }, { 'B', 1700 }, { 'K', 1696 }, { 'G', 4738 }, { 'P', 4716 } };
    constexpr int LINES = 5, BUTTONS = 5;

    bool is_adventure_item(short id) { return std::ranges::any_of(CODES, [&](const code &c) { return c.item == id; }); }
    short item_of(char letter) { for (const code &c : CODES) if (c.letter == std::toupper((u_char)letter)) return c.item; return 0; }

    std::unordered_map<int, std::pair<std::string, std::vector<short>>> held{}; // @note user -> {world, adventure items}

    std::vector<short> &held_by(const ::peer &p)
    {
        auto &h = held[p.user_id];
        if (h.first != p.recent_worlds.back()) h = { p.recent_worlds.back(), {} };
        return h.second;
    }
    bool has(const ::peer &p, short item) { return std::ranges::find(held_by(p), item) != held_by(p).end(); }

    struct gateway { std::array<std::string, LINES> story{}; std::array<std::string, BUTTONS> text{}; std::array<std::string, BUTTONS> dest{}; };

    gateway load_gateway(const std::string &world, int index)
    {
        gateway g{};
        for (const auto &r : social::query(std::format("SELECT story, options FROM world_gateway WHERE world = '{}' AND idx = {}", social::esc(world), index)))
        {
            if (r.size() < 2) continue;
            const std::vector<std::string> lines = readch(r[0], '\n');
            for (int i = 0; i < LINES && i < (int)lines.size(); ++i) g.story[i] = lines[i];
            const std::vector<std::string> opts = readch(r[1], '\n');
            for (int i = 0; i < BUTTONS && i < (int)opts.size(); ++i)
            {
                const std::size_t tab = opts[i].find('\t');
                g.text[i] = opts[i].substr(0, tab);
                if (tab != std::string::npos) g.dest[i] = opts[i].substr(tab + 1);
            }
        }
        return g;
    }

    std::string clean(std::string s, std::size_t max)
    {
        std::erase_if(s, [](char c) { return c == '|' || c == '\n' || c == '\r' || c == '\t'; });
        return s.substr(0, max);
    }

    /* Selector check: returns the visible text, or nothing when the conditions fail; `consume` gets the item a # line uses */
    std::optional<std::string> visible(const ::peer &p, const std::string &line, short *consume = nullptr)
    {
        if (line.empty()) return std::nullopt;
        if (line[0] == '&')
        {
            std::size_t i = 1;
            while (i + 1 < line.size() && (line[i] == '+' || line[i] == '-'))
            {
                const short item = item_of(line[i + 1]);
                if (!item || has(p, item) != (line[i] == '+')) return std::nullopt;
                i += 2;
            }
            return line.substr(i);
        }
        if ((line[0] == '+' || line[0] == '-' || line[0] == '#') && line.size() >= 2 && item_of(line[1]))
        {
            const short item = item_of(line[1]);
            const bool own = has(p, item);
            if ((line[0] == '-') ? own : !own) return std::nullopt;
            if (line[0] == '#' && consume) *consume = item;
            return line.substr(2);
        }
        return line;
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }

    /* Path Marker IDs: the marker is a sign-type block, so its ID can't live in the world's door records (those are saved with door tiles) */
    std::unordered_map<std::string, std::unordered_map<int, std::string>> markers{}; // @note world -> tile -> ID

    std::unordered_map<int, std::string> &markers_of(const std::string &world)
    {
        if (auto it = markers.find(world); it != markers.end()) return it->second;
        auto &m = markers[world];
        for (const auto &r : social::query(std::format("SELECT idx, id FROM world_path_marker WHERE world = '{}'", social::esc(world))))
            if (r.size() >= 2) m[std::atoi(r[0].c_str())] = r[1];
        return m;
    }

    ::door *door_at(::world &w, const ::pos &at)
    {
        auto it = std::ranges::find(w.doors, at, &::door::pos);
        return it == w.doors.end() ? nullptr : &*it;
    }

    void show_edit(ENetEvent &event, ::world &w, int x, int y)
    {
        const gateway g = load_gateway(w.name, cord(x, y));
        const ::door *d = door_at(w, ::pos{ x, y });
        std::string s = std::format("set_default_color|`o\nadd_label_with_icon|big|`wGateway To Adventure``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", GATEWAY, x, y);
        s += std::format("add_text_input|label|Label:|{}|100|\nadd_text_input|id|ID:|{}|11|\n", d ? d->label : "", d ? d->id : "");
        s += "add_smalltext|Story lines and buttons may start with a selector: `w+``/`w-`` (has / hasn't the item), `w#`` (a button that uses it up), `w&`` then several +X/-X. Items: I Golden Idol, R Rope, T Torch, B Banana, K Key, G Crystal Goblet, P Pineapple.|left|\n";
        for (int i = 0; i < LINES; ++i) s += std::format("add_text_input|story{}|Story {}:|{}|100|\n", i, i + 1, g.story[i]);
        for (int i = 0; i < BUTTONS; ++i)
            s += std::format("add_text_input|text{0}|Button {1}:|{2}|60|\nadd_text_input|dest{0}|Leads to (World:ID or :ID):|{3}|40|\n", i, i + 1, g.text[i], g.dest[i]);
        s += "end_dialog|adventure_edit|Cancel|OK|\n";
        send_varlist(event.peer, { "OnDialogRequest", s });
    }
}

bool adventure_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const short fg = world.blocks[cord(x, y)].fg;
    const bool access = tile_access(world, *p, x, y) || p->role >= MODERATOR;

    if (packet.id == 18 && is_adventure_item(fg) && !access)
    {
        auto &items = held_by(*p);
        if (std::ranges::find(items, fg) != items.end()) { say(event, std::format("You already have the `w{}``.", id_to_item(fg).raw_name)); return true; }
        items.push_back(fg);
        say(event, std::format("You picked up the `w{}``!", id_to_item(fg).raw_name));
        return true;
    }
    if (packet.id != 32) return false;
    if (fg == GATEWAY && access) { show_edit(event, world, x, y); return true; }
    if (fg == PATH_MARKER && access)
    {
        auto &m = markers_of(world.name);
        const std::string current = m.contains(cord(x, y)) ? m.at(cord(x, y)) : std::string{};
        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`wPath Marker``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n"
            "add_textbox|Doors can lead to this marker by its ID, though you can't travel from it.|left|\nadd_text_input|id|ID:|{}|11|\nend_dialog|path_marker|Cancel|OK|\n",
            PATH_MARKER, x, y, current) });
        return true;
    }
    return false;
}

bool adventure_gateway(ENetEvent &event, ::world &world, const ::pos &at)
{
    if (world.blocks[cord((int)at.x, (int)at.y)].fg != GATEWAY) return false;
    const ::peer *p = static_cast<::peer*>(event.peer->data);
    const gateway g = load_gateway(world.name, cord((int)at.x, (int)at.y));
    if (std::ranges::all_of(g.text, [](const std::string &t) { return t.empty(); }) && std::ranges::all_of(g.story, [](const std::string &t) { return t.empty(); })) return false; // @note not set up: an ordinary door
    release_door_zoom(event);
    std::string s = std::format("set_default_color|`o\nadd_label_with_icon|big|`wGateway To Adventure``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", GATEWAY, (int)at.x, (int)at.y);
    for (const std::string &line : g.story) if (const auto text = visible(*p, line)) s += std::format("add_textbox|{}|left|\n", *text);
    int shown = 0;
    for (int i = 0; i < BUTTONS; ++i)
        if (!g.text[i].empty())
            if (const auto text = visible(*p, g.text[i])) { s += std::format("add_button|go_{}|{}|noflags|0|0|\n", i, *text); ++shown; }
    if (!shown) s += "add_textbox|`6There's no way forward... yet.``|left|\n";
    s += "end_dialog|adventure_gateway|Close||\n";
    send_varlist(event.peer, { "OnDialogRequest", s });
    return true;
}

void adventure_step(ENetEvent &event, ::world &world)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const ::pos tile = p->pos.by_32(true);
    if (!in_world((int)tile.x, (int)tile.y) || world.blocks[cord((int)tile.x, (int)tile.y)].fg != BRAZIER) return;
    auto &items = held_by(*p);
    auto torch = std::ranges::find(items, TORCH);
    if (torch == items.end()) return;
    items.erase(torch); // @note "their torch is used up"
    say(event, "`5The braziers blaze up!`` The barriers shift - for 10 seconds.");
    /* Just for this player: braziers lit, barriers the other way round */
    const auto show = [](ENetEvent &e, ::world &w, bool flipped) {
        for (int i = 0; i < (int)w.blocks.size(); ++i)
        {
            const short fg = w.blocks[i].fg;
            if (fg != BARRIER && fg != BRAZIER) continue;
            ::block b = w.blocks[i];
            if (flipped) { if (fg == BARRIER) b.state[2] ^= S_TOGGLE; else b.state[2] |= S_TOGGLE; }
            send_tile_update(e, ::gamePacket{ .id = fg, .punch = ::pos{ i % 100, i / 100 } }, b, w);
        }
    };
    show(event, world, true);
    const int uid = p->user_id;
    const std::string name = world.name;
    scheduler::after(10, [uid, name, show]() {
        for (ENetPeer &peer : std::span(host->peers, host->peerCount))
        {
            if (peer.state != ENET_PEER_STATE_CONNECTED || !peer.data) continue;
            const ::peer *o = static_cast<::peer*>(peer.data);
            if (o->user_id != uid || o->recent_worlds.back() != name || o->netid == 0) continue;
            auto w = std::ranges::find(worlds, name, &::world::name);
            if (w == worlds.end()) return;
            ENetEvent e{ .peer = &peer };
            show(e, *w, false);
        }
    });
}

bool path_marker_with_id(const ::world &world, std::string_view id, ::pos &at)
{
    if (id.empty()) return false;
    for (const auto &[index, mid] : markers_of(world.name))
    {
        if (index < 0 || index >= (int)world.blocks.size() || world.blocks[index].fg != PATH_MARKER) continue;
        if (std::ranges::equal(mid, id, [](char a, char b) { return std::toupper((u_char)a) == std::toupper((u_char)b); })) { at = ::pos{ index % 100, index / 100 }; return true; }
    }
    return false;
}

void adventure_left(const ::peer &p)
{
    held.erase(p.user_id);
}

void adventure_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->recent_worlds.back().empty()) return;
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    const int index = cord(x, y);
    const short fg = w->blocks[index].fg;
    const std::string dialog = hPipe["dialog_name"];

    if (dialog == "adventure_gateway" && fg == GATEWAY)
    {
        const std::string clicked = hPipe["buttonClicked"];
        if (!clicked.starts_with("go_")) return;
        const int i = std::atoi(clicked.c_str() + 3);
        if (i < 0 || i >= BUTTONS) return;
        const gateway g = load_gateway(w->name, index);
        short consume = 0;
        if (g.text[i].empty() || !visible(*p, g.text[i], &consume)) return;
        if (consume) std::erase(held_by(*p), consume);
        ::door way{ "", g.dest[i], "", ::pos{ x, y } };
        go_through_door(event, *w, &way);
        return;
    }
    if (!tile_access(*w, *p, x, y) && p->role < MODERATOR) return;
    if (dialog == "adventure_edit" && fg == GATEWAY)
    {
        std::string story{}, options{};
        for (int i = 0; i < LINES; ++i) story += (i ? "\n" : "") + clean(hPipe[std::format("story{}", i)], 100);
        for (int i = 0; i < BUTTONS; ++i) options += (i ? "\n" : "") + clean(hPipe[std::format("text{}", i)], 60) + "\t" + clean(hPipe[std::format("dest{}", i)], 40);
        social::exec(std::format("INSERT INTO world_gateway (world, idx, story, options) VALUES ('{0}', {1}, '{2}', '{3}') ON DUPLICATE KEY UPDATE story = '{2}', options = '{3}'",
            social::esc(w->name), index, social::esc(story), social::esc(options)));
        ::door *d = door_at(*w, ::pos{ x, y });
        if (!d) { w->doors.emplace_back(::door("", "", "", ::pos{ x, y })); d = &w->doors.back(); }
        d->label = clean(hPipe["label"], 100);
        d->id = clean(hPipe["id"], 11);
        w->save();
        ::block &b = w->blocks[index];
        send_tile_update(event, ::gamePacket{ .id = b.fg, .punch = ::pos{ x, y } }, b, *w);
        return;
    }
    if (dialog == "path_marker" && fg == PATH_MARKER)
    {
        const std::string id = clean(hPipe["id"], 11);
        auto &m = markers_of(w->name);
        if (id.empty()) { m.erase(index); social::exec(std::format("DELETE FROM world_path_marker WHERE world = '{}' AND idx = {}", social::esc(w->name), index)); }
        else
        {
            m[index] = id;
            social::exec(std::format("INSERT INTO world_path_marker (world, idx, id) VALUES ('{0}', {1}, '{2}') ON DUPLICATE KEY UPDATE id = '{2}'", social::esc(w->name), index, social::esc(id)));
        }
        say(event, id.empty() ? std::string{"The marker has no ID now."} : std::format("Doors with `w:{}`` lead here now.", id));
    }
}
