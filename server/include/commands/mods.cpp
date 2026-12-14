#include "pch.hpp"
#include "tools/site_role.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "mods.hpp"

/*
  /mods

  As in Growtopia: the staff who are in the game right now. Name and colour come
  from the rank on the site (`colored_name`): founder orange, staff purple, with a leading `@`.
*/
void mods(ENetEvent& event, const std::string_view text)
{
    const ::peer *viewer = static_cast<::peer*>(event.peer->data);
    std::vector<std::string> names;
    peers("", PEER_ALL, [&names, viewer](ENetPeer& p)
    {
        const ::peer *other = static_cast<::peer*>(p.data);
        if (!other || other->growid.empty() || other->role < ::MODERATOR) return;
        if (unlisted_for(*other, *viewer)) return; // @note invisible staff are not listed for players
        /* The founder's name is black: it may be unreadable on a dark console, so the rank label is written in white */
        names.emplace_back(std::format("{} `w({})``{}", colored_name(other->growid, (::role)other->role), role_label((::role)other->role), other->silent ? " `8(invis)``" : ""));
    });

    on::ConsoleMessage(event.peer, names.empty()
        ? std::string{"`oMods online: (All are hidden)``"} // @note Growtopia never says whether hidden staff are online
        : std::format("`oMods online: {}``", join(names, "`o, ")));
}
