#pragma once

/*
  CYBOTS (Growtopia's Cyblocks and Growmojis update, March 1 2018; wiki
  "CyBot (disambiguation)", "ShockBot", "CyBot Command (disambiguation)").

  ShockBot, SpikeBot, ShooterBot, FlameBot and SearBot are bots on a control
  platform. "When wrenched, the player can apply CyBot Commands" - Move
  Left/Right/Up/Down, Pause, Basic/Improved/Long Shot in four directions - and
  the bot runs them in turn. A Level 1 bot takes 5 commands, each level 5 more
  (Level 4: 20).

  The client runs the robot itself from its tile data (extra type 0x3f, the
  5.61 parser at 0x100b64ce3): u32 count, per command u32 (the command) | u8 |
  u32 | u32 | u16-length bytes, then two u32 (+0x58, +0x64 - the run's state:
  we send 0 and 1 while it runs). The commands applied are kept here; taken
  out again with the wrench they go back to the backpack, and a bot that still
  has commands can't be broken.
*/

/** Wrench, punch or a command used on a CyBot: true when handled. */
extern bool cybot_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** The CyBot window ("cybot_edit"). */
extern void cybot_return(ENetEvent &event, const ::hPipe &hPipe);

/** A CyBot was just placed: it starts with no commands. */
extern void cybot_placed(const ::world &world, int index);

/** The bot's tile data for the client (extra type 0x3f). */
extern void write_cybot(::blob &blob, const ::world &world, int index);
