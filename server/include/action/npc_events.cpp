#include "pch.hpp"
#include <chrono>
#include <cmath>
#include <unordered_map>
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "npc_events.hpp"

namespace
{
    /* The 5.61 client's NPC enum and events (see action/ghosts.cpp) */
    constexpr u_char NPC_PINATA = 9, NPC_HUNTED_TURKEY = 14;
    enum : u_char { E_DELETE = 1, E_ADD = 2, E_MOVE = 3, E_SUCKED = 4, E_TELEPORT = 6, E_DIE = 7 };

    constexpr short ULTRA_PINATA = 718, THANKSGIVING_TURKEY = 7368;   // @note their items.dat hits (42) and hit reset (10 s) are the beasts' health
    constexpr short PINATA_WHISTLE = 722, LUCKY_PINATA_HAT = 1568, THANKSGIVING_BELL = 7342, DEAD_TURKEY = 7344,
                    ROASTED_TURKEY = 7346, TURKEY_SUCKER = 10292, ORGANIC_TURKEY = 10294, TURKEY_FEATHER = 10318;
    constexpr long long EVENT_MS = 90000;          // @note "90 seconds to chase a moving Ultra Pinata"; turkeys "disappear after 90 seconds"
    constexpr u_char FIRST_ID = 200;               // @note ghosts and jars take the low NPC ids of a world (action/ghosts.cpp)
    constexpr float WW = 100 * 32.0f, WH = 60 * 32.0f;

    struct v2 { float x{}, y{}; };
    float dist(v2 a, v2 b) { return std::hypot(a.x - b.x, a.y - b.y); }

    struct beast
    {
        u_char id{}, type{};
        v2 pos{}, target{};
        float speed{};
        int hp{}, max_hp{};
        long long last_hit{};                        // @note "Restores after 10s of inactivity" (items.dat)
        bool told_alone{};
        int sucks{};                                 // @note Turkey Sucker punches so far
        long long rest_until{};
        std::vector<std::pair<int, long long>> hitters{}; // @note user id -> last hit (ms)
    };
    struct bash
    {
        std::vector<beast> beasts{};
        long long ends_at{};
    };
    std::unordered_map<std::string, bash> bashes{};

    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    struct prize { short id; int lo, hi; };
    /* wiki "Ultra Pinata" */
    constexpr prize PINATA_PRIZES[] = {
        { 716, 1, 1 }, { 11896, 3, 3 }, { 4672, 1, 1 }, { 9614, 1, 1 }, { 10812, 1, 1 }, { 9634, 1, 1 }, { 9632, 1, 1 }, { 9608, 1, 1 },
        { 1572, 1, 1 }, { 11898, 1, 1 }, { 704, 1, 1 }, { 6058, 1, 1 }, { 3598, 2, 5 }, { 9624, 1, 4 }, { 14506, 1, 1 }, { 9626, 1, 4 },
        { 706, 1, 1 }, { 10818, 1, 1 }, { 6052, 1, 1 }, { 712, 1, 1 }, { 11900, 1, 1 }, { 708, 1, 1 }, { 10826, 1, 1 }, { 4736, 1, 1 },
        { 1568, 1, 1 }, { 15444, 1, 1 }, { 4724, 1, 1 }, { 4728, 1, 1 }, { 4726, 1, 1 }, { 11892, 4, 4 }, { 2634, 1, 1 }, { 714, 1, 1 },
        { 10816, 1, 1 }, { 720, 1, 1 }, { 2632, 2, 5 }, { 6054, 1, 1 }, { 702, 1, 1 }, { 8316, 2, 5 }, { 8320, 2, 5 }, { 8322, 2, 5 },
        { 8318, 1, 5 }, { 13436, 8, 8 }, { 13438, 8, 8 }, { 8314, 1, 1 }, { 10828, 10, 10 }, { 700, 1, 1 }, { 9620, 1, 1 }, { 2630, 1, 3 } };
    /* "When equipping a Lucky Pinata Hat, the player will receive a bonus drop ... either a normal drop or:" */
    constexpr prize LUCKY_HAT_PRIZES[] = {
        { 13424, 1, 1 }, { 1580, 1, 1 }, { 8310, 1, 1 }, { 8324, 1, 3 }, { 6042, 1, 1 }, { 2638, 1, 1 }, { 4664, 1, 1 }, { 9622, 4, 4 },
        { 3594, 1, 1 }, { 1570, 1, 1 }, { 9610, 1, 1 }, { 9630, 1, 1 }, { 10814, 1, 1 }, { 1584, 1, 1 }, { 11874, 1, 1 }, { 8326, 2, 5 },
        { 10808, 1, 1 }, { 10802, 1, 1 }, { 2640, 1, 1 }, { 10882, 1, 1 } };

    ::blob packet(u_char event, const beast &b, v2 target, float speed)
    {
        return compress_state(::gamePacket{
            .type = (int)(0x22u | ((u_int)b.type << 8) | ((u_int)b.id << 16) | ((u_int)event << 24)),
            .pos = ::pos{ b.pos.x, b.pos.y },
            .speed = ::pos{ target.x, target.y },
            .idk = speed,
            .punch = ::pos{ 0, 0 }
        });
    }
    void to_world(const std::string &world, const ::blob &b) { peers(world, PEER_SAME_WORLD, [&](ENetPeer &p) { send_data(p, b); }); }
    void tell(const std::string &world, const std::string &line, bool overlay = false)
    {
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &p) {
            on::ConsoleMessage(&p, line);
            if (overlay) send_varlist(&p, { "OnTextOverlay", line });
        });
    }
    std::size_t players_in(const std::string &world)
    {
        std::size_t n = 0;
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &p) { if (static_cast<::peer*>(p.data)->netid != 0) ++n; });
        return n;
    }
    v2 clamp_in(v2 at) { return { std::clamp(at.x, 32.0f, WW - 32.0f), std::clamp(at.y, 32.0f, WH - 32.0f) }; }
    v2 wander(const beast &b)
    {
        /* The pinata speeds about through blocks; a turkey scurries a few tiles */
        const float reach = b.type == NPC_PINATA ? RandomRangeFloat(4 * 32.0f, 12 * 32.0f) : RandomRangeFloat(2 * 32.0f, 5 * 32.0f);
        const float angle = b.type == NPC_PINATA ? RandomRangeFloat(0.0f, 6.2831853f) : (RandomRange(0, 2) ? 0.0f : 3.1415926f) + RandomRangeFloat(-0.35f, 0.35f);
        return clamp_in({ b.pos.x + std::cos(angle) * reach, b.pos.y + std::sin(angle) * reach });
    }

    ENetPeer *online(int uid)
    {
        for (ENetPeer &e : std::span(host->peers, host->peerCount))
            if (e.state == ENET_PEER_STATE_CONNECTED && e.data && static_cast<::peer*>(e.data)->user_id == uid) return &e;
        return nullptr;
    }

    /* Into the backpack, or on the floor at `at` when there is no room */
    void give(ENetPeer &peer, ::world &world, short id, int count, v2 at, const char *why)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        ENetEvent event{ .peer = &peer };
        const bool new_slot = std::ranges::find(p->slots, id, &::slot::id) == p->slots.end();
        const int fits = (new_slot && (int)p->slots.size() >= p->slot_size) ? 0 : std::min(count, inventory_room(*p, id));
        if (fits > 0) modify_item_inventory(event, ::slot(id, (short)fits));
        if (count - fits > 0)
        {
            object_source = why;
            add_object(event, ::slot(id, (short)(count - fits)), ::pos{ at.x - 16.0f, at.y - 16.0f }, world);
        }
    }
    /* On the floor where it happened (the "scattered among the players" drops) */
    void drop(::world &world, short id, int count, v2 at, const char *why)
    {
        ENetPeer *any = nullptr;
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { if (!any) any = &o; });
        if (!any) return;
        ENetEvent event{ .peer = any };
        object_source = why;
        add_object(event, ::slot(id, (short)count), ::pos{ at.x - 16.0f, at.y - 16.0f }, world);
    }

    void draw(ENetPeer &peer, const beast &b) { send_data(peer, packet(E_ADD, b, b.target, b.speed)); }

    u_char free_id(const bash &h)
    {
        for (int id = FIRST_ID; id < 255; ++id)
            if (std::ranges::none_of(h.beasts, [id](const beast &b) { return b.id == id; })) return (u_char)id;
        return 0;
    }

    /* The Ultra Pinata bursts: the last few hitters get a Cinco De Mayo item each, a Lucky Pinata Hat a bonus one */
    void pinata_smashed(::world &world, bash &h, beast &b)
    {
        to_world(world.name, packet(E_DIE, b, b.pos, 0.0f));
        tell(world.name, "`2The Ultra Pinata burst open!`` Prizes for the last players to smash it!", true);
        std::vector<std::pair<int, long long>> order = b.hitters;
        std::ranges::sort(order, [](const auto &x, const auto &y) { return x.second > y.second; });
        int rewarded = 0;
        for (const auto &[uid, at] : order)
        {
            if (rewarded >= 5) break; // @note "The last few players to punch it"
            ENetPeer *peer = online(uid);
            if (!peer) continue;
            ::peer *p = static_cast<::peer*>(peer->data);
            if (p->recent_worlds.back() != world.name) continue;
            ++rewarded;
            const prize &pz = PINATA_PRIZES[RandomRange(0, (int)std::size(PINATA_PRIZES))];
            const v2 near{ p->pos.x + 16.0f + RandomRangeFloat(-24.0f, 24.0f), p->pos.y + 16.0f };
            drop(world, pz.id, RandomBetween(pz.lo, pz.hi), near, "Ultra Pinata");
        }
        /* The Lucky Pinata Hat: "a Cinco De Mayo item for each Ultra Pinata broken, even when the player can't reach its drops" */
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) {
            ::peer *p = static_cast<::peer*>(o.data);
            if ((short)p->clothing[clothing::HAIR] != LUCKY_PINATA_HAT) return;
            const prize &pz = RandomRange(0, 2) ? LUCKY_HAT_PRIZES[RandomRange(0, (int)std::size(LUCKY_HAT_PRIZES))] : PINATA_PRIZES[RandomRange(0, (int)std::size(PINATA_PRIZES))];
            give(o, world, pz.id, RandomBetween(pz.lo, pz.hi), { p->pos.x + 16.0f, p->pos.y + 16.0f }, "Lucky Pinata Hat");
            on::ConsoleMessage(&o, std::format("`2Your Lucky Pinata Hat found you a`` `w{}``!", id_to_item(pz.id).raw_name));
        });
    }

    /* A turkey bashed (or sucked in by a Turkey Sucker) */
    void turkey_down(::world &world, beast &b, ENetPeer &by, bool sucked)
    {
        ::peer *p = static_cast<::peer*>(by.data);
        if (!sucked)
        {
            to_world(world.name, packet(E_DIE, b, b.pos, 0.0f));
            drop(world, DEAD_TURKEY, 1, b.pos, "Thanksgiving Turkey");
            return;
        }
        const v2 me{ p->pos.x + 16.0f, p->pos.y + 16.0f };
        to_world(world.name, packet(E_SUCKED, b, me, 0.0f));
        give(by, world, DEAD_TURKEY, 1, me, "Turkey Sucker");
        send_varlist(&by, { "OnTalkBubble", p->netid, "`2Gotcha!`` A turkey for the oven!", 0u, 1u });
        if (RandomRange(0, 25) == 0) drop(world, TURKEY_FEATHER, 1, b.pos, "Turkey Sucker"); // @note "a small chance that a Turkey Feather will be left behind"
        if (RandomRange(0, 10) == 0) // @note "an approximately 10% chance that it will explode after catching one"
        {
            ENetEvent event{ .peer = &by };
            if ((short)p->clothing[clothing::HAND] == TURKEY_SUCKER &&
                std::ranges::find(p->slots, TURKEY_SUCKER, &::slot::id) != p->slots.end() &&
                std::ranges::find(p->slots, TURKEY_SUCKER, &::slot::id)->count <= 1)
            {
                p->clothing[clothing::HAND] = 0;
                p->update_effects();
                on::SetClothing(by);
            }
            modify_item_inventory(event, ::slot(TURKEY_SUCKER, -1));
            if (RandomRange(0, 6) == 0) give(by, world, ORGANIC_TURKEY, 1, me, "Turkey Sucker"); // @note "Organic Turkey (slightly rare)"
            else give(by, world, ROASTED_TURKEY, RandomBetween(4, 11), me, "Turkey Sucker"); // @note "Roasted Turkey x4-11 (common)"
            send_varlist(&by, { "OnTalkBubble", p->netid, "`4KABOOM!`` Your Turkey Sucker exploded!", 0u, 1u });
            on::ConsoleMessage(&by, "`4KABOOM!`` Your `wTurkey Sucker`` exploded!");
            security_record(by, "TURKEY_SUCKER", "exploded", false);
        }
    }

    void end_bash(const std::string &world, bash &h)
    {
        bool pinata = false, turkeys = false;
        for (const beast &b : h.beasts)
        {
            to_world(world, packet(E_DELETE, b, b.pos, 0.0f));
            (b.type == NPC_PINATA ? pinata : turkeys) = true;
        }
        if (pinata) tell(world, "`4The Ultra Pinata got away!``", true);
        if (turkeys) tell(world, "`4The turkeys flew the coop!``", true);
        h.beasts.clear();
    }

    /* A hit by `peer` on the beast `id` */
    void hit(::world &world, bash &h, ENetPeer &peer, u_char id)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        auto it = std::ranges::find(h.beasts, id, &beast::id);
        if (it == h.beasts.end()) return;
        beast &b = *it;
        const long long now = now_ms();
        auto mine = std::ranges::find(b.hitters, p->user_id, &std::pair<int, long long>::first);
        if (mine != b.hitters.end() && now - mine->second < 180) return; // @note one hit a punch
        if (mine == b.hitters.end()) b.hitters.emplace_back(p->user_id, now); else mine->second = now;

        if (b.type == NPC_HUNTED_TURKEY && (short)p->clothing[clothing::HAND] == TURKEY_SUCKER)
        {
            if (++b.sucks >= 3) // @note "suck in Thanksgiving Turkeys by punching them a few times"
            {
                turkey_down(world, b, peer, true);
                h.beasts.erase(it);
            }
            return;
        }
        b.last_hit = now;
        if (b.type == NPC_PINATA && b.hp <= 1 && b.hitters.size() < 2)
        {
            b.hp = 1; // @note "it's impossible to smash an Ultra Piñata yourself!"
            if (!b.told_alone) { b.told_alone = true; tell(world.name, "`4It's impossible to smash an Ultra Pinata yourself!`` Get a friend to hit it too!"); }
            return;
        }
        if (--b.hp > 0)
        {
            /* It darts off when punched */
            b.target = wander(b);
            b.rest_until = 0;
            to_world(world.name, packet(E_TELEPORT, b, b.target, b.speed));
            return;
        }
        if (b.type == NPC_PINATA) pinata_smashed(world, h, b);
        else turkey_down(world, b, peer, false);
        h.beasts.erase(std::ranges::find(h.beasts, id, &beast::id));
    }
}

namespace
{
    /* Starts a bash at `at`: blown/rung by `by` (a GrowID), or a surprise world event when `by` is empty */
    void start_bash(::world &world, short item, v2 at, const std::string &by, int netid)
    {
    bash &h = bashes[world.name];
    const std::size_t players = players_in(world.name);
    h.ends_at = now_ms() + EVENT_MS;

    if (item == PINATA_WHISTLE)
    {
        beast b{ .id = free_id(h), .type = NPC_PINATA, .pos = clamp_in({ at.x, at.y - 64.0f }), .speed = 230.0f };
        b.hp = b.max_hp = std::max<int>(1, id_to_item(ULTRA_PINATA).hits); // @note the Ultra Pinata's 42 hits (items.dat, the wiki's infobox)
        b.target = b.pos;
        b.rest_until = now_ms() + 1200;
        h.beasts.push_back(b);
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { draw(o, h.beasts.back()); });
        tell(world.name, by.empty()
            ? std::string{"`#Pinata Bash!`` An Ultra Pinata burst into the world! Smash it before it gets away - 90 seconds!"}
            : std::format("`#Pinata Bash!`` `w{}`` blew a Pinata Whistle! Smash the Ultra Pinata before it gets away - 90 seconds!", by), true);
        return;
    }
    /* "Ring this bell to call Thanksgiving Turkeys to your world." */
    const int n = (int)std::clamp<std::size_t>(6 + 2 * players, 6, 16);
    for (int k = 0; k < n; ++k)
    {
        beast b{ .id = free_id(h), .type = NPC_HUNTED_TURKEY, .speed = RandomRangeFloat(70.0f, 110.0f) };
        b.hp = b.max_hp = std::max<int>(1, id_to_item(THANKSGIVING_TURKEY).hits); // @note a Thanksgiving Turkey's 42 hits (items.dat)
        if (b.id == 0) break;
        b.pos = clamp_in({ at.x + RandomRangeFloat(-6 * 32.0f, 6 * 32.0f), at.y + RandomRangeFloat(-3 * 32.0f, 32.0f) });
        b.target = b.pos;
        b.rest_until = now_ms() + RandomRange(300, 1500);
        h.beasts.push_back(b);
    }
    for (const beast &b : h.beasts) peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { draw(o, b); });
    if (netid) peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { send_varlist(&o, { "OnPlayPositioned", "audio/bell.wav", netid }); });
    tell(world.name, by.empty()
        ? std::string{"`6Gobble gobble!`` A flock of Thanksgiving Turkeys ran into the world! Bash them - 90 seconds!"}
        : std::format("`6Gobble gobble!`` `w{}`` rang a Thanksgiving Bell! Bash the Thanksgiving Turkeys - 90 seconds!", by), true);
    }
}

int npc_event_item(ENetEvent &event, ::world &world, short item, const ::pos &tile)
{
    if (item != PINATA_WHISTLE && item != THANKSGIVING_BELL) return -1;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto say = [&](const std::string &text) { send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u }); };
    if (const auto it = bashes.find(world.name); it != bashes.end() && !it->second.beasts.empty()) { say("Wait for the current bash to end!"); return 0; }
    start_bash(world, item, { p->pos.x + 16.0f, p->pos.y + 16.0f }, p->growid, p->netid);
    return 1;
}

bool npc_event_surprise(::world &world, bool pinata, const ::pos &near)
{
    if (const auto it = bashes.find(world.name); it != bashes.end() && !it->second.beasts.empty()) return false;
    start_bash(world, pinata ? PINATA_WHISTLE : THANKSGIVING_BELL, { near.x + 16.0f, near.y + 16.0f }, "", 0);
    return true;
}

void npc_event_punch(ENetEvent &event, ::world &world, int state, const ::pos &punch)
{
    constexpr int PUNCHED = 0x200; // @note movement state: the player punched (the punched tile at @48/@52)
    if (!(state & PUNCHED)) return;
    auto it = bashes.find(world.name);
    if (it == bashes.end() || it->second.beasts.empty()) return;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const v2 aim{ punch.x * 32.0f + 16.0f, punch.y * 32.0f + 16.0f }, me{ p->pos.x + 16.0f, p->pos.y + 16.0f };
    if (dist(aim, me) > 7 * 32.0f) return; // @note a punch reaches a few tiles
    u_char best = 0; float best_d = 1e9f;
    for (const beast &b : it->second.beasts)
    {
        const float d = dist(b.pos, aim), reach = b.type == NPC_PINATA ? 56.0f : 30.0f; // @note the Ultra Pinata is big
        if (d <= reach && d < best_d) { best = b.id; best_d = d; }
    }
    if (best) hit(world, it->second, *event.peer, best);
}

bool npc_event_packet(ENetEvent &event, u_char id)
{
    if (id < FIRST_ID) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->netid == 0) return true;
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return true;
    auto it = bashes.find(w->name);
    if (it == bashes.end()) return true;
    auto b = std::ranges::find(it->second.beasts, id, &beast::id);
    if (b == it->second.beasts.end()) return true;
    if (dist(b->pos, { p->pos.x + 16.0f, p->pos.y + 16.0f }) > 7 * 32.0f) return true; // @note not across the world
    hit(*w, it->second, *event.peer, id);
    return true;
}

void show_npc_events(ENetPeer &peer, const ::world &world)
{
    auto it = bashes.find(world.name);
    if (it == bashes.end()) return;
    for (const beast &b : it->second.beasts) draw(peer, b);
}

void npc_events_tick()
{
    static long long last = now_ms();
    const long long now = now_ms();
    const float dt = std::clamp((now - last) / 1000.0f, 0.0f, 0.5f);
    if (now - last < 50) return;
    last = now;
    for (auto it = bashes.begin(); it != bashes.end();)
    {
        bash &h = it->second;
        if (h.beasts.empty()) { it = bashes.erase(it); continue; }
        if (std::ranges::find(worlds, it->first, &::world::name) == worlds.end() || players_in(it->first) == 0)
        {
            it = bashes.erase(it); // @note everyone left: the bash is over
            continue;
        }
        if (now >= h.ends_at) { end_bash(it->first, h); it = bashes.erase(it); continue; }
        for (beast &b : h.beasts)
        {
            /* Left alone long enough, it is whole again (items.dat hit reset: 10 s) */
            const int reset = id_to_item(b.type == NPC_PINATA ? ULTRA_PINATA : THANKSGIVING_TURKEY).hit_reset;
            if (b.hp < b.max_hp && b.last_hit != 0 && now - b.last_hit >= std::max(1, reset) * 1000ll) { b.hp = b.max_hp; b.last_hit = 0; }
            const float d = dist(b.pos, b.target), step = b.speed * dt;
            if (d <= step) b.pos = b.target;
            else b.pos = { b.pos.x + (b.target.x - b.pos.x) / d * step, b.pos.y + (b.target.y - b.pos.y) / d * step };
            if (b.pos.x == b.target.x && b.pos.y == b.target.y && now >= b.rest_until)
            {
                b.target = wander(b);
                b.rest_until = now + (long long)(dist(b.pos, b.target) / b.speed * 1000.0f) + (b.type == NPC_PINATA ? RandomRange(0, 300) : RandomRange(300, 1400));
                to_world(it->first, packet(E_TELEPORT, b, b.target, b.speed));
            }
        }
        ++it;
    }
}
