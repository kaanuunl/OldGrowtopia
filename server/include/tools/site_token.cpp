#include "pch.hpp"

#include <openssl/hmac.h>
#include <openssl/evp.h>
#include <openssl/rand.h>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <map>
#include <mutex>
#include <random>

#include "string.hpp"
#include "site_token.hpp"

namespace
{
    /** The token is invalid after this duration - the SAME value as the site. */
    constexpr long long TOKEN_MAX_AGE_MS = 60ll * 60ll * 1000ll;

    /** Marker of the `sig|` line. */
    const std::string SIG_MARKER = "\nsig|";

    /**
     * Signing key.
     *
     * Must be THE SAME as the site's. It arrives as an environment variable
     * from the pm2 definition (see ecosystem.config.cjs); if it is empty, no
     * token is accepted - it is better to let nobody in than to silently let
     * everybody in.
     */
    std::string auth_secret()
    {
        const char* env = std::getenv("AUTH_SECRET");
        return env ? std::string{ env } : std::string{};
    }

    /** Converts a byte array to lowercase hexadecimal. */
    std::string to_hex(const unsigned char* data, unsigned int len)
    {
        static const char* digits = "0123456789abcdef";
        std::string out;
        out.reserve(len * 2u);
        for (unsigned int i = 0u; i < len; ++i)
        {
            out.push_back(digits[(data[i] >> 4) & 0x0F]);
            out.push_back(digits[data[i] & 0x0F]);
        }
        return out;
    }

    /**
     * Compares two signatures WITHOUT LEAKING TIMING.
     *
     * A normal comparison stops at the first differing byte; an attacker can
     * find the signature byte by byte by measuring the time.
     */
    bool safe_equal(const std::string& a, const std::string& b)
    {
        if (a.size() != b.size()) return false;
        unsigned char diff = 0u;
        for (std::size_t i = 0ull; i < a.size(); ++i)
            diff |= static_cast<unsigned char>(a[i] ^ b[i]);
        return diff == 0u;
    }

    // Reject ambiguous authority fields even when an old website signed the payload.
    bool authority_fields(const std::string &payload, std::map<std::string, std::string> &out)
    {
        for (std::size_t at = 0; at <= payload.size();)
        {
            const auto end = payload.find('\n', at);
            const std::string line = payload.substr(at, end == std::string::npos ? end : end - at);
            const auto bar = line.find('|');
            const std::string key = line.substr(0, bar);
            if (key == "growId" || key == "userId" || key == "role" || key == "at" || key == "sessionVersion" || key == "sig")
            {
                if (bar == std::string::npos || key == "sig" || !out.emplace(key, line.substr(bar + 1)).second) return false;
            }
            if (end == std::string::npos) break;
            at = end + 1;
        }
        return true;
    }

    bool identity(const std::string &value, std::size_t min, std::size_t max, bool hyphen)
    {
        return value.size() >= min && value.size() <= max && std::ranges::all_of(value, [hyphen](unsigned char c) {
            return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || (hyphen && c == '-');
        });
    }

    bool decimal(const std::string &value)
    {
        return !value.empty() && std::ranges::all_of(value, [](unsigned char c) { return c >= '0' && c <= '9'; });
    }

}

::site_token verify_site_token(const std::string& encoded)
{
    ::site_token token{};

    const std::string secret = auth_secret();
    if (secret.empty() || encoded.size() > 32768) return token;

    const std::string decoded = base64_decode(encoded);
    if (decoded.empty()) return token;

    const std::size_t cut = decoded.rfind(SIG_MARKER);
    if (cut == std::string::npos) return token;

    const std::string payload = decoded.substr(0ull, cut);
    std::string signature = decoded.substr(cut + SIG_MARKER.size());

    // Strip trailing spaces/newlines
    while (!signature.empty() &&
           (signature.back() == '\n' || signature.back() == '\r' || signature.back() == ' '))
        signature.pop_back();

    unsigned char digest[EVP_MAX_MD_SIZE]{};
    unsigned int digest_len = 0u;

    if (!HMAC(EVP_sha256(),
              secret.data(), static_cast<int>(secret.size()),
              reinterpret_cast<const unsigned char*>(payload.data()), payload.size(),
              digest, &digest_len))
        return token;

    if (!safe_equal(signature, to_hex(digest, digest_len))) return token;

    std::map<std::string, std::string> authority;
    if (!authority_fields(payload, authority)) return token;
    const std::string growid = authority["growId"], user_id = authority["userId"], at = authority["at"];
    const std::string role = authority["role"];
    if (!identity(growid, 3, 18, false) || !identity(user_id, 1, 128, true) || !decimal(at)) return token;
    if (!role.empty() && role != "PLAYER" && role != "ADMIN" && role != "DEVELOPER" && role != "FOUNDER") return token;
    if (authority.contains("sessionVersion") && !decimal(authority["sessionVersion"])) return token;

    long long issued = 0ll;
    try { issued = std::stoll(at); }
    catch (...) { return token; }

    const long long now = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::system_clock::now().time_since_epoch()).count();

    // A future-dated token is rejected too: the lifetime must not be extendable by changing the clock
    if (issued > now + 60000ll) return token;
    if (now - issued > TOKEN_MAX_AGE_MS) return token;

    token.growid = growid;
    token.user_id = user_id;
    token.role = role; // Empty roles remain compatible with older player tokens.
    token.valid = true;
    return token;
}

/* ------------------------------------------------------------------ */
/* Redirect token                                                      */
/* ------------------------------------------------------------------ */

namespace
{
    struct pending_login
    {
        std::string growid;
        std::string site_user_id;
        std::string role;
        long long created_ms;
    };

    /** The token is useless after this duration - a redirect takes seconds. */
    constexpr long long PENDING_MAX_AGE_MS = 60ll * 1000ll;

    std::map<int, ::pending_login> gPending{};
    std::mutex gPending_mutex{};

    long long now_ms()
    {
        return std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::system_clock::now().time_since_epoch()).count();
    }

    /** Discards expired records - so the store does not grow without limit. */
    void sweep_expired(long long now)
    {
        for (auto it = gPending.begin(); it != gPending.end(); )
        {
            if (now - it->second.created_ms > PENDING_MAX_AGE_MS) it = gPending.erase(it);
            else ++it;
        }
    }
}

int make_pending_login(const std::string& growid, const std::string& site_user_id,
                       const std::string& role)
{

    /* The unsigned value goes to the client as an int; it must be positive and non-zero. */


    const long long now = now_ms();
    std::lock_guard<std::mutex> guard{ gPending_mutex };
    sweep_expired(now);

    int token = 0;
    do {
        unsigned int random{};
        if (RAND_bytes(reinterpret_cast<unsigned char*>(&random), sizeof(random)) != 1) return 0;
        token = (int)(random & 0x7fffffff);
    } while (token == 0 || gPending.contains(token));

    gPending[token] = ::pending_login{ growid, site_user_id, role, now };
    return token;
}

bool take_pending_login(int token, std::string& growid, std::string& site_user_id,
                        std::string& role)
{
    if (token == 0) return false;

    const long long now = now_ms();
    std::lock_guard<std::mutex> guard{ gPending_mutex };
    sweep_expired(now);

    const auto it = gPending.find(token);
    if (it == gPending.end()) return false;

    growid = it->second.growid;
    site_user_id = it->second.site_user_id;
    role = it->second.role;
    gPending.erase(it); /* SINGLE USE */
    return true;
}

/* ------------------------------------------------------------------ */
/* Reconnect session                                                   */
/* ------------------------------------------------------------------ */

namespace
{
    /** An unused session is invalid after this duration. */
    constexpr long long SESSION_MAX_IDLE_S = 12ll * 60ll * 60ll;

    long long now_s()
    {
        return std::chrono::duration_cast<std::chrono::seconds>(
            std::chrono::system_clock::now().time_since_epoch()).count();
    }

    std::string esc_sql(const std::string &text)
    {
        std::string out(text.size() * 2ull + 1ull, '\0');
        const u_long length = mysql_real_escape_string(db, out.data(), text.c_str(), (u_long)text.size());
        out.resize(length);
        return out;
    }
}

void remember_session(int token, const std::string& growid, int uid,
                      const std::string& site_user_id, const std::string& role)
{
    if (token == 0 || growid.empty()) return;
    const long long now = now_s();
    /* The account's old sessions and expired ones are deleted */
    mysql_query(db, std::format("DELETE FROM game_sessions WHERE growid = '{}' OR last_used < {}",
        esc_sql(growid), now - SESSION_MAX_IDLE_S).c_str());
    mysql_query(db, std::format(
        "REPLACE INTO game_sessions (token, growid, uid, site_user_id, site_role, last_used) VALUES ({}, '{}', {}, '{}', '{}', {})",
        token, esc_sql(growid), uid, esc_sql(site_user_id), esc_sql(role), now).c_str());
}

bool resume_session(int token, int uid, std::string& growid,
                    std::string& site_user_id, std::string& role)
{
    if (token == 0) return false;
    const long long now = now_s();
    if (mysql_query(db, std::format(
            "SELECT s.growid, s.uid, s.site_user_id, p.role FROM game_sessions s JOIN peer p ON p.uid = s.uid AND p.growid = s.growid WHERE s.token = {} AND s.last_used >= {} LIMIT 1",
            token, now - SESSION_MAX_IDLE_S).c_str())) return false;
    MYSQL_RES *result = mysql_store_result(db);
    if (!result) return false;

    bool ok = false;
    if (MYSQL_ROW row = mysql_fetch_row(result); row && row[0])
    {
        const int stored_uid = row[1] ? std::atoi(row[1]) : 0;
        if (stored_uid > 0 && stored_uid == uid) // @note the token alone is not enough: the player identity must match too
        {
            growid = row[0];
            site_user_id = row[2] ? row[2] : "";
            const int current_role = row[3] ? atoi(row[3]) : 0;
            role = current_role >= FOUNDER ? "FOUNDER" : current_role >= DEVELOPER ? "DEVELOPER" : current_role == MODERATOR ? "ADMIN" : "PLAYER";
            ok = true;
        }
    }
    mysql_free_result(result);
    if (ok) mysql_query(db, std::format("UPDATE game_sessions SET last_used = {} WHERE token = {}", now, token).c_str());
    return ok;
}
