#pragma once

/*
  STARTOPIA - Star Voyages (Growtopia wiki "Guide:Startopia", "Star Fuel").

  A starship world (a Starship Blast) has three components: the Helm starts
  a voyage, the Reactor holds the Star Fuel and the Viewscreen shows the star
  stats. Their tiers (Imperial, Stellarix Union, Greezak Horde, HyperTech,
  Mk.I-III) add up to the Ship Rating; the rating and the captain's Star
  Miles open the sectors one by one (Alpha, Beta, Delta, Epsilon, the
  Galactic Nexus), then Growlactus once, then the Heart of the Galaxy (won)
  or the Desolated Waste (lost).

  A voyage is one mission: a sequence of Star Tools to use in order (Tactical
  Drone, Teleporter Charge...), with encounters in between that need a tool
  of their own. A wrong tool, a skill fail or an ignored encounter costs hull,
  crew or reputation; one of them at 1% fails the voyage. A failure or an
  Emergency Warp burns the sector's Star Fuel from the Reactor (25 in Alpha,
  up to 100). A success pays a prize, a Buckazoid with the common ones, and
  one Star Mile.
*/

constexpr short STAR_FUEL = 6416, BUCKAZOID = 6418;

/** Helm, Reactor or Viewscreen (any tier). */
extern bool is_starship_component(short id);

/** A wrench on a starship component: true when it was handled. */
extern bool starship_wrench(ENetEvent &event, ::world &world, const ::pos &at);

/** The windows' answers: "star_helm", "star_voyage", "star_reactor". */
extern void star_helm_return(ENetEvent &event, const ::hPipe &hPipe);
extern void star_voyage_return(ENetEvent &event, const ::hPipe &hPipe);
extern void star_reactor_return(ENetEvent &event, const ::hPipe &hPipe);

/** The voyage (memory only) ends when the captain leaves the world. */
extern void abandon_voyage(::peer &p);

/** A Starship Blast: the Mk.I Helm, Reactor and Viewscreen beside the main door. */
extern void starship_blast_components(::world &world);
