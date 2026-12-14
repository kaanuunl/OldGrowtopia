#pragma once

extern void _connect(ENetEvent& event, int status = 1);

/** Drops connections that have not logged in after LOGIN_GRACE seconds (called from the main loop). */
extern void drop_idle_logins();

/**
 * ONLINE PLAYER LIMIT (GAME_MAX_PLAYERS, default 100, 1..1000).
 *
 * Counts players that finished logging in; staff never count and always get
 * in, and a player's own older session is not counted (a new login replaces
 * it, as in Growtopia).
 */
extern int max_players();

/** Players taking a slot of the limit, `except` (a GrowID, any case) not counted. */
extern int players_counted(const std::string &except = "");

/** ENet slots for the host: room for the limit plus logins in progress (two connections each) and staff. */
extern std::size_t host_slots();
