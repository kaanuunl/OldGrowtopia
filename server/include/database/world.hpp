#pragma once

enum wstate3 : u_char
{
    S_RIGHT   = 0x00,
    S_LOCKED  = 0x10,
    S_LEFT    = 0x20,
    S_SPLICED = 0x1d, // @todo understand the percise flags.
    S_TOGGLE  = 0x40,
    S_PUBLIC  = 0x80
};

/* locks that only occupy a number of tiles, and not the whole world. */
/** Data Bedrock: the client reads world-wide flags from it (world::serialize). */
constexpr short DATA_BEDROCK = 3760;
constexpr u_char VEND_TAKINGS = 0x02; // @note tile flag 0x0200 (high byte): a vending machine with takings shows its yellow lock

#define is_tile_lock(id) (id == 202/*small*/ || id == 204/*big*/ || id == 206/*huge*/ || id == 4994/*builder*/)

enum wstate4 : u_char
{
    S_WATER =    0x04,
    S_GLUE =     0x08,
    S_FIRE =     0x10,
    /* paint buckets */
    S_RED =      0x20,
    S_GREEN =    0x40,
    S_YELLOW =   S_RED | S_GREEN,
    S_BLUE =     0x80,
    S_AQUA =     S_GREEN | S_BLUE,
    S_PURPLE =   S_RED | S_BLUE,
    S_CHARCOAL = S_RED | S_GREEN | S_BLUE,
    S_VANISH =   S_RED | S_YELLOW | S_GREEN | S_AQUA | S_BLUE | S_PURPLE | S_CHARCOAL
};

enum lock_state : u_char
{
    DISABLE_MUSIC = 0x10,
    DISABLE_MUSIC_RENDER = 0x20,
    SILENCE = 0x40,  // @note Royal Lock "SILENCE, Peasants!" - SERVER-ONLY, not sent to the client (chat is blocked on the server)
    RAINBOWS = 0x80  // @note Royal Lock "Rainbows For The King!" - the client draws a rainbow trail for those with access
};

constexpr short ROYAL_LOCK_ID = 4802;

char get_type(const ::item &item);

/*
  Machines whose tile data the client needs but the server cannot write yet.
  A client that gets such a tile without its data can freeze and drop (a Heart
  of Gaia did, and nobody could enter its world any more). Placing one is
  refused until the machine is supported.
*/
inline bool client_data_unknown(const ::item &item) noexcept
{
    switch (item.type)
    {
        case type::SPOTLIGHT: case type::SOLAR_COLLECTOR: case type::GIVING_TREE_STUMP: case type::SILKWORM:
        case type::BATTLE_PET_CAGE: case type::TRICKSTER: case type::CHEMSYNTH_TANK: case type::STORAGE_BOX:
        case type::AUDIO_BLOCK: case type::THE_ADVENTURE_BEGINS: // @note the Geiger Charger's data is written now (automate/geiger.cpp); the Cooking Oven's and CyBot's too (action/cooking.cpp, action/cybot.cpp)
        case type::TOMB_ROBBER: case type::BALLOON_O_MATIC: // @note the Training Port's data is written now (fish_training.cpp)
        case type::STORM_CLOUD: // @note Containment Field Power Node and Spirit Board: written now (action/ghosts.cpp, 5.61 layouts)
        case type::SAFE_VAULT: case type::ANGELIC_COUNTING_CLOUD: case type::INFINITY_WEATHER_MACHINE: case type::KRANKEN_GALACTIC:
            return true;
        default:
            return false;
    }
}


struct block 
{
    block(short _fg = 0, short _bg = 0) : 
        fg(_fg), bg(_bg), state(0, 0, 0, 0) {}
    
    short fg{0}, bg{0};
    u_char state[4];

    u_char hits[2] = {0, 0}; // @note fg, bg
    u_int hit_at[2] = {0, 0}; // @note when each layer was last hit (memory only): a damaged block heals after its item's hit_reset seconds

    void reset();

    ::blob to_blob() const;
};
#define cord(x,y) ((y) * 100 + (x)) // @note arguments are in parentheses: so that cord(x, y+1) gives the right tile

struct door 
{
    door(std::string _label, std::string _dest, std::string _id, ::pos _pos) : 
        label(_label), dest(_dest), id(_id), pos(_pos) {}

    std::string label{};
    std::string dest{};
    std::string id{};
    /*
      "Is open to public" (on by default in Growtopia). When off, the client shows
      `w<Locked>`` on the label to those without access (extra data flag
      0x08) and the server does not let them through the door.
    */
    bool is_public{true};
    /*
      Password Door (762): whoever walks into it - its owner too - is asked for
      this first (Growtopia); empty, it is an ordinary door. Kept server side
      only (the doors column), never in the tile data the clients get.
    */
    std::string password{};

    ::pos pos{};

    ::blob to_blob() const;
};
constexpr u_char DOOR_LOCKED = 0x08; // @note flag byte of the door's extra data
constexpr short PASSWORD_DOOR = 762;
constexpr std::size_t DOOR_PASSWORD_MAX = 24;

struct sign 
{
    sign(std::string _label, ::pos _pos) : 
        label(_label), pos(_pos) {}

    std::string label{};
    u_int idk{0xffffffff}; // @note unsigned bool. 0xffffffff = false and 1 = true.

    ::pos pos{};

    ::blob to_blob() const;
};

struct tree
{
    tree(u_int _tick, u_char _fruit, ::pos _pos) : 
        tick(_tick), fruit(_fruit), pos(_pos) {}

    /* @note MAP data */
    u_int tick{}; // @note last modified in seconds
    u_char fruit{};

    ::pos pos{};

    ::blob to_blob(bool seconds = false) const;
};

/** Display Block: the single item displayed inside. */
struct display
{
    display(u_int _id, ::pos _pos) : 
        id(_id), pos(_pos) {}

    u_int id{};
    ::pos pos{};
};

/**
 * Vending Machine.
 *
 * The world owner (or someone with access) puts an item into the machine and
 * sets the WL price for ONE UNIT. Others buy with the World Locks in their
 * backpack; the WLs paid accumulate in the machine and the owner collects them.
 */
/**
 * Settings of a configurable weather machine. The client draws the weather
 * from the machine's tile data: Weather Machine - Stuff (item, gravity,
 * spin/invert), - Background (the background block), - Heatwave (colour).
 */
struct weather_setting
{
    ::pos pos{};
    int item{};      // @note Stuff: the item that rains; Background: the background block
    int gravity{50}; // @note Stuff: speed of the fall (negative rises)
    u_char flags{};  // @note Stuff: 1 = spin, 2 = invert the sky colours
    u_int color{};   // @note Heatwave: BGRA
};

/** A Heatwave machine that was never set: the client's own default (r 255, g 128, b 64; read by its tile-extra reader). */
constexpr u_int HEATWAVE_DEFAULT = 0x4080ff00u;

/** Vending Hub - Checkout Counter: collects the DigiVends of its row, or of its column. */
struct hub_setting
{
    ::pos pos{};
    bool column{};
};

struct vending
{
    ::pos pos{};
    short item{};   // @note 0 = empty machine
    int stock{};    // @note count in the machine
    int price{};    // @note WL price of one unit (>= 1)
    int earned{};   // @note uncollected WL
    int owner{};    // @note uid of the player who put the stock in the machine (0 = no owner)
};


/**
 * MAGPLANT 5000 (and item suckers that use the same extra data).
 *
 * The chosen item, when it DROPS in the world (tree harvest, broken block,
 * provider), goes into the machine instead of falling on the ground; at most
 * `MAGPLANT_LIMIT` units. With the remote (Magplant 5000 Remote) the block
 * inside is built directly. It does NOT collect an item the player threw by
 * hand - in Growtopia it also collects only naturally dropped ones.
 */
struct magplant
{
    ::pos pos{};
    short item{};   // @note 0 = no item chosen
    int amount{};   // @note count in the machine
    int owner{};    // @note uid of the player who chose the item
};
/*
  AUTOMATION MACHINES (Growtopia, Role Up!): the Heart of Gaia harvests trees,
  the Tesseract Manipulator breaks blocks, the Techno-Organic Engine does
  either and keeps one kind of drop (3,000 at most). Fuelled with Gems: one
  gem an action, an action every 1.5 seconds, working from the top-left of
  the world to the bottom-right (automate/machines.cpp). Kept in the
  `machines` column.
*/
/** Game Generator rules (Growtopia wiki "Guide:Games"); kept in the `game_rules` column with the pieces' teams. */
struct game_rules
{
    std::string name{"Game"};
    u_char teams{2};          // @note 0 free for all, 1-4 teams
    u_char lives{0};          // @note 0 = infinite
    int time{300};            // @note seconds; 0 = no limit
    int goal{0};              // @note the score that wins; 0 = none
    u_char min_team{1}, max_team{0};
    int pts_kill{1}, pts_last{0}, pts_goal{1}, pts_flag{5}, pts_smash{1}, pts_die{0};
    bool respawn_on_score{true}, reset_on_score{false}, owner_plays{true}, late_joins{true}, smash_enemy{true}, smash_own{false};
    u_char player_hits{3};    // @note punches that kill a player; 0 = no PvP
    u_char block_hits{3};     // @note punches that smash a Game Block; 0 = indestructible
};

/** A Game Block / Flag / Goal / Grave / Staging Platform and the team it belongs to (0 none, 1 Red Rabbits ... 4 Purple Penguins). */
struct game_piece
{
    ::pos pos{};
    u_char team{};
};

/** A Training Port's fish (action/fish_training.cpp); kept in the `fish_ports` column. */
struct fish_port
{
    ::pos pos{};
    short fish{}, max_lb{};
    u_char level{};
    int xp{};
    int hunger{};          // @note 0-100 at fed_at
    long long fed_at{};    // @note when hunger was last set (epoch seconds)
    u_char state{};        // @note 0 fine, 1 sick, 2 dead
    int owner{};
};

struct machine
{
    ::pos pos{};
    short target{};     // @note the tree (seed) or block it works on; 0 = none
    int gems{};         // @note fuel
    bool trees{};       // @note Techno-Organic Engine: harvest trees (true) or break blocks
    short collect{};    // @note Techno-Organic Engine: the drop it keeps
    int collected{};
    u_short cursor{};   // @note the next tile it looks at (0-5999)
    int owner{};        // @note who set it up
};
constexpr short HEART_OF_GAIA = 6950, TESSERACT_MANIPULATOR = 6952, TECHNO_ORGANIC_ENGINE = 6954;
constexpr int TECHNO_CAPACITY = 3000;
constexpr int MACHINE_GEM_LIMIT = 1'000'000;

constexpr int MAGPLANT_LIMIT = 5000;
constexpr short GAIAS_BEACON = 6946, UNSTABLE_TESSERACT = 6948;

/** How many items the machine holds (Growtopia): MAGPLANT 5000 5,000; Gaia's Beacon and the Unstable Tesseract 1,500. */
inline int magplant_capacity(short fg) noexcept { return (fg == GAIAS_BEACON || fg == UNSTABLE_TESSERACT) ? 1500 : MAGPLANT_LIMIT; }

/** What the machine may collect (Growtopia): Gaia's Beacon seeds only, the Unstable Tesseract no seeds. */
inline bool magplant_accepts(short fg, const ::item &it) noexcept
{
    if (fg == GAIAS_BEACON) return it.type == type::SEED;
    if (fg == UNSTABLE_TESSERACT) return it.type != type::SEED;
    return true;
}
constexpr short MAGPLANT_REMOTE_ID = 5640;

/**
 * AREA LOCK (Small / Big / Huge / Builder's Lock).
 *
 * Locks the nearest N tiles around the lock (air included); on those tiles only
 * its owner, the access list (or everyone if it is public) and the world owner
 * can build and break.
 */
struct area_lock
{
    ::pos pos{};
    int owner{};
    bool is_public{};
    bool ignore_air{};       // @note "Ignore empty air": only filled tiles get locked
    bool build_only{};       // @note Builder's Lock "Only Allow Building!": when on only placing, when off only breaking
    bool admins_limited{};   // @note Builder's Lock "Admins Are Limited": those with access are subject to the same limit
    std::vector<int> access{};
    std::vector<u_short> tiles{}; // @note cord(x, y) - including the lock's own tile
};

/*
  MAILBOX / BULLETIN BOARD / DONATION BOX record (Growtopia):
    - mailbox: visitors leave letters, those with access read them
    - bulletin board: everyone reads; those with access change the settings
      (anyone can write, hide names), delete one by one or clear
    - donation box: visitors leave an item (rarity 2+) and a note,
      those with access pick and take them
  Each holds at most 20 entries.
*/
struct board_entry
{
    int uid{};            // @note who wrote / donated
    std::string name{};   // @note the GrowID at the time of writing
    std::string text{};
    short item{};         // @note donation box
    short count{};
    u_int time{};         // @note unix
};
constexpr std::size_t BOARD_LIMIT = 20;
enum board_flag : u_char { BOARD_PUBLIC = 0x01, BOARD_HIDE_NAMES = 0x02 };
struct board
{
    ::pos pos{};
    u_char flags{BOARD_PUBLIC};
    std::vector<board_entry> entries{};
};

/**
 * VIP ENTRANCE (Growtopia): "The only people getting through this door are the
 * ones who are on The List." The world owner places it and edits The List with
 * the wrench; players on The List, those with access to the lock covering it,
 * and everyone when it is set public (the tile's S_PUBLIC) walk through.
 */
struct vip_entrance
{
    ::pos pos{};
    int owner{};             // @note who placed it (the world owner)
    std::vector<int> list{}; // @note The List: user IDs
};
constexpr std::size_t VIP_LIST_LIMIT = 26; // @note Growtopia: "A maximum of 26 different people"

struct friend_entrance
{
    ::pos pos{};
    int owner{}; // Placer; saved independently of the world owner.
    std::vector<int> friends{}; // Refreshed from social friendships on load/change.
};
constexpr std::size_t FRIEND_ENTRANCE_LIMIT = 65535; // Wire count is u16.
void refresh_friend_entrances(int owner);

/** The maximum number of tiles an area lock covers. */
inline int area_lock_size(short id) noexcept
{
    switch (id)
    {
        case 202: return 10;   // Small Lock
        case 204: return 48;   // Big Lock
        case 206: return 200;  // Huge Lock
        case 4994: return 200; // Builder's Lock
    }
    return 0;
}

struct random_block
{
    random_block(u_char _value, ::pos _pos) : 
        value(_value), pos(_pos) {}

    u_char value{};
    ::pos pos{};
};

struct object 
{
    object(u_short _id = 0, u_short _count = 0, ::pos _pos = {0, 0}, u_int _uid = 0) : 
        id(_id), count(_count), pos(_pos), uid(_uid) {}
    u_short id{};
    u_short count{};
    ::pos pos{};

    u_int uid{};

    ::blob to_blob() const;
};

class world 
{
public:
    world(const std::string &name = "");/*DEFAULT*/
    ~world();

    static bool exists(const std::string& name); // @note does not touch the object; it can be asked before opening a world

    /** Writes the world to the database in one statement (the destructor calls it too). */
    void save();
    /** Only the dropped items (a pickup or a drop): see world.cpp. */
    void save_objects();
    ::blob objects_blob() const;

    /** The minute autosave: the row and its fingerprint, or nothing when unchanged since the last autosave. */
    std::optional<std::pair<::row_update, std::uint64_t>> autosave_row();
    void autosaved(std::uint64_t fingerprint) noexcept { this->autosave_fingerprint = fingerprint; }

    /** While set, mysql_update() adds to this row instead of writing (save_columns). */
    ::row_update *collect{};
    std::uint64_t autosave_fingerprint{};
    void save_columns();

    template<typename T>
    void mysql_insert(const std::string& column, const T& value);

    template<typename T>
    void mysql_update(const std::string& column, const T& value);

    template<typename T>
    T    mysql_select(const std::string &column, const std::string &arg = "");
    void mysql_select_all();

    std::string name{};

    int owner{ 00 }; // @note owner of world using peer's user id.
    std::array<int, 20> access{}; // @note {user_id} @credit https://www.growtopiagame.com/forums/member/440629-yeldyt
    bool is_public{}; // @note checks if world is public to break/place
    u_char lock_state{0x00}; // @note uses lock_state::
    u_char minimum_entry_level{1}; // @note minimal level required to enter a world
    u_char bpm{100}; // @note World Lock "Music BPM": tempo of the music blocks (20-200)
    u_char category{}; // @note World Lock "Category" (index into WORLD_CATEGORIES, 0 = None)
    u_short timer{};   // @note World Lock "World Timer": minutes a visitor without access may stay (0 = off)
    u_char xeno_flags{};  // @note Xenonite Crystal: force/block Double Jump, High Jump, Strong Punch, Speedy (dialog_return/xenonite.hpp)
    u_int xeno_flags2{};  // @note Xenonite Crystal: force/block Heat Resist, Long Punch, Long Build; Block Powerups

    /*
      WORLD BAN (Growtopia /ban, "World Ban" in the wrench menu):
      the owner or those with access remove a player from the world for 1 hour.
      Stored in the `banned_players` column; /uba removes them all.
    */
    struct world_ban { int uid{}; u_int until{}; };
    std::vector<world_ban> bans{};
    std::time_t kickall_ready{}; // @note /kickall cooldown (10 min)

    /*
      NUKED (Growtopia /nuke): staff closed the world - players get "That world
      is inaccessible.", staff may still enter to look. Unix time of the nuke
      (0 = open) and the staff member's GrowID. Columns `nuked`, `nuked_by`.
    */
    int nuked{};
    std::string nuked_by{};

    /*
      Both used to be ONE BYTE: after 255 entries into a busy world the
      netID counter wrapped to 0 and then to IDs still in use. A player with
      netID 0 is never relayed or removed; two players sharing an ID vanish
      together when one leaves - players turned invisible for the others.
      (The visitor count wrapped the same way past 255 and kept an empty
      world in memory.)
    */
    int visitors{}; // @note the current number of peers in a world, excluding invisable peers
    int netid_counter{}; // @note a number that only increases, this value resets during ~world()

    std::vector<::block> blocks; // @note all blocks, size of 1D meaning (6000) instead of 2D (100, 60)
    u_int last_object_uid{0};
    std::vector<::object> objects{};
    std::vector<::door> doors{};
    std::vector<::display> displays{};
    std::vector<::vending> vendings{};
    std::vector<::weather_setting> weathers{};
    std::vector<::hub_setting> hubs{};
    std::vector<::magplant> magplants{};
    std::vector<::machine> machines{}; // @note Heart of Gaia, Tesseract Manipulator, Techno-Organic Engine
    std::vector<::fish_port> fish_ports{}; // @note Training Ports and their fish
    ::pos geiger{-1, -1};              // @note the radioactive source the Geiger Counters ping (memory only)
    ::game_rules game{};               // @note the Game Generator's rules (action/game_generator.cpp)
    std::vector<::game_piece> game_pieces{}; // @note the teams of the game pieces
    int star_fuel{};                   // @note Startopia: Star Fuel in the ship's Reactor (column `starship`)
    long long star_fuel_at{};          // @note when the Reactor last made a Star Fuel (one every 10 minutes)
    /*
      Where the items on the floor came from (memory only, the last 200): every
      item put on the ground is noted with who caused it and why, so items that
      seem to drop by themselves can be traced (/droplog, and the server log).
    */
    struct object_note { std::time_t at{}; u_int uid{}; short id{}; short count{}; short x{}, y{}; std::string by{}; const char *why{}; };
    std::deque<object_note> object_log{};
    std::vector<::area_lock> area_locks{};
    std::vector<::board> boards{}; // @note mailbox, bulletin board, donation box
    std::vector<::vip_entrance> vip_entrances{}; // @note The List of each VIP Entrance (`vip_entrances` column)
    std::vector<::friend_entrance> friend_entrances{};
    std::vector<::tree> providers{}; // @note last collection time of the providers (ATM, chicken, cow...)
    std::vector<::random_block> random_blocks{};
    /* Roulette Wheels still spinning (memory only): tile index -> when the wheel stops */
    std::vector<std::pair<u_short, std::chrono::steady_clock::time_point>> spinning{};
    std::vector<::sign> signs{};
    std::vector<::tree> trees{};

    ::pos spawn{}; // @note position of main door
    ::pos weather{};

    ::blob serialize(bool staff_view = false);
};
/*
  std::list: as worlds are opened and closed the OTHER worlds do not move.
  With a vector, every growth copied all the worlds (the destructor of every
  copy did a full save to the database), and the world iterator held inside
  tile_change became invalid when the door mover / warp / blast did an
  exit-entry.
*/
extern std::list<world> worlds;

extern void send_action(ENetPeer &p, const std::string &action, const std::string &str);

extern void send_data(ENetPeer &peer, const ::blob &blob);

extern void state_visuals(ENetPeer &peer, gamePacket &&gamePacket);

/** People in the world that the world lists may show (invisible staff are not counted). */
extern int shown_visitors(const ::world &world);

/**
 * Saves the world, then copies its whole database row into `world_backup`
 * (who, when, why) - taken before /clearworld. false = the copy failed.
 */
extern bool backup_world(::world &world, const std::string &by, const std::string &reason);

extern void tile_apply_damage(ENetEvent &event, gamePacket gamePacket, block &block, u_int value, int damage = 6);

/*
* @brief set slot::count to nagative value if you want to remove an amount. 
* @return the remaining amount if exeeds 200. e.g. emplace(slot{0, 201}) returns 1.
*/
extern u_short modify_item_inventory(ENetEvent &event, ::slot slot);

/**
 * "Your backpack is full!" (overlay + console line) whenever something doesn't fit.
 * `item_id` names what didn't fit (a stack already holding 200 says so); `note`
 * replaces the usual hint. `gap_ms` > 0 keeps repeated triggers (walking over
 * items, deliveries) from spamming it.
 */
extern void backpack_full(ENetEvent &event, short item_id = 0, const std::string &note = {}, long long gap_ms = 0);

extern void item_change_object(ENetEvent& event, ::gamePacket gamePacket);

/** Why the next add_object() call puts something on the floor ("dropped", "broken block"...); set by callers, read once. */
extern const char *object_source;

extern void merge_object(ENetEvent& event, ::slot slot, const ::pos &pos, ::world &world);
extern void remove_object(ENetEvent& event, signed uid);
extern int  add_object(ENetEvent& event, ::slot slot, const ::pos &pos, ::world &world, bool notify = true);

extern void add_drop(ENetEvent &event, ::slot im, ::pos pos, ::world &world);

/**
 * Gives an item that dropped naturally in the world to a Magplant that collects
 * that item.
 * @return the count that did NOT FIT into the machines (the part that will drop to the ground)
 */
extern short magplant_absorb(ENetEvent &event, ::world &world, ::slot im, const ::pos &from);

/** Tells the clients the tiles covered by the area lock (PACKET_SEND_LOCK). */
extern void send_area_lock(ENetEvent &event, ::world &world, const ::pos &at);

/**
 * The tile sent to the client: on a tile covered by an area lock, the parent
 * lock index and the HAS_PARENT (0x02) flag, followed by the u16 lock index
 * (Growtopia format). The database record, on the other hand, uses
 * `block::to_blob` (8 bytes).
 */
extern ::blob client_block_blob(const ::world &world, const ::block &block, u_short index, bool staff_view = false);

/**
 * Staff (moderator and up) walk through every closed entrance (Portcullis, VIP,
 * Friends, Guild, Team...) and enter every locked door or portal. Collision is
 * the client's: the copy of the world a staff member receives has these tiles
 * open to public. Only their copy - the world keeps its own settings.
 */
inline bool staff_view_for(const ::peer &p) noexcept { return p.role >= MODERATOR; }
inline bool opens_for_staff(const ::item &it) noexcept
{
    switch (it.collision)
    {
        case collision::IF_ACCESS: case collision::IF_VIP: case collision::BALLOON_WARZ_TEAM:
        case collision::IF_GUILD: case collision::IF_FRIEND: return true;
        default: return it.type == type::DOOR || it.type == type::PORTAL;
    }
}

/** The area lock covering the tile (nullptr if none). */
extern ::area_lock *area_lock_at(::world &world, int x, int y);

/** The automation machine record on this tile (nullptr if none). */
extern ::machine *auto_machine_at(::world &world, const ::pos &at);

/** The magplant record on this tile (nullptr if none). */
extern ::magplant *magplant_at(::world &world, const ::pos &at);

extern void send_tile_update(ENetEvent &event, gamePacket s, ::block &b, ::world &world);

/** The tile's extra data (door, sign, tree, lock, display, machine) - a single format. */
extern void write_tile_extra(::blob &blob, const ::world &world, const ::block &block, const ::pos &at, bool for_client, bool staff_view = false);

/*
* @param speed actually just the particle color & visual, not the speed.
* @param id seems to be a 0xc8 multiplier for multiple particles. unsure.
*/
extern void send_particle_effect(ENetEvent &event, const ::pos &pos, ::pos speed, int id = 0xc8*0, float offset = 0.0f);

extern void remove_fire(ENetEvent &event, gamePacket gamePacket, ::block &block, ::world& world);

extern void fireworks(ENetEvent &event, const ::pos &pos);

extern void generate_world(::world &world);

extern bool door_mover(::world &world, const ::pos &pos);

namespace blast
{
    extern void thermonuclear(::world &world);
}

/*
  COORDINATES AND PERMISSIONS FROM THE CLIENT.

  Dialog answers (sign, door, lock settings) can also arrive with a
  hand-crafted packet. The coordinate used to go into `blocks[...]` unbounded
  (memory overflow, server crash) and who was editing was never asked:
  anyone could make someone else's world public.
*/

/** Is the tile within the world bounds (100 x 60). */
inline bool in_world(int x, int y) noexcept
{
    return x >= 0 && x < 100 && y >= 0 && y < 60;
}

/** Is a block of `item_id` switched on in the world (Signal Jammer, Mini-Mod...)? */
inline bool world_toggled(const ::world &world, short item_id) noexcept
{
    return std::ranges::any_of(world.blocks, [item_id](const ::block &b) { return b.fg == item_id && (b.state[2] & S_TOGGLE); });
}

/** A switched-on Signal Jammer hides the world's name from broadcasts and lists (Growtopia). */
inline bool world_jammed(const ::world &world) noexcept { return world_toggled(world, 226); }

/** The game role (peer.role) of an account: the online player's, otherwise the database's (kept a minute). */
extern int account_role(int uid) noexcept;

/*
  STAFF IN SOMEONE ELSE'S WORLD. Staff act over a World Lock (build, break,
  lock settings, machines, /kickall, past a world ban or the entry level)
  only where the owner ranks BELOW them. In the world of an equal or higher
  rank - the founder's special worlds, the developer's own worlds, another
  moderator's - they are visitors like everyone else unless the owner gave
  them access. Moderation of players (kick, pull, ban) is not a lock power
  and stays everywhere (world_moderation.cpp). The game's own worlds (owned by
  the OldGrowtopia system account) are open to every staff member's powers.
*/
/** The game's own worlds (START, the special worlds, LEGENDARYMOUNTAIN): action/special_worlds.cpp. */
extern bool system_owned_world(const std::string &name);

inline bool world_staff_override(const ::world &world, const ::peer &p) noexcept
{
    if (p.role < MODERATOR) return false;
    if (world.owner == 0 || world.owner == p.user_id) return true;
    if (system_owned_world(world.name)) return true; // @note the system account's worlds: every staff member uses their powers there
    return account_role(world.owner) < p.role;
}

/** Can change the lock settings: the world's owner, or a developer over a lower rank's world. */
inline bool is_world_owner(const ::world &world, const ::peer &p) noexcept
{
    return (world.owner != 0 && world.owner == p.user_id) || (p.role >= DEVELOPER && world_staff_override(world, p));
}

/** The item of the world lock (World/Diamond/Royal Lock...); 0 in a world without a lock. */
inline short world_lock_item(const ::world &world) noexcept
{
    if (!world.owner) return 0;
    for (const ::block &b : world.blocks)
        if (b.fg != 0 && id_to_item(b.fg).type == type::LOCK && !is_tile_lock(b.fg)) return b.fg;
    return 0;
}

/**
 * Royal Lock "SILENCE, Peasants!": those without access (except the owner, the
 * access list and staff) cannot chat and cannot use /me.
 */
inline bool silenced_by_royal_lock(const ::world &world, const ::peer &p) noexcept
{
    if (!(world.lock_state & SILENCE) || !world.owner || p.role >= MODERATOR) return false;
    if (world.owner == p.user_id || std::ranges::find(world.access, p.user_id) != world.access.end()) return false;
    return world_lock_item(world) == ROYAL_LOCK_ID;
}

/**
 * Can edit in the world (sign, door): a world without a lock, the owner,
 * the access list or staff - the same rule as in tile_change.
 */
inline bool can_edit_world(const ::world &world, const ::peer &p) noexcept
{
    if (!world.owner || world.is_public || world_staff_override(world, p)) return true;
    if (world.owner == p.user_id) return true;
    return std::ranges::find(world.access, p.user_id) != world.access.end();
}

/**
 * Can manage the machine: the machine's owner, the world's owner or the founder.
 * Anyone who can edit the world can put stock into an ownerless (empty) machine.
 * Because in a world without a lock "everyone can edit", the permission is
 * decided by machine ownership, not the world - otherwise everyone would
 * collect someone else's earnings.
 */
/**
 * Permission on an area lock's tile (Growtopia rules):
 *   - the lock's owner, the world's owner and staff can always place/break
 *   - those on the access list place/break; if "Admins Are Limited" is on in a
 *     Builder's Lock they obey the limit below too
 *   - if the lock is public ("Allow anyone to Build and Break") everyone;
 *     in a Builder's Lock only the selected action: placing when
 *     "Only Allow Building!" is on, breaking when it is off
 */
inline bool can_build_in_area(const ::world &world, const ::area_lock &lock, const ::peer &p, bool breaking = false, bool builders = false) noexcept
{
    if (world_staff_override(world, p) && (lock.owner == 0 || lock.owner == p.user_id || account_role(lock.owner) < p.role)) return true;
    if (lock.owner == p.user_id) return true;
    if (world.owner != 0 && world.owner == p.user_id) return true;
    const bool limited_ok = lock.build_only ? !breaking : breaking; // @note the Builder's Lock limit
    if (std::ranges::find(lock.access, p.user_id) != lock.access.end())
        return !(builders && lock.admins_limited) || limited_ok;
    if (lock.is_public) return !builders || limited_ok;
    return false;
}

/** Can manage the Magplant: the one who chose the item, the world's owner or the founder (the same rule as vending). */
inline bool can_manage_magplant(const ::world &world, const ::magplant *m, const ::peer &p) noexcept
{
    if (m && m->owner != 0)
        return m->owner == p.user_id || is_world_owner(world, p);
    return can_edit_world(world, p);
}

inline bool can_manage_vending(const ::world &world, const ::vending *v, const ::peer &p) noexcept
{
    if (v && v->owner != 0)
        return v->owner == p.user_id || is_world_owner(world, p);
    /* Growtopia: in a locked world World Lock admins count as normal players here - only the owner (and staff) stock a machine */
    if (world.owner != 0) return is_world_owner(world, p) || world_staff_override(world, p);
    return can_edit_world(world, p);
}

/** The owner of the world lock or on the access list (staff excluded). */
inline bool has_world_access(const ::world &world, const ::peer &p) noexcept
{
    if (!world.owner) return false;
    return world.owner == p.user_id || std::ranges::find(world.access, p.user_id) != world.access.end();
}

/**
 * A player-placed untradeable block anywhere but `skip` (Growtopia keeps the
 * World Lock and the World Key while one exists). The White Door and bedrock
 * are untradeable items too, but every world has them - they never count.
 */
inline bool has_untradeable_blocks(const ::world &world, int skip) noexcept
{
    for (int i = 0; i < (int)world.blocks.size(); ++i)
    {
        if (i == skip) continue;
        for (const short id : { world.blocks[i].fg, world.blocks[i].bg })
        {
            if (id == 0) continue;
            const ::item &it = id_to_item(id);
            if ((it.cat & CAT_UNTRADEABLE) && it.type != type::MAIN_DOOR && it.type != type::STRONG) return true;
        }
    }
    return false;
}

/** Is the player banned from this world right now (the 1-hour world ban). */
inline bool is_world_banned(const ::world &world, int uid) noexcept
{
    const u_int now = (u_int)std::time(nullptr);
    return std::ranges::any_of(world.bans, [&](const ::world::world_ban &b) { return b.uid == uid && b.until > now; });
}

/**
 * "Access" on a tile - the rule the client applies too for entrance doors
 * (Portcullis...) and locked doors: on an area lock's tile the lock's owner
 * / access list / world owner (public area: everyone); on a tile with no area
 * lock the world lock's owner / access list (a world without a lock or a public
 * world: everyone). Staff everywhere.
 */
inline bool tile_access(::world &world, const ::peer &p, int x, int y) noexcept
{
    if (p.role >= MODERATOR) return true;
    if (const ::area_lock *area = area_lock_at(world, x, y))
    {
        if (area->is_public || area->owner == p.user_id || (world.owner != 0 && world.owner == p.user_id)) return true;
        return std::ranges::find(area->access, p.user_id) != area->access.end();
    }
    if (!world.owner || world.is_public) return true;
    return has_world_access(world, p);
}

/**
 * Is the tile SOLID for this player (cannot be passed through): fully colliding
 * blocks and entrance doors that are closed to someone without access.
 * Dropping an item on the ground and picking one up check this so that nothing
 * ends up "inside a wall".
 */
inline bool blocks_player(::world &world, const ::peer &p, int x, int y) noexcept
{
    if (!in_world(x, y)) return true;
    const ::block &b = world.blocks[cord(x, y)];
    if (b.fg == 0) return false;
    const ::item &it = id_to_item(b.fg);
    if (it.collision == collision::FULL) return true;
    /* A Chemical Combiner is walked through (and dropped into) only while it is punched open */
    if (it.collision == collision::TOGGLE && it.type == type::CHEMICAL_COMBINER) return !(b.state[2] & S_TOGGLE);
    if (it.collision == collision::IF_ACCESS)
        return !(b.state[2] & S_PUBLIC) && !tile_access(world, p, x, y);
    /* VIP Entrance: The List and lock access pass, or everyone while it is public */
    if (it.collision == collision::IF_VIP)
    {
        const bool locked_here = world.owner != 0 || area_lock_at(world, x, y) != nullptr; // @note without any lock there is no "lock access"
        if ((b.state[2] & S_PUBLIC) || (locked_here && tile_access(world, p, x, y)) || p.role >= MODERATOR) return false;
        const auto vip = std::ranges::find(world.vip_entrances, ::pos{x, y}, &::vip_entrance::pos);
        return vip == world.vip_entrances.end() || (vip->owner != p.user_id && std::ranges::find(vip->list, p.user_id) == vip->list.end());
    }
    if (it.collision == collision::IF_FRIEND)
    {
        const bool locked_here = world.owner != 0 || area_lock_at(world, x, y) != nullptr;
        if ((b.state[2] & S_PUBLIC) || (locked_here && tile_access(world, p, x, y)) || p.role >= MODERATOR) return false;
        const auto entrance = std::ranges::find(world.friend_entrances, ::pos{x, y}, &::friend_entrance::pos);
        return entrance == world.friend_entrances.end() ||
            (entrance->owner != p.user_id && std::ranges::find(entrance->friends, p.user_id) == entrance->friends.end());
    }
    return false;
}

/**
 * Can edit the tile (sign text, door destination, whether an entrance is open to
 * everyone): on an area lock's tile the rules of that lock, otherwise the
 * world lock's.
 */
inline bool can_edit_tile(::world &world, const ::peer &p, int x, int y) noexcept
{
    if (const ::area_lock *area = area_lock_at(world, x, y))
        return (world_staff_override(world, p) && (area->owner == 0 || account_role(area->owner) < p.role)) || world.owner == p.user_id || area->owner == p.user_id ||
               std::ranges::find(area->access, p.user_id) != area->access.end();
    return can_edit_world(world, p);
}
