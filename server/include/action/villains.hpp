#pragma once

/*
  VILLAINS AND CRIMEFIGHTING (Growtopia wiki "Guide:Villains", "Crimefighting
  Rules", "Superpower Card").

  A Crime Wave used on a tile you have access to calls four random villains
  into the world for 24 hours. Wrench one to fight: pick 5 Superpower Cards,
  then each turn both sides play a card at once. Elements counter each other
  like Rock, Paper, Scissors with a lemur: Ice beats Fire, Fire beats Muscle,
  Muscle beats Lightning, Lightning beats Ice (Fire and Lightning, Ice and
  Muscle don't touch). A countered card does nothing; a card can't be played
  twice in a row. Bring the villain's 8 Life to 0 for a prize; win, lose or
  run, the 5 cards are used up.
*/

/** A Crime Wave used on a tile: four villains appear (true = used). */
extern bool summon_villains(ENetEvent &event, ::world &world, const ::pos &tile);

/** Geiger Day: H.R. Geiger turns up next to the one who found him with a Geiger Counter (true = he came). */
extern bool summon_hr_geiger(ENetEvent &event, ::world &world);

/** The world's villains drawn for someone who just came in. */
extern void show_villains(ENetPeer &peer, ::world &world);

/** A wrench on a villain's netID: the fight (true = it was a villain). */
extern bool wrench_villain(ENetEvent &event, int netid);

/** The fight's windows (dialog "crimefight"). */
extern void crimefight_return(ENetEvent &event, const ::hPipe &hPipe);

/** Leaving the world ends a fight (the cards are spent). */
extern void villain_fight_left(::peer &p);

/** Villains leave after 24 hours. */
extern void villains_tick();
