#include "pch.hpp"
#include "action/ghosts.hpp"
#include <map>
#include "action/special_worlds.hpp"
#include "action/fishing.hpp"
#include "action/villains.hpp"
#include "database/playmods.hpp"
#include "database/loot_boxes.hpp"
#include "automate/scheduler.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"
#include "action/quit_to_exit.hpp"
#include "action/join_request.hpp"
#include "action/respawn.hpp"
#include "action/world_moderation.hpp"

#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "automate/geiger.hpp"
#include "action/growch.hpp"
#include "commands/sb.hpp"
#include "tools/social.hpp"
#include "onVariant/Action.hpp"
#include "action/maladies.hpp"
#include "action/npc_events.hpp"
#include "action/steam.hpp"
#include "automate/world_events.hpp"
#include "consumables.hpp"

namespace
{
    constexpr int FIREPROOF = 0x200;

    struct mod_info
    {
        mod_kind kind;
        const char *label;
        const char *added;
        const char *removed;
        bool harmful;           // @note staff are immune; the Antidote cures it
    };

    constexpr mod_info MODS[] = {
        { mod_kind::FROZEN,      "Frozen",        "Your body has been frozen solid!",                              "You've thawed out.",                       true },
        { mod_kind::CURSED,      "Cursed",        "You're on the HIGHWAY TO HELL!!",                               "The curse has lifted. You may leave HELL.", true },
        { mod_kind::ZOMBIE,      "Infected!",     "You've been infected with the g-Virus! Braaaains...",           "You feel human again.",                    true },
        { mod_kind::DEVIL_HORNS, "Devil Horns",   "Somebody thinks you've been evil!",                             "Your horns fell off.",                     false },
        { mod_kind::GOLDEN_HALO, "Golden Halo",   "Somebody thinks you've been good!",                             "Your halo flickered out.",                 false },
        { mod_kind::HAUNTED,     "Haunted",       "The darkest deeds of your past have returned to haunt you!",    "Your shadows leave you alone.",            true },
        { mod_kind::BLUE,        "Feeling Blue",  "You've been stained blue!",                                     "The blue finally washed off.",             true },
        { mod_kind::GREEN,       "Feeling Green", "Whoa, you turned green!",                                       "You're not green anymore.",                true },
        { mod_kind::BRONZE,      "Spray Tan",     "You've got an ultra-realistic bronze tone!",                    "Your tan faded.",                          false },
        { mod_kind::SLOW,        "Muddy",         "You've been splatted with mud! You feel sluggish.",             "The mud dried up and fell off.",           true },
        { mod_kind::FLOATY,      "Floating",      "You float up into the air!",                                    "You drift back down.",                     false },
        { mod_kind::SPEEDY,      "Caffeinated",   "You've got some pep in your step!",                             "The buzz wore off.",                       false },
        { mod_kind::LUCKY,       "Lucky",         "You feel super lucky!",                                         "Your luck has run out.",                   false },
        { mod_kind::LAVA_PROOF,  "Spike Juice",   "You're immune to lava and Death Spikes!",                       "Your tolerance wore off.",                 false },
        { mod_kind::STINKY,      "Stinky",        "You stink!",                                                    "You don't smell so bad anymore.",          true },
        { mod_kind::PERFUMED,    "Perfumed",      "You smell... distinctive.",                                     "The perfume wore off.",                    false },
        { mod_kind::VALENTINE,   "Valentine",     "Somebody made you their Valentine!",                            "Your Valentine's spell wore off.",         false },
        { mod_kind::XP_FOOD,     "Food Buff: XP", "Eggs-perience! 25% chance of double XP from all actions.",      "The food buff wore off.",                  false },
        { mod_kind::MALPRACTICE, "Malpractice",   "Your medical license has been revoked!",                        "You can perform surgery again.",           false },
        { mod_kind::RECOVERING,  "Recovering",    "You're recovering from surgery.",                               "You've recovered from your surgery.",      false },
        { mod_kind::IRRADIATED,  "Irradiated",    "You are aglow with radiation! Your Geiger Counter can't find anything for a while.", "You're no longer irradiated.", false },
        { mod_kind::SLIMED,      "Slimed!",       "You're covered in ectoplasm!",                                 "You got cleaned up.",                      true },  // @note a Ghost's touch, an Ectoplasm Sample (wiki)
        { mod_kind::MIND_CONTROL,"Mind Control",  "Your mind is being controlled!",                                "Your mind is your own again.",             true },  // @note a Mind Ghost's touch: left and right swapped
        { mod_kind::DELECTABLE,  "Food: Delectable", "25% chance of double Growtokens from Daily Quests.",          "Your stomach's devastated!",              false }, // @note Growlectables (wiki)
        { mod_kind::SPARKLING_GEMS, "Sparkling Gems", "Get extra gems from a variety of actions!",                  "Your stomach has too many bubbles!",       false }, // @note Gemonade
        { mod_kind::SPICEY_SKILLS, "Spicey Skills", "Reduce your skill fails by half in both Surgery and Startopia missions.", "Your stomach's too spicey.", false }, // @note Skill Spice
        { mod_kind::BUFF_DURATION, "Food: Buff Duration", "Increase the duration of food buffs by 30%",            "Your stomach can't take anymore buffs!",  false }, // @note Glutton's Gazpacho
        { mod_kind::FLAVORSOME_MUSIC, "Food: Flavorsome Music", "View musical notes in the world.",                 "Your stomach's rumbling to the beat.",    false }, // @note Composer's Cookie
        { mod_kind::GEM_BONUS,   "Gem Bonus",     "Chance of bonus gems from breaking blocks!",                    "Just regular old gems.",                   false }, // @note Gemmin' Juice
        /* The maladies (action/maladies.cpp): only surgery cures them, so they are not "harmful" for the Antidote */
        { mod_kind::MALADY_TORN_PUNCHING_MUSCLE, "Malady: Torn Punching Muscle", "Ouch! Your punches are weaker.",            "Your punching muscle has healed.", false },
        { mod_kind::MALADY_GEM_CUTS,      "Malady: Gem Cuts",      "Ouch! The gems you pick up are cut in half.",              "Your gem cuts have healed.",       false },
        { mod_kind::MALADY_CHICKEN_FEET,  "Malady: Chicken Feet",  "Ba-kaw! You can't jump as high.",                          "Your feet are back to normal.",    false },
        { mod_kind::MALADY_GRUMBLETEETH,  "Malady: Grumbleteeth",  "Mmmf! Nobody can understand a word you say.",              "You can speak clearly again.",     false },
        { mod_kind::MALADY_BROKEN_HEART,  "Malady: Broken Heart",  "Your hands shake: more skill fails in surgery.",           "Your heart has mended.",           false },
        { mod_kind::MALADY_CHAOS_INFECTION, "Malady: Chaos Infection", "Chaos courses through you: Startopia missions are harder.", "The chaos has left you.",     false },
        { mod_kind::MALADY_MOLDY_GUTS,    "Malady: Moldy Guts",    "Your guts grumble: zombies are harder to deal with.",      "Your guts feel fine again.",       false },
        { mod_kind::MALADY_BRAINWORMS,    "Malady: Brainworms",    "Wriggly worms cloud your mind: you catch smaller fish.",   "The worms have wriggled away.",    false },
        { mod_kind::MALADY_LUPUS,         "Malady: Lupus",         "You howl at the moon: Wolf World is harder.",              "You feel human again.",            false },
        { mod_kind::MALADY_ECTO_BONES,    "Malady: Ecto-Bones",    "The Other Side chills your bones: ghosts are harder to catch.", "Your bones are warm again.", false },
        { mod_kind::MALADY_FATTY_LIVER,   "Malady: Fatty Liver",   "Too much good food: your cooking suffers.",                "Your liver is happy again.",       false },
        /* wiki "Winterfest Red Paper Crown": the "Winterfest Crown!" mod, 5 minutes; Meat: "Big: Huge Appetite", 10 seconds */
        { mod_kind::WINTERFEST_CROWN_RED,    "Winterfest Crown!", "You're in the Winterfest spirit.", "Your paper crown dissolved in your forehead sweat!", false },
        { mod_kind::WINTERFEST_CROWN_GREEN,  "Winterfest Crown!", "You're in the Winterfest spirit.", "Your paper crown dissolved in your forehead sweat!", false },
        { mod_kind::WINTERFEST_CROWN_SILVER, "Winterfest Crown!", "You're in the Winterfest spirit.", "Your paper crown dissolved in your forehead sweat!", false },
        { mod_kind::WINTERFEST_CROWN_GOLD,   "Winterfest Crown!", "You're in the Winterfest spirit.", "Your paper crown dissolved in your forehead sweat!", false },
        { mod_kind::BIG_APPETITE,            "Big: Huge Appetite", "Your appetite has enlarged your body.", "Your tummy rumbles as you return to your normal size.", false },
        { mod_kind::MALADY_VICIOUS,       "Vicious Malady",        "This one is Vicious - it's harder to cure!",               "The vicious malady is gone.",      false },
        { mod_kind::ECTOJUICED,  "Ectojuiced",    "You'll wring an extra Boss Goo out of the next Boss Ghost!",    "The unearthly might fades.",               false }, // @note EctoJuicer
        /* The food buffs (wiki: each item's "Added" / "Removed" lines) */
        { mod_kind::FISH_GEMS,       "Food: Fishy Gems",      "Gain 1 Gem for every 5lbs. your fish catches weigh.", "Your stomach's rumbling.",  false }, // @note Homemade Fish Taco
        { mod_kind::TREE_GROWTH,     "Food: Tree Growth",     "Trees you plant grow 5% faster!",                     "Your stomach's rumbling.",  false }, // @note Apple Strudel
        { mod_kind::SURGERY_XP,      "Food: Surgery XP",      "Gain 30% more XP from Surgery!",                      "Your stomach's rumbling.",  false }, // @note Berry Crepes
        { mod_kind::SUPERHERO_GEMS,  "Food: Superhero Gems",  "Get 100 gems from every Villain you defeat.",         "Your stomach's rumbling.",  false }, // @note BBQ Bacon Burger
        { mod_kind::FISHING_SKILL,   "Food: Fishing Skill",   "Catch 5% larger fish!",                               "Your stomach's rumbling.",  false }, // @note Beer-Battered Fish And Chips
        { mod_kind::BREAKING_GEMS,   "Food: Breaking Gems",   "10% chance of a gem when you break a block.",         "Your stomach's rumbling.",  false }, // @note Arroz Con Pollo
        { mod_kind::PET_GEMS,        "Food: Pet Gems",        "Get 50 Gems for beating a Pet Trainer.",              "Your stomach's rumbling.",  false }, // @note Chips And Guacamole
        { mod_kind::CONSUMABLE_XP,   "Food: Consumable XP",   "Get triple XP for using consumables.",                "Your stomach's rumbling.",  false }, // @note Pineapple Turnover
        { mod_kind::TRIPLE_XP,       "Food: Triple XP",       "10% chance of triple XP for all actions.",            "Your body craves sugar!",   false }, // @note Gingerbread Cookie
        { mod_kind::HAPPY_GROWCH,    "Food: Happy GROWCH",    "Doubles the points per Winter Gift given to GROWCH.", "Your stomach's devastated!", false }, // @note Pumpkin Pie
        { mod_kind::TREE_DECORATION, "Food: Tree Decoration", "Doubles how much a Tree Decoration decorates a Giving Tree.", "Your stomach's devastated!", false }, // @note Eggnog
        { mod_kind::HIGH_JUMP,       "High Jump",             "Your feet spring to life.",                           "Your feet shrink back to normal.", false }, // @note Chocolate Bunny
        { mod_kind::GHOST_XP,        "Food: Ghostly XP",      "Earn an extra 50 xp from catching ghosts!",           "Your stomach's rumbling.",  false }, // @note Coconut Tart
        { mod_kind::CALM_NERVES,     "Calm Nerves",           "Steady hands of a surgeon.",                          "Butterfingers again.",      false }, // @note Tea
        { mod_kind::PURIFIED_SCYTHE, "Food: Purified Scythe", "Hand Scythe breaks 5% less!",                         "You no longer feel pure!",  false }, // @note Purity Mooncake
        { mod_kind::ON_FIRE,         "ON FIRE!!!",            "You are burning up!",                                 "The fire's out.",           false }, // @note Wasabi Peas
        { mod_kind::NEON_GUM,        "Neon Gum!",             "Dazzle your friends as super funky neon lines course across your skin.", "Party's over.", false }, // @note Neon Gum
        { mod_kind::JANEWAY_SPEEDY,  "Janeway's Coffee: Speedy", "On my mark... Go Fast!",                           "Speed normalized!",         false }, // @note Janeway's Coffee
        { mod_kind::HEART_COOKIES,   "Heart Cookies",         "Wouldn't it be nice?",                                "It's not nice!!",           false }, // @note Heart Cookies
        { mod_kind::SURGERY_XP_BIG,  "Food: Surgery XP",      "Gain 50% more XP from Surgery!",                      "Your stomach's rumbling.",  false }, // @note Deep-Fried Tropical Ice Cream
        /* Guild Potions (wiki): "The Guild Leader released the magic!" for 12 hours */
        { mod_kind::GUILD_GEIGER,    "Guild Potion: Geiger time reduced!", "The Guild Leader released the magic!",   "The effects of the Guild Potion have ended!", false },
        { mod_kind::GUILD_GROW,      "Guild Potion: Grow time reduced!",   "The Guild Leader released the magic!",   "The effects of the Guild Potion have ended!", false },
        { mod_kind::GUILD_GEMS,      "Guild Potion: Extra Gems",  "The Guild Leader released the magic! 1% bonus chance of Extra Gems!", "The effects of the Guild Potion have ended!", false },
        { mod_kind::GUILD_BIG_FISH,  "Guild Potion: Big Fish",    "The Guild Leader released the magic!",            "The effects of the Guild Potion have ended!", false },
        { mod_kind::GUILD_BLOCKS,    "Guild Potion: Extra Blocks", "The Guild Leader released the magic! 1% chance of Extra Blocks!", "The effects of the Guild Potion have ended!", false },
        { mod_kind::PUNCH_DAMAGE,    "Blood Truffle Biscuits with Sweet Radish Pie: Punch Damage", "Punch like a mechanic!!", "Out of energy!", false },
    };

    const mod_info &info_of(mod_kind kind)
    {
        for (const mod_info &m : MODS) if (m.kind == kind) return m;
        return MODS[0];
    }

    long long now_s() { return (long long)std::time(nullptr); }

    std::string time_left(long long seconds)
    {
        seconds = std::max(1LL, seconds);
        if (seconds < 60) return std::format("{} sec{}", seconds, seconds == 1 ? "" : "s");
        const long long minutes = (seconds + 59) / 60;
        if (minutes < 60) return std::format("{} min{}", minutes, minutes == 1 ? "" : "s");
        const long long hours = minutes / 60, rest = minutes % 60;
        return rest == 0 ? std::format("{} hour{}", hours, hours == 1 ? "" : "s")
                         : std::format("{} hour{}, {} min{}", hours, hours == 1 ? "" : "s", rest, rest == 1 ? "" : "s");
    }

    ENetPeer *online(int uid)
    {
        for (ENetPeer &e : std::span(host->peers, host->peerCount))
            if (e.state == ENET_PEER_STATE_CONNECTED && e.data && static_cast<::peer*>(e.data)->user_id == uid) return &e;
        return nullptr;
    }

    /* The mod ends on time even if nothing else happens (the player may have relogged: found again by id) */
    void arm(int uid, long long until)
    {
        scheduler::after((int)std::clamp(until - now_s(), 0LL, 86400LL * 30) + 1, [uid]() {
            if (ENetPeer *p = online(uid)) expire_mods(*p);
        });
    }

    void bubble(ENetPeer &to, const ::peer &about, const std::string &text)
    {
        send_varlist(&to, { "OnTalkBubble", about.netid, text, 0u, 1u });
    }

    /* Everyone in the world sees the line over `who` */
    void world_bubble(const ::world &world, const ::peer &who, const std::string &text)
    {
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { send_varlist(&p, { "OnTalkBubble", who.netid, text, 0u, 0u }); });
    }

    void world_line(const ::world &world, const std::string &text)
    {
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, text); });
    }

    void cure(ENetPeer &peer)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        for (::timed_mod &m : p->timed_mods)
            if (info_of(m.kind).harmful && m.kind != mod_kind::CURSED) m.until = 0;
        expire_mods(peer);
    }

    constexpr const char *CANDY_HEART_SLOGANS[] = { "BE MINE", "LUV U", "HUG ME", "CUTIE PIE", "TRUE LOVE", "SWEET TALK", "KISS ME", "XOXO", "U R NICE", "MY HERO" };
    constexpr const char *SECRETS[] = {
        "The Wrench can be used on almost anything. Try it on your friends!",
        "Breaking a block gives you a chance at its seed. Splice two seeds to discover new ones.",
        "A World Lock makes a whole world yours. Small, Big and Huge Locks cover just an area.",
        "Trees grow while you're away. Harvest them for blocks, seeds and gems.",
        "Punching the same block a few times in a row breaks it faster than coming back later: blocks heal.",
        "Magplants collect the items you drop near them. Gaia's Beacon keeps seeds, the Unstable Tesseract keeps blocks.",
        "A Vending Machine sells your items while you sleep. Remember to collect the World Locks it earns!",
        "Growganoth wakes up at Halloween. Feed him well...",
    };

    /* Who stands on `tile` (not the user themselves, not someone they can't see) */
    ENetPeer *player_on(const ::world &world, const ::peer &me, const ::pos &tile)
    {
        ENetPeer *found = nullptr;
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            const ::peer *o = static_cast<::peer*>(p.data);
            if (found || !o || o == &me || o->netid == 0 || hidden_from(*o, me)) return;
            if (o->pos.by_32(true) == tile) found = &p;
        });
        return found;
    }

    void tile_refresh(ENetEvent &event, ::world &world, const ::pos &at)
    {
        ::block &block = world.blocks[cord(at.x, at.y)];
        send_tile_update(event, ::gamePacket{ .id = block.fg, .punch = at }, block, world);
    }

    bool keeps_tile(short fg)
    {
        if (fg == 6 || fg == 8) return true; // @note Main Door, Bedrock
        const ::item &it = id_to_item(fg);
        return it.type == type::LOCK || it.type == type::MAIN_DOOR || it.type == type::STRONG;
    }
}

void apply_mods(const ::peer &p, int &state, float &speed, float &gravity)
{
    const long long now = now_s();
    for (const ::timed_mod &m : p.timed_mods)
    {
        if (m.until <= now) continue;
        switch (m.kind)
        {
            case mod_kind::FROZEN:      state |= 0x800; break;
            case mod_kind::CURSED:      state |= 0x1000; break;
            case mod_kind::ZOMBIE:      state |= 0x10000; break;
            case mod_kind::DEVIL_HORNS: state |= 0x40; break;
            case mod_kind::GOLDEN_HALO: state |= 0x80; break;
            case mod_kind::HAUNTED:     state |= 0x40000; break;
            case mod_kind::LAVA_PROOF:  state |= FIREPROOF; break;
            case mod_kind::IRRADIATED:  state |= 0x80000; break; // @note the radiation glow (and the client's Dead Geiger look)
            case mod_kind::SLOW:        speed = std::min(speed, 150.0f); break;
            case mod_kind::SLIMED:      speed = std::min(speed, 150.0f); gravity = std::max(gravity, 1400.0f); break; // @note "move slower and jump lower"
            case mod_kind::SPEEDY:      speed = std::max(speed, 310.0f); break;
            /* Das Red Balloon: "make somebody float up in the air briefly" - a negative gravity lifts them (the client
               takes it like the Stuff weather's "negative rises"): about 8 tiles in its 3 seconds, then down again.
               150 only made them fall slowly, so nobody floated up at all. */
            case mod_kind::FLOATY:      gravity = std::min(gravity, -60.0f); break;
            case mod_kind::HIGH_JUMP:   gravity = std::min(gravity, 700.0f); break; // @note the High Jump of the clothes ("doesn't stack with other high jump mods")
            case mod_kind::MALADY_CHICKEN_FEET: gravity = std::max(gravity, 1500.0f); break; // @note "Reduced jump height
            case mod_kind::ON_FIRE: case mod_kind::NEON_GUM: case mod_kind::JANEWAY_SPEEDY:
                speed = std::max(speed, 310.0f); break; // @note "a Coffee-like effect, making them move faster"
            default: break;
        }
    }
}

int mod_flags2(const ::peer &p)
{
    /* CHAR_FLAG2_* values from the 5.61 client's own name -> value table (fn 0x100ac8400): RED/GREEN/SILVER/GOLD
       Winterfest crowns 0x1-0x8, SHRINK_ME 0x400, MIND_CONTROL 0x800, PINEAPPLE_CHARM_SHIELD 0x1000 (0x1000 was
       sent here before: a Mind Ghost's touch showed a pineapple shield instead of swapping left and right) */
    const auto wears = [&](short id) { return std::ranges::find(p.clothing, (float)id) != p.clothing.end(); };
    return (has_mod(p, mod_kind::MIND_CONTROL) ? 0x800 : 0)      // @note CHAR_FLAG2_MIND_CONTROL: the client swaps left and right
         | (has_mod(p, mod_kind::WINTERFEST_CROWN_RED) ? 0x1 : 0) | (has_mod(p, mod_kind::WINTERFEST_CROWN_GREEN) ? 0x2 : 0)
         | (has_mod(p, mod_kind::WINTERFEST_CROWN_SILVER) ? 0x4 : 0) | (has_mod(p, mod_kind::WINTERFEST_CROWN_GOLD) ? 0x8 : 0) // @note the paper crown on the forehead
         | (wears(6028) ? 0x400 : 0)                               // @note Ring Of Shrinking: CHAR_FLAG2_SHRINK_ME
         | ((wears(6262) || has_mod(p, mod_kind::BIG_APPETITE)) ? 0x2000 : 0) // @note Glove of the Giants, Meat: CHAR_FLAG2_GLOVE_OF_GIANTS
         | (has_mod(p, mod_kind::FLAVORSOME_MUSIC) ? 0x10000 : 0); // @note CHAR_FLAG2_SHOW_COMPOSER_GRID: the music notes are shown
}

u_int shown_skin(const ::peer &p)
{
    /* 0xBBGGRRAA, like the hair colour */
    const auto wears = [&](short id) { return std::ranges::find(p.clothing, (float)id) != p.clothing.end(); };
    if (has_mod(p, mod_kind::BLUE)) return 0xE66E3CFFu;
    if (has_mod(p, mod_kind::GREEN)) return 0x50C85AFFu;
    if (has_mod(p, mod_kind::BRONZE)) return 0x327FCDFFu;
    if (has_mod(p, mod_kind::ON_FIRE)) return 0x2832E6FFu; // @note Wasabi Peas: "The player's skin will also turn red as if they are on fire"
    if (wears(RING_OF_WATER)) return 0xFFD28CFFu; // @note Ring Of Water: "Skin Color: light blue"
    return p.skin_color;
}

void add_mod(ENetPeer &target, mod_kind kind, short item, int seconds)
{
    ::peer *p = static_cast<::peer*>(target.data);
    if (!p) return;
    const long long now = now_s(), until = now + std::max(1, seconds);
    auto running = std::ranges::find_if(p->timed_mods, [&](const ::timed_mod &m) { return m.kind == kind && m.until > now; });
    if (running != p->timed_mods.end()) { running->until = std::max(running->until, until); running->item = item; }
    else
    {
        std::erase_if(p->timed_mods, [&](const ::timed_mod &m) { return m.kind == kind; });
        p->timed_mods.push_back({ kind, item, until });
    }
    const mod_info &m = info_of(kind);
    on::ConsoleMessage(&target, std::format("`o{} (`${}`` mod added, `${}`` left)``", m.added, m.label, time_left(until - now)));
    on::SetClothing(target);
    arm(p->user_id, until);
}

void zombie_bite(ENetEvent &event, ::world &world, int state, const ::pos &punch)
{
    constexpr int PUNCHED = 0x200;      // @note movement state: the player punched (the punched tile at @48/@52)
    constexpr short G_VIRUS = 764;
    constexpr int INFECTION_S = 300;    // @note as long as the g-Virus's own (wiki: 5 minutes)
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!(state & PUNCHED) || !p || !has_mod(*p, mod_kind::ZOMBIE)) return;
    if (!in_world((int)punch.x, (int)punch.y)) return;

    static std::map<int, long long> last_bite{}; // @note user id -> last bite (s): one bite a second
    const long long now = now_s();
    if (last_bite[p->user_id] == now) return;

    for (ENetPeer *e : peers(world.name, PEER_SAME_WORLD))
    {
        ::peer *o = static_cast<::peer*>(e->data);
        if (!o || o == p || o->netid == 0 || o->role >= MODERATOR || hidden_from(*o, *p) || has_mod(*o, mod_kind::ZOMBIE)) continue;
        /* Standing on (or reaching into) the punched tile - the same test as a Game Generator's PvP punch */
        const float tx = std::floor((o->pos.x + 16.0f) / 32.0f), ty = std::floor((o->pos.y + 16.0f) / 32.0f);
        if (std::abs(tx - punch.x) > 0.5f || std::abs(ty - punch.y) > 1.5f) continue;
        last_bite[p->user_id] = now;
        add_mod(*e, mod_kind::ZOMBIE, G_VIRUS, INFECTION_S);
        on::ConsoleMessage(event.peer, std::format("You bit {}``! `2Braaaains...``", o->display_growid));
        maybe_catch_malady(*event.peer, malady::MOLDY_GUTS, 30); // @note "Infecting people" is how Moldy Guts is caught
        return;
    }
}

void expire_mods(ENetPeer &peer)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p) return;
    const long long now = now_s();
    std::vector<mod_kind> ended{};
    std::erase_if(p->timed_mods, [&](const ::timed_mod &m) {
        if (m.until > now) return false;
        ended.push_back(m.kind);
        return true;
    });
    for (mod_kind kind : ended)
    {
        const mod_info &m = info_of(kind);
        on::ConsoleMessage(&peer, std::format("`o{} (`${}`` mod removed)``", m.removed, m.label));
    }
    if (!ended.empty()) on::SetClothing(peer);
    for (const ::timed_mod &m : p->timed_mods) arm(p->user_id, m.until); // @note after a login: the saved mods end on time too
}

std::string mod_effects(const ::peer &p)
{
    const long long now = now_s();
    std::string out{};
    for (const ::timed_mod &m : p.timed_mods)
        if (m.until > now)
            out += std::format("add_label_with_icon|small|`w{}`` (`w{}`` left)|left|{}|\n", info_of(m.kind).label, time_left(m.until - now), m.item);
    return out;
}

std::string worn_mod_effects(const ::peer &p)
{
    std::string out{};
    std::vector<std::string_view> said{};
    for (float cloth : p.clothing)
    {
        const int id = (int)cloth;
        if (id <= 0) continue;
        for (const playmod_item *mod : { double_jump_item(id), punch_damage_item(id), other_mod_item(id) })
        {
            if (!mod || std::ranges::find(said, std::string_view{mod->label}) != said.end()) continue;
            said.emplace_back(mod->label);
            out += std::format("add_label_with_icon|small|`w{}``|left|{}|\n", mod->label, id);
        }
    }
    return out;
}

std::string curse_refusal(const ::peer &p, const std::string &world)
{
    if (p.role >= MODERATOR || world == HELL_WORLD) return {};
    const long long now = now_s();
    for (const ::timed_mod &m : p.timed_mods)
        if (m.kind == mod_kind::CURSED && m.until > now)
            return std::format("`4You're cursed!`` You can't leave `wHELL`` for another `${}``.", time_left(m.until - now));
    return {};
}

consumed use_consumable(ENetEvent &event, ::world &world, const ::item &item, const ::pos &tile)
{
    ::peer *me = static_cast<::peer*>(event.peer->data);
    const bool on_self = tile == me->pos.by_32(true);
    ENetPeer *target = on_self ? nullptr : player_on(world, *me, tile);
    ::peer *other = target ? static_cast<::peer*>(target->data) : nullptr;

    auto say = [&](const std::string &text) { bubble(*event.peer, *me, text); };

    /* Pinata Whistle, Thanksgiving Bell (action/npc_events.cpp) */
    if (const int r = npc_event_item(event, world, (short)item.id, tile); r >= 0) return r == 1 ? consumed::USED : consumed::KEPT;
    /* Ghost Jar, Ghost Trap, Ghost-In-A-Jar, Mind-Ghost-In-A-Jar, Ghost-Be-Gone (action/ghosts.cpp) */
    if (const int r = ghost_item(event, world, (short)item.id, tile); r >= 0) return r == 1 ? consumed::USED : consumed::KEPT;
    /* Nuclear Fuel into a Steam Engine (action/steam.cpp) */
    if (const int r = steam_engine_fuel(event, world, tile, (short)item.id); r >= 0) return r == 1 ? consumed::USED : consumed::KEPT;
    /* Vile Vials and the Med-A-Check (action/maladies.cpp) */
    if (const int r = malady_item(event, target, on_self, (short)item.id); r >= 0) return r == 1 ? consumed::USED : consumed::KEPT;
    /* Crime Wave: four villains appear (action/villains.cpp) */
    if (item.id == 2382) return summon_villains(event, world, tile) ? consumed::USED : consumed::KEPT;
    /* A bait on water: the line goes out (action/fishing.cpp) */
    if (const int r = fishing_bait(event, world, item.id, tile); r >= 0) return r == 1 ? consumed::USED : consumed::KEPT;

    /* The Growch's world: Winter Gifts are for him, nothing else is allowed (action/growch.cpp) */
    if (const int r = growch_consumable(event, world, (short)item.id, tile, on_self); r >= 0) return r == 1 ? consumed::USED : consumed::KEPT;

    /* Wolf Whistle, Sigil Of K'Tesh (action/special_worlds.cpp) */
    if (on_self)
        if (const int r = special_consumable(event, world, item.id); r >= 0) return r == 1 ? consumed::USED : consumed::KEPT;

    /* Food and drink: only on yourself */
    auto eat = [&](const std::string &line) {
        if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
        say(line);
        send_varlist(event.peer, { "OnPlayPositioned", "audio/eat.wav" }, me->netid);
        return consumed::USED;
    };
    /* A Role Up food buff: 30 minutes, 30% longer under Glutton's Gazpacho (wiki) */
    auto food_buff = [&](mod_kind kind) {
        if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
        say("`#YUM!``");
        send_varlist(event.peer, { "OnPlayPositioned", "audio/eat.wav" }, me->netid);
        add_mod(*event.peer, kind, (short)item.id, has_mod(*me, mod_kind::BUFF_DURATION) ? 1800 * 13 / 10 : 1800);
        return consumed::USED;
    };
    auto self_mod = [&](mod_kind kind, int seconds, const std::string &line) {
        if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
        if (!line.empty()) say(line);
        add_mod(*event.peer, kind, (short)item.id, seconds);
        return consumed::USED;
    };
    /* Thrown or zapped at the player standing there (`self_ok`: or at yourself) */
    auto hit = [&](mod_kind kind, int seconds, bool self_ok) {
        ENetPeer *to = target ? target : (on_self && self_ok ? event.peer : nullptr);
        if (!to) { say(self_ok ? "Use this on a player (or yourself)!" : "Use this on another player!"); return consumed::KEPT; }
        ::peer *victim = static_cast<::peer*>(to->data);
        if (info_of(kind).harmful && victim->role >= MODERATOR && to != event.peer)
        {
            say("`4That has no effect on staff!``");
            return consumed::KEPT;
        }
        add_mod(*to, kind, (short)item.id, seconds);
        if (to != event.peer) on::ConsoleMessage(event.peer, std::format("You used `w{}`` on {}``.", item.raw_name, victim->display_growid));
        return consumed::USED;
    };
    /* Just a show over the target (bunnies, eggs, tomatoes) */
    auto toss = [&](const std::string &what) {
        if (!other) { say("Throw this at another player!"); return consumed::KEPT; }
        world_line(world, std::format("`w{}`` {} `w{}``!", me->growid, what, other->growid));
        world_bubble(world, *other, "`4SPLAT!``");
        send_particle_effect(event, tile.by_32(), { 0.0f, (float)0x2c });
        return consumed::USED;
    };

    /* Chests, boxes, hampers and gatchas: one of their prizes, at random (database/loot_boxes.hpp) */
    if (const loot_box *box = loot_box_of(item.id))
    {
        if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
        if (item.id == 7672) // @note Golden Party-In-A-Box: five party items scattered around the world
        {
            for (int k = 0; k < 5; ++k)
            {
                const loot_item &prize = box->items[RandomRange(0, box->n)];
                for (int tries = 0; tries < 60; ++tries)
                {
                    const int x = RandomRange(0, 99), y = RandomRange(0, 59);
                    if (world.blocks[cord(x, y)].fg != 0) continue;
                    object_source = "Golden Party-In-A-Box";
                    add_object(event, ::slot(prize.id, prize.count), ::pos{ x * 32.0f + 8.0f, y * 32.0f + 8.0f }, world);
                    break;
                }
            }
            world_line(world, std::format("`w{}`` opens a `wGolden Party-In-A-Box``! Party items are hidden around the world!", me->growid));
            return consumed::USED;
        }
        loot_item prize = box->items[RandomRange(0, box->n)];
        if (item.id == WINTER_GIFT) if (const short unlocked = growch_unlocked_prize()) prize = { unlocked, 1 }; // @note what the Growch's heart has unlocked
        const bool new_slot = std::ranges::find(me->slots, prize.id, &::slot::id) == me->slots.end();
        if (inventory_room(*me, prize.id) < prize.count || (new_slot && (int)me->slots.size() >= me->slot_size))
        {
            backpack_full(event, prize.id, std::format("Make room before opening the {}.", box->name));
            return consumed::KEPT;
        }
        modify_item_inventory(event, ::slot(prize.id, prize.count));
        say(std::format("You open the `w{}`` and find {}`w{}``!", box->name, prize.count > 1 ? std::format("{} x ", prize.count) : std::string{}, id_to_item((u_short)prize.id).raw_name));
        return consumed::USED;
    }

    switch (item.id)
    {
        /* Food */
        case 406: case 676: case 868: case 950: case 958: case 964: case 966: case 968: case 1056: case 1058:
        case 1094: case 1096: case 1098: case 1828: case 3870: case 1208: case 1374: case 1580: case 1772: case 2002:
        case 2734: case 3228: case 3420: case 3428: case 3474: case 3546: case 3600: case 3622: case 3816: case 3836:
        case 3536:
            return eat("`#YUM!``");
        case 3240: // @note Hot Chocolate: removes Irradiated and recharges a Dead Geiger Counter (wiki)
        {
            const consumed c = eat("`#YUM!``");
            if (c != consumed::USED) return c;
            for (::timed_mod &m : me->timed_mods) if (m.kind == mod_kind::IRRADIATED) m.until = 0;
            expire_mods(*event.peer);
            geiger_recharge(event);
            return c;
        }
        case 712: case 960: // @note Habanero Pepper, Habanero Cheese Bread
        {
            const consumed c = eat("`4HOT HOT HOT!!``");
            if (c == consumed::USED) send_particle_effect(event, tile.by_32(), { 0.0f, (float)0x96 });
            return c;
        }
        case 7474: // @note Growmoji Gift: the (gift) Growmoji
            return eat("`2You can use the `w(gift)`` Growmoji now!``");
        case 5750: case 9286: // @note Fortune Cookie, Lucky Fortune Cookie: a fortune inside
        {
            static constexpr const char *FORTUNES[] = {
                "You will find a World Lock where you least expect it.", "A great builder is hiding inside you.",
                "Your next tree will bear the sweetest fruit.", "Someone in this world wants to trade with you.",
                "Luck is on your side today - but wear a hard hat anyway.", "The best worlds are built one block at a time.",
                "A new friend is only a wrench away.", "Patience: legendary things take twenty steps.",
                "Today is a good day to splice something new.", "Your gems will multiply if you keep punching.",
            };
            return eat(std::format("`6The fortune says:`` \"{}\"", FORTUNES[RandomRange(0, (int)std::size(FORTUNES))]));
        }
        case 3740: return eat("`#*BURP*``");                                                         // Root Beer
        case 6760: case 6762: case 6764: case 6766: case 6768: // @note Red, Green, Blue, Black Contact Lens; Contact Lens Cleaning Solution
        {
            /* Growtopia (Player Appreciation Week 2018): stand in front of a Bathroom Mirror; up to 8 lenses, each a layer on the pupils */
            if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
            const int mx = (int)tile.x, my = (int)tile.y;
            const bool mirror = std::ranges::any_of(std::initializer_list<int>{ -1, 0, 1 }, [&](int dx) {
                return in_world(mx + dx, my) && world.blocks[cord(mx + dx, my)].fg == 5468; });
            if (!mirror) { say("You need to stand in front of a `wBathroom Mirror`` to use this!"); return consumed::KEPT; }
            player_profile &pr = me->profile;
            if (item.id == 6768)
            {
                /* "When consumed, it removes one layer of contact lens coloring from the player's pupils." */
                if (pr.lens_count == 0) { say("Your pupils are already their natural color!"); return consumed::KEPT; }
                --pr.lens_count;
                pr.lens_layers &= (pr.lens_count == 0) ? 0u : ((1u << (4 * pr.lens_count)) - 1u);
                say(pr.lens_count == 0 ? "`wSqueaky clean!`` Your pupils are back to their natural color." : std::format("`wSwish...`` One layer washed out (`w{}``/8 left).", (int)pr.lens_count));
            }
            else
            {
                if (pr.lens_count >= 8) { say("Your pupils can't take any more lenses! Wash some out with `wContact Lens Cleaning Solution`` first."); return consumed::KEPT; }
                const u_int code = item.id == 6760 ? 1u : item.id == 6762 ? 2u : item.id == 6764 ? 3u : 4u;
                pr.lens_layers |= code << (4 * pr.lens_count);
                ++pr.lens_count;
                say(std::format("`wPop!`` In goes the lens. (`w{}``/8)", (int)pr.lens_count));
            }
            me->persist();
            on::SetClothing(*event.peer);
            return consumed::USED;
        }
        case 4370: // @note Party Popper: "particles of colorful streamers will appear" (client effect 214: ten streamers and audio/pop.wav)
        {
            const CL_Vec2f at{ me->pos.x + 16.0f, me->pos.y + 8.0f };
            peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { send_varlist(&o, { "OnParticleEffect", 214u, at, 0.0f, 0.0f }); });
            return consumed::USED;
        }
        case 5458: case 5460: case 5462: case 5464: case 5466: // @note Red, Green, Blue, Black Eye Drops; Eye Cleaning Solution
        {
            /* Growtopia: stand in front of a Bathroom Mirror; up to 8 drops, each tinting the eyes further */
            if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
            const int mx = (int)tile.x, my = (int)tile.y;
            const bool mirror = std::ranges::any_of(std::initializer_list<int>{ -1, 0, 1 }, [&](int dx) {
                return in_world(mx + dx, my) && world.blocks[cord(mx + dx, my)].fg == 5468; });
            if (!mirror) { say("You need to stand in front of a `wBathroom Mirror`` to use this!"); return consumed::KEPT; }
            if (item.id == 5466)
            {
                me->profile.eye_color = 0;
                me->profile.eye_drops = 0;
                say("Your eyes are sparkly clean!");
            }
            else
            {
                if (me->profile.eye_drops >= 8) { say("Your eyes can't take any more drops! Clean them with `wEye Cleaning Solution`` first."); return consumed::KEPT; }
                const u_int c = me->profile.eye_color ? me->profile.eye_color : 0xffffffffu;
                int r = (c >> 8) & 0xff, g = (c >> 16) & 0xff, b = (c >> 24) & 0xff;
                const int tr = item.id == 5458 ? 255 : 0, tg = item.id == 5460 ? 255 : 0, tb = item.id == 5462 ? 255 : 0;
                r += (tr - r) / 4; g += (tg - g) / 4; b += (tb - b) / 4;
                me->profile.eye_color = ((u_int)b << 24) | ((u_int)g << 16) | ((u_int)r << 8) | 0xffu;
                ++me->profile.eye_drops;
                say(std::format("`wDrip... drip...`` (`w{}``/8 drops)", (int)me->profile.eye_drops));
            }
            me->persist();
            on::SetClothing(*event.peer);
            return consumed::USED;
        }
        case 540:  return self_mod(mod_kind::GREEN, 600, "`2*hic*``");                                // Green Beer
        case 1474: return food_buff(mod_kind::XP_FOOD);                                                 // Eggs Benedict: 30 minutes (30% longer under Glutton's Gazpacho)
        case 6910: return food_buff(mod_kind::DELECTABLE);      // Growlectables
        case 6914: return food_buff(mod_kind::SPARKLING_GEMS);  // Gemonade: bonus gems from fish (125) and Startopia missions (500)
        case 6912: return food_buff(mod_kind::SPICEY_SKILLS);   // Skill Spice: half the skill fails in Startopia
        case 6906: return food_buff(mod_kind::FLAVORSOME_MUSIC); // Composer's Cookie: the music notes
        case 6908: return self_mod(mod_kind::BUFF_DURATION, 1800, "`#YUM!``"); // Glutton's Gazpacho: the food buffs eaten under it last 30% longer
        case 4348: return self_mod(mod_kind::GEM_BONUS, 1800, "`#GULP!``");  // Gemmin' Juice: a 10% chance of double gems from blocks
        case 6096: return self_mod(mod_kind::ECTOJUICED, 3600, "`#GULP!``"); // EctoJuicer: "an EXTRA Boss Goo after a successful banishing"
        /* The food buffs: 30 minutes (30% longer under Glutton's Gazpacho) unless the wiki says otherwise */
        case 4592: return food_buff(mod_kind::FISH_GEMS);       // Homemade Fish Taco: a Gem for every 5 lb of fish
        case 4594: return food_buff(mod_kind::TREE_GROWTH);     // Apple Strudel: trees you plant grow 5% faster
        case 4596: return food_buff(mod_kind::SURGERY_XP);      // Berry Crepes: 30% more XP from Surgery
        case 4598: return food_buff(mod_kind::SUPERHERO_GEMS);  // BBQ Bacon Burger: 100 Gems a Villain
        case 4600: return food_buff(mod_kind::FISHING_SKILL);   // Beer-Battered Fish And Chips: 5% larger fish
        case 4604: return food_buff(mod_kind::BREAKING_GEMS);   // Arroz Con Pollo: 10% chance of a Gem from a broken block
        case 4674: return food_buff(mod_kind::PET_GEMS);        // Chips And Guacamole: 50 Gems a Pet Trainer beaten
        case 4768: return food_buff(mod_kind::CONSUMABLE_XP);   // Pineapple Turnover: triple XP for using consumables
        case 5452: return food_buff(mod_kind::TRIPLE_XP);       // Gingerbread Cookie: 10% chance of triple XP
        case 7464: return food_buff(mod_kind::HAPPY_GROWCH);    // Pumpkin Pie: two GROWCH points a Winter Gift
        case 5984: return food_buff(mod_kind::HIGH_JUMP);       // Chocolate Bunny: High Jump for 30 minutes
        case 7056: return food_buff(mod_kind::GHOST_XP);        // Coconut Tart: 50 XP a ghost caught
        case 7466: return self_mod(mod_kind::TREE_DECORATION, 300, "`#YUM!``"); // Eggnog: 5 minutes (wiki)
        case 5114: return self_mod(mod_kind::CALM_NERVES, 120, "`#Sip!``");     // Tea: Calm Nerves for two minutes (wiki)
        case 7058: return self_mod(mod_kind::PURIFIED_SCYTHE, 300, "`#YUM!`` :D"); // Purity Mooncake: 5 minutes, "YUM!" and the :D face (wiki)
        case 6316: return food_buff(mod_kind::SURGERY_XP_BIG);  // Deep-Fried Tropical Ice Cream: 50% more XP from Surgery
        case 4410: return eat("`#Bleh.`` :P");                   // Gruel: "Bleh." and the tongue out (wiki)
        case 12156: return self_mod(mod_kind::PUNCH_DAMAGE, 600, "`#YUM!``"); // Blood Truffle Biscuits with Sweet Radish Pie: Punch Damage for 10 minutes (wiki)
        case 13890: say("Looking at this fills you with Determination, but you'd better not eat it."); return consumed::KEPT; // Courage Mooncake (wiki)
        case 5934: case 5936: case 5938: case 5940: case 5942: // @note Guild Potions: "When consumed by a guild leader, all guild members are granted..."
        {
            if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
            const auto guild = social::guild_of(me->user_id);
            if (!guild || social::rank_of(me->user_id) != social::LEADER) { say("Only a guild leader can use a Guild Potion!"); return consumed::KEPT; }
            const mod_kind kind = item.id == 5934 ? mod_kind::GUILD_GEIGER : item.id == 5936 ? mod_kind::GUILD_GROW
                                : item.id == 5938 ? mod_kind::GUILD_GEMS : item.id == 5940 ? mod_kind::GUILD_BIG_FISH : mod_kind::GUILD_BLOCKS;
            constexpr int HOURS_12 = 12 * 3600;
            const long long until = now_s() + HOURS_12;
            social::exec(std::format("INSERT INTO guild_buffs (guild_id, kind, until) VALUES ({0}, {1}, {2}) ON DUPLICATE KEY UPDATE until = {2}",
                guild->id, (int)kind, until));
            for (const social::member &m : social::members_of(guild->id))
                for (ENetPeer &e : std::span(host->peers, host->peerCount))
                    if (e.state == ENET_PEER_STATE_CONNECTED && e.data && static_cast<::peer*>(e.data)->user_id == m.uid) { add_mod(e, kind, (short)item.id, HOURS_12); break; }
            say("`#GULP!``");
            return consumed::USED;
        }
        case 4258: return self_mod(mod_kind::ON_FIRE, 5, "`#YUM!``");          // Wasabi Peas: ON FIRE!!! for five seconds (wiki)
        case 5262: return self_mod(mod_kind::NEON_GUM, 5, "`#Chomp!``");       // Neon Gum: faster for 5 seconds (wiki)
        case 12152: return self_mod(mod_kind::JANEWAY_SPEEDY, 600, "`#GULP!``"); // Janeway's Coffee: Speedy for 10 minutes (wiki)
        case 14246: return self_mod(mod_kind::HEART_COOKIES, 600, "`#YUM!``");  // Heart Cookies: their mod for 10 minutes (wiki)
        case 6314: return hit(mod_kind::FROZEN, 2, true);                       // Crushed Ice: "applies the Frozen! mod for 2 seconds" on a player
        case 4984: return eat("`#YUM!`` :D");                                   // Orange Juice: "YUM!" and the :D face (wiki)
        case 11068: return eat("`#Ahhh! That is REFRESHING!`` :D");             // Coconut Mocktail (wiki)
        case 10628: // @note Date: "the player will do the LOL and /dab or /dance together"
        {
            const consumed c = eat("`#LOL``");
            if (c == consumed::USED) on::Action(event, RandomRange(0, 2) ? "dance" : "dab");
            return c;
        }
        case 5402: // @note Winterfest Cracker: "best cracked open with a friend" - the friend gets a paper crown, you get one of its goodies (wiki)
        {
            if (!other) { say("Use this on another player!"); return consumed::KEPT; }
            static constexpr loot_item GOODIES[] = {
                { 5394, 5 }, { 9180, 1 }, { 15090, 1 }, { 14098, 1 }, { 5474, 1 }, { 5384, 1 }, { 12922, 1 }, { 7458, 5 }, { 1778, 1 }, { 5404, 1 },
                { 12938, 5 }, { 14082, 1 }, { 5348, 10 }, { 5354, 1 }, { 5350, 10 }, { 5352, 10 }, { 5476, 1 }, { 11484, 1 }, { 5472, 1 }, { 9196, 1 },
                { 7454, 5 }, { 5364, 1 }, { 5386, 1 }, { 5358, 5 }, { 5362, 4 }, { 5360, 2 }, { 7436, 5 }, { 15866, 1 }, { 5400, 5 }, { 5478, 1 },
                { 12932, 1 }, { 12926, 1 }, { 12930, 1 }, { 12928, 1 }, { 13016, 1 }, { 11516, 1 }, { 5370, 2 }, { 10404, 1 }, { 5368, 5 }, { 5396, 5 },
                { 5470, 1 }, { 7438, 5 }, { 3204, 5 }, { 5372, 5 }, { 10524, 1 }, { 5412, 1 }, { 5408, 1 }, { 5406, 1 }, { 5410, 1 }, { 7446, 5 }, { 7448, 5 } };
            const loot_item goody = GOODIES[RandomRange(0, (int)std::size(GOODIES))];
            const short crown = RandomBetween(0, 1) ? 5408 /*Green*/ : 5406 /*Red*/;
            auto fits = [](const ::peer &p, short id, short count) {
                const bool new_slot = std::ranges::find(p.slots, id, &::slot::id) == p.slots.end();
                return inventory_room(p, id) >= count && !(new_slot && (int)p.slots.size() >= p.slot_size);
            };
            if (!fits(*me, goody.id, goody.count)) { backpack_full(event, goody.id, "Make room before cracking it open."); return consumed::KEPT; }
            modify_item_inventory(event, ::slot(goody.id, goody.count));
            ENetEvent them{ .peer = target };
            if (fits(*other, crown, 1)) modify_item_inventory(them, ::slot(crown, 1));
            else { object_source = "Winterfest Cracker crown (backpack full)"; add_object(them, ::slot(crown, 1), other->pos, world); }
            world_line(world, std::format("`w{}`` and `w{}`` pull a `wWinterfest Cracker``! `2*POP!*``", me->growid, other->growid));
            say(std::format("You got {}`w{}``!", goody.count > 1 ? std::format("{} x ", goody.count) : std::string{}, id_to_item((u_short)goody.id).raw_name));
            bubble(*target, *other, std::format("I got a `w{}``!", id_to_item((u_short)crown).raw_name));
            send_particle_effect(event, tile.by_32(), { 0.0f, (float)0x2c });
            return consumed::USED;
        }
        case 2400: // @note Lucky Horseshoe: "get 4 horseshoes and tap them anywhere" - "You've tamed an Irish Sport Horse!" (wiki)
        {
            constexpr short HORSIE = 2402;
            const auto have = std::ranges::find(me->slots, (short)2400, &::slot::id);
            if (have == me->slots.end() || have->count < 4) { say("One horseshoe isn't much good. Get four of them together!"); return consumed::KEPT; }
            const bool new_slot = std::ranges::find(me->slots, HORSIE, &::slot::id) == me->slots.end();
            if (inventory_room(*me, HORSIE) < 1 || (new_slot && (int)me->slots.size() >= me->slot_size)) { backpack_full(event, HORSIE, "Make room for your horsie first."); return consumed::KEPT; }
            modify_item_inventory(event, ::slot(2400, -3)); // @note the fourth goes as the one used
            modify_item_inventory(event, ::slot(HORSIE, 1));
            say("`2You've tamed an Irish Sport Horse!``");
            return consumed::USED;
        }
        /* The Winterfest paper crowns: on yourself or on someone else, 5 minutes (wiki) */
        case 5406: return hit(mod_kind::WINTERFEST_CROWN_RED, 300, true);
        case 5408: return hit(mod_kind::WINTERFEST_CROWN_GREEN, 300, true);
        case 5410: return hit(mod_kind::WINTERFEST_CROWN_SILVER, 300, true);
        case 5412: return hit(mod_kind::WINTERFEST_CROWN_GOLD, 300, true);
        case 7638: case 12154: return self_mod(mod_kind::BIG_APPETITE, 10, "`#YUM!``"); // @note Meat, Nutri-goop: "temporarily increase in size"
        case 4366: // @note Party Screamer: a Super Broadcast of a random party scream (wiki's list)
        {
            static constexpr std::string_view SCREAMS[]{
                "/dance the night away in {}!", "Ain't no party like a GT party cuz a GT party is dissimilar from other parties!",
                "Bring da noise to {} but please, leave the funk at home!", "Come join the fun!", "Crank it up!!!", "Don't be tardy for the party!",
                "Everybody just have a good time!", "Everybody's invited to the party!", "I'm like a good demon, bringin' the party in!",
                "PARTY! PARTY! PARTY!", "Party down in {}!", "Peace, love, and party!", "Ready Growtopia? ROCK OUT!", "Step up to the dancefloor!",
                "The beats don't stop until the break of dawn!", "The fun is here!", "This party is off the chain!",
                "This party is on the chain, but very very loosely connected, so it could come off at any moment. Come watch!",
                "Tonight we gonna party like it's {}!" };
            const std::string_view pick = SCREAMS[RandomRange(0, (int)std::size(SCREAMS))];
            const std::string scream = pick.ends_with("like it's {}!")
                ? std::format("Tonight we gonna party like it's {}!", RandomRange(1999, 2099))
                : pick.find("{}") != std::string_view::npos ? std::vformat(pick, std::make_format_args(world.name)) : std::string{ pick };
            return super_broadcast(event, scream, false) ? consumed::USED : consumed::KEPT;
        }
        case 6916: // @note Flashback Flan: "time rewinds and the block returns to your inventory" (wiki)
        {
            if (!in_world((int)tile.x, (int)tile.y)) return consumed::KEPT;
            const bool mine = me->role >= MODERATOR || (world.owner != 0 && (world.owner == me->user_id ||
                std::ranges::find(world.access, me->user_id) != world.access.end()));
            if (!mine) { say("Use this on a block in your own world!"); return consumed::KEPT; }
            ::block &b = world.blocks[cord((int)tile.x, (int)tile.y)];
            const ::item &it = id_to_item(b.fg);
            /* Plain blocks only: no locks, doors, bedrock, trees, nor anything that keeps data (mannequins, vending, displays...) */
            if (b.fg == 0 || it.type == type::LOCK || it.type == type::MAIN_DOOR || it.type == type::SEED || it.type == type::STRONG
                || b.fg == 8 || get_type(it) != '\x00')
            { say("The Flashback Flan doesn't work on that!"); return consumed::KEPT; }
            if (inventory_room(*me, b.fg) < 1) { backpack_full(event, b.fg); return consumed::KEPT; }
            const short back = (short)b.fg;
            b.fg = 0;
            b.hits[0] = 0;
            b.state[2] &= ~(S_TOGGLE | S_PUBLIC);
            send_tile_update(event, ::gamePacket{ .netid = me->netid, .punch = tile }, b, world);
            modify_item_inventory(event, ::slot(back, 1));
            say(std::format("`2Time rewinds!`` The `w{}`` is back in your backpack.", it.raw_name));
            return consumed::USED;
        }
        case 1602: return self_mod(mod_kind::GREEN, 900, "`2Minty!``");                              // Mint Julep: "Minty", green for 15 minutes (wiki)
        case 1634: return self_mod(mod_kind::SPEEDY, 5, "`#Zoom!``");                                 // Coffee: "Caffeinated", faster for 5 seconds (wiki)
        case 1662: return self_mod(mod_kind::LAVA_PROOF, 1800, "`#GULP!``");                          // Spike Juice
        case 528: case 750: return self_mod(mod_kind::LUCKY, 1800, "");                               // Lucky Clover, Rabbit's Foot
        case 3742: return self_mod(mod_kind::BRONZE, 3600, "");                                       // Spray Tan
        case 1964: return self_mod(mod_kind::DEVIL_HORNS, 1800, "`4Evil!``");                         // Devilfruit
        case 782: // @note Antidote: cures every harmful mod (not a curse)
        {
            if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
            cure(*event.peer);
            say("`2You feel cured!``");
            return consumed::USED;
        }
        case 3830: // @note Shampoo: dye washes out
        {
            if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
            me->hair_color = HAIR_NATURAL;
            on::SetClothing(*event.peer);
            say("`#Your hair is squeaky clean!``");
            return consumed::USED;
        }
        case 386: // @note Candy Heart: you can't help but shout its slogan
        {
            if (!on_self) { say("Use this on yourself!"); return consumed::KEPT; }
            world_bubble(world, *me, std::format("`#{}!``", CANDY_HEART_SLOGANS[RandomRange(0, (int)std::size(CANDY_HEART_SLOGANS))]));
            return consumed::USED;
        }

        /* Thrown at players or zapped with a wand */
        case 196: return hit(mod_kind::BLUE, 3600, true);         // Blueberry: blue for an hour
        case 126: return hit(mod_kind::DEVIL_HORNS, 1800, true);  // Devil Horns: 30 minutes (wiki)
        case 128: return hit(mod_kind::GOLDEN_HALO, 1800, true);  // Golden Halo: Angelic Halo for 30 minutes (wiki)
        case 274: return hit(mod_kind::FROZEN, 10, false);        // Freeze Wand: frozen solid for 10 seconds
        case 1368: return hit(mod_kind::FROZEN, 2, false);        // Snowball: Frozen! for 2 seconds (wiki)
        case 338: return hit(mod_kind::FLOATY, 3, true);          // Das Red Balloon: floats for 3 seconds (wiki)
        case 368: return hit(mod_kind::SLOW, 3, false);           // Mud Glob: slowed for three seconds (wiki)
        case 388: return hit(mod_kind::PERFUMED, 600, false);     // Perfume
        case 614: return hit(mod_kind::STINKY, 600, false);       // Rotten Egg
        case 764: return hit(mod_kind::ZOMBIE, 300, false);       // g-Virus: a zombie for 5 minutes (wiki)
        case 1988: return hit(mod_kind::HAUNTED, 300, false);     // Doppelganger Potion: 5 minutes (wiki)
        case 384: // @note Valentine: their Valentine for an hour
        {
            const consumed c = hit(mod_kind::VALENTINE, 3600, false);
            if (c == consumed::USED) on::ConsoleMessage(target, std::format("`w{}`` made you their `4Valentine``!", me->display_growid));
            return c;
        }
        case 616: return toss("tosses a Cuddly Bunny to");
        case 618: return toss("tosses a Psychotic Bunny at");
        case 874: return toss("throws an egg at");
        case 962: return toss("throws a tomato at");
        case 3728: return hit(mod_kind::SLIMED, 6, false);        // Ectoplasm Sample: Slimed! for 6 seconds (wiki)
        case 276: // @note Fire Wand: MURDER THEM
        {
            if (!other) { say("Use this on another player!"); return consumed::KEPT; }
            if (other->role >= MODERATOR) { say("`4That has no effect on staff!``"); return consumed::KEPT; }
            world_line(world, std::format("`w{}`` `4burns`` `w{}`` to a crisp!", me->growid, other->growid));
            peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { if (&p != target) send_varlist(&p, { "OnKilled" }, other->netid); });
            ENetEvent fake{ .peer = target };
            action::respawn(fake, "");
            return consumed::USED;
        }
        case 278: case 732: // @note Curse Wand: 10 minutes in HELL; Ban Wand: out of this world for 10 minutes
        {
            if (!other) { say("Use this on another player!"); return consumed::KEPT; }
            /* Growtopia: only someone who controls the world may (the same rules as a World Ban) */
            if (const std::string denied = world_action_denied(world, *me, *other, world_action::BAN); !denied.empty()) { say(denied); return consumed::KEPT; }
            const std::string name = other->growid;
            if (item.id == 732)
            {
                std::erase_if(world.bans, [&](const ::world::world_ban &b) { return b.uid == other->user_id; });
                world.bans.push_back({ other->user_id, (u_int)std::time(nullptr) + 600u });
                world.save();
                world_line(world, std::format("`w{}`` `4zaps`` `w{}`` with a Ban Wand!", me->growid, name));
                on::ConsoleMessage(target, std::format("`4You've been banned from `w{}`` for 10 minutes.``", world.name));
                security_record(*event.peer, "WORLD_BAN", std::format("target={}; world={}; item=Ban Wand", name, world.name), true);
                ENetEvent fake{ .peer = target };
                action::quit_to_exit(fake, "", false);
                return consumed::USED;
            }
            world_line(world, std::format("`w{}`` `4curses`` `w{}``! To HELL with them!", me->growid, name));
            add_mod(*target, mod_kind::CURSED, (short)item.id, 600);
            ENetEvent fake{ .peer = target };
            action::quit_to_exit(fake, "", true);
            action::join_request(fake, "", HELL_WORLD);
            return consumed::USED;
        }

        /* On the world */
        case 752: // @note Flipping Coin
        {
            world_line(world, std::format("`w{}`` flips a coin... `5{}``!", me->growid, RandomRange(0, 2) ? "Heads" : "Tails"));
            return consumed::USED;
        }
        case 1050: // @note Secret Of Growtopia
        {
            on::ConsoleMessage(event.peer, std::format("`5The secret reads:`` `w{}``", SECRETS[RandomRange(0, (int)std::size(SECRETS))]));
            return consumed::USED;
        }
        case 1066: case 1826: case 2236: case 2288: case 2290: // @note Sky Lantern, Autumn Bomb, Holiday Cheer Bomb, party items
        {
            fireworks(event, tile.by_32());
            return consumed::USED;
        }
        case 2306: // @note Party-In-A-Box: "the event may be spawned using a Party-In-A-Box" (wiki, Anniversary Party!): party items burst out around everyone here
        {
            if (!world_event_now(world.name, "party")) { say("The party can't start here right now."); return consumed::KEPT; }
            fireworks(event, tile.by_32());
            return consumed::USED;
        }
        case 3102: // @note Eldritch Flame: a bunch of fires around where it lands
        {
            int lit = 0;
            for (int k = 0; k < 40 && lit < 8; ++k)
            {
                const ::pos at{ tile.x + RandomRange(-4, 5), tile.y + RandomRange(-3, 4) };
                if (!in_world(at.x, at.y)) continue;
                ::block &b = world.blocks[cord(at.x, at.y)];
                if ((b.fg == 0 && b.bg == 0) || keeps_tile(b.fg) || (b.state[3] & (S_FIRE | S_WATER))) continue;
                b.state[3] |= S_FIRE;
                tile_refresh(event, world, at);
                ++lit;
            }
            if (lit == 0) { say("There's nothing to burn here!"); return consumed::KEPT; }
            world_line(world, std::format("`w{}`` `4unleashes the fires of the underworld!``", me->growid));
            return consumed::USED;
        }
        case 3064: // @note Water Balloon: splashes a wide area, putting fires out
        {
            for (int dy = -2; dy <= 2; ++dy)
                for (int dx = -2; dx <= 2; ++dx)
                {
                    const ::pos at{ tile.x + dx, tile.y + dy };
                    if (!in_world(at.x, at.y)) continue;
                    ::block &b = world.blocks[cord(at.x, at.y)];
                    if (!(b.state[3] & S_FIRE)) continue;
                    b.state[3] &= ~S_FIRE;
                    tile_refresh(event, world, at);
                }
            send_particle_effect(event, tile.by_32(), { 0.0f, (float)0x2c });
            return consumed::USED;
        }
        case 3560: // @note Lock Mover: the owner moves the World Lock to an empty tile
        {
            if (!is_world_owner(world, *me)) { say("You need to own this world to move its lock!"); return consumed::KEPT; }
            if (!in_world(tile.x, tile.y) || world.blocks[cord(tile.x, tile.y)].fg != 0) { say("There's no room to put the lock there!"); return consumed::KEPT; }
            auto lock = std::ranges::find_if(world.blocks, [](const ::block &b) {
                return b.fg != 0 && id_to_item(b.fg).type == type::LOCK && !is_tile_lock(b.fg);
            });
            if (lock == world.blocks.end()) { say("This world has no World Lock!"); return consumed::KEPT; }
            ::block &to = world.blocks[cord(tile.x, tile.y)];
            to.fg = lock->fg;
            for (int k = 0; k < 4; ++k) to.state[k] = lock->state[k];
            lock->fg = 0;
            for (u_char &s : lock->state) s = 0;
            modify_item_inventory(event, ::slot((short)item.id, -1));
            world.save();
            const std::string name = world.name;
            for (ENetPeer *p : peers(name, PEER_SAME_WORLD))
            {
                ENetEvent fake{ .peer = p };
                action::quit_to_exit(fake, "", true);
                action::join_request(fake, "", name);
            }
            return consumed::KEPT; // @note used up above, before the world reloaded
        }
    }

    /*
      Growmojis: using one unlocks its emoji (Growtopia). Every Growmoji is
      already open here (OnEmoticonDataChanged), so the item says which code to
      type - the same as the Growmoji Gift.
    */
    if (std::string_view{ item.raw_name }.starts_with("Growmoji "))
    {
        static constexpr std::pair<std::string_view, std::string_view> GROWMOJI[] = {
            { "World Lock", "wl" }, { "Grow", "grow" }, { "Gems", "gems" }, { "Growtoken", "gtoken" }, { "Vend", "vend" },
            { "Oops", "oops" }, { "Sleep", "sleep" }, { "Punch", "punch" }, { "Broken Heart", "bheart" }, { "Cry", "cry" },
            { "Bunny", "bunny" }, { "Cactus", "cactus" }, { "Super Pineapple", "pine" }, { "Peace Sign", "peace" },
            { "Terrified Face", "terror" }, { "Trollface", "troll" }, { "Evil Devil", "evil" }, { "Fireworks", "fireworks" },
            { "Football", "football" }, { "Alien", "alien" }, { "Party", "party" }, { "Pizza", "pizza" }, { "Clapping Hands", "clap" },
            { "Songpyeon", "song" }, { "Ghost", "ghost" }, { "Halo", "halo" }, { "Nuke", "nuke" }, { "Turkey", "turkey" },
            { "Cake", "cake" }, { "Heart with Arrow", "heartarrow" }, { "Lucky Token", "lucky" }, { "Shamrock", "shamrock" },
            { "Grin", "grin" }, { "Ill", "ill" }, { "Eyes", "eyes" }, { "Weary", "weary" }, { "Plead", "plead" }, { "Moyai", "moyai" },
        };
        const std::string_view which = std::string_view{ item.raw_name }.substr(sizeof("Growmoji ") - 1);
        for (const auto &[name, code] : GROWMOJI)
            if (which == name) return eat(std::format("`2You can use the `w({})`` Growmoji now!``", code));
    }

    /* Plain food and drink: "YUM!" (Growtopia's FunctionYUM / FunctionSnack items) */
    static constexpr short YUM[] = { 4230, 4256, 4378, 4422, 4592, 4594, 4596, 4598, 4600, 4602, 4604, 4666, 4668, 4672, 4674, 4756,
                                     4764, 4766, 4768, 4982, 4984, 5114, 5256, 5262, 5452, 5984, 6316, 7052, 7056, 7464, 7466, 10988, 14246 };
    if (std::ranges::find(YUM, (short)item.id) != std::end(YUM)) return eat("`#YUM!``");

    /*
      Crafting ingredients (silk, wool, shards, fragments, ingots, stones,
      Chemsynth tools...): the items.dat files them as consumables but they are
      only used by their machines and recipes - not on a tile.
    */
    static constexpr short INGREDIENTS[] = { 1152, 1212, 1234, 1976, 2000, 2034, 2036, 2410, 2556, 3110, 3122, 3184, 3186, 3196, 3242, 3302,
        3310, 3318, 3320, 3322, 3324, 3326, 3328, 3330, 3332, 3334, 3336, 3338, 3340, 3342, 3344, 3346, 3348, 3350, 3352, 3540, 3612,
        3762, 3890, 3892, 3896, 3936, 4134, 4172, 4178, 4236, 4426, 4434, 4436, 4438, 4440, 4442, 4490, 4542, 4804, 4894, 5250, 5252,
        5254, 5282, 5626, 5628, 5630, 5632, 5634, 5636, 5662, 6330, 6416, 6838, 6880, 6882, 6884, 6886, 6888, 6890, 7590, 7638,
        8936, 9402, 11286, 11656 }; // @note 11286: Unity Mooncake (Lab / E-Z Cook Oven recipes)
    if (std::ranges::find(INGREDIENTS, (short)item.id) != std::end(INGREDIENTS))
    {
        say(std::format("`w{}`` is a crafting ingredient - use it in its recipe or machine.", item.raw_name));
        return consumed::KEPT;
    }
    return consumed::NOT_HANDLED;
}

void guild_buffs_on_login(ENetPeer &peer)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p || p->user_id <= 0) return;
    const auto guild = social::guild_of(p->user_id);
    if (!guild) return;
    const long long now = now_s();
    for (const auto &row : social::query(std::format("SELECT kind, until FROM guild_buffs WHERE guild_id = {} AND until > {}", guild->id, now)))
    {
        if (row.size() < 2) continue;
        const mod_kind kind = (mod_kind)std::atoi(row[0].c_str());
        const long long left = std::atoll(row[1].c_str()) - now;
        if (left > 0 && !has_mod(*p, kind)) add_mod(peer, kind, 0, (int)left); // @note a member who was away when the leader drank it
    }
}
