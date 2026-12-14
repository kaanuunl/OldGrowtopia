#include "pch.hpp"
#include "action/consumables.hpp"
#include "tools/site_role.hpp"
#include "tools/create_dialog.hpp"
#include "tools/social.hpp"
#include "action/dialog_return/access_offer.hpp"
#include "action/world_moderation.hpp"
#include "action/dialog_return/rift.hpp"
#include "action/dialog_return/morph.hpp"
#include "action/dialog_return/premium.hpp"
#include "action/dialog_return/achievements.hpp"
#include "action/dialog_return/wrench_menu.hpp"
#include "action/dialog_return/surgery.hpp"
#include "action/villains.hpp"
#include "wrench.hpp"

/*
  World moderation buttons (Growtopia): the owner / someone with access / the
  owner of an area lock gets Kick and Pull on a player they have authority
  over; World Ban on a world lock. The rules are in world_moderation.cpp.
*/
/* The music note of the row you stand on (Growtopia's music blocks: one note per row, rising upwards) */
static std::string standing_note(const ::peer &p)
{
    const int row = std::clamp(p.pos.by_32(true).y_int(), 0, 59);
    return std::string(1, "CDEFGAB"[(59 - row) % 7]);
}

/* Staff over a lower rank (Growtopia: moderators get Freeze and View/Punish on a player).
   No Server Unban here: a banned player isn't in the world to be wrenched (/serverunban does it). */
static std::string staff_buttons(const ::peer &me, const ::peer &other)
{
    if (me.role < MODERATOR || other.role >= me.role) return {};
    const bool frozen = has_mod(other, mod_kind::FROZEN);
    return std::format(
        "add_spacer|small|\n"
        "add_label|small|`4Staff tools``|left|\n"
        "add_button|view_inventory|`wView Inventory``|noflags|0|0|\n"
        "add_button|{}|{}``|noflags|0|0|\n"
        "add_button|server_kick|`4Server Kick``|noflags|0|0|\n"
        "add_button|server_ban|`4Server Ban``|noflags|0|0|\n"
        "add_button|{}|{}``|noflags|0|0|\n",
        frozen ? "unfreeze" : "freeze", frozen ? "`2Unfreeze" : "`1Freeze",
        other.is_muted() ? "server_unmute" : "server_mute", other.is_muted() ? "`2Unmute" : "`4Mute");
}

static std::string moderation_buttons(const ::peer &me, const ::peer &other)
{
    auto world = std::ranges::find(worlds, me.recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return {};
    std::string out{};
    if (world_action_denied(*world, me, other, world_action::KICK).empty())
        out += "add_button|kick|`4Kick``|noflags|0|0|\n";
    if (world_action_denied(*world, me, other, world_action::PULL).empty())
        out += "add_button|pull|`5Pull``|noflags|0|0|\n";
    if (world_action_denied(*world, me, other, world_action::BAN).empty())
        out += "add_button|worldban|`4World Ban``|noflags|0|0|\n";
    return out;
}

void action::wrench(ENetEvent& event, const std::string& header) 
{
    const ::hPipe fields{header};
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    if ((!fields["netid"].empty()))
    {
        const int netid = atoi(fields["netid"].c_str()); // @note netIDs go past 32767 in a long-running world
        if (wrench_villain(event, netid)) return; // @note a villain: the crimefight (action/villains.cpp)
        peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [event, pPeer, netid](ENetPeer& peer) 
        {
            ::peer *pOthers = static_cast<::peer*>(peer.data);
            if (pOthers->netid == netid)
            {
                u_short lvl = pOthers->level.front();
                /* wrench yourself */
                if (pOthers->user_id == pPeer->user_id)
                {
                    send_varlist(event.peer, {
                        "OnDialogRequest",
                        ::create_dialog()
                            .embed_data("netID", netid)
                            .add_popup_name("WrenchMenu")
                            .set_default_color("`o")
                            .add_player_info(chat_name(*pOthers), std::to_string(lvl), pOthers->level.back(), 50 * (lvl * lvl + 2))
                            .add_raw(access_offer_rows(*pOthers)) // @note pending lock access offer: Accept / Reject
                            .add_spacer("small")
                            .add_spacer("small")
                            /* Wearing a Rift Cape / Rift Wings: "Wrench yourself to customise" (Growtopia) */
                            .add_raw(std::ranges::find(pOthers->clothing, (float)RIFT_CAPE) != pOthers->clothing.end() ? "add_button|rift_cape|`wCustomize Rift Cape``|noflags|0|0|\n" : "")
                            .add_raw(std::ranges::find(pOthers->clothing, (float)RIFT_WINGS) != pOthers->clothing.end() ? "add_button|rift_wings|`wCustomize Rift Wings``|noflags|0|0|\n" : "")
                            .add_raw(morph_buttons(*pOthers)) // @note wearing a Morph item (Nix, Edward...): Transform
                            .add_button("grow_pass", "`5Grow Pass``")
                            .add_button("renew_pvp_license", "Get Card Battle License")
                            .add_spacer("small")
                            .set_custom_spacing(5, 10)
                            .add_custom_button("open_personlize_profile", "image:interface/large/gui_wrench_personalize_profile.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("set_online_status", "image:interface/large/gui_wrench_online_status_1green.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("wardrobe_customization", "image:interface/large/gui_wrench_wardrobe.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("seed_diary_customization", "image:interface/large/gui_wrench_seed_diary.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("notebook_edit", "image:interface/large/gui_wrench_notebook.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("goals", "image:interface/large/gui_wrench_goals_quests.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("bonus", "image:interface/large/gui_wrench_daily_bonus_active.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("my_worlds", "image:interface/large/gui_wrench_my_worlds.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("alist", "image:interface/large/gui_wrench_achievements.rttex;image_size:400,260;width:0.19;")
                            .add_custom_label(std::format("({}/{})", pOthers->profile.achievement_count(), achievement_total()), "target:alist;top:0.72;left:0.5;size:small")
                            .add_custom_button("emojis", "image:interface/large/gui_wrench_growmojis.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("marvelous_missions", "image:interface/large/gui_wrench_marvelous_missions.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("title_edit", "image:interface/large/gui_wrench_title.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("trade_scan", "image:interface/large/gui_wrench_trades.rttex;image_size:400,260;width:0.19;")
                            .embed_data("netID", netid) // @todo research why rgt adds this twice···
                            .add_custom_button("pets", "image:interface/large/gui_wrench_battle_pets.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("wrench_customization", "image:interface/large/gui_wrench_customization.rttex;image_size:400,260;width:0.19;")
                            .add_custom_button("open_worldlock_storage", "image:interface/large/gui_wrench_auction.rttex;image_size:400,260;width:0.19;")
                            .add_custom_break()
                            .add_spacer("small")
                            .set_custom_spacing(0, 0) // @todo research why rgt adds this too. is 0, 0 unaffecting? or is this resetting the previous 5, 10 spacing
                            .add_spacer("small")
                            .add_textbox("Surgeon Level: 0")
                            .add_spacer("small")
                            .add_textbox("`wActive effects:``")
                            .add_raw(premium_effects(*pOthers)) // @note subscription / Royal Grow Pass
                            .add_raw(mod_effects(*pOthers))     // @note Frozen, Lucky, Feeling Blue... (consumables.cpp)
                            .add_raw(worn_mod_effects(*pOthers)) // @note Double Jump, Cheerful Giver... (the worn items)
                            .add_spacer("small")
                            .add_smalltext(std::format("Fires Put Out: {}", pOthers->fires_removed))
                            .add_spacer("small")
                            .add_textbox(std::format("`oYou have `w{}`` backpack slots.``", pOthers->slot_size))
                            .add_textbox(std::format("`oCurrent world: `w{}`` (`w{}``, `w{}``) (`w{}`` {})````", 
                                                    pOthers->recent_worlds.back(), pOthers->pos.by_32(true).x_int(), pOthers->pos.by_32(true).y_int(),
                                                    visible_in_world(pOthers->recent_worlds.back(), *pOthers) + 1, visible_in_world(pOthers->recent_worlds.back(), *pOthers) == 0 ? "person" : "people"))
                            .add_textbox(std::format("`oYou are standing on the note \"{}\".``", standing_note(*pOthers)))
                            .add_spacer("small")
                            .add_textbox(std::format("`oTotal time played is `w{:.1f}`` hours.  This account was created `w{}`` days ago.``", hours_played(*pOthers), account_age_days(*pOthers)))
                            .add_spacer("small")
                            .add_quick_exit()
                            .end_dialog("popup", "", "Continue")
                    });
                }
                /* wrench someone else */
                else
                {
                    send_varlist(event.peer, {
                        "OnDialogRequest",
                        ::create_dialog()
                            .embed_data("netID", netid)
                            .add_popup_name("WrenchMenu")
                            .set_default_color("`o")
                            .add_label_with_icon("big", (pOthers->profile.hide & HIDE_LEVEL) && pPeer->role < MODERATOR
                                ? std::format("{}``", chat_name(*pOthers)) : std::format("{} (`2{}``)``", chat_name(*pOthers), lvl), 18)
                            .embed_data("netID", netid)
                            .add_spacer("small")
                            .add_raw((pOthers->profile.hide & HIDE_ACHIEVEMENTS) && pPeer->role < MODERATOR ? std::string{}
                                : std::format("add_label|small|`1Achievements:`` {}/{}|left|\nadd_spacer|small|\n", pOthers->profile.achievement_count(), achievement_total()))
                            .add_raw((pOthers->profile.hide & HIDE_ACCOUNT_AGE) && pPeer->role < MODERATOR ? std::string{}
                                : std::format("add_label|small|`1Account Age:`` {} days|left|\nadd_spacer|small|\n", account_age_days(*pOthers)))
                            .add_raw([&]() -> std::string {
                                if ((pOthers->profile.hide & HIDE_GUILD) && pPeer->role < MODERATOR) return {};
                                const auto g = social::guild_of(pOthers->user_id);
                                return g ? std::format("add_label|small|`1Guild:`` {}|left|\nadd_spacer|small|\n", g->name) : std::string{};
                            }())
                            .add_raw(moderation_buttons(*pPeer, *pOthers))
                            .add_raw([&]() -> std::string {
                                auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
                                return w != worlds.end() && can_operate_on(*pPeer, *pOthers, *w) ? "add_button|surgery|`wPerform Surgery``|noflags|0|0|\n" : std::string{};
                            }())
                            .add_button("trade", "`wTrade``")
                            .add_button("sendpm", "`wSend Message``")
                            .add_textbox("(No Battle Leash equipped)")
                            .add_textbox("You need a valid license to battle!")
                            .add_button(social::are_friends(pPeer->user_id, pOthers->user_id) ? "friend_remove" : "friend_add",
                                        social::are_friends(pPeer->user_id, pOthers->user_id) ? "`wRemove as friend``" : "`wAdd as friend``")
                            .add_button(social::rank_of(pPeer->user_id) >= social::CO_LEADER && social::rank_of(pOthers->user_id) < 0 ? "guild_invite" : "",
                                        social::rank_of(pPeer->user_id) >= social::CO_LEADER && social::rank_of(pOthers->user_id) < 0 ? "`wInvite to Guild``" : "")
                            .add_button("show_clothes", "`wView worn clothes``")
                            .add_button("ignore_player", pPeer->profile.ignores(pOthers->user_id) ? "`wStop Ignoring``" : "`wIgnore Player``")
                            .add_button("report_player", "`wReport Player``")
                            .add_raw(staff_buttons(*pPeer, *pOthers))
                            .add_spacer("small")
                            .add_quick_exit()
                            .end_dialog("popup", "", "Continue")
                    });
                }
                return; // @note early exit else iteration will continue for EVERYONE in the world.
            }
        });
    }
}