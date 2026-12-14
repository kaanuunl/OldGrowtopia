#include "pch.hpp"
#include "tools/site_role.hpp"
#include "tools/social.hpp"

#include "CountryState.hpp"

/*
  COUNTRY STATE AND TITLES.

  The client splits the `OnCountryState` text on "|": the first part is the flag
  (a country code or a special flag under interface/flags, e.g. "g4g"), the rest
  are flags. Flags the client recognises (from the 2026 client):

    showGuild, maxLevel, master, doctor, donor, ccBadge, ttBadge,
    euphoriaTitle

  Legendary comes from the end of the name (" of Legend``"); titles with icons
  come from the OnNameChanged JSON (see site_role.hpp `title::`).
*/
namespace
{
    /* Re-read only after a guild membership change or a minute (the site may write too) */
    int guild_rank(const ::peer &p)
    {
        const std::time_t now = std::time(nullptr);
        if (p.guild_rank_generation != social::membership_generation() || now - p.guild_rank_at >= 60)
        {
            p.guild_rank_cached = social::rank_of(p.user_id);
            p.guild_rank_generation = social::membership_generation();
            p.guild_rank_at = now;
        }
        return p.guild_rank_cached;
    }
}

std::string country_state(const ::peer &p)
{
    const int t = effective_titles(p);
    /*
      Staff fly Growtopia's staff flag instead of their country: "rt"
      (interface/flags/rt.rttex, the Ubisoft swirl on navy - not a country,
      the client keeps it for the game's own team).
    */
    std::string out = p.role >= MODERATOR ? std::string{"rt"}
        : (t & title::GROW4GOOD) ? std::string{"g4g"} : (p.country.empty() ? std::string{"us"} : p.country);
    if (guild_rank(p) >= 0) out += "|showGuild";
    for (const title::entry &e : title::all)
        if ((t & e.bit) && e.how == title::FLAG) out += std::format("|{}", e.flag);
    return out;
}

/*
  THE FLAG ALONE - what a world's /renderworld picture shows before the name,
  kept in `peer.country_flag` with every save so it shows for players who are
  offline when the picture is taken. The login's country only as a plain code
  (two to four letters or digits, lowercased: a texture name), "us" otherwise,
  as the client defaults.
*/
std::string country_flag(const ::peer &p)
{
    if (p.role >= MODERATOR) return "rt";
    if (effective_titles(p) & title::GROW4GOOD) return "g4g";
    std::string code = p.country;
    for (char &c : code) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    const bool plain = code.size() >= 2 && code.size() <= 4 &&
                       std::ranges::all_of(code, [](unsigned char c) { return std::islower(c) || std::isdigit(c); });
    return plain ? code : "us";
}

/*
  SUPER SUPPORT STATE (Growtopia `OnSuperSupportState`, per avatar): with it
  on, the client draws the player's name a little larger and the wrench beside
  it larger, green and gently swinging (the wiki's Super Supporter look; a
  Wrench Style overrides the green). On for staff, Super Supporters and
  Supporters (supporter_tier: staff are always Super Supporters). It travels
  with the country state, so everyone who gets one gets the other.
*/
static u_int super_support(const ::peer &p) { return supporter_tier(p) >= SUPPORTER ? 1u : 0u; }

void on::CountryState(ENetEvent& event) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const std::string state = country_state(*pPeer);
    const u_int big = super_support(*pPeer);

    if (pPeer->netid == 0 || pPeer->recent_worlds.back().empty())
    {
        send_varlist(event.peer, { "OnCountryState", state }, pPeer->netid);
        return send_varlist(event.peer, { "OnSuperSupportState", big }, pPeer->netid);
    }

    const int netid = pPeer->netid;
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) {
        send_varlist(&p, { "OnCountryState", state }, netid);
        send_varlist(&p, { "OnSuperSupportState", big }, netid);
    });
}

void on::CountryStateTo(ENetPeer &target, const ::peer &subject)
{
    send_varlist(&target, { "OnCountryState", country_state(subject) }, subject.netid);
    send_varlist(&target, { "OnSuperSupportState", super_support(subject) }, subject.netid);
}
