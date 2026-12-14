#include "pch.hpp"
#include "action/quit_to_exit.hpp"
#include "tools/site_bridge.hpp"
#include "action/heart_monitor.hpp"
#include "quit.hpp"

void action::quit(ENetEvent& event, const std::string& header)
{
    if (!event.peer || !event.peer->data) return;
    action::quit_to_exit(event, "", true);
    if (event.peer->data != nullptr)
    {
        /*
          On exit the site should see "not online".

          The destructor (`~peer`) writes the record to disk but did not touch the
          `online` column; in the panel everyone appeared to be in the game forever.
        */
        if (static_cast<::peer*>(event.peer->data)->authenticated)
        {
            bridge::set_online(static_cast<::peer*>(event.peer->data)->growid, false);
            heart_monitors_owner(static_cast<::peer*>(event.peer->data)->user_id, false); // @note their Heart Monitors stop (action/heart_monitor.cpp)
        }

        delete static_cast<::peer*>(event.peer->data);
        event.peer->data = nullptr;
    }
    enet_peer_reset(event.peer);
}