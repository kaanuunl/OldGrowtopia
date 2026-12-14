#pragma once

namespace action
{ 
    extern void setSkin(ENetEvent& event, const std::string& header);

    /** "Select a role skin" in the options: action|setRoleSkin roleType|N. */
    extern void setRoleSkin(ENetEvent& event, const std::string& header);
}

/** Someone came into `world`: the role skins of those inside for them, theirs for everyone. */
extern void show_role_skins(ENetPeer &peer, const std::string &world);
