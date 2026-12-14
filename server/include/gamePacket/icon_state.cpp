#include "pch.hpp"

#include "icon_state.hpp"

void icon_state(ENetEvent& event, ::gamePacket gamePacket)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (!pPeer || pPeer->netid == 0 || pPeer->recent_worlds.back().empty()) return;
    gamePacket.netid = pPeer->netid; // @note never trust the client's netID
    const ::blob blob = compress_state(gamePacket);
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) {
        if (&p == event.peer) return; // @note never back to the typist: it broke the phone's chat box (icon_state.hpp)
        const ::peer *viewer = static_cast<::peer*>(p.data);
        if (viewer && hidden_from(*pPeer, *viewer)) return; // @note an invisible staff member types unseen
        send_data(p, blob);
    });
}
