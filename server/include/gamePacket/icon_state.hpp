#pragma once

/*
  PACKET_SET_ICON_STATE (0x12): the client sends it when the player opens and
  closes the chat (the "typing" bubble over their head). It goes to everyone
  else in the world with the player's netID - NEVER back to the player.

  It used to be echoed to the player too. The phone (iOS) then lost every
  other chat line: the box was cleared and closed as cancelled (CloseKeyboard
  with 1, the client's Escape path) and nothing was sent - live trail
  "0x12=1, 0x12=0, 0x12=1, then the line" on every message (2026-11-20).
  Open-source servers that work with current clients (StileDevs/GrowServer:
  world.broadcast(..., player.id)) relay it to the others only.
*/
extern void icon_state(ENetEvent& event, ::gamePacket gamePacket);
