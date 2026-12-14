#include "pch.hpp"

#include <cstdlib>
#include <ctime>

#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"
#include "tools/site_role.hpp"
#include "tools/security.hpp"

#include "moderate.hpp"

namespace
{
    std::time_t now() { return std::time(nullptr); }

    /** See site_bridge.cpp - the name comes from the player, always escape it. */
    std::string esc(const std::string &text)
    {
        std::string out(text.size() * 2ull + 1ull, '\0');
        const u_long length = mysql_real_escape_string(db, out.data(), text.c_str(), (u_long)text.size());
        out.resize(length);
        return out;
    }

    /** Split on whitespace - the command line looks like "ban Name 60 reason". */
    std::vector<std::string> words(const std::string_view text)
    {
        std::vector<std::string> out{};
        std::size_t i = 0ull;
        while (i < text.size())
        {
            while (i < text.size() && std::isspace((u_char)text[i])) ++i;
            const std::size_t start = i;
            while (i < text.size() && !std::isspace((u_char)text[i])) ++i;
            if (i > start) out.emplace_back(text.substr(start, i - start));
        }
        return out;
    }

    struct target
    {
        bool found{false};
        std::string growid{};
        u_char role{};
    };

    /** Find the target in the database - the action also works on an OFFLINE player. */
    target find_target(const std::string &name)
    {
        target out{};

        const std::string query = std::format(
            "SELECT growid, role FROM peer WHERE LOWER(growid) = LOWER('{}') LIMIT 1", esc(name)
        );
        if (mysql_query(db, query.c_str())) return out;

        MYSQL_RES *result = mysql_store_result(db);
        if (!result) return out;

        if (MYSQL_ROW row = mysql_fetch_row(result); row && row[0])
        {
            out.found  = true;
            out.growid = row[0];
            out.role   = row[1] ? (u_char)std::atoi(row[1]) : (u_char)0;
        }
        mysql_free_result(result);
        return out;
    }

    void tell(ENetEvent &event, const std::string &message)
    {
        send_action(*event.peer, "log", std::format("msg|{}", message));
    }

    /** Connection of the target if they are in the game - nullptr otherwise. */
    ENetPeer *online_peer(const std::string &growid)
    {
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
            if (static_cast<::peer*>(p.data)->growid == growid) return &p;
        }
        return nullptr;
    }

    /**
     * Shared pre-checks.
     *
     * @param out_target the validated target
     * @return whether the action can be taken
     */
    bool authorize(ENetEvent &event, const std::vector<std::string> &argv, target &out_target)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);

        if (pPeer->role < MODERATOR)
        {
            tell(event, "`4Unknown command.`` Enter `$/?`` for a list of valid commands.");
            return false;
        }
        if (argv.size() < 2ull)
        {
            tell(event, std::format("`4Missing player.`` Usage: `$/{}`` player", argv.empty() ? "" : argv[0]));
            return false;
        }

        out_target = find_target(argv[1]);
        if (!out_target.found)
        {
            tell(event, std::format("`4No such player:`` `${}``", argv[1]));
            return false;
        }
        if (out_target.growid == pPeer->growid)
        {
            tell(event, "`4You can't do that to yourself.``");
            return false;
        }
        /*
          The rank rule is THE SAME as on the site: only against a lower rank.
          Staff cannot touch each other, nobody can touch the founder.
        */
        if (out_target.role >= pPeer->role)
        {
            tell(event, "`4You can't do that to someone of equal or higher rank.``");
            return false;
        }
        return true;
    }

    /** Is the third word a duration, or the first word of the reason? */
    bool has_duration(const std::vector<std::string> &argv)
    {
        return argv.size() >= 3ull && number(argv[2]);
    }

    /** Minutes -> end timestamp. Permanent if no duration was given or it is 0. */
    long long deadline(const std::vector<std::string> &argv)
    {
        if (!has_duration(argv)) return -1;

        const long long minutes = std::strtoll(argv[2].c_str(), nullptr, 10);
        return (minutes <= 0) ? -1 : (long long)now() + minutes * 60ll;
    }

    /**
     * Reason - must not get lost when it is written without a duration.
     *
     * With `/ban Name spam`, "spam" used to be taken for the duration and
     * swallowed; if the word is not a number, the reason starts there.
     */
    std::string reason_of(const std::vector<std::string> &argv)
    {
        std::string out{};
        for (std::size_t i = has_duration(argv) ? 3ull : 2ull; i < argv.size(); ++i)
        {
            if (!out.empty()) out += ' ';
            out += argv[i];
        }
        return out;
    }

    std::string human(long long until)
    {
        return (until < 0) ? "permanent" : std::format("{} minutes", (until - (long long)now() + 59ll) / 60ll);
    }
}

void ban(ENetEvent& event, const std::string_view text)
{
    const std::vector<std::string> argv = words(text);

    target who{};
    if (!authorize(event, argv, who)) return;

    const long long until = deadline(argv);
    const std::string reason = reason_of(argv);

    if (mysql_query(db, std::format(
        "UPDATE peer SET banned_until = {}, ban_reason = '{}' WHERE growid = '{}'",
        until, esc(reason), esc(who.growid)
    ).c_str())) return tell(event, "`4Ban could not be saved.``");
    security_record(*event.peer, "SERVER_BAN", std::format("target={}; until={}; reason={}", who.growid, until, reason), true);

    if (ENetPeer *p = online_peer(who.growid))
    {
        ::peer *pTarget = static_cast<::peer*>(p->data);
        pTarget->banned_until = until;
        pTarget->ban_reason = reason;

        security_present_ban(*p, until, reason); // @note Growtopia's warning, "The Ancient Ones" announcement, effect, disconnect
    }

    tell(event, std::format("`2{}`` banned - {}{}",
        who.growid, human(until), reason.empty() ? "" : std::format(" (`o{}``)", reason)));
}

void unban(ENetEvent& event, const std::string_view text)
{
    const std::vector<std::string> argv = words(text);

    target who{};
    if (!authorize(event, argv, who)) return;

    if (mysql_query(db, std::format(
        "UPDATE peer SET banned_until = 0, ban_reason = NULL WHERE growid = '{}'", esc(who.growid)
    ).c_str())) return tell(event, "`4Unban could not be saved.``");
    security_record(*event.peer, "SERVER_UNBAN", std::format("target={}", who.growid), true);

    tell(event, std::format("`2{}`` is no longer banned.", who.growid));
}

void mute(ENetEvent& event, const std::string_view text)
{
    const std::vector<std::string> argv = words(text);

    target who{};
    if (!authorize(event, argv, who)) return;

    const long long until = deadline(argv);

    if (mysql_query(db, std::format(
        "UPDATE peer SET muted_until = {} WHERE growid = '{}'", until, esc(who.growid)
    ).c_str())) return tell(event, "`4Mute could not be saved.``");
    security_record(*event.peer, "SERVER_MUTE", std::format("target={}; until={}", who.growid, until), true);

    /* Growtopia's mute is duct tape: everyone sees it on the mouth at once and the player's chat comes out muffled */
    if (ENetPeer *p = online_peer(who.growid))
    {
        ::peer *target = static_cast<::peer*>(p->data);
        target->muted_until = until;
        /* Growtopia's staff mute lines (Med, GTPS capture): the world reads the Ancients' line, the player a System warning */
        if (target->netid != 0)
        {
            const std::string line = std::format("`#** `$The Ancients `ohave used `#Mute `oon `w{}`o! `#**``", target->growid);
            peers(target->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &q) { on::ConsoleMessage(&q, line); });
        }
        on::ConsoleMessage(p, std::format("`wWarning from `4System`w: You've been `4MUTED `wfor {}``", human(until)));
        on::RefreshTape(*p);
    }

    tell(event, std::format("`2{}`` muted - {}", who.growid, human(until)));
}

void unmute(ENetEvent& event, const std::string_view text)
{
    const std::vector<std::string> argv = words(text);

    target who{};
    if (!authorize(event, argv, who)) return;

    if (mysql_query(db, std::format(
        "UPDATE peer SET muted_until = 0 WHERE growid = '{}'", esc(who.growid)
    ).c_str())) return tell(event, "`4Unmute could not be saved.``");
    security_record(*event.peer, "SERVER_UNMUTE", std::format("target={}", who.growid), true);

    if (ENetPeer *p = online_peer(who.growid))
    {
        static_cast<::peer*>(p->data)->muted_until = 0;
        on::RefreshTape(*p); // @note the tape comes off for everyone (a Duct Tape item still running keeps it)
    }

    tell(event, std::format("`2{}`` is no longer muted.", who.growid));
}

void kick(ENetEvent& event, const std::string_view text)
{
    const std::vector<std::string> argv = words(text);

    target who{};
    if (!authorize(event, argv, who)) return;

    ENetPeer *p = online_peer(who.growid);
    if (!p)
    {
        tell(event, std::format("`4{}`` is not in the game.", who.growid));
        return;
    }

    on::ConsoleMessage(p, "`4You were kicked from the server.``");
    enet_peer_disconnect_later(p, 0);
    security_record(*event.peer, "SERVER_KICK", std::format("target={}", who.growid), true);

    tell(event, std::format("`2{}`` was kicked.", who.growid));
}

void staff(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    const std::string site = pPeer->site_role.empty() ? "PLAYER" : pPeer->site_role;

    /*
      The colour is THE SAME as on the site: both the name and the example on
      this line come from the role - `site_role.cpp` is the single source.
    */
    tell(event, std::format(
        "`wYour role:`` {} `w({})``", colored_name(pPeer->growid, (::role)pPeer->role), site
    ));

    if (pPeer->role < MODERATOR) return;

    tell(event, "`wStaff commands:`` `$/serverban`` player minutes reason, `$/serverunban`` player, `$/mute`` player minutes, `$/unmute`` player, `$/serverkick`` player - or wrench the player.");
    tell(event, "`wWorld commands (any world):`` `$/kick`` `$/pull`` `$/ban`` (1 hour) `$/uba`` `$/kickall``");
}
