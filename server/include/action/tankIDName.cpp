#include "pch.hpp"
#include "action/account_security.hpp"
#include "tools/security.hpp"
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <unordered_map>
#include "automate/holiday.hpp"

#include "tools/site_token.hpp"
#include "tools/site_role.hpp"
#include "tools/site_bridge.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "action/quit.hpp"
#include "eventType/connect.hpp" // @note max_players(), players_counted()
#include "tankIDName.hpp"

namespace
{
    /*
      Against session-token guessing: after 8 failed token logins from one IP in
      10 minutes, resuming with a token is closed to that IP.
    */
    struct resume_fail { int count{}; std::time_t since{}; };
    std::unordered_map<u_int, resume_fail> g_resume_fails{};

    u_int ip_key(const ENetAddress &a)
    {
        u_int key{};
        std::memcpy(&key, &a.host, std::min(sizeof(key), sizeof(a.host)));
        return key;
    }

    bool resume_blocked(const ENetAddress &a)
    {
        auto it = g_resume_fails.find(ip_key(a));
        if (it == g_resume_fails.end()) return false;
        if (std::time(nullptr) - it->second.since > 600) { g_resume_fails.erase(it); return false; }
        return it->second.count >= 8;
    }

    void resume_failed(const ENetAddress &a)
    {
        resume_fail &f = g_resume_fails[ip_key(a)];
        if (f.count == 0 || std::time(nullptr) - f.since > 600) f = { 0, std::time(nullptr) };
        ++f.count;
    }
}

/* GameLogicComponent::OnInitialLogonAccepted(VariantList*) */

void action::tankIDName(ENetEvent& event, const std::string& header)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (pPeer->authenticated) return;
    pPeer->trusted_login = false;
    pPeer->loaded = false;
    pPeer->growid.clear(); pPeer->password.clear();
    pPeer->site_user_id.clear(); pPeer->site_role.clear();
    pPeer->role = PLAYER;

    std::vector<std::string> pipes = readch(header, '|');
    /*
      The field-count condition was loosened.

      The original code expected 41 fields; the block that arrives after the
      redirect can be shorter and the connection was silently dropped. What
      matters is that the fields needed for login are present, not their number.
    */
    if (pipes.size() < 4ull)
    {
        enet_peer_disconnect_later(event.peer, 0);
        return;
    }

    int redirect_token = 0;
    int client_uid = 0;      // @note the client's `user|` field (from the last OnSendToServer)
    bool reconnecting = false;

    /*
      `i + 1 < size`: so that the array is not read out of bounds if the last field
      has no value.
      atoi: a corrupt number (e.g. "user|abc") used to CRASH THE SERVER through a
      std::stoi exception - with a single packet.
    */
    for (std::size_t i = 0; i + 1 < pipes.size(); ++i) 
    {
        if      (pipes[i] == "tankIDName")   pPeer->growid = pipes[i+1];
        /* If there is no saved name the client sends `requestedName`. */
        else if (pipes[i] == "requestedName" && pPeer->growid.empty())
                                             pPeer->growid = pipes[i+1];
        else if (pipes[i] == "country")      pPeer->country = pipes[i+1];
        else if (pipes[i] == "tankIDPass")   pPeer->password = pipes[i+1];
        else if (pipes[i] == "user")         client_uid = pPeer->user_id = atoi(pipes[i+1].c_str());
        else if (pipes[i] == "token")        redirect_token = atoi(pipes[i+1].c_str());
        else if (pipes[i] == "reconnect")    reconnecting = pipes[i+1] == "1";
    }

    int session_token = 0; // @note the token to be stored as a session on a successful login
    /*
      Redirect token.

      This is the SECOND connection: the peer object we verified on the first
      connection no longer exists. If the client sent back the token we gave it in
      `OnSendToServer`, its identity is proven; we take the account name from there
      too - not from what the client wrote.
    */
    {
        std::string growid, site_user_id, site_role;
        if (!resume_blocked(event.peer->address) && take_pending_login(redirect_token, growid, site_user_id, site_role))
        {
            pPeer->growid = growid;
            pPeer->site_user_id = site_user_id;
            pPeer->site_role = site_role;
            pPeer->trusted_login = true;
            session_token = redirect_token; // @note so they can come back with this token after a disconnect
        }
        /*
          Reconnecting after a disconnect: the same token + the same player identity
          (see site_token.hpp). A per-IP limit protects against guessing.
        */
        else if (redirect_token != 0 && !resume_blocked(event.peer->address) &&
                 resume_session(redirect_token, client_uid, growid, site_user_id, site_role))
        {
            pPeer->growid = growid;
            pPeer->site_user_id = site_user_id;
            pPeer->site_role = site_role;
            pPeer->trusted_login = true;
            session_token = redirect_token;
            std::printf("[login] %s resumed a session%s\n", growid.c_str(), reconnecting ? " (reconnect)" : "");
        }

        /*
          The role COMES FROM THE SITE.

          `peer::load` also overwrites the role when it reads from the database;
          the value in the token is more up to date, so it is written last.
        */
        if (!pPeer->site_role.empty())
            pPeer->role = site_role_to_game(pPeer->site_role);
    }

    if (redirect_token != 0 && !pPeer->trusted_login) resume_failed(event.peer->address);

    std::printf("[login] %s role=%s(%d) trusted=%d\n",
                pPeer->growid.c_str(),
                pPeer->site_role.empty() ? "-" : pPeer->site_role.c_str(),
                (int)pPeer->role, pPeer->trusted_login ? 1 : 0);
    /*
      The password is verified here as well.

      In the original version the return value of this call was ignored and
      whatever was written in the `tankIDName` field, that account was opened.
    */
    if (!pPeer->trusted_login)
    {
        const std::string supplied = pPeer->password;
        if (!pPeer->exists(pPeer->growid) || supplied.empty() ||
            pPeer->mysql_select<std::string>("password") != supplied)
        {
            send_action(*event.peer, "logon_fail", "");
            enet_peer_disconnect_later(event.peer, 0);
            return;
        }
    }

    /*
      SECOND SESSION WITH THE SAME ACCOUNT - the old one is closed first.

      The server used to allow more than one session with the same GrowID at the
      same time. Two sessions lived with the same inventory and both saved their
      own copy on exit: dropping on the ground in one and picking up in the other
      meant COPYING ITEMS; deliveries could also go to the wrong session. As in the
      real game, a new login kicks the old one - the old session is taken out of
      the world and SAVED, and the new session is loaded after that.
    */
    {
        std::string me = pPeer->growid;
        std::ranges::transform(me, me.begin(), ::tolower);
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (&p == event.peer || p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
            std::string other = static_cast<::peer*>(p.data)->growid;
            std::ranges::transform(other, other.begin(), ::tolower);
            if (other.empty() || other != me) continue;

            on::ConsoleMessage(&p, "`4This account logged in from somewhere else.``");
            ENetEvent old{ .peer = &p };
            action::quit(old, ""); // @note leaves the world, saves, closes the session
        }
    }

    if (!pPeer->load(pPeer->growid, pPeer->password, pPeer->trusted_login))
    {
        send_action(*event.peer, "logon_fail", "");
        enet_peer_disconnect_later(event.peer, 0);
        return;
    }

    /*
      Role and site identity are written AFTER LOAD.

      `mysql_select_all` inside `load` overwrites all members with the values in the
      database - writing the role before that is useless, and fields like
      gems/level also went into the record with their defaults, which wiped the
      player's progress.

      The role on the site is always more up to date: it comes from the token at
      login and is written to the record from here.
    */
    if (!pPeer->site_role.empty())
        pPeer->role = site_role_to_game(pPeer->site_role);

    /*
      BAN CHECK.

      The ban lives in the `peer` row; both the admin panel on the site and the
      in-game server-wide ban (`/serverban`; `/ban` is the world ban) write to
      the same column. Both are handled here.
    */
    if (pPeer->is_banned())
    {
        on::ConsoleMessage(event.peer, std::format(
            "`4Sorry, this account (`5{}`4) has been suspended.`` {}{}",
            pPeer->growid,
            pPeer->banned_until < 0 ? "This ban is permanent." : std::format("Time left: `w{}``.", security_ban_span(pPeer->banned_until)),
            pPeer->ban_reason.empty() ? "" : std::format(" `oReason: {}``", pPeer->ban_reason)
        ));
        send_action(*event.peer, "logon_fail", "");
        enet_peer_disconnect_later(event.peer, 0);
        return;
    }

    /*
      MAINTENANCE: if staff put the server into maintenance from the site, only staff get in.
    */
    if (bridge::in_maintenance() && pPeer->role < ::MODERATOR)
    {
        const std::string msg = bridge::maintenance_message();
        on::ConsoleMessage(event.peer, std::format("`4The server is under maintenance.`` {}",
            msg.empty() ? "Please try again later." : msg));
        send_action(*event.peer, "logon_fail", "");
        enet_peer_disconnect_later(event.peer, 0);
        return;
    }

    /*
      ONLINE PLAYER LIMIT (GAME_MAX_PLAYERS, eventType/connect.cpp). Staff
      always get in and never count; the player's own older session was
      closed above, so logging in again from another device is never refused.
      The text is Growtopia's own "server full" line.
    */
    if (pPeer->role < ::MODERATOR)
        if (const int online = players_counted(pPeer->growid); online >= max_players())
        {
            send_action(*event.peer, "log", std::format(
                "msg|`4SERVER OVERLOADED`` : Sorry, our servers are currently at max capacity with {} online, please try later. We are working to improve this!", online));
            send_action(*event.peer, "logon_fail", "");
            std::printf("[login] %s refused: server full (%d/%d)\n", pPeer->growid.c_str(), online, max_players());
            enet_peer_disconnect_later(event.peer, 0);
            return;
        }

    if (session_token != 0 && pPeer->trusted_login)
        remember_session(session_token, pPeer->growid, pPeer->user_id, pPeer->site_user_id, pPeer->site_role);

    pPeer->mysql_update<signed>("role", pPeer->role);
    pPeer->authenticated = true;
    pPeer->persist();
    if (!pPeer->silent) bridge::set_online(pPeer->growid, true); // @note /invis staff stay offline on the site

    send_varlist(event.peer, { "OnOverrideGDPRFromServer", 18, 1, 0, 1 });
    send_account_secured(event); // @note a verified recovery e-mail (Secure My Account)

    /* v5.51 */
    send_varlist(event.peer, {
        "OnSuperMainStartAcceptLogonHrdxs47254722215a",
        items_dat_hash, // @note hash of the items.dat we send: a mismatch makes the client download it again
        /*
          The asset CDN is OUR OWN endpoint.

          Pointing straight at Akamai works but there are files missing there too
          (e.g. audio/wav/door_open.wav). On a 404 the client requests the same file
          two more times and if the third attempt also fails for an audio file, it
          abandons loading with "A download failed".

          Our /cache endpoint first fetches from Akamai and writes to disk, and for a
          missing file it returns a valid placeholder - no request sees a 404.

          The address comes from the GAME_CDN_HOST environment variable (the same
          setting as the site); if it is not given, the production address. It used to
          be hard-coded: local and test setups also requested the assets from the
          production site.
        */
        [] {
            const char *cdn = std::getenv("GAME_CDN_HOST");
            return std::string{ (cdn && *cdn) ? cdn : "oldgrowtopia.com" };
        }(),
        "cache/",
        "cc.cz.madkite.freedom org.aqua.gg idv.aqua.bulldog com.cih.gamecih2 com.cih.gamecih com.cih.game_cih cn.maocai.gamekiller com.gmd.speedtime org.dax.attack com.x0.strai.frep com.x0.strai.free org.cheatengine.cegui org.sbtools.gamehack com.skgames.traffikrider org.sbtoods.gamehaca com.skype.ralder org.cheatengine.cegui.xx.multi1458919170111 com.prohiro.macro me.autotouch.autotouch com.cygery.repetitouch.free com.cygery.repetitouch.pro com.proziro.zacro com.slash.gamebuster",
        std::format(
            "proto=225|choosemusic=audio/mp3/about_theme.mp3|active_holiday={}|wing_week_day=0|ubi_week_day=0|server_tick=0|game_theme={}|clash_active=0|drop_lavacheck_faster=1|isPayingUser=1|usingStoreNavigation=1|enableInventoryTab=1|bigBackpack=1|seed_diary_hash=4266294761", 
            holiday, game_theme_string()
        ) + "|m_clientBits=|eventButtons={\"EventButtonData\":[{\"active\":false,\"buttonAction\":\"eventmenu\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"itemIdIcon\":6244,\"name\":\"ClashEventButton\",\"order\":9,\"rcssClass\":\"clash-event\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"dailychallengemenu\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"itemIdIcon\":23,\"name\":\"DailyChallenge\",\"order\":10,\"rcssClass\":\"daily_challenge\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"openPiggyBank\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"name\":\"PiggyBankButton\",\"order\":20,\"rcssClass\":\"piggybank\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"showdungeonsui\",\"buttonTemplate\":\"DungeonEventButton\",\"counter\":0,\"counterMax\":20,\"name\":\"ScrollsPurchaseButton\",\"order\":30,\"rcssClass\":\"scrollbank\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"show_mailbox_ui\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"name\":\"MailboxButton\",\"order\":30,\"rcssClass\":\"mailbox\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"show_auction_ui\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"name\":\"AuctionButton\",\"order\":30,\"rcssClass\":\"auction\",\"text\":\"\"},{\"active\":false,\"buttonTemplate\":\"ActiveAuctionEventButton\",\"counter\":0,\"counterMax\":20,\"name\":\"ActiveAuctionButton\",\"order\":30,\"rcssClass\":\"activeauction\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"eventmenu\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"itemIdIcon\":6244,\"name\":\"ClashEventButton\",\"order\":21,\"rcssClass\":\"clash-event\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"show_bingo_ui\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"name\":\"WinterBingoButton\",\"order\":49,\"rcssClass\":\"wf-bingo\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"show_bingo_ui\",\"buttonTemplate\":\"BaseEventButton\",\"name\":\"UbiBingoButton\",\"order\":50,\"rcssClass\":\"ubi-bingo\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"winterrallymenu\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"name\":\"WinterRallyButton\",\"order\":50,\"rcssClass\":\"winter-rally\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"leaderboardBtnClicked\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"name\":\"AnniversaryLeaderboardButton\",\"order\":50,\"rcssClass\":\"anniversary-leaderboard\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"euphoriaBtnClicked\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"name\":\"AnniversaryEuphoriaButton\",\"order\":50,\"rcssClass\":\"anniversary-euphoria\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"openLnySparksPopup\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":5,\"name\":\"LnyButton\",\"order\":50,\"rcssClass\":\"cny\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"ShowValentinesQuestDialog\",\"buttonTemplate\":\"EventButtonWithCounter\",\"counter\":0,\"counterMax\":100,\"name\":\"ValentinesButton\",\"order\":50,\"rcssClass\":\"valentines_day\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"showegseeventui\",\"buttonTemplate\":\"EventButtonWithCounter\",\"counter\":0,\"counterMax\":20,\"name\":\"EasterButton\",\"order\":50,\"rcssClass\":\"easter_event\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"openStPatrickPiggyBank\",\"buttonTemplate\":\"BaseEventButton\",\"name\":\"StPatrickPBButton\",\"order\":50,\"rcssClass\":\"st_patrick_event\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"dailyrewardmenu\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":1,\"name\":\"CincoPinataButton\",\"order\":50,\"rcssClass\":\"cinco_pinata_event\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"show_fruit_mixer_dialog\",\"buttonTemplate\":\"BaseEventButton\",\"counter\":0,\"counterMax\":0,\"name\":\"SPP_TropicalFruitsButton\",\"order\":50,\"rcssClass\":\"spp_tropical_fruits\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"claimprogressbar\",\"buttonTemplate\":\"EventButtonWithCounter\",\"counter\":0,\"counterMax\":0,\"name\":\"SummerfestButton\",\"order\":50,\"rcssClass\":\"summerfest\",\"text\":\"\"},{\"active\":false,\"buttonAction\":\"claimprogressbar\",\"buttonTemplate\":\"EventButtonWithCounter\",\"counter\":0,\"counterMax\":15,\"name\":\"HalloweenButton\",\"order\":50,\"rcssClass\":\"halloween\",\"text\":\"\"}]}"
    });
}