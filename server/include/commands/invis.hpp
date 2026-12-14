#pragma once

// Changes visibility without changing ghost movement; also used on role revocation.
extern void set_invisible(ENetPeer &subject, bool enabled);
extern void invis(ENetEvent &event, const std::string_view text);
