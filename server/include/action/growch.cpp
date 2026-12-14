#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "automate/events.hpp"
#include "tools/random.hpp"
#include "action/dialog_return/achievements.hpp"

#include "growch.hpp"

namespace
{
    constexpr short INVISO_BLOCK = 1398;  // @note the Growch's body: players tap and stand on him
    constexpr int SKY_ANGRY = 12, SKY_HAPPY = 13, MAX_HEART = 11, JOY_SECONDS = 3600;

    /* What each heart size unlocks (wiki "Growch" > Unlocked Items) */
    constexpr short UNLOCKS[MAX_HEART][8] = {
        { 2226, 1374, 1380, 7444, 11518, 15094 },
        { 1358, 2222, 3206, 7452, 10522, 14110 },
        { 1368, 2234, 1370, 7408, 7410, 13020, 14102 },
        { 1392, 1372, 7430, 15084, 9198 },
        { 1388, 2240, 1362, 7464, 7466, 10504, 11490 },
        { 1382, 1386, 2230, 9200, 12940 },
        { 1384, 2232, 3256, 7450, 11512 },
        { 2236, 5442, 1378, 5444, 2228, 5446, 9190, 12924 },
        { 1376, 2224, 3250, 9174, 11488, 14100 },
        { 1390, 2218, 5414, 10438 },
        { 7416, 7432, 9176, 11466, 12892, 14092 },
    };

    /* Gifts that grow the heart from `size` to the next */
    int needed(int size) { return 25 * (size + 1); }

    struct heart_state
    {
        bool loaded{};
        int heart{}, points{};
        long long happy_until{};
        int season{};
    } g{};

    long long now_s() { return (long long)std::time(nullptr); }

    /* The WinterFest the heart belongs to: the year its December falls in */
    int season_now()
    {
        const std::time_t t = std::time(nullptr);
        std::tm tm{};
        gmtime_r(&t, &tm);
        return tm.tm_year + 1900 - (tm.tm_mon == 0 ? 1 : 0); // @note January belongs to last December's WinterFest
    }

    void save()
    {
        mysql_query(db, std::format("UPDATE server_control SET growch_heart = {}, growch_points = {}, growch_happy_until = {}, growch_season = {} WHERE id = 1",
            g.heart, g.points, g.happy_until, g.season).c_str());
    }

    void load()
    {
        if (g.loaded) return;
        g.loaded = true;
        if (mysql_query(db, "SELECT growch_heart, growch_points, growch_happy_until, growch_season FROM server_control WHERE id = 1") == 0)
            if (MYSQL_RES *res = mysql_store_result(db))
            {
                if (MYSQL_ROW row = mysql_fetch_row(res))
                {
                    g.heart = std::clamp(row[0] ? std::atoi(row[0]) : 0, 0, MAX_HEART);
                    g.points = std::max(0, row[1] ? std::atoi(row[1]) : 0);
                    g.happy_until = row[2] ? std::atoll(row[2]) : 0;
                    g.season = row[3] ? std::atoi(row[3]) : 0;
                }
                mysql_free_result(res);
            }
        if (g.season != season_now()) { g = heart_state{ true, 0, 0, 0, season_now() }; save(); } // @note a new WinterFest: a new tiny heart
    }

    bool happy() { load(); return g.heart >= MAX_HEART || g.happy_until > now_s(); }

    void sky_for_all(int sky)
    {
        peers("", PEER_ALL, [sky](ENetPeer &e) {
            const ::peer *o = static_cast<::peer*>(e.data);
            if (o && !o->recent_worlds.back().empty() && growch_number(o->recent_worlds.back()) >= 0)
                send_varlist(&e, { "OnSetCurrentWeather", sky });
        });
    }
}

int growch_number(const std::string &name)
{
    if (name == "GROWCH") return 0;
    if (name.size() == 7 && name.starts_with("GROWCH") && name[6] >= '1' && name[6] <= '9') return name[6] - '0';
    return -1;
}

int growch_heart() { load(); return g.heart; }

int growch_sky(const ::world &world)
{
    if (growch_number(world.name) < 0 || !event_on(game_event::WINTERFEST)) return -1;
    return happy() ? SKY_HAPPY : SKY_ANGRY;
}

int growch_consumable(ENetEvent &event, ::world &world, short item_id, const ::pos &tile, bool on_self)
{
    if (growch_number(world.name) < 0 || !event_on(game_event::WINTERFEST)) return -1;
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    if (item_id != WINTER_GIFT) { on::ConsoleMessage(event.peer, "The Growch says NO."); return 0; }
    if (on_self) return -1; // @note opened as usual
    if (!in_world((int)tile.x, (int)tile.y) || world.blocks[cord(tile.x, tile.y)].fg != INVISO_BLOCK)
    {
        on::ConsoleMessage(event.peer, "Tap the `wGrowch`` with the Winter Gift to give it to him!");
        return 0;
    }
    load();
    if (happy())
    {
        on::ConsoleMessage(event.peer, "The Growch is leaping for joy! He hands your Winter Gift back - he doesn't need any more right now.");
        return 0;
    }
    g.points += has_mod(p, mod_kind::HAPPY_GROWCH) ? 2 : 1; // @note Pumpkin Pie: "doubles the amount of global points per Winter Gift"
    if (++p.profile.stats[(std::size_t)stat::GROWCH_GIFTS] == 100) earn_achievement(*event.peer, 52); // @note Spirit of Giving
    const int need = needed(g.heart);
    if (g.points >= need)
    {
        ++g.heart;
        g.points = 0;
        g.happy_until = now_s() + JOY_SECONDS;
        save();
        sky_for_all(SKY_HAPPY);
        const std::string line = std::format("`2The Growch's heart grew three sizes that day!`` It's now size `w{}``: new `wWinterFest`` items are unlocked! (thanks to `w{}``'s gift)", g.heart, p.growid);
        peers("", PEER_ALL, [&line](ENetPeer &e) { on::ConsoleMessage(&e, line); });
        return 1;
    }
    save();
    on::ConsoleMessage(event.peer, std::format("`2You gave the Growch a Winter Gift!`` His teeny tiny heart grows a little... (`w{}``/`w{}`` to size `w{}``)", g.points, need, g.heart + 1));
    return 1;
}

short growch_unlocked_prize()
{
    load();
    if (g.heart <= 0 || RandomRange(0, 4) != 0) return 0; // @note one gift in five holds an unlocked item
    const short *row = UNLOCKS[RandomRange(0, g.heart)];
    int n = 0; while (n < 8 && row[n] != 0) ++n;
    return n > 0 ? row[RandomRange(0, n)] : 0;
}

void growch_tick()
{
    static bool was_happy = false;
    if (!g.loaded) return; // @note nothing to follow until somebody has met him
    const bool now = happy();
    if (now != was_happy && event_on(game_event::WINTERFEST)) sky_for_all(now ? SKY_HAPPY : SKY_ANGRY);
    was_happy = now;
}
