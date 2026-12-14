#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "access_offer.hpp"

#include <deque>

#include "tools/site_role.hpp"
#include "area_lock.hpp"

/*
  AREA LOCKS - Small Lock (10 tiles), Big Lock (48), Huge Lock (200),
  Builder's Lock (200). Rules in Growtopia:

    - the lock covers the nearest N tiles, starting from its own tile and
      spreading to adjacent tiles (4 directions); another lock's tile, locks,
      the main door and bedrock are skipped. With "Ignore empty air" on, empty
      tiles are neither counted nor spread through (only the structure itself
      gets locked)
    - the owner grants/revokes access (checkboxes in the list: unchecked ones
      are removed) and can open the area to everyone; someone with access can
      say "Remove My Access" with the wrench
    - when a Builder's Lock is open to everyone it allows only one action:
      placing if "Only Allow Building!" is checked, breaking otherwise. Those
      with access do both; if "Admins Are Limited" is checked they obey the
      restriction too. The owner can always do both
    - only the owner breaks the lock; others cannot place locks in a locked area

  The public setting reaches the client in the PUBLIC (0x80) flag of the lock
  tile, the access list in the lock's extra data; the client draws the keyhole
  and the placement preview in the area from these.
*/

std::string growid_of(int uid)
{
    for (ENetPeer &p : std::span(host->peers, host->peerCount))
    {
        if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
        const ::peer *other = static_cast<::peer*>(p.data);
        if (other->user_id == uid) return other->growid;
    }
    std::string out = std::format("#{}", uid);
    if (mysql_query(db, std::format("SELECT growid FROM peer WHERE uid = {} LIMIT 1", uid).c_str())) return out;
    if (MYSQL_RES *result = mysql_store_result(db))
    {
        if (MYSQL_ROW row = mysql_fetch_row(result); row && row[0]) out = row[0];
        mysql_free_result(result);
    }
    return out;
}

std::string owner_label(int uid)
{
    /* Staff as their name tags show them (Growtopia: "@Name's World Lock" in the role colour); a player in white */
    const auto label = [](const std::string &growid, int role) {
        return role >= ::MODERATOR ? colored_name(growid, (::role)std::min(role, (int)::FOUNDER)) : std::format("`w{}``", growid);
    };
    for (ENetPeer &p : std::span(host->peers, host->peerCount))
    {
        if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
        const ::peer *other = static_cast<::peer*>(p.data);
        if (other->user_id == uid) return label(other->growid, other->role);
    }
    std::string out = std::format("`w#{}``", uid);
    if (mysql_query(db, std::format("SELECT growid, role FROM peer WHERE uid = {} LIMIT 1", uid).c_str())) return out;
    if (MYSQL_RES *result = mysql_store_result(db))
    {
        if (MYSQL_ROW row = mysql_fetch_row(result); row && row[0]) out = label(row[0], row[1] ? atoi(row[1]) : 0);
        mysql_free_result(result);
    }
    return out;
}

namespace
{
    constexpr short BUILDERS_LOCK = 4994;

    /* Tiles the lock does not cover: main door, bedrock, locks. */
    bool skipped_by_lock(const ::block &b)
    {
        if (b.fg == 6/*main door*/ || b.fg == 8/*bedrock*/) return true;
        if (b.fg == 0) return false;
        const ::item &it = id_to_item(b.fg);
        return it.type == type::LOCK || it.type == type::MAIN_DOOR || it.type == type::STRONG;
    }

    /* Re-sends the lock's tile (public flag, access list) to everyone in the world. */
    void refresh_lock_tile(ENetEvent &event, ::world &world, const ::area_lock &lock)
    {
        ::block &b = world.blocks[cord(lock.pos.x, lock.pos.y)];
        if (lock.is_public) b.state[2] |= S_PUBLIC;
        else b.state[2] &= ~S_PUBLIC;
        send_tile_update(event, ::gamePacket{.id = b.fg, .punch = lock.pos}, b, world);
    }

    void world_console(const ::world &world, const std::string &text)
    {
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, text); });
    }

    const std::string &lock_name(const ::world &world, const ::area_lock &lock)
    {
        return id_to_item(world.blocks[cord(lock.pos.x, lock.pos.y)].fg).raw_name;
    }
}

/*
  Tiles covered by the lock: the lock's own tile + the nearest `limit` adjacent
  tiles (4-direction spreading). Another area lock's tile and the
  `skipped_by_lock` tiles are skipped; with "Ignore empty air" on, empty tiles
  are skipped too and are not spread through.
*/
static std::vector<u_short> compute_tiles(::world &world, const ::pos &at, int limit, bool ignore_air)
{
    const int x0 = (int)at.x, y0 = (int)at.y;
    const u_short self = (u_short)cord(x0, y0);
    std::vector<u_short> tiles{ self };
    std::vector<bool> seen(cord(0, 60), false);
    std::deque<std::pair<int, int>> queue{ {x0, y0} };
    seen[self] = true;

    while (!queue.empty() && (int)tiles.size() <= limit)
    {
        const auto [x, y] = queue.front();
        queue.pop_front();

        for (const auto [dx, dy] : { std::pair{0, -1}, std::pair{-1, 0}, std::pair{0, 1}, std::pair{1, 0} })
        {
            const int nx = x + dx, ny = y + dy;
            if (!in_world(nx, ny) || seen[cord(nx, ny)]) continue;
            seen[cord(nx, ny)] = true;

            const ::block &b = world.blocks[cord(nx, ny)];
            const ::area_lock *other = area_lock_at(world, nx, ny);
            if ((other && other->pos != at) || skipped_by_lock(b)) continue;
            if (ignore_air && b.fg == 0 && b.bg == 0) continue;
            if ((int)tiles.size() > limit) break;

            tiles.push_back((u_short)cord(nx, ny));
            queue.emplace_back(nx, ny);
        }
    }
    return tiles;
}

void place_area_lock(::world &world, const ::peer &p, short lock_id, const ::pos &at)
{
    if (area_lock_at(world, (int)at.x, (int)at.y)) throw std::runtime_error("That area is already locked.");
    ::area_lock lock{ .pos = at, .owner = p.user_id };
    lock.tiles = compute_tiles(world, at, area_lock_size(lock_id), false);
    world.area_locks.push_back(std::move(lock));
}

void show_area_lock(ENetEvent& event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto it = std::ranges::find(world.area_locks, at, &::area_lock::pos);
    if (it == world.area_locks.end()) return;
    const ::block &block = world.blocks[cord(at.x, at.y)];
    const ::item &lock = id_to_item(block.fg);

    if (it->owner != pPeer->user_id && pPeer->role < ::MODERATOR)
    {
        /* Someone with access: can give up their own access (Growtopia's "Remove My Access") */
        if (std::ranges::find(it->access, pPeer->user_id) != it->access.end())
        {
            send_varlist(event.peer, { "OnDialogRequest", std::format(
                "set_default_color|`o\n"
                "add_label_with_icon|big|`wEdit {}``|left|{}|\n"
                "embed_data|tilex|{}\n"
                "embed_data|tiley|{}\n"
                "add_label|small|This lock is owned by `w{}``, but I have access on it.|left\n"
                "end_dialog|revoke_lock_access|Cancel|Remove My Access|\n",
                lock.raw_name, block.fg, (int)at.x, (int)at.y, growid_of(it->owner)) });
            return;
        }
        send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "I'm `4unable`` to pick the lock.", 0u, 1u });
        return;
    }

    std::string rows{};
    for (int uid : it->access)
        rows += std::format("add_checkbox|access_{}|`w{}``|1\n", uid, growid_of(uid));
    if (rows.empty()) rows = "add_label|small|Currently, you're the only one with access.``|left\n";

    const bool builders = block.fg == BUILDERS_LOCK;
    std::string builders_rows{};
    if (builders)
        builders_rows = std::format(
            "add_spacer|small|\n"
            "add_smalltext|This lock allows Building or Breaking.|left|\n"
            "add_smalltext|(ONLY if \"Allow anyone to Build or Break\" is checked above)!|left|\n"
            "add_spacer|small|\n"
            "add_smalltext|Leaving this box unchecked only allows Breaking.|left|\n"
            "add_checkbox|checkbox_buildonly|Only Allow Building!|{}\n"
            "add_smalltext|People with lock access can both build and break unless you check below. The lock owner can always build and break.|left|\n"
            "add_checkbox|checkbox_admins|Admins Are Limited|{}\n",
            it->build_only ? 1 : 0, it->admins_limited ? 1 : 0);

    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`wEdit {}``|left|{}|\n"
        "add_label|small|`wAccess list:``|left\n"
        "embed_data|tilex|{}\n"
        "embed_data|tiley|{}\n"
        "add_spacer|small|\n"
        "{}"
        "add_spacer|small|\n"
        "add_player_picker|playerNetID|`wAdd``|\n"
        "add_checkbox|checkbox_public|{}|{}\n"
        "add_checkbox|checkbox_ignore|Ignore empty air|{}\n"
        "add_button|recalcLock|`wRe-apply lock``|noflags|0|0|\n"
        "{}"
        "end_dialog|area_lock_edit|Cancel|OK|\n",
        lock.raw_name, block.fg, (int)at.x, (int)at.y, rows,
        builders ? "Allow anyone to Build or Break" : "Allow anyone to Build and Break", it->is_public ? 1 : 0,
        it->ignore_air ? 1 : 0, builders_rows) });
}

void area_lock_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    const ::pos at{x, y};
    auto it = std::ranges::find(world->area_locks, at, &::area_lock::pos);
    if (it == world->area_locks.end()) return;
    if (it->owner != pPeer->user_id && pPeer->role < ::MODERATOR) return;

    const bool builders = world->blocks[cord(x, y)].fg == BUILDERS_LOCK;
    const std::string &name = lock_name(*world, *it);

    /* Settings */
    it->is_public = atoi(hPipe["checkbox_public"].c_str()) != 0;
    if (builders)
    {
        it->build_only = atoi(hPipe["checkbox_buildonly"].c_str()) != 0;
        it->admins_limited = atoi(hPipe["checkbox_admins"].c_str()) != 0;
    }

    /* Accesses unchecked in the list are removed */
    for (int uid : std::vector<int>(it->access))
        if (hPipe[std::format("access_{}", uid)] == "0")
        {
            std::erase(it->access, uid);
            world_console(*world, std::format("`w{}`` was removed from a {}.", growid_of(uid), name));
            /* Growtopia tells the removed player who did it */
            peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
                const ::peer *removed = static_cast<::peer*>(p.data);
                if (removed->user_id != uid) return;
                send_varlist(&p, { "OnTalkBubble", removed->netid,
                    std::format("{}`w has `4removed`w your access from a lock on world `w{}`w.", pPeer->display_growid, world->name), 0u, 1u });
                send_varlist(&p, { "OnPlayPositioned", "audio/dialog_cancel.wav" }, removed->netid);
            });
        }

    /* Add player */
    if (const std::string picked = hPipe["playerNetID"]; !picked.empty())
    {
        const int netid = atoi(picked.c_str());
        ENetPeer *target_peer = nullptr;
        peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            if (static_cast<::peer*>(p.data)->netid == netid) target_peer = &p;
        });
        /* Growtopia: access is offered, the player accepts from their own wrench menu (access_offer.cpp) */
        if (!target_peer)
            send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "Oops, it looks like that player has already left the world.", 0u, 1u });
        else offer_lock_access(event, *target_peer, *world, at);
    }

    /* Re-apply lock or "Ignore empty air" changed: tiles are recomputed */
    const bool ignore = atoi(hPipe["checkbox_ignore"].c_str()) != 0;
    if (hPipe["buttonClicked"] == "recalcLock" || ignore != it->ignore_air)
    {
        it->ignore_air = ignore;
        const std::vector<u_short> before = it->tiles;
        it->tiles.clear(); // @note so it does not count its own tiles as "someone else's"
        it->tiles = compute_tiles(*world, at, area_lock_size(world->blocks[cord(x, y)].fg), ignore);
        for (u_short index : before)
            if (std::ranges::find(it->tiles, index) == it->tiles.end())
            {
                ::block &b = world->blocks[index];
                send_tile_update(event, ::gamePacket{.id = b.fg, .punch = ::pos{index % 100, index / 100}}, b, *world);
            }
        send_area_lock(event, *world, at);
        peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            send_varlist(&p, { "OnPlayPositioned", "audio/use_lock.wav" }, pPeer->netid);
        });
    }

    refresh_lock_tile(event, *world, *it);
    world->save();
}

void revoke_lock_access(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    auto it = std::ranges::find(world->area_locks, ::pos{x, y}, &::area_lock::pos);
    if (it == world->area_locks.end()) return;
    if (std::ranges::find(it->access, pPeer->user_id) == it->access.end()) return;

    std::erase(it->access, pPeer->user_id);
    world_console(*world, std::format("`w{}`` removed their access from a {}.", pPeer->growid, lock_name(*world, *it)));
    refresh_lock_tile(event, *world, *it);
    world->save();
}

std::string lock_punch_status(const ::world &world, const ::area_lock *area, const ::peer &p, const std::string &lock_name)
{
    const int owner = area ? area->owner : world.owner;
    const bool access = area ? std::ranges::find(area->access, p.user_id) != area->access.end()
                             : std::ranges::find(world.access, p.user_id) != world.access.end();
    const bool open = area ? area->is_public : world.is_public;
    const char *status = access ? (area ? "Access Granted" : "`2Access Granted``") : open ? "Open To Public" : "`4No Access``";
    return std::format("{}'s `o{}``. ({})", owner_label(owner), lock_name, status);
}
