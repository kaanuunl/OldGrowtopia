#pragma once

/** The player's GrowID (from the database if they are offline). */
extern std::string growid_of(int uid);
/** The owner's name as name tags show it: staff in their role colour with "@", a player in white (colour codes included). */
extern std::string owner_label(int uid);

/**
 * Places an area lock: covers the nearest N tiles around the lock.
 * Throws std::runtime_error on error (nothing is placed).
 */
extern void place_area_lock(::world &world, const ::peer &p, short lock_id, const ::pos &at);

/** The settings window of the area lock. */
extern void show_area_lock(ENetEvent& event, ::world &world, const ::pos &at);

/** Answer of the `area_lock_edit` window. */
extern void area_lock_return(ENetEvent& event, const ::hPipe &hPipe);

/** Answer of the `revoke_lock_access` window: someone with access gives up their own access. */
extern void revoke_lock_access(ENetEvent& event, const ::hPipe &hPipe);

/**
 * The bubble shown when punching someone else's lock (Growtopia):
 *   "<owner>'s <lock>. (No Access / Access Granted / Open To Public)"
 * If `area` is null it is the world lock.
 */
extern std::string lock_punch_status(const ::world &world, const ::area_lock *area, const ::peer &p, const std::string &lock_name);
