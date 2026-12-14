#include "pch.hpp"
#include "action/adventure.hpp"
#include <optional>
#include "action/join_request.hpp"
#include "action/quit_to_exit.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/special_worlds.hpp"
#include "action/carnival.hpp"
#include "action/doors.hpp"
#include "action/steam.hpp"
#include "tile_activate.hpp"

void tile_activate(ENetEvent& event, ::gamePacket gamePacket)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end() || pPeer->netid == 0) return;
    if (!in_world((int)gamePacket.punch.x, (int)gamePacket.punch.y)) return; // @note out-of-world coordinate: memory overflow

    ::block &block = world->blocks[cord(gamePacket.punch.x, gamePacket.punch.y)];
    const ::item &item = id_to_item(block.fg);
    if (steam_activate(event, *world, gamePacket.punch)) return; // @note a Steam Stomper landed on, a Steam Revolver run through (action/steam.cpp)
    switch (item.type)
    {
        case type::MAIN_DOOR:
        {
            if (special_door_refused(event, *world)) break; // @note HELL: "The door laughs at you."
            action::quit_to_exit(event, "", false);
            break;
        }
        case type::DOOR:
        case type::PORTAL:
        {
            if (carnival_tent(event, *world, gamePacket.punch)) break; // @note a Carnival game (action/carnival.cpp)
            if (adventure_gateway(event, *world, gamePacket.punch)) break; // @note a Gateway To Adventure's story (action/adventure.cpp)
            auto door = std::ranges::find(world->doors, gamePacket.punch, &::door::pos);

            /* A door with "Is open to public" off lets through only those with access (the client shows <Locked> on the label) */
            if (door != world->doors.end() && !door->is_public &&
                !tile_access(*world, *pPeer, (int)gamePacket.punch.x, (int)gamePacket.punch.y))
            {
                /* Growtopia's text, and the camera/freeze reset so the client's door animation doesn't hang */
                send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "The door is locked.", 0u, 1u });
                release_door_zoom(event);
                break;
            }

            /* A Password Door asks first - everyone, its owner too (the answer: password_door_reply) */
            if (block.fg == PASSWORD_DOOR && door != world->doors.end() && !door->password.empty())
            {
                ask_door_password(event, gamePacket.punch);
                break;
            }

            if (go_through_door(event, *world, door != world->doors.end() ? &*door : nullptr))
                return; // @note the tile of the old world is no longer valid
            break;
        }
        case type::CHECKPOINT:
        {
            ::block &checkpoint = world->blocks[cord(pPeer->rest_pos.by_32(true).x, pPeer->rest_pos.by_32(true).y)]; // @note get previous checkpoint from respawn position

            checkpoint.state[2] &= ~S_TOGGLE;
            send_tile_update(event, ::gamePacket{.id = block.fg/*has to be 'block' or else iterfere with main door*/, .punch = pPeer->rest_pos.by_32(true)}, checkpoint, *world);

            pPeer->rest_pos = gamePacket.punch.by_32();
            block.state[2] |= S_TOGGLE; // @note toggle current checkpoint
            send_tile_update(event, ::gamePacket{.id = block.fg, .punch = gamePacket.punch}, block, *world);
            break;
        }
    }

    state_visuals(*event.peer, std::move(gamePacket)); // finished.
}