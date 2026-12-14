#include "pch.hpp"
#include "tools/security.hpp"
#include "tools/public_chat.hpp"
#include "tools/site_role.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "tools/random.hpp"

#include <ctime>

#include "sb.hpp"

namespace
{
    constexpr std::time_t SB_COOLDOWN = 60;

    /*
      Growtopia's prices (/sb, /cb: per player reached; /bc: a flat price for
      1000 random players): Super Supporters 20 / 6000, Supporters 30 / 9000,
      everyone else 40 / 12000 (supporter_tier()). Free for staff.
    */
    int per_player(const ::peer &p) { const int t = supporter_tier(p); return t >= SUPER_SUPPORTER ? 20 : t >= SUPPORTER ? 30 : 40; }
    int bc_price(const ::peer &p) { const int t = supporter_tier(p); return t >= SUPER_SUPPORTER ? 6000 : t >= SUPPORTER ? 9000 : 12000; }
    constexpr int BC_REACH = 1000;
    constexpr int CB_MINIMUM = 1001;

    int online_players()
    {
        int n = 0;
        peers("", PEER_ALL, [&n](ENetPeer &peer) {
            const ::peer *p = static_cast<::peer*>(peer.data);
            if (p && p->authenticated && !p->growid.empty()) ++n;
        });
        return n;
    }

    /* The line goes to everyone (reach < 0) or to `reach` random players, always including the sender */
    void deliver(ENetPeer &sender, const std::string &line, int reach)
    {
        std::vector<ENetPeer*> online{};
        peers("", PEER_ALL, [&online](ENetPeer &peer) {
            const ::peer *p = static_cast<::peer*>(peer.data);
            if (p && p->authenticated && !p->growid.empty()) online.push_back(&peer);
        });
        if (reach >= 0 && (int)online.size() > reach)
        {
            std::erase(online, &sender);
            for (std::size_t i = online.size() - 1; i > 0; --i) std::swap(online[i], online[(std::size_t)RandomRange(0, (int)i + 1)]);
            online.resize(std::max(0, reach - 1));
            online.push_back(&sender);
        }
        for (ENetPeer *peer : online) on::ConsoleMessage(peer, line);
    }

    /* The shared checks and the line itself; `cost` gems are taken (staff pay nothing) */
    bool broadcast(ENetEvent& event, std::string message, long long cost, int reach)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);

        message.erase(0, message.find_first_not_of(" \t"));
        if (message.empty()) return false;
        if (message.size() > 120) message.resize(120);

        if (pPeer->is_muted())
        {
            on::ConsoleMessage(event.peer, "`4You are muted.`` You can't broadcast.");
            return false;
        }

        const std::string &world = pPeer->recent_worlds.back();
        if (world.empty())
        {
            on::ConsoleMessage(event.peer, "`4Enter a world first.``");
            return false;
        }

        const bool staff = pPeer->role >= MODERATOR;
        const std::time_t moment = std::time(nullptr);
        if (!staff && moment - pPeer->last_sb < SB_COOLDOWN)
        {
            on::ConsoleMessage(event.peer, std::format("`4Too fast.`` Wait `${}`` seconds before your next broadcast.",
                SB_COOLDOWN - (moment - pPeer->last_sb)));
            return false;
        }
        if (staff) cost = 0;
        if (cost > pPeer->gems)
        {
            on::ConsoleMessage(event.peer, std::format("`4Not enough gems.`` This broadcast costs `${}`` gems.", cost));
            return false;
        }

        if (cost > 0)
        {
            pPeer->gems -= (int)cost;
            on::SetBux(event);
        }
        pPeer->last_sb = moment;

        /*
          The broadcast goes everywhere on the server: the name is in the role colour
          instead of the world-ownership colour (`2); a staff member's message is in
          their own colour too.
        */
        /* A switched-on Signal Jammer hides where the broadcast came from */
        const auto here = std::ranges::find(worlds, world, &::world::name);
        const std::string shown = (here != worlds.end() && world_jammed(*here)) ? std::string{"`4JAMMED!``"} : world;
        const std::string line = std::format(
            "CP:0_PL:0_OID:_CT:[SB]_ `5** from ({}```5) in [```${}```5] ** : ``{}``",
            colored_name(pPeer->growid, (::role)pPeer->role), shown,
            staff ? colored_message(message, (::role)pPeer->role) : std::format("`${}", message)
        );
        deliver(*event.peer, line, reach);
        security_record(*event.peer, "BROADCAST", std::format("{} (gems={} reach={})", message, cost, reach), true);
        public_chat::record(*pPeer, message, public_chat::kind::broadcast);
        return true;
    }
}

/*
  SUPER BROADCAST.

  The previous version sent the message back to the SENDER once per player
  (`event.peer` in the loop): the broadcast reached nobody. It was also free
  and had no cooldown; a single player could flood the whole server.
*/
bool super_broadcast(ENetEvent& event, std::string message, bool charge)
{
    const ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const long long cost = charge ? (long long)per_player(*pPeer) * std::max(1, online_players()) : 0;
    return broadcast(event, std::move(message), cost, -1);
}

void sb(ENetEvent& event, const std::string_view text)
{
    super_broadcast(event, std::string{ text.substr(sizeof("sb ")-1) }, true);
}

/* /bc: 1000 random players for a flat price */
void bc(ENetEvent& event, const std::string_view text)
{
    const ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    broadcast(event, std::string{text.substr(3)}, bc_price(*pPeer), BC_REACH);
}

/* /cb {players} {message}: a chosen number of random players (at least 1001), priced per player */
void cb(ENetEvent& event, const std::string_view text)
{
    const ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    std::string_view rest = text.substr(std::min(text.size(), sizeof("cb ") - 1));
    const std::size_t space = rest.find(' ');
    const std::string count_text{ rest.substr(0, space) };
    const int count = std::ranges::all_of(count_text, [](char c) { return std::isdigit((u_char)c); }) && !count_text.empty() && count_text.size() <= 7
        ? atoi(count_text.c_str()) : 0;
    if (count < CB_MINIMUM || space == std::string_view::npos)
        return on::ConsoleMessage(event.peer, std::format("`oUsage: `$/cb`` players message - reaches that many random players (at least `${}``), `${}`` gems each.", CB_MINIMUM, per_player(*pPeer)));
    broadcast(event, std::string{ rest.substr(space + 1) }, (long long)per_player(*pPeer) * count, count);
}
