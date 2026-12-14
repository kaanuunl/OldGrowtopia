#include "pch.hpp"
#include <chrono>
#include <ranges>
#include <unordered_map>
#include "tools/random.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/npc_events.hpp"
#include "automate/scheduler.hpp"
#include "automate/events.hpp"
#include "world_events.hpp"

namespace
{
    constexpr int MIN_GAP_S = 20 * 60, MAX_GAP_S = 40 * 60, FIRST_MIN_S = 6 * 60, FIRST_MAX_S = 12 * 60;
    constexpr int MIN_PLAYERS = 2;
    constexpr float TILE = 32.0f, WW = 100 * 32.0f, WH = 60 * 32.0f;
    long long next_at = 0;

    long long now_s() { return std::chrono::duration_cast<std::chrono::seconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    ::world *find_world(const std::string &name)
    {
        auto w = std::ranges::find(worlds, name, &::world::name);
        return w == worlds.end() ? nullptr : &*w;
    }

    /* Where the players of a world stand (pixels, top-left of the avatar) */
    std::vector<::pos> spots(const std::string &world)
    {
        std::vector<::pos> out{};
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &p) { out.push_back(static_cast<::peer*>(p.data)->pos); });
        return out;
    }

    void tell_world(const std::string &world, const std::string &line)
    {
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &p) {
            on::ConsoleMessage(&p, line);
            send_varlist(&p, { "OnTextOverlay", line });
        });
    }
    void tell_everyone(const std::string &world, const std::string &line)
    {
        peers("", PEER_ALL, [&](ENetPeer &p) {
            const ::peer *o = static_cast<::peer*>(p.data);
            if (!o || o->growid.empty() || o->netid == 0 || (!o->recent_worlds.empty() && o->recent_worlds.back() == world)) return;
            on::ConsoleMessage(&p, line);
        });
    }

    /* Something on the floor near a player: a few tiles to the side and above, inside the world */
    void drop_near(const std::string &world, short id, short count, int spread_tiles)
    {
        ::world *w = find_world(world);
        if (!w) return;
        const auto at = spots(world);
        if (at.empty()) return;
        ENetPeer *any = nullptr;
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &o) { if (!any) any = &o; });
        if (!any) return;
        const ::pos &p = at[RandomRange(0, (int)at.size())];
        const float x = std::clamp(p.x + RandomRangeFloat(-spread_tiles * TILE, spread_tiles * TILE), TILE, WW - 2 * TILE);
        const float y = std::clamp(p.y - RandomRangeFloat(0.0f, 4 * TILE), TILE, WH - 2 * TILE);
        ENetEvent event{ .peer = any };
        object_source = "world event";
        add_object(event, ::slot(id, count), ::pos{ x, y }, *w);
    }

    void gem_rain(const std::string &world)
    {
        tell_world(world, "`4World Event``: `2Gem Rain!`` Gems are falling from the sky for 15 seconds - grab them!");
        tell_everyone(world, std::format("`4World Event``: `2Gem Rain`` started in `w{}``!", world));
        const int players = (int)spots(world).size();
        for (int k = 0; k < 15; ++k)
            scheduler::after(k, [world, players] {
                const int piles = std::clamp(2 + players / 2, 2, 8);
                for (int i = 0; i < piles; ++i)
                {
                    const int roll = RandomRange(0, 100);
                    drop_near(world, 112, (short)(roll < 60 ? RandomBetween(1, 5) : roll < 92 ? RandomBetween(10, 30) : RandomBetween(50, 100)), 10);
                }
            });
    }

    /* Tradeable, never legendary (owner: no legendary or untradeable prizes from luck) */
    struct prize { short id; short lo, hi; const char *name; };
    constexpr prize LUCKY[] = {
        { 528, 1, 3, "Lucky Clover" }, { 4752, 1, 1, "Super Pineapple" }, { 2734, 3, 10, "Pineapple" },
        { 1458, 1, 1, "Golden Heart Crystal" }, { 2480, 1, 2, "Megaphone" }, { 262, 5, 20, "Crystal Block" },
    };

    /* The Super Pineapple Party's Lucky Drops are pineapples */
    constexpr prize LUCKY_PINEAPPLE[] = { { 2734, 5, 15, "Pineapple" }, { 2734, 5, 15, "Pineapple" }, { 4752, 1, 1, "Super Pineapple" } };

    void lucky_drop(const std::string &world)
    {
        const bool pineapple = event_on(game_event::PINEAPPLE);
        const prize &p = pineapple ? LUCKY_PINEAPPLE[RandomRange(0, (int)std::size(LUCKY_PINEAPPLE))] : LUCKY[RandomRange(0, (int)std::size(LUCKY))];
        const short n = (short)RandomBetween(p.lo, p.hi);
        drop_near(world, p.id, n, 6);
        tell_world(world, std::format("`4World Event``: `9Lucky Drop!`` `w{} {}`` just landed somewhere near you - first one to grab it keeps it!", n, p.name));
        tell_everyone(world, std::format("`4World Event``: a `9Lucky Drop`` landed in `w{}``!", world));
    }

    /*
      ANNIVERSARY PARTY! (Anniversary Week 2017: "special party items will appear randomly in worlds
      where lots of people gather", five rewards, also spawned with a Party-In-A-Box): for 10 seconds
      party things pop out around the players - Party Poppers, Party Cakes, Fireworks.
    */
    constexpr prize PARTY[] = {
        { 4370, 1, 3, "Party Popper" }, { 4370, 1, 3, "Party Popper" }, { 4378, 1, 1, "Party Cake" },
        { 834, 2, 5, "Fireworks" }, { 834, 2, 5, "Fireworks" }, { 1680, 1, 1, "Super Fireworks" },
    };

    void party(const std::string &world)
    {
        tell_world(world, "`4World Event``: `9Anniversary Party!`` Party things are popping out everywhere for 10 seconds - grab them!");
        tell_everyone(world, std::format("`4World Event``: an `9Anniversary Party`` started in `w{}``!", world));
        for (int k = 0; k < 5; ++k) // @note five rounds of rewards, two seconds apart
            scheduler::after(k * 2, [world] {
                const int players = (int)spots(world).size();
                for (int i = 0, n = std::clamp(1 + players / 3, 1, 4); i < n; ++i)
                {
                    const prize &p = PARTY[RandomRange(0, (int)std::size(PARTY))];
                    drop_near(world, p.id, (short)RandomBetween(p.lo, p.hi), 8);
                }
            });
    }

    bool bash(const std::string &world, bool pinata)
    {
        ::world *w = find_world(world);
        const auto at = spots(world);
        if (!w || at.empty()) return false;
        if (!npc_event_surprise(*w, pinata, at[RandomRange(0, (int)at.size())])) return false;
        tell_everyone(world, std::format("`4World Event``: {} in `w{}``!", pinata ? "`#an Ultra Pinata`` burst in" : "`6Thanksgiving Turkeys`` ran", world));
        return true;
    }

    bool start(const std::string &world, const std::string &kind)
    {
        if (kind == "gems") { gem_rain(world); return true; }
        if (kind == "lucky") { lucky_drop(world); return true; }
        if (kind == "pinata") return bash(world, true);
        if (kind == "turkeys") return bash(world, false);
        if (kind == "party") { party(world); return true; }
        return false;
    }
}

bool world_event_now(const std::string &world, const std::string &kind)
{
    return start(world, kind.empty() ? std::string{"gems"} : kind);
}

void world_events_tick()
{
    const long long t = now_s();
    if (next_at == 0) { next_at = t + RandomRange(FIRST_MIN_S, FIRST_MAX_S); return; }
    if (t < next_at) return;
    next_at = t + RandomRange(MIN_GAP_S, MAX_GAP_S);

    /* The busy worlds; a world with more players is more likely */
    std::unordered_map<std::string, int> count{};
    peers("", PEER_ALL, [&](ENetPeer &p) {
        const ::peer *o = static_cast<::peer*>(p.data);
        if (o && o->netid != 0 && !o->recent_worlds.empty() && !o->recent_worlds.back().empty()) ++count[o->recent_worlds.back()];
    });
    std::vector<std::pair<std::string, int>> busy{};
    int total = 0;
    for (auto &[name, n] : count)
        if (n >= MIN_PLAYERS && find_world(name)) { busy.emplace_back(name, n); total += n; }
    if (busy.empty()) { next_at = t + RandomRange(5 * 60, 10 * 60); return; } // @note nobody together: look again sooner
    int ticket = RandomRange(0, total);
    std::string world = busy.front().first;
    for (auto &[name, n] : busy)
    {
        if (ticket < n) { world = name; break; }
        ticket -= n;
    }
    /* The running events tip the odds: Turkey Rush in Thanksgiving Week, Pinata Bash in Cinco de Mayo Week, the Anniversary Party in Anniversary Week */
    std::vector<std::string> kinds{ "gems", "gems", "lucky", "lucky", "pinata", "turkeys" };
    if (event_on(game_event::THANKSGIVING)) kinds.insert(kinds.end(), 3, "turkeys");
    if (event_on(game_event::CINCO)) kinds.insert(kinds.end(), 3, "pinata");
    if (event_on(game_event::ANNIVERSARY)) kinds.insert(kinds.end(), 4, "party");
    const std::string kind = kinds[RandomRange(0, (int)kinds.size())];
    if (!start(world, kind)) gem_rain(world); // @note a bash already running there: rain instead
}

void cmd_worldevent(ENetEvent &event, const std::string_view text)
{
    const ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->netid == 0 || p->recent_worlds.empty() || p->recent_worlds.back().empty()) return;
    std::vector<std::string> words{};
    for (const auto part : text | std::views::split(' '))
        if (std::string w{ part.begin(), part.end() }; !w.empty()) words.push_back(w);
    std::string kind = words.size() >= 2 ? words[1] : std::string{};
    std::ranges::transform(kind, kind.begin(), [](u_char c) { return (char)std::tolower(c); });
    if (!world_event_now(p->recent_worlds.back(), kind))
        on::ConsoleMessage(event.peer, "`oUsage: `$/worldevent gems|lucky|pinata|turkeys|party`` (a Pinata Bash or Turkey Rush may already be running here).``");
}
