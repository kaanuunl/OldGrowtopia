#pragma once

/*
  GHOSTS (Growtopia: Battlers Of the Otherworldly, July 2016; B.O.O., May 2018;
  wiki "Ghost", "Ghost Jar", "Neutron Gun", "Mods").

  Ghosts haunt worlds nobody visited for a long time (none where a Ghost Charm
  is switched on, 25 at most). They fly through blocks, mindlessly; only
  Spectral Goggles or a Synthetic Oculum show them (the client draws them).
  A touch gives a mod unless the right gear is worn:

    Ghost                    Slimed! for 6 s (slower, lower jumps) - Rubber Boots
    Mind Ghost               Mind Control for 6 s (left and right swapped) - Foil Hat,
                             Alien Mind Protector; faster; replaces a share of a
                             haunted world's ghosts each time the world is entered
    Ghost Shark              kills (Halloween Week: replaces the haunting's Ghosts and Mind Ghosts)
    Ghost of Winterfest Past Frozen for 2 s (WinterFest: replaces them too)
    (A ghost out of a Ghost-In-A-Jar / Mind-Ghost-In-A-Jar stays a Ghost / Mind Ghost in every season.)
    Ancestor Ghost           Slimed! like a Ghost; trees harvested during the Harvest
                             Festival release them; a regular Ghost once the world empties
    (Ghostking's Glory protects from all of them.)

  Catching: a Neutron Gun with a Neutron Pack shoots a beam that pulls the
  ghosts it touches towards the player; a Ghost Jar (or the larger Ghost Trap)
  placed on a tile wakes up after 2 seconds and for 5 seconds sucks in a ghost
  above it: a Ghost-In-A-Jar (Mind-Ghost-In-A-Jar, Ancestor Mooncake) for the
  one who placed it. A Neutron Power Glove with a Neutron Pack punches ghosts
  away. A Ghost-In-A-Jar (Mind-Ghost-In-A-Jar) releases one; a Ghost-Be-Gone
  clears the world. Crossing two beams kills both shooters.

  Client protocol (Growtopia 5.61, traced): game packet 0x22 - @1 NPC type,
  @2 NPC id, @3 event, @0x18 position (centre, pixels), @0x20 target,
  @0x28 speed (pixels a second), @0x2c / @0x30 two ints (a ghost: "pulled"
  and an attack-face timer in ms).
*/

/** Someone came into `world`: its ghosts and jars drawn for them (an abandoned world is haunted first). */
extern void show_ghosts(ENetPeer &peer, ::world &world);

/** Ghost Jar, Ghost Trap, Ghost-In-A-Jar, Mind-Ghost-In-A-Jar, Ghost-Be-Gone used on a tile: -1 not one of them, 0 kept, 1 used. */
extern int ghost_item(ENetEvent &event, ::world &world, short item, const ::pos &tile);

/** Game packet 0x22 from the client: a punch on a ghost (Neutron Power Glove). */
extern void npc_packet(ENetEvent &event, ::gamePacket gamePacket);

/** A movement packet: a punch with the Neutron Gun (and Pack) shoots the beam. */
extern void neutron_beam(ENetEvent &event, ::world &world, int state, const ::pos &punch);

/** A tree harvested at `tile` (Harvest Festival: sometimes an Ancestor Ghost comes out). */
extern void harvest_ghost(::world &world, const ::pos &tile, int rarity);

/** How many ghosts are in the world now. */
extern std::size_t ghosts_in(const std::string &world);

/** Every ghost of the world goes (Ghost-Be-Gone, the B.O.O. on the Telephone); how many there were. */
extern std::size_t clear_ghosts(::world &world);

/** Ghosts out of a Spirit Board at `tile` (Ghosts and Mind Ghosts; none under a Ghost Charm): how many came. */
extern int release_ghosts(::world &world, const ::pos &tile, int count);

/**
  The Dark Spirit Board summons the Boss Ghost (60,000 hp). It loses 100 hp a
  second inside a containment field - four powered Containment Field Power
  Nodes at the corners of a rectangle - and eats the plain blocks it floats
  over outside one. Neutron Gun beams pull it; who shot it and stays to the end
  gets a Boss Goo (two under an EctoJuicer). False when one is here already.
*/
extern bool summon_boss_ghost(::world &world, const ::pos &tile);
extern bool has_boss_ghost(const std::string &world);

/** A Containment Field Power Node's tile data for the client (extra type 0x43). */
extern void write_containment_node(::blob &blob, const ::world &world, const ::pos &tile);

/** Movement, touches, jars and the haunting clock (call often). */
extern void ghosts_tick();
