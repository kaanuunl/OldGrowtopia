#pragma once

/*
  SECURITY CAMERA (Shop Pack; wiki "Security Camera"): "This camera will
  watch your world and keep a record of everybody who enters! You may have up
  to 8 of these in a world." Wrenched by anyone with access it shows the
  record, and its triggers can be switched: show item taking, item dropping,
  people entering, people exiting; don't show the owner, admins (players with
  access) or people without access.
*/

enum class cctv_event : u_char { TAKE = 1, DROP = 2, ENTER = 4, EXIT = 8 };

/** Something happened in a world: recorded when the world has a camera. */
extern void cctv_record(const ::world &world, const ::peer &p, cctv_event what, short item = 0, int count = 0);

/** A wrench on a Security Camera, or placing a ninth (true = handled). */
extern bool cctv_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** Its window ("security_camera"). */
extern void cctv_return(ENetEvent &event, const ::hPipe &hPipe);
