#include "pch.hpp"
#include <chrono>
#include <cmath>
#include <unordered_map>
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "action/consumables.hpp"
#include "action/respawn.hpp"
#include "automate/events.hpp"
#include "tools/random.hpp"
#include "tools/social.hpp"
#include "action/maladies.hpp"
#include "action/npc_events.hpp"
#include "ghosts.hpp"

namespace
{
    /* NPC types (client enum NPC_*) */
    enum npc : u_char { NPC_GHOST = 1, NPC_GHOST_JAR = 2, NPC_HARVEST_GHOST = 4, NPC_GHOST_SHARK = 6, NPC_XMAS_GHOST = 7,
                        NPC_GHOST_TRAP = 10, NPC_BOSS_GHOST = 11, NPC_MIND_GHOST = 12 };
    /* NPC events (client enum NPC_EVENT_*) */
    enum npc_event : u_char { E_DELETE = 1, E_ADD = 2, E_MOVE = 3, E_SUCKED = 4, E_TELEPORT = 6, E_DIE = 7, E_PUNCH = 8 };

    constexpr short SPECTRAL_GOGGLES = 3710, NEUTRON_PACK = 3714, NEUTRON_GUN = 3716, RUBBER_BOOTS = 3718, GHOST_JAR = 3720,
                    GHOST_IN_A_JAR = 3722, GHOST_CHARM = 3750, ANCESTOR_MOONCAKE = 3870, GHOST_BE_GONE = 6066,
                    MIND_GHOST_IN_A_JAR = 6080, GHOST_TRAP = 6082, NEUTRON_POWER_GLOVE = 6086, FOIL_HAT = 6092,
                    ALIEN_MIND_PROTECTOR = 6374, GHOSTKINGS_GLORY = 8496, LAST_CHRISTMAS_CUT = 13020,
                    BOSS_GOO = 6078, CONTAINMENT_NODE = 6084;

    /* The Boss Ghost (wiki "Boss Ghost"): "a total of 60,000 hp, and loses 100 hp per second as long as it is trapped" */
    constexpr int BOSS_HP = 60000, BOSS_DRAIN = 100;
    constexpr long long NODE_POWER_MS = 60000, NODE_POWER_MAX_MS = 5 * 60000; // @note a Ghost-In-A-Jar powers a node a minute ("the nodes lose power after some time")
    constexpr int FIELD_MAX = 30;            // @note tiles: "four active nodes near each other"
    constexpr long long BOSS_BITE_MS = 2500; // @note out of the field it eats the block it is over

    constexpr std::size_t MAX_GHOSTS = 25;          // @note wiki: "A limit of 25 ghosts is imposed upon each world"
    constexpr long long HAUNT_AFTER_S = 3 * 86400;  // @note "worlds which haven't been visited for a long time"
    constexpr int MIND_SHARE = 15;                  // @note % of a haunted world's Ghosts that turn into Mind Ghosts at each visit
    constexpr long long JAR_WAKE_MS = 2000, JAR_OPEN_MS = 5000; // @note "takes 2 seconds to activate, and then only collects spirits for 5 seconds"
    constexpr float W = 100 * 32.0f, H = 60 * 32.0f;

    struct v2 { float x{}, y{}; };
    float dist(v2 a, v2 b) { return std::hypot(a.x - b.x, a.y - b.y); }

    struct ghost
    {
        u_char id{};
        u_char kind{ NPC_GHOST };   // @note NPC_GHOST, NPC_MIND_GHOST or NPC_HARVEST_GHOST: the event forms are only how it is shown
        u_char drawn{};             // @note the type the clients were sent
        bool released{};            // @note out of a jar: always its own kind (the events' forms are for the haunting)
        v2 pos{}, target{};
        float speed{};
        long long rest_until{};     // @note at the target: when it flies on
        long long held_until{};     // @note in a Neutron beam until then
    };
    struct jar
    {
        u_char id{};
        u_char type{ NPC_GHOST_JAR };
        ::pos tile{};
        long long placed{};
        int owner{};
    };
    struct beam { int uid{}; v2 from{}, to{}; long long at{}; };
    struct node { int index{}; long long power_until{}; };  // @note a powered Containment Field Power Node
    struct boss_fight
    {
        u_char id{};
        float hp{ (float)BOSS_HP };
        int told{ 10 };                 // @note the last tenth of its health announced
        long long bite_at{};
        std::vector<int> hunters{};     // @note who shot it with a Neutron Gun: the Boss Goo is theirs if they stay to the end
    };
    struct haunt
    {
        std::vector<ghost> ghosts{};
        std::vector<jar> jars{};
        std::vector<beam> beams{};
        std::vector<node> nodes{};
        std::optional<boss_fight> boss{};
        long long last_visit{};     // @note epoch seconds; 0 = never seen by this code (no haunting yet)
        bool occupied{};
        bool dirty{};
        long long saved_ms{};
    };
    std::unordered_map<std::string, haunt> haunts{};

    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
    long long now_s() { return (long long)std::time(nullptr); }

    bool wears(const ::peer &p, short id) { return std::ranges::any_of(p.clothing, [id](float c) { return (short)c == id; }); }

    /* What the clients draw: Halloween Week's Ghost Sharks and WinterFest's ghosts replace Ghosts and Mind Ghosts */
    u_char shown(const ghost &g)
    {
        if (g.kind == NPC_HARVEST_GHOST || g.released) return g.kind;
        if (event_on(game_event::HALLOWEEN)) return NPC_GHOST_SHARK;
        if (event_on(game_event::WINTERFEST)) return NPC_XMAS_GHOST;
        return g.kind;
    }
    float speed_of(u_char type)
    {
        switch (type)
        {
            case NPC_MIND_GHOST: return 110.0f; // @note "Moves faster than the other types of ghosts"
            case NPC_BOSS_GHOST: return 35.0f;
            case NPC_GHOST_SHARK: return 70.0f;
            default: return 45.0f;
        }
    }

    ::blob packet(u_char event, u_char type, u_char id, v2 pos, v2 target, float speed, int a = 0, int b = 0)
    {
        return compress_state(::gamePacket{
            .type = (int)(0x22u | ((u_int)type << 8) | ((u_int)id << 16) | ((u_int)event << 24)),
            .pos = ::pos{ pos.x, pos.y },
            .speed = ::pos{ target.x, target.y },
            .idk = speed,
            .punch = ::pos{ a, b }
        });
    }
    void to_world(const std::string &world, const ::blob &b)
    {
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &p) { send_data(p, b); });
    }
    v2 jar_centre(const jar &j) { return { j.tile.x * 32.0f + 16.0f, j.tile.y * 32.0f + 16.0f }; }
    void draw(ENetPeer &peer, const ghost &g, int held = 0) { send_data(peer, packet(E_ADD, g.drawn, g.id, g.pos, g.target, g.speed, held)); }
    void draw(ENetPeer &peer, const jar &j) { send_data(peer, packet(E_ADD, j.type, j.id, jar_centre(j), jar_centre(j), 0.0f)); }

    /* ---------------- saving: one row a world (world_ghosts) ---------------- */

    void save(const std::string &name, haunt &h)
    {
        std::string list{};
        for (const ghost &g : h.ghosts)
            if (g.kind != NPC_BOSS_GHOST) // @note the Boss Ghost leaves with the last player
            list += std::format("{}{},{},{}", list.empty() ? "" : ";", (int)(g.kind == NPC_HARVEST_GHOST ? NPC_GHOST : g.kind) + (g.released ? 100 : 0), (int)g.pos.x, (int)g.pos.y); // @note 100 + kind: released from a jar
        social::exec(std::format("INSERT INTO world_ghosts (world, last_visit, ghosts) VALUES ('{0}', {1}, '{2}') "
            "ON DUPLICATE KEY UPDATE last_visit = {1}, ghosts = '{2}'", social::esc(name), h.last_visit, social::esc(list)));
        h.dirty = false;
        h.saved_ms = now_ms();
    }

    u_char free_id(const haunt &h)
    {
        for (int id = 1; id < 255; ++id)
            if (std::ranges::none_of(h.ghosts, [id](const ghost &g) { return g.id == id; }) &&
                std::ranges::none_of(h.jars, [id](const jar &j) { return j.id == id; }))
                return (u_char)id;
        return 0;
    }

    v2 wander_from(v2 at)
    {
        const float angle = RandomRangeFloat(0.0f, 6.2831853f), reach = RandomRangeFloat(64.0f, 256.0f);
        return { std::clamp(at.x + std::cos(angle) * reach, 16.0f, W - 16.0f), std::clamp(at.y + std::sin(angle) * reach, 16.0f, H - 16.0f) };
    }

    ghost *add_ghost(haunt &h, u_char kind, v2 at, bool released = false)
    {
        if (h.ghosts.size() >= MAX_GHOSTS) return nullptr;
        const u_char id = free_id(h);
        if (id == 0) return nullptr;
        ghost g{ .id = id, .kind = kind, .released = released, .pos = at, .target = at };
        g.drawn = shown(g);
        g.speed = speed_of(g.drawn);
        g.rest_until = now_ms() + RandomRange(200, 1500);
        h.ghosts.push_back(g);
        h.dirty = true;
        return &h.ghosts.back();
    }

    haunt &haunt_of(const std::string &name)
    {
        if (auto it = haunts.find(name); it != haunts.end()) return it->second;
        haunt &h = haunts[name];
        const auto rows = social::query(std::format("SELECT last_visit, ghosts FROM world_ghosts WHERE world = '{}'", social::esc(name)));
        if (!rows.empty() && rows[0].size() >= 2)
        {
            h.last_visit = std::atoll(rows[0][0].c_str());
            std::string_view rest = rows[0][1];
            while (!rest.empty() && h.ghosts.size() < MAX_GHOSTS)
            {
                const std::size_t end = rest.find(';');
                const std::string one{ rest.substr(0, end) };
                rest = (end == std::string_view::npos) ? std::string_view{} : rest.substr(end + 1);
                int kind = 0, x = 0, y = 0;
                if (std::sscanf(one.c_str(), "%d,%d,%d", &kind, &x, &y) != 3) continue;
                const bool released = kind >= 100;
                if (released) kind -= 100;
                if (kind != NPC_GHOST && kind != NPC_MIND_GHOST) continue;
                add_ghost(h, (u_char)kind, { std::clamp((float)x, 16.0f, W - 16.0f), std::clamp((float)y, 16.0f, H - 16.0f) }, released);
            }
            h.dirty = false;
        }
        return h;
    }

    ENetPeer *online(int uid)
    {
        for (ENetPeer &e : std::span(host->peers, host->peerCount))
            if (e.state == ENET_PEER_STATE_CONNECTED && e.data && static_cast<::peer*>(e.data)->user_id == uid) return &e;
        return nullptr;
    }

    void say(ENetPeer &peer, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        send_varlist(&peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
        on::ConsoleMessage(&peer, text);
    }

    /* The catch, for the one who placed the jar: in the backpack, or on the floor beside them when it is full */
    void reward(::world &world, int uid, short id)
    {
        ENetPeer *peer = online(uid);
        if (!peer) return;
        ::peer *p = static_cast<::peer*>(peer->data);
        ENetEvent event{ .peer = peer };
        const bool new_slot = std::ranges::find(p->slots, id, &::slot::id) == p->slots.end();
        const int fits = (new_slot && (int)p->slots.size() >= p->slot_size) ? 0 : std::min<int>(1, inventory_room(*p, id));
        if (fits > 0) modify_item_inventory(event, ::slot(id, 1));
        else if (p->recent_worlds.back() == world.name)
        {
            object_source = "ghost jar";
            add_object(event, ::slot(id, 1), ::pos{ p->pos.x + 8.0f, p->pos.y + 8.0f }, world);
        }
        if (id != BOSS_GOO && has_mod(*p, mod_kind::GHOST_XP)) p->add_xp(event, 50); // @note Coconut Tart: "50 XP from capturing any ghost"
        if (id == BOSS_GOO) say(*peer, "`2You got a Boss Goo!``");
        else if (id == ANCESTOR_MOONCAKE) say(*peer, "`wThe ghost became an Ancestor Mooncake!``");
        else say(*peer, std::format("`2You caught a ghost!`` (`w{}``)", id_to_item(id).raw_name));
        if (id != BOSS_GOO) maybe_catch_malady(*peer, malady::ECTO_BONES, 100); // @note "Catching ghosts" is how Ecto-Bones is caught
    }

    /* A ghost's touch: the mod of its kind, unless the gear stops it */
    void touch(::world &world, haunt &h, ghost &g, ENetPeer &peer)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        static std::unordered_map<int, long long> calm_until{}; // @note user id -> no new touch before (ms)
        const long long now = now_ms();
        if (calm_until[p->user_id] > now) return;
        if (g.kind == NPC_BOSS_GHOST) return; // @note "the Boss Ghost can not kill the players itself"
        if (wears(*p, GHOSTKINGS_GLORY)) return; // @note "Ghost Immunity: Ghostking" - every kind

        /* The attack face for a moment (the client counts the ms in @0x30 down) */
        to_world(world.name, packet(E_MOVE, g.drawn, g.id, g.pos, g.target, g.speed, 0, 700));
        switch (g.drawn)
        {
            case NPC_GHOST_SHARK:
            {
                static constexpr const char *LINES[] = { "`4GHOOOOST SHAAAARRRKK!!!``", "`4GHOST SHARK ATTACK!``", "`4CHOMP CHOMP``" };
                calm_until[p->user_id] = now + 4000;
                say(peer, LINES[RandomRange(0, 3)]);
                peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { if (&o != &peer) send_varlist(&o, { "OnKilled" }, p->netid); });
                ENetEvent fake{ .peer = &peer };
                action::respawn(fake, "");
                return;
            }
            case NPC_XMAS_GHOST:
            {
                static constexpr const char *LINES[] = { "`1It's the ghost of Winterfest past!``", "`1I feel a chill in the air!``" };
                calm_until[p->user_id] = now + 3000;
                on::ConsoleMessage(&peer, LINES[RandomRange(0, 2)]);
                add_mod(peer, mod_kind::FROZEN, 0, 2);
                return;
            }
            case NPC_MIND_GHOST:
                if (wears(*p, FOIL_HAT) || wears(*p, ALIEN_MIND_PROTECTOR)) return;
                calm_until[p->user_id] = now + 6500;
                add_mod(peer, mod_kind::MIND_CONTROL, 0, 6);
                return;
            default: // @note a Ghost, an Ancestor Ghost
                if (wears(*p, RUBBER_BOOTS)) return;
                calm_until[p->user_id] = now + 6500;
                add_mod(peer, mod_kind::SLIMED, 0, 6);
                return;
        }
    }

    bool can_be_touched(const ::peer &p) { return p.netid != 0 && !(p.state & S_GHOST) && !(p.state & S_INVISIBLE); }
    v2 centre(const ::peer &p) { return { p.pos.x + 16.0f, p.pos.y + 16.0f }; }

    /* Distance from `c` to the segment a-b */
    float to_segment(v2 c, v2 a, v2 b)
    {
        const float dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
        const float t = len2 <= 0.0f ? 0.0f : std::clamp(((c.x - a.x) * dx + (c.y - a.y) * dy) / len2, 0.0f, 1.0f);
        return dist(c, { a.x + t * dx, a.y + t * dy });
    }
    bool segments_cross(v2 a, v2 b, v2 c, v2 d)
    {
        auto side = [](v2 p, v2 q, v2 r) { return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); };
        const float d1 = side(c, d, a), d2 = side(c, d, b), d3 = side(a, b, c), d4 = side(a, b, d);
        return ((d1 > 0) != (d2 > 0)) && ((d3 > 0) != (d4 > 0));
    }

    /* The first visitor of a world nobody entered for long finds it haunted; a share of its Ghosts turn Mind Ghosts */
    void haunt_check(::world &world, haunt &h)
    {
        const long long now = now_s();
        if (world_toggled(world, GHOST_CHARM)) { h.last_visit = now; return; } // @note "prevents new ghosts from appearing in your world"
        if (h.last_visit > 0 && now - h.last_visit >= HAUNT_AFTER_S)
        {
            const long long days = (now - h.last_visit) / 86400;
            const std::size_t want = std::min<std::size_t>(MAX_GHOSTS, h.ghosts.size() + (std::size_t)(1 + days / 2 + RandomRange(0, 3)));
            while (h.ghosts.size() < want)
                if (!add_ghost(h, NPC_GHOST, { RandomRangeFloat(48.0f, W - 48.0f), RandomRangeFloat(48.0f, H - 48.0f) })) break;
        }
        for (ghost &g : h.ghosts)
            if (g.kind == NPC_GHOST && !g.released && RandomRange(0, 100) < MIND_SHARE) { g.kind = NPC_MIND_GHOST; h.dirty = true; }
        h.last_visit = now;
    }

    void remove_ghost(::world &world, haunt &h, u_char id, u_char event)
    {
        auto it = std::ranges::find(h.ghosts, id, &ghost::id);
        if (it == h.ghosts.end()) return;
        to_world(world.name, packet(event, it->drawn, it->id, it->pos, it->pos, 0.0f));
        if (it->kind == NPC_BOSS_GHOST) h.boss.reset();
        h.ghosts.erase(it);
        h.dirty = true;
    }

    /* Every ghost but the Boss Ghost (a Ghost-Be-Gone, the B.O.O.): how many went */
    std::size_t sweep(::world &world, haunt &h)
    {
        std::vector<u_char> ids{};
        for (const ghost &g : h.ghosts) if (g.kind != NPC_BOSS_GHOST) ids.push_back(g.id);
        for (u_char id : ids) remove_ghost(world, h, id, E_DIE);
        return ids.size();
    }

    /* ---------------- the Boss Ghost and the Containment Field ---------------- */

    struct field { int x1{}, y1{}, x2{}, y2{}; };

    bool powered(const haunt &h, int index, long long now)
    {
        return std::ranges::any_of(h.nodes, [&](const node &n) { return n.index == index && n.power_until > now; });
    }
    /* Four powered nodes at the corners of a rectangle make a field */
    std::vector<field> fields(const haunt &h, long long now)
    {
        std::vector<field> out{};
        for (const node &a : h.nodes)
            for (const node &b : h.nodes)
            {
                const int ax = a.index % 100, ay = a.index / 100, bx = b.index % 100, by = b.index / 100;
                if (a.power_until <= now || b.power_until <= now || bx <= ax || by <= ay) continue;
                if (bx - ax > FIELD_MAX || by - ay > FIELD_MAX) continue;
                if (powered(h, cord(ax, by), now) && powered(h, cord(bx, ay), now)) out.push_back({ ax, ay, bx, by });
            }
        return out;
    }
    const field *field_around(const std::vector<field> &list, v2 at)
    {
        const float tx = at.x / 32.0f, ty = at.y / 32.0f;
        for (const field &f : list)
            if (tx >= f.x1 && tx <= f.x2 + 1 && ty >= f.y1 && ty <= f.y2 + 1) return &f;
        return nullptr;
    }

    /* What the Boss Ghost may eat: plain blocks and the nodes ("any non-perma block, including the Containment Field Power Nodes") */
    bool edible(const ::item &it)
    {
        if (it.id == 0 || it.id == 8 || it.id == 3760) return false; // @note Bedrock, Data Bedrock
        if (it.type == type::LOCK || it.type == type::MAIN_DOOR) return false;
        return it.id == CONTAINMENT_NODE || get_type(it) == '\x00'; // @note nothing that keeps items or text (vending, displays, signs...)
    }

    void tell_world(const std::string &world, const std::string &line)
    {
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &o) { on::ConsoleMessage(&o, line); });
    }

    /* A node's power changed: the clients get its tile again */
    void redraw_tile(::world &world, int index)
    {
        ENetPeer *any = nullptr;
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { if (!any) any = &o; });
        if (!any) return;
        ENetEvent event{ .peer = any };
        send_tile_update(event, ::gamePacket{ .punch = ::pos{ (float)(index % 100), (float)(index / 100) } }, world.blocks[index], world);
    }

    /* Banished: the Boss Goo for every hunter still here (an EctoJuicer wrings out another) */
    void boss_defeated(::world &world, haunt &h, const ghost &g)
    {
        const std::vector<int> hunters = h.boss->hunters;
        to_world(world.name, packet(E_DIE, g.drawn, g.id, g.pos, g.pos, 0.0f));
        h.boss.reset();
        std::erase_if(h.ghosts, [](const ghost &x) { return x.kind == NPC_BOSS_GHOST; });
        tell_world(world.name, "`2The Boss Ghost has been banished!``");
        for (int uid : hunters)
        {
            ENetPeer *peer = online(uid);
            if (!peer) continue;
            ::peer *p = static_cast<::peer*>(peer->data);
            if (p->recent_worlds.back() != world.name) continue; // @note "the player will receive a reward if they stay until the ghost is defeated"
            int goo = 1;
            for (::timed_mod &m : p->timed_mods)
                if (m.kind == mod_kind::ECTOJUICED && m.until > now_s()) { m.until = 0; ++goo; }
            if (goo > 1) expire_mods(*peer);
            for (int i = 0; i < goo; ++i) reward(world, uid, BOSS_GOO);
        }
    }
}

void show_ghosts(ENetPeer &peer, ::world &world)
{
    haunt &h = haunt_of(world.name);
    if (!h.occupied)
    {
        haunt_check(world, h); // @note nobody was here: the world was "loaded"
        h.occupied = true;
    }
    for (const ghost &g : h.ghosts) draw(peer, g, g.held_until > now_ms() ? 1 : 0);
    for (const jar &j : h.jars) draw(peer, j);
}

std::size_t ghosts_in(const std::string &world)
{
    auto it = haunts.find(world);
    if (it == haunts.end()) return 0;
    return (std::size_t)std::ranges::count_if(it->second.ghosts, [](const ghost &g) { return g.kind != NPC_BOSS_GHOST; });
}

std::size_t clear_ghosts(::world &world)
{
    auto it = haunts.find(world.name);
    if (it == haunts.end()) return 0;
    return sweep(world, it->second);
}

int ghost_item(ENetEvent &event, ::world &world, short item, const ::pos &tile)
{
    if (item != GHOST_JAR && item != GHOST_TRAP && item != GHOST_IN_A_JAR && item != MIND_GHOST_IN_A_JAR && item != GHOST_BE_GONE) return -1;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!in_world((int)tile.x, (int)tile.y)) return 0;
    haunt &h = haunt_of(world.name);
    const v2 at{ tile.x * 32.0f + 16.0f, tile.y * 32.0f + 16.0f };

    if (item == GHOST_BE_GONE)
    {
        if (sweep(world, h) == 0) { say(*event.peer, "There are no ghosts here!"); return 0; }
        say(*event.peer, "`2All the ghosts are gone!``");
        return 1;
    }
    if ((item == GHOST_IN_A_JAR || item == MIND_GHOST_IN_A_JAR) && world.blocks[cord((int)tile.x, (int)tile.y)].fg == CONTAINMENT_NODE)
    {
        /* "Power this node with little ghosts to activate" */
        const int index = cord((int)tile.x, (int)tile.y);
        const long long now = now_ms();
        auto n = std::ranges::find(h.nodes, index, &node::index);
        if (n == h.nodes.end()) { h.nodes.push_back({ index, 0 }); n = std::prev(h.nodes.end()); }
        if (n->power_until - now >= NODE_POWER_MAX_MS - NODE_POWER_MS) { say(*event.peer, "This node is fully charged!"); return 0; }
        n->power_until = std::max(n->power_until, now) + NODE_POWER_MS;
        for (const node &o : h.nodes) redraw_tile(world, o.index); // @note its field may have formed: every node is drawn again
        say(*event.peer, "`2The Containment Field Power Node hums with ghostly power!``");
        return 1;
    }
    if (item == GHOST_IN_A_JAR || item == MIND_GHOST_IN_A_JAR)
    {
        /* "Consuming a Ghost-In-A-Jar anywhere in a world will release a Ghost"; a Ghost Charm stops it */
        if (world_toggled(world, GHOST_CHARM)) { say(*event.peer, "A `wGhost Charm`` keeps ghosts out of this world!"); return 0; }
        ghost *g = add_ghost(h, item == MIND_GHOST_IN_A_JAR ? NPC_MIND_GHOST : NPC_GHOST, at, true); // @note a jar's ghost is its own kind in every season
        if (!g) { say(*event.peer, "This world is too haunted already!"); return 0; }
        g->rest_until = now_ms() + RandomRange(1500, 2500); // @note out of the jar it lingers a moment before it flies off
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { draw(o, *g); });
        say(*event.peer, "`#Boo!`` A ghost escapes the jar!");
        return 1;
    }

    /* Ghost Jar / Ghost Trap: on an empty tile, one at a time per tile */
    const ::block &b = world.blocks[cord((int)tile.x, (int)tile.y)];
    if (b.fg != 0 && id_to_item(b.fg).collision == collision::FULL) { say(*event.peer, "There's no room for that here."); return 0; }
    if (std::ranges::any_of(h.jars, [&](const jar &j) { return j.tile.x == tile.x && j.tile.y == tile.y; })) return 0;
    const u_char id = free_id(h);
    if (id == 0) return 0;
    h.jars.push_back({ .id = id, .type = item == GHOST_TRAP ? NPC_GHOST_TRAP : NPC_GHOST_JAR, .tile = tile, .placed = now_ms(), .owner = p->user_id });
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { draw(o, h.jars.back()); });
    return 1;
}

void npc_packet(ENetEvent &event, ::gamePacket gamePacket)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->netid == 0 || p->recent_worlds.back().empty()) return;
    const u_char ev = (u_char)((u_int)gamePacket.type >> 24), id = (u_char)((u_int)gamePacket.type >> 16);
    if (ev != E_PUNCH) return;
    if (npc_event_packet(event, id)) return; // @note the Ultra Pinata, the Thanksgiving Turkeys (action/npc_events.cpp)
    /* "Neutron Power Glove ... requires Neutron Pack to work": the ghost goes */
    if ((short)p->clothing[clothing::HAND] != NEUTRON_POWER_GLOVE || (short)p->clothing[clothing::BACK] != NEUTRON_PACK) return;
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    haunt &h = haunt_of(w->name);
    auto g = std::ranges::find(h.ghosts, id, &ghost::id);
    if (g == h.ghosts.end() || g->kind == NPC_BOSS_GHOST) return; // @note only a containment field weakens the Boss Ghost
    if (dist(g->pos, centre(*p)) > 6 * 32.0f) return; // @note a punch reaches a few tiles, not across the world
    remove_ghost(*w, h, id, E_DIE);
}

void neutron_beam(ENetEvent &event, ::world &world, int state, const ::pos &punch)
{
    constexpr int PUNCHED = 0x200; // @note movement state: the player punched (the punched tile at @48/@52)
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!(state & PUNCHED) || !p) return;
    if ((short)p->clothing[clothing::HAND] != NEUTRON_GUN || (short)p->clothing[clothing::BACK] != NEUTRON_PACK) return; // @note "requires Neutron Pack to work"
    if (!in_world((int)punch.x, (int)punch.y)) return;
    auto it = haunts.find(world.name);
    if (it == haunts.end()) return;
    haunt &h = it->second;
    const long long now = now_ms();

    const v2 from = centre(*p), aim{ punch.x * 32.0f + 16.0f, punch.y * 32.0f + 16.0f };
    const float len = std::max(1.0f, dist(from, aim));
    const v2 to{ from.x + (aim.x - from.x) / len * std::min(len, 12 * 32.0f), from.y + (aim.y - from.y) / len * std::min(len, 12 * 32.0f) };

    /* "Don't ever cross your beam with somebody else's! That would be bad." */
    std::erase_if(h.beams, [&](const beam &b) { return now - b.at > 400 || b.uid == p->user_id; });
    for (const beam &b : h.beams)
        if (segments_cross(from, to, b.from, b.to))
        {
            ENetPeer *other = online(b.uid);
            for (ENetPeer *e : { event.peer, other })
            {
                if (!e || !e->data) continue;
                ::peer *v = static_cast<::peer*>(e->data);
                if (v->recent_worlds.back() != world.name) continue;
                on::ConsoleMessage(e, "`4You crossed the beams!``");
                peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { if (&o != e) send_varlist(&o, { "OnKilled" }, v->netid); });
                ENetEvent fake{ .peer = e };
                action::respawn(fake, "");
            }
            h.beams.clear();
            return;
        }
    h.beams.push_back({ p->user_id, from, to, now });

    /* The ghosts it touches are pulled towards the player ("Hunting Ghosts"), held in front of the gun */
    const float fx = (to.x - from.x) / std::max(1.0f, dist(from, to)), fy = (to.y - from.y) / std::max(1.0f, dist(from, to));
    const v2 hold{ std::clamp(from.x + fx * 56.0f, 16.0f, W - 16.0f), std::clamp(from.y + fy * 56.0f, 16.0f, H - 16.0f) };
    for (ghost &g : h.ghosts)
    {
        const bool boss = g.kind == NPC_BOSS_GHOST;
        if (to_segment(g.pos, from, to) > (boss ? 56.0f : 28.0f)) continue;
        if (boss && h.boss && std::ranges::find(h.boss->hunters, p->user_id) == h.boss->hunters.end()) h.boss->hunters.push_back(p->user_id);
        const bool was_held = g.held_until > now;
        g.held_until = now + 700;
        if (was_held && dist(g.target, hold) < 8.0f) continue;
        g.target = boss ? v2{ std::clamp(from.x + fx * 96.0f, 32.0f, W - 32.0f), std::clamp(from.y + fy * 96.0f, 32.0f, H - 32.0f) } : hold;
        g.speed = boss ? 90.0f : 160.0f; // @note the Boss Ghost is heavy
        to_world(world.name, packet(E_TELEPORT, g.drawn, g.id, g.pos, g.target, g.speed, 1));
    }
}

void harvest_ghost(::world &world, const ::pos &tile, int rarity)
{
    if (!event_on(game_event::HARVEST) || world_toggled(world, GHOST_CHARM)) return;
    /* "the higher the rarity, the more likely it is for the ghost to spawn" */
    if (RandomRange(0, 1000) >= std::clamp(rarity, 1, 150)) return;
    haunt &h = haunt_of(world.name);
    if (ghost *g = add_ghost(h, NPC_HARVEST_GHOST, { tile.x * 32.0f + 16.0f, tile.y * 32.0f + 16.0f }))
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { draw(o, *g); });
}

void ghosts_tick()
{
    static long long last = now_ms();
    const long long now = now_ms();
    const float dt = std::clamp((now - last) / 1000.0f, 0.0f, 0.5f);
    if (now - last < 50) return;
    last = now;

    if (haunts.empty()) return;
    /* Who is in which world - once a tick, not once a world */
    std::unordered_map<std::string_view, std::vector<ENetPeer*>> present{};
    for (ENetPeer &e : std::span(host->peers, host->peerCount))
        if (e.state == ENET_PEER_STATE_CONNECTED && e.data)
            if (const ::peer *p = static_cast<::peer*>(e.data); p->netid != 0 && !p->recent_worlds.back().empty() && haunts.contains(p->recent_worlds.back()))
                present[p->recent_worlds.back()].push_back(&e);

    for (auto it = haunts.begin(); it != haunts.end();)
    {
        const std::string &name = it->first;
        haunt &h = it->second;
        auto in = present.find(name);
        auto w = (in == present.end()) ? worlds.end() : std::ranges::find(worlds, name, &::world::name);

        if (w == worlds.end())
        {
            /*
              Everybody left: the visit is stamped, Ancestor Ghosts turn back
              into Ghosts, jars break, and the world's ghosts wait in the
              database for the next visitor (haunt_of loads them again).
            */
            h.last_visit = now_s();
            for (ghost &g : h.ghosts) if (g.kind == NPC_HARVEST_GHOST) g.kind = NPC_GHOST;
            save(name, h);
            it = haunts.erase(it);
            continue;
        }
        const std::vector<ENetPeer*> &here = in->second;
        h.occupied = true;

        /* An event began or ended: the clients redraw the ghosts in their new form */
        for (ghost &g : h.ghosts)
            if (const u_char now_shown = shown(g); now_shown != g.drawn)
            {
                to_world(name, packet(E_DELETE, g.drawn, g.id, g.pos, g.pos, 0.0f));
                g.drawn = now_shown;
                g.speed = speed_of(g.drawn);
                for (ENetPeer *e : here) draw(*e, g);
            }

        for (ghost &g : h.ghosts)
        {
            /* The same flight as the client's: straight to the target at its speed */
            const float d = dist(g.pos, g.target), step = g.speed * dt;
            if (d <= step) g.pos = g.target;
            else g.pos = { g.pos.x + (g.target.x - g.pos.x) / d * step, g.pos.y + (g.target.y - g.pos.y) / d * step };

            const bool held = g.held_until > now;
            if (!held && g.held_until != 0)
            {
                g.held_until = 0; // @note out of the beam: it drifts on
                g.speed = speed_of(g.drawn);
                g.rest_until = now + RandomRange(300, 900);
            }
            if (!held && g.pos.x == g.target.x && g.pos.y == g.target.y && now >= g.rest_until)
            {
                g.target = wander_from(g.pos);
                g.speed = speed_of(g.drawn);
                g.rest_until = now + (long long)(dist(g.pos, g.target) / g.speed * 1000.0f) + RandomRange(200, 1500);
                to_world(name, packet(E_TELEPORT, g.drawn, g.id, g.pos, g.target, g.speed));
            }
        }

        /* Containment Field Power Nodes run down; a broken one is forgotten */
        if (!h.nodes.empty())
        {
            bool changed = false;
            std::erase_if(h.nodes, [&](node &n) {
                if (w->blocks[n.index].fg != CONTAINMENT_NODE) { changed = true; return true; }
                if (n.power_until != 0 && n.power_until <= now) { n.power_until = 0; changed = true; }
                return false;
            });
            if (changed) for (const node &n : h.nodes) redraw_tile(*w, n.index);
        }

        /* The Boss Ghost: weakened inside a containment field, hungry outside one */
        if (h.boss)
        {
            auto bg = std::ranges::find(h.ghosts, h.boss->id, &ghost::id);
            if (bg == h.ghosts.end()) h.boss.reset();
            else if (field_around(fields(h, now), bg->pos))
            {
                h.boss->hp -= BOSS_DRAIN * dt;
                const int tenth = (int)std::ceil(h.boss->hp * 10.0f / BOSS_HP);
                if (h.boss->hp <= 0.0f) boss_defeated(*w, h, *bg);
                else if (tenth < h.boss->told)
                {
                    h.boss->told = tenth;
                    tell_world(name, std::format("`4Boss Ghost`` health: `w{}%``", tenth * 10));
                }
            }
            else if (bg->held_until <= now && now >= h.boss->bite_at)
            {
                h.boss->bite_at = now + BOSS_BITE_MS;
                const int tx = (int)(bg->pos.x / 32.0f), ty = (int)(bg->pos.y / 32.0f);
                if (in_world(tx, ty))
                {
                    ::block &b = w->blocks[cord(tx, ty)];
                    if (b.fg != 0 && edible(id_to_item(b.fg)))
                    {
                        b.fg = 0;
                        b.hits[0] = 0;
                        b.state[2] &= ~(S_TOGGLE | S_PUBLIC);
                        redraw_tile(*w, cord(tx, ty));
                    }
                }
            }
        }

        /* Touches */
        for (ENetPeer *e : here)
        {
            ::peer *p = static_cast<::peer*>(e->data);
            if (!can_be_touched(*p)) continue;
            const v2 c = centre(*p);
            for (ghost &g : h.ghosts)
                if (std::abs(g.pos.x - c.x) < 22.0f && std::abs(g.pos.y - c.y) < 26.0f) { touch(*w, h, g, *e); break; }
        }

        /* Jars: awake from 2 s to 7 s after they were placed; a ghost above is sucked in */
        for (auto j = h.jars.begin(); j != h.jars.end();)
        {
            const long long age = now - j->placed;
            if (age >= JAR_WAKE_MS + JAR_OPEN_MS) { j = h.jars.erase(j); continue; } // @note the client breaks it itself (punch_glass.wav)
            if (age >= JAR_WAKE_MS)
            {
                const v2 c = jar_centre(*j);
                const bool trap = j->type == NPC_GHOST_TRAP; // @note "an enhanced field that is larger than a ghost jar"
                const float half = trap ? 48.0f : 24.0f, up = trap ? 4 * 32.0f : 2 * 32.0f;
                auto caught = std::ranges::find_if(h.ghosts, [&](const ghost &g) {
                    return g.kind != NPC_BOSS_GHOST && std::abs(g.pos.x - c.x) <= half && g.pos.y <= c.y + 8.0f && g.pos.y >= c.y - up;
                });
                if (caught != h.ghosts.end())
                {
                    const u_char kind = caught->kind, drawn = caught->drawn;
                    to_world(name, packet(E_SUCKED, caught->drawn, caught->id, caught->pos, c, 0.0f));
                    h.ghosts.erase(caught);
                    h.dirty = true;
                    to_world(name, packet(E_DELETE, j->type, j->id, c, c, 0.0f));
                    const int owner = j->owner;
                    j = h.jars.erase(j);
                    short prize = GHOST_IN_A_JAR;
                    if (kind == NPC_MIND_GHOST) prize = MIND_GHOST_IN_A_JAR;
                    else if (kind == NPC_HARVEST_GHOST) prize = ANCESTOR_MOONCAKE;
                    else if (drawn == NPC_XMAS_GHOST && RandomRange(0, 100) < 10) prize = LAST_CHRISTMAS_CUT; // @note "a Ghost-In-A-Jar or Last Christmas Cut"
                    if (w != worlds.end()) reward(*w, owner, prize);
                    continue;
                }
            }
            ++j;
        }

        if (h.dirty && now - h.saved_ms >= 30000) save(name, h);
        ++it;
    }
}

int release_ghosts(::world &world, const ::pos &tile, int count)
{
    if (world_toggled(world, GHOST_CHARM)) return 0; // @note "preventing new ghosts from appearing in your world"
    haunt &h = haunt_of(world.name);
    int n = 0;
    for (; n < count; ++n)
    {
        const v2 at{ tile.x * 32.0f + 16.0f + RandomRangeFloat(-12.0f, 12.0f), tile.y * 32.0f + 16.0f - RandomRangeFloat(0.0f, 24.0f) };
        ghost *g = add_ghost(h, RandomRange(0, 100) < 35 ? NPC_MIND_GHOST : NPC_GHOST, at, true); // @note "regular ghost or mind ghost"
        if (!g) break;
        g->rest_until = now_ms() + RandomRange(800, 2000);
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { draw(o, *g); });
    }
    return n;
}

bool summon_boss_ghost(::world &world, const ::pos &tile)
{
    if (world_toggled(world, GHOST_CHARM)) return false;
    haunt &h = haunt_of(world.name);
    if (h.boss) return false; // @note one at a time
    const u_char id = free_id(h);
    if (id == 0) return false;
    const v2 at{ tile.x * 32.0f + 16.0f, std::max(48.0f, tile.y * 32.0f - 32.0f) };
    ghost g{ .id = id, .kind = NPC_BOSS_GHOST, .drawn = NPC_BOSS_GHOST, .released = true, .pos = at, .target = at, .speed = speed_of(NPC_BOSS_GHOST) };
    g.rest_until = now_ms() + 3000;
    h.ghosts.push_back(g); // @note past the 25-ghost limit: it is not one of the haunting
    h.boss = boss_fight{ .id = id };
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { draw(o, h.ghosts.back()); });
    return true;
}

bool has_boss_ghost(const std::string &world)
{
    auto it = haunts.find(world);
    return it != haunts.end() && it->second.boss.has_value();
}

void write_containment_node(::blob &blob, const ::world &world, const ::pos &tile)
{
    /* 5.61: u32, u32 count, count x u32 - the seconds of power it has left and the other corners of its field */
    const int index = cord((int)tile.x, (int)tile.y);
    const long long now = now_ms();
    u_int left = 0;
    std::vector<int> corners{};
    if (auto it = haunts.find(world.name); it != haunts.end())
    {
        const haunt &h = it->second;
        if (auto n = std::ranges::find(h.nodes, index, &node::index); n != h.nodes.end() && n->power_until > now)
            left = (u_int)((n->power_until - now + 999) / 1000);
        for (const field &f : fields(h, now))
        {
            const int c[4]{ cord(f.x1, f.y1), cord(f.x2, f.y1), cord(f.x1, f.y2), cord(f.x2, f.y2) };
            if (std::ranges::find(c, index) == std::end(c)) continue;
            for (int o : c) if (o != index && std::ranges::find(corners, o) == corners.end()) corners.push_back(o);
        }
    }
    blob.u32(left);
    blob.u32((u_int)corners.size());
    for (int o : corners) blob.u32((u_int)o);
}
