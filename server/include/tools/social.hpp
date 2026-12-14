#pragma once

#include <optional>
#include <string>
#include <vector>

/*
  FRIENDS AND GUILDS - managed in the game, the site only reads.

  Tables (database.cpp): friends, friend_requests, guilds,
  guild_members, guild_invites. The site reads the same tables and
  shows them in the panel (src/lib/game-social.ts).
*/

namespace social
{
    /* --- helpers --- */
    using rows_t = std::vector<std::vector<std::string>>;
    rows_t query(const std::string &sql);
    bool exec(const std::string &sql);
    std::string esc(const std::string &text);

    /* --- friends --- */
    std::vector<int> friends_of(int uid);
    bool are_friends(int a, int b);
    std::vector<int> requests_to(int uid);
    /** @return true: both sides asked, they are friends now; false: the request was sent */
    bool request_friend(int from, int to);
    void remove_friend(int a, int b);
    void decline_request(int from, int to);

    /* --- guild --- */
    enum rank : int { MEMBER = 0, ELDER = 1, CO_LEADER = 2, LEADER = 3 };
    constexpr int GUILD_COST_GEMS = 100000;
    constexpr int GUILD_MAX_MEMBERS = 20;

    struct guild
    {
        int id{};
        std::string name{}, statement{}, home_world{};
        int owner{};
        long long created_at{};
    };
    struct member { int uid{}; int rank{}; };

    std::optional<guild> guild_of(int uid);
    std::optional<guild> guild_by_id(int id);
    int rank_of(int uid);                 // @note -1 = not in a guild
    /** Changes on every guild membership change (callers cache rank_of against it). */
    unsigned membership_generation();
    std::vector<member> members_of(int guild_id);
    bool name_taken(const std::string &name);
    int create_guild(int owner, const std::string &name, const std::string &statement, const std::string &home_world);
    void invite(int guild_id, int uid, int from);
    std::vector<int> invites_for(int uid); // @note guild ids
    bool accept_invite(int guild_id, int uid);
    void decline_invite(int guild_id, int uid);
    void leave(int uid);
    void set_rank(int uid, int rank);
    void disband(int guild_id);

    const char *rank_name(int rank);
}
