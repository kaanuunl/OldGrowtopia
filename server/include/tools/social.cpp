#include "pch.hpp"
#include <ctime>
#include "social.hpp"

namespace social
{
    rows_t query(const std::string &sql)
    {
        rows_t out{};
        if (mysql_query(db, sql.c_str()))
        {
            std::fprintf(stderr, "[social] %s\n", mysql_error(db));
            return out;
        }
        if (MYSQL_RES *result = mysql_store_result(db))
        {
            const unsigned n = mysql_num_fields(result);
            while (MYSQL_ROW row = mysql_fetch_row(result))
            {
                std::vector<std::string> r(n);
                for (unsigned i = 0; i < n; ++i) r[i] = row[i] ? row[i] : "";
                out.push_back(std::move(r));
            }
            mysql_free_result(result);
        }
        return out;
    }

    bool exec(const std::string &sql)
    {
        if (!mysql_query(db, sql.c_str())) return true;
        std::fprintf(stderr, "[social] %s\n", mysql_error(db));
        return false;
    }

    std::string esc(const std::string &text)
    {
        std::string out(text.size() * 2 + 1, '\0');
        out.resize(mysql_real_escape_string(db, out.data(), text.c_str(), text.size()));
        return out;
    }

    static long long now() { return (long long)std::time(nullptr); }

    /* -------------------------- friends -------------------------- */

    std::vector<int> friends_of(int uid)
    {
        std::vector<int> out{};
        for (auto &r : query(std::format("SELECT friend_uid FROM friends WHERE uid = {} ORDER BY created_at", uid)))
            out.push_back(atoi(r[0].c_str()));
        return out;
    }

    bool are_friends(int a, int b)
    {
        return !query(std::format("SELECT 1 FROM friends WHERE uid = {} AND friend_uid = {} LIMIT 1", a, b)).empty();
    }

    std::vector<int> requests_to(int uid)
    {
        std::vector<int> out{};
        for (auto &r : query(std::format("SELECT from_uid FROM friend_requests WHERE to_uid = {} ORDER BY created_at", uid)))
            out.push_back(atoi(r[0].c_str()));
        return out;
    }

    bool request_friend(int from, int to)
    {
        if (from == to || from == 0 || to == 0) return false;
        if (!query(std::format("SELECT 1 FROM friend_requests WHERE from_uid = {} AND to_uid = {} LIMIT 1", to, from)).empty())
        {
            /* the other side had already asked: friends */
            exec(std::format("DELETE FROM friend_requests WHERE (from_uid = {0} AND to_uid = {1}) OR (from_uid = {1} AND to_uid = {0})", from, to));
            exec(std::format("INSERT IGNORE INTO friends (uid, friend_uid, created_at) VALUES ({0}, {1}, {2}), ({1}, {0}, {2})", from, to, now()));
            refresh_friend_entrances(from); refresh_friend_entrances(to);
            return true;
        }
        exec(std::format("INSERT IGNORE INTO friend_requests (from_uid, to_uid, created_at) VALUES ({}, {}, {})", from, to, now()));
        return false;
    }

    void remove_friend(int a, int b)
    {
        exec(std::format("DELETE FROM friends WHERE (uid = {0} AND friend_uid = {1}) OR (uid = {1} AND friend_uid = {0})", a, b));
        refresh_friend_entrances(a); refresh_friend_entrances(b);
    }

    void decline_request(int from, int to)
    {
        exec(std::format("DELETE FROM friend_requests WHERE from_uid = {} AND to_uid = {}", from, to));
    }

    /* --------------------------- guild --------------------------- */

    static std::optional<guild> guild_row(const std::string &where)
    {
        auto rows = query("SELECT id, name, statement, home_world, owner_uid, created_at FROM guilds WHERE " + where + " LIMIT 1");
        if (rows.empty()) return std::nullopt;
        auto &r = rows[0];
        return guild{ atoi(r[0].c_str()), r[1], r[2], r[3], atoi(r[4].c_str()), atoll(r[5].c_str()) };
    }

    std::optional<guild> guild_of(int uid)
    {
        return guild_row(std::format("id = (SELECT guild_id FROM guild_members WHERE uid = {} LIMIT 1)", uid));
    }

    std::optional<guild> guild_by_id(int id) { return guild_row(std::format("id = {}", id)); }

    int rank_of(int uid)
    {
        auto rows = query(std::format("SELECT `rank` FROM guild_members WHERE uid = {} LIMIT 1", uid));
        return rows.empty() ? -1 : atoi(rows[0][0].c_str());
    }

    std::vector<member> members_of(int guild_id)
    {
        std::vector<member> out{};
        for (auto &r : query(std::format("SELECT uid, `rank` FROM guild_members WHERE guild_id = {} ORDER BY `rank` DESC, joined_at", guild_id)))
            out.push_back({ atoi(r[0].c_str()), atoi(r[1].c_str()) });
        return out;
    }

    bool name_taken(const std::string &name)
    {
        return !query("SELECT 1 FROM guilds WHERE LOWER(name) = LOWER('" + esc(name) + "') LIMIT 1").empty();
    }

    /* Bumped on every guild membership change: the per-player rank cache (country_state) re-reads after it */
    static unsigned g_membership = 1;
    unsigned membership_generation() { return g_membership; }

    int create_guild(int owner, const std::string &name, const std::string &statement, const std::string &home_world)
    {
        ++g_membership;
        if (!exec(std::format("INSERT INTO guilds (name, statement, home_world, owner_uid, created_at) VALUES ('{}', '{}', '{}', {}, {})",
                esc(name), esc(statement), esc(home_world), owner, now()))) return 0;
        const int id = (int)mysql_insert_id(db);
        exec(std::format("DELETE FROM guild_invites WHERE uid = {}", owner));
        exec(std::format("INSERT INTO guild_members (guild_id, uid, `rank`, joined_at) VALUES ({}, {}, {}, {})", id, owner, (int)LEADER, now()));
        return id;
    }

    void invite(int guild_id, int uid, int from)
    {
        exec(std::format("INSERT IGNORE INTO guild_invites (guild_id, uid, from_uid, created_at) VALUES ({}, {}, {}, {})", guild_id, uid, from, now()));
    }

    std::vector<int> invites_for(int uid)
    {
        std::vector<int> out{};
        for (auto &r : query(std::format("SELECT guild_id FROM guild_invites WHERE uid = {} ORDER BY created_at", uid)))
            out.push_back(atoi(r[0].c_str()));
        return out;
    }

    bool accept_invite(int guild_id, int uid)
    {
        const char *why = nullptr;
        if (query(std::format("SELECT 1 FROM guild_invites WHERE guild_id = {} AND uid = {} LIMIT 1", guild_id, uid)).empty()) why = "no invite";
        else if (rank_of(uid) >= 0) why = "already in a guild";
        else if (!guild_by_id(guild_id)) why = "guild missing";
        else if ((int)members_of(guild_id).size() >= GUILD_MAX_MEMBERS) why = "guild full";
        if (why)
        {
            std::fprintf(stderr, "[guild] uid %d could not join %d: %s\n", uid, guild_id, why);
            return false;
        }
        exec(std::format("DELETE FROM guild_invites WHERE uid = {}", uid));
        ++g_membership;
        return exec(std::format("INSERT INTO guild_members (guild_id, uid, `rank`, joined_at) VALUES ({}, {}, {}, {})", guild_id, uid, (int)MEMBER, now()));
    }

    void decline_invite(int guild_id, int uid)
    {
        exec(std::format("DELETE FROM guild_invites WHERE guild_id = {} AND uid = {}", guild_id, uid));
    }

    void leave(int uid)
    {
        ++g_membership;
        exec(std::format("DELETE FROM guild_members WHERE uid = {}", uid));
    }

    void set_rank(int uid, int rank)
    {
        ++g_membership;
        exec(std::format("UPDATE guild_members SET `rank` = {} WHERE uid = {}", rank, uid));
    }

    void disband(int guild_id)
    {
        ++g_membership;
        exec(std::format("DELETE FROM guild_members WHERE guild_id = {}", guild_id));
        exec(std::format("DELETE FROM guild_invites WHERE guild_id = {}", guild_id));
        exec(std::format("DELETE FROM guilds WHERE id = {}", guild_id));
    }

    const char *rank_name(int rank)
    {
        switch (rank)
        {
            case LEADER: return "Leader";
            case CO_LEADER: return "Co-Leader";
            case ELDER: return "Elder";
        }
        return "Member";
    }
}
