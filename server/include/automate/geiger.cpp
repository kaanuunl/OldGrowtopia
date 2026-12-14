#include "pch.hpp"
#include <chrono>
#include <unordered_map>
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "tools/social.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"
#include "action/consumables.hpp"
#include "action/villains.hpp"
#include "action/dialog_return/achievements.hpp"
#include "action/dialog_return/legendary.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "automate/events.hpp"

#include "geiger.hpp"

namespace
{
    constexpr long long CHARGE_MS = 30LL * 60 * 1000;            // @note held in the hand
    constexpr long long GEIGER_DAY_CHARGE_MS = 15LL * 60 * 1000; // @note "On Geiger Day, Geiger Counters take 15 minutes to charge"
    constexpr long long FIND_MS = 2000;   // @note "stand still where you think the source is" for a few moments
    constexpr long long TICK_MS = 250;    // @note the signal runs on its own: a player standing still sends no packets
    constexpr int IRRADIATED_SECONDS = 1800, GEIGER_DAY_IRRADIATED_SECONDS = 900;
    constexpr int GEIGER_RING = 114; // @note the client's Geiger ring particle (4th argument: 0 green, 1 yellow, 2 red, 3 no ring but audio/magic.wav)
    constexpr short URANIUM_BLOCK = 4658, WEATHER_COMET = 2046;
    constexpr int ATOMIC_LUCK = 82; // @note achievement: "finding a radioactive item while cosmically irradiated"
    constexpr const char *GEIGERHILLS = "GEIGERHILLS";

    struct reward { short id; short count; };
    /* wiki "Geiger Counter" - Normal Rewards */
    constexpr reward REWARDS[] = {
        { 6416, 5 }, { 3196, 1 }, { 2206, 1 }, { 1500, 3 }, { 1498, 3 }, { 2806, 3 }, { 2804, 3 }, { 8270, 3 }, { 8272, 3 }, { 8274, 3 },
        { 2244, 1 }, { 2246, 1 }, { 2242, 1 }, { 2248, 1 }, { 2250, 1 }, { 3792, 1 }, { 3306, 1 }, { 4654, 1 }, { 12502, 1 },
    };
    /* the seven Stuffs (Orange, Purple, Blue, Green, Red, White, Black): Geiger Day gives V-Necks instead */
    constexpr short STUFF[] = { 1500, 1498, 2806, 2804, 8270, 8272, 8274 };
    /* wiki "Geiger Day": the V-Necks replace the Stuff; Hazmat gear, the Digital Sign and the Anime hairs join */
    constexpr reward GEIGER_DAY_REWARDS[] = {
        { 4676, 1 }, { 4678, 1 }, { 4680, 1 }, { 4682, 1 },
        { 4652, 1 }, { 4650, 1 }, { 4648, 1 }, { 4646, 1 }, { 11186, 1 }, { 10086, 1 }, { 10084, 1 },
    };
    /* wiki "Geiger Counter" - Event Limited Rewards (the events this server runs) */
    struct event_reward { game_event event; reward r; };
    constexpr event_reward EVENT_REWARDS[] = {
        { game_event::VALENTINES, { 4426, 1 } },   // @note Ruby Shard
        { game_event::WINTERFEST, { 3204, 1 } },   // @note Tree Decorations
        { game_event::ANNIVERSARY, { 9242, 1 } },  // @note Rave Haze Light
        { game_event::ANNIVERSARY, { 10556, 1 } }, // @note Retro Record Block
        { game_event::PATRICKS, { 10698, 1 } },    // @note Shamrock Lights
        { game_event::UBIWEEK, { 13158, 5 } },     // @note UbiToken x5
    };
    constexpr int HR_GEIGER_CHANCE = 10; // @note percent of Geiger Day finds that dig up H.R. Geiger instead of a prize

    long long now_ms()
    {
        return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
    }

    bool geiger_day() { return event_on(game_event::GEIGER_DAY); }

    /* "During a Night Of The Comet or with an active Weather Machine - Comet, every counter shows only green rings" */
    bool comet(const ::world &w)
    {
        if (!in_world((int)w.weather.x, (int)w.weather.y)) return false;
        const ::block &b = w.blocks[cord((int)w.weather.x, (int)w.weather.y)];
        return b.fg == WEATHER_COMET && (b.state[2] & S_TOGGLE);
    }

    std::vector<reward> prize_pool()
    {
        const bool day = geiger_day();
        std::vector<reward> pool{};
        for (const reward &r : REWARDS)
            if (!day || std::ranges::find(STUFF, r.id) == std::end(STUFF)) pool.push_back(r);
        if (day) pool.insert(pool.end(), std::begin(GEIGER_DAY_REWARDS), std::end(GEIGER_DAY_REWARDS));
        for (const event_reward &e : EVENT_REWARDS)
            if (event_on(e.event)) pool.push_back(e.r);
        return pool;
    }

    /* A tile a player can stand still on: empty, with something solid (or a platform) under it */
    bool standable(const ::world &w, int x, int y)
    {
        if (!in_world(x, y) || !in_world(x, y + 1) || w.blocks[cord(x, y)].fg != 0) return false;
        const short below = w.blocks[cord(x, y + 1)].fg;
        return below != 0 && id_to_item(below).collision != collision::NO_COLLISION;
    }

    void place_source(::world &w)
    {
        for (int tries = 0; tries < 400; ++tries)
        {
            const int x = RandomRange(1, 99), y = RandomRange(1, 53);
            /* somewhere a player can stand still: a source in mid-air could never be found */
            if (standable(w, x, y)) { w.geiger = ::pos{ (float)x, (float)y }; return; }
        }
        for (int y = 1; y < 54; ++y) // @note no luck at random: the first standable tile
            for (int x = 0; x < 100; ++x)
                if (standable(w, x, y)) { w.geiger = ::pos{ (float)x, (float)y }; return; }
        w.geiger = ::pos{ 50.0f, 20.0f };
    }

    bool holds(const ::peer &p, short id) { return std::ranges::find(p.slots, id, &::slot::id) != p.slots.end(); }

    void swap_counter(ENetEvent &event, ::peer &p, short from, short to)
    {
        if (!holds(p, from)) return;
        modify_item_inventory(event, ::slot(from, -1));
        modify_item_inventory(event, ::slot(to, 1));
        for (float &c : p.clothing) if ((short)c == from) c = to;
        p.update_effects();
        on::SetClothing(*event.peer);
    }

    /* Into the backpack, or on the floor when there is no room */
    void give(ENetEvent &event, ::world &w, ::peer &p, const reward &r)
    {
        const bool new_slot = !holds(p, r.id);
        if (inventory_room(p, r.id) >= r.count && !(new_slot && (int)p.slots.size() >= p.slot_size)) modify_item_inventory(event, ::slot(r.id, r.count));
        else { object_source = "Geiger Counter find (backpack full)"; add_object(event, ::slot(r.id, r.count), p.pos, w); }
    }

    void found(ENetEvent &event, ::world &w, ::peer &p)
    {
        const bool hills = w.name == GEIGERHILLS;
        const bool day = geiger_day();
        send_varlist(event.peer, { "OnParticleEffect", (u_int)GEIGER_RING, CL_Vec2f{ p.pos.x + 16.0f, p.pos.y + 16.0f }, 0.0f, 3.0f }); // @note the find's sound
        if (hills)
        {
            /* GEIGERHILLS: only Uranium Blocks, no Irradiated, the counter keeps its power, no quest credit */
            give(event, w, p, { URANIUM_BLOCK, 1 });
            send_varlist(event.peer, { "OnTalkBubble", p.netid, "`2You found `wUranium Block``!``", 0u, 1u });
            on::ConsoleMessage(event.peer, "`2You found a radioactive item:`` `wUranium Block``!");
            place_source(w);
            return;
        }
        if (day && RandomRange(1, 100) <= HR_GEIGER_CHANCE && summon_hr_geiger(event, w))
        {
            send_varlist(event.peer, { "OnTalkBubble", p.netid, "`4You dug up H.R. Geiger!``", 0u, 1u });
        }
        else
        {
            const std::vector<reward> pool = prize_pool();
            const reward &r = pool[RandomRange(0, (int)pool.size())];
            give(event, w, p, r);
            const std::string what = std::format("{}`w{}``", r.count > 1 ? std::format("{} ", r.count) : std::string{}, id_to_item((u_short)r.id).raw_name);
            send_varlist(event.peer, { "OnTalkBubble", p.netid, std::format("`2You found {}!``", what), 0u, 1u });
            on::ConsoleMessage(event.peer, std::format("`2You found a radioactive item:`` {}!", what));
            security_record(*event.peer, "GEIGER_FIND", std::format("world={} item={} count={}", w.name, r.id, r.count), false);
        }
        if (comet(w)) earn_achievement(*event.peer, ATOMIC_LUCK);
        add_mod(*event.peer, mod_kind::IRRADIATED, GEIGER_COUNTER, day ? GEIGER_DAY_IRRADIATED_SECONDS : IRRADIATED_SECONDS);
        swap_counter(event, p, GEIGER_COUNTER, DEAD_GEIGER_COUNTER);
        p.geiger_charge_ms = 0;
        bump_stat(*event.peer, stat::GEIGER);                  // @note Radiation Hunter, Growing A Third Arm
        legend_track(*event.peer, legend_act::GEIGER, 1);
        p.persist();
        place_source(w); // @note a new source
    }

    /* The signal and the find (signal timing is its own; safe to call from the tick and from movement) */
    void signal(ENetEvent &event, ::world &w, ::peer &p, long long now)
    {
        if (w.geiger.x < 0 || !in_world((int)w.geiger.x, (int)w.geiger.y) || !standable(w, (int)w.geiger.x, (int)w.geiger.y)) place_source(w); // @note built over or dug out: it moves
        const float cx = (p.pos.x + 16.0f) / 32.0f, cy = (p.pos.y + 16.0f) / 32.0f;
        const float dx = cx - (w.geiger.x + 0.5f), dy = cy - (w.geiger.y + 0.5f);
        const float d = std::sqrt(dx * dx + dy * dy);
        if (d <= 1.0f)
        {
            if (p.geiger_near_ms == 0) p.geiger_near_ms = now;
            if (now - p.geiger_near_ms >= FIND_MS) { p.geiger_near_ms = 0; found(event, w, p); return; }
        }
        else p.geiger_near_ms = 0;

        /*
          The signal (wiki): no rings far away, red rings 15-30 tiles, yellow
          7.5-15, green 4-7.5, rapid green within 4; a comet in the sky makes
          every ring green. The client's ring is particle 114 (Growtopia 5.61):
          a circle that grows and fades around the player, tinted by its 4th
          argument - 0 green, 1 yellow, 2 red. Only the one holding the counter
          sees it, and it keeps pinging while they stand still. The game's own
          hint: "Hunt around the world until the pulses turn green and increase
          in speed" - the pulses come faster the closer you get, all the way:
          about 2 s apart at 30 tiles, 1 s at 15, 0.6 s at 7.5, 0.3 s on top.
        */
        const long long gap = std::clamp<long long>(250 + (long long)(d * 55.0f), 250, 1900);
        if (d > 30.0f || now - p.geiger_ping_ms < gap) return;
        p.geiger_ping_ms = now;
        const float tint = (d <= 7.5f || comet(w)) ? 0.0f : d <= 15.0f ? 1.0f : 2.0f;
        send_varlist(event.peer, { "OnParticleEffect", (u_int)GEIGER_RING, CL_Vec2f{ p.pos.x + 16.0f, p.pos.y + 16.0f }, 0.0f, tint });
    }

    /* ---------------------------------------------------------------- Geiger Charger */

    constexpr long long CHARGER_S = 2 * CHARGE_MS / 1000; // @note "half the speed of hand-charging"
    std::unordered_map<std::string, std::unordered_map<int, long long>> chargers{}; // @note world -> tile -> when the counter went in (unix s)

    long long now_s() { return (long long)std::time(nullptr); }

    std::unordered_map<int, long long> &chargers_of(const std::string &world)
    {
        if (auto it = chargers.find(world); it != chargers.end()) return it->second;
        auto &m = chargers[world];
        for (const auto &row : social::query(std::format("SELECT idx, started FROM world_geiger_charger WHERE world = '{}'", social::esc(world))))
            if (row.size() >= 2) m[std::atoi(row[0].c_str())] = std::atoll(row[1].c_str());
        return m;
    }

    void charger_save(const std::string &world, int index, long long started)
    {
        auto &m = chargers_of(world);
        if (started == 0)
        {
            m.erase(index);
            social::exec(std::format("DELETE FROM world_geiger_charger WHERE world = '{}' AND idx = {}", social::esc(world), index));
            return;
        }
        m[index] = started;
        social::exec(std::format("INSERT INTO world_geiger_charger (world, idx, started) VALUES ('{0}', {1}, {2}) ON DUPLICATE KEY UPDATE started = {2}",
            social::esc(world), index, started));
    }

    /* The 5.61 client draws the charger full at 3600 seconds (fn 0x100c09851): an hour, every day */
    long long charger_needs_s() { return CHARGER_S; }

    void redraw(ENetEvent &event, ::world &w, int index)
    {
        send_tile_update(event, ::gamePacket{ .punch = ::pos{ (float)(index % 100), (float)(index / 100) } }, w.blocks[index], w);
    }
}

void geiger_step(ENetEvent &event, ::world &w)
{
    ::peer &p = *static_cast<::peer*>(event.peer->data);
    if ((short)p.clothing[clothing::HAND] != GEIGER_COUNTER || has_mod(p, mod_kind::IRRADIATED)) return;
    signal(event, w, p, now_ms());
}

void geiger_tick()
{
    static long long last = 0;
    const long long now = now_ms();
    if (now - last < TICK_MS) return;
    const long long held = last == 0 ? 0 : std::min<long long>(now - last, 2000);
    last = now;
    for (ENetPeer *e : peers("", PEER_ALL))
    {
        ::peer *p = static_cast<::peer*>(e->data);
        if (!p || p->netid == 0 || p->recent_worlds.empty()) continue;
        const short hand = (short)p->clothing[clothing::HAND];
        if (hand != GEIGER_COUNTER && hand != DEAD_GEIGER_COUNTER) continue;
        auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
        if (w == worlds.end()) continue;
        ENetEvent ev{ .peer = e };
        if (hand == DEAD_GEIGER_COUNTER)
        {
            /* "It will charge up from the static electricity you generate... just hold it in your hand until it's charged" */
            p->geiger_charge_ms += held;
            long long needs = geiger_day() ? GEIGER_DAY_CHARGE_MS : CHARGE_MS;
            if (has_mod(*p, mod_kind::GUILD_GEIGER)) needs = needs * 3 / 4; // @note Guild Potion - Geiger: 25% faster
            if (p->geiger_charge_ms >= needs)
            {
                p->geiger_charge_ms = 0;
                swap_counter(ev, *p, DEAD_GEIGER_COUNTER, GEIGER_COUNTER);
                on::ConsoleMessage(e, "`2Your Geiger Counter is charged!``");
                p->persist();
            }
            continue;
        }
        if (has_mod(*p, mod_kind::IRRADIATED)) continue;
        signal(ev, *w, *p, now);
    }
}

void cmd_geiger(ENetEvent &event, const std::string_view)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    if (w->geiger.x < 0 || !standable(*w, (int)w->geiger.x, (int)w->geiger.y)) place_source(*w);
    const float dx = (p->pos.x + 16.0f) / 32.0f - (w->geiger.x + 0.5f), dy = (p->pos.y + 16.0f) / 32.0f - (w->geiger.y + 0.5f);
    on::ConsoleMessage(event.peer, std::format("`oRadioactive source in `w{}``: `w{}, {}`` ({:.1f} tiles away)``", w->name, (int)w->geiger.x, (int)w->geiger.y, std::sqrt(dx * dx + dy * dy)));
}

void geiger_recharge(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!holds(*p, DEAD_GEIGER_COUNTER)) return;
    p->geiger_charge_ms = 0;
    swap_counter(event, *p, DEAD_GEIGER_COUNTER, GEIGER_COUNTER);
    on::ConsoleMessage(event.peer, "`2Your Geiger Counter is charged!``");
}

u_int geiger_charger_seconds(const ::world &world, int index)
{
    auto &m = chargers_of(world.name);
    auto it = m.find(index);
    if (it == m.end()) return 0u;
    return (u_int)std::max<long long>(1, now_s() - it->second); // @note 1+: a counter is inside
}

void geiger_charger_placed(const ::world &world, int index)
{
    if (chargers_of(world.name).contains(index)) charger_save(world.name, index, 0);
}

bool geiger_charger_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y) || world.blocks[cord(x, y)].fg != GEIGER_CHARGER_ID) return false;
    if (packet.id != 18 && packet.id != DEAD_GEIGER_COUNTER && packet.id != GEIGER_COUNTER) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const int index = cord(x, y);
    auto &m = chargers_of(world.name);
    const auto in = m.find(index);
    auto say = [&](const std::string &text) { send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u }); };

    if (packet.id == 18)
    {
        if (in == m.end()) return false; // @note an empty charger breaks like any block
        if (!is_world_owner(world, *p) && p->role < MODERATOR) { say("That charger belongs to the world owner!"); return true; }
        if (now_s() - in->second < charger_needs_s()) { say("That's not done charging!"); return true; }
        if (inventory_room(*p, GEIGER_COUNTER) < 1 || (!holds(*p, GEIGER_COUNTER) && (int)p->slots.size() >= p->slot_size)) { say("No room to pick it up!"); return true; }
        modify_item_inventory(event, ::slot(GEIGER_COUNTER, 1));
        charger_save(world.name, index, 0);
        world.blocks[index].state[2] &= ~S_TOGGLE; // @note empty again: the plain charger
        redraw(event, world, index);
        say("`2You took a fully charged Geiger Counter out of the charger!``");
        p->persist();
        return true;
    }
    /* "Tap a Geiger Counter in here to charge it up" - the world owner's since the May 2022 update */
    if (!is_world_owner(world, *p) && p->role < MODERATOR) { say("Only the world owner can use this charger!"); return true; }
    if (packet.id == GEIGER_COUNTER) { say("That Geiger Counter is already charged!"); return true; }
    if (in != m.end()) { say("That charger is already in use!"); return true; }
    if (!holds(*p, DEAD_GEIGER_COUNTER)) return true;
    if ((short)p->clothing[clothing::HAND] == DEAD_GEIGER_COUNTER &&
        std::ranges::find(p->slots, DEAD_GEIGER_COUNTER, &::slot::id)->count <= 1)
    {
        p->clothing[clothing::HAND] = 0; // @note the last one leaves the hand
        p->update_effects();
        on::SetClothing(*event.peer);
    }
    modify_item_inventory(event, ::slot(DEAD_GEIGER_COUNTER, -1));
    p->geiger_charge_ms = 0;
    charger_save(world.name, index, now_s());
    /* "on" (tile flag 0x40): the client draws the counter inside, its light blinking faster as it charges, then full at an hour */
    world.blocks[index].state[2] |= S_TOGGLE;
    redraw(event, world, index);
    say("`2The Geiger Counter starts charging.``");
    p->persist();
    return true;
}
