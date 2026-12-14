#pragma once

/*
  ACHIEVEMENTS (Growtopia): the list of the Growtopia wiki (176 as of
  November 2025), earned for placing, smashing, harvesting, spending,
  trashing, consuming, providers, levels, backpack slots, locks, crowds, the
  Seed Diary, the Legendary Quest... Achievements for things this server has
  no game for yet (surgery, Startopia, ghosts, events...) stay locked.
  "Achievements" in your own wrench menu shows them by division.
*/

/** Counts `amount` more of a stat and gives any achievement it completes. */
extern void bump_stat(ENetPeer &peer, stat what, long long amount = 1);

/** Gives every achievement the player has completed and not got yet (after login, level up, entering a world...). */
extern void check_achievements(ENetPeer &peer);

/** An achievement earned by doing one thing (Summer Grillin...), by its sprite id. */
extern void earn_achievement(ENetPeer &peer, int id);

/** How many achievements there are. */
extern int achievement_total();

/** The Achievements window (wrench yourself > Achievements). */
extern void show_achievements(ENetEvent &event, int page = 0);
extern void achievements_return(ENetEvent &event, const ::hPipe &hPipe);

/** A lock used: 1 any lock, 2 a World Lock, 3 a world locked with a Diamond Lock, 4 with a Blue Gem Lock. */
extern void lock_milestone(ENetPeer &peer, int kind);

/** A Legendary Quest step done / a quest finished (the Legen... / DARY! achievements). */
extern void legend_milestone(ENetPeer &peer, int steps_done);
