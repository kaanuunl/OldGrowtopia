#include "pch.hpp"
#include "action/quit.hpp"
#include "connect.hpp"

#include <cstdlib>
#include <cstring>

namespace
{
    /*
      One address may not take the whole server: the host has 50 slots, and
      without a limit a single script could hold all of them. A player uses at
      most two connections while logging in (the redirect), so 4 leaves room
      for a household behind the same router. GAME_MAX_CONNECTIONS_PER_IP
      overrides it (the test stacks connect every session from one address).
    */
    int max_per_address()
    {
        static const int limit = [] {
            const char *raw = std::getenv("GAME_MAX_CONNECTIONS_PER_IP");
            const int n = raw ? std::atoi(raw) : 0;
            return n > 0 ? n : 4;
        }();
        return limit;
    }

    bool same_address(const ENetAddress &a, const ENetAddress &b)
    {
        if (a.type != b.type) return false;
        return std::memcmp(&a.host, &b.host, a.type == ENET_ADDRESS_TYPE_IPV4 ? 4 : sizeof(a.host)) == 0;
    }

    int connections_from(const ENetPeer &newcomer)
    {
        int n = 0;
        for (const ENetPeer &other : std::span(host->peers, host->peerCount))
            if (&other != &newcomer && other.state == ENET_PEER_STATE_CONNECTED && same_address(other.address, newcomer.address)) ++n;
        return n;
    }
}

int max_players()
{
    static const int limit = [] {
        const char *raw = std::getenv("GAME_MAX_PLAYERS");
        const int n = (raw && *raw) ? std::atoi(raw) : 100;
        return std::clamp(n > 0 ? n : 100, 1, 1000);
    }();
    return limit;
}

int players_counted(const std::string &except)
{
    auto lower = [](std::string s) { std::ranges::transform(s, s.begin(), [](u_char c) { return (char)std::tolower(c); }); return s; };
    const std::string skip = lower(except);
    int n = 0;
    for (const ENetPeer &p : std::span(host->peers, host->peerCount))
    {
        if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
        const ::peer *other = static_cast<const ::peer*>(p.data);
        if (!other->authenticated || other->growid.empty() || other->role >= MODERATOR) continue;
        if (!skip.empty() && lower(other->growid) == skip) continue; // @note the session a new login replaces
        ++n;
    }
    return n;
}

std::size_t host_slots()
{
    /*
      The host used to have a fixed 128 slots: the limit could never go above
      that, and ENet silently ignores a connection when the slots are full (the
      client just times out). Half the limit again covers the redirect (a login
      briefly holds two connections) and staff, who never count.
    */
    return std::clamp<std::size_t>((std::size_t)max_players() * 3 / 2 + 32, 128, 4095);
}

/*
  A connection must log in within LOGIN_GRACE seconds. Without this, idle
  connections that never sent a login (scripts, or the first half of a login
  that was redirected) kept their slot forever: a handful of addresses could
  fill the server so that real players got "SERVER OVERLOADED".
*/
constexpr std::time_t LOGIN_GRACE = 180;

void drop_idle_logins()
{
    static std::time_t last = 0;
    const std::time_t now = std::time(nullptr);
    if (now - last < 5) return;
    last = now;
    for (ENetPeer &p : std::span(host->peers, host->peerCount))
    {
        if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
        ::peer *pending = static_cast<::peer*>(p.data);
        if (pending->authenticated || pending->connected_at == 0 || now - pending->connected_at < LOGIN_GRACE) continue;
        pending->connected_at = 0; // @note once
        enet_peer_disconnect_later(&p, 0);
    }
}

void _connect(ENetEvent& event, int status) 
{
    ENetPacket *packet = enet_packet_create(nullptr, sizeof(status)+1, ENET_PACKET_FLAG_RELIABLE);

    if (connections_from(*event.peer) >= max_per_address())
    {
        send_action(*event.peer, "log", "msg|`4Too many connections`` from your address. Close the other game windows and try again.");
        send_action(*event.peer, "logon_fail", "");
        status = 0;
        enet_peer_disconnect_later(event.peer, 0);
    }
    else if (peers().size() > host->peerCount)
    {
        send_action(*event.peer, "log", 
            std::format(
                "msg|`4SERVER OVERLOADED`` : Sorry, our servers are currently at max capacity with {} online, please try later. We are working to improve this!",
                host->peerCount
            ));
        send_action(*event.peer, "logon_fail", ""); // @note triggers action|quit on client.
        status = 0;
    }
    event.peer->data = new peer();
    static_cast<::peer*>(event.peer->data)->connected_at = std::time(nullptr);

    /*
      DISCONNECT DETECTION. The ENet default waited up to 30 seconds: a player whose
      phone locked / whose connection dropped stayed frozen in the world for half
      a minute (trade, door and lock screens waited for them too). Now they count
      as disconnected after 15 s at the latest; the client reconnects on its own
      anyway (see site_token.hpp "reconnect").
    */
    enet_peer_timeout(event.peer, 0, 5000, 15000);

    memcpy(packet->data, &status, sizeof(status));
    if (enet_peer_send(event.peer, 0, packet)) enet_packet_destroy(packet);
}
