#pragma once

#include <array>
#include <string>
#include <vector>

/*
  PLAYER PROFILE - what the wrench menu, the achievements and the Legendary
  Quest keep about a player, saved in one column (`peer.profile`, a versioned
  blob, see profile.cpp):

    online status (Set Online Status), what others may see (Personalize
    Player Profile), the Notebook, the Wardrobe's outfits, ignored players,
    the Seed Diary (every seed planted), the counters behind the achievements,
    the achievements earned, the Legendary Quest, the time played.
*/

enum class stat : u_char
{
    PLACED,       // @note blocks placed
    SMASHED,      // @note blocks smashed
    HARVESTED,    // @note trees harvested
    SPENT_GEMS,   // @note gems spent in the store and on the wrench menu
    TRASHED,      // @note items trashed or recycled
    CONSUMED,     // @note consumables used
    PROVIDERS,    // @note items collected from providers
    SMASH_RARITY, // @note rarity of the blocks smashed
    PLANT_RARITY, // @note rarity of the seeds planted
    FRUIT_RARITY, // @note rarity of the trees harvested
    XP_EARNED,
    TOKENS,       // @note Growtokens earned
    SURGERIES,    // @note successful surgeries (not on a Train-E)
    GEIGER,       // @note radioactive items found with a Geiger Counter
    MIXED,        // @note things made in a Chemical Combiner (Laboratory, oven...)
    STAR_VOYAGES, // @note successful Star Voyages (Star Captain Skill)
    STAR_MILES,   // @note Star Miles travelled (one a successful voyage)
    GROWCH_GIFTS, // @note Winter Gifts given to the Growch
    COUNT
};

constexpr int WARDROBE_OUTFITS = 5;
constexpr std::size_t NOTEBOOK_MAX = 1000;

/* Personalize Player Profile: what others don't see when they wrench you (bits) */
enum profile_hide : u_int
{
    HIDE_LEVEL = 1,
    HIDE_ACHIEVEMENTS = 2,
    HIDE_ACCOUNT_AGE = 4,
    HIDE_GUILD = 8,
    HIDE_WORLD = 16,
};

struct player_profile
{
    u_char online_status{};                 // @note 0 online, 1 busy, 2 away
    u_int hide{};                           // @note profile_hide bits
    std::string notebook{};
    std::array<std::array<short, 10>, WARDROBE_OUTFITS> wardrobe{};
    std::vector<int> ignored{};             // @note user ids
    std::vector<u_char> seeds{};            // @note Seed Diary: bit per seed item id
    std::array<long long, (std::size_t)stat::COUNT> stats{};
    std::array<u_char, 32> achieved{};      // @note bit per achievement id (0-255)
    u_char legend_quest{};                  // @note 0 = none, 1.. = LEGEND_QUESTS index + 1
    u_char legend_step{};                   // @note 0-19
    long long legend_progress{};
    long long played{};                     // @note seconds played before this session
    u_char wrench_style{};                  // @note Wrench Customization
    bool legend_title{};                    // @note Quest For Honor done: the Legendary Title is yours
    u_int missions{};                       // @note Marvelous Missions completed (bit per mission)
    u_int event_day{};                      // @note YYYYMMDD of blarney_kissed
    u_short blarney_kissed{};               // @note BLARNEY1-10 kissed that day (bit per world)
    u_short wolf_done{};                    // @note WOLFWORLD1-9 completed toward the Challenge of Fenrir (bit per world)
    u_int carnival_wins{};                  // @note Carnival games won (50: Funtime Block)
    u_int booth_credit{};                   // @note Golden Ticket Booth: rarity given toward the next ticket
    u_char ring_step{};                     // @note Quest For The Ring: 0 none, 1-10 the task being done
    u_char ring_task{};                     // @note its kind (carnival.cpp rtask)
    short ring_item{};                      // @note the item to deliver
    long long ring_goal{};
    long long ring_progress{};
    u_int eye_color{};                      // @note Eye Drops at a Bathroom Mirror: the eyes' tint (BGRA), 0 = natural
    u_char eye_drops{};                     // @note drops taken since the last Eye Cleaning Solution (at most 8)
    u_char growlactus{};                    // @note Startopia: 0 not met yet, 1 defeated (Heart of the Galaxy), 2 lost to him (Desolated Waste)
    u_int lens_layers{};                    // @note Contact Lenses at a Bathroom Mirror: up to 8 layers, 4 bits each (1 red, 2 green, 3 blue, 4 black), the newest highest
    u_char lens_count{};                    // @note how many layers (a Cleaning Solution takes the newest off)
    short wrench_icon{};                    // @note Wrench Customization: the Wrench Style item worn on the name's wrench (0 = the classic wrench)
    short wrench_fg{};                      // @note and the Wrench Decoration item drawn over it (0 = none)

    /** The pupils' colour for SET_CHARACTER_STATE @8 (BGRA like the eyes; 0 = the natural black) */
    u_int lens_color() const noexcept;

    std::vector<u_char> encode() const;
    void decode(const std::vector<u_char> &data);

    bool seed_logged(short id) const noexcept;
    /** true the first time the seed is logged */
    bool log_seed(short id);
    int seeds_logged() const noexcept;

    bool has_achievement(int id) const noexcept { return id >= 0 && id < 256 && (achieved[id / 8] >> (id % 8)) & 1; }
    void set_achievement(int id) noexcept { if (id >= 0 && id < 256) achieved[id / 8] |= (u_char)(1 << (id % 8)); }
    int achievement_count() const noexcept;

    bool ignores(int uid) const noexcept;
};
