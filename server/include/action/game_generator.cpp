#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "tools/site_role.hpp" // @note title_json()
#include "tools/security.hpp"
#include "action/respawn.hpp"
#include "action/dialog_return/legendary.hpp"
#include "tools/random.hpp"
#include <set>
#include <map>

#include "game_generator.hpp"

namespace
{
    constexpr const char *TEAM_NAMES[] = { "`7Free for all``", "`4Red Rabbits``", "`1Blue Bombers``", "`6Yellow Yaks``", "`#Purple Penguins``" };
    constexpr const char *TEAM_COLORS[] = { "`7", "`4", "`1", "`6", "`#" };
    constexpr int PUNCHED = 0x200; // @note movement state: the player punched (punch tile at @48/@52)
    constexpr long long HIT_GAP_MS = 250;

    struct lifted { ::pos at; short id; u_char team; };

    /* A game being played (memory only): the clock, the team scores, what was smashed or carried off */
    struct live_game
    {
        bool on{};
        long long ends{};                     // @note 0 = no time limit
        std::array<int, 5> score{};
        std::vector<lifted> gone{};           // @note smashed Game Blocks and lifted Game Flags: back when the game ends
        std::map<int, int> block_hits{};      // @note tile -> punches taken
        long long warned{};                   // @note the last "N seconds left" line
    };
    std::map<std::string, live_game> games{};
    std::map<int, long long> last_hit_ms{};   // @note user id -> last PvP punch

    long long now_s() { return (long long)std::time(nullptr); }
    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    bool is_piece(short id) { return id == STAGING_PLATFORM_ID || id == GAME_BLOCK_ID || id == GAME_FLAG_ID || id == GAME_GRAVE_ID || id == GAME_GOAL_ID; }

    u_char team_at(const ::world &w, const ::pos &at)
    {
        auto it = std::ranges::find(w.game_pieces, at, &::game_piece::pos);
        return it == w.game_pieces.end() ? 0 : it->team;
    }

    ::world *world_named(const std::string &name)
    {
        auto w = std::ranges::find(worlds, name, &::world::name);
        return w == worlds.end() ? nullptr : &*w;
    }

    /* Everyone playing in `world` */
    std::vector<ENetPeer*> players(const std::string &world)
    {
        std::vector<ENetPeer*> out{};
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &e) {
            const ::peer *o = static_cast<::peer*>(e.data);
            if (o && o->game.in && o->game.world == world) out.push_back(&e);
        });
        return out;
    }

    ::pos tile_of(const ::peer &p) { return ::pos{ (int)std::floor((p.pos.x + 16.0f) / 32.0f), (int)std::floor((p.pos.y + 16.0f) / 32.0f) }; }

    void world_line(const std::string &world, const std::string &text)
    {
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &e) { on::ConsoleMessage(&e, text); });
    }

    /* The name in the team's colour (or back to normal), for everyone in the world */
    void paint_name(ENetPeer &who)
    {
        ::peer &p = *static_cast<::peer*>(who.data);
        const std::string name = p.game.in ? std::format("{}{}``", TEAM_COLORS[p.game.team], p.growid) : p.display_growid;
        const std::string json = title_json(p);
        peers(p.recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &e) { send_varlist(&e, { "OnNameChanged", name, json }, p.netid); });
    }

    std::optional<::pos> grave_of(const ::world &w, u_char team)
    {
        std::vector<::pos> found{};
        for (const ::game_piece &g : w.game_pieces)
            if ((g.team == team || team == 0) && in_world((int)g.pos.x, (int)g.pos.y) && w.blocks[cord(g.pos.x, g.pos.y)].fg == GAME_GRAVE_ID) found.push_back(g.pos);
        if (found.empty()) return std::nullopt;
        const ::pos &at = found[RandomRange(0, (int)found.size())];
        return ::pos{ at.x * 32.0f, at.y * 32.0f };
    }

    void move_to(ENetPeer &e, const ::pos &px)
    {
        ::peer &p = *static_cast<::peer*>(e.data);
        p.pos = px;
        send_varlist(&e, { "OnSetPos", CL_Vec2f{ px.x, px.y } }, p.netid);
    }

    /* A tile changed by the game: everybody in the world sees it */
    void set_tile(::world &w, const ::pos &at, short fg)
    {
        ::block &b = w.blocks[cord(at.x, at.y)];
        b.fg = fg;
        b.hits[0] = 0;
        std::vector<ENetPeer*> any = players(w.name);
        if (any.empty()) peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &e) { if (any.empty()) any.push_back(&e); });
        if (any.empty()) return;
        ENetEvent ev{ .peer = any.front() };
        send_tile_update(ev, ::gamePacket{ .id = fg, .punch = at }, b, w);
    }

    std::string scores_text(const ::world &w, const live_game &g)
    {
        std::string out{};
        if (w.game.teams >= 2)
            for (int t = 1; t <= w.game.teams; ++t) out += std::format("{}{}: `w{}``", out.empty() ? "" : ", ", TEAM_NAMES[t], g.score[t]);
        else
            for (ENetPeer *e : players(w.name))
            {
                const ::peer &o = *static_cast<::peer*>(e->data);
                out += std::format("{}`w{}``: `w{}``", out.empty() ? "" : ", ", o.growid, o.game.score);
            }
        return out.empty() ? std::string{"nobody"} : out;
    }

    void finish(::world &w, const std::string &why)
    {
        auto it = games.find(w.name);
        if (it == games.end() || !it->second.on) return;
        live_game &g = it->second;
        /* The winner: the best team, or the best player in a free-for-all */
        std::string winner{"nobody"};
        int best = std::numeric_limits<int>::min();
        if (w.game.teams >= 2)
        {
            for (int t = 1; t <= w.game.teams; ++t) if (g.score[t] > best) { best = g.score[t]; winner = TEAM_NAMES[t]; }
        }
        else
            for (ENetPeer *e : players(w.name))
            {
                const ::peer &o = *static_cast<::peer*>(e->data);
                if (o.game.score > best) { best = o.game.score; winner = std::format("`w{}``", o.growid); }
            }
        const std::string scores = scores_text(w, g);
        /* Everything back as it was */
        for (const lifted &l : g.gone)
            if (in_world((int)l.at.x, (int)l.at.y) && w.blocks[cord(l.at.x, l.at.y)].fg == 0) set_tile(w, l.at, l.id);
        for (ENetPeer *e : players(w.name))
        {
            ::peer &o = *static_cast<::peer*>(e->data);
            o.game = ::game_player{};
            paint_name(*e);
        }
        g = live_game{};
        world_line(w.name, std::format("`2Game over!`` {} The winner: {}{}. Scores: {}", why, winner,
            best > std::numeric_limits<int>::min() ? std::format(" with `w{}`` points", best) : std::string{}, scores));
    }

    void score(::world &w, ENetPeer &e, int points, const std::string &what)
    {
        ::peer &p = *static_cast<::peer*>(e.data);
        live_game &g = games[w.name];
        if (!g.on || !p.game.in || points == 0) return;
        p.game.score += points;
        if (w.game.teams >= 1) g.score[p.game.team] += points;
        world_line(w.name, std::format("{}{}`` {} (`w{:+}``). {}", TEAM_COLORS[p.game.team], p.growid, what, points, scores_text(w, g)));
        const int total = w.game.teams >= 2 ? g.score[p.game.team] : p.game.score;
        if (w.game.goal > 0 && total >= w.game.goal) return finish(w, std::format("{} reached the goal score!", w.game.teams >= 2 ? TEAM_NAMES[p.game.team] : p.growid));
        if (points > 0 && w.game.reset_on_score)
        {
            for (const lifted &l : g.gone) if (w.blocks[cord(l.at.x, l.at.y)].fg == 0) set_tile(w, l.at, l.id);
            g.gone.clear();
            g.block_hits.clear();
            for (ENetPeer *o : players(w.name))
            {
                ::peer &op = *static_cast<::peer*>(o->data);
                op.game.flag = 0;
                if (auto at = grave_of(w, op.game.team)) move_to(*o, *at);
            }
        }
        else if (points > 0 && w.game.respawn_on_score)
            if (auto at = grave_of(w, p.game.team)) move_to(e, *at); // @note a scoring "death" costs no life
    }

    /* Teams that still have a player (with lives) */
    void last_standing(::world &w)
    {
        live_game &g = games[w.name];
        if (!g.on) return;
        const std::vector<ENetPeer*> in = players(w.name);
        std::set<int> sides{};
        for (ENetPeer *e : in) { const ::peer &o = *static_cast<::peer*>(e->data); sides.insert(w.game.teams >= 2 ? o.game.team : o.user_id); }
        if (in.empty()) { g = live_game{}; return; }
        if (sides.size() > 1) return;
        if (w.game.pts_last != 0) for (ENetPeer *e : in) score(w, *e, w.game.pts_last, "is the last one standing");
        if (games[w.name].on) finish(w, "Only one side is left standing.");
    }

    void join_game(ENetPeer &e, ::world &w, u_char team)
    {
        ::peer &p = *static_cast<::peer*>(e.data);
        p.game = ::game_player{};
        p.game.in = true;
        p.game.world = w.name;
        p.game.team = team;
        p.game.lives = w.game.lives > 0 ? w.game.lives : -1;
        paint_name(e);
        if (auto at = grave_of(w, team)) move_to(e, *at);
        on::ConsoleMessage(&e, std::format("You're playing `w{}`` for {}!{}", w.game.name, TEAM_NAMES[team],
            p.game.lives > 0 ? std::format(" You have `w{}`` lives.", p.game.lives) : std::string{}));
    }

    /* The team with the fewest players that still has room */
    int smallest_team(const ::world &w, const std::array<int, 5> &count)
    {
        if (w.game.teams == 0) return 0;
        if (w.game.teams == 1) return (w.game.max_team == 0 || count[1] < w.game.max_team) ? 1 : -1;
        int best = -1;
        for (int t = 1; t <= w.game.teams; ++t)
            if ((w.game.max_team == 0 || count[t] < w.game.max_team) && (best < 0 || count[t] < count[best])) best = t;
        return best;
    }

    std::string start(ENetEvent &event, ::world &w)
    {
        live_game &g = games[w.name];
        if (g.on) return "A game is already running.";
        /* Who plays: everyone here, the owner only with Owner Plays; those on a Staging Platform first, onto its team */
        std::vector<std::pair<ENetPeer*, int>> lineup{};
        peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &e) {
            const ::peer *o = static_cast<::peer*>(e.data);
            if (!o || o->netid == 0) return;
            if (!w.game.owner_plays && w.owner != 0 && o->user_id == w.owner) return;
            const ::pos t = tile_of(*o);
            int wish = -1;
            if (in_world((int)t.x, (int)t.y) && w.blocks[cord(t.x, t.y)].fg == STAGING_PLATFORM_ID) wish = team_at(w, t);
            else if (in_world((int)t.x, (int)t.y + 1) && w.blocks[cord(t.x, t.y + 1)].fg == STAGING_PLATFORM_ID) wish = team_at(w, ::pos{ t.x, t.y + 1 });
            lineup.emplace_back(&e, wish);
        });
        std::ranges::stable_sort(lineup, [](const auto &a, const auto &b) { return (a.second >= 0) > (b.second >= 0); });
        std::array<int, 5> count{};
        std::vector<std::pair<ENetPeer*, u_char>> picked{};
        for (const auto &[e, wish] : lineup)
        {
            int team = -1;
            if (w.game.teams >= 2 && wish >= 1 && wish <= w.game.teams && (w.game.max_team == 0 || count[wish] < w.game.max_team)) team = wish;
            if (team < 0) team = smallest_team(w, count);
            if (team < 0) continue; // @note no room: they watch
            ++count[team];
            picked.emplace_back(e, (u_char)team);
        }
        if (picked.size() < 2 && w.game.teams != 1) return "At least two players are needed.";
        if (w.game.teams >= 2)
            for (int t = 1; t <= w.game.teams; ++t)
                if (count[t] < std::max<int>(1, w.game.min_team)) return std::format("Not enough players for {} (at least `w{}``).", TEAM_NAMES[t], std::max<int>(1, w.game.min_team));
        g = live_game{};
        g.on = true;
        g.ends = w.game.time > 0 ? now_s() + w.game.time : 0;
        for (const auto &[e, team] : picked) join_game(*e, w, team);
        std::string sides{};
        if (w.game.teams >= 2) for (int t = 1; t <= w.game.teams; ++t) sides += std::format("{}{} ({})", sides.empty() ? "" : ", ", TEAM_NAMES[t], count[t]);
        world_line(w.name, std::format("`2The game `w{}`` has begun!`` {}{}{}", w.game.name, w.game.teams >= 2 ? sides : std::string{w.game.teams == 1 ? "Everyone is on one team." : "Free for all!"},
            w.game.time > 0 ? std::format(" Time: `w{}`` seconds.", w.game.time) : std::string{}, w.game.goal > 0 ? std::format(" First to `w{}`` points wins.", w.game.goal) : std::string{}));
        security_record(*event.peer, "GAME_GENERATOR_ID", std::format("start world={} players={}", w.name, picked.size()), false);
        return {};
    }

    int clampi(const std::string &s, int lo, int hi, int fallback)
    {
        if (s.empty() || s.size() > 7) return fallback;
        try { return std::clamp(std::stoi(s), lo, hi); } catch (...) { return fallback; }
    }

    void show_generator(ENetEvent &event, ::world &w, const ::pos &at, const std::string &note = {})
    {
        const ::game_rules &r = w.game;
        const live_game &g = games[w.name];
        auto box = [](const char *key, const char *label, bool on) { return std::format("add_checkbox|{}|{}|{}|\n", key, label, on ? 1 : 0); };
        auto num = [](const char *key, const char *label, int v, int len) { return std::format("add_text_input|{}|{}|{}|{}|\n", key, label, v, len); };
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wGame Generator``|left|{}|\nadd_spacer|small|\n", GAME_GENERATOR_ID);
        if (!note.empty()) d += std::format("add_textbox|{}|left|\n", note);
        if (g.on) d += std::format("add_textbox|`2A game is running.`` Scores: {}|left|\n", scores_text(w, g));
        std::string name = r.name;
        std::erase_if(name, [](char c) { return c == '|' || c == '\n'; });
        d += std::format("add_text_input|name|Name|{}|20|\n", name);
        d += num("teams", "Teams (0 = free for all)", r.teams, 1) + num("lives", "Lives (0 = infinite)", r.lives, 3) + num("time", "Time in seconds (0 = no limit)", r.time, 5);
        d += num("goal", "Goal Score (0 = none)", r.goal, 5) + num("min_team", "Min Team Size", r.min_team, 2) + num("max_team", "Max Team Size (0 = no limit)", r.max_team, 2);
        d += "add_smalltext|Points for each action:|left|\n";
        d += num("pts_kill", "Kill", r.pts_kill, 4) + num("pts_last", "Last Standing", r.pts_last, 4) + num("pts_goal", "Goal", r.pts_goal, 4);
        d += num("pts_flag", "Flag", r.pts_flag, 4) + num("pts_smash", "Smash", r.pts_smash, 4) + num("pts_die", "Die", r.pts_die, 4);
        d += box("respawn_on_score", "Respawn on Score", r.respawn_on_score) + box("reset_on_score", "Reset on Score", r.reset_on_score);
        d += box("owner_plays", "Owner Plays", r.owner_plays) + box("late_joins", "Late Joins", r.late_joins);
        d += box("smash_enemy", "Smash Enemy Blocks", r.smash_enemy) + box("smash_own", "Smash Own Blocks", r.smash_own);
        d += num("player_hits", "Player Hits (0 = no PvP)", r.player_hits, 2) + num("block_hits", "Block Hits (0 = indestructible)", r.block_hits, 2);
        d += std::format("embed_data|x|{}\nembed_data|y|{}\nadd_button|save|`wSave``|noflags|0|0|\n", (int)at.x, (int)at.y);
        d += g.on ? "add_button|stop|`4End Game``|noflags|0|0|\n" : "add_button|start|`2Start Game``|noflags|0|0|\n";
        d += "add_quick_exit|\nend_dialog|game_generator|Cancel||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    std::optional<::pos> embedded(const ::hPipe &h)
    {
        const int x = atoi(h["x"].c_str()), y = atoi(h["y"].c_str());
        if (!in_world(x, y)) return std::nullopt;
        return ::pos{ x, y };
    }

    /* A player punched: an enemy (or anyone, free for all) standing on that tile takes a hit */
    void pvp_punch(ENetEvent &event, ::world &w, const ::pos &punch)
    {
        ::peer &p = *static_cast<::peer*>(event.peer->data);
        if (w.game.player_hits == 0) return;
        const long long ms = now_ms();
        if (ms - last_hit_ms[p.user_id] < HIT_GAP_MS) return;
        for (ENetPeer *e : players(w.name))
        {
            ::peer &o = *static_cast<::peer*>(e->data);
            if (&o == &p || (w.game.teams >= 1 && o.game.team == p.game.team && w.game.teams != 1)) continue;
            if (w.game.teams == 1) continue; // @note one team: nobody to fight
            const ::pos t = tile_of(o);
            if (std::abs(t.x - punch.x) > 0.5f || std::abs(t.y - punch.y) > 1.5f) continue;
            last_hit_ms[p.user_id] = ms;
            ++o.game.hits;
            o.game.last_hitter = p.user_id;
            send_varlist(e, { "OnTalkBubble", o.netid, std::format("`4Ouch!`` ({}/{})", o.game.hits, w.game.player_hits), 0u, 1u });
            if (o.game.hits >= w.game.player_hits)
            {
                score(w, *event.peer, w.game.pts_kill, std::format("knocked out {}{}``", TEAM_COLORS[o.game.team], o.growid));
                legend_track(*event.peer, legend_act::PVP_KILL, 1);
                if (o.game.in)
                {
                    ENetEvent victim{ .peer = e };
                    action::respawn(victim, "action|respawn_spike"); // @note a death: game_died() takes a life and sends them to their grave
                }
            }
            return;
        }
    }
}

bool game_wrench(ENetEvent &event, ::world &w, const ::pos &at)
{
    if (!in_world((int)at.x, (int)at.y)) return false;
    const short fg = w.blocks[cord(at.x, at.y)].fg;
    if (fg != GAME_GENERATOR_ID && !is_piece(fg)) return false;
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    std::erase_if(w.game_pieces, [&w](const ::game_piece &g) { return !in_world((int)g.pos.x, (int)g.pos.y) || !is_piece(w.blocks[cord(g.pos.x, g.pos.y)].fg); });
    const bool owner = can_edit_world(w, p);
    if (fg == GAME_GENERATOR_ID)
    {
        if (owner) show_generator(event, w, at);
        else
        {
            const live_game &g = games[w.name];
            send_varlist(event.peer, { "OnDialogRequest", std::format(
                "set_default_color|`o\nadd_label_with_icon|big|`w{}``|left|{}|\nadd_textbox|{}|left|\nadd_quick_exit|\nend_dialog|game_info|Close||\n",
                w.game.name, GAME_GENERATOR_ID, g.on ? std::format("A game is running! Scores: {}", scores_text(w, g)) : std::string{"No game is running right now."}) });
        }
        return true;
    }
    const u_char team = team_at(w, at);
    if (!owner)
    {
        on::ConsoleMessage(event.peer, std::format("This `w{}`` belongs to {}.", id_to_item((u_short)fg).raw_name, TEAM_NAMES[team]));
        return true;
    }
    std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`w{}``|left|{}|\nadd_textbox|Which team does this belong to? Now: {}|left|\n",
        id_to_item((u_short)fg).raw_name, fg, TEAM_NAMES[team]);
    for (int t = 0; t <= 4; ++t) d += std::format("add_button|team_{}|{}|noflags|0|0|\n", t, t == 0 ? "`7No team``" : TEAM_NAMES[t]);
    d += std::format("embed_data|x|{}\nembed_data|y|{}\nadd_quick_exit|\nend_dialog|game_piece|Cancel||\n", (int)at.x, (int)at.y);
    send_varlist(event.peer, { "OnDialogRequest", d });
    return true;
}

void game_piece_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    ::world *w = world_named(p.recent_worlds.back());
    const auto at = embedded(hPipe);
    const std::string clicked = hPipe["buttonClicked"];
    if (!w || !at || !clicked.starts_with("team_") || !is_piece(w->blocks[cord(at->x, at->y)].fg) || !can_edit_world(*w, p)) return;
    const u_char team = (u_char)std::clamp(atoi(clicked.substr(5).c_str()), 0, 4);
    auto it = std::ranges::find(w->game_pieces, *at, &::game_piece::pos);
    if (it == w->game_pieces.end()) w->game_pieces.push_back(::game_piece{ *at, team });
    else it->team = team;
    ::block &b = w->blocks[cord(at->x, at->y)];
    send_tile_update(event, ::gamePacket{ .id = b.fg, .punch = *at }, b, *w); // @note the new colour
    on::ConsoleMessage(event.peer, std::format("This `w{}`` now belongs to {}.", id_to_item((u_short)b.fg).raw_name, TEAM_NAMES[team]));
}

void game_generator_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    ::world *w = world_named(p.recent_worlds.back());
    const auto at = embedded(hPipe);
    if (!w || !at || w->blocks[cord(at->x, at->y)].fg != GAME_GENERATOR_ID || !can_edit_world(*w, p)) return;
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "stop") { finish(*w, "The owner ended it."); return; }
    if (clicked != "save" && clicked != "start") return;
    ::game_rules r = w->game;
    std::string name = hPipe["name"];
    std::erase_if(name, [](char c) { return c == '`' || c == '|' || (u_char)c < 32; });
    r.name = name.empty() ? std::string{"Game"} : name.substr(0, 20);
    r.teams = (u_char)clampi(hPipe["teams"], 0, 4, r.teams);
    r.lives = (u_char)clampi(hPipe["lives"], 0, 100, r.lives);
    r.time = clampi(hPipe["time"], 0, 86400, r.time);
    r.goal = clampi(hPipe["goal"], 0, 1000000, r.goal);
    r.min_team = (u_char)clampi(hPipe["min_team"], 0, 50, r.min_team);
    r.max_team = (u_char)clampi(hPipe["max_team"], 0, 50, r.max_team);
    r.pts_kill = clampi(hPipe["pts_kill"], -1000, 1000, r.pts_kill);
    r.pts_last = clampi(hPipe["pts_last"], -1000, 1000, r.pts_last);
    r.pts_goal = clampi(hPipe["pts_goal"], -1000, 1000, r.pts_goal);
    r.pts_flag = clampi(hPipe["pts_flag"], -1000, 1000, r.pts_flag);
    r.pts_smash = clampi(hPipe["pts_smash"], -1000, 1000, r.pts_smash);
    r.pts_die = clampi(hPipe["pts_die"], -1000, 1000, r.pts_die);
    auto flag = [&](const char *k) { return hPipe[k] == "1"; };
    r.respawn_on_score = flag("respawn_on_score"); r.reset_on_score = flag("reset_on_score"); r.owner_plays = flag("owner_plays");
    r.late_joins = flag("late_joins"); r.smash_enemy = flag("smash_enemy"); r.smash_own = flag("smash_own");
    r.player_hits = (u_char)clampi(hPipe["player_hits"], 0, 20, r.player_hits);
    r.block_hits = (u_char)clampi(hPipe["block_hits"], 0, 50, r.block_hits);
    if (games[w->name].on && clicked == "save") return show_generator(event, *w, *at, "`4The rules can't change while a game is running.``");
    w->game = r;
    if (clicked == "save") return show_generator(event, *w, *at, "`2Saved.``");
    if (const std::string why = start(event, *w); !why.empty()) show_generator(event, *w, *at, std::format("`4{}``", why));
}

bool game_punch_tile(ENetEvent &event, ::world &w, const ::pos &tile)
{
    auto it = games.find(w.name);
    if (it == games.end() || !it->second.on || !in_world((int)tile.x, (int)tile.y)) return false;
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    ::block &b = w.blocks[cord(tile.x, tile.y)];
    if (b.fg != GAME_BLOCK_ID) return false;
    if (!p.game.in) return true; // @note spectators don't smash the game
    const u_char team = team_at(w, tile);
    const bool own = w.game.teams >= 1 && team == p.game.team;
    if (w.game.block_hits == 0 || (own && !w.game.smash_own) || (!own && !w.game.smash_enemy)) return true;
    live_game &g = it->second;
    if (++g.block_hits[cord(tile.x, tile.y)] < w.game.block_hits) return true;
    g.block_hits.erase(cord(tile.x, tile.y));
    g.gone.push_back(lifted{ tile, GAME_BLOCK_ID, team });
    set_tile(w, tile, 0);
    score(w, *event.peer, w.game.pts_smash, std::format("smashed a {} block", TEAM_NAMES[team]));
    return true;
}

void game_moved(ENetEvent &event, ::world &w, int state, const ::pos &punch)
{
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    auto it = games.find(w.name);
    if (it == games.end() || !it->second.on || !p.game.in) return;
    if (state & PUNCHED) pvp_punch(event, w, punch);
    if (!p.game.in) return;
    const ::pos t = tile_of(p);
    if (!in_world((int)t.x, (int)t.y)) return;
    const short fg = w.blocks[cord(t.x, t.y)].fg;
    const u_char team = team_at(w, t);
    const bool ours = w.game.teams == 0 || team == p.game.team || team == 0;
    if (fg == GAME_FLAG_ID && !ours && p.game.flag == 0)
    {
        /* An enemy flag: off it comes */
        live_game &g = it->second;
        p.game.flag = team;
        auto home = std::ranges::find_if(g.gone, [&](const lifted &l) { return l.id == GAME_FLAG_ID && l.at == t; });
        p.game.flag_home = t;
        if (home == g.gone.end()) g.gone.push_back(lifted{ t, GAME_FLAG_ID, team });
        set_tile(w, t, 0);
        world_line(w.name, std::format("{}{}`` grabbed the {} flag!", TEAM_COLORS[p.game.team], p.growid, TEAM_NAMES[team]));
        return;
    }
    if (fg == GAME_GOAL_ID && ours)
    {
        if (p.game.flag != 0)
        {
            const u_char taken = p.game.flag;
            const ::pos home = p.game.flag_home;
            p.game.flag = 0;
            if (in_world((int)home.x, (int)home.y) && w.blocks[cord(home.x, home.y)].fg == 0) set_tile(w, home, GAME_FLAG_ID); // @note the flag goes home
            score(w, *event.peer, w.game.pts_flag, std::format("captured the {} flag", TEAM_NAMES[taken]));
        }
        else if (w.game.pts_goal != 0 && !p.game.on_goal)
        {
            p.game.on_goal = true; // @note scores once until they step off
            score(w, *event.peer, w.game.pts_goal, "reached the goal");
        }
        return;
    }
    p.game.on_goal = false;
}

std::optional<::pos> game_died(ENetEvent &event)
{
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    if (!p.game.in) return std::nullopt;
    ::world *w = world_named(p.game.world);
    if (!w || !games[w->name].on) { p.game = ::game_player{}; return std::nullopt; }
    p.game.hits = 0;
    /* A carried flag falls where they were */
    if (p.game.flag != 0)
    {
        const ::pos home = p.game.flag_home;
        p.game.flag = 0;
        if (in_world((int)home.x, (int)home.y) && w->blocks[cord(home.x, home.y)].fg == 0) set_tile(*w, home, GAME_FLAG_ID);
    }
    if (w->game.pts_die != 0) score(*w, *event.peer, w->game.pts_die, "died");
    if (!p.game.in) return std::nullopt; // @note the game ended on that
    if (p.game.lives > 0 && --p.game.lives == 0)
    {
        world_line(w->name, std::format("{}{}`` is out of lives and out of the game!", TEAM_COLORS[p.game.team], p.growid));
        p.game = ::game_player{};
        paint_name(*event.peer);
        last_standing(*w);
        return std::nullopt;
    }
    if (p.game.lives > 0) on::ConsoleMessage(event.peer, std::format("You have `w{}`` {} left.", p.game.lives, p.game.lives == 1 ? "life" : "lives"));
    return grave_of(*w, p.game.team);
}

void game_entered(ENetEvent &event, ::world &w)
{
    auto it = games.find(w.name);
    if (it == games.end() || !it->second.on) return;
    /* The newcomer sees the players in their colours */
    for (ENetPeer *e : players(w.name))
    {
        const ::peer &o = *static_cast<::peer*>(e->data);
        send_varlist(event.peer, { "OnNameChanged", std::format("{}{}``", TEAM_COLORS[o.game.team], o.growid), title_json(o) }, o.netid);
    }
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    on::ConsoleMessage(event.peer, std::format("A game of `w{}`` is running here. Scores: {}", w.game.name, scores_text(w, it->second)));
    if (!w.game.late_joins || (!w.game.owner_plays && w.owner != 0 && p.user_id == w.owner)) return;
    std::array<int, 5> count{};
    for (ENetPeer *e : players(w.name)) ++count[static_cast<::peer*>(e->data)->game.team];
    const int team = smallest_team(w, count);
    if (team >= 0) join_game(*event.peer, w, (u_char)team);
}

void game_left(::peer &p)
{
    if (!p.game.in) return;
    const std::string name = p.game.world;
    const ::pos home = p.game.flag_home;
    const bool flag = p.game.flag != 0;
    p.game = ::game_player{};
    if (::world *w = world_named(name))
    {
        if (flag && in_world((int)home.x, (int)home.y) && w->blocks[cord(home.x, home.y)].fg == 0) set_tile(*w, home, GAME_FLAG_ID);
        last_standing(*w);
    }
}

void games_tick()
{
    static long long last = 0;
    const long long now = now_s();
    if (now == last) return;
    last = now;
    for (auto &[name, g] : games)
    {
        if (!g.on || g.ends == 0) continue;
        ::world *w = world_named(name);
        if (!w) { g = live_game{}; continue; }
        const long long left = g.ends - now;
        if (left <= 0) { finish(*w, "Time's up!"); continue; }
        if ((left == 60 || left == 30 || left == 10) && g.warned != left)
        {
            g.warned = left;
            world_line(name, std::format("`w{}`` seconds left! Scores: {}", left, scores_text(*w, g)));
        }
    }
}
