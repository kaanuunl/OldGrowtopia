#include "pch.hpp"
#include "tools/social.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "premium.hpp"

#include "achievements.hpp"

namespace
{
    enum class ach : u_char { NONE, STAT, GEMS, SLOTS, LOCK, LEVEL, PEOPLE, LEGEND, SEEDS, GUILD, AGE, FIRES, SUPPORTER };

    struct achievement
    {
        int id;
        const char *name, *division, *description;
        ach kind;
        stat what;
        long long need;
    };

    /* Growtopia wiki "Achievements" (sprite id, name, division, description) */
    constexpr achievement ACHIEVEMENTS[] = {
    { 0, "Builder", "Bronze", "Earned for placing 100 blocks of any type.", ach::STAT, stat::PLACED, 100 },
    { 3, "Farmer", "Bronze", "Earned for harvesting 100 trees.", ach::STAT, stat::HARVESTED, 100 },
    { 6, "Demolition", "Bronze", "Earned for smashing 100 blocks.", ach::STAT, stat::SMASHED, 100 },
    { 9, "Packrat", "Bronze", "Earned for holding 1,000 gems.", ach::GEMS, stat::COUNT, 1000 },
    { 12, "Big Spender", "Bronze", "Earned for spending 10,000 gems.", ach::STAT, stat::SPENT_GEMS, 10000 },
    { 15, "Trashman", "Bronze", "Earned for disposing of 5,000 items.", ach::STAT, stat::TRASHED, 5000 },
    { 18, "Paint The Town Blue", "Bronze", "Earned for using 100 consumable items.", ach::STAT, stat::CONSUMED, 100 },
    { 21, "Embiggened", "Bronze", "Earned for upgrading backpack size to 26 slots.", ach::SLOTS, stat::COUNT, 26 },
    { 24, "Mine, All Mine", "Bronze", "Earned for using a lock.", ach::LOCK, stat::COUNT, 1 },
    { 27, "Ding!", "Bronze", "Earned for reaching Player Level 10.", ach::LEVEL, stat::COUNT, 10 },
    { 31, "Social Butterfly", "Bronze", "Earned for being in a world with 20 other people.", ach::PEOPLE, stat::COUNT, 20 },
    { 34, "You Like Me", "Bronze", "Earned for having a top 1000 world for the day.", ach::NONE, stat::COUNT, 0 },
    { 38, "Milkin' It", "Bronze", "Earned for collecting 100 items from providers like Cows.", ach::STAT, stat::PROVIDERS, 100 },
    { 41, "Bubble Bubble", "Bronze", "Earned for mixing 25 things in a Lab or Oven.", ach::NONE, stat::COUNT, 0 },
    { 49, "Surgeon", "Bronze", "Earned for successfully performing surgery.", ach::STAT, stat::SURGERIES, 1 },
    { 67, "Legen...", "Bronze", "Earned for completing one step of a Legendary Quest.", ach::LEGEND, stat::COUNT, 1 },
    { 77, "Sparkly Dust", "Bronze", "Earned for finding a Comet Dust.", ach::NONE, stat::COUNT, 0 },
    { 80, "Radiation Hunter", "Bronze", "Earned for finding a radioactive item.", ach::STAT, stat::GEIGER, 1 },
    { 85, "Crime Fighter", "Bronze", "Earned for defeating any criminal.", ach::NONE, stat::COUNT, 0 },
    { 97, "Daily Challenge", "Bronze", "Earned for getting top 3 in a Daily Challenge.", ach::NONE, stat::COUNT, 0 },
    { 129, "Deadly Vacuum", "Bronze", "Earned for falling afoul of the Starship Airlock 100 times.", ach::NONE, stat::COUNT, 0 },
    { 136, "Resurrection", "Bronze", "Earned for reviving 10 fish.", ach::NONE, stat::COUNT, 0 },
    { 140, "Who Ya Gonna Call?", "Bronze", "Earned for capturing 10 Ghosts.", ach::NONE, stat::COUNT, 0 },
    { 145, "Mastermind", "Bronze", "Earned for capturing 10 Mind Ghosts.", ach::NONE, stat::COUNT, 0 },
    { 174, "Big Breaker", "Bronze", "Earned for breaking 10 Anomalizers of any type.", ach::NONE, stat::COUNT, 0 },
    { 177, "Hammer Time", "Bronze", "Earned for breaking 10 Anomalizing Hammer.", ach::NONE, stat::COUNT, 0 },
    { 178, "Reaper King", "Bronze", "Earned for breaking 10 Anomalizing Scythe.", ach::NONE, stat::COUNT, 0 },
    { 179, "Bone Breaker", "Bronze", "Earned for breaking 10 Anomalizing Bonesaw.", ach::NONE, stat::COUNT, 0 },
    { 180, "Rod Snapper", "Bronze", "Earned for breaking 10 Anomarod.", ach::NONE, stat::COUNT, 0 },
    { 181, "Trowel Troubles", "Bronze", "Earned for breaking 10 Anomalizing Trowel.", ach::NONE, stat::COUNT, 0 },
    { 182, "Cultivate This!", "Bronze", "Earned for breaking 10 Anomalizing Cultivator.", ach::NONE, stat::COUNT, 0 },
    { 183, "Scrapped Scanners!", "Bronze", "Earned for breaking 10 Anomalizing Scanner.", ach::NONE, stat::COUNT, 0 },
    { 184, "Cooking Conundrum!", "Bronze", "Earned for breaking 10 Anomalizing Rolling Pins.", ach::NONE, stat::COUNT, 0 },
    { 201, "Novice Botanist", "Bronze", "Earned for logging 15 items planted in Seed Diary.", ach::SEEDS, stat::COUNT, 15 },
    { 1, "Pro Builder", "Silver", "Earned for placing 1,000 blocks of any type.", ach::STAT, stat::PLACED, 1000 },
    { 4, "Farmer In The Dell", "Silver", "Earned for harvesting 1,000 trees.", ach::STAT, stat::HARVESTED, 1000 },
    { 7, "Wrecking Crew", "Silver", "Earned for smashing 1,000 blocks.", ach::STAT, stat::SMASHED, 1000 },
    { 10, "Hoarder", "Silver", "Earned for holding 25,000 gems.", ach::GEMS, stat::COUNT, 25000 },
    { 13, "Ol' Moneybags", "Silver", "Earned for spending 100,000 gems.", ach::STAT, stat::SPENT_GEMS, 100000 },
    { 16, "Givin' A Hoot", "Silver", "Earned for disposing of 50,000 items.", ach::STAT, stat::TRASHED, 50000 },
    { 19, "Splat!", "Silver", "Earned for using 1,000 consumable items.", ach::STAT, stat::CONSUMED, 1000 },
    { 22, "Space Commander", "Silver", "Earned for upgrading backpack size to 86 slots.", ach::SLOTS, stat::COUNT, 86 },
    { 25, "Let The Right One In", "Silver", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 28, "Long Time Fan", "Silver", "Earned for reaching player level 50.", ach::LEVEL, stat::COUNT, 50 },
    { 32, "Social Monarch", "Silver", "Earned for being in a world with 50 other people.", ach::PEOPLE, stat::COUNT, 50 },
    { 35, "What a World", "Silver", "Earned for having a top 100 world for the day.", ach::NONE, stat::COUNT, 0 },
    { 39, "Moo Juice", "Silver", "Earned for collecting 500 items from providers like Cows.", ach::STAT, stat::PROVIDERS, 500 },
    { 42, "Mixologist", "Silver", "Earned for mixing 250 things in a Lab or Oven.", ach::NONE, stat::COUNT, 0 },
    { 50, "Chief Of Surgery", "Silver", "Earned for performing 20 successful surgeries.", ach::STAT, stat::SURGERIES, 20 },
    { 68, "Wait For It...", "Silver", "Earned for completing 10 steps of a Legendary Quest.", ach::LEGEND, stat::COUNT, 10 },
    { 78, "We Are All Stardust", "Silver", "Earned for making a Starseed.", ach::NONE, stat::COUNT, 0 },
    { 81, "Growing A Third Arm", "Silver", "Earned for finding 200 radioactive items.", ach::STAT, stat::GEIGER, 200 },
    { 86, "Savior Of The City", "Silver", "Earned for defeating 100 villains.", ach::NONE, stat::COUNT, 0 },
    { 98, "Monthly Challenge", "Silver", "Earned for ranking top 3 in a Daily Challenge 30 times.", ach::NONE, stat::COUNT, 0 },
    { 131, "Star Hoarder", "Silver", "Earned for finding 5 Startopian clothing items.", ach::NONE, stat::COUNT, 0 },
    { 132, "Bones!", "Silver", "Earned for successfully performing 10 surgeries on a Starship Sickbay Bed.", ach::NONE, stat::COUNT, 0 },
    { 141, "Ain't Afraid", "Silver", "Earned for capturing 100 Ghosts.", ach::NONE, stat::COUNT, 0 },
    { 146, "Matter Over Mind", "Silver", "Earned for capturing 100 Mind Ghosts.", ach::NONE, stat::COUNT, 0 },
    { 147, "Growmoji Fan", "Silver", "Earned for unlocking 10 Growmojis.", ach::NONE, stat::COUNT, 0 },
    { 175, "Bigger Breaker", "Silver", "Earned for breaking 100 Anomalizers of any type.", ach::NONE, stat::COUNT, 0 },
    { 202, "Pro Botanist", "Silver", "Earned for logging 200 items planted in Seed Diary.", ach::SEEDS, stat::COUNT, 200 },
    { 2, "Expert Builder", "Gold", "Earned for placing 100,000 blocks of any type.", ach::STAT, stat::PLACED, 100000 },
    { 5, "Farmasaurus Rex", "Gold", "Earned for harvesting 100,000 trees.", ach::STAT, stat::HARVESTED, 100000 },
    { 8, "Annihilator", "Gold", "Earned for smashing 100,000 blocks.", ach::STAT, stat::SMASHED, 100000 },
    { 11, "Filthy Rich", "Gold", "Earned for holding 500,000 gems.", ach::GEMS, stat::COUNT, 500000 },
    { 14, "One MEEELlion", "Gold", "Earned for spending 1,000,000 gems.", ach::STAT, stat::SPENT_GEMS, 1000000 },
    { 17, "OCD", "Gold", "Earned for disposing of 500,000 items.", ach::STAT, stat::TRASHED, 500000 },
    { 20, "Mad Vandal", "Gold", "Earned for using 25,000 consumable items.", ach::STAT, stat::CONSUMED, 25000 },
    { 23, "Master Of Space And Time", "Gold", "Earned for upgrading backpack size to 196 slots.", ach::SLOTS, stat::COUNT, 196 },
    { 26, "This Land Is My Land", "Gold", "Earned for using a World Lock or Signal Jammer.", ach::LOCK, stat::COUNT, 2 },
    { 29, "Obsessive Growtopian", "Gold", "Earned for reaching player level 99.", ach::LEVEL, stat::COUNT, 99 },
    { 30, "Supporter", "Gold", "Earned for supporting the makers of Growtopia.", ach::SUPPORTER, stat::COUNT, 1 },
    { 33, "Kevin Bacon", "Gold", "Earned for being in a world with 70 other people.", ach::PEOPLE, stat::COUNT, 70 },
    { 36, "Best Of All Possible Worlds", "Gold", "Earned for having the #1 world for the day!", ach::NONE, stat::COUNT, 0 },
    { 37, "King Of The World", "Gold", "Earned for getting World Of The Day.", ach::NONE, stat::COUNT, 0 },
    { 40, "Collector Extraordinaire", "Gold", "Earned for collecting 10,000 items from providers like Cows.", ach::STAT, stat::PROVIDERS, 10000 },
    { 43, "SCIENCE!", "Gold", "Earned for mixing 5,000 things in a Lab or Oven.", ach::STAT, stat::MIXED, 5000 },
    { 44, "Superhero", "Gold", "Earned for defeating Dr. Destructo.", ach::NONE, stat::COUNT, 0 },
    { 51, "Surgeon General", "Gold", "Earned for performing 100 successful surgeries.", ach::STAT, stat::SURGERIES, 100 },
    { 69, "DARY!", "Gold", "Earned for BECOMING LEGENDARY!!", ach::LEGEND, stat::COUNT, 20 },
    { 79, "Intergalactic", "Gold", "Earned for splicing a Galactic Seed with another seed.", ach::NONE, stat::COUNT, 0 },
    { 82, "Atomic Luck", "Gold", "Earned for finding a radioactive item while cosmically irradiated.", ach::NONE, stat::COUNT, 0 },
    { 87, "Hacked The Server", "Gold", "Earned for defeating Almighty Seth and Devil Ham.", ach::NONE, stat::COUNT, 0 },
    { 96, "Fishmaster", "Gold", "Earned for catching a 200lb fish.", ach::NONE, stat::COUNT, 0 },
    { 99, "Failure-Challenged", "Gold", "Earned for getting 1st in a Daily Challenge.", ach::NONE, stat::COUNT, 0 },
    { 133, "Tea, Earl Grey, Hot", "Gold", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 134, "Runnin' on Empty", "Gold", "Earned for using 500 Star Fuel on Startopia Missions.", ach::NONE, stat::COUNT, 0 },
    { 135, "Fin Fan", "Gold", "Earned for training 10 fish to max level.", ach::NONE, stat::COUNT, 0 },
    { 142, "Ghosted", "Gold", "Earned for capturing 1,000 Ghosts.", ach::NONE, stat::COUNT, 0 },
    { 148, "Growmoji Master", "Gold", "Earned for unlocking 40 Growmojis.", ach::NONE, stat::COUNT, 0 },
    { 176, "Biggest Breaker", "Gold", "Earned for breaking 1,000 Anomalizers of any type.", ach::NONE, stat::COUNT, 0 },
    { 156, "Crafty", "Gold", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 158, "Guild Leader", "Gold", "Earned for creating a Guild.", ach::GUILD, stat::COUNT, 1 },
    { 203, "Expert Botanist", "Gold", "Earned for logging 800 items planted in Seed Diary.", ach::SEEDS, stat::COUNT, 800 },
    { 130, "Star Bling", "Platinum", "Earned for having a maxed out HyperTech Starship with all starship components.", ach::NONE, stat::COUNT, 0 },
    { 128, "Interstellar Champion", "Platinum", "Earned for defeating Growlactus.", ach::NONE, stat::COUNT, 0 },
    { 157, "SUPER SCIENCE!", "Platinum", "Earned for mixing 20,000 things in a Lab or Oven.", ach::STAT, stat::MIXED, 20000 },
    { 161, "Berserk", "Platinum", "Earned for smashing 1,000,000 blocks.", ach::STAT, stat::SMASHED, 1000000 },
    { 159, "The Special", "Platinum", "Earned for placing 1,000,000 blocks of any type.", ach::STAT, stat::PLACED, 1000000 },
    { 160, "Crazy Farmer", "Platinum", "Earned for harvesting 1,000,000 trees.", ach::STAT, stat::HARVESTED, 1000000 },
    { 162, "Millionaire", "Platinum", "Earned for holding 1,000,000 gems.", ach::GEMS, stat::COUNT, 1000000 },
    { 167, "VOID", "Platinum", "Earned for disposing of 1,000,000 items.", ach::STAT, stat::TRASHED, 1000000 },
    { 163, "Mad Shopper", "Platinum", "Earned for spending 10,000,000 gems.", ach::STAT, stat::SPENT_GEMS, 10000000 },
    { 164, "Showoff", "Platinum", "Earned for locking a world with a Diamond Lock.", ach::LOCK, stat::COUNT, 3 },
    { 165, "Super Supporter", "Platinum", "Earned for achieving Super Supporter status.", ach::SUPPORTER, stat::COUNT, 2 },
    { 166, "Providers Will Provide", "Platinum", "Earned for collecting 1,000,000 items from providers like Cows.", ach::STAT, stat::PROVIDERS, 1000000 },
    { 169, "The Doctor", "Platinum", "Earned for performing 1,000 successful surgeries.", ach::STAT, stat::SURGERIES, 1000 },
    { 170, "Consumer", "Platinum", "Earned for using 50,000 consumable items.", ach::STAT, stat::CONSUMED, 50000 },
    { 171, "Chemical Creator", "Platinum", "Earned for creating 10 Synthetic Chemicals in a Chemsynth.", ach::NONE, stat::COUNT, 0 },
    { 195, "Wild Fire Savior", "Platinum", "Earned for extinguishing 200,000 Fires.", ach::FIRES, stat::COUNT, 200000 },
    { 137, "Ancestral Being", "Ruby", "Earned for upgrading 1 ancestral items to Level 5.", ach::NONE, stat::COUNT, 0 },
    { 143, "Bossed Around", "Ruby", "Earned for defeating a Boss Ghost.", ach::NONE, stat::COUNT, 0 },
    { 149, "Master Builder", "Ruby", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 150, "Master Chef", "Ruby", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 151, "Master Farmer", "Ruby", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 152, "Master Surgeon", "Ruby", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 153, "Master Star Captain", "Ruby", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 154, "Master Fisher", "Ruby", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 172, "Chemical Crusader", "Ruby", "Earned for creating 100 Synthetic Chemicals in a Chemsynth.", ach::NONE, stat::COUNT, 0 },
    { 186, "Vicious Victory", "Ruby", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 190, "Ascended", "Ruby", "Earned for landing a starship on an Ascended planet.", ach::NONE, stat::COUNT, 0 },
    { 192, "Descended", "Ruby", "Earned for landing a starship on a Descended planet.", ach::NONE, stat::COUNT, 0 },
    { 138, "A Higher Power", "Emerald", "Earned for upgrading 3 ancestral items to Level 5.", ach::NONE, stat::COUNT, 0 },
    { 144, "Boss Ghost: Toast", "Emerald", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 187, "Angel of Mercy", "Emerald", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 191, "Ascended Universe", "Emerald", "Earned for mapping the entire Ascended universe.", ach::NONE, stat::COUNT, 0 },
    { 193, "Descended Universe", "Emerald", "Earned for mapping the entire Descended universe.", ach::NONE, stat::COUNT, 0 },
    { 139, "Power Overwhelming", "Sapphire", "Earned for upgrading 5 ancestral items to Level 5.", ach::NONE, stat::COUNT, 0 },
    { 155, "Jack of All Trades", "Sapphire", "A secret achievement.", ach::NONE, stat::COUNT, 0 },
    { 168, "Big Showoff", "Sapphire", "Earned for locking a world with a Blue Gem Lock.", ach::LOCK, stat::COUNT, 4 },
    { 188, "Medical Marvel", "Sapphire", "Earned for performing 3000 surgeries as the Angel of Mercy.", ach::NONE, stat::COUNT, 0 },
    { 194, "Interstellar Tycoon", "Sapphire", "Earned for mapping the entirety of all universes.", ach::NONE, stat::COUNT, 0 },
    { 54, "Celebrate Good Times", "Events", "Earned for showing up for Growtopia's Anniversary!", ach::NONE, stat::COUNT, 0 },
    { 55, "Life of the Party", "Events", "Earned for firing a Skyrocket while wearing a full Party outfit.", ach::NONE, stat::COUNT, 0 },
    { 56, "First Birthday", "Events", "Earned for having a Growtopia account for a year!", ach::AGE, stat::COUNT, 365 },
    { 70, "Growtopian Of The Year", "Events", "Earned for completing all holiday achievements.", ach::NONE, stat::COUNT, 0 },
    { 84, "Second Birthday", "Events", "Earned for being Level 50, and playing Growtopia for 2 whole years!", ach::NONE, stat::COUNT, 0 },
    { 185, "5th Anniversary", "Events", "Earned for being Level 50, and playing Growtopia for 5 Years!", ach::NONE, stat::COUNT, 0 },
    { 189, "6th Anniversary", "Events", "Earned for being Level 50, and playing Growtopia for 6 Years!", ach::NONE, stat::COUNT, 0 },
    { 197, "7th Anniversary", "Events", "Earned for being Level 50, and playing Growtopia for 7 Years!", ach::NONE, stat::COUNT, 0 },
    { 198, "8th Anniversary", "Events", "Earned for being Level 50, and playing Growtopia for 8 Years!", ach::NONE, stat::COUNT, 0 },
    { 199, "10th Anniversary", "Events", "Earned for being Level 50, and playing Growtopia for 10 Years!", ach::NONE, stat::COUNT, 0 },
    { 200, "11th Anniversary", "Events", "Earned for being Level 50, and playing Growtopia for 11 Years!", ach::NONE, stat::COUNT, 0 },
    { 57, "Heartbreaker", "Events", "Earned for smashing a Heartstone or Golden Booty Chest.", ach::NONE, stat::COUNT, 0 },
    { 58, "Stupid Cupid", "Events", "Earned for wearing a complete Cupid outfit, including Golden Halo.", ach::NONE, stat::COUNT, 0 },
    { 59, "Four Leaves", "Events", "Earned for using a Lucky Clover.", ach::NONE, stat::COUNT, 0 },
    { 60, "Little Green Man", "Events", "Earned for catching a Leprechaun.", ach::NONE, stat::COUNT, 0 },
    { 88, "Got Lucky Charms", "Events", "Earned for defeating Paddy O' Malice.", ach::NONE, stat::COUNT, 0 },
    { 61, "Sixteen Dozen", "Events", "Earned for collecting 192 Magic Eggs.", ach::NONE, stat::COUNT, 0 },
    { 62, "Bouncing Baby Bunny", "Events", "Earned for hatching a Pet Bunny.", ach::NONE, stat::COUNT, 0 },
    { 89, "A Dead Rabbit", "Events", "Earned for defeating Bunny Barko and restoring order to the universe.", ach::NONE, stat::COUNT, 0 },
    { 90, "Egg Hunter", "Events", "Earned for finding 20 Easter Eggs.", ach::NONE, stat::COUNT, 0 },
    { 63, "Bash Cinco", "Events", "Earned for smashing 5 Ultra Pinatas.", ach::NONE, stat::COUNT, 0 },
    { 64, "La Vida De La Fiesta", "Events", "Earned for playing a Mariachi Guitar while wearing a Fiesta Sombrero.", ach::NONE, stat::COUNT, 0 },
    { 92, "Gorro", "Events", "Earned for slashing a G into somebody's shirt while dressed in a full Zorro outfit.", ach::NONE, stat::COUNT, 0 },
    { 93, "Campeon", "Events", "Earned for defeating El Peligro for the Championship of the world.", ach::NONE, stat::COUNT, 0 },
    { 94, "Too Many Pineapples", "Events", "Earned for eating as many pineapples as you can stomach.", ach::NONE, stat::COUNT, 0 },
    { 95, "Fresh Air", "Events", "Earned for defeating Pine-Fresh.", ach::NONE, stat::COUNT, 0 },
    { 65, "The Last Celebration", "Events", "Earned for detonating Super Fireworks.", ach::NONE, stat::COUNT, 0 },
    { 66, "Summer Grillin", "Events", "Earned for cooking a Cheeseburger on a Barbecue Grill.", ach::NONE, stat::COUNT, 0 },
    { 45, "Bright Future", "Events", "Earned for harvesting a Balance Mooncake.", ach::NONE, stat::COUNT, 0 },
    { 46, "Harvester of Worlds", "Events", "Earned for using a Harvest Moon Blast.", ach::NONE, stat::COUNT, 0 },
    { 47, "Sacrifice", "Events", "Earned for feeding Growganoth 50 times.", ach::NONE, stat::COUNT, 0 },
    { 48, "Costume Contest", "Events", "Earned for dressing as a vampire.", ach::NONE, stat::COUNT, 0 },
    { 52, "Spirit of Giving", "Events", "Earned for giving the Growch 100 Winter Gifts.", ach::NONE, stat::COUNT, 0 },
    { 53, "Deer Hunter", "Events", "Earned for shooting a player in an Antler Hat.", ach::NONE, stat::COUNT, 0 },
    { 196, "Big Donor", "Events", "Earned for donating 1,000,000 rarity to the Stuff-4-Toys Program.", ach::NONE, stat::COUNT, 0 },
    { 71, "Crack Shot", "Events", "Earned for doubling the required score in Shooting Gallery.", ach::NONE, stat::COUNT, 0 },
    { 72, "Disciple of Growganoth", "Events", "Earned for completing Growganoth Gulch without dying.", ach::NONE, stat::COUNT, 0 },
    { 73, "Concentrated Power of Will", "Events", "Earned for completing Concentration in half the allowed time.", ach::NONE, stat::COUNT, 0 },
    { 74, "Seven Years Good Luck", "Events", "Earned for completing the Mirror Maze in half the allowed time.", ach::NONE, stat::COUNT, 0 },
    { 75, "Ringu", "Events", "Earned for earning a ring from the Ringmaster.", ach::NONE, stat::COUNT, 0 },
    { 76, "Wasted", "Events", "Earned for wasting a Golden Ticket.", ach::NONE, stat::COUNT, 0 },
    { 83, "Death Racer", "Events", "Earned for winning Death Race 5000 against 3 opponents.", ach::NONE, stat::COUNT, 0 },
    { 91, "The Brutalest Bounce", "Events", "Earned for winning Brutal Bounce against 5 opponents.", ach::NONE, stat::COUNT, 0 },
    { 173, "Spiky Survivor", "Events", "Earned for winning Spiky Survivor against 5 opponents.", ach::NONE, stat::COUNT, 0 },
    };

    constexpr const char *DIVISIONS[] = { "Bronze", "Silver", "Gold", "Platinum", "Ruby", "Emerald", "Sapphire", "Events" };
    constexpr short ACHIEVEMENT_BLOCK = 982; // @note the window's icon and a locked achievement
    constexpr short EARNED = 394;            // @note Ultra Trophy 3000: an earned achievement

    long long progress_of(const ::peer &p, const achievement &a)
    {
        switch (a.kind)
        {
            case ach::STAT:      return p.profile.stats[(std::size_t)a.what];
            case ach::GEMS:      return std::max(0, p.gems);
            case ach::SLOTS:     return p.slot_size;
            case ach::LEVEL:     return p.level.front();
            case ach::SEEDS:     return p.profile.seeds_logged();
            case ach::GUILD:     return social::rank_of(p.user_id) == social::LEADER ? 1 : 0;
            case ach::AGE:       return p.created_at > 0 ? (std::time(nullptr) - p.created_at) / 86400 : 0;
            case ach::FIRES:     return p.fires_removed;
            case ach::SUPPORTER: return supporter_tier(p); // @note 1 Supporter, 2 Super Supporter
            case ach::PEOPLE:
            {
                if (p.recent_worlds.back().empty()) return 0;
                auto w = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
                return w == worlds.end() ? 0 : std::max(0, shown_visitors(*w) - 1);
            }
            default: return 0;
        }
    }

    void earn(ENetPeer &peer, ::peer &p, const achievement &a)
    {
        if (p.profile.has_achievement(a.id)) return;
        p.profile.set_achievement(a.id);
        on::ConsoleMessage(&peer, std::format("`5Achievement earned: `w{}``! ({})``", a.name, a.description));
        send_varlist(&peer, { "OnTalkBubble", p.netid, std::format("`5Achievement earned:`` `w{}``!", a.name), 0u, 1u });
        if (p.netid != 0 && !p.recent_worlds.back().empty() && !p.silent)
            peers(p.recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &other) {
                if (&other != &peer) on::ConsoleMessage(&other, std::format("`w{}`` earned the achievement \"`5{}``\"!", p.display_growid.empty() ? p.growid : p.display_growid, a.name));
            });
    }

    void check(ENetPeer &peer, ::peer &p, std::optional<stat> only)
    {
        for (const achievement &a : ACHIEVEMENTS)
        {
            if (a.kind == ach::NONE || a.kind == ach::LEGEND || a.kind == ach::LOCK || p.profile.has_achievement(a.id)) continue;
            if (only && (a.kind != ach::STAT || a.what != *only)) continue;
            if (progress_of(p, a) >= a.need) earn(peer, p, a);
        }
    }
}

void bump_stat(ENetPeer &peer, stat what, long long amount)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p || amount <= 0 || what >= stat::COUNT) return;
    long long &v = p->profile.stats[(std::size_t)what];
    v = std::min<long long>(v + amount, 1'000'000'000'000ll);
    check(peer, *p, what);
}

void check_achievements(ENetPeer &peer)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (p && p->loaded) check(peer, *p, std::nullopt);
}

int achievement_total() { return (int)std::size(ACHIEVEMENTS); }

void earn_achievement(ENetPeer &peer, int id)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p) return;
    for (const achievement &a : ACHIEVEMENTS)
        if (a.id == id) return earn(peer, *p, a);
}

void legend_milestone(ENetPeer &peer, int steps_done)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p) return;
    for (const achievement &a : ACHIEVEMENTS)
        if (a.kind == ach::LEGEND && steps_done >= a.need) earn(peer, *p, a);
}

/* Locks: kind 1 any lock placed, 2 a World Lock, 3 a world locked with a Diamond Lock, 4 with a Blue Gem Lock */
void lock_milestone(ENetPeer &peer, int kind)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p) return;
    for (const achievement &a : ACHIEVEMENTS)
        if (a.kind == ach::LOCK && (a.need == 1 || a.need == kind)) earn(peer, *p, a);
}

void show_achievements(ENetEvent &event, int page)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    check(*event.peer, *p, std::nullopt);
    page = std::clamp(page, 0, (int)std::size(DIVISIONS) - 1);
    std::string d = std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`wAchievements`` (`w{}``/`w{}``)|left|{}|\n"
        "add_spacer|small|\n", p->profile.achievement_count(), achievement_total(), ACHIEVEMENT_BLOCK);
    for (int i = 0; i < (int)std::size(DIVISIONS); ++i)
        d += std::format("add_button|division_{}|{}{} Division``|noflags|0|0|\n", i, i == page ? "`2> " : "`w", DIVISIONS[i]);
    d += std::format("add_spacer|small|\nadd_label|big|`w{} Division``|left|\n", DIVISIONS[page]);
    for (const achievement &a : ACHIEVEMENTS)
    {
        if (std::string_view{a.division} != DIVISIONS[page]) continue;
        const bool got = p->profile.has_achievement(a.id);
        std::string bar{};
        if (!got && a.kind != ach::NONE && a.kind != ach::LEGEND && a.kind != ach::LOCK && a.kind != ach::GUILD && a.kind != ach::SUPPORTER && a.need > 1)
            bar = std::format(" (`w{}``/`w{}``)", std::min(progress_of(*p, a), a.need), a.need);
        d += std::format("add_label_with_icon|small|{}{}``{}|left|{}|\nadd_smalltext|{}|left|\n",
            got ? "`2" : "`8", a.name, got ? " `2(earned)``" : bar, got ? EARNED : ACHIEVEMENT_BLOCK, a.description);
    }
    d += "add_spacer|small|\nadd_quick_exit|\nend_dialog|achievements|Close||\n";
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void achievements_return(ENetEvent &event, const ::hPipe &hPipe)
{
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked.starts_with("division_")) show_achievements(event, atoi(clicked.substr(9).c_str()));
}
