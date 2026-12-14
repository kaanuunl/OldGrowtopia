#include "pch.hpp"
#include "purchase_fx.hpp"

void purchase_effect(ENetPeer &peer, int item, int count)
{
    const auto *p = static_cast<::peer*>(peer.data);
    if (!p || !p->netid || item <= 0 || count <= 0) return;
    // ITEM_EFFECT mode 5: throw an item from this position into the target avatar.
    state_visuals(peer, ::gamePacket{
        .type = 0x05000013, .netid = 0, .uid = p->netid,
        .pos = {p->pos.x + 10.0f, std::max(0.0f, p->pos.y - 96.0f)},
        .punch = {item, std::min(count, 200)}
    });
}
