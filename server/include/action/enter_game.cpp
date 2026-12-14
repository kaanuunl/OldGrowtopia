#include "pch.hpp"
#include "action/heart_monitor.hpp"
#include "action/consumables.hpp"

#include "tools/site_role.hpp"
#include "tools/social.hpp"
#include "onVariant/RequestWorldSelectMenu.hpp"
#include "onVariant/RequestGazette.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "action/dialog_return/premium.hpp"
#include "tools/create_dialog.hpp"
#include "automate/holiday.hpp"
#include "automate/events.hpp"
#include "automate/event_goods.hpp"

#include "action/dialog_return/magplant.hpp"
#include "action/dialog_return/socialportal.hpp"
#include "tools/site_bridge.hpp"
#include "action/dialog_return/achievements.hpp"
#include "action/account_security.hpp"
#include "enter_game.hpp"

void action::enter_game(ENetEvent& event, const std::string& header) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    pPeer->display_growid = titled_name(*pPeer);
    /* Growtopia: how many friends are online (it used to always say "No friends are online.") */
    int online_friends = 0;
    for (int uid : social::friends_of(pPeer->user_id))
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
            if (p.state == ENET_PEER_STATE_CONNECTED && p.data && p.data != pPeer && static_cast<::peer*>(p.data)->user_id == uid &&
                !unlisted_for(*static_cast<::peer*>(p.data), *pPeer))
            {
                ++online_friends;
                break;
            }
    on::ConsoleMessage(event.peer, 
        std::format("Welcome back, {}. {}", chat_name(*pPeer),
            online_friends == 0 ? std::string{"No friends are online."}
            : online_friends == 1 ? std::string{"`w1`` friend is online."}
            : std::format("`w{}`` friends are online.", online_friends))
    );
    for (const std::string &line : event_greetings()) on::ConsoleMessage(event.peer, line); // @note every event running now (calendar or staff)

    /*
      Staff login: in everyone's in-game console the name is written in the role
      colour and with `@` (founder orange, staff purple).
    */
    if (pPeer->role >= ::MODERATOR)
    {
        const std::string line = std::format("`o>> {} `w({})`` `ohas logged in.``{}",
            colored_name(pPeer->growid, (::role)pPeer->role), role_label((::role)pPeer->role), pPeer->silent ? " `8(invis)``" : "");
        peers("", PEER_ALL, [&line, pPeer](ENetPeer &p)
        {
            const ::peer *other = static_cast<::peer*>(p.data);
            if (other && !other->growid.empty() && !unlisted_for(*pPeer, *other) && !quiet_login_for(*pPeer, *other)) on::ConsoleMessage(&p, line);
        });
    }
    on::ConsoleMessage(event.peer, "`5Personal Settings active:`` `#Can customize profile``");
    /* A staff account protected by its password alone: a reminder at every login (the website mirrors peer.email_state) */
    if (pPeer->role >= ::MODERATOR && account_email_state(*pPeer) < 3)
        on::ConsoleMessage(event.peer, "`4[SECURITY]`` Your staff account is protected by its password alone. On the website (Settings) verify your e-mail, turn on two-step login and the game login code.");
    
    /* Active announcements (the same text as on the site) */
    for (const std::string &a : bridge::active_announcements())
        on::ConsoleMessage(event.peer, std::format("`4Global System Message``: `o{}``", a));

    /* Today's login is recorded: the site's seven-day streak quest counts these days */
    bridge::record_daily_login(*pPeer);

    social_login(event); // @note "logged in" to friends, notification of pending requests/invitations
    heart_monitors_owner(pPeer->user_id, true); // @note their Heart Monitors start beating (action/heart_monitor.cpp)

    /* A Magplant remote left over from a disconnect: its link was in memory and is now invalid. */
    drop_magplant_remote(event, false);
    std::erase_if(pPeer->slots, [](const ::slot &s) { return s.id == 1424; }); // @note a World Key never outlives the visit
    send_inventory_state(event);
    for (short id : pPeer->fav) // @note saved favourites (starred items) come back
        send_varlist(event.peer, { "OnFavItemUpdated", (int)id, 1 });
    on::SetBux(event);
    on::SkinUnlocks(*event.peer);
    expire_mods(*event.peer); // @note saved mods: the ended ones go, the rest are timed again
    guild_buffs_on_login(*event.peer); // @note Guild Potions drunk while away
    check_achievements(*event.peer); // @note anything completed while it wasn't tracked yet (level, gems, slots...)
    premium_daily(event); // @note subscription / Royal Grow Pass rewards of the day
    event_login_gift(event); // @note Player Appreciation Week: a gift a day (automate/event_goods.cpp)
    on::SetVouchers(*event.peer); // @note so the store's "G" card never shows an uninitialised number
    send_varlist(event.peer, { "SetHasGrowID", 1, pPeer->growid.c_str(), "" });
    {
        std::tm time = localtime();

        send_varlist(event.peer, {
            "OnTodaysDate",
            time.tm_mon + 1,
            time.tm_mday,
            0u, // @todo
            0u // @todo
        });
    } // @note delete time

    on::RequestWorldSelectMenu(event);
    on::RequestGazette(event);

    send_data(*event.peer, compress_state(::gamePacket{ .type = 0x16 /*PACKET_PING_REQUEST*/ }));
    /*
      FEATURE FLAGS (v5.47+ client): base64 of [count, flag ids...], the ids in
      the client's order - 1 EnableProfileHUD, 2 EnableStore, 3 EnablePiggyBank,
      4 EnableWardrobe, 5 ActivateSetHomeWorldTutorial, 6 RemoveTutorialMode,
      7 ActivateWrenchTutorial, 8 EnableDungeonIU, 9 EnableCommunityButton,
      10 EnableMailboxAndAuction, 11 EnableClash, 12 EnableDailyChallenge,
      13 EnableDailyQuest, 14 EnableLifeGoals, 15 EnableEpicQuests,
      16 EnableBiWeeklyQuests, 17 EventButtonAvailable.
      Off: the Piggy Bank (3), the Daily Challenge (12) and the Clash (11).
      The profile box (1) stays ON but unseen (Console.rcss, PROFILE BOX
      UNSEEN): with it off the client stopped refreshing PlayerInfo, so the
      gems at the right (RightMenuPanel.rml) kept their login count.
      Before: "DQ8QBwYCDgUICgkNEQQ=" (1 off too), "EA8DEAcGAgEOBQgKCQ0MEQQ=" (all but 11).
    */
    send_varlist(event.peer, {
        "OnSetFeatureEnableFlags",
        "DgEPEAcGAg4FCAoJDREE" // @note [14, 1,15,16,7,6,2,14,5,8,10,9,13,17,4]
    });
}
