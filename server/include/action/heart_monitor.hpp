#pragma once

/*
  HEART MONITOR (Surgery Starter Pack; wiki "Heart Monitor": "lets people know
  when you are online").

  It belongs to whoever placed it. The client draws its owner's name and a
  beating heart line while the tile's OPEN flag (0x40, our S_TOGGLE) is set -
  the server sets it while the owner is online. Tile data (extra 0x0b):
  u32 owner user id | string owner name (as GrowServer sends it).
*/

/** Placed: it is the placer's. */
extern void heart_monitor_placed(::world &world, int index, const ::peer &owner);

/** Broken: its record goes. */
extern void heart_monitor_removed(const ::world &world, int index);

/** The tile data for the client. */
extern void write_heart_monitor(::blob &blob, const ::world &world, int index);

/** Before a world is sent: each monitor beats only while its owner is online (they may have left while it was not loaded). */
extern void heart_monitor_sync(::world &world);

/** The owner came online / went offline: their monitors in loaded worlds beat or stop. */
extern void heart_monitors_owner(int uid, bool online);
