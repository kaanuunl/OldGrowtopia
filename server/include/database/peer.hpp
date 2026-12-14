#pragma once

#include <cmath> // @note std::floor
#include <deque> // @note std::deque
#include <functional>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include "profile.hpp"

enum bgra : u_int
{
    BLUE  = 0xff000000,
    GREEN = 0x00ff0000,
    RED   = 0x0000ff00,
    ALPHA = 0x000000ff
};

/* id, count */
struct slot {
    slot(short _id = 0, short _count = 0) : id(_id), count(_count) {}
    short id{};
    short count{}; // @note total amount of that item

    ::blob to_blob() const;
};

/* x, y */
struct pos {
    pos() = default;
    pos(float _x, float _y) : x(_x), y(_y) {}
    pos(int _x, int _y)     : x(_x), y(_y) {}
    pos(u_int _x, u_int _y) : x(_x), y(_y) {} // @todo can this even be unsigned?

    float x, y;

    /* @param pixel 
    *   true to divide by 32 pixels for true tile. 
    *   false to multiply by 32 for percise position. 
    */
    pos by_32(bool pixel = false) const { 
        return (pixel) ? 
            pos{std::floor/*<auto>*/(x/32.0f), std::floor/*<auto>*/(y/32.0f)} : 
            pos{x*32.0f, y*32.0f}; 
    }

    int x_int() const { return std::floor<int>(x); }
    int y_int() const { return std::floor<int>(y); }

    u_int x_u_int() const { return std::floor<u_int>(x); }
    u_int y_u_int() const { return std::floor<u_int>(y); }

    auto operator<=>(const pos&) const = default;
};

struct Billboard {
    short id{0}; // @note the item they're selling
    bool show{};
    bool isBuying{};
    int price{1};
    bool perItem{}; // @note true if world locks per item, false if items per world lock
};

/** The format marker of the `peer.clothing` column ('CLO1'). */
constexpr u_int CLOTHING_MAGIC = 0x314F4C43u;

/** Undyed hair (the tint is multiplied over the hair texture). */
constexpr u_int HAIR_NATURAL = 0xFFFFFFFFu;
/** The old default hair tint (yellow) - saved records holding it are undyed hair. */
constexpr u_int HAIR_OLD_DEFAULT = 0x00FFFFFFu;

/* Timed mods put on by consumables (action/consumables.cpp) */
enum class mod_kind : u_char
{
    FROZEN = 1, CURSED, ZOMBIE, DEVIL_HORNS, GOLDEN_HALO, HAUNTED, BLUE, GREEN, BRONZE,
    SLOW, FLOATY, SPEEDY, LUCKY, LAVA_PROOF, STINKY, PERFUMED, VALENTINE, XP_FOOD, MALPRACTICE, IRRADIATED, RECOVERING,
    SLIMED, MIND_CONTROL, // @note a ghost's touch (action/ghosts.cpp); the order is the storage order: append only
    DELECTABLE,          // @note Growlectables: 25% chance of double Growtokens from the Daily Quest
    SPARKLING_GEMS, SPICEY_SKILLS, BUFF_DURATION, FLAVORSOME_MUSIC, GEM_BONUS, // @note Gemonade, Skill Spice, Glutton's Gazpacho, Composer's Cookie, Gemmin' Juice
    ECTOJUICED,          // @note EctoJuicer: an extra Boss Goo from the next Boss Ghost banished (action/ghosts.cpp)
    FISH_GEMS, TREE_GROWTH, SURGERY_XP, SUPERHERO_GEMS, FISHING_SKILL, BREAKING_GEMS, PET_GEMS, CONSUMABLE_XP, // @note the Cooking update's food buffs
    TRIPLE_XP, HAPPY_GROWCH, TREE_DECORATION, HIGH_JUMP, GHOST_XP, CALM_NERVES, PURIFIED_SCYTHE,                 // @note holiday foods, Tea, Purity Mooncake
    ON_FIRE, NEON_GUM, JANEWAY_SPEEDY, HEART_COOKIES, SURGERY_XP_BIG,                                             // @note Wasabi Peas, Neon Gum, Janeway's Coffee, Heart Cookies, Deep-Fried Tropical Ice Cream
    GUILD_GEIGER, GUILD_GROW, GUILD_GEMS, GUILD_BIG_FISH, GUILD_BLOCKS,                                           // @note the Guild Potions (the leader drinks, every member gets it)
    PUNCH_DAMAGE,                                                                                                 // @note Blood Truffle Biscuits with Sweet Radish Pie
    MALADY_TORN_PUNCHING_MUSCLE, MALADY_GEM_CUTS, MALADY_CHICKEN_FEET, MALADY_GRUMBLETEETH, MALADY_BROKEN_HEART,  // @note the maladies (action/maladies.cpp), in malady order
    MALADY_CHAOS_INFECTION, MALADY_MOLDY_GUTS, MALADY_BRAINWORMS, MALADY_LUPUS, MALADY_ECTO_BONES, MALADY_FATTY_LIVER,
    MALADY_VICIOUS,                                                                                               // @note rides along with a Vicious one
    WINTERFEST_CROWN_RED, WINTERFEST_CROWN_GREEN, WINTERFEST_CROWN_SILVER, WINTERFEST_CROWN_GOLD,                 // @note the paper crowns (CHAR_FLAG2 0x1-0x8)
    BIG_APPETITE                                                                                                  // @note Meat, Nutri-goop: bigger for a moment (CHAR_FLAG2_GLOVE_OF_GIANTS)
};
/* A player in a Game Generator game (action/game_generator.cpp) - memory only */
struct game_player
{
    bool in{};
    std::string world{};
    u_char team{};          // @note 0 free for all (grey), 1-4
    int lives{};            // @note -1 = infinite
    int score{};
    int hits{};             // @note punches taken since the last respawn
    int last_hitter{};      // @note user id of who punched last (the kill goes to them)
    u_char flag{};          // @note the team of the enemy flag being carried (0 = none)
    bool on_goal{};         // @note standing on their Game Goal (it scores once a visit)
    ::pos flag_home{-1, -1};
};

/* A Star Voyage in progress (action/startopia.cpp) - memory only */
struct voyage_state
{
    bool active{};
    std::string world{};
    ::pos helm{};
    u_char sector{};
    u_char mission{};
    std::string title{};    // @note the mission's name (a variant such as "Pirate Attack")
    u_char step{};
    int ship{100}, crew{100}, rep{100};
    int encounter{-1};      // @note an encounter that needs a tool first (-1 = none)
    std::string note{};
};

/* An operation in progress (action/dialog_return/surgery.cpp) - memory only */
struct surgery_state
{
    bool active{};
    std::string world{};
    ::pos at{};
    bool train{};          // @note Train-E: practice, no prize
    int patient{};         // @note a player on a Hospital Bed (user id); 0 = a robot
    u_char diagnosis{};
    bool diagnosed{}, labkit{}, fixed{};
    float temp{98.6f};
    bool fever{};          // @note the temperature is climbing
    int pulse{4};          // @note 4 strong, 3 good, 2 weak, 1 very weak, 0 extremely weak; below 0 = bled out
    int bleeding{};        // @note 0 none, 1 losing blood, 2 losing blood very quickly
    int incisions{};
    int dirt{};            // @note 0 clean, 1 not sanitary, 2 unsanitary
    bool cant_see{};
    int sleep{};           // @note moves of anesthetic left (0 = awake)
    int slept{-1};         // @note moves since the anesthetic (-1 = never)
    int heart{-1};         // @note moves since the heart stopped (-1 = beating)
    int broken{}, shattered{};
    int cuts{};            // @note incisions needed before Fix It
    bool tough{}, resistant{}, filthy{}, hyperactive{}, hemophiliac{};
    u_char malady{};       // @note a player patient's malady being cured (action/maladies.hpp); 0 = none
    bool vicious{};
    int moves{};
    std::string note{};    // @note what happened last
};

struct timed_mod
{
    mod_kind kind{};
    short item{};          // @note the consumable that put it on
    long long until{};     // @note unix time it ends
};
/** The format marker of the `peer.mods` column ('MOD1'). */
constexpr u_int MODS_MAGIC = 0x31444f4du;

/** The format marker of the `peer.rift` column ('RFT1'). */
constexpr u_int RIFT_MAGIC = 0x31544652u;

/*
  Rift Cape / Rift Wings: two looks the client swaps between, every `cycle`
  seconds while Time Dilation is on. Sent as OnRiftCape / OnRiftWings
  (action/dialog_return/rift.cpp has the bit layout, read from the client).
*/
struct rift_look
{
    u_int flags{};
    std::array<u_int, 4> colors{}; // @note cape: cape 1, cape 2, collar 1, collar 2 - wings: wings 1, wings 2, metal 1, metal 2
    u_int cycle{30};               // @note seconds
};

/** A colour as the client stores it (bgra: 0xBBGGRRAA), opaque. */
constexpr u_int rift_rgb(u_int r, u_int g, u_int b) { return (b << 24) | (g << 16) | (r << 8) | 0xffu; }

/* Growtopia's own first looks: collar and aura on, the second style opens on movement; 30 s cycle */
inline constexpr ::rift_look RIFT_CAPE_DEFAULT{ 6115u, { rift_rgb(147, 56, 143), rift_rgb(137, 30, 43), rift_rgb(34, 35, 63), rift_rgb(34, 35, 63) }, 30u };
/* Open wings with the first trail; feathers, then bionic blades; 30 s cycle */
inline constexpr ::rift_look RIFT_WINGS_DEFAULT{ 120115u, { rift_rgb(255, 255, 255), rift_rgb(93, 22, 200), rift_rgb(220, 220, 220), rift_rgb(255, 200, 37) }, 30u };

/** One of Crazy Jim's Life Goals (action/dialog_return/life_goals.cpp). */
struct life_goal
{
    u_char kind{};      // @note life_goals.cpp `kind`; 0 = not rolled yet
    int target{};
    int progress{};
    short item{};       // @note "Deliver": the item Crazy Jim wants
    u_char prize{};     // @note Gems / XP / seeds
    int amount{};
    short prize_item{}; // @note the seed of a seed prize
    int done_day{};     // @note the UTC day it was finished; 0 = still going
};

/** Life Goals, Awesomeness and the Daily Bonuses (saved in `peer.life_goals`). */
struct life_state
{
    std::array<life_goal, 3> goals{};
    int awesomeness{};  // @note 0-100: 1% per finished Life Goal
    int life_day{};     // @note the day the Life Bonus was paid
    int token_day{};    // @note the day the Token Bonus was paid
    int gem_day{};      // @note the day the Gem Bonus was paid
    int gems_day{};     // @note the day `gems_today` belongs to
    int gems_today{};   // @note Gems picked up that day (Gem Bonus)
    int paw_day{};      // @note the day the Player Appreciation Week gift was given (automate/event_goods.cpp)

    std::string encode() const;
    void decode(const std::string &text);
};

enum role : u_char {
    PLAYER, 
    MODERATOR, 
    DEVELOPER,
    FOUNDER     // @note the OldGrowtopia system account: above every developer
};

enum pstate : int
{
    S_GHOST       = 0x00000001,
    S_DOUBLE_JUMP = 0x00000002,
    S_INVISIBLE   = 0x00000004,
    S_DUCT_TAPE   = 0x00002000,
    /*
      The Super Supporter look (larger name, the big green wrench): the bit
      OnSuperSupportState sets in the avatar's flags. Those flags are the same
      word a SET_CHARACTER_STATE packet carries (@20) and the client replaces
      them whole with every such packet, so the character state must carry it
      too or the next state (/ghost, /invis, duct tape, clothes) drops it.
    */
    S_SUPER_SUPPORT = 0x01000000
};

/** How many worlds "Favorite Worlds" (My Worlds) keeps. */
constexpr std::size_t FAV_WORLDS_MAX = 20ull;

class peer {
public:
    ~peer();

    bool load(const std::string &growid, const std::string &password, bool trusted = false);

    /**
     * Writes the game state to the database.
     *
     * THE GAME IS THE MAIN SOURCE: gems, level, XP, clothing, inventory and worlds
     * are produced here; the site READS this table and shows it in the panel.
     * The original version wrote only the inventory, and that inside the
     * destructor - if the server crashed all of it was lost.
     */
    void persist();

    /**
     * The periodic autosave (every 5 s): the row to write and its fingerprint,
     * or nothing when the player has not changed since the last autosave
     * (`last_seen` is still refreshed once a minute). Call autosaved() once
     * the batch is committed.
     */
    std::optional<std::pair<::row_update, std::uint64_t>> autosave_row();
    void autosaved(std::uint64_t fingerprint) noexcept;

    /**
     * REFRESHES the ban/mute state from the database.
     *
     * A ban issued on the site must take effect while the player is already in the
     * game; looking once at login is not enough.
     */
    void refresh_moderation();

    /** Banned? (no if it has expired) */
    bool is_banned() const;
    /** Muted? */
    bool is_muted() const;
    /**
     * Duct tape over the mouth (Growtopia's mute): a mute from staff or the
     * site, or the Duct Tape item. Everyone sees the tape (character state
     * S_DUCT_TAPE) and the player's chat comes out muffled.
     */
    bool taped() const;
    /** The tape state everyone was last shown (site_bridge refresh_tapes() announces changes). */
    bool tape_shown{false};

    bool exists(const std::string &growid);

    template<typename T>
    void mysql_insert(const std::string &column, const T &value);

    template<typename T>
    void mysql_update(const std::string &column, const T &value);

    /** While set, mysql_update() adds to this row instead of writing (persist_columns). */
    ::row_update *collect{};
    std::uint64_t autosave_fingerprint{};
    std::time_t autosave_at{};
    /** Every saved column except last_seen, through mysql_update(). */
    void persist_columns();

    template<typename T>
    T    mysql_select(const std::string &column, const std::string &arg = "");
    void mysql_select_all();

    int user_id{}; // @note unqiue user id.
    std::string growid{""}, password{""};
    /** The user ID on the site (cuid) - comes from the signed token. */
    std::string site_user_id{""};
    /**
     * Ban end (unix seconds). 0 = no ban, -1 = permanent.
     *
     * Written from both the site and the game; both sides read the SAME row,
     * so a ban issued in the panel is valid in the game too.
     */
    long long banned_until{0};
    /** Mute end (unix seconds). 0 = no mute, -1 = permanent. */
    long long muted_until{0};
    /*
      Growtopia's paid perks, bought on the site with OldToken (dialog_return/premium.cpp):
      the 1-Year Subscription and the Royal Grow Pass (a month). Unix end times;
      `premium_day` is the UTC day the daily rewards were last given.
    */
    long long sub_until{0};
    long long royal_until{0};
    long long starter_pack_at{0}; // @note last Starter Farmer Pack claim (unix time; action/starter_pack.cpp)
    std::string store_once{};     // @note store products with the "once" flag already bought (comma-separated buttons; action/buy.cpp)
    /** Supporter status from the website's membership plan (peer.supporter, written by the site while the plan runs): 0, 1 Supporter, 2 Super Supporter. See supporter_tier(). */
    u_char supporter_paid{0};
    int premium_day{0};
    int pass_points{0}; // @note Grow Pass points (this season)
    int pass_season{0};     // @note the season (UTC year*100+month) the points and claims belong to
    unsigned long long pass_free{0};  // @note claimed free rewards, bit n-1 = tier n (grow_pass.cpp, 36 tiers)
    unsigned long long pass_royal{0}; // @note claimed Royal rewards
    int pass_content{0};    // @note the season items (grow_pass.cpp CONTENT) the claims belong to
    int royal_gems_day{0};  // @note the UTC day the Royal Grow Pass's 5,500 Gems were last claimed
    /** Ban reason - shown to the player at login. */
    std::string ban_reason{""};

    /** The role name on the site: PLAYER | ADMIN | DEVELOPER */
    std::string site_role{""};
    /** Did the login come with the site's signed token? No password is asked. */
    bool trusted_login{false};
    /**
     * Was the account REALLY read from the database?
     *
     * `persist` requires this: writing an unread object stamps the default values
     * (0 gems, level 1, empty inventory) over the record. It has already bitten us
     * once.
     */
    bool loaded{false};
    bool authenticated{false};
    /** When the connection opened (unix): a connection that never logs in is dropped after a while (connect.cpp). */
    std::time_t connected_at{};
    std::time_t created_at{}; // @note when inserted in SQL (account age)
    u_char role{};
    std::array<float, 10ull> clothing{}; // @note peer's clothing {id, clothing::}
    u_char punch_effect{}; // @note last equipped clothing that has a effect. supporting 0-255 effects.

    int netid{}; // @note peer's netid is world identity. this will be useful for many packet sending
    std::string display_growid{}; // @note use this for displaying growid, never use ::growid
    std::string country{};
    std::string client_mac{}; // Validated client-reported value, unverified; session-only.

    ::rift_look rift_cape{ RIFT_CAPE_DEFAULT };
    ::rift_look rift_wings{ RIFT_WINGS_DEFAULT };
    bool rift_set{};          // @note the `rift` column held settings
    short morph{};            // @note the worn Morph item shown in its morph form (wrench > Transform; morph.cpp), memory only
    std::string wolf_world{}; // @note the WOLFWORLD a Wolf Whistle sent them to (special_worlds.cpp), memory only
    long long wolf_until{};   // @note when its 10 minutes run out
    short fish_bait{};        // @note fishing (action/fishing.cpp): the bait on the line, 0 = not fishing
    ::pos fish_tile{}, fish_from{};       // @note where the line went, where they stood
    long long fish_bite_at{}, fish_bite_end{}; // @note steady ms: the next splash, the end of the one going on
    long long fish_reeled{};  // @note steady ms: when the line was last reeled in (the same punch can arrive twice)
    long long fish_cast{};    // @note steady ms: when the line went out (the cast's own movement packets are no punch)

    u_int skin_color{ 2527912447 };
    u_int hair_color = HAIR_NATURAL; // @note a tint over the hair's own colours: white = undyed

    int state{}; // @note using pstate::

    ::Billboard billboard{};

    ::pos pos{}; // @note position 1D {x, y}
    ::pos rest_pos{}; // @note respawn position {x, y}
    bool facing_left{}; // @note peer is directed towards the left direction
    short pain_hp{ 10 };

    int slot_size{16}; // @note amount of slots this peer has | were talking total slots not itemed slots, to get itemed slots do slot.size()
    std::vector<slot> slots{}; // @note an array of each slot. storing {id, count}
    /*
    * @brief set slot::count to nagative value if you want to remove an amount. 
    * @return the remaining amount if exeeds 200. e.g. emplace(slot{0, 201}) returns 1.
    */
    u_short emplace(::slot slot);
    ::blob serialize_inventory() const;

    std::vector<short> fav{};

    signed gems{0};
    std::time_t last_sb{}; // @note time of the last /sb - for the cooldown (in memory, not saved)
    std::time_t duct_tape_until{}; // @note Duct Tape end time (10 min)
    std::vector<::timed_mod> timed_mods{}; // @note Frozen, Cursed, Feeling Blue... (saved in `peer.mods`)
    ::player_profile profile{};            // @note wrench menu, achievements, Legendary Quest (profile.hpp, `peer.profile`)
    ::surgery_state surgery{};             // @note the operation in progress (surgery.cpp)
    ::voyage_state voyage{};               // @note the Star Voyage in progress (startopia.cpp)
    ::game_player game{};                  // @note in a Game Generator game (game_generator.cpp)
    long long geiger_ping_ms{};            // @note Geiger Counter: the last ping (automate/geiger.cpp)
    long long geiger_near_ms{};            // @note when the player came within reach of the source
    long long geiger_charge_ms{};          // @note a Dead Geiger Counter worn: when it started charging
    long long wl_bank{};                   // @note World Locks kept in the World Lock Bank (`peer.wl_bank`)
    long long lock_synced{-1};             // @note backpack lock value the website balance agrees with (`peer.lock_synced`, -1 = never synced; site_bridge.cpp)
    long long lock_retry_ms{};             // @note lock deliveries that did not fit wait until then
    std::time_t session_started{};         // @note when this login began (time played)
    float joy_walked{};                    // @note Sack O' Joy: distance walked since the last gem fell (movement.cpp)
    long long joy_drop_ms{};               // @note Sack O' Joy: when the last gem fell
    long long objects_resync_ms{};         // @note last time the world was reloaded for a drifted dropped-item list (item_activate_object.cpp)
    std::array<u_short, 2ull> level{ 1, 0 }; // {level, xp} XP formula credits: https://www.growtopiagame.com/forums/member/553046-kasete
    /*
    * @brief add XP safely, this function also handles level up.
    */
    void add_xp(ENetEvent &event, u_short value);

    /*
    * @brief recalculate transient effects based on clothing.
    */
    void update_effects();

    /*
    * @brief the weapon in the hand owns the punch when it has its own punch effect
    * or draws its own swing (an ItemRenderer: Ash's Blade, Fusion Blades...).
    */
    bool hand_owns_punch() const;

    std::array<std::string, 6ull> recent_worlds{}; // @note recent worlds, a list of 6 worlds, once it reaches 7 it'll be replaced by the oldest
    std::array<std::string, 200ull> my_worlds{}; // @note first 200 relevant worlds locked by peer.
    
    std::deque<u_int> messages; // @note last 5 que messages sent time, this is used to check for spamming
    /*
      The guild rank behind the "showGuild" country flag (onVariant/CountryState.cpp):
      it cost one database query per player on every world entry - about 150
      per join with 50 players in a world, the main stall in the load test.
    */
    mutable int guild_rank_cached{-1};
    mutable unsigned guild_rank_generation{};
    mutable std::time_t guild_rank_at{};
    /** Who sent the last private message (/r answers them). */
    std::string last_msg_from{};
    /** Kinds of the last packets before a chat line (receive.cpp chat diagnostic) - never their content. */
    std::deque<std::string> packet_trail{};

    /*
      The machine the Magplant remote is linked to. Kept in memory:
      the remote is deleted from the backpack when leaving the world (and on
      re-entry) - as in Growtopia.
    */
    std::string remote_world{};
    ::pos remote_pos{-1, -1};

    /** Titles (bit mask, site_role.hpp `title::`) - staff can show all of them, players the Level 125 Title (see site_role.cpp). */
    int titles{};
    int role_skin{ -1 };        // @note the role skin picked in the options (0-5, the client's eClientRoleClasses); -1 none

    /**
     * /invis (staff only): players never get the avatar, name,
     * clothing, movement, emotes, bubbles, sounds or enter/leave notices; the
     * world changes the ghost makes still reach them. Staff see the ghost
     * translucent. Movement through blocks is separately controlled by /ghost. Lasts until
     * the account goes offline. See hidden_from().
     */
    bool silent{false};


    /** The UTC day (days since 1970) of the last Crazy Jim Daily Quest delivered: one Growtoken per day. */
    int quest_day{};

    /** /sethome or the World Lock's "Set as Home World"; /home warps there. */
    std::string home_world{};
    /** The last /warp of a Super Supporter (steady clock seconds): 15 seconds between warps. */
    long long warp_at{};
    /** "Favorite Worlds" in the wrench menu's My Worlds (at most FAV_WORLDS_MAX, the oldest first). */
    std::vector<std::string> fav_worlds{};
    /** When the player entered the current world (World Timer). */
    std::time_t world_entered{};

    /** Crazy Jim's Life Goals and the Daily Bonuses. */
    ::life_state life{};

    /** The last "Your backpack is full!" notice (steady clock ms), see backpack_full(). */
    long long full_notice_ms{};

    /*
      Website deliveries that didn't fit (site_bridge.cpp): they are offered
      again when the backpack changes (its print), when a newer delivery than
      `grant_retry_id` arrives, or after `grant_retry_ms` (steady clock ms).
    */
    long long grant_retry_ms{};
    long long grant_retry_id{};
    std::size_t grant_retry_bag{};

    /*
      LOCK ACCESS OFFERS (Growtopia): when the owner adds a player to a lock,
      access is not granted immediately; the player wrenches themselves and says
      "Accept" or "Reject". Kept in memory, dropped when leaving the world.
    */
    struct access_offer
    {
        std::string world{};
        ::pos lock{};     // @note the lock's tile
        int owner{};      // @note who made the offer (the lock's owner)
        short lock_id{};  // @note World Lock, Small Lock...
    };
    std::vector<access_offer> access_offers{};
    long long access_offer_ms{}; // @note when this player last offered lock access (5 s apart, Growtopia)

    /*
      TRADING (action/trade.cpp). The other side is kept by user_id: the netid can
      pass to someone else when the world changes.
    */
    int trade_with{};                  // @note 0 = not trading
    bool trade_started{};              // @note both sides asked, the window is open
    std::vector<::slot> trade_offer{}; // @note at most 4 stacks
    bool trade_locked{};
    bool trade_accepted{};
    short recycle_warning{};
    short recycle_pending{};
    short donation_pending{};
    ::pos donation_at{};
    std::string donation_world{};
    bool trade_confirming{};           // @note both sides accepted: "Trade Confirmation" is open
    bool trade_confirmed{};            // @note "Do The Trade!" was pressed
    long long trade_changed_ms{};      // @note last offer change (acceptance is locked for 2 s)

    u_short fires_removed{};
    u_short gbc_pity{}; // @note GBC pity; for each 100 will receive super GBC

    /*
      ANTI-CHEAT state (tools/anticheat.cpp). Memory only: it describes this
      connection, not the account.
    */
    struct anticheat_state
    {
        /* Dialogs shown to this client: a genuine client can only answer these. */
        struct dialog
        {
            std::string name{};
            std::vector<std::pair<std::string, std::string>> embeds{}; // @note embed_data key/value as sent
        };
        std::deque<dialog> dialogs{};
        /* When an item last left the backpack: requests right after it are network desync, not forgery. */
        std::unordered_map<short, long long> item_left_ms{};

        long long packet_second{}; int packets{}; int flood_strikes{};
        long long tile_second{}; int tiles{}; int tile_strikes{}; int tile_fast{};

        long long move_ms{}; ::pos move_pos{}; int move_netid{}; std::string move_world{};
        long long teleport_ms{};
        int speed_strikes{}; long long speed_since_ms{};
        int clip_strikes{}; long long clip_since_ms{};

        std::unordered_map<std::string, long long> alerted_ms{}; // @note staff alert throttle per kind
        std::unordered_set<int> integrity_codes{}; // @note client self-reports already recorded this connection
    } ac{};
};

extern ENetHost* host;

enum peer_condition
{
    PEER_ALL, // @note all peer(s)
    PEER_SAME_WORLD // @note only peer(s) in the same world as ENetEvent::peer
};

extern std::vector<ENetPeer*> peers(const std::string &world = "", peer_condition condition = PEER_ALL, std::function<void(ENetPeer&)> fun = [](ENetPeer& peer){});

/**
 * An /invis staff member is never drawn for anyone of the same or a lower
 * rank: no spawn, movement, emote, clothing, bubble or sound reaches them.
 * Only a higher rank sees the ghost (translucent) - an invisible developer is
 * seen by nobody, an invisible moderator by the developers. This is the
 * server's staff visibility policy.
 */
inline bool hidden_from(const ::peer &subject, const ::peer &viewer) noexcept
{
    return subject.silent && &subject != &viewer && viewer.role <= subject.role;
}

/**
 * The developer's logins are not announced to other staff: no login line, no
 * friend alert, whatever friends or guild they share. Players still see the
 * usual staff login line; lists show the developer online unless /invis.
 */
inline bool quiet_login_for(const ::peer &subject, const ::peer &viewer) noexcept
{
    return subject.role >= DEVELOPER && &subject != &viewer && viewer.role >= MODERATOR && viewer.role <= subject.role;
}

/** Lists and notices (/who, /mods, friends, logins, online counts): the same rule - staff see "(ghost)". */
inline bool unlisted_for(const ::peer &subject, const ::peer &viewer) noexcept
{
    return hidden_from(subject, viewer);
}

/**
 * Whether a packet about `netid` (OnTalkBubble, OnSetClothing, sounds...)
 * must be kept from `recipient`: the netid belongs to an invisible staff
 * member in the recipient's world. Used by send_varlist and state_visuals.
 */
extern bool conceals(const ENetPeer &recipient, int netid);

/** Players in `world` that `viewer` can see, `viewer` not counted. */
extern int visible_in_world(const std::string &world, const ::peer &viewer);

/** Players online that `viewer` can see (the "N online" figure). */
extern int visible_online(const ::peer &viewer);

extern void safe_disconnect_peers(int signal);

enum state : int
{
    S_UPDATE          = 0x00000004,
    S_EXTENDED        = 0x00000008,
    S_MOVE_LEFT       = 0x00000010,
    S_MOVE_RIGHT      = 0x00000020,
    S_LAVA_HIT        = 0x00000040,
    S_JUMP            = 0x00000080,
    S_ACTIVATE_OBJECT = 0x00004000
};

class gamePacket {
public:
    int packet_create{ 04 }; // @note NET_MESSAGE_GAME_PACKET

    int type{};
    int netid{};
    int uid{}; // @todo understand this better @note so far I think this holds uid value
    int state{};
    float count{}; // @todo understand this better
    int id{}; // @note peer's active hand, so 18 (fist) = punching, 32 (wrench) interacting, ect
    ::pos pos{}; // @note position 1D {x, y}
    ::pos speed{}; // @note player movement (velocity(x), gravity(y)), higher gravity = smaller jumps
    float idk{};
    ::pos punch{}; // @note punching/placing position 2D {x, y}
    u_int size{};
};

extern gamePacket make_gamePacket(const enet_uint8 *data);

/** An active 1-Year Subscription / Royal Grow Pass */
inline bool subscribed(const ::peer &p) noexcept { return p.sub_until > (long long)std::time(nullptr); }
inline bool has_mod(const ::peer &p, mod_kind kind) noexcept
{
    const long long now = (long long)std::time(nullptr);
    return std::ranges::any_of(p.timed_mods, [&](const ::timed_mod &m) { return m.kind == kind && m.until > now; });
}
inline bool royal_pass(const ::peer &p) noexcept { return p.royal_until > (long long)std::time(nullptr); }

/*
  SUPPORTER / SUPER SUPPORTER (Growtopia: one In-App Purchase / 30 USD of them).
  Here they are the website's membership plans (2026-11-10): the Supporter plan
  makes a Supporter, the Super Supporter plan a Super Supporter, while the plan
  runs (peer.supporter, written by the site). Every staff member is a Super
  Supporter; the 1-Year Subscription makes one too and the Royal Grow Pass a
  Supporter, as before.
*/
enum : int { NOT_SUPPORTER = 0, SUPPORTER = 1, SUPER_SUPPORTER = 2 };
inline int supporter_tier(const ::peer &p) noexcept
{
    if (p.role >= MODERATOR || subscribed(p)) return SUPER_SUPPORTER;
    return std::max<int>(std::min<int>(p.supporter_paid, SUPER_SUPPORTER), royal_pass(p) ? SUPPORTER : NOT_SUPPORTER);
}

/* put it back into it's original form */
extern ::blob compress_state(const gamePacket &gamePacket);

extern void send_inventory_state(ENetEvent &event);

/** A fingerprint of the backpack (size and every stack): changes whenever anything in it does. */
inline std::size_t backpack_print(const ::peer &p) noexcept
{
    std::size_t h = (std::size_t)p.slot_size * 1000003u;
    for (const ::slot &s : p.slots) h = h * 31u + (std::size_t)(u_short)s.id * 401u + (std::size_t)(u_short)s.count;
    return h;
}
