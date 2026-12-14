#include "pch.hpp"
#include <unordered_map>
#include <unordered_set>
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "tools/social.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "fossils.hpp"

namespace
{
    constexpr short ROCK_ID = 10, FOSSIL_ROCK = 3918, FOSSIL_ID = 3936, POLISHED_FOSSIL = 4134, PREP_STATION_ID = 3938;
    constexpr short ROCK_HAMMER = 3932, ROCK_CHISEL = 3934, FOSSIL_BRUSH = 4132;
    constexpr int UNEARTH_ONE_IN = 5;          // @note "Multiple punches might be required"
    constexpr int SPAWN_ONE_IN = 60;           // @note a minute's chance for a loaded, busy world: about one Fossil Rock an hour

    struct prep { long long ready_at{}; bool polished{}; };
    std::unordered_map<std::string, std::unordered_map<int, prep>> preps{};   // @note world -> tile
    std::unordered_map<std::string, std::unordered_set<u_int>> fresh{};       // @note world -> fossil objects that dropped from a rock (brushable)
    long long last_spawn{};

    long long now() { return (long long)std::time(nullptr); }

    std::unordered_map<int, prep> &preps_of(const std::string &world)
    {
        if (auto it = preps.find(world); it != preps.end()) return it->second;
        auto &m = preps[world];
        for (const auto &r : social::query(std::format("SELECT idx, ready_at, polished FROM world_fossil_prep WHERE world = '{}'", social::esc(world))))
            if (r.size() >= 3) m[std::atoi(r[0].c_str())] = prep{ std::atoll(r[1].c_str()), r[2] == "1" };
        return m;
    }

    void save_prep(const std::string &world, int index)
    {
        auto &m = preps_of(world);
        auto it = m.find(index);
        if (it == m.end()) { social::exec(std::format("DELETE FROM world_fossil_prep WHERE world = '{}' AND idx = {}", social::esc(world), index)); return; }
        social::exec(std::format("INSERT INTO world_fossil_prep (world, idx, ready_at, polished) VALUES ('{0}', {1}, {2}, {3}) ON DUPLICATE KEY UPDATE ready_at = {2}, polished = {3}",
            social::esc(world), index, it->second.ready_at, it->second.polished ? 1 : 0));
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }

    void tile_to_all(::world &w, int index)
    {
        ::block &b = w.blocks[index];
        const ::pos at{ index % 100, index / 100 };
        peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &p) { ENetEvent e{ .peer = &p }; send_tile_update(e, ::gamePacket{ .id = b.fg, .punch = at }, b, w); });
    }

    short reward(bool polished)
    {
        /* {item, weight regular, weight polished}: a polished fossil leans to the masks, the skull and the spear; Ammonite and Moyaimorph are regular-only */
        struct entry { short id; int regular; int polished; };
        static constexpr entry table[] = {
            { 3948, 20, 10 }, // Amber Block
            { 3940, 20, 0 },  // Ammonite Block (regular Fossil only)
            { 3946, 15, 10 }, // Ancient Plant Seed
            { 3942, 15, 12 }, // Dino Ribcage
            { 3944, 6, 14 },  // Dinosaur Mask
            { 4236, 10, 14 }, // Extractium Shard
            { 11220, 6, 0 },  // Moyaimorph Mask (regular Fossil only)
            { 6800, 4, 12 },  // Pet Rock
            { 4126, 2, 14 },  // Stone Spear
            { 3950, 2, 14 },  // T-Rex Skull
        };
        int total = 0;
        for (const entry &e : table) total += polished ? e.polished : e.regular;
        int roll = RandomRange(0, total);
        for (const entry &e : table) { const int w = polished ? e.polished : e.regular; if (roll < w) return e.id; roll -= w; }
        return table[0].id;
    }

    bool fits(const ::peer &p, short id)
    {
        const bool new_slot = std::ranges::find(p.slots, id, &::slot::id) == p.slots.end();
        return inventory_room(p, id) >= 1 && !(new_slot && (int)p.slots.size() >= p.slot_size);
    }
}

void write_fossil_prep(::blob &blob, const ::world &world, int index)
{
    auto &m = preps_of(world.name);
    const auto it = m.find(index);
    blob.u32(it == m.end() ? 0u : (u_int)std::max(0ll, it->second.ready_at - now()));
}

void fossil_prep_cleared(const ::world &world, int index)
{
    preps_of(world.name).erase(index);
    save_prep(world.name, index);
}

bool fossil_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const int index = cord(x, y);
    ::block &b = world.blocks[index];

    /* A Fossil Brush on a fossil that dropped from the rock */
    if (packet.id == FOSSIL_BRUSH)
    {
        auto &set = fresh[world.name];
        auto obj = std::ranges::find_if(world.objects, [&](const ::object &o) { return o.id == FOSSIL_ID && o.pos.by_32(true) == packet.punch && set.contains(o.uid); });
        if (obj == world.objects.end())
        {
            say(event, "Brush a fossil right after it drops from the rock - before anyone picks it up.");
            return true;
        }
        if (std::ranges::find(p->slots, FOSSIL_BRUSH, &::slot::id) == p->slots.end()) return true;
        const ::object was = *obj;
        modify_item_inventory(event, ::slot(FOSSIL_BRUSH, -1)); // @note "A Fossil Brush will be destroyed upon use"
        set.erase(was.uid);
        world.objects.erase(obj);
        remove_object(event, (int)was.uid); // @note to everyone in the world
        object_source = "Fossil Brush";
        add_object(event, ::slot(POLISHED_FOSSIL, was.count), was.pos, world);
        world.save();
        say(event, "`2You carefully brush the fossil - it's a Polished Fossil!``");
        return true;
    }

    /* The Fossil Prep Station */
    if (b.fg == PREP_STATION_ID)
    {
        auto &m = preps_of(world.name);
        const auto it = m.find(index);
        if (packet.id == FOSSIL_ID || packet.id == POLISHED_FOSSIL)
        {
            if (!tile_access(world, *p, x, y) && p->role < MODERATOR) return false;
            if (it != m.end()) { say(event, "There's already a fossil in there!"); return true; }
            if (std::ranges::find(p->slots, (short)packet.id, &::slot::id) == p->slots.end()) return true;
            modify_item_inventory(event, ::slot((short)packet.id, -1));
            m[index] = prep{ now() + RandomBetween(3600, 86400), packet.id == POLISHED_FOSSIL }; // @note "anywhere from an hour to a day"
            save_prep(world.name, index);
            b.state[2] |= S_TOGGLE; // @note the light comes on
            world.save();
            tile_to_all(world, index);
            p->persist();
            say(event, "You put the fossil in the Prep Station. The light turns green when it's ready.");
            return true;
        }
        if (packet.id == 18 && it != m.end())
        {
            if (!tile_access(world, *p, x, y) && p->role < MODERATOR) return false;
            if (it->second.ready_at > now())
            {
                say(event, "There's a fossil being prepared in there. You'll have to wait to break this or you'd lose the fossil!");
                return true;
            }
            const short prize = reward(it->second.polished);
            if (!fits(*p, prize)) { backpack_full(event, prize, "Make room for what was in the fossil."); return true; }
            modify_item_inventory(event, ::slot(prize, 1));
            m.erase(it);
            save_prep(world.name, index);
            b.state[2] &= ~S_TOGGLE;
            world.save();
            tile_to_all(world, index);
            p->persist();
            security_record(*event.peer, "FOSSIL_PREP", std::format("world={} prize={}", world.name, prize), false);
            say(event, std::format("`5The fossil was a `w{}``!``", id_to_item(prize).raw_name));
            return true;
        }
        return false;
    }

    /* The Fossil Rock */
    if (b.fg != FOSSIL_ROCK || packet.id != 18) return false;
    if (!tile_access(world, *p, x, y) && p->role < MODERATOR) return false;
    const short hand = (short)p->clothing[clothing::HAND];
    const bool unearthed = (b.state[2] & S_TOGGLE) != 0;
    if (hand == ROCK_HAMMER)
    {
        if (unearthed)
        {
            /* "If the fossil comes loose and you hit it again, you'll break it" */
            b.fg = ROCK_ID; b.state[2] &= ~S_TOGGLE;
            say(event, "`4Oops! You hit it too hard and broke the fossil.``");
        }
        else if (RandomRange(0, UNEARTH_ONE_IN) == 0)
        {
            b.state[2] |= S_TOGGLE;
            say(event, "`2I unearthed a fossil!`` Now chip the rock away with a Rock Chisel.");
        }
        else return true; // @note a careful tap: nothing yet
    }
    else if (hand == ROCK_CHISEL)
    {
        if (!unearthed) { say(event, "Unearth the fossil with a Rock Hammer first."); return true; }
        b.fg = 0; b.state[2] &= ~S_TOGGLE;
        object_source = "Fossil Rock";
        if (const int uid = add_object(event, ::slot(FOSSIL_ID, 1), ::pos{ x * 32.0f + 8.0f, y * 32.0f + 8.0f }, world); uid > 0) fresh[world.name].insert((u_int)uid);
        say(event, "`2The rock crumbles away - a Fossil!``");
    }
    else
    {
        /* "Punching it without having worn a Rock Chisel beforehand will result in the fossil being smashed, leaving the original respective version of the rock behind" */
        b.fg = ROCK_ID; b.state[2] &= ~S_TOGGLE;
        say(event, "You smashed the fossil! You need a `wRock Hammer`` and a `wRock Chisel`` to dig one out.");
    }
    world.save();
    tile_to_all(world, index);
    return true;
}

void fossil_tick()
{
    const long long t = now();
    if (t - last_spawn < 60) return;
    last_spawn = t;
    for (::world &w : worlds)
    {
        if (w.visitors <= 0 || RandomRange(0, SPAWN_ONE_IN) != 0) continue;
        std::vector<int> rocks{};
        for (int i = 0; i < (int)w.blocks.size(); ++i) if (w.blocks[i].fg == ROCK_ID) rocks.push_back(i);
        if (rocks.empty()) continue;
        const int index = rocks[RandomRange(0, (int)rocks.size())];
        w.blocks[index].fg = FOSSIL_ROCK;
        w.blocks[index].state[2] &= ~S_TOGGLE;
        w.save();
        tile_to_all(w, index);
    }
}
