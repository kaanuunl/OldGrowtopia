#pragma once

/*
  DOORS AND PORTALS (Growtopia).

  Walking into a door, the client zooms in and freezes the player, then asks
  the server (tile activate): the answer moves them - to the door with the
  destination's ID in this world, into another world (on its door with that
  ID, or the Main Door), or to the white door when the door leads nowhere -
  and every answer that keeps them in this world lets the camera and the
  player go again (else they stay frozen in the door).
*/

/** The camera and the player freed after a door (the client's door animation ends). */
extern void release_door_zoom(ENetEvent &event);

/**
 * Through `door` (nullptr: a door without a record) at `at` in `world`.
 * True when the player left the world (the caller must not touch it again).
 */
extern bool go_through_door(ENetEvent &event, ::world &world, const ::door *door);

/** A Password Door with a password: asks for it (the dialog answers in password_door_reply). */
extern void ask_door_password(ENetEvent &event, const ::pos &at);

/** "password_reply": the right password takes the player through the door, a wrong one says so. */
extern void password_door_reply(ENetEvent &event, const ::hPipe &hPipe);
