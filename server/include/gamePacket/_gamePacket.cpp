#include "pch.hpp"
#include "movement.hpp"
#include "tile_change.hpp"
#include "tile_activate.hpp"
#include "item_activate.hpp"
#include "item_activate_object.hpp"
#include "ping_reply.hpp"
#include "icon_state.hpp"
#include "disconnect.hpp"
#include "action/ghosts.hpp"

#include "_gamePacket.hpp"

std::unordered_map<u_char, std::function<void(ENetEvent&, ::gamePacket)>> gamePacket_pool
{
    {0x00, std::bind(&movement, std::placeholders::_1, std::placeholders::_2)},
    {0x03, std::bind(&tile_change, std::placeholders::_1, std::placeholders::_2)},
    {0x07, std::bind(&tile_activate, std::placeholders::_1, std::placeholders::_2)},
    {0x0a, std::bind(&item_activate, std::placeholders::_1, std::placeholders::_2)},
    {0x0b, std::bind(&item_activate_object, std::placeholders::_1, std::placeholders::_2)},
    {0x12, std::bind(&icon_state, std::placeholders::_1, std::placeholders::_2)}, // @note PACKET_SET_ICON_STATE: the typing bubble
    {0x15, std::bind(&ping_reply, std::placeholders::_1, std::placeholders::_2)},
    {0x1a, std::bind(&disconnect, std::placeholders::_1, std::placeholders::_2)},
    {0x22, std::bind(&npc_packet, std::placeholders::_1, std::placeholders::_2)} // @note PACKET_NPC: a punch on a ghost (action/ghosts.cpp)
};