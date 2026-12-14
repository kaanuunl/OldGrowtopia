#include "pch.hpp"
#include <ctime>
#include "tools/create_dialog.hpp"
#include "tools/security.hpp"
#include "tools/social.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "premium.hpp"
#include "life_goals.hpp"
#include "vending.hpp" // @note inventory_room()

#include "grow_pass.hpp"

namespace
{
    struct reward
    {
        short item;  // @note 0 = nothing on this track
        int count;
    };
    struct tier
    {
        int points;  // @note Grow Pass Points required
        reward royal, free;
    };

    /*
      THE SEASON: Growtopia's September season (September 1, 2025; wiki "Battalion
      Chestplate", "Sunset Shades", "Constellation Wrench Style"). Royal 150 and
      free 5,400 the Item Of The Season, Royal 300 the Monthly Subscriber's Item,
      Royal 900 / 3,600 the wrench style / decoration, Royal 2,100 the Royal
      variant.
    */
    struct season_items { const char *name; short iots, royal_iots, subscriber, wrench_style, wrench_decoration; };
    constexpr season_items SEASON{ "September", 15674, 15676, 15672, 15678, 15680 }; // @note Battalion Chestplate, Royal Battalion Chestplate, Sunset Shades, Constellation Wrench Style / Decoration
    constexpr int CONTENT = 202509; // @note claims saved for other season items (pass_content) reopen the season's own tiers

    constexpr short IOTS = SEASON.iots, ROYAL_IOTS = SEASON.royal_iots, SUBSCRIBER_ITEM = SEASON.subscriber,
                    WRENCH_STYLE = SEASON.wrench_style, WRENCH_DECORATION = SEASON.wrench_decoration;
    constexpr short SEED_PACK = 5706, HERO_CRATE = 10842, VOUCHER = 10858, TOKEN = 1486, FISH_CRATE = 10838, MEGAPHONE = 2480,
                    BBM = 8196, LOCK_BOT_REMOTE = 3684, STAR_CRATE = 10834, CAVE_BLAST = 3562, SURGERY_CRATE = 10836,
                    XP_POTION = 1488, WOLF_WHISTLE = 2992, DESERT_BLAST = 942, LOCKE_BOX = 2478, WORLD_SPRAY = 13574;
    constexpr short GOLD_ROYAL = 14408, SILVER_ROYAL = 14410, BRONZE_ROYAL = 14412; // @note the Grow Royal of the Month Titles
    constexpr int ROYAL_GEMS = 5500;

    /* Growtopia wiki "Grow Pass" (rewards since the March 2024 Item Of The Season update): Royal | free | points */
    constexpr tier TRACK[] = {
        { 150,   { IOTS, 1 },              { SEED_PACK, 20 } },
        { 300,   { SUBSCRIBER_ITEM, 1 },   { HERO_CRATE, 1 } },
        { 450,   { VOUCHER, 1 },           {} },
        { 600,   { TOKEN, 2 },             { FISH_CRATE, 1 } },
        { 750,   { MEGAPHONE, 1 },         {} },
        { 900,   { WRENCH_STYLE, 1 },      { TOKEN, 2 } },
        { 1100,  { BBM, 4 },               {} },
        { 1300,  { LOCK_BOT_REMOTE, 1 },   { STAR_CRATE, 1 } },
        { 1500,  { VOUCHER, 2 },           {} },
        { 1700,  { CAVE_BLAST, 1 },        { SURGERY_CRATE, 1 } },
        { 1900,  { MEGAPHONE, 1 },         {} },
        { 2100,  { ROYAL_IOTS, 1 },        { VOUCHER, 1 } },
        { 2350,  { XP_POTION, 1 },         {} },
        { 2600,  { TOKEN, 2 },             { WOLF_WHISTLE, 1 } },
        { 2850,  { VOUCHER, 2 },           {} },
        { 3100,  { BBM, 4 },               { TOKEN, 5 } },
        { 3350,  { MEGAPHONE, 1 },         {} },
        { 3600,  { WRENCH_DECORATION, 1 }, { VOUCHER, 2 } },
        { 3900,  { DESERT_BLAST, 1 },      {} },
        { 4200,  { TOKEN, 5 },             { LOCKE_BOX, 5 } },
        { 4500,  { VOUCHER, 2 },           {} },
        { 4800,  { WOLF_WHISTLE, 1 },      { HERO_CRATE, 1 } },
        { 5100,  { MEGAPHONE, 1 },         {} },
        { 5400,  { WORLD_SPRAY, 1 },       { IOTS, 1 } },
        { 5800,  { HERO_CRATE, 1 },        {} },
        { 6200,  { FISH_CRATE, 1 },        { SEED_PACK, 50 } },
        { 6600,  { STAR_CRATE, 1 },        {} },
        { 7000,  { SURGERY_CRATE, 1 },     { BBM, 1 } },
        { 7400,  { MEGAPHONE, 1 },         {} },
        { 7800,  { WORLD_SPRAY, 1 },       { WOLF_WHISTLE, 1 } },
        { 11600, { HERO_CRATE, 1 },        {} },
        { 12400, { FISH_CRATE, 1 },        { SEED_PACK, 50 } },
        { 13200, { STAR_CRATE, 1 },        {} },
        { 14000, { SURGERY_CRATE, 1 },     { BBM, 1 } },
        { 14800, { MEGAPHONE, 1 },         {} },
        { 15600, { WORLD_SPRAY, 1 },       { WOLF_WHISTLE, 1 } },
    };
    static_assert(std::size(TRACK) == PASS_LEVELS);

    /* The tiers that carry the season's own items (bit n-1 = tier n) */
    constexpr bool season_item(short id)
    {
        return id != 0 && (id == IOTS || id == ROYAL_IOTS || id == SUBSCRIBER_ITEM || id == WRENCH_STYLE || id == WRENCH_DECORATION);
    }
    constexpr unsigned long long season_tiers(bool royal)
    {
        unsigned long long mask = 0;
        for (int n = 0; n < PASS_LEVELS; ++n)
            if (season_item(royal ? TRACK[n].royal.item : TRACK[n].free.item)) mask |= 1ull << n;
        return mask;
    }
    constexpr unsigned long long ROYAL_SEASON_TIERS = season_tiers(true), FREE_SEASON_TIERS = season_tiers(false);
    static_assert(ROYAL_SEASON_TIERS == ((1ull << 0) | (1ull << 1) | (1ull << 5) | (1ull << 11) | (1ull << 17)) && FREE_SEASON_TIERS == (1ull << 23));

    std::tm utc_now()
    {
        const std::time_t t = std::time(nullptr);
        std::tm utc{};
        gmtime_r(&t, &utc);
        return utc;
    }

    int season_now()
    {
        const std::tm utc = utc_now();
        return (utc.tm_year + 1900) * 100 + utc.tm_mon + 1;
    }

    int previous_season(int season) { return season % 100 <= 1 ? (season / 100 - 1) * 100 + 12 : season - 1; }

    int utc_day() { return (int)(std::time(nullptr) / 86400); }

    /* Days until the month (the season's points) ends, today included */
    int days_left()
    {
        const std::tm utc = utc_now();
        static constexpr int DAYS[] = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 };
        const int y = utc.tm_year + 1900;
        const int in_month = DAYS[utc.tm_mon] + (utc.tm_mon == 1 && ((y % 4 == 0 && y % 100 != 0) || y % 400 == 0) ? 1 : 0);
        return in_month - utc.tm_mday + 1;
    }

    /* Tiers reached (0-36) */
    int level_of(const ::peer &p)
    {
        int n = 0;
        while (n < PASS_LEVELS && p.pass_points >= TRACK[n].points) ++n;
        return n;
    }

    std::string reward_text(const reward &r)
    {
        return r.count == 1 ? std::format("`w{}``", id_to_item(r.item).raw_name) : std::format("`w{}`` x `w{}``", id_to_item(r.item).raw_name, r.count);
    }

    bool claimed(unsigned long long mask, int level) { return (mask >> (level - 1)) & 1ull; }

    /* Gives the reward; false if it doesn't fit */
    bool give(ENetEvent &event, const reward &r)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const bool new_slot = std::ranges::find(p->slots, r.item, &::slot::id) == p->slots.end();
        if (inventory_room(*p, r.item) < r.count || (new_slot && (int)p->slots.size() >= p->slot_size))
        {
            backpack_full(event, r.item, "Make room, then claim it again.");
            return false;
        }
        modify_item_inventory(event, ::slot(r.item, (short)r.count));
        return true;
    }

    /* ------------------------------ leaderboard ------------------------------ */

    struct standing { int uid{}; std::string growid{}; int points{}; };

    /* A season's best players: the saved rows, with online players' newer points */
    std::vector<standing> standings(int season, int limit)
    {
        std::vector<standing> all{};
        for (const auto &r : social::query(std::format(
                "SELECT uid, growid, pass_points FROM peer WHERE pass_season = {} AND pass_points > 0 ORDER BY pass_points DESC, uid LIMIT {}", season, limit + 32)))
            if (r.size() >= 3) all.push_back(standing{ std::atoi(r[0].c_str()), r[1], std::atoi(r[2].c_str()) });
        for (ENetPeer &e : std::span(host->peers, host->peerCount))
        {
            if (e.state != ENET_PEER_STATE_CONNECTED || !e.data) continue;
            const ::peer &p = *static_cast<::peer*>(e.data);
            if (p.user_id == 0 || p.pass_season != season || p.pass_points <= 0) continue;
            if (auto it = std::ranges::find(all, p.user_id, &standing::uid); it != all.end()) it->points = std::max(it->points, p.pass_points);
            else all.push_back(standing{ p.user_id, p.growid, p.pass_points });
        }
        std::ranges::sort(all, [](const standing &a, const standing &b) { return a.points != b.points ? a.points > b.points : a.uid < b.uid; });
        if ((int)all.size() > limit) all.resize(limit);
        return all;
    }

    /*
      The Grow Royals of a finished season: kept in grow_pass_royals. The season
      that just ended is settled the first time anyone asks - before the first
      player's points of it start over (grow_pass_sync asks first), so its
      standings are still whole. Read again every few seconds.
    */
    struct royals_cache { int season{}; long long at{}; std::vector<standing> top{}; };
    royals_cache cache{};

    const std::vector<standing> &royals_of(int season)
    {
        const long long now = (long long)std::time(nullptr);
        if (cache.season == season && now - cache.at < 10) return cache.top;
        cache = royals_cache{ season, now, {} };
        for (const auto &r : social::query(std::format("SELECT uid, growid, points FROM grow_pass_royals WHERE season = {} ORDER BY place LIMIT 3", season)))
            if (r.size() >= 3) cache.top.push_back(standing{ std::atoi(r[0].c_str()), r[1], std::atoi(r[2].c_str()) });
        if (!cache.top.empty() || season != previous_season(season_now())) return cache.top;

        cache.top = standings(season, 3);
        for (std::size_t i = 0; i < cache.top.size(); ++i)
            social::exec(std::format("INSERT IGNORE INTO grow_pass_royals (season, place, uid, growid, points) VALUES ({}, {}, {}, '{}', {})",
                season, i + 1, cache.top[i].uid, social::esc(cache.top[i].growid), cache.top[i].points));
        return cache.top;
    }

    /* ------------------------------ the window ------------------------------ */

    std::string tabs(int tab)
    {
        /* btn_passtabs.rttex: rows Rewards, Tasks, Leaderboard; column 1 is the selected look (as btn_tabs2 in My Worlds) */
        return std::format(
            "start_custom_tabs|\n"
            "add_custom_button|growPassTab_0|image:interface/large/btn_passtabs.rttex;image_size:228,92;frame:{},0;width:0.15;|\n"
            "add_custom_button|growPassTab_1|image:interface/large/btn_passtabs.rttex;image_size:228,92;frame:{},1;width:0.15;|\n"
            "add_custom_button|growPassTab_2|image:interface/large/btn_passtabs.rttex;image_size:228,92;frame:{},2;width:0.15;|\n"
            "end_custom_tabs|\n",
            tab == 0 ? 1 : 0, tab == 1 ? 1 : 0, tab == 2 ? 1 : 0);
    }

    constexpr short PASS_ICON = 9222, DAILY_BONUS_ICON = 14402, LEADERBOARD_ICON = 14406, TELEPHONE = 3898, CRAZY_JIM = 3902; // @note the client's "Dumb ... Icon" items

    std::string header()
    {
        return std::format("add_label_with_icon|big|`wGrow Pass - {} Season``|left|{}|\n", SEASON.name, PASS_ICON);
    }

    std::string rewards_tab(const ::peer &p)
    {
        const int level = level_of(p);
        const bool royal = royal_pass(p);
        const bool gems_waiting = royal && p.royal_gems_day != utc_day();
        std::string d{};

        /* The season's banner and the perks (the client's own art) */
        d += "add_image_button|gp_season|interface/large/gui_shop_grow_pass.rttex|bannerlayout|||\n";
        d += std::format("add_image_button|gp_perks|interface/large/{}|bannerlayout|||\n", gems_waiting ? "gui_growpass_perks_royal.rttex" : "gui_growpass_perks_regular.rttex");
        if (!royal) d += "add_image_button|gp_buy_royal|interface/large/gui_shop_grow_pass_buy.rttex|bannerlayout|OPENSTORE|main/rt_grope_battlepass_bundle01|\n";
        d += "add_spacer|small|\n";

        d += header();
        d += std::format("add_textbox|{}|left|\n", level >= PASS_LEVELS
            ? std::format("`2You have `w{}`` Grow Pass Points - the whole track is open!``", p.pass_points)
            : std::format("You have `w{}`` Grow Pass Points; the next reward opens at `w{}``.", p.pass_points, TRACK[level].points));
        const int left = days_left();
        d += std::format("add_smalltext|The season's points end with the month: `w{}`` day{} left. Claim your rewards before then!|left|\n", left, left == 1 ? "" : "s");
        if (royal)
            d += std::format("add_textbox|`5Royal Grow Pass:`` `2active`` - the Royal rewards, double Grow Pass Points and `2{} Gems`` a day {}.|left|\n",
                ROYAL_GEMS, gems_waiting ? "(`2tap the perks above to claim today's``)" : "(`wclaimed today``)");
        else
            d += "add_textbox|`5Royal Grow Pass:`` `4not active`` - get it in the store (Gems & VIP) to unlock the Royal rewards, double points and 5,500 Gems a day.|left|\n";
        d += "add_spacer|small|\n";

        for (int n = 1; n <= PASS_LEVELS; ++n)
        {
            const tier &t = TRACK[n - 1];
            const bool open = n <= level;
            const bool royal_claimed = claimed(p.pass_royal, n), free_claimed = t.free.item != 0 && claimed(p.pass_free, n);
            const std::string royal_state = royal_claimed ? "`2Claimed``" : !open ? "`8Locked``" : royal ? "`5Tap to claim!``" : "`4Royal only``";
            const std::string free_state = t.free.item == 0 ? std::string{} : free_claimed ? "`2Claimed``" : !open ? "`8Locked``" : "`2Tap to claim!``";
            d += std::format("add_label|small|{}Tier {}`` - `w{}`` points|left|\n", open ? "`2" : "`w", n, t.points);
            d += std::format("add_smalltext|`5Royal``: {} ({}){}|left|\n", reward_text(t.royal), royal_state,
                t.free.item == 0 ? std::string{} : std::format("   Free: {} ({})", reward_text(t.free), free_state));
            d += std::format("add_button_with_icon|royal_{}|`5{}``|{}|{}|{}|\n", n, id_to_item(t.royal.item).raw_name,
                (open && royal && !royal_claimed) ? "staticPurpleFrame" : "staticGreyFrame", t.royal.item, t.royal.count > 1 ? std::to_string(t.royal.count) : std::string{});
            if (t.free.item != 0)
                d += std::format("add_button_with_icon|free_{}|`w{}``|{}|{}|{}|\n", n, id_to_item(t.free.item).raw_name,
                    (open && !free_claimed) ? "staticBlueFrame" : "staticGreyFrame", t.free.item, t.free.count > 1 ? std::to_string(t.free.count) : std::string{});
            d += "add_button_with_icon||END_LIST|noflags|0||\n";
        }
        return d;
    }

    std::string tasks_tab(const ::peer &p)
    {
        const bool royal = royal_pass(p);
        const auto points = [&](int n) { return royal ? n * 2 : n; };
        std::string d = header();
        d += std::format("add_textbox|Earn Grow Pass Points with these tasks{}. You have `w{}`` this season.|left|\n",
            royal ? " - your `5Royal Grow Pass`` doubles them" : "", p.pass_points);
        d += "add_spacer|small|\n";
        d += std::format("add_label_with_icon|small|Crazy Jim's Daily Quest: `2{}`` points|left|{}|\n", points(PASS_DAILY_QUEST), TELEPHONE);
        d += "add_smalltext|Call Crazy Jim on a telephone and bring him what he asks for, once a day.|left|\n";
        d += std::format("add_label_with_icon|small|Life Goals: `2{}`` points each|left|{}|\n", points(PASS_LIFE_GOAL), CRAZY_JIM);
        d += "add_smalltext|Crazy Jim's three Life Goals - break, plant, harvest and earn XP.|left|\n";
        d += std::format("add_label_with_icon|small|Daily Bonuses: `2{}`` points each, `2{}`` for the Mega Bonus|left|{}|\n", points(PASS_DAILY_BONUS), points(PASS_MEGA_BONUS), DAILY_BONUS_ICON);
        d += "add_smalltext|The Gem, Token and Life Bonuses of the day.|left|\n";
        d += "add_spacer|small|\n";
        d += "add_button|gp_life_goals|`wOpen Life Goals``|noflags|0|0|\n";
        return d;
    }

    std::string leaderboard_tab(const ::peer &p)
    {
        static constexpr short ICONS[] = { GOLD_ROYAL, SILVER_ROYAL, BRONZE_ROYAL };
        const int season = season_now();
        std::string d = std::format("add_label_with_icon|big|`wGrow Pass Leaderboard``|left|{}|\n", LEADERBOARD_ICON);
        d += "add_textbox|The three players with the most Grow Pass Points when the season ends are the `5Grow Royals of the Month``: the Gold, Silver and Bronze Grow Royal of the Month Title for the whole next month.|left|\n";
        d += "add_spacer|small|\n";
        d += "add_label|small|`6Grow Pass Leaders:``|left|\n";
        const std::vector<standing> top = standings(season, 10);
        if (top.empty()) d += "add_smalltext|Nobody has Grow Pass Points this season yet - be the first!|left|\n";
        for (std::size_t i = 0; i < top.size(); ++i)
            d += std::format("add_label_with_icon|small|`w#{}`` {}{}`` - `2{}`` points|left|{}|\n", i + 1, top[i].uid == p.user_id ? "`2" : "`w", top[i].growid, top[i].points, i < 3 ? ICONS[i] : 0);
        if (p.pass_points > 0 && std::ranges::find(top, p.user_id, &standing::uid) == top.end())
        {
            const auto rows = social::query(std::format("SELECT COUNT(*) FROM peer WHERE pass_season = {} AND pass_points > {}", season, p.pass_points));
            const int place = (rows.empty() || rows[0].empty() ? 0 : std::atoi(rows[0][0].c_str())) + 1;
            d += std::format("add_smalltext|You are `w#{}`` with `2{}`` points.|left|\n", place, p.pass_points);
        }
        d += "add_spacer|small|\n";
        d += "add_label|small|`5Grow Royals of the Month`` (last season)|left|\n";
        const std::vector<standing> &royals = royals_of(previous_season(season));
        if (royals.empty()) d += "add_smalltext|No Grow Royals yet.|left|\n";
        for (std::size_t i = 0; i < royals.size() && i < 3; ++i)
            d += std::format("add_label_with_icon|small|`w{}`` - `2{}`` points|left|{}|\n", royals[i].growid, royals[i].points, ICONS[i]);
        return d;
    }

    /* The Royal Grow Pass's Gems of the day ("the ability to claim 5,500 gems per day") */
    void claim_gems(ENetEvent &event)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        if (!royal_pass(*p))
            return on::ConsoleMessage(event.peer, "`5Royal Grow Pass:`` its members claim `25,500 Gems`` every day here. Get it in the store (Gems & VIP).");
        if (p->royal_gems_day == utc_day())
            return on::ConsoleMessage(event.peer, "`5Royal Grow Pass:`` you already claimed today's Gems - come back tomorrow!");
        p->royal_gems_day = utc_day();
        p->gems = (int)std::min<long long>((long long)p->gems + ROYAL_GEMS, std::numeric_limits<int>::max());
        on::SetBux(event);
        p->persist();
        security_record(*event.peer, "GROW_PASS_GEMS", std::format("gems={}", ROYAL_GEMS), false);
        on::ConsoleMessage(event.peer, std::format("`5Royal Grow Pass:`` you claimed your daily `2{} Gems``!", ROYAL_GEMS));
    }
}

void grow_pass_sync(::peer &p)
{
    const int season = season_now();
    if (p.pass_season != season)
    {
        if (p.pass_season == previous_season(season)) royals_of(p.pass_season); // @note the season that ended is settled before these points start over
        p.pass_season = season;
        p.pass_points = 0;
        p.pass_free = p.pass_royal = 0;
        p.pass_content = CONTENT;
        return;
    }
    if (p.pass_content != CONTENT)
    {
        /* Claims made for another season's items: the tiers of this season's items open again */
        p.pass_royal &= ~ROYAL_SEASON_TIERS;
        p.pass_free &= ~FREE_SEASON_TIERS;
        p.pass_content = CONTENT;
    }
}

void grow_pass_earn(::peer &p, int points)
{
    if (points <= 0) return;
    grow_pass_sync(p);
    if (royal_pass(p)) points *= 2; // @note Royal perk: "x2 Grow Pass XP"
    const int before = level_of(p);
    p.pass_points = (int)std::min<long long>((long long)p.pass_points + points, 1'000'000);
    if (p.netid != 0)
        for (ENetPeer &e : std::span(host->peers, host->peerCount))
            if (e.state == ENET_PEER_STATE_CONNECTED && e.data == &p)
            {
                on::ConsoleMessage(&e, std::format("`5Grow Pass:`` +`w{}`` points (`w{}`` this season).", points, p.pass_points));
                if (level_of(p) > before)
                    on::ConsoleMessage(&e, std::format("`5Grow Pass:`` a new reward is waiting! Type `$/growpass`` to claim it."));
            }
}

void show_grow_pass(ENetEvent &event, int tab)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p) return;
    grow_pass_sync(*p);
    tab = std::clamp(tab, 0, 2);
    std::string d = "set_default_color|`o\n" + tabs(tab);
    d += tab == 1 ? tasks_tab(*p) : tab == 2 ? leaderboard_tab(*p) : rewards_tab(*p);
    d += "add_spacer|small|\n"
         "add_quick_exit|\n"
         "end_dialog|grow_pass|Close||\n";
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void grow_pass_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    grow_pass_sync(*p);
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked.starts_with("growPassTab_")) return show_grow_pass(event, std::atoi(clicked.substr(12).c_str()));
    if (clicked == "gp_perks") { claim_gems(event); return show_grow_pass(event, 0); }
    if (clicked == "gp_life_goals") return life::show_goals(event);
    const bool is_royal = clicked.starts_with("royal_");
    if (!is_royal && !clicked.starts_with("free_")) return;
    const int n = atoi(clicked.substr(is_royal ? 6 : 5).c_str());
    if (n < 1 || n > PASS_LEVELS) return;
    if (n > level_of(*p)) return on::ConsoleMessage(event.peer, std::format("`4That reward needs {} Grow Pass Points.``", TRACK[n - 1].points));
    if (is_royal && !royal_pass(*p)) return on::ConsoleMessage(event.peer, "`4The Royal rewards need an active Royal Grow Pass.``");
    const reward &r = is_royal ? TRACK[n - 1].royal : TRACK[n - 1].free;
    if (r.item == 0) return;
    unsigned long long &mask = is_royal ? p->pass_royal : p->pass_free;
    if (claimed(mask, n)) return show_grow_pass(event);

    if (!give(event, r)) return;
    mask |= 1ull << (n - 1);
    p->pass_content = CONTENT;
    p->persist();
    security_record(*event.peer, "GROW_PASS_CLAIM", std::format("season={} tier={} track={} item={} count={}", p->pass_season, n, is_royal ? "royal" : "free", r.item, r.count), false);
    on::ConsoleMessage(event.peer, std::format("`5Grow Pass:`` you claimed {}{}.", reward_text(r), is_royal ? " (Royal)" : ""));
    show_grow_pass(event);
}

void cmd_growpass(ENetEvent &event, const std::string_view)
{
    show_grow_pass(event);
}

void grow_pass_popup(ENetEvent &event, const std::string &)
{
    show_grow_pass(event);
}

int grow_royal_place(const ::peer &p)
{
    if (p.user_id == 0) return 0;
    const std::vector<standing> &royals = royals_of(previous_season(season_now()));
    for (std::size_t i = 0; i < royals.size() && i < 3; ++i)
        if (royals[i].uid == p.user_id) return (int)i + 1;
    return 0;
}
