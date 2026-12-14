#pragma once

namespace on
{
    /**
     * Creates the player on the screen of `peer`.
     *
     * `country` is the same text as OnCountryState (flag + title flags),
     * `title_icon` is the title icon JSON (see title_json) - the client reads both
     * at spawn time, so the title is visible as soon as the player enters the world.
     */
    extern void Spawn(ENetPeer &peer, signed netID, signed userID, ::pos posXY, std::string name, std::string country, bool mstate, bool smstate, bool local, const std::string &title_icon = "", bool invisible = false);
}
