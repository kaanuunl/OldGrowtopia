#pragma once

/*
  PIÑATA BASH and TURKEY SURPRISE (Growtopia: Cinco De Mayo Week 2013 / 2017,
  Thanksgiving Week 2018 / 2020; wiki "Pinata Whistle", "Ultra Pinata",
  "Thanksgiving Bell", "Thanksgiving Turkey", "Turkey Sucker").

  Pinata Whistle - "When consumed, an Ultra Pinata Event will occur spawning an
  Ultra Pinata. All players in the world can smash it as it moves around the
  world. The last few players to punch it will receive various Cinco De Mayo
  items." Since 2017 it "speeds away" through blocks and the players have 90
  seconds; "it's impossible to smash an Ultra Piñata yourself". A Lucky Pinata
  Hat gives its wearer a bonus drop.

  Thanksgiving Bell - "summons several Thanksgiving Turkeys in the world, which
  will disappear after 90 seconds if they aren't punched enough times. Bashing
  one of these turkeys will reward a Dead Thanksgiving Turkey." A Turkey Sucker
  held in the hand sucks a turkey in after a few punches; about 1 in 10 times
  it explodes (an Organic Turkey, slightly rare, or 4-11 Roasted Turkeys) and
  now and then a Turkey Feather is left behind.

  The client draws them itself: NPC packet 0x22 with the client's own types
  NPC_PINATA (9) and NPC_HUNTED_TURKEY (14) (the 5.61 client's NPC enum,
  registered at 0x10006fd30). A punch near one counts as a hit - the
  movement packet's punch flag and tile, or the client's NPC punch packet.
  Health is the game's own: the Ultra Pinata's and the Thanksgiving Turkey's
  items.dat hits (42 each, "restores after 10s of inactivity" - the wiki's
  infobox), and one player alone can't finish the pinata. Still ours (no
  source gives them): 3 Turkey Sucker punches, 6 + 2 turkeys a player (16 at
  most), the five last hitters rewarded.
*/

/** Pinata Whistle / Thanksgiving Bell used: -1 not one of them, 0 kept, 1 used. */
extern int npc_event_item(ENetEvent &event, ::world &world, short item, const ::pos &tile);

/** A random world event (automate/world_events.cpp): an Ultra Pinata or a flock of turkeys near `near` (pixels). false while a bash runs. */
extern bool npc_event_surprise(::world &world, bool pinata, const ::pos &near);

/** A movement packet with the punch flag: a hit on the Ultra Pinata or a turkey under the punch. */
extern void npc_event_punch(ENetEvent &event, ::world &world, int state, const ::pos &punch);

/** The client's NPC punch packet (0x22, event 8): true when the NPC was one of these. */
extern bool npc_event_packet(ENetEvent &event, u_char id);

/** Someone came into the world: the pinata / turkeys drawn for them. */
extern void show_npc_events(ENetPeer &peer, const ::world &world);

/** Movement and the 90-second clock (call often). */
extern void npc_events_tick();
