#include "pch.hpp"
#include "action/adventure.hpp"
#include "action/security_camera.hpp"

#include "tools/site_role.hpp"
#include "onVariant/RequestWorldSelectMenu.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/magplant.hpp"
#include "action/dialog_return/access_offer.hpp"
#include "action/dialog_return/world_settings.hpp"
#include "action/trade.hpp"
#include "action/dialog_return/surgery.hpp"
#include "action/startopia.hpp"
#include "action/game_generator.hpp"
#include "action/carnival.hpp"
#include "action/fishing.hpp"
#include "action/villains.hpp"
#include "quit_to_exit.hpp"

void action::quit_to_exit(ENetEvent& event, const std::string& header, bool skip_selection = false) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return; // @note peer was not in a world, therefore nothing to exit from.
    /*
      If NOT in a world (netid 0) there is nothing to exit. Because the last visited
      world name still stays in `recent_worlds`, when a session in the first stage
      of the login or in the menu closed, that world's visitor counter was wrongly
      decremented.
    */
    if (pPeer->netid == 0) return;

    cctv_record(*world, *pPeer, cctv_event::EXIT); // @note Security Camera (action/security_camera.cpp)
    adventure_left(*pPeer); // @note "They lose it if they leave your world" (action/adventure.cpp)

    /* The Magplant remote is tied to the world: it disappears on exit (as in Growtopia). */
    drop_magplant_remote(event, true);
    /* ...and so is the owner's World Key */
    drop_world_keys(event);

    /* The trade of a player who leaves the world or disconnects is cancelled, access offers are dropped */
    cancel_trade(*event.peer, std::format("`w{}`` left the world, the trade was canceled.", pPeer->growid));
    drop_access_offers(*pPeer);
    abandon_surgery(*pPeer); // @note an operation waits only while you stay in its world
    abandon_voyage(*pPeer);  // @note so does a Star Voyage
    game_left(*pPeer);       // @note and a Game Generator game
    carnival_left(*pPeer);   // @note so does a Carnival game
    fishing_stop(*pPeer);    // @note and the fishing line
    villain_fight_left(*pPeer); // @note and a fight with a villain
    pPeer->donation_pending = pPeer->recycle_pending = pPeer->recycle_warning = 0;

    std::string netid = std::format("netID|{}\n", pPeer->netid);
    std::string pId = std::format("pId|{}\n", pPeer->user_id); // @note this is found during OnSpawn 'eid', the value is the same for user_id.
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&event, pPeer, netid, pId](ENetPeer& peer) 
    {
        ::peer *pOthers = static_cast<::peer*>(peer.data);
        if (pOthers->user_id == pPeer->user_id) return;

        /* /invis staff leave without a notice; the count is what this viewer can see */
        if (!pPeer->silent)
            on::ConsoleMessage(&peer, std::format("`5<{} left, `w{}`` others here>``", chat_name(*pPeer), visible_in_world(pPeer->recent_worlds.back(), *pOthers)));
        send_varlist(&peer, { "OnRemove", netid, pId }); // @todo
    });

    if (--world->visitors <= 0) { world->save(); worlds.erase(world); } // @note take 1, and if result is 0, delete memory copy of world.
    pPeer->netid = 0; // this will fix any packets being sent outside of world; this can also be used to check if peer is not in a world.

    pPeer->display_growid = titled_name(*pPeer);
    if (!skip_selection) on::RequestWorldSelectMenu(event);
}
