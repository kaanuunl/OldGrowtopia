#pragma once

/*
  THE WRENCH MENU (Growtopia): every button of your own wrench menu and the
  extra buttons on another player's one.

  Own menu: Personalize Player Profile, Set Online Status, Wardrobe, Seed
  Diary, Notebook, Goals & Quests, Grow Pass, My Worlds, Achievements,
  Growmojis, Marvelous Missions, Title, Trade-Scan, Battle Pets, Wrench
  Customization, World Lock Bank and the Card Battle License.

  Another player: View worn clothes, Send Message, Ignore Player, Report
  Player; staff also View Inventory, Freeze, Server Kick / Ban,
  Mute / Unmute.
*/

/** A button of your own wrench menu; false when it isn't one of these. */
extern bool wrench_menu_button(ENetEvent &event, const std::string &clicked);

/** A button of another player's wrench menu (they are in your world); false when it isn't one of these. */
extern bool wrench_other_button(ENetEvent &event, const std::string &clicked, ENetPeer &target);

/** The answers of the windows these buttons open (dialog names in wrench_menu.cpp). */
extern void wrench_menu_return(ENetEvent &event, const ::hPipe &hPipe);

/** The dialog names wrench_menu_return() answers. */
extern const std::vector<std::string> &wrench_menu_dialogs();

/** "Active effects", time played, account age... - the facts in the wrench menu headers. */
extern long long account_age_days(const ::peer &p);
extern double hours_played(const ::peer &p);

/** Online / Busy / Away, as the friends list shows it. */
extern const char *online_status_text(const ::peer &p);

/** Does `viewer` ignore `speaker`? (Ignore Player, /ignore) */
inline bool ignoring(const ::peer &viewer, const ::peer &speaker) noexcept
{
    return speaker.role < MODERATOR && viewer.profile.ignores(speaker.user_id);
}

/** /ignore player: ignore or stop ignoring someone in the world. */
extern void cmd_ignore(ENetEvent &event, const std::string_view text);
