#include "pch.hpp"
#include "tools/site_role.hpp"
#include "tools/public_chat.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "me.hpp"

void me(ENetEvent& event, const std::string_view text)
{
    
    const std::string message{ text.substr(sizeof("me ")-1) };
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
        w != worlds.end() && silenced_by_royal_lock(*w, *pPeer))
    {
        send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "`4SILENCE, peasant!`` Only the king and his builders may speak here.", 0u, 1u });
        return;
    }
    
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&event, &pPeer, message](ENetPeer& peer)
    {
        /* Invisible staff: like chat, only they and the other staff read it (no bubble) */
        if (unlisted_for(*pPeer, *static_cast<::peer*>(peer.data))) return;
        send_varlist(&peer, {
            "OnTalkBubble",
            pPeer->netid,
            std::format(
                "player_chat= `6<{} `#{}```6>``", 
                chat_name(*pPeer), message).c_str(),
            0u
        });
        on::ConsoleMessage(&peer, 
            std::format(
                "CP:0_PL:0_OID:__CT:[W]_ `6<{} `#{}```6>``", 
                chat_name(*pPeer), message
            )
        );
    });
    public_chat::record(*pPeer, message, public_chat::kind::action);
}
