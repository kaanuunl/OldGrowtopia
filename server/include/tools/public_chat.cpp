#include "pch.hpp"
#include "database/db_async.hpp"
#include "public_chat.hpp"
#include <atomic>
#include <ctime>
#include <utility>

/*
  The site's record of public chat (the player page). Every statement runs on
  the background writer (database/db_async.hpp), never on the game loop: the
  status row used to be written every 2 s on the game thread, and on the VPS's
  disk such a write stalled for seconds, several times an hour - the whole game
  froze with it (live logs 2026-11-18..20: up to 44 s).
*/
namespace
{
    struct line { int uid; std::string growid, world, body; const char *kind; std::time_t at; };
    std::vector<line> pending;
    std::time_t flushed{}, reported{}, pruned{};
    unsigned dropped{};             // @note lost on the game's side: a full buffer or a full writer queue
    std::atomic<unsigned> failed{}; // @note batches the database refused (counted by the writer)

    /* The status row says the recorder is alive: the site's player page calls it healthy while it is under 30 s old */
    constexpr std::time_t STATUS_EVERY = 5;

    std::string quoted(const std::string &value)
    {
        std::string out(value.size() * 2 + 1, '\0');
        out.resize(mysql_real_escape_string(db, out.data(), value.data(), value.size())); // @note only reads the connection's character set
        return "'" + out + "'";
    }

    unsigned long long number(MYSQL *c, const std::string &query)
    {
        if (mysql_query(c, query.c_str())) return 0;
        MYSQL_RES *result = mysql_store_result(c);
        if (!result) return 0;
        MYSQL_ROW row = mysql_fetch_row(result);
        const unsigned long long value = row && row[0] ? std::strtoull(row[0], nullptr, 10) : 0;
        mysql_free_result(result);
        return value;
    }

    /*
      Seven days, at most the most recent 100,000 message IDs, in batches of
      500. A DELETE is sent only when something is due (reading costs nothing;
      an idle server used to send two writes every 10 s).
    */
    void prune(MYSQL *c, std::time_t now)
    {
        const std::time_t cutoff = now - 7 * 86400;
        if (number(c, std::format("SELECT EXISTS(SELECT 1 FROM game_public_chat WHERE occurred_at < {})", cutoff)))
            mysql_query(c, std::format("DELETE FROM game_public_chat WHERE occurred_at < {} ORDER BY occurred_at LIMIT 500", cutoff).c_str());
        if (const unsigned long long latest = number(c, "SELECT MAX(id) FROM game_public_chat"); latest > 100000)
            if (number(c, std::format("SELECT EXISTS(SELECT 1 FROM game_public_chat WHERE id <= {})", latest - 100000)))
                mysql_query(c, std::format("DELETE FROM game_public_chat WHERE id <= {} ORDER BY id LIMIT 500", latest - 100000).c_str());
    }
}

void public_chat::record(const ::peer &player, std::string_view text, kind type)
{
    if (!player.authenticated || player.silent || player.netid == 0 || player.recent_worlds.empty() || player.recent_worlds.back().empty() || text.empty()) return;
    if (pending.size() >= 512) { ++dropped; return; }
    // Binary storage accepts even malformed client UTF-8 without poisoning a whole batch.
    // The web view decodes it as text and React escapes it; no HTML is accepted.
    std::size_t end = std::min<std::size_t>(text.size(), 512);
    if (end < text.size()) while (end > 0 && (static_cast<unsigned char>(text[end]) & 0xc0) == 0x80) --end;
    pending.push_back({player.user_id, player.growid, player.recent_worlds.back(), std::string{text.substr(0, end)},
        type == kind::broadcast ? "BROADCAST" : type == kind::action ? "ACTION" : "WORLD", std::time(nullptr)});
}

void public_chat::tick(bool flush)
{
    const auto now = std::time(nullptr);
    if (!flush && now - flushed < 2) return;
    flushed = now;

    bool batch = false;
    if (!pending.empty())
    {
        std::string sql = "INSERT INTO game_public_chat(uid,growid,world,kind,body,occurred_at) VALUES ";
        for (const auto &entry : pending)
        {
            if (sql.back() != ' ') sql += ',';
            sql += std::format("({},{},{},{},{},{})", entry.uid, quoted(entry.growid), quoted(entry.world), quoted(entry.kind), quoted(entry.body), entry.at);
        }
        const auto count = static_cast<unsigned>(pending.size());
        pending.clear();
        batch = db_async::post([sql = std::move(sql), count](MYSQL *c)
        {
            if (mysql_query(c, sql.c_str()))
            {
                failed += count;
                std::fprintf(stderr, "[public-chat] batch unavailable (error %u); no message contents logged\n", mysql_errno(c));
            }
        });
        if (!batch) dropped += count;
    }

    if (batch || flush || dropped > 0 || now - reported >= STATUS_EVERY)
    {
        reported = now;
        const unsigned lost = std::exchange(dropped, 0u);
        if (!db_async::post([now, lost](MYSQL *c)
            {
                mysql_query(c, std::format("UPDATE game_public_chat_status SET last_flush_at={}, dropped=dropped+{} WHERE id=1", now, lost + failed.exchange(0)).c_str());
            }))
            dropped += lost;
    }

    if (now - pruned < 10) return;
    pruned = now;
    db_async::post([now](MYSQL *c) { prune(c, now); });
}
