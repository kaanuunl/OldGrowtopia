#include "pch.hpp"
#include <unordered_map>
#include "tools/social.hpp"
#include "action/dialog_return/area_lock.hpp" // @note growid_of()
#include "heart_monitor.hpp"

namespace
{
    std::unordered_map<std::string, std::unordered_map<int, int>> owners{}; // @note world -> tile -> owner uid

    std::unordered_map<int, int> &owners_of(const std::string &world)
    {
        if (auto it = owners.find(world); it != owners.end()) return it->second;
        auto &m = owners[world];
        for (const auto &row : social::query(std::format("SELECT idx, uid FROM world_heart_monitor WHERE world = '{}'", social::esc(world))))
            if (row.size() >= 2) m[std::atoi(row[0].c_str())] = std::atoi(row[1].c_str());
        return m;
    }

    bool online(int uid)
    {
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
            const ::peer *other = static_cast<::peer*>(p.data);
            if (other->authenticated && other->user_id == uid) return true;
        }
        return false;
    }

    /* The OPEN flag follows the owner; everyone in the world sees the change */
    void beat(::world &world, int index, bool on)
    {
        ::block &b = world.blocks[index];
        const u_char before = b.state[2];
        if (on) b.state[2] |= S_TOGGLE; else b.state[2] &= ~S_TOGGLE;
        if (b.state[2] == before) return;
        const ::pos at{ index % 100, index / 100 };
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            ENetEvent e{ .peer = &p };
            send_tile_update(e, ::gamePacket{ .id = b.fg, .punch = at }, b, world);
        });
    }
}

void heart_monitor_placed(::world &world, int index, const ::peer &owner)
{
    owners_of(world.name)[index] = owner.user_id;
    social::exec(std::format("INSERT INTO world_heart_monitor (world, idx, uid) VALUES ('{0}', {1}, {2}) ON DUPLICATE KEY UPDATE uid = {2}",
        social::esc(world.name), index, owner.user_id));
    world.blocks[index].state[2] |= S_TOGGLE; // @note the placer is online
}

void heart_monitor_removed(const ::world &world, int index)
{
    owners_of(world.name).erase(index);
    social::exec(std::format("DELETE FROM world_heart_monitor WHERE world = '{}' AND idx = {}", social::esc(world.name), index));
}

void write_heart_monitor(::blob &blob, const ::world &world, int index)
{
    auto &m = owners_of(world.name);
    const auto it = m.find(index);
    const int uid = it == m.end() ? 0 : it->second;
    blob.u32((u_int)uid);
    const std::string name = uid ? growid_of(uid) : std::string{};
    blob.i16((short)name.size());
    for (char c : name) blob.u8((u_char)c);
}

void heart_monitor_sync(::world &world)
{
    for (const auto &[index, uid] : owners_of(world.name))
    {
        if (index < 0 || index >= (int)world.blocks.size() || id_to_item(world.blocks[index].fg).type != type::HEART_MONITOR) continue;
        if (online(uid)) world.blocks[index].state[2] |= S_TOGGLE; else world.blocks[index].state[2] &= ~S_TOGGLE;
    }
}

void heart_monitors_owner(int uid, bool on)
{
    for (const auto &row : social::query(std::format("SELECT world, idx FROM world_heart_monitor WHERE uid = {}", uid)))
    {
        if (row.size() < 2) continue;
        auto w = std::ranges::find(worlds, row[0], &::world::name);
        if (w == worlds.end()) continue; // @note not loaded: its flag is set when someone opens it (heart_monitor_sync)
        const int index = std::atoi(row[1].c_str());
        if (index >= 0 && index < (int)w->blocks.size() && id_to_item(w->blocks[index].fg).type == type::HEART_MONITOR) beat(*w, index, on);
    }
}
