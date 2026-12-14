#pragma once

/*
  GROW PASS - the reward track (Growtopia).

  Growtopia's client fetches its Grow Pass track from Ubisoft's services, which
  a private server cannot answer, so the track is served as a window with the
  real one's tabs (btn_passtabs.rttex: Rewards, Tasks, Leaderboard): /growpass,
  "Grow Pass" in your own wrench menu, or the season's banner in the store
  (action|battlepasspopup).

  The season is Growtopia's September season - the one the client's own store
  banner announces ("SEPTEMBER SEASON IS HERE!"): Item Of The Season Battalion
  Chestplate (High Jump + Speedy) and its Royal variant, 24s7's Sunset Shades
  (the Monthly Subscriber's Item), the Constellation Wrench Style and
  Decoration. Points and claims run for a calendar month (UTC) and start over
  with the next one.

  The track is Growtopia's (wiki "Grow Pass", rewards since March 2024): 36
  tiers from 150 to 15,600 Grow Pass Points, a Royal reward on every tier and a
  free one on most. Points come from the same tasks: Crazy Jim's Daily Quest
  40, each Life Goal 20, each Daily Bonus 10, the Mega Bonus 40; the Royal
  Grow Pass doubles them ("x2 Grow Pass XP") and lets you claim 5,500 Gems a
  day from the window. Unclaimed rewards stay claimable until the month ends.

  Grow Pass Leaderboard: the three players with the most points when a season
  ends are the Grow Royals of the Month - the Gold, Silver and Bronze Grow
  Royal of the Month Titles for the whole next month ("Only lasts for the month
  and then will be handed over to the next victor").
*/

constexpr int PASS_LEVELS = 36;
constexpr int PASS_DAILY_QUEST = 40, PASS_LIFE_GOAL = 20, PASS_DAILY_BONUS = 10, PASS_MEGA_BONUS = 40;

/** A new month starts a new season: points and claims start over. */
extern void grow_pass_sync(::peer &p);

/** Points for a task done (Daily Quest, Life Goal, Daily Bonus); doubled with the Royal Grow Pass. */
extern void grow_pass_earn(::peer &p, int points);

/** The Grow Pass window (tab 0 Rewards, 1 Tasks, 2 Leaderboard). */
extern void show_grow_pass(ENetEvent &event, int tab = 0);

/** The window's answers (dialog "grow_pass"): tabs, claims, the Royal Gems. */
extern void grow_pass_return(ENetEvent &event, const ::hPipe &hPipe);

/** /growpass */
extern void cmd_growpass(ENetEvent &event, const std::string_view text);

/** The store's season banner (action|battlepasspopup): the Grow Pass window. */
extern void grow_pass_popup(ENetEvent &event, const std::string &header);

/** 1 / 2 / 3 when the player is last season's Gold / Silver / Bronze Grow Royal of the Month, else 0. */
extern int grow_royal_place(const ::peer &p);
