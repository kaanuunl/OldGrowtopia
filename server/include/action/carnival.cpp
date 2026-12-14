#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "action/dialog_return/legendary.hpp"
#include "automate/events.hpp"
#include "automate/scheduler.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "carnival.hpp"

#include <map>

namespace
{
    constexpr short BEDROCK = 8, MAIN_DOOR_ID = 6, DEATH_SPIKES = 162, LAVA = 4, EVIL_EYE = 1226;
    constexpr short CARNIVAL_BLOCK = 1882, CARNIVAL_WALLPAPER = 1878, CARNIVAL_PLATFORM = 1914, CARNIVAL_SIGN = 1906, CARNIVAL_TENT = 1910, CARNIVAL_LANDING = 1912;
    constexpr short TICKET_BOOTH = 1902, RINGMASTER = 1900, BULLSEYE = 1908, MIRROR_BLOCK = 1926, SPIKEBALL = 2568;
    constexpr short CREEP_PLATFORM = 7180, CREEP_OFF = 7182, CARD_BACK = 1916;
    constexpr short GOLDEN_TICKET = 1898, WORLD_LOCK = 242, FUNTIME_BLOCK = 3532;
    constexpr short CARD_FACES[8] = { 1920, 1918, 1922, 1924, 742, 744, 746, 748 }; // @note Star, Pentagon, Sizzle, Plus, Spade, Club, Heart, Diamond
    constexpr short MYSTERY[] = { 2980, 3010, 3158, 3802, 8842, 10064, 12290 };
    constexpr short RINGS[] = { 1932, 1904, 1986, 1874, 1876, 1996, 2970, 3174, 6028, 6846, 8962, 11094 };
    const ::pos LANDING{ CARNIVAL_LANDING_X, CARNIVAL_LANDING_Y };
    constexpr int RING_STEPS = 10, RING_PRICE = 10, RING_LEVEL = 20, FUNTIME_WINS = 50;

    /* Rarity per Golden Ticket: 100, 90 wearing the Ring Of Savings ("save 10% on Golden Ticket prices (pay 90 rarity per ticket, or get 33 per World Lock)") */
    int ticket_rarity(const ::peer &p) { return std::ranges::find(p.clothing, (float)3140) != p.clothing.end() ? 90 : 100; }

    enum class game : u_char { SHOOTING, CONCENTRATION, MIRROR_MAZE, GULCH, DEATH_RACE, SPIKY, BRUTAL };
    struct game_def { const char *name; game kind; int seconds; short common, rare, ultimate; int tent_x; };
    /* Rooms: index = row * 5 + column; row 0 is the upper row */
    constexpr game_def GAMES[10] = {
        { "Shooting Gallery",   game::SHOOTING,      60, 1890, 1894, 1892,  3 }, // @note left: Yellow Pennant, Lion Block, Lion Taming Whip
        { "Concentration",      game::CONCENTRATION, 90, 1888, 1928, 1944, 11 }, // @note left: Green Pennant, Ringmaster Hat, Diamond Diaper
        { "Mirror Maze",        game::MIRROR_MAZE,   60, 1882, 1872, 1942, 19 }, // @note Carnival Block, Funhouse Mirror, Calliope
        { "Concentration",      game::CONCENTRATION, 90, 1914, 1906, 1938, 27 }, // @note right: Carnival Platform, Carnival Sign, Diamond Wings
        { "Shooting Gallery",   game::SHOOTING,      60, 1886, 1896, 1934, 35 }, // @note right: Blue Pennant, Elephant Block, Orbs Of Elixir
        { "Growganoth Gulch",   game::GULCH,         60, 1884, 1880, 1936, 65 }, // @note left: Red Pennant, Carnival Awning, Blazing Electro Wings
        { "Death Race 5000",    game::DEATH_RACE,    45, 2238, 2220, 2216, 73 }, // @note Carnival Pipe, Tiny Tank, Edvoid's Fire-Nado
        { "Spiky Survivor",     game::SPIKY,         40, 7178, 7176, 7136, 81 }, // @note Carnival Ladders, Dragon Block, Ethereal Rainbow Dragon
        { "Brutal Bounce",      game::BRUTAL,       120, 2568, 2570, 2572, 89 }, // @note Carnival Spikeball, Carny Vest, Flame Scythe
        { "Growganoth Gulch",   game::GULCH,         60, 1878, 1930, 1940, 97 }, // @note right: Carnival Wallpaper, Ringmaster Suit, Diamond Rocket Shoes
    };
    int x0_of(int room) { return 20 * (room % 5); }
    int y0_of(int room) { return room < 5 ? 1 : 20; }
    int feet_of(int room) { return y0_of(room) + 17; }
    bool in_room(int room, int x, int y) { return x > x0_of(room) && x < x0_of(room) + 19 && y > y0_of(room) && y < y0_of(room) + 18; }
    int room_at(int x, int y) { for (int r = 0; r < 10; ++r) if (in_room(r, x, y)) return r; return -1; }

    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    struct rng
    {
        u_int s;
        explicit rng(u_int seed) : s(seed ? seed : 1) {}
        u_int next() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; }
        int range(int lo, int hi) { return lo + (int)(next() % (u_int)(hi - lo + 1)); }
    };

    /* ---------------- the games being played ---------------- */

    struct running
    {
        std::vector<int> players{};   // @note user ids still in the game
        long long ends{}, started{};  // @note steady ms; started 0 = Brutal Bounce waiting for a second player
        int score{};
        std::vector<::pos> spots{};   // @note Shooting Gallery: target spots; Concentration: card spots
        std::vector<short> faces{};   // @note Concentration: the face under each card
        std::vector<bool> open{};     // @note Concentration: face up (matched or being looked at)
        int first{-1};                // @note Concentration: the card turned up first
        bool busy{};                  // @note Concentration: two cards are showing, wait
        long long next_step{};        // @note platforms blinking / crumbling
        std::vector<std::pair<::pos, long long>> balls{}; // @note Brutal Bounce: spikeballs and when they go
    };
    std::map<std::string, std::array<std::optional<running>, 10>> games{};

    ENetPeer *peer_of(const std::string &world, int uid)
    {
        ENetPeer *found = nullptr;
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &e) { if (static_cast<::peer*>(e.data)->user_id == uid) found = &e; });
        if (!found) for (ENetPeer *e : peers("", PEER_ALL)) { ::peer *p = static_cast<::peer*>(e->data); if (p && p->user_id == uid && p->recent_worlds.back() == world) found = e; }
        return found;
    }

    ::world *world_named(const std::string &name)
    {
        auto w = std::ranges::find(worlds, name, &::world::name);
        return w == worlds.end() ? nullptr : &*w;
    }

    void say(ENetPeer &peer, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        send_varlist(&peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
        on::ConsoleMessage(&peer, text);
    }

    void teleport(ENetPeer &peer, int x, int y)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        p->pos = ::pos{ x * 32.0f, y * 32.0f };
        send_varlist(&peer, { "OnSetPos", CL_Vec2f{ p->pos.x, p->pos.y } }, p->netid);
    }

    void set_tile(::world &w, int x, int y, short fg, bool toggled = false)
    {
        if (!in_world(x, y)) return;
        ::block &b = w.blocks[cord(x, y)];
        b.fg = fg;
        if (toggled) b.state[2] |= S_TOGGLE; else b.state[2] &= ~S_TOGGLE;
        ENetPeer *any = nullptr;
        peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &e) { if (!any) any = &e; });
        if (!any) return;
        ENetEvent ev{ .peer = any };
        send_tile_update(ev, ::gamePacket{ .id = fg, .punch = ::pos(x, y) }, b, w);
    }

    void give(ENetPeer &peer, ::world &w, short id, short count)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        ENetEvent ev{ .peer = &peer };
        const bool new_slot = std::ranges::find(p->slots, id, &::slot::id) == p->slots.end();
        const int fits = (new_slot && (int)p->slots.size() >= p->slot_size) ? 0 : std::min<int>(count, inventory_room(*p, id));
        if (fits > 0) modify_item_inventory(ev, ::slot(id, (short)fits));
        if (count - fits > 0)
        {
            object_source = "Carnival prize";
            add_object(ev, ::slot(id, (short)(count - fits)), ::pos{ LANDING.x * 32.0f + 8.0f, LANDING.y * 32.0f + 8.0f }, w);
        }
        p->persist();
    }

    int have(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : std::max<int>(0, it->count);
    }

    /* The room as built: what a game changes is put back for the next player */
    void build_room(::world &w, int room, u_int seed);

    void end_game(::world &w, int room, int winner_uid, const std::string &why)
    {
        auto &slot = games[w.name][room];
        if (!slot) return;
        const running game_state = *slot;
        slot.reset();
        const game_def &g = GAMES[room];
        for (int uid : game_state.players)
        {
            ENetPeer *e = peer_of(w.name, uid);
            if (!e) continue;
            ::peer *p = static_cast<::peer*>(e->data);
            teleport(*e, (int)LANDING.x, (int)LANDING.y);
            if (uid != winner_uid) { say(*e, std::format("`4{}``{}", g.name, why.empty() ? " - better luck next time!" : " - " + why)); continue; }
            const int roll = RandomRange(1, 100);
            const short prize = roll <= 3 ? g.ultimate : roll <= 23 ? g.rare : g.common;
            give(*e, w, prize, 1);
            std::string line = std::format("`2You won {}!`` Your prize: `w{}``{}", g.name, id_to_item(prize).raw_name,
                prize == g.ultimate ? " - the `5Ultimate Prize``!" : prize == g.rare ? " - a `5Rare Prize``!" : "!");
            if (RandomRange(1, 100) <= 5)
            {
                const short mystery = MYSTERY[RandomRange(0, (int)std::size(MYSTERY))];
                give(*e, w, mystery, 1);
                line += std::format(" And a `5Mystery Prize``: `w{}``!", id_to_item(mystery).raw_name);
            }
            say(*e, line);
            if (++p->profile.carnival_wins == FUNTIME_WINS)
            {
                give(*e, w, FUNTIME_BLOCK, 1);
                say(*e, "`5You've won 50 Carnival games!`` Here's a `wFuntime Block``!");
            }
            ring_track(*e, legend_act::CARNIVAL_WIN, 1);
            security_record(*e, "CARNIVAL_WIN", std::format("{} in {}: prize {}", g.name, w.name, prize), false);
        }
        build_room(w, room, (u_int)RandomRange(1, 1 << 30));
        /* Everyone else in the world sees the room put back */
        ENetPeer *any = nullptr;
        peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &e) { if (!any) any = &e; });
        if (any)
        {
            ENetEvent ev{ .peer = any };
            for (int y = y0_of(room); y <= y0_of(room) + 18; ++y)
                for (int x = x0_of(room); x <= x0_of(room) + 19; ++x)
                    send_tile_update(ev, ::gamePacket{ .id = w.blocks[cord(x, y)].fg, .punch = ::pos(x, y) }, w.blocks[cord(x, y)], w);
        }
    }

    int game_of(const std::string &world, int uid)
    {
        auto it = games.find(world);
        if (it == games.end()) return -1;
        for (int r = 0; r < 10; ++r)
            if (it->second[r] && std::ranges::find(it->second[r]->players, uid) != it->second[r]->players.end()) return r;
        return -1;
    }

    /* ---------------- building ---------------- */

    void build_room(::world &w, int room, u_int seed)
    {
        auto at = [&](int x, int y) -> ::block & { return w.blocks[cord(x, y)]; };
        auto fg = [&](int x, int y, short id, bool toggled = false) { if (!in_world(x, y)) return; at(x, y).fg = id; if (toggled) at(x, y).state[2] |= S_TOGGLE; else at(x, y).state[2] &= ~S_TOGGLE; };
        const int x0 = x0_of(room), y0 = y0_of(room), F = feet_of(room);
        for (int y = y0; y <= y0 + 18; ++y)
            for (int x = x0; x <= x0 + 19; ++x)
            {
                const bool wall = x == x0 || x == x0 + 19 || y == y0 || y == y0 + 18;
                fg(x, y, wall ? BEDROCK : 0);
                at(x, y).bg = CARNIVAL_WALLPAPER;
            }
        rng r{ seed };
        switch (GAMES[room].kind)
        {
            case game::SHOOTING:
                for (int x = x0 + 4; x <= x0 + 15; ++x) { fg(x, y0 + 14, CARNIVAL_PLATFORM); fg(x, y0 + 11, CARNIVAL_PLATFORM); }
                break;
            case game::CONCENTRATION:
                for (int x = x0 + 2; x <= x0 + 17; ++x) fg(x, y0 + 14, CARNIVAL_PLATFORM);
                for (int k = 0; k < 8; ++k) { fg(x0 + 3 + 2 * k, F, CARD_BACK); fg(x0 + 3 + 2 * k, y0 + 13, CARD_BACK); }
                break;
            case game::MIRROR_MAZE:
            {
                /* Four corridors; each floor has one hidden way down, and mirrors stand in the corridors */
                constexpr int FLOORS[3] = { 5, 9, 13 };
                constexpr int TOPS[4] = { 1, 6, 10, 14 }, BOTTOMS[4] = { 4, 8, 12, 17 };
                int entry = x0 + 1;
                for (int k = 0; k < 4; ++k)
                {
                    const int hole = k < 3 ? x0 + r.range(3, 16) : (entry < x0 + 10 ? x0 + 18 : x0 + 1);
                    if (k < 3) for (int x = x0 + 1; x <= x0 + 18; ++x) fg(x, y0 + FLOORS[k], MIRROR_BLOCK, x == hole);
                    for (int m = 0; m < 2; ++m)
                    {
                        const int mx = x0 + r.range(2, 17);
                        if (mx == hole || mx == entry) continue;
                        const bool between = (mx > std::min(entry, hole)) && (mx < std::max(entry, hole));
                        const bool passable = between || r.range(0, 1) == 0;
                        for (int y = y0 + TOPS[k]; y <= y0 + BOTTOMS[k]; ++y) if (at(mx, y).fg == 0) fg(mx, y, MIRROR_BLOCK, passable);
                    }
                    if (k == 3) fg(hole, F, BULLSEYE);
                    entry = hole;
                }
                break;
            }
            case game::GULCH:
            {
                constexpr int SWAY[] = { 0, 4, 8, 4 };
                int k = 0;
                for (int y = F - 2; y >= y0 + 3; y -= 2, ++k)
                {
                    const int x = x0 + 5 + SWAY[k % 4];
                    for (int dx = 0; dx < 3; ++dx) fg(x + dx, y, CREEP_PLATFORM);
                    if (k % 3 == 1) fg(x0 + 1, y - 1, EVIL_EYE);
                    if (k % 3 == 2) fg(x0 + 18, y - 1, EVIL_EYE);
                    if (y - 2 < y0 + 3) fg(x + 1, y - 1, BULLSEYE);
                }
                break;
            }
            case game::DEATH_RACE:
                for (int x = x0 + 3; x <= x0 + 16; ++x) fg(x, F, LAVA);
                for (int x = x0 + 4; x <= x0 + 16; x += 3) fg(x, F - 2, CARNIVAL_BLOCK);
                for (int x = x0 + 5; x <= x0 + 15; x += 3) fg(x, F - 6, DEATH_SPIKES);
                fg(x0 + 18, F, BULLSEYE);
                break;
            case game::SPIKY:
                for (int x = x0 + 1; x <= x0 + 18; ++x) { fg(x, F, SPIKEBALL); fg(x, F - 3, CARNIVAL_PLATFORM); }
                break;
            case game::BRUTAL:
                break;
        }
    }

    /* ---------------- the games ---------------- */

    void start_game(ENetPeer &peer, ::world &w, int room)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        auto &slot = games[w.name][room];
        const game_def &g = GAMES[room];
        const int x0 = x0_of(room), y0 = y0_of(room), F = feet_of(room);
        if (g.kind == game::BRUTAL && slot)
        {
            /* A second player: the bounce begins */
            slot->players.push_back(p->user_id);
            teleport(peer, x0 + 3 + 3 * (int)(slot->players.size() % 4), F);
            if (!slot->started)
            {
                slot->started = now_ms();
                slot->ends = slot->started + g.seconds * 1000ll;
                for (int uid : slot->players)
                    if (ENetPeer *e = peer_of(w.name, uid)) say(*e, "`5Brutal Bounce begins!`` Punch to summon Carnival Spikeballs - the last one standing wins!");
            }
            return;
        }
        running r{};
        r.players.push_back(p->user_id);
        r.started = now_ms();
        r.ends = r.started + g.seconds * 1000ll;
        switch (g.kind)
        {
            case game::SHOOTING:
                for (const int y : { F, y0 + 13, y0 + 10 })
                    for (const int dx : { 5, 8, 11, 14, 17 }) r.spots.emplace_back(x0 + dx, y);
                teleport(peer, x0 + 2, F);
                say(peer, "`5Shooting Gallery!`` Punch 30 Bullseyes before time runs out!");
                break;
            case game::CONCENTRATION:
            {
                for (int k = 0; k < 8; ++k) { r.spots.emplace_back(x0 + 3 + 2 * k, F); r.spots.emplace_back(x0 + 3 + 2 * k, y0 + 13); }
                for (short f : CARD_FACES) { r.faces.push_back(f); r.faces.push_back(f); }
                for (int k = (int)r.faces.size() - 1; k > 0; --k) std::swap(r.faces[k], r.faces[RandomRange(0, k)]);
                r.open.assign(16, false);
                teleport(peer, x0 + 2, F);
                say(peer, "`5Concentration!`` Punch the cards and find all eight pairs!");
                break;
            }
            case game::MIRROR_MAZE: teleport(peer, x0 + 1, y0 + 4); say(peer, "`5Mirror Maze!`` Find your way to the Bullseye. Not every mirror is a wall..."); break;
            case game::GULCH: teleport(peer, x0 + 2, F); say(peer, "`5Growganoth Gulch!`` Climb to the Bullseye before the platforms drop you!"); break;
            case game::DEATH_RACE: teleport(peer, x0 + 1, F); say(peer, "`5Death Race 5000!`` Through the lava and spikes to the Bullseye!"); break;
            case game::SPIKY: r.next_step = r.started + 3000; teleport(peer, x0 + 9, F - 4); say(peer, std::format("`5Spiky Survivor!`` Stay on the platforms for {} seconds!", g.seconds)); break;
            case game::BRUTAL:
                r.started = 0; // @note waiting for a second player
                r.ends = now_ms() + 60'000;
                teleport(peer, x0 + 3, F);
                say(peer, "`5Brutal Bounce!`` Waiting for another player to join...");
                break;
        }
        slot = std::move(r);
    }

    /* Shooting Gallery: keep three Bullseyes up */
    void pop_targets(::world &w, int room, running &r)
    {
        int up = 0;
        for (const ::pos &s : r.spots) if (w.blocks[cord(s.x, s.y)].fg == BULLSEYE) ++up;
        for (int tries = 0; up < 3 && tries < 30; ++tries)
        {
            const ::pos &s = r.spots[RandomRange(0, (int)r.spots.size())];
            if (w.blocks[cord(s.x, s.y)].fg == BULLSEYE) continue;
            set_tile(w, (int)s.x, (int)s.y, BULLSEYE);
            ++up;
        }
    }

    void punch_card(ENetPeer &peer, ::world &w, int room, running &r, int x, int y)
    {
        const auto it = std::ranges::find(r.spots, ::pos(x, y));
        if (it == r.spots.end() || r.busy) return;
        const int k = (int)(it - r.spots.begin());
        if (r.open[k]) return;
        r.open[k] = true;
        set_tile(w, x, y, r.faces[k]);
        if (r.first < 0) { r.first = k; return; }
        const int a = r.first;
        r.first = -1;
        if (r.faces[a] == r.faces[k])
        {
            if (std::ranges::all_of(r.open, [](bool o) { return o; })) end_game(w, room, static_cast<::peer*>(peer.data)->user_id, "");
            return;
        }
        /* Not a pair: both turn back over in a moment */
        r.busy = true;
        const std::string world = w.name;
        scheduler::after_ms(900, [world, room, a, k] {
            ::world *wp = world_named(world);
            if (!wp) return;
            auto &slot = games[world][room];
            if (!slot || slot->open.size() != 16) return;
            slot->open[a] = slot->open[k] = false;
            slot->busy = false;
            set_tile(*wp, (int)slot->spots[a].x, (int)slot->spots[a].y, CARD_BACK);
            set_tile(*wp, (int)slot->spots[k].x, (int)slot->spots[k].y, CARD_BACK);
        });
    }

    /* ---------------- the Ringmaster ---------------- */

    enum rtask : u_char { R_DELIVER, R_FRUIT, R_PLANT, R_SMASH, R_SMASH_RARITY, R_XP, R_GEMS, R_LOCKS, R_SURGERY, R_WINS, R_PROVIDERS, R_TOKENS, R_GEIGER, R_FISHING, R_VILLAINS, R_COUNT };
    constexpr short DELIVERABLES[] = { 2, 4, 10, 14, 16 }; // @note Dirt, Lava, Rock, Cave Background, Grass

    void new_task(::peer &p)
    {
        auto &pr = p.profile;
        pr.ring_task = (u_char)RandomRange(0, R_COUNT); // @note every task, the last one too (the top is left out)
        pr.ring_progress = 0;
        pr.ring_item = 0;
        switch (pr.ring_task)
        {
            case R_DELIVER: pr.ring_item = DELIVERABLES[RandomRange(0, (int)std::size(DELIVERABLES))]; pr.ring_goal = RandomRange(5, 20) * 10; break;
            case R_FRUIT: case R_PLANT: case R_SMASH_RARITY: pr.ring_goal = RandomRange(10, 30) * 100; break;
            case R_SMASH: pr.ring_goal = RandomRange(20, 60) * 10; break;
            case R_XP: pr.ring_goal = RandomRange(10, 30) * 100; break;
            case R_GEMS: pr.ring_goal = RandomRange(10, 50) * 100; break;
            case R_LOCKS: pr.ring_goal = 1; break;
            case R_SURGERY: pr.ring_goal = RandomBetween(1, 2); break;
            case R_WINS: pr.ring_goal = RandomRange(2, 4); break;
            case R_PROVIDERS: pr.ring_goal = RandomRange(2, 6) * 10; break;
            case R_TOKENS: pr.ring_goal = RandomBetween(1, 2); break;
            case R_GEIGER: pr.ring_goal = 1; break;
            case R_FISHING: pr.ring_goal = RandomRange(2, 6) * 100; break;
            case R_VILLAINS: pr.ring_goal = RandomRange(1, 3); break;
        }
    }

    std::string task_text(const ::peer &p)
    {
        const auto &pr = p.profile;
        const long long q = pr.ring_goal;
        switch (pr.ring_task)
        {
            case R_DELIVER: return std::format("Your task is to bring me `w{}`` of them `w{}`` things!", q, id_to_item(pr.ring_item).raw_name);
            case R_FRUIT: return std::format("You must pluck `w{}`` rarity worth of delicious fruit from any tree! I don't want the fruit, I'm just mad that it's up there!", q);
            case R_PLANT: return std::format("You must plant `w{}`` rarity worth of trees!", q);
            case R_SMASH: return std::format("You must crush `w{}`` blocks for me! I don't care what kind!", q);
            case R_SMASH_RARITY: return std::format("You must pummel `w{}`` rarity worth of blocks! Destroy!", q);
            case R_XP: return std::format("Here's a freeform quest for you - I don't care what you do, just earn `w{}`` XP doing it!", q);
            case R_GEMS: return std::format("It's traditional to grease the palm of an old carnie such as myself... What I mean by that is, give me `w{}`` Gems. Now.", q);
            case R_LOCKS: return std::format("Your task is to bring me `w{}`` of them World Lock things!", q);
            case R_SURGERY: return std::format("Do some good for the world. Save `w{}`` ailing Growtopians by performing surgery!", q);
            case R_WINS: return std::format("I do have this lovely carnival all around me. How about you win `w{}`` carnival games?", q);
            case R_PROVIDERS: return std::format("I need you to go pick up some groceries for me. Collect `w{}`` items from Providers.", q);
            case R_TOKENS: return std::format("Prove your skill! Earn `w{}`` Growtokens! You can keep the Growtokens.", q);
            case R_GEIGER: return std::format("Let's see how good you are at finding stuff. Go collect `w{}`` radioactive items with a Geiger Counter. You can keep them!", q);
            case R_VILLAINS: return std::format("This town just isn't safe! Can you defeat `w{}`` villains?", q);
            case R_FISHING: return std::format("I hate fish. Could you go catch `w{}``lbs of fish? You can keep them, I just wanna know they suffered.", q);
        }
        return {};
    }

    bool delivery(u_char task) { return task == R_DELIVER || task == R_GEMS || task == R_LOCKS; }

    void show_ringmaster(ENetEvent &event, const ::pos &at)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        if (!event_on(game_event::CARNIVAL) && p->role < MODERATOR)
            return say(*event.peer, "Don't bother the Ringmaster when he's resting.");
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wThe Ringmaster``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", RINGMASTER, (int)at.x, (int)at.y);
        auto &pr = p->profile;
        if (pr.ring_step == 0)
        {
            if (p->level[0] < RING_LEVEL)
                d += "add_textbox|Come back when you're level 20, and I'll have a quest for you!|left|\n";
            else
            {
                d += "add_textbox|You are about to embark on a magical journey! It won't be easy, but the reward is one of the fine rings from my vast collection. You don't get to pick which one, mind you.|left|\n";
                d += "add_textbox|I've got a lot of rings sitting in my bag, with a lot of magical properties. If you want one, picked randomly at my discretion, you'll need to complete 10 little tasks for me.|left|\n";
                d += "add_textbox|You can quit your quest at any time, but if you do, you'll lose all your progress, and you'll have to pay another 10 Golden Tickets to start again!|left|\n";
                d += std::format("add_textbox|So... are you truly prepared to hand over `w10 Golden Tickets`` and embark on the Quest For The Ring? (You have `w{}``.)|left|\n", have(*p, GOLDEN_TICKET));
                d += "add_button|start|`2Begin the Quest For The Ring``|noflags|0|0|\n";
            }
            for (short ring : RINGS)
                if (have(*p, ring) >= 5)
                    d += std::format("add_button|trade_{}|Trade 5 `w{}`` for another ring|noflags|0|0|\n", ring, id_to_item(ring).raw_name);
        }
        else
        {
            d += std::format("add_textbox|`wQuest For The Ring``: task `w{}`` of {}.|left|\nadd_spacer|small|\n", pr.ring_step, RING_STEPS);
            d += std::format("add_textbox|{}|left|\n", task_text(*p));
            if (!delivery(pr.ring_task)) d += std::format("add_smalltext|Progress: `w{}`` / {}|left|\n", pr.ring_progress, pr.ring_goal);
            if (delivery(pr.ring_task)) d += "add_button|deliver|`2Deliver``|noflags|0|0|\n";
            else if (pr.ring_progress >= pr.ring_goal) d += "add_button|done|`2It's done!``|noflags|0|0|\n";
            d += "add_button|giveup|`4Give up the quest``|noflags|0|0|\n";
        }
        d += "end_dialog|ringmaster|Goodbye|\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    void advance_ring(ENetEvent &event)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        auto &pr = p->profile;
        auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
        if (pr.ring_step >= RING_STEPS)
        {
            pr.ring_step = 0;
            const short ring = RINGS[RandomRange(0, (int)std::size(RINGS))];
            if (w != worlds.end()) give(*event.peer, *w, ring, 1);
            say(*event.peer, std::format("`5The Ringmaster:`` You've done it! Here's your ring: `w{}``!", id_to_item(ring).raw_name));
            security_record(*event.peer, "RING_QUEST", std::format("ring {}", ring), false);
            p->persist();
            return;
        }
        ++pr.ring_step;
        new_task(*p);
        p->persist();
        say(*event.peer, std::format("`5The Ringmaster:`` Task {} of {}: {}", pr.ring_step, RING_STEPS, task_text(*p)));
    }
}

/* ---------------- the interface ---------------- */

bool carnival_world(const std::string &name)
{
    if (!name.starts_with("CARNIVAL")) return false;
    const std::string rest = name.substr(8);
    if (rest.empty()) return true;
    if (rest.size() > 2 || rest[0] == '0' || !std::ranges::all_of(rest, [](char c) { return std::isdigit((u_char)c); })) return false;
    return std::atoi(rest.c_str()) <= 50;
}

void build_carnival(::world &world)
{
    world.blocks.assign(6000, ::block{0, 0});
    auto at = [&](int x, int y) -> ::block & { return world.blocks[cord(x, y)]; };
    for (int x = 0; x < 100; ++x)
    {
        for (int y = 54; y < 60; ++y) { at(x, y).fg = BEDROCK; at(x, y).bg = 14; }
        at(x, 52).fg = at(x, 53).fg = CARNIVAL_BLOCK;
        at(x, 0).fg = BEDROCK;
        for (int y = 39; y <= 51; ++y) at(x, y).bg = CARNIVAL_WALLPAPER;
    }
    for (int room = 0; room < 10; ++room) build_room(world, room, (u_int)(room * 7919 + 17));
    world.doors.clear();
    world.signs.clear();
    at(50, 51).fg = MAIN_DOOR_ID; at(50, 52).fg = BEDROCK;
    world.doors.emplace_back(::door("EXIT", "", "", ::pos(50, 51)));
    for (int room = 0; room < 10; ++room)
    {
        at(GAMES[room].tent_x, 51).fg = CARNIVAL_TENT;
        world.doors.emplace_back(::door(GAMES[room].name, "", std::format("GAME{}", room), ::pos(GAMES[room].tent_x, 51)));
    }
    at((int)LANDING.x, (int)LANDING.y).fg = CARNIVAL_LANDING;
    world.signs.emplace_back(::sign("`5Carnival Landing``", LANDING));
    at(42, 51).fg = TICKET_BOOTH;
    at(58, 51).fg = TICKET_BOOTH;
    at(54, 51).fg = RINGMASTER;
    at(48, 51).fg = CARNIVAL_SIGN;
    world.signs.emplace_back(::sign(event_on(game_event::CARNIVAL)
        ? std::string{"`5Welcome to the Carnival!`` Buy `wGolden Tickets`` at the booths, then pick a game tent. Level 20+? See the `wRingmaster``!"}
        : std::format("`5The Carnival is out of town!`` It comes back on `w{}``.", event_dates(game_event::CARNIVAL)), ::pos(48, 51)));
    games.erase(world.name);
}

bool carnival_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    if (!carnival_world(world.name)) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    const short fg = world.blocks[cord(x, y)].fg;
    const bool open = event_on(game_event::CARNIVAL);

    if (fg == RINGMASTER && (packet.id == 18 || packet.id == 32)) { show_ringmaster(event, packet.punch); return true; }
    if (fg == TICKET_BOOTH)
    {
        if (!open) { say(*event.peer, "The Carnival is out of town. Come back when it's here!"); return true; }
        if (packet.id == 18 || packet.id == 32)
        {
            say(*event.peer, std::format("Golden Tickets cost 100 Rarity worth of any items. If you give me extras, I'll keep a record. You can also pay with World Locks. "
                "I'll give you 30 Tickets per World Lock. Just tap items on me to give them. You currently have a credit of {} Rarity.", p->profile.booth_credit));
            return true;
        }
        /* An item tapped on the booth: how many to give */
        const ::item &item = id_to_item(packet.id);
        if (have(*p, (short)packet.id) <= 0) return true;
        if (packet.id != WORLD_LOCK && (item.rarity <= 0 || item.rarity >= 999 || (item.cat & CAT_UNTRADEABLE)))
        {
            say(*event.peer, "I can't take that - it has no rarity!");
            return true;
        }
        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`wGolden Ticket Booth``|left|{}|\nadd_spacer|small|\n"
            "add_textbox|{}|left|\nadd_text_input|count|How many `w{}``?|{}|5|\nembed_data|itemID|{}\nend_dialog|carnival_booth|Cancel|Give|\n",
            TICKET_BOOTH, packet.id == WORLD_LOCK ? std::format("`w1 World Lock`` = `w{} Golden Tickets``.", ticket_rarity(*p) == 100 ? 30 : 33)
                                                  : std::format("`w{}`` is worth `w{}`` Rarity each. {} Rarity = 1 Golden Ticket.", item.raw_name, item.rarity, ticket_rarity(*p)),
            item.raw_name, std::min(have(*p, (short)packet.id), 200), packet.id) });
        return true;
    }

    const int room = room_at(x, y);
    if (room < 0 || packet.id != 18) return false;
    auto &slot = games[world.name][room];
    if (!slot || std::ranges::find(slot->players, p->user_id) == slot->players.end()) return true; // @note not your game: nothing breaks
    running &r = *slot;
    switch (GAMES[room].kind)
    {
        case game::SHOOTING:
            if (fg != BULLSEYE || std::ranges::find(r.spots, ::pos(x, y)) == r.spots.end()) return true;
            set_tile(world, x, y, 0);
            if (++r.score >= 30) { end_game(world, room, p->user_id, ""); return true; }
            if (r.score % 5 == 0) send_varlist(event.peer, { "OnTextOverlay", std::format("Score: `w{}``/30", r.score) });
            pop_targets(world, room, r);
            return true;
        case game::CONCENTRATION: punch_card(*event.peer, world, room, r, x, y); return true;
        case game::GULCH: case game::MIRROR_MAZE: case game::DEATH_RACE:
            if (fg == BULLSEYE) end_game(world, room, p->user_id, "");
            return true;
        case game::BRUTAL:
            /* A punch on empty space summons a Carnival Spikeball there for a moment */
            if (r.started && fg == 0)
            {
                set_tile(world, x, y, SPIKEBALL);
                r.balls.emplace_back(::pos(x, y), now_ms() + 2000);
            }
            return true;
        default: return true;
    }
}

bool carnival_tent(ENetEvent &event, ::world &world, const ::pos &at)
{
    if (!carnival_world(world.name)) return false;
    auto door = std::ranges::find(world.doors, at, &::door::pos);
    if (door == world.doors.end() || !door->id.starts_with("GAME")) return false;
    const int room = std::atoi(door->id.c_str() + 4);
    if (room < 0 || room >= 10) return true;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto refuse = [&](const std::string &why) {
        say(*event.peer, why);
        send_varlist(event.peer, ::VariantList{ "OnZoomCamera", 10000.0f, 1000u });
        send_varlist(event.peer, ::VariantList{ "OnSetFreezeState", 0u }, p->netid);
        return true;
    };
    if (!event_on(game_event::CARNIVAL)) return refuse(std::format("The Carnival is out of town! It comes back on `w{}``.", event_dates(game_event::CARNIVAL)));
    if (game_of(world.name, p->user_id) >= 0) return refuse("You're already playing a game!");
    auto &slot = games[world.name][room];
    const bool joins_bounce = GAMES[room].kind == game::BRUTAL && slot && slot->started == 0;
    if (slot && !joins_bounce) return refuse("Someone is playing this game right now. Wait your turn!");
    if (have(*p, GOLDEN_TICKET) < 1) return refuse("This game costs 1 Golden Ticket.");
    ENetEvent ev{ .peer = event.peer };
    modify_item_inventory(ev, ::slot(GOLDEN_TICKET, -1));
    p->persist();
    start_game(*event.peer, world, room);
    if (GAMES[room].kind == game::SHOOTING) pop_targets(world, room, *games[world.name][room]);
    return true;
}

void carnival_moved(ENetEvent &event, ::world &world)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const int room = game_of(world.name, p->user_id);
    if (room < 0) return;
    const game kind = GAMES[room].kind;
    if (kind != game::MIRROR_MAZE && kind != game::GULCH && kind != game::DEATH_RACE) return;
    const int tx = (int)std::floor((p->pos.x + 16.0f) / 32.0f), ty = (int)std::floor((p->pos.y + 16.0f) / 32.0f);
    for (int dx = -1; dx <= 1; ++dx)
        if (in_world(tx + dx, ty) && world.blocks[cord(tx + dx, ty)].fg == BULLSEYE && in_room(room, tx + dx, ty)) return end_game(world, room, p->user_id, "");
}

bool carnival_died(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    ::world *w = world_named(p->recent_worlds.back());
    if (!w || !carnival_world(w->name)) return false;
    const int room = game_of(w->name, p->user_id);
    if (room < 0) return false;
    auto &slot = games[w->name][room];
    /* Out of the game; the respawn brings them to the Carnival Landing */
    std::erase(slot->players, p->user_id);
    say(*event.peer, GAMES[room].kind == game::BRUTAL ? "`4You've been bounced out of Brutal Bounce!``" : std::format("`4{}`` - you didn't survive!", GAMES[room].name));
    if (slot->players.empty()) end_game(*w, room, -1, "");
    else if (GAMES[room].kind == game::BRUTAL && slot->started && slot->players.size() == 1) end_game(*w, room, slot->players.front(), "");
    return true;
}

void carnival_left(::peer &p)
{
    for (auto &[name, rooms] : games)
        for (int room = 0; room < 10; ++room)
        {
            auto &slot = rooms[room];
            if (!slot || std::ranges::find(slot->players, p.user_id) == slot->players.end()) continue;
            std::erase(slot->players, p.user_id);
            ::world *w = world_named(name);
            if (!w) { slot.reset(); continue; }
            if (slot->players.empty()) end_game(*w, room, -1, "");
            else if (GAMES[room].kind == game::BRUTAL && slot->started && slot->players.size() == 1) end_game(*w, room, slot->players.front(), "");
        }
}

void carnival_tick()
{
    const long long now = now_ms();
    for (auto &[name, rooms] : games)
    {
        ::world *w = world_named(name);
        if (!w) continue;
        for (int room = 0; room < 10; ++room)
        {
            auto &slot = rooms[room];
            if (!slot) continue;
            running &r = *slot;
            const game_def &g = GAMES[room];
            /* Brutal Bounce: the spikeballs go after a moment; nobody came: the ticket comes back */
            if (g.kind == game::BRUTAL)
            {
                for (auto it = r.balls.begin(); it != r.balls.end();)
                    if (it->second <= now) { set_tile(*w, (int)it->first.x, (int)it->first.y, 0); it = r.balls.erase(it); } else ++it;
                if (!r.started && now >= r.ends)
                {
                    for (int uid : r.players)
                        if (ENetPeer *e = peer_of(name, uid)) { give(*e, *w, GOLDEN_TICKET, 1); }
                    end_game(*w, room, -1, "nobody came to play. Your ticket is back.");
                    continue;
                }
            }
            if (now >= r.ends)
            {
                if (g.kind == game::SPIKY && !r.players.empty()) end_game(*w, room, r.players.front(), ""); // @note survived
                else end_game(*w, room, -1, "time's up!");
                continue;
            }
            if (g.kind == game::SPIKY && now >= r.next_step)
            {
                /* A platform crumbles every 3 seconds */
                r.next_step = now + 3000;
                const int x0 = x0_of(room), y = feet_of(room) - 3;
                std::vector<int> left{};
                for (int x = x0 + 1; x <= x0 + 18; ++x) if (w->blocks[cord(x, y)].fg == CARNIVAL_PLATFORM) left.push_back(x);
                if (!left.empty()) set_tile(*w, left[RandomRange(0, (int)left.size())], y, 0);
            }
            if (g.kind == game::GULCH && now >= r.next_step)
            {
                /* Every other platform blinks off and on */
                r.next_step = now + 2000;
                const bool off = (now / 2000) % 2 == 0;
                int k = 0;
                for (int y = feet_of(room) - 2; y >= y0_of(room) + 3; y -= 2, ++k)
                {
                    if (k % 2 == 0) continue;
                    for (int x = x0_of(room) + 1; x <= x0_of(room) + 18; ++x)
                    {
                        const short f = w->blocks[cord(x, y)].fg;
                        if (f == (off ? CREEP_PLATFORM : CREEP_OFF)) set_tile(*w, x, y, off ? CREEP_OFF : CREEP_PLATFORM);
                    }
                }
            }
        }
    }
}

void ring_track(ENetPeer &peer, legend_act what, long long amount)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p || p->profile.ring_step == 0 || amount <= 0) return;
    auto &pr = p->profile;
    const u_char want =
        what == legend_act::SMASH ? R_SMASH : what == legend_act::SMASH_RARITY ? R_SMASH_RARITY : what == legend_act::PLANT_RARITY ? R_PLANT :
        what == legend_act::FRUIT_RARITY ? R_FRUIT : what == legend_act::XP ? R_XP : what == legend_act::PROVIDERS ? R_PROVIDERS :
        what == legend_act::TOKENS ? R_TOKENS : what == legend_act::SURGERY ? R_SURGERY : what == legend_act::GEIGER ? R_GEIGER :
        what == legend_act::CARNIVAL_WIN ? R_WINS : what == legend_act::FISH_LB ? R_FISHING : what == legend_act::VILLAIN ? R_VILLAINS : R_COUNT;
    if (want != pr.ring_task || pr.ring_progress >= pr.ring_goal) return;
    pr.ring_progress = std::min<long long>(pr.ring_progress + amount, pr.ring_goal);
    if (pr.ring_progress >= pr.ring_goal)
        on::ConsoleMessage(&peer, "`5Quest For The Ring:`` task done! Go see the Ringmaster for the next one.");
}

void carnival_booth_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end() || !carnival_world(w->name) || !event_on(game_event::CARNIVAL)) return;
    const short id = (short)std::atoi(hPipe["itemID"].c_str());
    const int count = std::clamp(std::atoi(hPipe["count"].c_str()), 0, have(*p, id));
    if (id <= 0 || count <= 0) return;
    const ::item &item = id_to_item(id);
    const int per_ticket = ticket_rarity(*p);
    int tickets = 0;
    if (id == WORLD_LOCK) tickets = (per_ticket == 100 ? 30 : 33) * count; // @note Ring Of Savings: "get 33 per World Lock"
    else
    {
        if (item.rarity <= 0 || item.rarity >= 999 || (item.cat & CAT_UNTRADEABLE)) return;
        const long long credit = (long long)p->profile.booth_credit + (long long)item.rarity * count;
        tickets = (int)(credit / per_ticket);
        p->profile.booth_credit = (u_int)(credit % per_ticket);
    }
    if (tickets > 0 && inventory_room(*p, GOLDEN_TICKET) < tickets)
    {
        say(*event.peer, "You can't carry that many Golden Tickets! Make room first.");
        if (id != WORLD_LOCK) p->profile.booth_credit = (u_int)(((long long)p->profile.booth_credit + (long long)tickets * per_ticket - (long long)item.rarity * count) % per_ticket); // @note undo
        return;
    }
    modify_item_inventory(event, ::slot(id, (short)-count));
    if (tickets > 0) modify_item_inventory(event, ::slot(GOLDEN_TICKET, (short)tickets));
    p->persist();
    security_record(*event.peer, "GOLDEN_TICKETS", std::format("gave {} x{} for {} tickets", id, count, tickets), false);
    say(*event.peer, std::format("Thanks for the `w{} {}``! {} You have a credit of {} Rarity.", count, item.raw_name,
        tickets > 0 ? std::format("Here are `w{} Golden Ticket{}``.", tickets, tickets == 1 ? "" : "s") : std::string{"That's not enough for a ticket yet."}, p->profile.booth_credit));
}

void ringmaster_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end() || !carnival_world(w->name)) return;
    if (!event_on(game_event::CARNIVAL) && p->role < MODERATOR) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || w->blocks[cord(x, y)].fg != RINGMASTER) return;
    const std::string clicked = hPipe["buttonClicked"];
    auto &pr = p->profile;
    if (clicked == "start" && pr.ring_step == 0)
    {
        if (p->level[0] < RING_LEVEL) return;
        if (have(*p, GOLDEN_TICKET) < RING_PRICE) return say(*event.peer, "`5The Ringmaster:`` That's not 10 Golden Tickets!");
        modify_item_inventory(event, ::slot(GOLDEN_TICKET, (short)-RING_PRICE));
        pr.ring_step = 0;
        return advance_ring(event);
    }
    if (clicked.starts_with("trade_") && pr.ring_step == 0)
    {
        const short ring = (short)std::atoi(clicked.c_str() + 6);
        if (std::ranges::find(RINGS, ring) == std::end(RINGS) || have(*p, ring) < 5) return;
        short other = ring;
        while (other == ring) other = RINGS[RandomRange(0, (int)std::size(RINGS))];
        modify_item_inventory(event, ::slot(ring, -5));
        give(*event.peer, *w, other, 1);
        return say(*event.peer, std::format("`5The Ringmaster:`` Five `w{}`` for one `w{}``. Pleasure doing business!", id_to_item(ring).raw_name, id_to_item(other).raw_name));
    }
    if (pr.ring_step == 0) return;
    if (clicked == "giveup")
    {
        pr.ring_step = 0;
        p->persist();
        return say(*event.peer, "`5The Ringmaster:`` Giving up already? Come back with 10 more Golden Tickets when you're ready.");
    }
    if (clicked == "deliver" && delivery(pr.ring_task))
    {
        if (pr.ring_task == R_GEMS)
        {
            if (p->gems < pr.ring_goal) return say(*event.peer, "You don't have enough Gems!");
            p->gems -= (int)pr.ring_goal;
            on::SetBux(event);
        }
        else
        {
            const short id = pr.ring_task == R_LOCKS ? WORLD_LOCK : pr.ring_item;
            if (have(*p, id) < pr.ring_goal) return say(*event.peer, "You have none to deliver!");
            modify_item_inventory(event, ::slot(id, (short)-pr.ring_goal));
        }
        return advance_ring(event);
    }
    if (clicked == "done" && !delivery(pr.ring_task) && pr.ring_progress >= pr.ring_goal) return advance_ring(event);
}
