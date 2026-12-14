#include "pch.hpp"
#include "security.hpp"
#include "security_network.hpp"
#include "security_address.hpp"
#include "anticheat.hpp"
#include "site_role.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/consumables.hpp"
#include "action/quit_to_exit.hpp"
#include <ctime>

namespace
{
    std::string quote(const std::string &value)
    {
        std::string out(value.size() * 2 + 1, '\0');
        out.resize(mysql_real_escape_string(db, out.data(), value.data(), value.size()));
        return "'" + out + "'";
    }
    long long scalar(const std::string &sql)
    {
        if (mysql_query(db, sql.c_str())) return 0;
        MYSQL_RES *result = mysql_store_result(db); if (!result) return 0;
        MYSQL_ROW row = mysql_fetch_row(result);
        const long long n = row && row[0] ? atoll(row[0]) : 0;
        mysql_free_result(result); return n;
    }
    ::peer *of(ENetPeer &peer) { return static_cast<::peer*>(peer.data); }

    /*
      DETECTOR RULES (security_rules, editable on /panel/admin/security).

      `proven` marks rules whose findings can prove a modified client; only
      those can count toward the automatic ban, and only in `enforce` mode.
      `review` records them for staff without consequences, `off` stops
      recording. The request itself is refused in every mode.
    */
    struct rule { const char *kind; const char *mode; bool proven; const char *description; };
    constexpr rule RULES[] = {
        {"FORGED_PACKET",           "enforce", true,  "Client sent a game packet that only the server sends"},
        {"FORGED_DIALOG",           "enforce", true,  "Answered a dialog the client was never shown"},
        {"DIALOG_TAMPERED",         "enforce", true,  "Dialog came back with changed hidden data (tile, item, player)"},
        {"ITEM_NOT_OWNED",          "enforce", true,  "Placed, dropped, traded or wore an item the account does not hold"},
        {"FORGED_STAFF_ITEM_GRANT", "enforce", true,  "Used the staff-only item creation dialog without staff rights"},
        {"REACH_HACK",              "enforce", true,  "Punched, built or wrenched far beyond reach"},
        {"ITEM_MAGNET",             "enforce", true,  "Collected dropped items from far away"},
        {"PUNCH_SPEED",             "review",  false, "High received punch/place rate (network bursts need staff review)"},
        {"PACKET_FLOOD",            "review",  false, "Packet flooding (connection closed; network bursts need staff review)"},
        {"SPEED_HACK",              "review",  false, "Moved faster than any game mechanic allows"},
        {"NOCLIP",                  "review",  false, "Moved through solid blocks"},
        {"INVALID_TILE",            "review",  false, "Requested tiles outside the world"},
        {"CLIENT_INTEGRITY",        "review",  false, "The game client reported its own anomaly check (signal only)"},
    };

    /* OnParticleEffect played where a banned player stood (see security_present_ban). */
    constexpr u_int BAN_PARTICLE = 46u;

    struct policy { bool enabled{true}; bool auto_ban{true}; int threshold{3}; int window{300}; int ban_seconds{86400}; };
    policy control{};
    std::unordered_map<std::string, std::string> modes{};
    std::time_t refreshed{};
    bool seeded{};

    std::string mode_of(const std::string &kind)
    {
        if (const auto it = modes.find(kind); it != modes.end()) return it->second;
        for (const rule &r : RULES) if (kind == r.kind) return r.mode;
        return "review";
    }

    void record(ENetPeer &peer, const std::string &kind, const std::string &detail, bool critical, bool proven)
    {
        const auto *p = of(peer); if (!p || !p->authenticated) return;
        const auto recorded_detail = security_network::detail(detail, security_network::observed_ip(peer.address), p->client_mac);
        const auto sql = std::format("INSERT INTO security_events(source,kind,severity,critical,uid,growid,actor,world,detail,high_confidence,occurred_at) VALUES('game',{},{},{},{},{},{},{},{},{},{})",
            quote(kind), quote(proven ? "HIGH" : critical ? "INFO" : "MEDIUM"), critical ? 1 : 0,
            p->user_id, quote(p->growid), quote(p->growid), quote(p->recent_worlds.back()), quote(recorded_detail), proven ? 1 : 0, std::time(nullptr));
        mysql_query(db, sql.c_str());
    }

    /* Online staff see proven findings, refused duplications and automatic bans in their console. */
    void alert_staff(::peer &offender, const std::string &kind, const std::string &detail)
    {
        const long long moment = anticheat::now_ms();
        long long &last = offender.ac.alerted_ms[kind];
        if (last != 0 && moment - last < 30'000) return;
        last = moment;

        const std::string line = std::format("`4[ANTI-CHEAT]`` `w{}`` `o{}``: {}", offender.growid, kind, detail.substr(0, 120));
        peers("", PEER_ALL, [&](ENetPeer &other) {
            const ::peer *staff = of(other);
            if (staff && staff->authenticated && staff->role >= MODERATOR && staff != &offender) on::ConsoleMessage(&other, line);
        });
    }
}

void security_refresh(bool force)
{
    const std::time_t moment = std::time(nullptr);
    if (!force && moment - refreshed < 30) return;
    refreshed = moment;

    if (!seeded)
    {
        /* Keep staff choices, except enforce is invalid for detectors now known to be heuristic. */
        bool ok = true;
        for (const rule &r : RULES)
            ok &= mysql_query(db, std::format(
                "INSERT INTO security_rules(kind,mode,proven,description) VALUES({},{},{},{}) "
                "ON DUPLICATE KEY UPDATE mode=IF(VALUES(proven)=0 AND mode='enforce','review',mode), proven=VALUES(proven), description=VALUES(description)",
                quote(r.kind), quote(r.mode), r.proven ? 1 : 0, quote(r.description)).c_str()) == 0;
        seeded = ok;
    }

    if (!mysql_query(db, "SELECT kind, mode FROM security_rules"))
        if (MYSQL_RES *result = mysql_store_result(db))
        {
            std::unordered_map<std::string, std::string> fresh{};
            while (MYSQL_ROW row = mysql_fetch_row(result))
            {
                if (!row[0] || !row[1]) continue;
                const std::string mode = row[1];
                if (mode == "enforce" || mode == "review" || mode == "off") fresh[row[0]] = mode;
            }
            mysql_free_result(result);
            modes = std::move(fresh);
        }

    if (!mysql_query(db, "SELECT enabled, auto_ban, threshold, window_seconds, ban_seconds FROM security_control WHERE id=1"))
        if (MYSQL_RES *result = mysql_store_result(db))
        {
            if (MYSQL_ROW row = mysql_fetch_row(result))
            {
                control.enabled     = row[0] && atoi(row[0]) != 0;
                control.auto_ban    = row[1] && atoi(row[1]) != 0;
                control.threshold   = std::clamp(row[2] ? atoi(row[2]) : 3, 3, 20);
                control.window      = std::clamp(row[3] ? atoi(row[3]) : 300, 60, 3600);
                control.ban_seconds = std::clamp(row[4] ? atoi(row[4]) : 86400, 3600, 604800);
            }
            mysql_free_result(result);
        }
}

void security_record(ENetPeer &peer, const std::string &kind, const std::string &detail, bool critical)
{
    record(peer, kind, detail, critical, false);
}

void security_alert(ENetPeer &peer, const std::string &kind, const std::string &detail)
{
    ::peer *p = of(peer); if (!p) return;
    record(peer, kind, detail, true, false);
    alert_staff(*p, kind, detail);
}

void security_violation(ENetPeer &peer, const std::string &kind, const std::string &detail, bool proven)
{
    auto *p = of(peer); if (!p || !p->authenticated) return;
    security_refresh();
    if (!control.enabled) return; // @note anti-cheat switched off on the website: requests are still refused, nothing is recorded

    const std::string mode = mode_of(kind);
    if (mode == "off") return;
    if (mode != "enforce") proven = false;
    // Rule mode cannot turn a heuristic (or an unknown detector) into ban evidence.
    if (proven && std::ranges::none_of(RULES, [&kind](const rule &r) { return kind == r.kind && r.proven; })) proven = false;

    /* One event per kind per second per account: a burst of forged packets is one finding, not hundreds. */
    static std::unordered_map<std::string, std::time_t> last;
    const auto moment = std::time(nullptr);
    const auto key = std::to_string(p->user_id) + ":" + kind;
    if (last[key] == moment) return; last[key] = moment;
    if (last.size() > 4096) std::erase_if(last, [moment](const auto &e) { return moment - e.second > 600; });

    record(peer, kind, detail, false, proven);
    if (proven) alert_staff(*p, kind, detail);

    // Lag, bounds, full backpacks and retries never qualify; staff are never banned automatically.
    if (!proven || p->role >= MODERATOR || p->is_banned() || !control.auto_ban) return;
    // Ignore legacy evidence from rules that are now known to be heuristic.
    const long long count = scalar(std::format("SELECT COUNT(*) FROM security_events e JOIN security_rules r ON r.kind=e.kind AND r.proven=1 WHERE e.uid={} AND e.source='game' AND e.high_confidence=1 AND e.occurred_at>{}", p->user_id, moment - control.window));
    if (count < control.threshold) return;

    /* Repeat offenders: every earlier automatic ban doubles the length, up to 30 days. */
    const long long previous = scalar(std::format("SELECT COUNT(*) FROM security_events WHERE uid={} AND kind='AUTO_BAN'", p->user_id));
    const long long duration = std::min<long long>((long long)control.ban_seconds << std::min<long long>(previous, 6), 30LL * 86400);
    const long long until = (long long)moment + duration;
    const std::string reason = "Anti-cheat: " + kind;

    if (mysql_query(db, std::format("UPDATE peer SET banned_until={},ban_reason={} WHERE uid={} AND role=0", until, quote(reason), p->user_id).c_str())) return;
    if (mysql_affected_rows(db) != 1) return;
    p->banned_until = until;
    p->ban_reason = reason;
    record(peer, "AUTO_BAN", std::format("{}; evidence={} proven events in {}s; earlier automatic bans={}; duration={}s",
        reason, count, control.window, previous, duration), true, false);
    alert_staff(*p, "AUTO_BAN", std::format("banned for {} ({})", security_ban_span(until), kind));
    security_present_ban(peer, until, reason);
}

std::string security_ban_span(long long until)
{
    if (until < 0) return "730 days"; // @note Growtopia shows permanent bans as 730 days
    const long long left = std::max<long long>(0, until - (long long)std::time(nullptr));
    const auto unit = [](long long n, std::string_view name) { return std::format("{} {}{}", n, name, n == 1 ? "" : "s"); };
    const long long days = left / 86400, hours = (left % 86400) / 3600;
    if (days > 0) return hours > 0 ? unit(days, "day") + ", " + unit(hours, "hour") : unit(days, "day");
    if (hours > 0) return unit(hours, "hour");
    return unit(std::max<long long>(1, (left + 59) / 60), "minute");
}

void security_present_ban(ENetPeer &target, long long until, const std::string &reason)
{
    ::peer *p = of(target); if (!p) return;
    const std::string span = security_ban_span(until);

    send_varlist(&target, { "OnAddNotification", "interface/atomic_button.rttex",
        std::format("`wWarning from `4System``: You've been `4BANNED`` from Growtopia for {}.", span), "audio/hub_open.wav", 0u });
    on::ConsoleMessage(&target, std::format("`oWarning from `4System``: You've been `4BANNED`` from Growtopia for {}.{}",
        span, reason.empty() ? "" : std::format(" Reason: `w{}``", reason)));

    /* Everyone in the world sees the ban strike where the player stood. */
    const std::string world = p->recent_worlds.back();
    if (p->netid != 0 && !world.empty())
    {
        const CL_Vec2f at{ p->pos.x + 16.0f, p->pos.y + 16.0f };
        /* Growtopia's in-world line (the wiki's "Ban" mod): "** The Ancients have used Ban on <name>! **" */
        const std::string here = std::format("`#** `$The Ancients `ohave used `#Ban `oon `w{}`o! `#**``", p->growid);
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &other) {
            on::ConsoleMessage(&other, here);
            send_varlist(&other, { "OnParticleEffect", BAN_PARTICLE, at, 0.0f, 0.0f });
            send_varlist(&other, { "OnPlayPositioned", "audio/explode.wav" }, p->netid);
        });
    }

    const std::string line = std::format("`#**`` `$The Ancient Ones`` have `4banned`` `w{}`` `#**`` (`4/rules`` to see the rules!)", p->growid);
    peers("", PEER_ALL, [&](ENetPeer &other) {
        const ::peer *o = of(other);
        if (o && o->authenticated) on::ConsoleMessage(&other, line);
    });
    enet_peer_disconnect_later(&target, 0);
}

void poll_site_broadcasts()
{
    static std::time_t last{};
    const auto moment = std::time(nullptr); if (last == moment) return; last = moment;
    if (mysql_query(db, "SELECT id,message,author,role,world FROM broadcast_queue WHERE status='PENDING' ORDER BY id LIMIT 8")) return;
    MYSQL_RES *result = mysql_store_result(db); if (!result) return;
    std::vector<std::array<std::string, 5>> requests;
    while (MYSQL_ROW row = mysql_fetch_row(result)) {
        std::array<std::string, 5> request;
        for (int i = 0; i < 5; ++i) request[i] = row[i] ? row[i] : "";
        requests.push_back(std::move(request));
    }
    mysql_free_result(result);
    for (const auto &request : requests)
    {
        const long long id = atoll(request[0].c_str());
        const int role = atoi(request[3].c_str());
        if (role < MODERATOR || request[1].empty()) { mysql_query(db, std::format("UPDATE broadcast_queue SET status='FAILED',processed_at={} WHERE id={}", moment, id).c_str()); continue; }
        if (mysql_query(db, std::format("UPDATE broadcast_queue SET status='SENT',processed_at={} WHERE id={} AND status='PENDING'", moment, id).c_str()) || !mysql_affected_rows(db)) continue;
        const auto message = std::format("CP:0_PL:0_OID:_CT:[SB]_ `5** from ({}```5) in [```${}```5] ** : ``{}``",
            colored_name(request[2], (::role)role), request[4].empty() ? "WEBSITE" : request[4], colored_message(request[1], (::role)role));
        peers("", PEER_ALL, [&](ENetPeer &peer) { on::ConsoleMessage(&peer, message); });
    }
}

/*
  STAFF ACTIONS FROM THE WEBSITE (staff_queue): kick, freeze, unfreeze, nuke and
  unnuke, asked for on the website's user list. The website checks the ranks;
  the game checks them again: a row from below moderator, or over a player of
  the same or a higher rank, fails. Each row ends DONE, OFFLINE (the player is
  not in the game) or FAILED, with a short note the website shows.
*/
void poll_site_staff_actions()
{
    static std::time_t last{};
    const auto moment = std::time(nullptr); if (last == moment) return; last = moment;
    if (mysql_query(db, "SELECT id,action,growid,world,seconds,actor,role FROM staff_queue WHERE status='PENDING' ORDER BY id LIMIT 8")) return;
    MYSQL_RES *result = mysql_store_result(db); if (!result) return;
    std::vector<std::array<std::string, 7>> requests;
    while (MYSQL_ROW row = mysql_fetch_row(result)) {
        std::array<std::string, 7> request;
        for (int i = 0; i < 7; ++i) request[i] = row[i] ? row[i] : "";
        requests.push_back(std::move(request));
    }
    mysql_free_result(result);

    const auto lower = [](std::string s) { std::ranges::transform(s, s.begin(), [](u_char c) { return (char)std::tolower(c); }); return s; };
    for (const auto &request : requests)
    {
        const long long id = atoll(request[0].c_str());
        const std::string &action = request[1];
        const int role = atoi(request[6].c_str()), seconds = std::clamp(atoi(request[4].c_str()), 0, 86400);
        const std::string actor = request[5];
        /* @note the notes are fixed words (no user text), so they go into the query as they are */
        const auto finish = [&](const char *status, const char *note) {
            mysql_query(db, std::format("UPDATE staff_queue SET status='{}',note='{}',processed_at={} WHERE id={}", status, note, moment, id).c_str());
        };
        if (mysql_query(db, std::format("UPDATE staff_queue SET status='WORKING' WHERE id={} AND status='PENDING'", id).c_str()) || !mysql_affected_rows(db)) continue;
        if (role < MODERATOR) { finish("FAILED", "not staff"); continue; }

        if (action == "KICK" || action == "FREEZE" || action == "UNFREEZE")
        {
            ENetPeer *target = nullptr;
            const std::string wanted = lower(request[2]);
            for (ENetPeer &p : std::span(host->peers, host->peerCount))
                if (p.state == ENET_PEER_STATE_CONNECTED && p.data && lower(static_cast<::peer*>(p.data)->growid) == wanted) { target = &p; break; }
            if (!target) { finish("OFFLINE", "not in the game"); continue; }
            ::peer &other = *static_cast<::peer*>(target->data);
            if (other.role >= role) { finish("FAILED", "same or higher rank"); continue; }

            if (action == "KICK")
            {
                on::ConsoleMessage(target, "`4You were kicked from the server.``");
                enet_peer_disconnect_later(target, 0);
            }
            else if (action == "FREEZE")
            {
                add_mod(*target, mod_kind::FROZEN, 0, seconds > 0 ? seconds : 300);
                on::ConsoleMessage(target, "`1You were frozen by a moderator.``");
            }
            else
            {
                for (::timed_mod &m : other.timed_mods) if (m.kind == mod_kind::FROZEN) m.until = 0;
                expire_mods(*target);
            }
            finish("DONE", "");
            continue;
        }

        if (action == "NUKE" || action == "UNNUKE")
        {
            std::string name = request[3];
            std::ranges::transform(name, name.begin(), [](u_char c) { return (char)std::toupper(c); });
            if (name.empty() || name.size() > 24 || !std::ranges::all_of(name, [](u_char c) { return std::isalnum(c); })) { finish("FAILED", "bad world name"); continue; }
            if (action == "NUKE" && name == "START") { finish("FAILED", "START cannot be nuked"); continue; }
            const bool nuke = action == "NUKE";

            if (auto it = std::ranges::find(worlds, name, &::world::name); it != worlds.end())
            {
                if ((it->nuked != 0) == nuke) { finish("FAILED", nuke ? "already nuked" : "not nuked"); continue; }
                it->nuked = nuke ? (int)moment : 0;
                it->nuked_by = nuke ? actor : "";
                it->save();
                if (nuke)
                    for (ENetPeer *p : peers(name, PEER_SAME_WORLD))
                    {
                        ::peer *other = static_cast<::peer*>(p->data);
                        if (!other || other->role >= MODERATOR) continue;
                        on::ConsoleMessage(p, "`4This world was nuked by a moderator.`` Play nice, everybody!");
                        send_varlist(p, { "OnTextOverlay", "`4This world has been nuked.``" });
                        ENetEvent fake{ .peer = p };
                        action::quit_to_exit(fake, "", false);
                    }
            }
            else
            {
                if (!::world::exists(name)) { finish("FAILED", "no such world"); continue; }
                ::hStmt hStmt{ nuke ? "UPDATE world SET nuked = ?, nuked_by = ? WHERE name = ? AND nuked = 0" : "UPDATE world SET nuked = 0, nuked_by = '' WHERE name = ? AND nuked <> 0" };
                if (nuke)
                {
                    int at = (int)moment;
                    MYSQL_BIND params[3] = { make_bind_in(at), make_bind_in(actor), make_bind_in(name) };
                    hStmt.bind_param(params);
                }
                else
                {
                    MYSQL_BIND param = make_bind_in(name);
                    hStmt.bind_param(&param);
                }
                hStmt.execute();
                if (mysql_stmt_affected_rows(hStmt.pStmt) != 1) { finish("FAILED", nuke ? "already nuked" : "not nuked"); continue; }
            }
            if (nuke)
            {
                const std::string line = std::format("`o>> `4{}`` `4was nuked from orbit``. `oIt's the only way to be sure. Play nice, everybody!``", name);
                peers("", PEER_ALL, [&line](ENetPeer &p) {
                    const ::peer *other = static_cast<::peer*>(p.data);
                    if (other && !other->growid.empty()) on::ConsoleMessage(&p, line);
                });
            }
            finish("DONE", "");
            continue;
        }
        finish("FAILED", "unknown action");
    }
}
