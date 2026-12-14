#pragma once

/** Opens the Magplant's window (manager: choose item / add / take / remote). */
extern void show_magplant(ENetEvent& event, ::world &world, const ::pos &at);

/** Answer of the `magplant` window. */
extern void magplant_return(ENetEvent& event, const ::hPipe &hPipe);

/** Deletes the Magplant remote in the player's backpack and cuts its link. */
extern void drop_magplant_remote(ENetEvent& event, bool notify_client);

/**
 * The client's remote link: `OnPlanterActivated(item, machineX, machineY)`.
 *
 * The client (remote = "item planter") plays the placement ANIMATION with the
 * remote only if it sees a magplant with contents at this position; it also
 * uses the item ID for the remote's icon and for the "is it a seed / a
 * background" checks.
 * It used to be never sent: the client looked for the machine at (0,0) and,
 * not finding it, skipped the placement animation. Zeros cut the link.
 */
extern void link_magplant_remote(ENetPeer *peer, int item, const ::pos &at);

/** Updates the remotes linked to this machine (everyone in the world) with the new item; if the item is 0 the remotes are taken. */
extern void relink_magplant_remotes(::world &world, const ::pos &at, int item);
