#include "pch.hpp"
#include "action/security_camera.hpp"
#include "action/special_worlds.hpp"
#include "tools/anticheat.hpp"
#include "tools/random.hpp"
#include "onVariant/SetClothing.hpp"

#include "drop_item.hpp"

void drop_item(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end() || pPeer->netid == 0) return;
    if (pPeer->role < MODERATOR && world_toggled(*world, 4758)) return; // @note Mini-Mod

    const short itemID = atoi(hPipe["itemID"].c_str());
    int count = atoi(hPipe["count"].c_str());

    /*
      COPYING IS CLOSED.

      The count was limited only if the item was in the backpack: for an item that
      was NOT in the backpack the requested count dropped into the world as it was.
      An untradeable item (Fist, Wrench, My First World Lock) could also drop this
      way.
    */
    auto slot = std::ranges::find(pPeer->slots, itemID, &::slot::id);
    if (slot == pPeer->slots.end() || slot->count <= 0) return;
    const ::item &item = id_to_item(itemID);
    if (item.cat & CAT_UNTRADEABLE) return;
    count = std::clamp<int>(count, 0, slot->count);
    if (count == 0) return;
    /* A fish is one stack of its pounds (Growtopia) */
    if (item.type == type::FISH && count != slot->count)
    {
        send_varlist(event.peer, { "OnTextOverlay", "Please don't chop up the fish." });
        return;
    }
    if (pPeer->trade_with != 0 && std::ranges::find(pPeer->trade_offer, itemID, &::slot::id) != pPeer->trade_offer.end())
    {
        send_varlist(event.peer, { "OnTextOverlay", "You can't drop an item you're offering in a trade!" });
        return;
    }

    /*
      WHERE IT DROPS (Growtopia): the tile in the direction they face; if that is
      solid (wall, block, an entrance door they have no access to), the tile they
      stand on. If both are solid (e.g. inside a block in ghost mode) it is NOT
      dropped - previously the item dropped inside the wall and could be picked up
      from a distance from there. The tile cannot go outside the world either.
    */
    const int me_x = (int)std::floor((pPeer->pos.x + 16.0f) / 32.0f);
    const int me_y = (int)std::floor((pPeer->pos.y + 16.0f) / 32.0f);
    const int front_x = me_x + (pPeer->facing_left ? -1 : 1);
    int tile_x = front_x, tile_y = me_y;
    if (blocks_player(*world, *pPeer, front_x, me_y))
    {
        tile_x = me_x;
        if (blocks_player(*world, *pPeer, me_x, me_y))
        {
            send_varlist(event.peer, { "OnTextOverlay", "You can't drop that here, there's no room!" });
            return;
        }
    }

    const bool worn = item.cloth_type != clothing::NONE && pPeer->clothing[item.cloth_type] == itemID;
    /* The Maw of Growganoth takes the stack as a sacrifice (special_worlds.cpp); not the last of something worn */
    if (!(worn && count >= slot->count) && special_sacrifice(event, *world, itemID, (short)count, tile_x, tile_y)) return;
    const auto before_slots = pPeer->slots;
    const auto before_clothing = pPeer->clothing;
    const auto before_objects = world->objects;
    const auto before_uid = world->last_object_uid;
    pPeer->emplace(::slot(itemID, (short)-count));
    object_source = "dropped by the player";
    add_object(event, {itemID, (short)count},
        ::pos{tile_x * 32.0f + RandomRange(0, 16), tile_y * 32.0f + RandomRange(0, 16)}, *world, false);

    /* Duplication guard: the floor gained exactly what left the backpack. */
    {
        anticheat::totals was{}, now{};
        anticheat::add_slots(was, before_slots);  anticheat::add_objects(was, before_objects);
        anticheat::add_slots(now, pPeer->slots);  anticheat::add_objects(now, world->objects);
        if (!anticheat::conserved(*event.peer, "drop", was, now))
        {
            pPeer->slots = before_slots; pPeer->clothing = before_clothing;
            world->objects = before_objects; world->last_object_uid = before_uid;
            return;
        }
    }
    bool saved = false;
    { db_transaction tx; if (tx) { pPeer->persist(); world->save_objects(); saved = tx.commit(); } } // @note the items only: the whole world held everyone's packets (world.cpp)
    if (!saved) {
        pPeer->slots = before_slots; pPeer->clothing = before_clothing;
        world->objects = before_objects; world->last_object_uid = before_uid;
        send_varlist(event.peer, {"OnTextOverlay", "The drop could not be saved. Your items have been kept."});
        return;
    }
    send_inventory_state(event);
    cctv_record(*world, *pPeer, cctv_event::DROP, itemID, count); // @note Security Camera (action/security_camera.cpp)
    if (worn && pPeer->clothing[item.cloth_type] != itemID) { pPeer->update_effects(); on::SetClothing(*event.peer); }
    for (const ::object &o : world->objects) {
        auto old = std::ranges::find(before_objects, o.uid, &::object::uid);
        if (old != before_objects.end() && old->count == o.count) continue;
        item_change_object(event, ::gamePacket{
            .netid = old == before_objects.end() ? -1 : -3, .uid = (int)o.uid,
            .count = (float)o.count, .id = o.id, .pos = o.pos
        });
    }
}
