#include "pch.hpp"
#include <cctype>
#include <ctime>
#include <map>

#include "tools/social.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/CountryState.hpp"
#include "commands/weather.hpp"
#include "action/dialog_return/weather.hpp"
#include "action/growch.hpp"

#include "renderworld.hpp"

/*
  /renderworld (Growtopia).

  The owner of a World Locked world takes a picture of it for the website:
  the game asks first (the picture is public, and everyone with access is
  shown under it), then keeps a snapshot of the blocks - foreground and
  background of every tile, the sky, the owner and the access list - in
  `world_render`. The site draws the picture from that snapshot at
  /worlds/<name>.png (src/app/worlds/[file]/route.ts), so it shows the world
  as it was at that moment, as in Growtopia. A world can be rendered once a
  day.
*/
namespace
{
    constexpr std::time_t RENDER_COOLDOWN = 24 * 60 * 60; // @note Growtopia: once a day per world

    std::string site_url()
    {
        const char *url = std::getenv("PUBLIC_SITE_URL");
        std::string out = (url && *url) ? url : "https://oldgrowtopia.com";
        while (!out.empty() && out.back() == '/') out.pop_back();
        return out;
    }

    ::world *world_of(const ::peer &p)
    {
        if (p.netid == 0) return nullptr;
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it != worlds.end() ? &*it : nullptr;
    }

    /** Why `p` can't render `w` now; empty when they can. */
    std::string refusal(const ::world &w, const ::peer &p)
    {
        if (!w.owner) return "This only works in `$World Locked`` worlds.";
        if (w.owner != p.user_id) return "`4Only the world's owner can render it.``";

        const auto rows = social::query(std::format("SELECT rendered_at FROM world_render WHERE world = '{}' LIMIT 1", social::esc(w.name)));
        if (!rows.empty() && !rows[0].empty())
        {
            const long long left = std::atoll(rows[0][0].c_str()) + RENDER_COOLDOWN - std::time(nullptr);
            if (left > 0)
                return std::format("`4You can't render this world again so soon.`` Try again in {} hour(s).", (left + 3599) / 3600);
        }
        return {};
    }

    bool plain_name(const std::string &name)
    {
        return !name.empty() && name.size() <= 24 &&
               std::ranges::all_of(name, [](unsigned char c) { return std::isalnum(c) || c == '_'; });
    }

    /** The snapshot the site draws: false when the database refused it. */
    bool take_picture(const ::world &w)
    {
        static constexpr char HEX[] = "0123456789abcdef";
        std::string tiles{};
        tiles.reserve(w.blocks.size() * 8);
        const auto put16 = [&tiles](short value)
        {
            const auto v = static_cast<u_short>(value);
            for (const u_char byte : { u_char(v & 0xff), u_char(v >> 8) })
            {
                tiles += HEX[byte >> 4];
                tiles += HEX[byte & 15];
            }
        };
        for (const ::block &b : w.blocks)
        {
            put16(b.fg);
            put16(b.bg);
        }

        /* The owner first, then the access list (Growtopia shows them all under the picture) */
        std::vector<int> uids{ w.owner };
        for (const int uid : w.access)
            if (uid > 0 && std::ranges::find(uids, uid) == uids.end()) uids.push_back(uid);
        std::string in{};
        for (const int uid : uids) in += std::format("{}{}", in.empty() ? "" : ",", uid);
        /*
          The flag before each name, as the game shows it over the avatar (the
          country, or the staff / Grow4Good flag): live for those online, the
          one kept at their last save (`peer.country_flag`) for the others.
        */
        const auto plain_flag = [](const std::string &flag)
        {
            return flag.size() >= 2 && flag.size() <= 4 &&
                   std::ranges::all_of(flag, [](unsigned char c) { return std::islower(c) || std::isdigit(c); });
        };
        std::map<int, std::string> names{}, flags{};
        for (const auto &row : social::query(std::format("SELECT uid, growid, COALESCE(country_flag, '') FROM peer WHERE uid IN ({})", in)))
        {
            if (row.size() < 3) continue;
            const int uid = std::atoi(row[0].c_str());
            names[uid] = row[1];
            if (plain_flag(row[2])) flags[uid] = row[2];
        }
        peers("", PEER_ALL, [&uids, &flags, &plain_flag](ENetPeer &peer)
        {
            const ::peer *p = static_cast<::peer*>(peer.data);
            if (!p || p->user_id <= 0 || std::ranges::find(uids, p->user_id) == uids.end()) return;
            if (const std::string flag = country_flag(*p); plain_flag(flag)) flags[p->user_id] = flag;
        });

        std::string people{"["};
        for (const int uid : uids)
        {
            const auto it = names.find(uid);
            if (it == names.end() || !plain_name(it->second)) continue; // @note GrowIDs are letters and digits; anything else stays out of the JSON
            const auto flag = flags.find(uid);
            people += std::format("{}{{\"n\":\"{}\",\"o\":{}{}}}", people.size() > 1 ? "," : "", it->second, uid == w.owner ? 1 : 0,
                                  flag != flags.end() ? std::format(",\"f\":\"{}\"", flag->second) : "");
        }
        people += "]";

        const int height = 60, width = static_cast<int>(w.blocks.size()) / height;
        const int sky = growch_sky(w) >= 0 ? growch_sky(w) : sky_weather(active_weather(w));
        return social::exec(std::format(
            "INSERT INTO world_render (world, rendered_at, width, height, weather, tiles, people) VALUES ('{0}', {1}, {2}, {3}, {4}, '{5}', '{6}') "
            "ON DUPLICATE KEY UPDATE rendered_at = {1}, width = {2}, height = {3}, weather = {4}, tiles = '{5}', people = '{6}'",
            social::esc(w.name), static_cast<long long>(std::time(nullptr)), width, height, sky, tiles, social::esc(people)));
    }

    std::string lower(std::string text)
    {
        for (char &c : text) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
        return text;
    }
}

void cmd_renderworld(ENetEvent& event, const std::string_view)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::world *w = world_of(*pPeer);
    if (!w) return;
    if (const std::string why = refusal(*w, *pPeer); !why.empty()) return on::ConsoleMessage(event.peer, why);

    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`wRender World``|left|242|\n"
        "add_spacer|small|\n"
        "add_textbox|This takes a picture of `w{0}`` and puts it on the OldGrowtopia website, where `4anybody`` can see it. You and everyone with access to this world are shown under the picture.|left|\n"
        "add_spacer|small|\n"
        "add_smalltext|A world can be rendered once a day.|left|\n"
        "embed_data|world|{0}\n"
        "end_dialog|render_world|Cancel|Render it!|", w->name) });
}

void render_world_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::world *w = world_of(*pPeer);
    if (!w || hPipe["world"] != w->name) return; // @note they left the world before answering
    if (const std::string why = refusal(*w, *pPeer); !why.empty()) return on::ConsoleMessage(event.peer, why);

    if (!take_picture(*w))
        return on::ConsoleMessage(event.peer, "`4The world couldn't be rendered right now.`` Please try again later.");
    on::ConsoleMessage(event.peer, std::format("`2World rendered!`` See it at `5{}/worlds/{}.png``", site_url(), lower(w->name)));
}
