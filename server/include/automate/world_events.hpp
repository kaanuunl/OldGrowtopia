#pragma once

/*
  RANDOM WORLD EVENTS (owner, 2026-11-22: "events that suddenly start in worlds").

  Every 20-40 minutes one busy world (2 or more players in it, the busiest more likely) gets a
  surprise, announced in that world (console + overlay) and to everyone online (console, so they
  can warp there):

    Gem Rain      gems fall around the players for 15 seconds
    Pinata Bash   an Ultra Pinata bursts in (action/npc_events.cpp: smash it in 90 s)
    Turkey Rush   a flock of Thanksgiving Turkeys runs in (the same bash code)
    Lucky Drop    a prize lands somewhere near the players; first to grab it keeps it
                  (pineapples during the Super Pineapple Party)
    Anniversary Party  party things pop out around the players for 10 seconds (Anniversary
                  Week, or anywhere a Party-In-A-Box is opened)

  The running events tip the odds (automate/events.hpp): Turkey Rush in Thanksgiving Week, Pinata
  Bash in Cinco de Mayo Week, the Anniversary Party in Anniversary Week.

  Staff can start one at once with /worldevent [gems|pinata|turkeys|lucky|party] in their world.
*/

/** The clock (call often; it does something once in 20-40 minutes). */
extern void world_events_tick();

/** Starts one in `world` now; false when it can't (unknown kind, a bash running). */
extern bool world_event_now(const std::string &world, const std::string &kind);

/** /worldevent [gems|lucky|pinata|turkeys|party] (staff): in the caller's world now. */
extern void cmd_worldevent(ENetEvent &event, const std::string_view text);
