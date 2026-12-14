#include "pch.hpp"
#include <chrono>
#include "action/consumables.hpp"
#include "action/dialog_return/premium.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "status.hpp"

namespace
{
    const auto started = std::chrono::steady_clock::now();

    /* "add_label_with_icon|small|TEXT|left|ID|" lines -> TEXT, for the console */
    std::vector<std::string> label_texts(const std::string &lines)
    {
        std::vector<std::string> out{};
        std::size_t at = 0;
        while (at < lines.size())
        {
            const std::size_t end = std::min(lines.find('\n', at), lines.size());
            const std::string line = lines.substr(at, end - at);
            at = end + 1;
            const std::size_t a = line.find("|small|");
            if (a == std::string::npos) continue;
            const std::size_t b = line.find("|left|", a + 7);
            out.emplace_back(line.substr(a + 7, b == std::string::npos ? std::string::npos : b - a - 7));
        }
        return out;
    }
}

void status(ENetEvent& event, const std::string_view)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const std::string &here = p->recent_worlds.back();
    if (!here.empty())
    {
        auto w = std::ranges::find(worlds, here, &::world::name);
        const int people = w != worlds.end() ? shown_visitors(*w) : 1;
        on::ConsoleMessage(event.peer, std::format("`oCurrent world: `w{}`` (`w{}``, `w{}``) (`w{}`` {})``",
            here, p->pos.by_32(true).x_int(), p->pos.by_32(true).y_int(), people, people == 1 ? "person" : "people"));
    }
    std::string before{};
    for (auto it = p->recent_worlds.rbegin() + 1; it != p->recent_worlds.rend(); ++it)
        if (!it->empty()) before += std::format("{}`w{}``", before.empty() ? "" : ", ", *it);
    if (!before.empty()) on::ConsoleMessage(event.peer, std::format("`oWorlds visited before: {}``", before));
    on::ConsoleMessage(event.peer, std::format("`oYou have `w{}`` backpack slots.``", p->slot_size));
    {
        const int tier = supporter_tier(*p);
        on::ConsoleMessage(event.peer, tier >= SUPER_SUPPORTER ? "`oSupporter status: `9Super Supporter``" :
            tier >= SUPPORTER ? "`oSupporter status: `2Supporter``" :
            "`oSupporter status: `wnone`` - the Supporter or Super Supporter membership on the website makes you one (Membership page).``");
    }

    std::vector<std::string> effects = label_texts(premium_effects(*p) + mod_effects(*p) + worn_mod_effects(*p));
    if (effects.empty()) on::ConsoleMessage(event.peer, "`oActive effects: `wnone``");
    else
    {
        on::ConsoleMessage(event.peer, "`oActive effects:``");
        for (const std::string &e : effects) on::ConsoleMessage(event.peer, std::format("`o - {}``", e));
    }
}

void stats(ENetEvent& event, const std::string_view)
{
    const long long up = std::chrono::duration_cast<std::chrono::seconds>(std::chrono::steady_clock::now() - started).count();
    int online = 0;
    peers("", PEER_ALL, [&](ENetPeer &e) {
        const ::peer *other = static_cast<::peer*>(e.data);
        if (other && !other->growid.empty() && !unlisted_for(*other, *static_cast<::peer*>(event.peer->data))) ++online;
    });
    on::ConsoleMessage(event.peer, std::format(
        "`oServer uptime: `w{}`` days, `w{}`` hours, `w{}`` minutes. Players online: `w{}``. Active worlds: `w{}``.``",
        up / 86400, up / 3600 % 24, up / 60 % 60, online, worlds.size()));
}

void droplog(ENetEvent& event, const std::string_view)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    if (w->object_log.empty()) return on::ConsoleMessage(event.peer, "`oNothing was put on this world's floor since it was opened.``");
    on::ConsoleMessage(event.peer, std::format("`wThe last items put on {}'s floor (newest last):``", w->name));
    const std::time_t now = std::time(nullptr);
    const std::size_t from = w->object_log.size() > 20 ? w->object_log.size() - 20 : 0;
    for (std::size_t i = from; i < w->object_log.size(); ++i)
    {
        const auto &n = w->object_log[i];
        const long long ago = std::max<long long>(0, now - n.at);
        on::ConsoleMessage(event.peer, std::format("`o{} ago: `w{}`` x{} at {},{} - {} ({})``",
            ago < 60 ? std::format("{}s", ago) : ago < 3600 ? std::format("{}m", ago / 60) : std::format("{}h", ago / 3600),
            id_to_item((u_short)n.id).raw_name, n.count, n.x, n.y, n.why ? n.why : "?", n.by.empty() ? "nobody" : n.by));
    }
}
