#include "pch.hpp"
#include "tools/site_role.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "action/dialog_return/wrench_menu.hpp"
#include "msg.hpp"

/*
  PRIVATE MESSAGES (Growtopia /msg and /r).

  /msg finds online players whose GrowID starts with the given name - at
  least five letters, or the whole name with a leading '/' for an exact
  match - and sends to up to three of them. /r answers whoever wrote last.
  A duct-taped (muted) player can't send (input.cpp blocks speech
  commands), an invisible staff member can't be found by a player, and a
  Signal Jammer hides the world name. The console format follows the
  chat's [MSG] tab; the exact Growtopia colours are from memory.
*/
namespace
{
    std::string lower(std::string_view s)
    {
        std::string out{ s };
        std::ranges::transform(out, out.begin(), [](u_char c) { return (char)std::tolower(c); });
        return out;
    }

    void deliver(ENetEvent &event, ENetPeer &target, const std::string &text)
    {
        ::peer *from = static_cast<::peer*>(event.peer->data);
        ::peer *to = static_cast<::peer*>(target.data);
        std::string world = from->netid != 0 ? from->recent_worlds.back() : std::string{"EXIT"};
        if (auto w = std::ranges::find(worlds, world, &::world::name); w != worlds.end() && world_jammed(*w)) world = "JAMMED!";

        if (ignoring(*to, *from)) // @note an ignored player's messages never arrive (Ignore Player / /ignore)
        {
            on::ConsoleMessage(event.peer, std::format("CT:[MSG]_ `6>> (Sent to ``{}`6)``", chat_name(*to)));
            return;
        }
        on::ConsoleMessage(&target, std::format("CT:[MSG]_ `c>> from (``{}`c) in [``{}`c] > ``{}``", chat_name(*from), world, text));
        send_varlist(&target, { "OnPlayPositioned", "audio/pay_time.wav" }, to->netid);
        on::ConsoleMessage(event.peer, std::format("CT:[MSG]_ `6>> (Sent to ``{}`6)``", chat_name(*to)));
        to->last_msg_from = from->growid;
    }
}

void msg(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    std::string_view rest = text.substr(std::min(text.size(), text.find(' ') == std::string_view::npos ? text.size() : text.find(' ') + 1));
    while (!rest.empty() && rest.front() == ' ') rest.remove_prefix(1);
    const std::size_t space = rest.find(' ');
    std::string_view name = rest.substr(0, space);
    std::string_view body = space == std::string_view::npos ? std::string_view{} : rest.substr(space + 1);
    while (!body.empty() && body.front() == ' ') body.remove_prefix(1);
    if (name.empty() || body.empty()) return on::ConsoleMessage(event.peer, "Usage: `$/msg <player> <text>``");

    const bool exact = name.front() == '/';
    if (exact) name.remove_prefix(1);
    const std::string want = lower(name);
    if (!exact && want.size() < 5)
        return on::ConsoleMessage(event.peer, "`4Oops:`` type at least the first 5 letters of the name (or `$/msg /name`` for an exact match).");

    std::vector<ENetPeer*> found{};
    peers("", PEER_ALL, [&](ENetPeer &p) {
        const ::peer *other = static_cast<::peer*>(p.data);
        if (!other || !other->authenticated || other == pPeer || found.size() >= 3) return;
        if (hidden_from(*other, *pPeer)) return; // @note an invisible staff member can't be found
        const std::string have = lower(other->growid);
        if (exact ? have == want : have.starts_with(want)) found.push_back(&p);
    });
    if (found.empty()) return on::ConsoleMessage(event.peer, std::format("`4Oops:`` there's nobody online called `w{}``.", name));
    for (ENetPeer *p : found) deliver(event, *p, std::string{ body });
}

void reply(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    std::string_view body = text.substr(std::min(text.size(), text.find(' ') == std::string_view::npos ? text.size() : text.find(' ') + 1));
    while (!body.empty() && body.front() == ' ') body.remove_prefix(1);
    if (body.empty()) return on::ConsoleMessage(event.peer, "Usage: `$/r <text>``");
    if (pPeer->last_msg_from.empty()) return on::ConsoleMessage(event.peer, "`4Oops:`` nobody has sent you a private message yet.");

    ENetPeer *target = nullptr;
    peers("", PEER_ALL, [&](ENetPeer &p) {
        const ::peer *other = static_cast<::peer*>(p.data);
        if (other && other->authenticated && lower(other->growid) == lower(pPeer->last_msg_from) && !hidden_from(*other, *pPeer)) target = &p;
    });
    if (!target) return on::ConsoleMessage(event.peer, std::format("`4Oops:`` `w{}`` is not online any more.", pPeer->last_msg_from));
    deliver(event, *target, std::string{ body });
}
