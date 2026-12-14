#include "pch.hpp"
#include "tools/site_role.hpp"
#include "NameChanged.hpp"

/*
  NAME CHANGE - to EVERYONE in the world.

  The second argument is the title icon JSON (empty = no icon). The client reads
  this argument on every OnNameChanged; if it is missing, the title icon is removed.
  A name change (like the green name after placing a world lock) used to go only
  to the player themselves.
*/
void on::NameChanged(ENetEvent& event) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string name = pPeer->display_growid;
    const std::string json = title_json(*pPeer);
    const int netid = pPeer->netid;

    if (netid == 0 || pPeer->recent_worlds.back().empty())
        return send_varlist(event.peer, { "OnNameChanged", name, json }, netid);

    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) {
        send_varlist(&p, { "OnNameChanged", name, json }, netid);
    });
}
