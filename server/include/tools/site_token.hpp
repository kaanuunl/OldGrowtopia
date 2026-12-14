#pragma once

#include <string>

/*
    The site's signed login token + redirect token.

    In OldGrowtopia the accounts live ON THE SITE. The player first goes
    through the `/player/login/dashboard` page, the site verifies the account
    and issues a token signed with HMAC-SHA256, and the client sends it on the
    ENet connection as `ltoken`.

    The token is base64-encoded plain text; its last line is the signature:

        <the client's own raw block>
        growId|Founder
        userId|cmt6kljrq0000srxgm6o22o5n
        at|1788598811219
        sig|<hmac-sha256 hex>

    The signature is computed over EVERYTHING BEFORE the `sig|` line and is
    verified with the site's AUTH_SECRET. It carries NO password: the security
    comes entirely from the signature.

    TWO-STAGE LOGIN

    The Growtopia login uses two connections:

        1. the client sends `protocol|...|ltoken|<token>`
           -> the server presents itself with `OnSendToServer`, the client
              closes the connection
        2. the client reconnects AGAIN and sends
           `tankIDName|...|token|<n>|user|<n>`

    The second connection means a NEW peer object: the verification from the
    first one is not kept in memory. The token field inside `OnSendToServer`
    exists for exactly this reason - the client sends it back unchanged. In
    the original version it was a constant `0` there and no verification was
    done in the second stage.
*/
struct site_token
{
    std::string growid{};
    std::string user_id{}; // @note the cuid on the site
    /** Role name on the site: PLAYER | ADMIN | DEVELOPER */
    std::string role{};
    bool valid{false};
};

/**
 * Decodes the token and verifies its signature.
 *
 * @param encoded base64 token (the `ltoken` field)
 * @return if `valid` is false the login MUST BE REJECTED
 */
::site_token verify_site_token(const std::string& encoded);

/**
 * Creates a single-use token for the redirect.
 *
 * It goes to the client with `OnSendToServer` and comes back on the second
 * connection. Short-lived and SINGLE-USE: deleted when consumed.
 */
int make_pending_login(const std::string& growid, const std::string& site_user_id,
                       const std::string& role);

/**
 * Consumes the redirect token.
 *
 * @return true if the token is valid; `growid` and `site_user_id` are filled in.
 */
bool take_pending_login(int token, std::string& growid, std::string& site_user_id,
                        std::string& role);

/*
    RECONNECT AFTER A DISCONNECT (Growtopia "reconnect|1").

    When the connection drops the client says "Disconnected?! Will attempt to
    reconnect..." and sends the second-stage block (`tankIDName...`) AGAIN,
    with `reconnect|1` and the `user|` and `token|` from the last
    `OnSendToServer`; it goes back neither to the site nor to the first stage.
    Because the redirect token is single-use, this login was always rejected:
    a player who got disconnected could not return to the game.

    After a successful second stage the token is stored as a SESSION
    (`game_sessions`, valid even if the server restarts): if the same token +
    the same player identity come again within 12 hours, the login is
    accepted. When the account logs in anew, the old sessions are deleted.
*/

/** Saves the token of a successful login as a session. */
void remember_session(int token, const std::string& growid, int uid,
                      const std::string& site_user_id, const std::string& role);

/**
 * Resumes the session: true if the token is stored, has not expired and the
 * player identity (`user|`) matches; the account details are filled in.
 */
bool resume_session(int token, int uid, std::string& growid,
                    std::string& site_user_id, std::string& role);
