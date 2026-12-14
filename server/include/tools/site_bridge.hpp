#pragma once

/**
 * SITE <-> GAME BRIDGE.
 *
 * THE GAME IS THE MAIN SOURCE: gems, level, XP, inventory and worlds are
 * produced here and written to the `peer` table; the site READS that table
 * and shows it in the panel. The site keeps no copy of its own.
 *
 * The reverse direction is open for two things:
 *
 *   MODERATION  a ban/mute issued in the panel is written to the `peer` row,
 *               the game refreshes and applies it every loop.
 *   DELIVERY    gems/items bought on the site are written to a `grant_queue`
 *               row. They cannot be written to the `peer` row directly: if
 *               the player is online at that moment the values live in
 *               MEMORY and are overwritten on exit, so the gift would be lost.
 */
namespace bridge
{
    /** At server start: clear the old "online" traces. */
    extern void boot();

    /**
     * Periodic job - called from the main loop, keeps its own interval.
     *
     * Sends the heartbeat, refreshes bans, applies pending deliveries.
     */
    extern void tick();

    /** On shutdown: so that the site shows "offline". */
    extern void shutdown();

    /**
     * ONE LOCK WALLET: applies the website's balance changes to the backpack (lock_sync) and reports
     * backpack lock changes to the website (lock_moves). Called every second for players in a world.
     * `urgent` = a bet is waiting (strict row): answered at once, even while other rows wait for room.
     */
    extern void sync_locks(ENetPeer &peer, bool pending, bool urgent = false);

    /** Applies a player's pending deliveries; returns the number of rows applied. */
    extern int apply_grants(ENetPeer &peer);

    /** Whether the server is in maintenance (staff on the site turn it on/off). Only staff can enter during maintenance. */
    extern bool in_maintenance();
    extern std::string maintenance_message();

    /** Announcements that have not expired (shown at login). */
    extern std::vector<std::string> active_announcements();

    /** The website's latest update notes for the gazette (server_control.gazette): lines separated by "\n"; staff get the copy with the staff-only lines. */
    extern std::string gazette(bool staff = false);

    /**
     * Daily login record (daily_logins): the site's seven-day streak quest counts these days.
     * @return true if this is today's FIRST login
     */
    extern bool record_daily_login(const ::peer &p);

    /** A reward that didn't fit in the backpack: delivered later through the grant queue (like a site purchase). */
    extern bool queue_item(const ::peer &p, short item_id, int count, const std::string &reason);

    /** Updates the `peer.online` column - this is how the site knows who is in the game. */
    extern void set_online(const std::string &growid, bool online);
}
