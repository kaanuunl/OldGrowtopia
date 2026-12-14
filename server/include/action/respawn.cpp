#include "pch.hpp"
#include "action/special_worlds.hpp"
#include "action/carnival.hpp"
#include "action/game_generator.hpp"
#include "respawn.hpp"

void action::respawn(ENetEvent& event, const std::string& header) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    /* The cursed can't respawn their way out of HELL (dying still respawns) */
    if (header.starts_with("action|respawn") && !header.starts_with("action|respawn_spike") && special_respawn_refused(event)) return;

    /* Died in a Carnival game: it's over, back to the Carnival Landing */
    ::pos to = pPeer->rest_pos;
    if (carnival_died(event)) to = ::pos{ CARNIVAL_LANDING_X * 32.0f, CARNIVAL_LANDING_Y * 32.0f };
    else if (const auto grave = game_died(event)) to = *grave; // @note in a Game Generator game: the team's Game Grave

    pPeer->pos = to;
    send_varlist(event.peer, { "OnSetFreezeState", 2 }, pPeer->netid);
    send_varlist(event.peer, { "OnKilled"}, pPeer->netid);

    // @note wait 1900 milliseconds···

    send_varlist(event.peer, {
        "OnSetPos", 
        CL_Vec2f{to.x, to.y}
    }, pPeer->netid, 1900);
    send_varlist(event.peer, { "OnSetFreezeState"}, pPeer->netid, 1900);
}