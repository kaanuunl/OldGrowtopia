#include "pch.hpp"
#include "tools/social.hpp"
#include "security_camera.hpp"

namespace
{
    constexpr int MAX_CAMERAS = 8;
    constexpr int SHOW_TAKE = 1, SHOW_DROP = 2, SHOW_ENTER = 4, SHOW_EXIT = 8, HIDE_OWNER = 16, HIDE_ADMINS = 32, HIDE_NO_ACCESS = 64;
    constexpr int DEFAULT_FLAGS = SHOW_TAKE | SHOW_DROP | SHOW_ENTER | SHOW_EXIT;
    constexpr int KEEP = 100; // @note entries kept a world

    bool is_camera(short fg) { return fg > 0 && id_to_item(fg).type == type::CCTV; }

    int flags_of(const std::string &world, int index)
    {
        for (const auto &row : social::query(std::format("SELECT flags FROM world_cctv WHERE world = '{}' AND idx = {}", social::esc(world), index)))
            if (!row.empty()) return std::atoi(row[0].c_str());
        return DEFAULT_FLAGS;
    }

    std::string when(long long t)
    {
        const std::time_t tt = (std::time_t)t;
        std::tm tm{};
        gmtime_r(&tt, &tm);
        char buf[32]{};
        std::strftime(buf, sizeof buf, "%d %b %H:%M", &tm);
        return buf;
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }

    void show(ENetEvent &event, ::world &w, int x, int y)
    {
        const int index = cord(x, y), flags = flags_of(w.name, index);
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wSecurity Camera``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", w.blocks[index].fg, x, y);
        std::string lines{};
        int shown = 0;
        for (const auto &row : social::query(std::format("SELECT kind, growid, item, count, at, rel FROM world_cctv_log WHERE world = '{}' ORDER BY id DESC LIMIT {}", social::esc(w.name), KEEP)))
        {
            if (row.size() < 6 || shown >= 25) continue;
            const int kind = std::atoi(row[0].c_str()), rel = std::atoi(row[5].c_str()); // @note rel: 0 owner, 1 admin, 2 no access
            if (!(flags & kind)) continue;
            if ((rel == 0 && (flags & HIDE_OWNER)) || (rel == 1 && (flags & HIDE_ADMINS)) || (rel == 2 && (flags & HIDE_NO_ACCESS))) continue;
            const short item = (short)std::atoi(row[2].c_str());
            const std::string t = when(std::atoll(row[4].c_str()));
            if (kind == SHOW_ENTER) lines += std::format("add_smalltext|`5{}`` `w{}`` entered.|left|\n", t, row[1]);
            else if (kind == SHOW_EXIT) lines += std::format("add_smalltext|`5{}`` `w{}`` left.|left|\n", t, row[1]);
            else lines += std::format("add_smalltext|`5{}`` `w{}`` {} `w{} {}``.|left|\n", t, row[1], kind == SHOW_TAKE ? "took" : "dropped", row[3], id_to_item(item).raw_name);
            ++shown;
        }
        d += lines.empty() ? "add_textbox|Nothing recorded yet.|left|\n" : lines;
        d += "add_spacer|small|\n";
        d += std::format("add_checkbox|take|Show item taking|{}\n", (flags & SHOW_TAKE) ? 1 : 0);
        d += std::format("add_checkbox|drop|Show item dropping|{}\n", (flags & SHOW_DROP) ? 1 : 0);
        d += std::format("add_checkbox|enter|Show people entering|{}\n", (flags & SHOW_ENTER) ? 1 : 0);
        d += std::format("add_checkbox|exit|Show people exiting|{}\n", (flags & SHOW_EXIT) ? 1 : 0);
        d += std::format("add_checkbox|no_owner|Don't show owner|{}\n", (flags & HIDE_OWNER) ? 1 : 0);
        d += std::format("add_checkbox|no_admins|Don't show admins|{}\n", (flags & HIDE_ADMINS) ? 1 : 0);
        d += std::format("add_checkbox|no_others|Don't show people without access|{}\n", (flags & HIDE_NO_ACCESS) ? 1 : 0);
        d += "end_dialog|security_camera|Close|Apply|\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }
}

void cctv_record(const ::world &world, const ::peer &p, cctv_event what, short item, int count)
{
    if (!std::ranges::any_of(world.blocks, [](const ::block &b) { return is_camera(b.fg); })) return;
    if (p.growid.empty() || p.silent) return; // @note invisible staff leave no trace
    const int rel = p.user_id == world.owner ? 0 : std::ranges::find(world.access, p.user_id) != world.access.end() ? 1 : 2;
    social::exec(std::format("INSERT INTO world_cctv_log (world, kind, growid, item, count, at, rel) VALUES ('{}', {}, '{}', {}, {}, {}, {})",
        social::esc(world.name), (int)what, social::esc(p.growid), item, count, (long long)std::time(nullptr), rel));
    social::exec(std::format("DELETE FROM world_cctv_log WHERE world = '{0}' AND id NOT IN (SELECT id FROM (SELECT id FROM world_cctv_log WHERE world = '{0}' ORDER BY id DESC LIMIT {1}) keep)",
        social::esc(world.name), KEEP));
}

bool cctv_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    const short fg = world.blocks[cord(x, y)].fg;
    if (packet.id > 0 && is_camera((short)packet.id) && fg == 0)
    {
        if (std::ranges::count_if(world.blocks, [](const ::block &b) { return is_camera(b.fg); }) >= MAX_CAMERAS)
        {
            say(event, "You may have up to 8 Security Cameras in a world.");
            return true;
        }
        return false;
    }
    if (packet.id != 32 || !is_camera(fg)) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!tile_access(world, *p, x, y) && p->role < MODERATOR) { say(event, "This camera is watching you."); return true; }
    show(event, world, x, y);
    return true;
}

void cctv_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->recent_worlds.back().empty()) return;
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || !is_camera(w->blocks[cord(x, y)].fg)) return;
    if (!tile_access(*w, *p, x, y) && p->role < MODERATOR) return;
    int flags = 0;
    if (hPipe["take"] == "1") flags |= SHOW_TAKE;
    if (hPipe["drop"] == "1") flags |= SHOW_DROP;
    if (hPipe["enter"] == "1") flags |= SHOW_ENTER;
    if (hPipe["exit"] == "1") flags |= SHOW_EXIT;
    if (hPipe["no_owner"] == "1") flags |= HIDE_OWNER;
    if (hPipe["no_admins"] == "1") flags |= HIDE_ADMINS;
    if (hPipe["no_others"] == "1") flags |= HIDE_NO_ACCESS;
    social::exec(std::format("INSERT INTO world_cctv (world, idx, flags) VALUES ('{0}', {1}, {2}) ON DUPLICATE KEY UPDATE flags = {2}", social::esc(w->name), cord(x, y), flags));
}
