#include "pch.hpp"
#include "onVariant/Spawn.hpp"
#include "onVariant/SetClothing.hpp"
#include "onVariant/CountryState.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "tools/site_role.hpp"
#include "tools/security.hpp"
#include "invis.hpp"

void set_invisible(ENetPeer &subject, bool enabled)
{
    ::peer *p = static_cast<::peer*>(subject.data);
    if (!p || (enabled && p->role < MODERATOR)) return;
    const bool changed = p->silent != enabled;
    p->silent = enabled;
    if (enabled) p->state |= S_INVISIBLE;
    else p->state &= ~S_INVISIBLE;

    if (changed && p->netid && !p->recent_worlds.back().empty())
    {
        // OnSpawn's "invis" property and OnInvis share a separate client
        // boolean; SET_CHARACTER_STATE does not update it. Keep the local
        // avatar in sync when toggling in a world (including role demotion).
        //
        // Who loses the avatar follows hidden_from() (database/peer.hpp): everyone of the
        // same or a lower rank, staff included. Only a higher rank keeps the translucent one.
        // (Skipping every staff viewer here left lower staff with a frozen avatar where the
        // command was typed: its movement was already filtered by hidden_from.)
        send_varlist(&subject, {"OnInvis", static_cast<u_int>(enabled)}, p->netid);
        peers(p->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &target) {
            const ::peer *viewer = static_cast<::peer*>(target.data);
            if (!viewer || viewer == p || viewer->role > p->role) return;
            if (enabled) {
                send_varlist(&target, {"OnRemove", std::format("netID|{}\n", p->netid), std::format("pId|{}\n", p->user_id)});
            } else {
                on::Spawn(target, p->netid, p->user_id, p->pos, p->display_growid, country_state(*p), p->role,
                    p->role >= DEVELOPER, false, title_json(*p), false);
                on::SendClothingTo(target, subject);
                on::CountryStateTo(target, *p);
            }
        });
    }
    on::SetClothing(subject);
}

void invis(ENetEvent &event, const std::string_view text)
{
    const ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->role < MODERATOR) return;
    const bool enabled = !p->silent;
    set_invisible(*event.peer, enabled);
    security_record(*event.peer, enabled ? "INVIS_ON" : "INVIS_OFF", "", true);
    on::ConsoleMessage(event.peer, enabled
        ? "`2Invisibility ON:`` hidden from players. Other staff can still see you. Your `$/ghost`` setting is unchanged."
        : "`2Invisibility OFF:`` visible to players. Your `$/ghost`` setting is unchanged.");
}
