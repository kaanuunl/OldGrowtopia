#include "pch.hpp"
#include <chrono>
#include <unordered_map>
#include "onVariant/ConsoleMessage.hpp"
#include "tools/random.hpp"
#include "tools/social.hpp"
#include "steam.hpp"

namespace
{
    enum dir : u_char { RIGHT, DOWN, LEFT, UP };
    constexpr int DX[4]{ 1, 0, -1, 0 }, DY[4]{ 0, 1, 0, -1 };

    constexpr short STEAM_STOMPER = 3270, STEAM_VALVE = 3280, STEAM_VENT = 3284, STEAM_DOOR = 3286, STEAM_COLLECTOR = 3412,
                    STEAM_SCRAMBLER = 3414, STEAM_REVOLVER = 3496, STEAM_LAUNCHER = 3498, STEAM_PIPE = 3592, SSU = 3724,
                    DESTROYED_SSU = 3726, STEAM_FUNNEL = 3752, STEAM_FUNNEL_UP = 3754, STEAM_FUNNEL_DOWN = 3756,
                    STEAM_CROSSOVER = 3766, STEAM_CRANK = 3768, STEAM_LAMP = 3770, STEAM_SPIKES = 3772,
                    GHOST_IN_A_JAR = 3722, MIND_GHOST_IN_A_JAR = 6080, BOSS_GOO = 6078, GHOSTKINGS_COMMAND = 9098;

    /* PACKET_STEAM @3 (Growtopia 5.61) */
    enum what : u_char { STOMP = 0, VALVE_RIGHT = 1, VALVE_LEFT = 2, VENT_HOT = 3, DOOR_OPEN = 4, DOOR_SHUT = 5,
                         SCRAMBLE = 6 /* + the way out */, COLLECTOR_GO = 10 /* + the way it keeps shut */, LAUNCHER_ON = 14,
                         REVOLVE = 16, ENGINE_RIGHT = 18, ENGINE_LEFT = 19, SSU_STORE = 20, SSU_BLOW = 22, LAMP_ON = 23, SPIKES_UP = 24, SPIKES_DOWN = 25 };

    constexpr long long STEP_MS = 100;    // @note the clients move their jets every 100 ms
    constexpr int LIFE = 100;             // @note tiles a jet travels
    constexpr int COLLECTOR_HOLD = 200;   // @note steps: "it will be held there for up to 20 seconds"
    constexpr std::size_t MAX_JETS = 50;  // @note a client keeps 50
    constexpr int SSU_FULL = 20;          // @note 5% a ghost: 100%

    struct jet { int x{}, y{}; u_char d{}; int life{ LIFE }; int hold{}; int plan{ -1 }; long long moved{ -1 }; };
    struct world_jets { std::vector<jet> jets{}; long long next{}, steps{}; };
    std::unordered_map<std::string, world_jets> running{};

    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    void send(const ::world &world, u_char what, int x, int y)
    {
        const ::blob b = compress_state(::gamePacket{ .type = (int)(0x20u | ((u_int)what << 24)), .punch = ::pos{ (float)x, (float)y } });
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { send_data(p, b); });
    }
    ENetPeer *someone_in(const ::world &world)
    {
        ENetPeer *any = nullptr;
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { if (!any) any = &p; });
        return any;
    }
    void redraw(::world &world, int x, int y)
    {
        ENetPeer *any = someone_in(world);
        if (!any) return;
        ENetEvent event{ .peer = any };
        send_tile_update(event, ::gamePacket{ .punch = ::pos{ (float)x, (float)y } }, world.blocks[cord(x, y)], world);
    }

    short fg_at(const ::world &world, int x, int y) { return in_world(x, y) ? (short)world.blocks[cord(x, y)].fg : 0; }
    bool flag(const ::world &world, int x, int y, u_char f) { return (world.blocks[cord(x, y)].state[2] & f) != 0; }

    /* Steam goes through the steam blocks, vents and organs, a few named machines and the Spirit Storage Unit */
    bool conducts(short fg)
    {
        if (fg == 0) return false;
        const u_char t = id_to_item(fg).type;
        if (t == type::STEAM_BLOCK || t == type::STEAM_VENT || t == type::STEAM_ORGAN) return true;
        return fg == STEAM_DOOR || fg == STEAM_LAUNCHER || fg == STEAM_PIPE || fg == SSU || fg == STEAM_SPIKES || fg == STEAM_LAMP;
    }
    /* Can a jet moving `d` go into the tile at x,y? (the client's rules) */
    bool legal_into(const ::world &world, int x, int y, u_char d)
    {
        if (!in_world(x, y)) return false;
        const short fg = fg_at(world, x, y);
        if (!conducts(fg)) return false;
        if (fg == STEAM_LAMP || fg == STEAM_SPIKES) return d == UP;                      // @note "It can only be powered from below"
        if (fg == STEAM_CRANK) return ((d & 1) != 0) != flag(world, x, y, S_TOGGLE);      // @note upright, or across once punched
        if (fg == STEAM_VALVE)                                                            // @note not into its narrow side
        {
            if (d == RIGHT) return flag(world, x, y, S_LEFT);
            if (d == LEFT) return !flag(world, x, y, S_LEFT);
            return true;
        }
        if (fg == STEAM_VENT) return (d & 1) != 0;                                        // @note only up or down through a vent
        if (fg == SSU) return d != DOWN;                                                  // @note not in from above
        return true;
    }
    bool endpoint(short fg) { return fg == STEAM_DOOR || fg == STEAM_LAUNCHER || fg == SSU || fg == STEAM_LAMP || fg == STEAM_SPIKES; }

    /* ---------------- the Steam Engine ----------------
       "Feed Nuclear Fuel to heat this above 500 degrees, and it will generate steam toward the left or right
       (depending on how it's placed)!" - 100 degrees a fuel (wiki); it cools a degree a second (the client
       counts its tile's number down by itself, Growtopia 5.61) and steams every second while at 500 or more. */
    constexpr short STEAM_ENGINE_ID = 3558, NUCLEAR_FUEL = 3196;
    constexpr int FUEL_HEAT = 100, STEAM_AT = 500, ENGINE_MAX = 10000;
    constexpr long long ENGINE_PUFF_MS = 1000;
    struct engine { int temp{}; long long at{}; };   // @note the temperature at unix time `at`
    std::unordered_map<std::string, std::unordered_map<int, engine>> engines{};
    long long engine_puff = 0;

    long long unix_s() { return (long long)std::time(nullptr); }
    std::unordered_map<int, engine> &engines_of(const std::string &world)
    {
        if (auto it = engines.find(world); it != engines.end()) return it->second;
        auto &m = engines[world];
        for (const auto &row : social::query(std::format("SELECT idx, temp, at FROM world_steam_engine WHERE world = '{}'", social::esc(world))))
            if (row.size() >= 3) m[std::atoi(row[0].c_str())] = { std::atoi(row[1].c_str()), std::atoll(row[2].c_str()) };
        return m;
    }
    int temp_now(const engine &e) { return (int)std::max<long long>(0, e.temp - (unix_s() - e.at)); }
    void engine_save(const std::string &world, int index, int temp)
    {
        auto &m = engines_of(world);
        if (temp <= 0) { m.erase(index); social::exec(std::format("DELETE FROM world_steam_engine WHERE world = '{}' AND idx = {}", social::esc(world), index)); return; }
        m[index] = { temp, unix_s() };
        social::exec(std::format("INSERT INTO world_steam_engine (world, idx, temp, at) VALUES ('{0}', {1}, {2}, {3}) ON DUPLICATE KEY UPDATE temp = {2}, at = {3}",
            social::esc(world), index, temp, unix_s()));
    }

    /* ---------------- the Spirit Storage Unit ---------------- */

    std::unordered_map<std::string, std::unordered_map<int, int>> ssu_cache{}; // @note world -> tile -> ghosts

    std::unordered_map<int, int> &ssu_of(const std::string &world)
    {
        if (auto it = ssu_cache.find(world); it != ssu_cache.end()) return it->second;
        auto &m = ssu_cache[world];
        for (const auto &row : social::query(std::format("SELECT idx, ghosts FROM world_ssu WHERE world = '{}'", social::esc(world))))
            if (row.size() >= 2) m[std::atoi(row[0].c_str())] = std::atoi(row[1].c_str());
        return m;
    }
    void ssu_save(const std::string &world, int index, int ghosts)
    {
        ssu_of(world)[index] = ghosts;
        social::exec(std::format("INSERT INTO world_ssu (world, idx, ghosts) VALUES ('{0}', {1}, {2}) ON DUPLICATE KEY UPDATE ghosts = {2}",
            social::esc(world), index, ghosts));
    }

    /* The prize of an overload (wiki "Spirit Storage Unit": what it gives at each level) */
    short overload_prize(int pct)
    {
        if (pct >= 275) return RandomRange(0, 2) ? 3736 : 6840;                 // @note Demon Control Cap / Dreamcatcher Staff
        if (pct >= 270) return 6840;                                             // @note Dreamcatcher Staff
        if (pct >= 260) return 3738;                                             // @note Haunted Pants
        if (pct >= 250) return 6060;                                             // @note Dark Spirit Board
        if (pct >= 245) return 3738;
        if (pct >= 230) return 3750;                                             // @note Ghost Charm
        if (pct >= 225) return 3788;                                             // @note Riding Broomstick
        if (pct >= 205) return 3730;                                             // @note Crystallized Ghost
        if (pct >= 200) return 10056;                                            // @note Ghost Block
        if (pct >= 175) return 3728;                                             // @note Ectoplasm Sample
        if (pct >= 145)
        {
            static constexpr short GEAR[]{ 3712, 3706, 3708, 3718, 11136, 12464 }; // @note B.O.O. Helmet, Shirt, Pants, Rubber Boots, Mystery Portal, Jiangshi Hat
            return GEAR[RandomRange(0, (int)std::size(GEAR))];
        }
        if (pct >= 135) return 3748;                                             // @note Bone Spikes
        if (pct >= 120) return 3732;                                             // @note Warning Block
        return 3734;                                                             // @note Warning Background
    }
    /* Boss Goo: "The more ghosts you have in the SSU before you add this, the better your odds for something really good" */
    ::slot boss_goo_prize(int pct)
    {
        static constexpr std::pair<short, short> TABLE[]{ { 6070, 20 }, { 6088, 20 }, { 6072, 10 }, { 6074, 5 }, { 6076, 5 }, { 6068, 5 },
            { 6066, 1 }, { 6092, 1 }, { 6086, 1 }, { 6064, 1 }, { 8998, 1 }, { 8956, 1 }, { 8958, 1 }, { 12288, 1 } }; // @note sorted by rarity
        const int n = (int)std::size(TABLE);
        const int reach = std::clamp(4 + (pct - 100) / 15, 4, n);   // @note a fuller unit reaches further down the list
        int pick = RandomRange(0, reach);
        if (pct >= 200 && RandomRange(0, 100) < 50) pick = std::max(pick, RandomRange(n / 2, n)); // @note the good half more often
        return ::slot(TABLE[pick].first, TABLE[pick].second);
    }

    bool wears(const ::peer &p, short id) { return std::ranges::any_of(p.clothing, [id](float c) { return (short)c == id; }); }

    /* "Warning: If you overload the device, it may explode!" - the more it holds past 100%, the likelier */
    bool overloads(const ::world &world, int ghosts)
    {
        if (ghosts <= SSU_FULL) return false;
        int chance = (ghosts - SSU_FULL) * 125; // @note per 10,000: 1.25% more with every ghost past 100%
        /* Ghostking's Command: less likely to detonate at the lower levels in worlds its wearer owns */
        if (ghosts * 5 < 200)
            peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) {
                const ::peer *p = static_cast<::peer*>(e.data);
                if (p && world.owner != 0 && p->user_id == world.owner && wears(*p, GHOSTKINGS_COMMAND)) chance /= 2;
            });
        return RandomRange(0, 10000) < chance;
    }

    void blow(::world &world, int x, int y, int ghosts, ::slot prize)
    {
        ::block &b = world.blocks[cord(x, y)];
        send(world, SSU_BLOW, x, y);
        b.fg = DESTROYED_SSU; // @note "An SSU that exploded."
        b.hits[0] = 0;
        ssu_save(world.name, cord(x, y), 0);
        redraw(world, x, y);
        if (ENetPeer *any = someone_in(world))
        {
            ENetEvent event{ .peer = any };
            object_source = "spirit storage";
            add_object(event, prize, ::pos{ x * 32.0f + 8.0f, y * 32.0f + 8.0f }, world);
        }
        const std::string line = std::format("`4The Spirit Storage Unit overloaded at {}%!`` Out came {} `2{}``!", ghosts * 5, prize.count, id_to_item(prize.id).raw_name);
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, line); });
    }

    /* Steam reached a Spirit Storage Unit: the jars dropped on it go in */
    void power_ssu(::world &world, int x, int y)
    {
        const int index = cord(x, y);
        int ghosts = ssu_of(world.name)[index];
        int jars = 0;
        bool goo = false;
        std::vector<u_int> taken{};
        for (auto it = world.objects.begin(); it != world.objects.end();)
        {
            const bool here = (int)std::floor((it->pos.x + 8.0f) / 32.0f) == x && (int)std::floor((it->pos.y + 8.0f) / 32.0f) == y;
            const bool jar = it->id == GHOST_IN_A_JAR || it->id == MIND_GHOST_IN_A_JAR;
            const bool boss = it->id == BOSS_GOO && !goo && ghosts + jars >= SSU_FULL; // @note "after reaching at least 100%"
            if (!here || (!jar && !boss)) { ++it; continue; }
            if (jar) jars += it->count;
            else
            {
                goo = true;
                if (it->count > 1) { it->count -= 1; ++it; continue; } // @note one Goo at a time
            }
            taken.push_back(it->uid);
            it = world.objects.erase(it);
        }
        if (ENetPeer *any = someone_in(world))
        {
            ENetEvent event{ .peer = any };
            for (u_int uid : taken) item_change_object(event, ::gamePacket{ .netid = -2, .uid = -1, .id = (int)uid }); // @note gone into the machine
        }
        if (!taken.empty()) world.save_objects();
        send(world, SSU_STORE, x, y);

        for (int i = 0; i < jars; ++i)
        {
            ++ghosts;
            if (overloads(world, ghosts)) return blow(world, x, y, ghosts, ::slot(overload_prize(ghosts * 5), 1));
        }
        if (goo) return blow(world, x, y, ghosts, boss_goo_prize(ghosts * 5)); // @note "Is sure to overload any Spirit Storage Unit"
        if (jars > 0)
        {
            ssu_save(world.name, index, ghosts);
            redraw(world, x, y);
        }
    }

    /* The steam arrived in a tile: what it does there */
    void arrive(::world &world, jet &j)
    {
        ::block &b = world.blocks[cord(j.x, j.y)];
        switch (b.fg)
        {
            case STEAM_VENT: send(world, VENT_HOT, j.x, j.y); break; // @note "Do not touch this for 3 seconds after steam has been through"
            case STEAM_DOOR:
                b.state[2] ^= S_TOGGLE; // @note "you can still open and shut it with steam power"
                send(world, (b.state[2] & S_TOGGLE) ? DOOR_OPEN : DOOR_SHUT, j.x, j.y);
                break;
            case STEAM_LAUNCHER: send(world, LAUNCHER_ON, j.x, j.y); break;
            case STEAM_LAMP: send(world, LAMP_ON, j.x, j.y); break;  // @note "It burns for 10 seconds each time it gets charged"
            case STEAM_SPIKES:
                b.state[2] ^= S_TOGGLE; // @note "Power it again to lower the spikes"
                send(world, (b.state[2] & S_TOGGLE) ? SPIKES_UP : SPIKES_DOWN, j.x, j.y);
                break;
            case SSU: power_ssu(world, j.x, j.y); break;
            case STEAM_VALVE: send(world, (b.state[2] & S_LEFT) ? VALVE_LEFT : VALVE_RIGHT, j.x, j.y); break; // @note its side; it flips as the jet leaves
            case STEAM_SCRAMBLER: // @note "it will exit in a random legal direction" - decided as it comes in, so the clients need not wait
            {
                const u_char back = (u_char)((j.d + 2) % 4);
                std::vector<u_char> ways{};
                for (u_char k = 0; k < 4; ++k) if (k != back && legal_into(world, j.x + DX[k], j.y + DY[k], k)) ways.push_back(k);
                j.plan = ways.empty() ? back : ways[RandomRange(0, (int)ways.size())];
                send(world, (u_char)(SCRAMBLE + j.plan), j.x, j.y);
                break;
            }
            default: break;
        }
    }

    /* One step of a jet; false: it is gone */
    bool step(::world &world, std::vector<jet> &all, std::size_t i, long long step_no)
    {
        jet &j = all[i];
        if (j.moved == step_no) return true; // @note let out of a collector this step already
        j.moved = step_no;
        if (!in_world(j.x, j.y)) return false;
        ::block &cur = world.blocks[cord(j.x, j.y)];
        const short fg = (short)cur.fg;
        if (endpoint(fg)) return false; // @note it went in: the steam ends there

        bool legal[4]{};
        for (u_char k = 0; k < 4; ++k) legal[k] = legal_into(world, j.x + DX[k], j.y + DY[k], k);
        u_char pref = j.d;
        const u_char back = (u_char)((j.d + 2) % 4);

        switch (fg)
        {
            case STEAM_CROSSOVER: // @note "2 unconnected pipes - one runs from left to down, and the other runs from up to right"
            {
                static constexpr u_char PLAIN[4]{ DOWN, RIGHT, UP, LEFT }, FLIPPED[4]{ UP, LEFT, DOWN, RIGHT };
                pref = (cur.state[2] & S_LEFT) ? FLIPPED[j.d] : PLAIN[j.d];
                const bool only = legal[pref];
                std::ranges::fill(legal, false);
                legal[pref] = only;
                break;
            }
            case STEAM_CRANK:
                if (cur.state[2] & S_TOGGLE) legal[DOWN] = legal[UP] = false;
                else legal[RIGHT] = legal[LEFT] = false;
                break;
            case STEAM_FUNNEL:
                legal[DOWN] = legal[UP] = false;
                if (cur.state[2] & S_LEFT) { legal[RIGHT] = false; pref = LEFT; }
                else { legal[LEFT] = false; pref = RIGHT; }
                break;
            case STEAM_FUNNEL_UP: legal[RIGHT] = legal[DOWN] = legal[LEFT] = false; pref = UP; break;
            case STEAM_FUNNEL_DOWN: legal[RIGHT] = legal[LEFT] = legal[UP] = false; pref = DOWN; break;
            case STEAM_VALVE: // @note "If steam enters this block from the top or bottom, it will go out the bigger side, and the valve will flip"
            {
                if (cur.state[2] & S_LEFT) legal[RIGHT] = false;
                else legal[LEFT] = false;
                if (j.d == DOWN || j.d == UP) pref = legal[RIGHT] ? RIGHT : (legal[LEFT] ? LEFT : pref);
                cur.state[2] ^= S_LEFT;
                break;
            }
            case STEAM_SCRAMBLER:
                if (j.plan >= 0) pref = (u_char)j.plan; // @note chosen as it came in (arrive)
                j.plan = -1;
                break;
            case STEAM_COLLECTOR:
            {
                /* "it will hold as much steam as it takes to shoot it out of every output (except the one that the last steam entered from)" */
                if (j.hold == 0) j.hold = COLLECTOR_HOLD;
                std::vector<std::size_t> held{};
                for (std::size_t k = 0; k < all.size(); ++k) if (all[k].hold > 0 && all[k].x == j.x && all[k].y == j.y) held.push_back(k);
                std::vector<u_char> outs{};
                for (u_char k = 0; k < 4; ++k) if (legal[k] && k != back) outs.push_back(k);
                if (held.size() < outs.size() || outs.empty())
                {
                    if (--j.hold <= 0) return false; // @note held 20 seconds: it fades
                    return true;
                }
                send(world, (u_char)(COLLECTOR_GO + back), j.x, j.y);
                for (std::size_t k = 0; k < held.size() && k < outs.size(); ++k)
                {
                    jet &h = all[held[k]];
                    h.hold = 0;
                    h.moved = step_no;
                    h.d = outs[k];
                    h.x += DX[outs[k]];
                    h.y += DY[outs[k]];
                    if (--h.life > 0) arrive(world, h);
                }
                return all[i].life > 0;
            }
            default: break;
        }

        /* "Steam flows straight when possible, otherwise it turns right (and turns left if it can't do that!)" */
        if (!legal[pref])
        {
            pref = (u_char)((pref + 1) % 4);
            if (!legal[pref])
            {
                pref ^= 2;
                if (!legal[pref]) return false;
            }
        }
        j.x += DX[pref];
        j.y += DY[pref];
        j.d = pref;
        if (--j.life <= 0) return false;
        arrive(world, j);
        return true;
    }
}

bool steam_activate(ENetEvent &event, ::world &world, const ::pos &tile)
{
    const int x = (int)tile.x, y = (int)tile.y;
    const short fg = fg_at(world, x, y);
    if (fg != STEAM_STOMPER && fg != STEAM_REVOLVER) return false;
    world_jets &w = running[world.name];
    if (w.jets.size() >= MAX_JETS) return true;
    /* One jet a stomper at a time: a player standing on it does not flood the pipes */
    if (std::ranges::any_of(w.jets, [&](const jet &j) { return j.x == x && j.y == y && j.life == LIFE; })) return true;
    const u_char d = fg == STEAM_STOMPER ? DOWN : UP; // @note "shoot steam below it" / "shoot steam upward"
    w.jets.push_back({ .x = x, .y = y, .d = d });
    if (w.next == 0) w.next = now_ms() + STEP_MS;
    send(world, fg == STEAM_STOMPER ? STOMP : REVOLVE, x, y);
    (void)event;
    return true;
}

u_int steam_engine_temp(const ::world &world, int index)
{
    auto &m = engines_of(world.name);
    auto it = m.find(index);
    return it == m.end() ? 0u : (u_int)temp_now(it->second);
}

void steam_engine_placed(const ::world &world, int index)
{
    if (steam_engine_temp(world, index) != 0) engine_save(world.name, index, 0);
}

int steam_engine_fuel(ENetEvent &event, ::world &world, const ::pos &tile, short item)
{
    const int x = (int)tile.x, y = (int)tile.y;
    if (item != NUCLEAR_FUEL || fg_at(world, x, y) != STEAM_ENGINE_ID) return -1;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto say = [&](const std::string &text) { send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u }); };
    if (!tile_access(world, *p, x, y) && p->role < MODERATOR) { say("That Steam Engine belongs to someone else."); return 0; }
    const int index = cord(x, y);
    const int now = (int)steam_engine_temp(world, index);
    if (now >= ENGINE_MAX) { say("The Steam Engine can't get any hotter!"); return 0; }
    const int temp = std::min(ENGINE_MAX, now + FUEL_HEAT);
    engine_save(world.name, index, temp);
    redraw(world, x, y);
    say(temp >= STEAM_AT ? std::format("`2The Steam Engine is at {} degrees and making steam!``", temp)
                         : std::format("The Steam Engine heats up to {} degrees. It makes steam from {}.", temp, STEAM_AT));
    return 1;
}

u_int ssu_ghosts(const ::world &world, int index)
{
    auto &m = ssu_of(world.name);
    auto it = m.find(index);
    return it == m.end() ? 0u : (u_int)std::max(0, it->second);
}

void ssu_placed(const ::world &world, int index)
{
    if (ssu_ghosts(world, index) != 0) ssu_save(world.name, index, 0);
}

void steam_tick()
{
    const long long now = now_ms();
    /* Hot Steam Engines puff a jet every second, toward the side they face */
    if (now - engine_puff >= ENGINE_PUFF_MS && !engines.empty())
    {
        engine_puff = now;
        for (auto &[name, m] : engines)
        {
            if (m.empty()) continue;
            auto world = std::ranges::find(worlds, name, &::world::name);
            if (world == worlds.end() || !someone_in(*world)) continue;
            world_jets &w = running[name];
            for (auto &[index, e] : m)
            {
                const int x = index % 100, y = index / 100;
                if (temp_now(e) < STEAM_AT || fg_at(*world, x, y) != STEAM_ENGINE_ID || w.jets.size() >= MAX_JETS) continue;
                const bool left = flag(*world, x, y, S_LEFT);
                w.jets.push_back({ .x = x, .y = y, .d = left ? LEFT : RIGHT });
                if (w.next == 0) w.next = now + STEP_MS;
                send(*world, left ? ENGINE_LEFT : ENGINE_RIGHT, x, y);
            }
        }
    }
    if (running.empty()) return;
    for (auto it = running.begin(); it != running.end();)
    {
        world_jets &w = it->second;
        auto world = std::ranges::find(worlds, it->first, &::world::name);
        if (world == worlds.end() || w.jets.empty()) { it = running.erase(it); continue; }
        for (int guard = 0; now >= w.next && guard < 10; ++guard) // @note catch up after a slow loop, a little at a time
        {
            w.next += STEP_MS;
            ++w.steps;
            std::vector<jet> &jets = w.jets;
            for (std::size_t i = 0; i < jets.size();)
            {
                if (step(*world, jets, i, w.steps)) ++i;
                else jets.erase(jets.begin() + (std::ptrdiff_t)i);
            }
            if (jets.empty()) break;
        }
        if (now >= w.next) w.next = now + STEP_MS;
        ++it;
    }
}
