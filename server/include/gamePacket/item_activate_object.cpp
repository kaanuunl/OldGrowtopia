#include "pch.hpp"
#include "action/security_camera.hpp"
#include <chrono>
#include "tools/anticheat.hpp"
#include "action/join_request.hpp"
#include "action/quit_to_exit.hpp"
#include "onVariant/SetBux.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/life_goals.hpp"

#include "action/maladies.hpp"
#include "item_activate_object.hpp"

/*
  PICKING UP ITEMS FROM THE GROUND.

  The previous version had three problems:
    - a non-existent object ID read the `end()` iterator: a single packet
      crashed the server
    - distance was not checked: an item at the far end of the world (dropped
      by someone else) could be picked up remotely
    - when the backpack was full, the remaining count was added as a NEW
      object but the old one also stayed in the list (it could be picked up
      again: duplication); moreover the insertion reallocated the vector and
      invalidated the iterator
*/
void item_activate_object(ENetEvent& event, ::gamePacket gamePacket) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end() || !pPeer->netid) return;

    auto found = std::ranges::find(world->objects, (u_int)gamePacket.id, &::object::uid);
    if (found == world->objects.end())
    {
        /*
          The client numbers dropped items itself (++ on every "dropped" packet,
          verified in the official client). A number we don't have means its
          list drifted from ours: what it shows can't be picked up and later
          updates land on the wrong items. Loading the world again puts both
          lists back in step; the player stays where they stand (at most once
          every 15 seconds).
        */
        std::printf("[pickup] %s: no object %d in %s (last uid %u, %zu on the floor) - reloading their world\n", pPeer->growid.c_str(), gamePacket.id,
                    world->name.c_str(), world->last_object_uid, world->objects.size());
        const long long ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
        if (ms - pPeer->objects_resync_ms < 15000) return;
        pPeer->objects_resync_ms = ms;
        const ::pos at = pPeer->pos;
        const std::string name = world->name;
        ENetEvent fake{ .peer = event.peer };
        action::quit_to_exit(fake, "", true);
        action::join_request(fake, "", name);
        if (pPeer->netid != 0)
        {
            pPeer->pos = at;
            send_varlist(event.peer, { "OnSetPos", CL_Vec2f{ at.x, at.y } }, pPeer->netid);
        }
        return;
    }

    /*
      PICKUP DISTANCE AND WALLS.

      The client picks an item up when the character touches it. The server
      used to check only a 3.5 tile distance: an item on the other side of a
      wall (in a locked vault) or dropped INSIDE a block could be taken from a
      distance. Now:
        - the distance between the centre of the character and the centre of
          the item is at most 2.5 tiles (including a margin for the latency of
          the movement packet)
        - if the item is inside a solid tile (a block, an entrance door the
          player has no access to) it cannot be taken - the block has to be
          broken
        - if there is a solid tile between the character and the item it
          cannot be taken
        - if the character itself is inside a solid tile it cannot be taken
          (wall-clipping cheat)
      Staff (who can roam in ghost mode) are exempt.
    */
    if (pPeer->role < MODERATOR)
    {
        const float px = pPeer->pos.x + 16.0f, py = pPeer->pos.y + 16.0f; // @note centre of the character
        const float ox = found->pos.x + 8.0f,  oy = found->pos.y + 8.0f;  // @note centre of the item (16x16)
        constexpr float REACH = 32.0f * 2.5f;
        if (std::abs(ox - px) > REACH || std::abs(oy - py) > REACH)
        {
            /* The client writes its own avatar position into the pickup packet (verified in the official client). */
            const float cx = gamePacket.pos.x + 16.0f, cy = gamePacket.pos.y + 16.0f;
            const float claimed = (std::isfinite(cx) && std::isfinite(cy)) ? std::max(std::abs(ox - cx), std::abs(oy - cy)) / 32.0f : NAN;
            anticheat::far_pickup(*event.peer, std::max(std::abs(ox - px), std::abs(oy - py)) / 32.0f, claimed);
            return;
        }

        auto solid_at = [&](float x, float y) {
            return blocks_player(*world, *pPeer, (int)std::floor(x / 32.0f), (int)std::floor(y / 32.0f));
        };
        if (solid_at(ox, oy) || solid_at(px, py)) return;
        /* From the centre and the edges of the character to the item: at least one line must not touch a wall (corner margin) */
        auto clear_line = [&](float sx, float sy) {
            if (solid_at(sx, sy)) return false;
            const int steps = (int)std::ceil(std::max(std::abs(ox - sx), std::abs(oy - sy)) / 6.0f);
            for (int i = 1; i < steps; ++i)
            {
                const float t = (float)i / (float)steps;
                if (solid_at(sx + (ox - sx) * t, sy + (oy - sy) * t)) return false;
            }
            return true;
        };
        if (!clear_line(px, py) && !clear_line(px - 9.0f, py) && !clear_line(px + 9.0f, py) &&
            !clear_line(px, py - 12.0f) && !clear_line(px, py + 12.0f)) return;
    }

    const ::object picked = *found;
    const auto before_slots = pPeer->slots;
    const int before_gems = pPeer->gems;
    int left = 0;
    int cut = 0; // @note gems lost to Gem Cuts (they vanish on purpose: the duplication guard counts them)
    if (picked.id != 112)
        left = pPeer->emplace({picked.id, picked.count});
    else {
        const int room = std::numeric_limits<int>::max() - std::max(0, pPeer->gems);
        left = std::max(0, (int)picked.count - room);
        const int taken = picked.count - left;
        if (has_mod(*pPeer, mod_kind::MALADY_GEM_CUTS)) cut = taken - taken / 2; // @note Gem Cuts: "Gems picked up are cut in half"
        pPeer->gems += taken - cut;
    }
    const int collected = picked.count - left;
    if (!collected) { pPeer->slots = before_slots; pPeer->gems = before_gems; backpack_full(event, picked.id, {}, 3000); return; }
    // Keep the same object UID for a partial pickup.
    const auto before_objects = world->objects;
    if (left) found->count = (short)left;
    else world->objects.erase(found);

    /* Duplication guard: the backpack gained exactly what left the floor. */
    {
        anticheat::totals was{}, now{};
        anticheat::add_slots(was, before_slots);   anticheat::add_objects(was, before_objects); was[112] += before_gems;
        anticheat::add_slots(now, pPeer->slots);   anticheat::add_objects(now, world->objects); now[112] += pPeer->gems + cut;
        if (!anticheat::conserved(*event.peer, "pickup", was, now))
        {
            pPeer->slots = before_slots; pPeer->gems = before_gems; world->objects = before_objects;
            return;
        }
    }
    bool saved = false;
    { db_transaction tx; if (tx) { pPeer->persist(); world->save_objects(); saved = tx.commit(); } } // @note the items only: the whole world held everyone's packets (world.cpp)
    if (!saved) {
        pPeer->slots = before_slots; pPeer->gems = before_gems; world->objects = before_objects;
        send_varlist(event.peer, {"OnTextOverlay", "The pickup could not be saved. Please try again."});
        return;
    }
    if (picked.id != 112) cctv_record(*world, *pPeer, cctv_event::TAKE, picked.id, collected); // @note Security Camera (action/security_camera.cpp)
    if (left) backpack_full(event, picked.id, {}, 3000); // @note only part of the stack fitted
    if (left) item_change_object(event, ::gamePacket{
        .netid = -3, .uid = (int)picked.uid, .count = (float)left, .id = picked.id, .pos = picked.pos
    });
    else remove_object(event, picked.uid);
    if (picked.id == 112)
    {
        maybe_catch_malady(*event.peer, malady::GEM_CUTS, 3000); // @note caught by picking up gems
        on::SetBux(event);
        life::gems_picked(event, collected); // @note Gem Bonus (5% Awesomeness)
    }
    else {
        send_inventory_state(event);
        const auto &item = id_to_item(picked.id);
        on::ConsoleMessage(event.peer, item.rarity >= 999 ?
            std::format("Collected `w{} {}``.", collected, item.raw_name) :
            std::format("Collected `w{} {}``. Rarity: `w{}``", collected, item.raw_name, item.rarity));
    }
}
