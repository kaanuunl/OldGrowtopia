#pragma once

/*
  GAME GENERATOR (Growtopia's Game Pack, wiki "Guide:Games").

  The world's owner sets the rules on the Game Generator (name, 0-4 teams,
  lives, time, goal score, team sizes, points for a kill, the last one
  standing, a goal, a flag, a smash and a death, the checkboxes, player and
  block hits) and starts the game. Game Blocks, Flags, Goals, Graves and
  Staging Platforms are given a team with the wrench (Red Rabbits, Blue
  Bombers, Yellow Yaks, Purple Penguins).

  During a game: players are split into the teams (those on a Staging
  Platform first, onto its team), respawn at their team's Game Grave, punch
  each other (Player Hits punches kill), smash Game Blocks (Block Hits), run
  through their own Game Goal, steal an enemy Game Flag and bring it home.
  Lives run out, the time runs out, the goal score is reached or one team is
  left standing: the game ends, the blocks and flags come back.
*/

constexpr short GAME_GENERATOR_ID = 1660, STAGING_PLATFORM_ID = 1616, GAME_BLOCK_ID = 1618, GAME_FLAG_ID = 1622, GAME_GRAVE_ID = 1656, GAME_GOAL_ID = 1658;

/** A wrench on the generator or a piece: true when handled. */
extern bool game_wrench(ENetEvent &event, ::world &world, const ::pos &at);
extern void game_generator_return(ENetEvent &event, const ::hPipe &hPipe);
extern void game_piece_return(ENetEvent &event, const ::hPipe &hPipe);

/** A punch on a tile during a game: true when the game handled it (a Game Block, or nothing breaks). */
extern bool game_punch_tile(ENetEvent &event, ::world &world, const ::pos &tile);

/** A movement packet: goals and flags underfoot, punches at other players. */
extern void game_moved(ENetEvent &event, ::world &world, int state, const ::pos &punch);

/** A death in a game: the team's Game Grave to respawn at (or nothing). */
extern std::optional<::pos> game_died(ENetEvent &event);

/** Joining the world during a game (Late Joins) / leaving it. */
extern void game_entered(ENetEvent &event, ::world &world);
extern void game_left(::peer &p);

/** The clock of every game. */
extern void games_tick();
