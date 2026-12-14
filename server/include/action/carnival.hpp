#pragma once

/*
  THE CARNIVAL (Growtopia wiki "Carnival", "The Ringmaster", "Golden Ticket
  Booth"): CARNIVAL and CARNIVAL1-50, open one Friday-Sunday a month
  (automate/events.cpp; staff: /event carnival on).

  Golden Ticket Booths: "Golden Tickets cost 100 Rarity worth of any items.
  If you give me extras, I'll keep a record. You can also pay with World
  Locks. I'll give you 30 Tickets per World Lock. Just tap items on me to
  give them."

  Carnival Tents take a Golden Ticket and send you into a game; win it in
  time for a prize (common, rare or ultimate, sometimes a Mystery Prize too)
  and you land on the Carnival Landing either way:
    Shooting Gallery (left, right)  punch 30 Bullseyes as they pop up
    Concentration (left, right)     find the eight pairs of cards
    Mirror Maze                     some mirrors are walls, some aren't
    Growganoth Gulch (left, right)  climb the blinking platforms to the Bullseye
    Death Race 5000                 through the lava and spikes to the Bullseye
    Spiky Survivor                  stay on the crumbling platforms
    Brutal Bounce                   2+ players; a punch summons a Carnival
                                    Spikeball, the last one standing wins
  Dying in a game loses it. 50 wins give a Funtime Block.

  The Ringmaster (level 20+, 10 Golden Tickets): the Quest For The Ring,
  10 random tasks, then one of his 12 rings; 5 of the same ring trade for
  another. "Don't bother the Ringmaster when he's resting." when the
  Carnival is out of town.
*/

enum class legend_act : u_char;

/** Where players land after a game (a dead player respawns here). */
constexpr int CARNIVAL_LANDING_X = 46, CARNIVAL_LANDING_Y = 51;

/** CARNIVAL or CARNIVAL1-50. */
extern bool carnival_world(const std::string &name);

/** Builds a Carnival world. */
extern void build_carnival(::world &world);

/** A punch, wrench or item tap in a Carnival world: booths, the Ringmaster, Bullseyes, cards, the arena (true = handled). */
extern bool carnival_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** Walking into a Carnival Tent (true = handled). */
extern bool carnival_tent(ENetEvent &event, ::world &world, const ::pos &at);

/** Moved: reaching a game's Bullseye. */
extern void carnival_moved(ENetEvent &event, ::world &world);

/** Died: in a game that's the end of it (true = they were playing: respawn them on the Carnival Landing). */
extern bool carnival_died(ENetEvent &event);

/** Leaving the world (or the game): the game ends. */
extern void carnival_left(::peer &p);

/** Every tick: game clocks, Bullseyes popping, platforms blinking, the arena's spikeballs. */
extern void carnival_tick();

/** Ring quest progress (called by legend_track for everything it counts, and for Carnival wins). */
extern void ring_track(ENetPeer &peer, legend_act what, long long amount);

/** Dialogs: "carnival_booth", "ringmaster". */
extern void carnival_booth_return(ENetEvent &event, const ::hPipe &hPipe);
extern void ringmaster_return(ENetEvent &event, const ::hPipe &hPipe);
