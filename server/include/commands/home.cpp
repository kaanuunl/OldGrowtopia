#include "pch.hpp"
#include "action/join_request.hpp"
#include "action/quit_to_exit.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "home.hpp"

/* Growtopia: /sethome makes the current world your Home World, /home warps there. */
void sethome(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (pPeer->netid == 0 || pPeer->recent_worlds.back().empty())
        return on::ConsoleMessage(event.peer, "`4Enter a world first.``");
    pPeer->home_world = pPeer->recent_worlds.back();
    pPeer->persist();
    on::ConsoleMessage(event.peer, std::format("`2Your Home World is now `w{}``.`` Type `$/home`` to come back here.", pPeer->home_world));
}

void home(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (pPeer->home_world.empty())
        return on::ConsoleMessage(event.peer, "`4You don't have a Home World yet.`` Type `$/sethome`` in a world first.");
    if (pPeer->netid != 0 && pPeer->recent_worlds.back() == pPeer->home_world)
        return on::ConsoleMessage(event.peer, "`wYou are already in your Home World.``");
    /* Banned from (or locked out of) the Home World: stay here with the reason instead of landing nowhere */
    if (const std::string why = world_entry_check(pPeer->home_world, *pPeer); !why.empty())
        return on::ConsoleMessage(event.peer, why);
    send_varlist(event.peer, { "OnSetFreezeState", 1 });
    send_action(*event.peer, "log", std::format("msg|Magically warping home to `5{}``...", pPeer->home_world));
    const std::string target = pPeer->home_world;
    action::quit_to_exit(event, "", true);
    action::join_request(event, "", target);
}
