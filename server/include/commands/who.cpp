#include "pch.hpp"
#include "tools/site_role.hpp"

#include "who.hpp"

void who(ENetEvent& event, const std::string_view text) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    std::vector<std::string> names;
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&pPeer, event, &names](ENetPeer& peer)
    {
        ::peer *pOthers = static_cast<::peer*>(peer.data);
        if (unlisted_for(*pOthers, *pPeer)) return; // @note invisible staff are not listed for players
        
        if (pOthers->user_id != pPeer->user_id)
        {
            send_varlist(event.peer, { "OnTalkBubble", pOthers->netid, pOthers->display_growid.c_str(), 1u });
        }
        names.emplace_back(pOthers->silent ? std::format("{} `8(invis)``", chat_name(*pOthers)) : chat_name(*pOthers));
    });
    send_action(*event.peer, "log", std::format(
        "msg|`wWho's in `${}``:`` {}``",
        pPeer->recent_worlds.back(), join(names, ", ")
    ));
}
