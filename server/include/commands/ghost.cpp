#include "pch.hpp"
#include "onVariant/SetClothing.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "tools/security.hpp"
#include "ghost.hpp"

// Movement and visibility are independent session modes. /invis owns visibility.
void ghost(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (pPeer->role < MODERATOR) return;
    const bool turning_on = !(pPeer->state & S_GHOST);
    if (turning_on) pPeer->state |= S_GHOST;
    else pPeer->state &= ~S_GHOST;
    on::SetClothing(*event.peer);

    security_record(*event.peer, turning_on ? "GHOST_ON" : "GHOST_OFF", "", true);
    on::ConsoleMessage(event.peer, turning_on
        ? "`2Ghost mode ON:`` you can move through blocks. Visibility is controlled separately by `$/invis``."
        : "`2Ghost mode OFF:`` normal collision restored. Your `$/invis`` setting is unchanged.");
}
