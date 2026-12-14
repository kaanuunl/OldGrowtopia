#pragma once

extern void lock_edit(ENetEvent& event, const ::hPipe &hPipe);

/** The settings window of the world lock (owner / founder only). */
extern void show_lock_edit(ENetEvent& event, ::world &world, const ::pos &at);

/** The window of someone with access to the world lock: "Remove My Access". */
extern void show_world_lock_access(ENetEvent& event, ::world &world, const ::pos &at);

/** Answer of the `revoke_world_access` window. */
extern void revoke_world_access(ENetEvent& event, const ::hPipe &hPipe);
