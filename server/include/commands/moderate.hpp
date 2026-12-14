#pragma once

/*
  Staff commands.

  The in-game counterpart of the admin panel on the site: the same actions, the
  same hierarchy rule and the SAME database row. A ban issued from the panel
  shows up in the game, and a ban issued in the game shows up in the panel.

  Hierarchy (one-to-one with the site's `canActOn`):
    - nobody can act on themselves
    - you can only act on a rank LOWER than your own
      (staff cannot touch staff, nobody can touch the founder)
*/

extern void ban(ENetEvent& event, const std::string_view text);
extern void unban(ENetEvent& event, const std::string_view text);
extern void mute(ENetEvent& event, const std::string_view text);
extern void unmute(ENetEvent& event, const std::string_view text);
extern void kick(ENetEvent& event, const std::string_view text);

/** Summary of the role/status on the site - the answer to "am I staff?". */
extern void staff(ENetEvent& event, const std::string_view text);
