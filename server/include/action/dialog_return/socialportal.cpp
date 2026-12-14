#include "pch.hpp"
#include "tools/create_dialog.hpp"
#include "tools/site_role.hpp"
#include "tools/social.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "action/dialog_return/area_lock.hpp"
#include "action/friends.hpp"

#include "socialportal.hpp"

/*
  SOCIAL PORTAL: FRIENDS AND GUILD.

  "Show Friends" used to be a fixed window that always showed "0 of 0", and
  "Create Guild" did nothing. Now, as in Growtopia:

    FRIENDS  "Add as friend" on a player with the wrench -> a request; when the
             other side adds you back you become friends. The list shows the
             online status; a notification arrives when a friend logs in.
    GUILD    Social Portal > Create Guild: name + description, in a world you
             own, 100,000 gems (free for staff). The leader and co-leaders
             invite with the wrench; the invitation is accepted from the Social
             Portal. Rank: Leader > Co-Leader > Elder > Member.

  The site only READS these tables (shows them in the panel); management is in
  the game.
*/

namespace
{
    ::peer *online_peer(int uid)
    {
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
            ::peer *other = static_cast<::peer*>(p.data);
            if (other->user_id == uid && !other->growid.empty()) return other;
        }
        return nullptr;
    }

    ENetPeer *online_enet(int uid)
    {
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
            if (static_cast<::peer*>(p.data)->user_id == uid) return &p;
        }
        return nullptr;
    }

    /* Role-coloured name (for an offline player the role comes from the database). */
    std::string name_with_role(int uid)
    {
        if (const ::peer *p = online_peer(uid)) return colored_name(p->growid, (::role)p->role);
        auto rows = social::query(std::format("SELECT growid, role FROM peer WHERE uid = {} LIMIT 1", uid));
        if (rows.empty()) return std::format("#{}", uid);
        return colored_name(rows[0][0], (::role)atoi(rows[0][1].c_str()));
    }

    void tell(ENetEvent &event, const std::string &text)
    {
        send_varlist(event.peer, { "OnTalkBubble", static_cast<::peer*>(event.peer->data)->netid, text, 0u, 1u });
    }

    bool valid_guild_name(const std::string &name)
    {
        if (name.size() < 3 || name.size() > 18) return false;
        return std::ranges::all_of(name, [](char c) { return std::isalnum((u_char)c); });
    }
}

/* ------------------------------- FRIENDS -------------------------------- */

/* Where a friend is: a world with a switched-on Signal Jammer shows as JAMMED! */
static std::string where_is(const ::peer &p)
{
    const std::string &name = p.recent_worlds.back();
    if (name.empty()) return "menu";
    auto w = std::ranges::find(worlds, name, &::world::name);
    return (w != worlds.end() && world_jammed(*w)) ? std::string{"`4JAMMED!``"} : name;
}

void show_friends(ENetEvent& event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::vector<int> list = social::friends_of(pPeer->user_id);
    const std::vector<int> requests = social::requests_to(pPeer->user_id);

    std::string online_rows{}, offline_rows{};
    int online = 0;
    for (int uid : list)
    {
        const ::peer *found = online_peer(uid);
        const ::peer *p = (found && !unlisted_for(*found, *pPeer)) ? found : nullptr; // @note invisible staff show as offline to players
        if (p) ++online;
        const std::string row = std::format("add_button|friend_{}|{} {}|noflags|0|0|\n",
            uid, name_with_role(uid), p ? std::format("`2(in `w{}``)``", where_is(*p)) : "`s(offline)``");
        (p ? online_rows : offline_rows) += row;
    }
    std::string request_rows{};
    for (int uid : requests)
        request_rows += std::format("add_button|accept_{}|`2Accept`` {}|noflags|0|0|\nadd_button|decline_{}|`4Decline`` {}|noflags|0|0|\n",
            uid, name_with_role(uid), uid, name_with_role(uid));

    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|{} of {} `wFriends Online``|left|1366|\n"
        "add_spacer|small|\n"
        "{}"
        "{}"
        "{}"
        "add_spacer|small|\n"
        "add_smalltext|Wrench a player and press `wAdd as friend`` to send a friend request.|left|\n"
        "add_button|back|Back|noflags|0|0|\n"
        "end_dialog|friends|Close||\n"
        "add_quick_exit|\n",
        online, list.size(),
        request_rows.empty() ? "" : "add_label|small|`wFriend requests:``|left\n" + request_rows + "add_spacer|small|\n",
        online_rows.empty() && offline_rows.empty() ? std::string{"add_textbox|`oYou don't have any friends yet.``|left|\n"} : online_rows + offline_rows,
        "") });
}

void friends_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string clicked = hPipe["buttonClicked"];

    if (clicked == "back") return action::friends(event, "");
    if (clicked.starts_with("accept_"))
    {
        const int uid = atoi(clicked.substr(7).c_str());
        const std::vector<int> pending = social::requests_to(pPeer->user_id);
        if (std::ranges::find(pending, uid) == pending.end()) return;
        social::request_friend(pPeer->user_id, uid);
        on::ConsoleMessage(event.peer, std::format("`3FRIEND ADDED:`` {} is now your friend!", name_with_role(uid)));
        if (ENetPeer *other = online_enet(uid))
            on::ConsoleMessage(other, std::format("`3FRIEND ADDED:`` {} accepted your friend request!", colored_name(pPeer->growid, (::role)pPeer->role)));
        return show_friends(event);
    }
    if (clicked.starts_with("decline_"))
    {
        social::decline_request(atoi(clicked.substr(8).c_str()), pPeer->user_id);
        return show_friends(event);
    }
    if (clicked.starts_with("friend_"))
    {
        const int uid = atoi(clicked.substr(7).c_str());
        if (!social::are_friends(pPeer->user_id, uid)) return;
        send_varlist(event.peer, { "OnDialogRequest", ::create_dialog()
            .set_default_color("`o")
            .add_label_with_icon("big", name_with_role(uid), 1366)
            .embed_data("friendID", uid)
            .add_spacer("small")
            .add_button("remove", "`4Remove as friend``")
            .add_button("back", "Back")
            .end_dialog("friend_options", "Close", "") });
        return;
    }
}

void friend_options_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const int uid = atoi(hPipe["friendID"].c_str());
    if (hPipe["buttonClicked"] == "remove" && social::are_friends(pPeer->user_id, uid))
    {
        social::remove_friend(pPeer->user_id, uid);
        on::ConsoleMessage(event.peer, std::format("`3FRIEND REMOVED:`` {} is no longer your friend.", name_with_role(uid)));
    }
    show_friends(event);
}

/* "Add as friend" in the wrench menu on a player. */
void add_friend(ENetEvent& event, ::peer &target)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (target.user_id == pPeer->user_id) return;
    if (social::are_friends(pPeer->user_id, target.user_id))
        return on::ConsoleMessage(event.peer, std::format("{} is already your friend.", colored_name(target.growid, (::role)target.role)));

    const bool now_friends = social::request_friend(pPeer->user_id, target.user_id);
    ENetPeer *other = online_enet(target.user_id);
    const std::string me = colored_name(pPeer->growid, (::role)pPeer->role);
    const std::string them = colored_name(target.growid, (::role)target.role);
    if (now_friends)
    {
        on::ConsoleMessage(event.peer, std::format("`3FRIEND ADDED:`` {} is now your friend!", them));
        if (other) on::ConsoleMessage(other, std::format("`3FRIEND ADDED:`` {} is now your friend!", me));
        return;
    }
    tell(event, std::format("`wFriend request sent to {}.``", them));
    if (other) on::ConsoleMessage(other, std::format("`3FRIEND REQUEST:`` {} wants to add you as a friend. Wrench them and press `wAdd as friend``, or open `wSocial Portal > Show Friends``.", me));
}

void remove_friend_of(ENetEvent& event, ::peer &target)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    social::remove_friend(pPeer->user_id, target.user_id);
    on::ConsoleMessage(event.peer, std::format("`3FRIEND REMOVED:`` {} is no longer your friend.", colored_name(target.growid, (::role)target.role)));
}

/* On login: notification to friends, pending requests and invitations. */
void social_login(ENetEvent& event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string me = colored_name(pPeer->growid, (::role)pPeer->role);
    for (int uid : social::friends_of(pPeer->user_id))
        if (ENetPeer *other = online_enet(uid))
            if (const ::peer *friend_ = static_cast<::peer*>(other->data);
                !unlisted_for(*pPeer, *friend_) && !quiet_login_for(*pPeer, *friend_)) // @note no alert from invisible staff, none from the developer to staff
                on::ConsoleMessage(other, std::format("`3FRIEND ALERT:`` {} has `2logged on``.", me));

    if (const auto req = social::requests_to(pPeer->user_id); !req.empty())
        on::ConsoleMessage(event.peer, std::format("`3You have `w{}`` pending friend request(s). Open `wSocial Portal > Show Friends``.", req.size()));
    if (const auto inv = social::invites_for(pPeer->user_id); !inv.empty() && social::rank_of(pPeer->user_id) < 0)
        on::ConsoleMessage(event.peer, std::format("`5You have `w{}`` guild invite(s). Open `wSocial Portal > Guild``.", inv.size()));
    if (auto g = social::guild_of(pPeer->user_id))
        on::ConsoleMessage(event.peer, std::format("`5[GUILD]`` Welcome back to `w{}``!", g->name));
}

/* --------------------------------- GUILD --------------------------------- */

void show_guild(ENetEvent& event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto g = social::guild_of(pPeer->user_id);

    if (!g)
    {
        std::string invites{};
        for (int id : social::invites_for(pPeer->user_id))
            if (auto inv = social::guild_by_id(id))
                invites += std::format("add_button|join_{0}|`2Join`` `w{1}``|noflags|0|0|\nadd_button|refuse_{0}|`4Decline`` `w{1}``|noflags|0|0|\n", id, inv->name);

        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wCreate a Guild``|left|5814|\n"
            "add_spacer|small|\n"
            "{}"
            "add_textbox|Create your own guild! You must be in a world you own; it becomes the guild's home world. Costs `2{}`` gems.|left|\n"
            "add_text_input|guild_name|Guild Name:||18|\n"
            "add_text_input|guild_statement|Guild Statement:||100|\n"
            "add_spacer|small|\n"
            "add_button|create|`wCreate Guild``|noflags|0|0|\n"
            "add_button|back|Back|noflags|0|0|\n"
            "end_dialog|guild|Close||\n",
            invites.empty() ? "" : "add_label|small|`wGuild invites:``|left\n" + invites + "add_spacer|small|\n",
            pPeer->role >= ::MODERATOR ? "0 (staff)" : std::format("{}", social::GUILD_COST_GEMS)) });
        return;
    }

    const int my_rank = social::rank_of(pPeer->user_id);
    const auto members = social::members_of(g->id);
    std::string rows{};
    for (const social::member &m : members)
        rows += std::format("add_button|member_{}|{} `o- {}`` {}|noflags|0|0|\n", m.uid, name_with_role(m.uid), social::rank_name(m.rank),
            online_peer(m.uid) ? "`2(online)``" : "`s(offline)``");

    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`w{}``|left|5814|\n"
        "add_textbox|{}|left|\n"
        "add_smalltext|Home world: `w{}`` - Members: `w{}``/{} - Your rank: `w{}``|left|\n"
        "add_spacer|small|\n"
        "add_label|small|`wMembers:``|left\n"
        "{}"
        "add_spacer|small|\n"
        "add_smalltext|Leaders and Co-Leaders can invite players by wrenching them.|left|\n"
        "{}"
        "add_button|back|Back|noflags|0|0|\n"
        "end_dialog|guild|Close||\n",
        g->name, g->statement.empty() ? "`oNo statement.``" : g->statement, g->home_world, members.size(), social::GUILD_MAX_MEMBERS,
        social::rank_name(my_rank), rows,
        my_rank == social::LEADER ? "add_button|disband|`4Disband Guild``|noflags|0|0|\n" : "add_button|leave|`4Leave Guild``|noflags|0|0|\n") });
}

void guild_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "back") return action::friends(event, "");

    auto g = social::guild_of(pPeer->user_id);
    const int my_rank = social::rank_of(pPeer->user_id);

    if (clicked == "create" && !g)
    {
        const std::string name = hPipe["guild_name"];
        std::string statement = hPipe["guild_statement"];
        if (statement.size() > 100) statement.resize(100);
        std::erase_if(statement, [](char c) { return c == '|' || c == '\n' || c == '`'; });

        auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
        if (!valid_guild_name(name)) return tell(event, "`wGuild name must be 3-18 letters or numbers.``");
        if (social::name_taken(name)) return tell(event, "`wThat guild name is taken.``");
        if (world == worlds.end() || world->owner != pPeer->user_id)
            return tell(event, "`wYou must be in a world you own to create a guild.``");
        const bool staff = pPeer->role >= ::MODERATOR;
        if (!staff && pPeer->gems < social::GUILD_COST_GEMS)
            return tell(event, std::format("`wYou need `2{}`` gems to create a guild.``", social::GUILD_COST_GEMS));

        if (!social::create_guild(pPeer->user_id, name, statement, world->name)) return tell(event, "`4Could not create the guild.``");
        if (!staff) { pPeer->gems -= social::GUILD_COST_GEMS; on::SetBux(event); }
        on::ConsoleMessage(event.peer, std::format("`5[GUILD]`` You created the guild `w{}``!", name));
        return show_guild(event);
    }
    if (clicked.starts_with("join_") && !g)
    {
        const int id = atoi(clicked.substr(5).c_str());
        if (!social::accept_invite(id, pPeer->user_id)) return tell(event, "`wThat invite is no longer valid (or the guild is full).``");
        if (auto joined = social::guild_by_id(id))
        {
            const std::string line = std::format("`5[GUILD]`` {} joined `w{}``!", colored_name(pPeer->growid, (::role)pPeer->role), joined->name);
            for (const social::member &m : social::members_of(id))
                if (ENetPeer *p = online_enet(m.uid)) on::ConsoleMessage(p, line);
        }
        return show_guild(event);
    }
    if (clicked.starts_with("refuse_"))
    {
        social::decline_invite(atoi(clicked.substr(7).c_str()), pPeer->user_id);
        return show_guild(event);
    }
    if (!g) return;

    if (clicked == "leave" && my_rank != social::LEADER)
    {
        social::leave(pPeer->user_id);
        on::ConsoleMessage(event.peer, std::format("`5[GUILD]`` You left `w{}``.", g->name));
        return;
    }
    if (clicked == "disband" && my_rank == social::LEADER)
    {
        const std::string line = std::format("`5[GUILD]`` `w{}`` has been disbanded.", g->name);
        for (const social::member &m : social::members_of(g->id))
            if (ENetPeer *p = online_enet(m.uid)) on::ConsoleMessage(p, line);
        social::disband(g->id);
        return;
    }
    if (clicked.starts_with("member_"))
    {
        const int uid = atoi(clicked.substr(7).c_str());
        const int their_rank = social::rank_of(uid);
        if (their_rank < 0 || social::guild_of(uid)->id != g->id) return;

        ::create_dialog d{};
        d.set_default_color("`o").add_label_with_icon("big", name_with_role(uid), 5814)
            .add_textbox(std::format("Rank: `w{}``", social::rank_name(their_rank)))
            .embed_data("memberID", uid).add_spacer("small");
        const bool can_manage = uid != pPeer->user_id && my_rank >= social::CO_LEADER && their_rank < my_rank;
        if (can_manage)
        {
            if (their_rank + 1 < my_rank) d.add_button("promote", "`2Promote``");
            if (their_rank > social::MEMBER) d.add_button("demote", "`4Demote``");
            d.add_button("kick", "`4Kick from Guild``");
        }
        d.add_button("back", "Back");
        send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("guild_member", "Close", "") });
    }
}

void guild_member_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string clicked = hPipe["buttonClicked"];
    const int uid = atoi(hPipe["memberID"].c_str());
    auto g = social::guild_of(pPeer->user_id);
    auto theirs = social::guild_of(uid);
    if (clicked == "back" || !g || !theirs || theirs->id != g->id || uid == pPeer->user_id) return show_guild(event);

    const int my_rank = social::rank_of(pPeer->user_id), their_rank = social::rank_of(uid);
    if (my_rank < social::CO_LEADER || their_rank >= my_rank) return show_guild(event);

    std::string line{};
    if (clicked == "promote" && their_rank + 1 < my_rank)
    {
        social::set_rank(uid, their_rank + 1);
        line = std::format("`5[GUILD]`` {} was promoted to `w{}``.", name_with_role(uid), social::rank_name(their_rank + 1));
    }
    else if (clicked == "demote" && their_rank > social::MEMBER)
    {
        social::set_rank(uid, their_rank - 1);
        line = std::format("`5[GUILD]`` {} was demoted to `w{}``.", name_with_role(uid), social::rank_name(their_rank - 1));
    }
    else if (clicked == "kick")
    {
        line = std::format("`5[GUILD]`` {} was kicked from `w{}``.", name_with_role(uid), g->name);
        for (const social::member &m : social::members_of(g->id))
            if (ENetPeer *p = online_enet(m.uid)) on::ConsoleMessage(p, line);
        social::leave(uid);
        return show_guild(event);
    }
    if (!line.empty())
        for (const social::member &m : social::members_of(g->id))
            if (ENetPeer *p = online_enet(m.uid)) on::ConsoleMessage(p, line);
    show_guild(event);
}

/* "Invite to Guild" in the wrench menu on a player. */
void invite_to_guild(ENetEvent& event, ::peer &target)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto g = social::guild_of(pPeer->user_id);
    if (!g || social::rank_of(pPeer->user_id) < social::CO_LEADER) return tell(event, "`wOnly guild Leaders and Co-Leaders can invite.``");
    if (social::rank_of(target.user_id) >= 0) return tell(event, "`wThat player is already in a guild.``");
    if ((int)social::members_of(g->id).size() >= social::GUILD_MAX_MEMBERS) return tell(event, "`wYour guild is full.``");

    social::invite(g->id, target.user_id, pPeer->user_id);
    tell(event, std::format("`wGuild invite sent to {}.``", colored_name(target.growid, (::role)target.role)));
    if (ENetPeer *other = online_enet(target.user_id))
        on::ConsoleMessage(other, std::format("`5[GUILD INVITE]`` {} invited you to join `w{}``. Open `wSocial Portal > Guild`` to accept.",
            colored_name(pPeer->growid, (::role)pPeer->role), g->name));
}

/*
  Social Portal > Trade History (Growtopia): the player's last trades, newest
  first - who with, in which world, what went each way (trade_log, written by
  action/trade.cpp when a trade completes).
*/
static void show_trade_history(ENetEvent &event)
{
    const ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const social::rows_t rows = social::query(std::format(
        "SELECT partner, world, gave, received, traded_at FROM trade_log WHERE uid = {} ORDER BY traded_at DESC, id DESC LIMIT 25", pPeer->user_id));
    std::string body{};
    for (const auto &r : rows)
    {
        const std::time_t at = (std::time_t)std::atoll(r[4].c_str());
        std::tm tm{};
        gmtime_r(&at, &tm);
        body += std::format(
            "add_label_with_icon|small|`wTraded with {}`` `o(in {}) - {:04d}-{:02d}-{:02d} {:02d}:{:02d} UTC``|left|242|\n"
            "add_smalltext|`4Gave:`` `o{}``|left|\n"
            "add_smalltext|`2Received:`` `o{}``|left|\n"
            "add_spacer|small|\n",
            r[0], r[1], tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, r[2], r[3]);
    }
    if (body.empty()) body = "add_textbox|`oYou haven't traded with anyone yet.``|left|\n";
    send_varlist(event.peer, { "OnDialogRequest",
        "set_default_color|`o\n"
        "add_label_with_icon|big|`wTrade History``|left|1366|\n"
        "add_spacer|small|\n" + body +
        "add_button|back|Back|noflags|0|0|\n"
        "add_quick_exit|\n"
        "end_dialog|trade_history|Close||\n" });
}

void socialportal(ENetEvent& event, const ::hPipe &hPipe)
{
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "showfriend") return show_friends(event);
    if (clicked == "showguild") return show_guild(event);
    if (clicked == "trade_history") return show_trade_history(event);
}
