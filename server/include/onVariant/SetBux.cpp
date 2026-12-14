#include "pch.hpp"
#include "SetBux.hpp"

#include <ctime>

void on::SetBux(ENetEvent& event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    pPeer->gems = std::clamp(pPeer->gems, 0, std::numeric_limits<signed>::max());

    /*
      Arguments (client handler): gems, 1 = no count-up animation, Supporter,
      then a vec3 - x the server time (seconds) for the console timestamps,
      y non-zero = Super Supporter. Supporter and Super Supporter each unlock
      skin colours in the client's skin picker (supporter_tier(): OldToken
      deposits on the website, staff, the memberships).
    */
    const int tier = supporter_tier(*pPeer);
    send_varlist(event.peer, { "OnSetBux", pPeer->gems, 1, tier >= SUPPORTER ? 1 : 0,
        CL_Vec3f{ (float)std::time(nullptr), tier >= SUPER_SUPPORTER ? 1.0f : 0.0f, 0.0f } });
}

void on::SkinUnlocks(ENetPeer &peer)
{
    const ::peer *p = static_cast<::peer*>(peer.data);
    if (!p) return;
    /*
      The rest of the client's locked skin colours (read from its skin picker):
      the two translucent ones - Growtopia's subscriber skins - come with
      OnPaw2018SkinColor1/2Changed(1), the six role skins with
      OnSetRoleSkinsAndTitles. Staff get every one, subscribers and Royal
      Grow Pass holders the translucent pair.
    */
    const bool staff = p->role >= MODERATOR;
    const u_int translucent = (staff || subscribed(*p) || royal_pass(*p)) ? 1u : 0u;
    send_varlist(&peer, { "OnPaw2018SkinColor1Changed", translucent });
    send_varlist(&peer, { "OnPaw2018SkinColor2Changed", translucent });
    send_varlist(&peer, { "OnSetRoleSkinsAndTitles", staff ? "111111" : "000000", "000000" });
}

void on::SetVouchers(ENetPeer &peer)
{
    const ::peer *p = static_cast<::peer*>(peer.data);
    if (!p) return;
    constexpr short GROW_VOUCHER = 10858;
    int count = 0;
    for (const ::slot &s : p->slots) if (s.id == GROW_VOUCHER) count += s.count;
    send_varlist(&peer, { "OnSetVouchers", count });
}
