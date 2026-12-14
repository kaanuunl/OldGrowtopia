#include "pch.hpp"

#include "socialportal.hpp"
#include "titles.hpp"
#include "access_offer.hpp"
#include "rift.hpp"
#include "grow_pass.hpp"
#include "action/trade.hpp"
#include "action/world_moderation.hpp"
#include "life_goals.hpp"
#include "wrench_menu.hpp"
#include "surgery.hpp"
#include "morph.hpp"
#include "popup.hpp"

void popup(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string clicked = hPipe["buttonClicked"];

    /* Own wrench menu: lock access offer (Growtopia) */
    if (clicked == "acceptlock") return accept_lock_access(event);
    if (clicked == "rejectlock") return reject_lock_access(event);

    /* Wrench menu on a player: friends, guild, trade, world moderation, clothes, messages, ignore, report, staff tools */
    if (const int netid = atoi(hPipe["netID"].c_str()); netid != 0 && netid != pPeer->netid)
    {
        ENetPeer *target_peer = nullptr;
        peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) {
            ::peer *other = static_cast<::peer*>(p.data);
            if (other->netid == netid && other != pPeer && !hidden_from(*other, *pPeer)) target_peer = &p; // @note an invisible staff member can't be targeted
        });
        if (!target_peer) return;
        ::peer *target = static_cast<::peer*>(target_peer->data);
        if (clicked == "friend_add") add_friend(event, *target);
        else if (clicked == "friend_remove") remove_friend_of(event, *target);
        else if (clicked == "guild_invite") invite_to_guild(event, *target);
        else if (clicked == "trade") start_trade(event, *target_peer);
        else if (clicked == "kick") try_world_action(event, *target_peer, world_action::KICK);
        else if (clicked == "pull") try_world_action(event, *target_peer, world_action::PULL);
        else if (clicked == "worldban") try_world_action(event, *target_peer, world_action::BAN);
        else if (clicked == "surgery")
        {
            if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
                start_surgery_on(event, *w, *target_peer); // @note a patient on a Hospital Bed
        }
        else wrench_other_button(event, clicked, *target_peer);
        return;
    }

    if (clicked == "title_edit") return show_titles(event);
    if (clicked == "grow_pass" || clicked == "bonus") return show_grow_pass(event); // @note the wrench menu's Grow Pass tile
    if (clicked == "goals") return life::show_goals(event);                       // @note Goals & Quests: Crazy Jim's Life Goals
    if (clicked == "rift_cape") return show_rift(event, false);
    if (clicked == "rift_wings") return show_rift(event, true);
    if (morph_button(event, clicked)) return; // @note Transform / Untransform (Nix, Edward...)
    wrench_menu_button(event, clicked);
}
