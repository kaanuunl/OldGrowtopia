#include "pch.hpp"
#include "onVariant/SetClothing.hpp"
#include "setSkin.hpp"

void action::setSkin(ENetEvent& event, const std::string& header)
{
    std::vector<std::string> pipes = readch(header, '|');
    if (pipes.size() < 4ull) return;

    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    try
    {
        pPeer->skin_color = (u_int)stoul(pipes[3]);
        on::SetClothing(*event.peer);
    }
    catch (const std::logic_error &le) {} // @note std::invalid_argument std::out_of_range
}

/*
  ROLE SKINS (Growtopia: the six role skins of the options' "Select a role
  skin"). The client asks with action|setRoleSkin roleType|N and draws the
  skin only when the server answers OnChangeRoleSkin(N) on the player's netID -
  to everyone in the world, so they see it too. Which ones may be picked is
  what OnSetRoleSkinsAndTitles unlocked (SetBux.cpp): every one for staff.
*/
void action::setRoleSkin(ENetEvent& event, const std::string& header)
{
    std::vector<std::string> pipes = readch(header, '|');
    if (pipes.size() < 4ull || pipes[2] != "roleType") return;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    int skin = -1;
    try { skin = std::stoi(pipes[3]); } catch (const std::logic_error &) { return; }
    if (skin < 0 || skin > 5) return;
    if (p->role < MODERATOR) return; // @note none is unlocked for players yet ("000000")
    p->role_skin = skin;
    if (p->netid == 0 || p->recent_worlds.back().empty())
        return send_varlist(event.peer, { "OnChangeRoleSkin", skin }, p->netid);
    peers(p->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &o) { send_varlist(&o, { "OnChangeRoleSkin", skin }, p->netid); });
}

void show_role_skins(ENetPeer &peer, const std::string &world)
{
    const ::peer *me = static_cast<::peer*>(peer.data);
    if (!me) return;
    peers(world, PEER_SAME_WORLD, [&](ENetPeer &o) {
        const ::peer *other = static_cast<::peer*>(o.data);
        if (!other) return;
        if (&o != &peer && other->role_skin >= 0) send_varlist(&peer, { "OnChangeRoleSkin", other->role_skin }, other->netid);
        if (me->role_skin >= 0) send_varlist(&o, { "OnChangeRoleSkin", me->role_skin }, me->netid);
    });
}
