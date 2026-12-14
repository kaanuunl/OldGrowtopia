#pragma once

/*
  LEGENDARY WIZARD - Legendary Quests (Growtopia, "Legendary" update of
  August 22, 2014; Growtopia wiki "Legendary Quest").

  "This wizard is legendary! Punch or wrench him to obtain Legendary Quests."
  From Level 40, the owner of the world (Quality of Life update, May 2022)
  picks one of nine quests; each has 20 steps (deliver items or gems, smash
  blocks, plant seed rarity, earn Growtokens and XP, collect from providers,
  harvest fruit rarity...) and ends with the Legendary Orb. When the last
  step is done the wizard disappears and the legendary item is yours.

  Every step has its game now: surgeries (surgery.cpp), Geiger finds
  (automate/geiger.cpp), PvP kills in a Game Generator game
  (game_generator.cpp) and Star Voyages (startopia.cpp) count.
*/

constexpr short LEGENDARY_WIZARD = 1790;

enum class legend_act : u_char { SMASH, SMASH_RARITY, PLANT_RARITY, TOKENS, XP, PROVIDERS, FRUIT_RARITY, SURGERY, GEIGER, CARNIVAL_WIN, FISH_LB, VILLAIN, FISH_TRAINED, PVP_KILL, STAR_VOYAGE };

/** Progress for the running quest's step, if it is this kind. */
extern void legend_track(ENetPeer &peer, legend_act what, long long amount);

/** Wrench or punch on a Legendary Wizard. */
extern void show_legendary_wizard(ENetEvent &event, ::world &world, const ::pos &at);

/** Its answers (dialog "legendary_wizard"). */
extern void legendary_wizard_return(ENetEvent &event, const ::hPipe &hPipe);

/*
  LEGENDARYMOUNTAIN (Growtopia): the parkour world at whose summit the Great
  Legendary Orb gives a Legendary Orb to anyone who touches it without
  carrying one. Only players on a Legendary Quest (and staff) may enter; the
  mountain can't be built on or broken.
*/
constexpr const char *LEGENDARY_MOUNTAIN = "LEGENDARYMOUNTAIN";
constexpr short GREAT_LEGENDARY_ORB = 1792, LEGENDARY_ORB = 1794;

/** Builds the mountain (instead of a random world). */
extern void generate_legendary_mountain(::world &world);

/** Why `p` may not enter the mountain (empty when they may). */
extern std::string legendary_mountain_refusal(const ::world &world, const ::peer &p);

/** The player moved: touching the Great Legendary Orb gives a Legendary Orb. */
extern void legendary_orb_touch(ENetEvent &event, ::world &world);
