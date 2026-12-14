#include "pch.hpp"

#include "database.hpp"
#include "database_config.hpp"

#include <chrono>
#include <cstdlib>

MYSQL *db;

/*
  THE SCHEMA IS IN THE CODE.

  The original version created only two tables, and in their barest form;
  columns like gems, level and role were added to the database BY HAND. On an
  empty machine the server started but every write failed with "unknown
  column" - and the error was not even visible.

  Now whatever is missing is completed at every start. `IF NOT EXISTS` is
  supported by MariaDB and does not touch an existing column, so no data is lost.
*/
void create_table_if_not_exist()
{
    /* A plain array sized by its contents: a fixed std::array size had to be counted by hand on every new statement */
    static constexpr const char *schema[]{
        "CREATE TABLE IF NOT EXISTS game_public_chat (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, uid INT NOT NULL, growid VARCHAR(18) NOT NULL, world VARCHAR(64) NOT NULL, kind VARCHAR(12) NOT NULL, body VARBINARY(512) NOT NULL, occurred_at BIGINT NOT NULL, INDEX(uid,id), INDEX(occurred_at))",
        "CREATE TABLE IF NOT EXISTS game_public_chat_status (id INT PRIMARY KEY, enabled_at BIGINT NOT NULL, last_flush_at BIGINT NOT NULL DEFAULT 0, dropped BIGINT NOT NULL DEFAULT 0)",
        "INSERT IGNORE INTO game_public_chat_status(id,enabled_at) VALUES(1,UNIX_TIMESTAMP())",
        /* Social Portal > Trade History: each completed trade, one row per side (action/trade.cpp) */
        "CREATE TABLE IF NOT EXISTS trade_log (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, uid INT NOT NULL, partner VARCHAR(18) NOT NULL DEFAULT '', world VARCHAR(24) NOT NULL DEFAULT '', gave VARCHAR(700) NOT NULL DEFAULT '', received VARCHAR(700) NOT NULL DEFAULT '', traded_at BIGINT NOT NULL, INDEX(uid, traded_at))",
        /* Ghosts: when each world was last visited (an abandoned one is haunted) and the ghosts in it - kind,x,y;... (action/ghosts.cpp) */
        "CREATE TABLE IF NOT EXISTS world_ghosts (world VARCHAR(64) NOT NULL PRIMARY KEY, last_visit BIGINT NOT NULL DEFAULT 0, ghosts VARCHAR(1024) NOT NULL DEFAULT '')",
        "CREATE TABLE IF NOT EXISTS guild_buffs (guild_id INT NOT NULL, kind INT NOT NULL, until BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, kind))", // @note Guild Potions: 12 hours for every member (action/consumables.cpp)
        "CREATE TABLE IF NOT EXISTS world_steam_engine (world VARCHAR(64) NOT NULL, idx INT NOT NULL, temp INT NOT NULL DEFAULT 0, at BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (world, idx))", // @note Steam Engine temperatures (action/steam.cpp)
        "CREATE TABLE IF NOT EXISTS world_cybot (world VARCHAR(64) NOT NULL, idx INT NOT NULL, cmds VARCHAR(160) NOT NULL DEFAULT '', active TINYINT NOT NULL DEFAULT 0, PRIMARY KEY (world, idx))", // @note the commands applied to each CyBot (action/cybot.cpp)
        "CREATE TABLE IF NOT EXISTS growshow_views (uid INT NOT NULL PRIMARY KEY, day INT NOT NULL DEFAULT 0, views INT NOT NULL DEFAULT 0)", // @note GrowShow TV prizes today (action/ads.cpp)
        "CREATE TABLE IF NOT EXISTS world_path_marker (world VARCHAR(64) NOT NULL, idx INT NOT NULL, id VARCHAR(16) NOT NULL, PRIMARY KEY (world, idx))", // @note Path Marker IDs (action/adventure.cpp)
        "CREATE TABLE IF NOT EXISTS world_gateway (world VARCHAR(64) NOT NULL, idx INT NOT NULL, story TEXT NOT NULL, options TEXT NOT NULL, PRIMARY KEY (world, idx))", // @note Gateway To Adventure stories (action/adventure.cpp)
        "CREATE TABLE IF NOT EXISTS world_fossil_prep (world VARCHAR(64) NOT NULL, idx INT NOT NULL, ready_at BIGINT NOT NULL, polished TINYINT NOT NULL DEFAULT 0, PRIMARY KEY (world, idx))", // @note fossils in Prep Stations (action/fossils.cpp)
        "CREATE TABLE IF NOT EXISTS world_auction (world VARCHAR(64) NOT NULL, idx INT NOT NULL, owner VARCHAR(32) NOT NULL, item INT NOT NULL, count INT NOT NULL, price BIGINT NOT NULL, end_at BIGINT NOT NULL, top VARCHAR(32) NOT NULL DEFAULT '', bid BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (world, idx))", // @note running auctions (action/auction.cpp)
        "CREATE TABLE IF NOT EXISTS world_auction_sold (world VARCHAR(64) NOT NULL, idx INT NOT NULL, PRIMARY KEY (world, idx))", // @note Auction Blocks to turn Sold Out when their world opens
        "CREATE TABLE IF NOT EXISTS world_cctv (world VARCHAR(64) NOT NULL, idx INT NOT NULL, flags INT NOT NULL DEFAULT 15, PRIMARY KEY (world, idx))", // @note Security Camera triggers (action/security_camera.cpp)
        "CREATE TABLE IF NOT EXISTS world_cctv_log (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, world VARCHAR(64) NOT NULL, kind TINYINT NOT NULL, growid VARCHAR(32) NOT NULL, item INT NOT NULL DEFAULT 0, count INT NOT NULL DEFAULT 0, at BIGINT NOT NULL, rel TINYINT NOT NULL DEFAULT 2, INDEX (world, id))", // @note what the cameras saw
        "CREATE TABLE IF NOT EXISTS world_outfit (world VARCHAR(64) NOT NULL, idx INT NOT NULL, clothes VARCHAR(80) NOT NULL DEFAULT '', text VARCHAR(160) NOT NULL DEFAULT '', PRIMARY KEY (world, idx))", // @note Phone Booth / Mannequin outfits (action/outfits.cpp)
        "CREATE TABLE IF NOT EXISTS world_heart_monitor (world VARCHAR(64) NOT NULL, idx INT NOT NULL, uid INT NOT NULL, PRIMARY KEY (world, idx), INDEX (uid))", // @note whose each Heart Monitor is (action/heart_monitor.cpp)
        "CREATE TABLE IF NOT EXISTS world_fish_tank (world VARCHAR(64) NOT NULL, idx INT NOT NULL, fish VARCHAR(255) NOT NULL DEFAULT '', glow TINYINT NOT NULL DEFAULT 0, PRIMARY KEY (world, idx))", // @note the fish in each Fish Tank Port (action/fish_tank.cpp)
        "CREATE TABLE IF NOT EXISTS world_geiger_charger (world VARCHAR(64) NOT NULL, idx INT NOT NULL, started BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (world, idx))", // @note the Dead Geiger Counter in each Geiger Charger (automate/geiger.cpp)
        /* /renderworld snapshots (commands/renderworld.cpp): the site draws /worlds/<name>.png from these */
        "CREATE TABLE IF NOT EXISTS world_render (world VARCHAR(64) NOT NULL PRIMARY KEY, rendered_at BIGINT NOT NULL, width INT NOT NULL, height INT NOT NULL, weather INT NOT NULL DEFAULT 0, tiles MEDIUMTEXT NOT NULL, people TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS world_ssu (world VARCHAR(64) NOT NULL, idx INT NOT NULL, ghosts INT NOT NULL DEFAULT 0, PRIMARY KEY (world, idx))", // @note the ghosts in each Spirit Storage Unit (action/steam.cpp)
        "CREATE TABLE IF NOT EXISTS security_events (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, source VARCHAR(12) NOT NULL, kind VARCHAR(64) NOT NULL, severity VARCHAR(16) NOT NULL DEFAULT 'INFO', critical TINYINT NOT NULL DEFAULT 0, uid INT NOT NULL DEFAULT 0, growid VARCHAR(18) NOT NULL DEFAULT '', actor VARCHAR(64) NOT NULL DEFAULT '', world VARCHAR(24) NOT NULL DEFAULT '', detail VARCHAR(768) NOT NULL DEFAULT '', high_confidence TINYINT NOT NULL DEFAULT 0, occurred_at BIGINT NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'OPEN', reviewer VARCHAR(64) NOT NULL DEFAULT '', review_note VARCHAR(300) NOT NULL DEFAULT '', reviewed_at BIGINT NOT NULL DEFAULT 0, INDEX(occurred_at), INDEX(uid,high_confidence,occurred_at), INDEX(critical,status))",
        "ALTER TABLE security_events ADD COLUMN IF NOT EXISTS event_key VARCHAR(64) NULL",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_security_event_key ON security_events(event_key)",
        "CREATE TABLE IF NOT EXISTS security_control (id INT PRIMARY KEY, enabled TINYINT NOT NULL DEFAULT 1, auto_ban TINYINT NOT NULL DEFAULT 1, threshold INT NOT NULL DEFAULT 3, window_seconds INT NOT NULL DEFAULT 300, ban_seconds INT NOT NULL DEFAULT 86400)",
        "INSERT IGNORE INTO security_control(id) VALUES(1)",
        /* Anti-cheat rule modes (enforce / review / off), edited on /panel/admin/security; rows are seeded by tools/security.cpp */
        "CREATE TABLE IF NOT EXISTS security_rules (kind VARCHAR(64) NOT NULL PRIMARY KEY, mode VARCHAR(12) NOT NULL DEFAULT 'review', proven TINYINT NOT NULL DEFAULT 0, description VARCHAR(255) NOT NULL DEFAULT '', updated_by VARCHAR(64) NOT NULL DEFAULT '', updated_at BIGINT NOT NULL DEFAULT 0)",
        "CREATE TABLE IF NOT EXISTS broadcast_queue (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, message VARCHAR(300) NOT NULL, author VARCHAR(18) NOT NULL, role TINYINT NOT NULL, world VARCHAR(24) NOT NULL DEFAULT '', actor_id VARCHAR(64) NOT NULL DEFAULT '', status VARCHAR(16) NOT NULL DEFAULT 'PENDING', requested_at BIGINT NOT NULL, processed_at BIGINT NOT NULL DEFAULT 0, INDEX(status,id))",
        /* Staff actions asked for on the website (kick, freeze, unfreeze, nuke, unnuke): the game carries them out (security.cpp poll_site_staff_actions) */
        "CREATE TABLE IF NOT EXISTS staff_queue (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, action VARCHAR(16) NOT NULL, growid VARCHAR(18) NOT NULL DEFAULT '', world VARCHAR(24) NOT NULL DEFAULT '', seconds INT NOT NULL DEFAULT 0, actor VARCHAR(18) NOT NULL, role TINYINT NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'PENDING', note VARCHAR(120) NOT NULL DEFAULT '', requested_at BIGINT NOT NULL, processed_at BIGINT NOT NULL DEFAULT 0, INDEX(status,id))",
        "CREATE TABLE IF NOT EXISTS peer ("
            "uid INT AUTO_INCREMENT PRIMARY KEY,"
            "growid VARCHAR(18) UNIQUE,"
            "password VARCHAR(128),"
            "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,"
            "inventory BLOB"
        ")",
        "CREATE TABLE IF NOT EXISTS world ("
            "name VARCHAR(64) NOT NULL PRIMARY KEY,"
            "owner INT DEFAULT 0,"
            "blocks BLOB,"
            "objects BLOB"
        ")",

        /* The password field was 18 characters: a bcrypt/argon digest did not fit. */
        "ALTER TABLE peer MODIFY COLUMN password VARCHAR(128)",

        /* Game state - THE MAIN SOURCE is here, the site reads these. */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS site_user_id VARCHAR(64) DEFAULT NULL",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS clothing BLOB DEFAULT NULL",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS gems INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS level INT NOT NULL DEFAULT 1",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS xp INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS role TINYINT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS my_worlds BLOB DEFAULT NULL",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS recent_worlds BLOB DEFAULT NULL",

        /* Moderation - written from both the site and the game, both see the same row. */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS banned_until BIGINT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS muted_until BIGINT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS ban_reason VARCHAR(191) DEFAULT NULL",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS last_seen BIGINT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS online TINYINT NOT NULL DEFAULT 0",
        /* The world the player is in RIGHT NOW - the panel's "who is where" shows it. */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS current_world VARCHAR(64) DEFAULT NULL",

        "ALTER TABLE world ADD COLUMN IF NOT EXISTS banned_players BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS access_list BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS magplants BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS machines BLOB DEFAULT NULL", // @note Heart of Gaia, Tesseract Manipulator, Techno-Organic Engine
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS starship BLOB DEFAULT NULL", // @note Startopia: the Reactor's Star Fuel
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS game_rules BLOB DEFAULT NULL", // @note the Game Generator's rules and pieces
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS fish_ports BLOB DEFAULT NULL", // @note Training Ports (action/fish_training.cpp)
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS email_state TINYINT NOT NULL DEFAULT 0", // @note the site mirrors: 0 none, 1 unverified, 2 verified, 3 + two-step (Secure My Account)
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS providers BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS area_locks BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS boards MEDIUMBLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS doors BLOB DEFAULT NULL",
        /* Automatic reconnect after a disconnect (see tools/site_token.cpp) */
        "CREATE TABLE IF NOT EXISTS game_sessions (token INT NOT NULL PRIMARY KEY, growid VARCHAR(18) NOT NULL, uid INT NOT NULL DEFAULT 0, site_user_id VARCHAR(64) NOT NULL DEFAULT '', site_role VARCHAR(16) NOT NULL DEFAULT '', last_used BIGINT NOT NULL DEFAULT 0, INDEX (growid))",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS titles INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS role_skin INT NOT NULL DEFAULT -1", // @note the role skin picked in the options (action|setRoleSkin)
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS silent TINYINT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS quest_day INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS country_flag VARCHAR(8) DEFAULT NULL", // @note the flag last shown (country_flag): /renderworld pictures show it for offline players

        /*
          SERVER CONTROL - the site writes, the game reads (the bridge, every 10 s).
          maintenance: if 1, non-staff cannot enter and those inside are kicked.
          daily_*: legacy columns of the removed daily OldToken campaign (unused).
        */
        "CREATE TABLE IF NOT EXISTS server_control (id TINYINT PRIMARY KEY, maintenance TINYINT NOT NULL DEFAULT 0, maintenance_message VARCHAR(191) NOT NULL DEFAULT '', daily_enabled TINYINT NOT NULL DEFAULT 0, daily_until BIGINT NOT NULL DEFAULT 0, updated_at BIGINT NOT NULL DEFAULT 0)",
        "INSERT IGNORE INTO server_control (id) VALUES (1)",
        /* Staff switches of the event worlds (/event; automate/events.cpp): one digit per event, 0 calendar, 1 open, 2 closed */
        "ALTER TABLE server_control ADD COLUMN IF NOT EXISTS events VARCHAR(16) NOT NULL DEFAULT ''",
        "ALTER TABLE server_control MODIFY COLUMN events VARCHAR(64) NOT NULL DEFAULT ''",        // @note 16 events and room for more
        "ALTER TABLE server_control ADD COLUMN IF NOT EXISTS events_live VARCHAR(64) NOT NULL DEFAULT ''", // @note which events run (the game writes, the website shows)
        "ALTER TABLE server_control ADD COLUMN IF NOT EXISTS gazette TEXT DEFAULT NULL",            // @note the update notes the website writes for the gazette
        "ALTER TABLE server_control ADD COLUMN IF NOT EXISTS gazette_staff TEXT DEFAULT NULL",      // @note the same with the staff-only lines (staff read this one)
        "ALTER TABLE server_control ADD COLUMN IF NOT EXISTS growch_heart INT NOT NULL DEFAULT 0", // @note the Growch's heart (action/growch.cpp); after the table exists
        "ALTER TABLE server_control ADD COLUMN IF NOT EXISTS growch_points INT NOT NULL DEFAULT 0",
        "ALTER TABLE server_control ADD COLUMN IF NOT EXISTS growch_happy_until BIGINT NOT NULL DEFAULT 0",
        "ALTER TABLE server_control ADD COLUMN IF NOT EXISTS growch_season INT NOT NULL DEFAULT 0",
        /* Announcements: the same text on the site and in the game, for the chosen duration */
        "CREATE TABLE IF NOT EXISTS announcements (id INT AUTO_INCREMENT PRIMARY KEY, text VARCHAR(255) NOT NULL, author VARCHAR(24) NOT NULL DEFAULT '', created_at BIGINT NOT NULL DEFAULT 0, expires_at BIGINT NOT NULL DEFAULT 0)",
        /* Daily login record: the site gives the daily OldToken from here too (everyone who enters the game) */
        "CREATE TABLE IF NOT EXISTS daily_logins (uid INT NOT NULL, day CHAR(10) NOT NULL, site_user_id VARCHAR(64) DEFAULT NULL, growid VARCHAR(18) NOT NULL DEFAULT '', created_at BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (uid, day))",

        /*
          Server heartbeat.

          The site answers "is the game up?" from here; it used to look at the site's own
          table, and since the C++ server never wrote there, it showed "offline" even
          while the game was running.
        */
        "CREATE TABLE IF NOT EXISTS server_status ("
            "id TINYINT PRIMARY KEY,"
            "running TINYINT NOT NULL DEFAULT 0,"
            "players INT NOT NULL DEFAULT 0,"
            "worlds INT NOT NULL DEFAULT 0,"
            "beat_at BIGINT NOT NULL DEFAULT 0"
        ")",

        /*
          Site -> game delivery queue.

          Gems/items bought on the site cannot be written directly to the `peer` row:
          if the player is online at that moment the values sit in memory and are
          overwritten on exit, so the gift is lost. It is written to the queue, the game
          applies it at a suitable moment and marks the row.
        */
        "CREATE TABLE IF NOT EXISTS grant_queue ("
            "id INT AUTO_INCREMENT PRIMARY KEY,"
            "growid VARCHAR(18) NOT NULL,"
            "gems INT NOT NULL DEFAULT 0,"
            "item_id INT NOT NULL DEFAULT 0,"
            "item_count INT NOT NULL DEFAULT 0,"
            "reason VARCHAR(191) DEFAULT NULL,"
            "created_at BIGINT NOT NULL DEFAULT 0,"
            "applied_at BIGINT NOT NULL DEFAULT 0"
        ")",
        "CREATE INDEX IF NOT EXISTS grant_pending ON grant_queue (growid, applied_at)",

        /*
          Delivery result and source.

          result: 0 pending, 9 server processing, 1 applied, 2 could not be applied
          (e.g. market escrow - the item is not in the backpack or is untradeable).
          ref: ties the row to its record on the site (e.g. `listing:<id>:escrow`);
          the site reads the result from here.
        */
        "ALTER TABLE grant_queue ADD COLUMN IF NOT EXISTS result TINYINT NOT NULL DEFAULT 0",
        "ALTER TABLE grant_queue ADD COLUMN IF NOT EXISTS ref VARCHAR(96) DEFAULT NULL",
        "CREATE INDEX IF NOT EXISTS grant_ref ON grant_queue (ref)",

        /* Lock settings and machines - they used to never be saved */
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS is_public TINYINT NOT NULL DEFAULT 0",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS lock_state TINYINT NOT NULL DEFAULT 0",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS min_level TINYINT NOT NULL DEFAULT 1",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS displays BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS weathers BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS hubs BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS bpm INT NOT NULL DEFAULT 100",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS category INT NOT NULL DEFAULT 0",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS world_timer INT NOT NULL DEFAULT 0",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS xenonite INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS home_world VARCHAR(24) NOT NULL DEFAULT ''",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS fav_worlds VARCHAR(520) NOT NULL DEFAULT ''",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS life_goals VARCHAR(512) NOT NULL DEFAULT ''",
        /* Rift Cape / Rift Wings settings: u32 'RFT1' | 2 x (flags, 4 colours, cycle) */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS rift BLOB DEFAULT NULL",
        /* 1-Year Subscription / Royal Grow Pass (premium.cpp) */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS sub_until BIGINT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS royal_until BIGINT NOT NULL DEFAULT 0",
        /* Starter Farmer Pack: the last claim (action/starter_pack.cpp) */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS starter_pack_at BIGINT NOT NULL DEFAULT 0",
        /* Store products bought once per account (Pet Battle Pack; action/buy.cpp) */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS store_once VARCHAR(1024) NOT NULL DEFAULT ''",
        /* Supporter status from the website's OldToken deposits: 0, 1 Supporter, 2 Super Supporter (peer::supporter_paid) */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS supporter TINYINT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS premium_day INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS pass_points INT NOT NULL DEFAULT 0",
        /* Grow Pass track (grow_pass.cpp): the season and the claimed levels (bit n-1 = level n) */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS pass_season INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS pass_free INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS pass_royal INT NOT NULL DEFAULT 0",
        /* 36 tiers since the real track (bits 0-35) */
        "ALTER TABLE peer MODIFY COLUMN pass_free BIGINT NOT NULL DEFAULT 0",
        "ALTER TABLE peer MODIFY COLUMN pass_royal BIGINT NOT NULL DEFAULT 0",
        /* The season's items the claims belong to (a new season's items reopen their tiers), the day the Royal Gems were claimed */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS pass_content INT NOT NULL DEFAULT 0",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS royal_gems_day INT NOT NULL DEFAULT 0",
        /* Grow Pass Leaderboard: the top three of each finished season, the Grow Royals of the Month (grow_pass.cpp) */
        /* Redeem codes (action/redeem_code.cpp): filled by the owner; each account uses a code once */
        "CREATE TABLE IF NOT EXISTS redeem_codes (code VARCHAR(32) NOT NULL PRIMARY KEY, item INT NOT NULL, count INT NOT NULL DEFAULT 1, uses_left INT NOT NULL DEFAULT -1, expires_at BIGINT NOT NULL DEFAULT 0)",
        "CREATE TABLE IF NOT EXISTS redeem_code_uses (code VARCHAR(32) NOT NULL, uid INT NOT NULL, used_at BIGINT NOT NULL, PRIMARY KEY (code, uid))",
        "CREATE TABLE IF NOT EXISTS grow_pass_royals (season INT NOT NULL, place TINYINT NOT NULL, uid INT NOT NULL, growid VARCHAR(32) NOT NULL, points INT NOT NULL, PRIMARY KEY (season, place))",
        /* Timed consumable mods: u32 'MOD1' | u16 n | n x (u8 kind, i16 item, u32 until) */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS mods BLOB DEFAULT NULL",
        /* Wrench menu, achievements, Legendary Quest (profile.cpp) and the World Lock Bank */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS profile MEDIUMBLOB DEFAULT NULL",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS wl_bank BIGINT NOT NULL DEFAULT 0",
        /* World Lock Bank = the website's World Lock balance: moves the website settles (src/lib/wl-bank.ts) and its mirror */
        "CREATE TABLE IF NOT EXISTS wl_bank_moves (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, growid VARCHAR(32) NOT NULL, amount BIGINT NOT NULL, created_at BIGINT NOT NULL, result TINYINT NOT NULL DEFAULT 0, INDEX(result), INDEX(growid))",
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS site_wl BIGINT NOT NULL DEFAULT 0",
        /*
          ONE LOCK WALLET (site_bridge.cpp sync_locks, src/lib/lock-sync.ts): the backpack's World/Diamond/Blue Gem
          Locks and the website's World Lock balance are the same money. lock_sync = changes made on the website,
          applied to the backpack; lock_moves = backpack changes, applied to the website balance; peer.lock_synced =
          the backpack value both sides agree on (-1 = never synced: the whole backpack is reported once).
        */
        "ALTER TABLE peer ADD COLUMN IF NOT EXISTS lock_synced BIGINT NOT NULL DEFAULT -1",
        "CREATE TABLE IF NOT EXISTS lock_sync (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, growid VARCHAR(32) NOT NULL, delta BIGINT NOT NULL, strict TINYINT NOT NULL DEFAULT 0, ref VARCHAR(96) DEFAULT NULL, created_at BIGINT NOT NULL, applied_at BIGINT NOT NULL DEFAULT 0, result TINYINT NOT NULL DEFAULT 0, applied BIGINT NOT NULL DEFAULT 0, UNIQUE KEY lock_sync_ref (ref), INDEX lock_sync_pending (applied_at, growid))",
        "CREATE TABLE IF NOT EXISTS lock_moves (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, growid VARCHAR(32) NOT NULL, delta BIGINT NOT NULL, created_at BIGINT NOT NULL, done TINYINT NOT NULL DEFAULT 0, INDEX lock_moves_open (done, growid), INDEX lock_moves_peer (growid, done))",
        "CREATE TABLE IF NOT EXISTS market_sales (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, item_id INT NOT NULL, count INT NOT NULL, wls BIGINT NOT NULL, source VARCHAR(8) NOT NULL DEFAULT '', sold_at BIGINT NOT NULL, INDEX(item_id, sold_at), INDEX(sold_at))",
        "CREATE TABLE IF NOT EXISTS item_prices (item_id INT NOT NULL PRIMARY KEY, price_wl DOUBLE NOT NULL, updated_at BIGINT NOT NULL DEFAULT 0)",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS vendings BLOB DEFAULT NULL",
        /* Friends and guilds - managed in the game, the site reads (src/lib/game-social.ts) */
        "CREATE TABLE IF NOT EXISTS friends (uid INT NOT NULL, friend_uid INT NOT NULL, created_at BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (uid, friend_uid))",
        "CREATE TABLE IF NOT EXISTS friend_requests (from_uid INT NOT NULL, to_uid INT NOT NULL, created_at BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (from_uid, to_uid))",
        "CREATE TABLE IF NOT EXISTS guilds (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(24) NOT NULL UNIQUE, statement VARCHAR(128) NOT NULL DEFAULT '', home_world VARCHAR(24) NOT NULL DEFAULT '', owner_uid INT NOT NULL, created_at BIGINT NOT NULL DEFAULT 0)",
        "CREATE TABLE IF NOT EXISTS guild_members (uid INT NOT NULL PRIMARY KEY, guild_id INT NOT NULL, `rank` TINYINT NOT NULL DEFAULT 0, joined_at BIGINT NOT NULL DEFAULT 0)",
        "CREATE TABLE IF NOT EXISTS guild_invites (guild_id INT NOT NULL, uid INT NOT NULL, from_uid INT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, uid))",

        /* Block data can exceed 64 KB (BLOB): so a world with many signs/trees is not truncated */
        "ALTER TABLE world MODIFY COLUMN blocks MEDIUMBLOB",
        "ALTER TABLE world MODIFY COLUMN objects MEDIUMBLOB",

        /* /nuke (Growtopia): a nuked world is inaccessible to players; unix time of the nuke, 0 = not nuked */
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS nuked INT NOT NULL DEFAULT 0",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS nuked_by VARCHAR(18) NOT NULL DEFAULT ''",
        /*
          /clearworld keeps a full copy of the world row first (every column the
          world table has, plus who/when/why), so a cleared world can be put back.
        */
        "CREATE TABLE IF NOT EXISTS world_backup (backup_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, backup_at BIGINT NOT NULL DEFAULT 0, backup_by VARCHAR(18) NOT NULL DEFAULT '', backup_reason VARCHAR(32) NOT NULL DEFAULT '', name VARCHAR(64) NOT NULL, INDEX(name, backup_at))",

        /*
          The once-a-second delivery poll (site_bridge.cpp deliver_pending) asks
          "who has rows with applied_at = 0?": this index answers it without
          reading the table, and an empty answer costs next to nothing.
        */
        "CREATE INDEX IF NOT EXISTS grant_unapplied ON grant_queue (applied_at, growid)",
        /* "My Worlds" at every login (peer::mysql_select_all) looked for the player's worlds by reading every world row */
        "CREATE INDEX IF NOT EXISTS world_owner ON world (owner)",
        /* VIP Entrance lists ("The List"), see world.hpp vip_entrance */
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS vip_entrances BLOB DEFAULT NULL",
        "ALTER TABLE world ADD COLUMN IF NOT EXISTS friend_entrances BLOB DEFAULT NULL"
    };

    for (const char *query : schema)
    {
        if (mysql_query(db, query))
        {
            /*
              An existing-column/index error is not an expected situation -
              we use `IF NOT EXISTS` - but so that version differences do not
              surprise us we only report it and do not stop the server.
            */
            std::fprintf(stderr, "[schema] %s  <-  %s\n", mysql_error(db), query);
        }
    }
}

namespace
{
    constexpr const char *DEFAULT_DB_NAME = "oldgrowtopia";

    /*
      The database name used by older versions.

      ONLY for a one-time migration: the production player, world and delivery
      records are stored under this name. On the first start the tables are MOVED
      to the new database (not copied), and the old database is dropped once it is
      empty. After the migration is done this constant and the function below can
      be removed.
    */
    constexpr const char *LEGACY_DB_NAME = "gurotopia";

    std::vector<std::string> column_of(const std::string &query)
    {
        std::vector<std::string> out{};
        if (mysql_query(db, query.c_str())) return out;
        MYSQL_RES *result = mysql_store_result(db);
        if (!result) return out;
        while (MYSQL_ROW row = mysql_fetch_row(result))
            if (row[0]) out.emplace_back(row[0]);
        mysql_free_result(result);
        return out;
    }

    /** Moves the tables in the old database to the new one; no data is lost. */
    void migrate_legacy_database()
    {
        const std::vector<std::string> tables = column_of(std::format(
            "SELECT TABLE_NAME FROM information_schema.TABLES "
            "WHERE TABLE_SCHEMA = '{0}' AND TABLE_NAME NOT IN "
            "(SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = '{1}')",
            LEGACY_DB_NAME, gDb_config.name
        ));

        for (const std::string &table : tables)
        {
            const std::string query = std::format(
                "RENAME TABLE `{0}`.`{2}` TO `{1}`.`{2}`", LEGACY_DB_NAME, gDb_config.name, table
            );
            if (mysql_query(db, query.c_str()))
                std::fprintf(stderr, "[migrate] %s  <-  %s\n", mysql_error(db), query.c_str());
            else
                std::printf("[migrate] table %s moved to the new database\n", table.c_str());
        }

        // Drop the old database if it is empty now; if something is left (a conflict) leave it alone
        const std::vector<std::string> left = column_of(std::format(
            "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = '{}'", LEGACY_DB_NAME
        ));
        const std::vector<std::string> exists = column_of(std::format(
            "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = '{}'", LEGACY_DB_NAME
        ));
        if (!exists.empty() && left.empty())
            mysql_query(db, std::format("DROP DATABASE `{}`", LEGACY_DB_NAME).c_str());
    }
}

void mysql_connect()
{
    /*
      CONNECTION REQUIREMENT.

      Previously, if a connection could not be made the server started anyway:
      players logged in and every save silently failed. That is exactly what
      happens when MariaDB starts later than the game server after the VDS
      reboots. Now it is retried for 60 seconds; if it still fails the process
      exits and pm2 restarts it.

      Reconnect is ON: MariaDB closes an idle connection after the default
      8 hours (wait_timeout). On the morning after a night with no players the
      server could not save anything.
    */
    for (int attempt = 1; ; ++attempt)
    {
        db = mysql_init(NULL);
        const my_bool reconnect = 1;
        mysql_options(db, MYSQL_OPT_RECONNECT, &reconnect);
        mysql_options(db, MYSQL_SET_CHARSET_NAME, "utf8mb4");

        if (mysql_real_connect(db, gDb_config.host.c_str(), gDb_config.user.c_str(), gDb_config.passwd.c_str(), NULL, gDb_config.port, NULL, 0ul) != NULL)
            break;

        std::fprintf(stderr, "[MariaDB] connect attempt %d/30: %s\n", attempt, mysql_error(db));
        mysql_close(db);
        if (attempt >= 30)
        {
            std::fprintf(stderr, "[MariaDB] could not connect - shutting down\n");
            std::exit(EXIT_FAILURE);
        }
        std::this_thread::sleep_for(std::chrono::seconds(2));
    }
    std::printf("connected to MariaDB server on %s:%d\n", db->host, db->port);

    mysql_query(db, std::format("CREATE DATABASE IF NOT EXISTS `{}` CHARACTER SET utf8mb4", gDb_config.name).c_str());
    // Alternate databases (including tests) must never move or drop legacy production tables.
    if (gDb_config.name == DEFAULT_DB_NAME) migrate_legacy_database();

    if (mysql_select_db(db, gDb_config.name.c_str()))
    {
        std::fprintf(stderr, "[MariaDB] could not select database %s: %s\n", gDb_config.name.c_str(), mysql_error(db));
        std::exit(EXIT_FAILURE);
    }

    create_table_if_not_exist();
}

unsigned long db_write_errors = 0;
/* hStmt */

hStmt::hStmt(const std::string &query)
{
    this->pStmt = mysql_stmt_init(db);
    if (!pStmt) 
    {
        ++db_write_errors;
        std::fprintf(stderr, "%s\n", mysql_error(db));
    }
    if (mysql_stmt_prepare(pStmt, query.c_str(), (u_long)query.size()))
    {
        ++db_write_errors;
        std::fprintf(stderr, "%s\n", mysql_error(db));
    }
}
hStmt::~hStmt() 
{
    if (mysql_stmt_close(pStmt))
    {
        std::fprintf(stderr, "%s\n", mysql_error(db));
    }
}

void hStmt::bind_param(MYSQL_BIND *param)
{
    if (mysql_stmt_bind_param(pStmt, param)) log_err();
}
void hStmt::execute()
{
    if (mysql_stmt_execute(pStmt)) log_err();
}
void hStmt::fetch()
{
    int value = mysql_stmt_fetch(pStmt);
    if (value == 1 || value == MYSQL_DATA_TRUNCATED) log_err();
    else if (value == 0 || value == MYSQL_NO_DATA) /*@todo do something later...*/; // @note success
}


/* ~ hStmt ~ */


MYSQL_BIND make_bind_in(const signed &buffer)
{
    return { .buffer = (void*)&buffer, .buffer_type = MYSQL_TYPE_LONG };
}
MYSQL_BIND make_bind_in(const unsigned &buffer)
{
    return { .buffer = (void*)&buffer, .buffer_type = MYSQL_TYPE_LONG, .is_unsigned = true };
}
MYSQL_BIND make_bind_in(const long &buffer)
{
    return { .buffer = (void*)&buffer, .buffer_type = MYSQL_TYPE_LONG };
}
MYSQL_BIND make_bind_in(const long long &buffer)
{
    return { .buffer = (void*)&buffer, .buffer_type = MYSQL_TYPE_LONGLONG };
}
MYSQL_BIND make_bind_in(const float &buffer)
{
    return { .buffer = (void*)&buffer, .buffer_type = MYSQL_TYPE_FLOAT };
}
MYSQL_BIND make_bind_in(const std::string &buffer)
{
    return { .buffer = (void*)buffer.c_str(), .buffer_length = (u_long)buffer.size(), .buffer_type = MYSQL_TYPE_STRING };
}
MYSQL_BIND make_bind_in(const std::vector<u_char> &buffer)
{
    return { .buffer = (void*)buffer.data(), .buffer_length = (u_long)buffer.size(), .buffer_type = MYSQL_TYPE_BLOB };
}
MYSQL_BIND make_bind_in(const ::blob &buffer)
{
    return { .buffer = (void*)buffer.data().data(), .buffer_length = (u_long)buffer.size(), .buffer_type = MYSQL_TYPE_BLOB };
}

void row_update::mix(const void *data, std::size_t size) noexcept
{
    const u_char *p = static_cast<const u_char*>(data);
    for (std::size_t i = 0; i < size; ++i) { this->hash ^= p[i]; this->hash *= 1099511628211ull; }
}
row_update::value &row_update::add(const std::string &column, kind type)
{
    this->mix(column.data(), column.size());
    this->mix(&type, sizeof(type));
    return this->values.emplace_back(value{ .column = column, .type = type });
}
void row_update::set(const std::string &column, signed v)    { this->add(column, kind::i32).i = v; this->mix(&v, sizeof(v)); }
void row_update::set(const std::string &column, unsigned v)  { this->add(column, kind::u32).u = v; this->mix(&v, sizeof(v)); }
void row_update::set(const std::string &column, long long v) { this->add(column, kind::i64).l = v; this->mix(&v, sizeof(v)); }
void row_update::set(const std::string &column, float v)     { this->add(column, kind::f32).f = v; this->mix(&v, sizeof(v)); }
void row_update::set(const std::string &column, const std::string &v)
{
    this->add(column, kind::text).text = v;
    const std::size_t n = v.size();
    this->mix(&n, sizeof(n)); this->mix(v.data(), n);
}
void row_update::set(const std::string &column, const std::vector<u_char> &v)
{
    this->add(column, kind::bytes).bytes = v;
    const std::size_t n = v.size();
    this->mix(&n, sizeof(n)); this->mix(v.data(), n);
}
void row_update::set(const std::string &column, const ::blob &v)
{
    this->set(column, const_cast<::blob&>(v).data());
}

bool row_update::execute(const std::string &key_value)
{
    if (this->values.empty()) return true;
    std::string sql = std::format("UPDATE {} SET ", this->table);
    for (std::size_t i = 0; i < this->values.size(); ++i)
        sql += std::format("{}{} = ?", i ? ", " : "", this->values[i].column);
    sql += std::format(" WHERE {} = ?", this->key);

    // The values no longer move from here on, so the binds can point at them
    std::vector<MYSQL_BIND> binds;
    binds.reserve(this->values.size() + 1);
    for (const value &v : this->values)
        switch (v.type)
        {
            case kind::i32:   binds.push_back(make_bind_in(v.i)); break;
            case kind::u32:   binds.push_back(make_bind_in(v.u)); break;
            case kind::i64:   binds.push_back(make_bind_in(v.l)); break;
            case kind::f32:   binds.push_back(make_bind_in(v.f)); break;
            case kind::text:  binds.push_back(make_bind_in(v.text)); break;
            case kind::bytes: binds.push_back(make_bind_in(v.bytes)); break;
        }
    binds.push_back(make_bind_in(key_value));

    const unsigned long errors = db_write_errors;
    ::hStmt stmt{ sql };
    stmt.bind_param(binds.data());
    stmt.execute();
    return errors == db_write_errors;
}

MYSQL_BIND make_bind_out(signed &buffer)
{
    return { .buffer = &buffer, .buffer_type = MYSQL_TYPE_LONG };
}
MYSQL_BIND make_bind_out(unsigned &buffer)
{
    return { .buffer = &buffer, .buffer_type = MYSQL_TYPE_LONG, .is_unsigned = true };
}
MYSQL_BIND make_bind_out(long &buffer)
{
    return { .buffer = &buffer, .buffer_type = MYSQL_TYPE_LONG };
}
MYSQL_BIND make_bind_out(long long &buffer)
{
    return { .buffer = &buffer, .buffer_type = MYSQL_TYPE_LONGLONG };
}
MYSQL_BIND make_bind_out(float &buffer)
{
    return { .buffer = &buffer, .buffer_type = MYSQL_TYPE_FLOAT };
}
MYSQL_BIND make_bind_out(std::string &buffer)
{
    /*
      8 KiB.

      It was 1 KiB; the `my_worlds` column can hold 200 world names and the read
      was cut off with MYSQL_DATA_TRUNCATED - the list was silently trimmed.
    */
    buffer.resize(8192, '\0');

    return { .buffer = buffer.data(), .buffer_length = (u_long)buffer.size(), .buffer_type = MYSQL_TYPE_STRING };
}
MYSQL_BIND make_bind_out(std::vector<u_char> &buffer)
{
    buffer.resize(cord(0, 60)* sizeof(::block));

    return { .buffer = buffer.data(), .buffer_length = (u_long)buffer.size(), .buffer_type = MYSQL_TYPE_BLOB };
}
MYSQL_BIND make_bind_out(::blob &buffer)
{
    buffer.resize(cord(0, 60)* sizeof(::block));

    return { .buffer = buffer.data().data(), .buffer_length = (u_long)buffer.size(), .buffer_type = MYSQL_TYPE_BLOB };
}
