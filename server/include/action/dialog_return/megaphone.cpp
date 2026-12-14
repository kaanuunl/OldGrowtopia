#include "pch.hpp"

#include "commands/sb.hpp"

#include "megaphone.hpp"

/*
  MEGAPHONE.

  The item used to be consumed when the dialog OPENED: a player who said
  "Nevermind" lost their megaphone. The broadcast also charged 100 gems extra,
  like /sb. Because this answer can also arrive with a hand-crafted packet, the
  item is looked up here and consumed ONLY if the broadcast was made.
*/
void megaphone(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    constexpr short MEGAPHONE = 2480;
    auto slot = std::ranges::find(pPeer->slots, MEGAPHONE, &::slot::id);
    if (slot == pPeer->slots.end() || slot->count <= 0) return;

    if (super_broadcast(event, hPipe["message"], false))
        modify_item_inventory(event, ::slot(MEGAPHONE, -1));
}
