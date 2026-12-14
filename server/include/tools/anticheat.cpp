#include "pch.hpp"
#include "anticheat.hpp"
#include "security.hpp"

#include <chrono>
#include <cmath>
#include <ranges>

namespace
{
    ::peer *of(ENetPeer &peer) { return static_cast<::peer*>(peer.data); }

    constexpr std::size_t DIALOG_MEMORY = 32;      // @note dialogs remembered per connection
    constexpr long long DESYNC_MS = 60'000;        // @note using an item right after it left the backpack is lag, not forgery
    constexpr long long TELEPORT_GRACE_MS = 2'500; // @note position checks pause after the server moved the player

    /* A genuine client sends a few dozen packets per second while moving and building. */
    constexpr int FLOOD_SUSPICIOUS = 250; // @note per second, three seconds in a row
    constexpr int FLOOD_HARD_LIMIT = 600; // @note in a single second; disconnect, never proof by itself

    /* Arrival pacing is heuristic: delayed reliable packets can arrive in a burst. */
    constexpr int TILE_SUSPICIOUS = 14;   // @note per second, three seconds in a row
    constexpr int TILE_FAST_REPORT = 30;  // @note per second, two seconds in a row; review only
    constexpr int TILE_HARD_LIMIT = 40;   // @note requests beyond this in one second are ignored

    /* Reach in tiles. The client builds/punches only around its own avatar. */
    constexpr int REACH_REPORT = 8;       // @note from the server-known position (lag margin below this)
    constexpr int REACH_PROVEN = 13;      // @note from BOTH the server-known and the client-claimed position

    constexpr float PICKUP_REPORT = 6.0f;
    constexpr float PICKUP_PROVEN = 15.0f;

    constexpr float SPEED_REPORT = 1800.0f; // @note px/s between two movement packets (about 56 tiles per second)

    std::string_view hand(int id)
    {
        return id == 18 ? "punch" : id == 32 ? "wrench" : "place";
    }

    double tile_distance(const ::pos &tile, const ::pos &target)
    {
        // Claimed coordinates are untrusted floats; even finite values can exceed INT_MAX.
        return std::max(std::abs((double)tile.x - target.x), std::abs((double)tile.y - target.y));
    }
}

long long anticheat::now_ms()
{
    return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

bool anticheat::packet(ENetPeer &peer)
{
    ::peer *p = of(peer);
    if (!p) return true;
    auto &ac = p->ac;

    const long long second = now_ms() / 1000;
    if (second != ac.packet_second)
    {
        ac.flood_strikes = (second == ac.packet_second + 1 && ac.packets > FLOOD_SUSPICIOUS) ? ac.flood_strikes + 1 : 0;
        ac.packet_second = second;
        ac.packets = 0;
    }
    ++ac.packets;

    if (ac.packets > FLOOD_HARD_LIMIT)
    {
        if (ac.packets == FLOOD_HARD_LIMIT + 1)
        {
            security_violation(peer, "PACKET_FLOOD", std::format("more than {} packets received in one second", FLOOD_HARD_LIMIT), false);
            enet_peer_disconnect_later(&peer, 0);
        }
        return false;
    }
    /* Staff (ghost flying, quick commands) are not held to the sustained rate; the hard limit above still guards the server */
    if (p->role < MODERATOR && ac.flood_strikes >= 2 && ac.packets > FLOOD_SUSPICIOUS)
    {
        if (ac.packets == FLOOD_SUSPICIOUS + 1)
        {
            security_violation(peer, "PACKET_FLOOD", std::format("more than {} packets per second for three seconds", FLOOD_SUSPICIOUS), false);
            enet_peer_disconnect_later(&peer, 0);
        }
        return false;
    }
    return true;
}

bool anticheat::forged_packet_type(ENetPeer &peer, int type)
{
    /*
      Game packet types that only the server sends. A genuine client never
      produces them; receiving one means a modified client or a packet tool.
    */
    switch (type & 0xff)
    {
        case 0x01: // @note PACKET_CALL_FUNCTION (variant lists)
        case 0x04: // @note PACKET_SEND_MAP_DATA
        case 0x05: // @note PACKET_SEND_TILE_UPDATE_DATA
        case 0x06: // @note PACKET_SEND_TILE_UPDATE_DATA_MULTIPLE
        case 0x08: // @note PACKET_TILE_APPLY_DAMAGE
        case 0x09: // @note PACKET_SEND_INVENTORY_STATE
        case 0x0c: // @note PACKET_SEND_TILE_TREE_STATE
        case 0x0d: // @note PACKET_MODIFY_ITEM_INVENTORY
        case 0x0e: // @note PACKET_ITEM_CHANGE_OBJECT
        case 0x0f: // @note PACKET_SEND_LOCK
        case 0x10: // @note PACKET_SEND_ITEM_DATABASE_DATA
        case 0x11: // @note PACKET_SEND_PARTICLE_EFFECT
        case 0x13: // @note PACKET_ITEM_EFFECT
        case 0x14: // @note PACKET_SET_CHARACTER_STATE
            break;
        default:
            return false;
    }
    security_violation(peer, "FORGED_PACKET", std::format("client sent server-only game packet type {}", type & 0xff), true);
    return true;
}

void anticheat::dialog_sent(ENetPeer &peer, const std::string &dialog)
{
    ::peer *p = of(peer);
    if (!p) return;

    ::peer::anticheat_state::dialog shown{};
    for (const auto part : dialog | std::views::split('\n'))
    {
        std::string_view line{part.begin(), part.end()};
        if (!line.empty() && line.back() == '\r') line.remove_suffix(1);

        const auto field = [&line](int index) -> std::string
        {
            std::string_view rest = line;
            for (int i = 0; i < index; ++i)
            {
                const std::size_t bar = rest.find('|');
                if (bar == std::string_view::npos) return "";
                rest.remove_prefix(bar + 1);
            }
            return std::string{rest.substr(0, rest.find('|'))};
        };
        if (line.starts_with("end_dialog|")) shown.name = field(1);
        else if (line.starts_with("embed_data|")) shown.embeds.emplace_back(field(1), field(2));
    }
    if (shown.name.empty()) return; // @note informational dialog, nothing can be submitted

    p->ac.dialogs.push_back(std::move(shown));
    while (p->ac.dialogs.size() > DIALOG_MEMORY) p->ac.dialogs.pop_front();
}

bool anticheat::dialog_genuine(ENetPeer &peer, const std::string &name, const ::hPipe &fields)
{
    ::peer *p = of(peer);
    if (!p) return false;

    const ::peer::anticheat_state::dialog *latest = nullptr;
    for (auto it = p->ac.dialogs.rbegin(); it != p->ac.dialogs.rend(); ++it)
    {
        if (it->name != name) continue;
        if (!latest) latest = &*it;
        if (std::ranges::all_of(it->embeds, [&fields](const auto &e) { return fields[e.first] == e.second; })) return true;
    }

    if (!latest)
    {
        security_violation(peer, "FORGED_DIALOG", std::format("answered dialog '{}' that this client was never shown", name.substr(0, 40)), true);
        return false;
    }
    std::string change{};
    for (const auto &[key, value] : latest->embeds)
        if (fields[key] != value)
        {
            change = std::format("{}: shown '{}', returned '{}'", key.substr(0, 24), value.substr(0, 40), fields[key].substr(0, 40));
            break;
        }
    security_violation(peer, "DIALOG_TAMPERED", std::format("dialog '{}' came back with changed hidden data ({})", name.substr(0, 40), change), true);
    return false;
}

void anticheat::teleported(ENetPeer &peer)
{
    ::peer *p = of(peer);
    if (!p) return;
    p->ac.teleport_ms = now_ms();
    p->ac.move_ms = 0; // @note next movement packet starts a new baseline
}

void anticheat::item_left(::peer &p, short id)
{
    const long long moment = now_ms();
    p.ac.item_left_ms[id] = moment;
    if (p.ac.item_left_ms.size() > 512)
        std::erase_if(p.ac.item_left_ms, [moment](const auto &e) { return moment - e.second > DESYNC_MS; });
}

void anticheat::not_owned(ENetPeer &peer, short id, std::string_view action)
{
    ::peer *p = of(peer);
    if (!p || id == 0) return;
    if (const auto it = p->ac.item_left_ms.find(id); it != p->ac.item_left_ms.end() && now_ms() - it->second < DESYNC_MS) return;

    const ::item &item = id_to_item(id);
    security_violation(peer, "ITEM_NOT_OWNED", std::format("{} with item {} ({}) that is not in the backpack",
        action, id, item.raw_name.empty() ? "unknown" : item.raw_name), true);
}

bool anticheat::tile_rate(ENetPeer &peer)
{
    ::peer *p = of(peer);
    if (!p) return false;
    auto &ac = p->ac;

    const long long second = now_ms() / 1000;
    if (second != ac.tile_second)
    {
        const bool next = second == ac.tile_second + 1;
        ac.tile_fast    = (next && ac.tiles > TILE_FAST_REPORT) ? ac.tile_fast + 1   : 0;
        ac.tile_strikes = (next && ac.tiles > TILE_SUSPICIOUS) ? ac.tile_strikes + 1 : 0;
        if (ac.tile_fast >= 2)
            security_violation(peer, "PUNCH_SPEED", std::format("more than {} punch/place requests received per second for two seconds", TILE_FAST_REPORT), false);
        else if (ac.tile_strikes >= 3)
            security_violation(peer, "PUNCH_SPEED", std::format("more than {} punch/place requests per second for three seconds", TILE_SUSPICIOUS), false);
        ac.tile_second = second;
        ac.tiles = 0;
    }
    return ++ac.tiles <= TILE_HARD_LIMIT;
}

void anticheat::out_of_reach(ENetPeer &peer, const ::gamePacket &packet)
{
    ::peer *p = of(peer);
    if (!p) return;

    /* Thrown items have no reach limit in the official client: Paper Airplane, Rubber Band Airplane, Flying Disc. */
    if (packet.id == 3704 || packet.id == 4284 || packet.id == 6326) return;

    const ::pos server = p->pos.by_32(true);
    const double from_server = tile_distance(server, packet.punch);
    if (from_server < REACH_REPORT) return; // @note within the lag margin: refused quietly

    const bool claimed_valid = std::isfinite(packet.pos.x) && std::isfinite(packet.pos.y);
    const double from_claim = claimed_valid ? tile_distance(packet.pos.by_32(true), packet.punch) : from_server;
    const bool settled = now_ms() - p->ac.teleport_ms > TELEPORT_GRACE_MS;

    security_violation(peer, "REACH_HACK", std::format("{} at tile {:.0f},{:.0f} while standing at {:.0f},{:.0f} ({:.0f} tiles; client claimed {:.0f})",
        hand(packet.id), packet.punch.x, packet.punch.y, server.x, server.y, from_server, from_claim),
        settled && from_server >= REACH_PROVEN && from_claim >= REACH_PROVEN);
}

void anticheat::invalid_tile(ENetPeer &peer, const ::gamePacket &packet)
{
    security_violation(peer, "INVALID_TILE", std::format("{} at tile {:.0f},{:.0f} outside the world",
        hand(packet.id), packet.punch.x, packet.punch.y), false);
}

void anticheat::far_pickup(ENetPeer &peer, float tiles, float claimed_tiles)
{
    ::peer *p = of(peer);
    if (!p || !std::isfinite(tiles) || tiles < PICKUP_REPORT) return;
    const bool settled = now_ms() - p->ac.teleport_ms > TELEPORT_GRACE_MS;
    /*
      The official client sends a pickup only when its avatar touches the object
      and writes its own position into the packet. Movement packets are
      unreliable (at most 5 per second), so the server-known position can lag
      behind a genuine player; proof needs the claimed position to be far too.
    */
    const bool claimed_far = !std::isfinite(claimed_tiles) || claimed_tiles >= PICKUP_PROVEN;
    security_violation(peer, "ITEM_MAGNET", std::format("tried to collect an object {:.1f} tiles away (client claimed {:.1f})", tiles, claimed_tiles),
        settled && tiles >= PICKUP_PROVEN && claimed_far);
}

void anticheat::movement(ENetPeer &peer, ::world &world, const ::pos &at)
{
    ::peer *p = of(peer);
    if (!p) return;
    auto &ac = p->ac;
    const long long moment = now_ms();

    const bool baseline = ac.move_ms != 0 && ac.move_netid == p->netid && ac.move_world == world.name;
    if (baseline && p->role < MODERATOR && !(p->state & S_GHOST) && moment - ac.teleport_ms > TELEPORT_GRACE_MS)
    {
        const long long dt = moment - ac.move_ms;
        const float distance = std::hypot(at.x - ac.move_pos.x, at.y - ac.move_pos.y);

        /* Network jitter can bunch packets: only repeated, large jumps count. */
        if (dt >= 40 && dt <= 2000 && distance > 128.0f && distance / ((float)dt / 1000.0f) > SPEED_REPORT)
        {
            if (moment - ac.speed_since_ms > 10'000) { ac.speed_since_ms = moment; ac.speed_strikes = 0; }
            if (++ac.speed_strikes == 3)
                security_violation(peer, "SPEED_HACK", std::format("moved {:.0f} px in {} ms (third time in 10 s)", distance, dt), false);
        }

        /* Walking through walls: two samples in a row inside solid blocks, a tile apart. */
        const auto inside = [&](const ::pos &q) {
            return blocks_player(world, *p, (int)std::floor((q.x + 16.0f) / 32.0f), (int)std::floor((q.y + 16.0f) / 32.0f));
        };
        if (distance >= 32.0f && inside(at) && inside(ac.move_pos))
        {
            if (moment - ac.clip_since_ms > 10'000) { ac.clip_since_ms = moment; ac.clip_strikes = 0; }
            if (++ac.clip_strikes == 3)
                security_violation(peer, "NOCLIP", std::format("moved through solid blocks near tile {},{}", (int)(at.x / 32.0f), (int)(at.y / 32.0f)), false);
        }
    }
    ac.move_ms = moment;
    ac.move_pos = at;
    ac.move_netid = p->netid;
    ac.move_world = world.name;
}

void anticheat::client_integrity(ENetPeer &peer, int code)
{
    ::peer *p = of(peer);
    if (!p || !p->authenticated) return;
    /* One review entry per code and connection: the client repeats its reports. */
    if (p->ac.integrity_codes.size() >= 32 || !p->ac.integrity_codes.insert(code).second) return;
    security_violation(peer, "CLIENT_INTEGRITY", std::format("the game client reported its own integrity check (code {})", code), false);
}

void anticheat::add_slots(totals &t, const std::vector<::slot> &slots)
{
    for (const ::slot &s : slots) t[s.id] += s.count;
}

void anticheat::add_objects(totals &t, const std::vector<::object> &objects)
{
    for (const ::object &o : objects) t[(short)o.id] += o.count;
}

bool anticheat::conserved(ENetPeer &peer, std::string_view transfer, const totals &before, const totals &after)
{
    std::string changes{};
    int shown = 0;
    auto compare = [&](short id) {
        const auto b = before.find(id), a = after.find(id);
        const long long was = b == before.end() ? 0 : b->second, now = a == after.end() ? 0 : a->second;
        if (was == now) return;
        if (shown++ < 4) changes += std::format("{}{} {}->{}", changes.empty() ? "" : ", ", id, was, now);
    };
    for (const auto &[id, _] : before) compare(id);
    for (const auto &[id, _] : after) if (!before.contains(id)) compare(id);
    if (shown == 0) return true;

    security_alert(peer, "DUPLICATION_GUARD", std::format("{} would change item totals ({}); the transfer was refused", transfer, changes));
    return false;
}
