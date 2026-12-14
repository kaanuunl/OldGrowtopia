#include "pch.hpp"
#include <charconv>
#include "onVariant/ConsoleMessage.hpp"

#include "itemfavourite.hpp"

/*
  action|itemfavourite, |id|<item>: the backpack's favourite star.

  The id used to go through `readch(header, '|')[4]` and std::stoi: a packet
  with fewer fields read past the vector, and a non-numeric id threw out of
  the handler and stopped the whole server (found by the fuzzer, 2026-11-11).
  Now: a number, an item that exists and that the player carries.
*/
void action::itemfavourite(ENetEvent& event, const std::string& header)
{
    const std::vector<std::string> pipes = readch(header, '|');
    if (pipes.size() < 5) return;
    const std::string &text = pipes[4];
    int id = 0;
    if (const auto [end, ec] = std::from_chars(text.data(), text.data() + text.size(), id); ec != std::errc{} || end != text.data() + text.size()) return;

    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (id <= 0 || id > std::numeric_limits<short>::max() || std::ranges::find(pPeer->slots, (short)id, &::slot::id) == pPeer->slots.end()) return;

    auto it = std::ranges::find(pPeer->fav, id);
    bool fav = it != pPeer->fav.end();
    if (pPeer->fav.size() >= 20 && !fav)
    {
        const std::string &message = "You cannot favorite any more items. Remove some from your list and try again.";

        send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, message, 0u, 1u });
        on::ConsoleMessage(event.peer, message);
        return;
    }
    send_varlist(event.peer, { "OnFavItemUpdated", id, (fav) ? 0 : 1 });
    if (fav) pPeer->fav.erase(it);
    else pPeer->fav.emplace_back(id);
}
