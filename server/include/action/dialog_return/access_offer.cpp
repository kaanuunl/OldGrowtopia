#include "pch.hpp"
#include "tools/site_role.hpp"
#include "onVariant/NameChanged.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "area_lock.hpp"

#include "access_offer.hpp"

/*
  LOCK ACCESS OFFERS.

  Access used to be granted the moment the owner picked a player; in Growtopia
  access is offered and the player accepts or rejects it from their own wrench
  menu (by wrenching themselves). The offer is kept in memory
  (peer::access_offers); it is dropped when the player leaves the world or
  answers. On acceptance it is checked again whether the lock is still in the
  same place with the same owner and whether the list is full.
*/

namespace
{
    ::world *current_world(const ::peer &p)
    {
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it != worlds.end() ? &*it : nullptr;
    }

    ENetPeer *online_peer_by_uid(int uid)
    {
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
            if (static_cast<::peer*>(p.data)->user_id == uid) return &p;
        }
        return nullptr;
    }

    void bubble(ENetPeer *p, const std::string &text)
    {
        if (!p || !p->data) return;
        send_varlist(p, { "OnTalkBubble", static_cast<::peer*>(p->data)->netid, text, 0u, 1u });
    }

    /* The record on the lock's tile: nullptr + world_lock=true for the world lock. */
    struct lock_ref
    {
        bool found{false};
        bool world_lock{false};
        ::area_lock *area{nullptr};
        int owner{};
    };

    lock_ref lock_at(::world &world, const ::pos &at)
    {
        lock_ref out{};
        if (!in_world((int)at.x, (int)at.y)) return out;
        const short fg = world.blocks[cord(at.x, at.y)].fg;
        if (fg == 0 || id_to_item(fg).type != type::LOCK) return out;
        if (is_tile_lock(fg))
        {
            auto it = std::ranges::find(world.area_locks, at, &::area_lock::pos);
            if (it == world.area_locks.end()) return out;
            out = { true, false, &*it, it->owner };
            return out;
        }
        if (!world.owner) return out;
        out = { true, true, nullptr, world.owner };
        return out;
    }

    bool has_access(const ::world &world, const lock_ref &lock, int uid)
    {
        if (lock.world_lock) return std::ranges::find(world.access, uid) != world.access.end();
        return lock.area && std::ranges::find(lock.area->access, uid) != lock.area->access.end();
    }

    void refresh_name(ENetPeer &p, ::world &world)
    {
        ::peer *other = static_cast<::peer*>(p.data);
        other->display_growid = display_name_in(*other, &world);
        ENetEvent fake{ .peer = &p };
        on::NameChanged(fake);
    }
}

void offer_lock_access(ENetEvent &event, ENetPeer &target, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::peer *other = static_cast<::peer*>(target.data);
    const lock_ref lock = lock_at(world, at);
    if (!lock.found || !other) return;

    const std::string &lock_name = id_to_item(world.blocks[cord(at.x, at.y)].fg).raw_name;

    if (other->user_id == lock.owner) return bubble(event.peer, "I already have access!");
    if (has_access(world, lock, other->user_id))
        return bubble(event.peer, std::format("`w{}`` already has access to the lock.", other->growid));
    const bool full = lock.world_lock
        ? std::ranges::find(world.access, 0) == world.access.end()
        : lock.area->access.size() >= 20;
    if (full) return bubble(event.peer, "`4This lock's access list is full`` (20 players).");
    /* Growtopia: one offer every 5 seconds */
    const long long now_ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
    if (pPeer->role < MODERATOR && pPeer->access_offer_ms != 0 && now_ms - pPeer->access_offer_ms < 5000) // @note staff are never rate limited
        return bubble(event.peer, "`4You need to wait a little bit before accessing someone else.``");
    pPeer->access_offer_ms = now_ms;

    /* A second offer for the same lock replaces the earlier one */
    std::erase_if(other->access_offers, [&](const ::peer::access_offer &o) { return o.world == world.name && o.lock == at; });
    other->access_offers.push_back({ .world = world.name, .lock = at, .owner = lock.owner,
                                     .lock_id = world.blocks[cord(at.x, at.y)].fg });

    bubble(event.peer, std::format("Offered {}`w access to lock.", other->display_growid.empty() ? other->growid : other->display_growid));
    on::ConsoleMessage(&target, std::format("`w{}`` wants to add you to a `w{}``. Wrench yourself to accept.", pPeer->growid, lock_name));
    send_varlist(&target, { "OnTalkBubble", other->netid,
        std::format("`w{}`` wants to add you to a `w{}``. Wrench yourself to accept.", pPeer->growid, lock_name), 0u, 1u });
    send_varlist(&target, { "OnPlayPositioned", "audio/secret.wav" }, other->netid);
}

std::string access_offer_rows(const ::peer &p)
{
    /* Only the latest offer in the world they are in (Growtopia has a single pair of buttons) */
    auto it = std::ranges::find_if(p.access_offers.rbegin(), p.access_offers.rend(),
        [&](const ::peer::access_offer &o) { return o.world == p.recent_worlds.back(); });
    if (it == p.access_offers.rend()) return {};
    return std::format(
        "add_spacer|small|\n"
        "add_label_with_icon|small|`w{}`` offered you access to a `w{}``.|left|{}|\n"
        "add_button|acceptlock|`2Accept Access on {}``|noflags|0|0|\n"
        "add_button|rejectlock|`4Reject Access``|noflags|0|0|\n",
        growid_of(it->owner), id_to_item(it->lock_id).raw_name, it->lock_id, id_to_item(it->lock_id).raw_name);
}

namespace
{
    /* Removes the latest offer in this world from the list. */
    bool take_offer(::peer &p, ::peer::access_offer &out)
    {
        for (auto it = p.access_offers.rbegin(); it != p.access_offers.rend(); ++it)
        {
            if (it->world != p.recent_worlds.back()) continue;
            out = *it;
            p.access_offers.erase(std::next(it).base());
            return true;
        }
        return false;
    }
}

void accept_lock_access(ENetEvent &event)
{
    /*
      Growtopia asks first: "Accept Access To World", warning that an admin
      answers for what the world's owners and admins do. Access used to be
      granted on the first button press.
    */
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto it = std::ranges::find_if(pPeer->access_offers.rbegin(), pPeer->access_offers.rend(),
        [&](const ::peer::access_offer &o) { return o.world == pPeer->recent_worlds.back(); });
    if (it == pPeer->access_offers.rend()) return;
    const std::string &lock_name = id_to_item(it->lock_id).raw_name;
    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`wAccept Access To World``|left|{}|\n"
        "embed_data|tilex|{}\n"
        "embed_data|tiley|{}\n"
        "add_spacer|small|\n"
        "add_smalltext|When you have access to a world, you are responsible for anything the world's owners or other admins do.|left|\n"
        "add_smalltext|Don't accept access to a world unless it is from people you trust.|left|\n"
        "add_smalltext|You can remove your access later by either wrenching the lock, or typing `2/unaccess`` to remove yourself from all locks in the world.|left|\n"
        "add_spacer|small|\n"
        "add_smalltext|Are you sure you want to be added to this {}?|left|\n"
        "end_dialog|acceptaccess|No|Yes|\n",
        it->lock_id, (int)it->lock.x, (int)it->lock.y, lock_name) });
}

void accept_access_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::world *world = current_world(*pPeer);
    if (!world) return;
    const ::pos at{ atoi(hPipe["tilex"].c_str()), atoi(hPipe["tiley"].c_str()) };

    /* The offer for exactly this lock */
    auto found = std::ranges::find_if(pPeer->access_offers, [&](const ::peer::access_offer &o) { return o.world == world->name && o.lock == at; });
    if (found == pPeer->access_offers.end()) return;
    const ::peer::access_offer offer = *found;
    pPeer->access_offers.erase(found);

    const lock_ref lock = lock_at(*world, offer.lock);
    const std::string &lock_name = id_to_item(offer.lock_id).raw_name;
    if (!online_peer_by_uid(offer.owner)) return bubble(event.peer, "The lock owner has left!");
    if (!lock.found || lock.owner != offer.owner || world->blocks[cord(offer.lock.x, offer.lock.y)].fg != offer.lock_id)
        return bubble(event.peer, "Sorry, the lock is gone!");
    if (has_access(*world, lock, pPeer->user_id))
        return bubble(event.peer, "I already have access!");

    if (lock.world_lock)
    {
        auto free = std::ranges::find(world->access, 0);
        if (free == world->access.end()) return bubble(event.peer, "Sorry, that lock has the maximum players on it already!");
        *free = pPeer->user_id;
    }
    else
    {
        if (lock.area->access.size() >= 20) return bubble(event.peer, "Sorry, that lock has the maximum players on it already!");
        lock.area->access.push_back(pPeer->user_id);
    }

    world->save();
    /* The lock tile (keyhole) and the player's name colour, to everyone */
    ::block &b = world->blocks[cord(offer.lock.x, offer.lock.y)];
    send_tile_update(event, ::gamePacket{ .id = b.fg, .punch = offer.lock }, b, *world);
    if (lock.world_lock) refresh_name(*event.peer, *world);

    /* Growtopia's line for the whole world, and the secret sound for the new admin */
    const std::string msg = std::format("`w{}```o was given access to a {}```o.", pPeer->growid, lock_name);
    peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, msg); });
    send_varlist(event.peer, { "OnPlayPositioned", "audio/secret.wav" }, pPeer->netid);
}

void reject_lock_access(ENetEvent &event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::peer::access_offer offer{};
    if (!take_offer(*pPeer, offer)) return;

    const std::string &lock_name = id_to_item(offer.lock_id).raw_name;
    bubble(event.peer, std::format("You rejected `w{}``'s access offer.", growid_of(offer.owner)));
    if (ENetPeer *owner = online_peer_by_uid(offer.owner))
        on::ConsoleMessage(owner, std::format("`w{}`` rejected your access offer for the {}.", pPeer->growid, lock_name));
}

void drop_access_offers(::peer &p)
{
    p.access_offers.clear();
}
