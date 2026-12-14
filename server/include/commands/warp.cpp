#include "pch.hpp"
#include "action/join_request.hpp"
#include "action/quit_to_exit.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "warp.hpp"

#include <chrono>

/*
  /warp <world>: staff, and Super Supporters (Growtopia: "allows them to enter
  worlds without having to go to the World Selection Menu ... there is a 15
  second cool-down"). A Super Supporter goes through the usual entry rules
  (bans, locked or full worlds...) before leaving the world they are in.
*/
void warp(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    std::string world_name{ text.substr(strlen("warp ")) };
    while (!world_name.empty() && world_name.back() == ' ') world_name.pop_back();
    for (char &c : world_name) c = std::toupper(c); // @note start -> START

    if (pPeer->role < MODERATOR)
    {
        if (world_name.empty() || world_name.size() > 24 || !std::ranges::all_of(world_name, [](char c) { return std::isalnum((u_char)c); }))
            return on::ConsoleMessage(event.peer, "`4Sorry, spaces and special characters are not allowed in world or door names.  Try again.``");
        if (pPeer->netid != 0 && pPeer->recent_worlds.back() == world_name)
            return on::ConsoleMessage(event.peer, "`wYou are already in that world.``");
        const long long now = std::chrono::duration_cast<std::chrono::seconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
        if (const long long wait = pPeer->warp_at + 15 - now; pPeer->warp_at != 0 && wait > 0)
            return on::ConsoleMessage(event.peer, std::format("`4You can warp again in {} second{}.``", wait, wait == 1 ? "" : "s"));
        if (const std::string why = world_entry_check(world_name, *pPeer); !why.empty())
            return on::ConsoleMessage(event.peer, why);
        pPeer->warp_at = now;
    }

    send_varlist(event.peer, { "OnSetFreezeState", 1 });
    send_action(*event.peer, "log", std::format("msg|Magically warping to world `5{}``...", world_name));

    action::quit_to_exit(event, "", true);
    action::join_request(event, "", world_name);
}
