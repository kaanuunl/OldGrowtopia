#include "pch.hpp"
#include "action/maladies.hpp"
#include "onVariant/SetBux.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/achievements.hpp"
#include "action/dialog_return/legendary.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()

#include "startopia.hpp"

namespace
{
    constexpr short AI_BRAIN = 6520, CYBORG_DIPLOMAT = 6538, GALACTIBOLT = 6522, GIGABLASTER = 6528, GROWTON_TORPEDO = 6540,
                    HYPERSHIELDS = 6518, QUADRISCANNER = 6530, SPACE_MEDS = 6524, STAR_SUPPLIES = 6536, STELLAR_DOCUMENTS = 6534,
                    TACTICAL_DRONE = 6532, TELEPORTER_CHARGE = 6526, STAR_TOOL_BACKGROUND = 6732, WRIGGLING_TENTACLE = 7140;
    constexpr short TOOLS[] = { TACTICAL_DRONE, TELEPORTER_CHARGE, QUADRISCANNER, GIGABLASTER, GROWTON_TORPEDO, HYPERSHIELDS,
                                AI_BRAIN, CYBORG_DIPLOMAT, STELLAR_DOCUMENTS, STAR_SUPPLIES, SPACE_MEDS, GALACTIBOLT };

    /* Ship components by tier (Imperial Mk.I ... HyperTech Mk.III) and the Ship Rating each gives (wiki "Components, Upgrades & Rating") */
    constexpr short HELMS[]       = { 6428, 6430, 6432, 6446, 6448, 6450, 6464, 6466, 6468, 6482, 6484, 6486 };
    constexpr short VIEWSCREENS[] = { 6440, 6442, 6444, 6458, 6460, 6462, 6476, 6478, 6480, 6494, 6496, 6498 };
    constexpr short REACTORS[]    = { 6434, 6436, 6438, 6452, 6454, 6456, 6470, 6472, 6474, 6488, 6490, 6492 };
    constexpr int RATINGS[]       = { 30, 200, 280, 720, 900, 1080, 2000, 2310, 2640, 4200, 4690, 5200 };
    constexpr const char *TIER_NAMES[] = { "Imperial Mk.I", "Imperial Mk.II", "Imperial Mk.III", "Stellarix Union Mk.I", "Stellarix Union Mk.II",
                                           "Stellarix Union Mk.III", "Greezak Horde Mk.I", "Greezak Horde Mk.II", "Greezak Horde Mk.III",
                                           "HyperTech Mk.I", "HyperTech Mk.II", "HyperTech Mk.III" };
    /* Fewer skill fails: Tactical Consoles (reputation), Science Stations (hull), Life Support (crew), Mk.I-III */
    constexpr short TACTICAL[] = { 6500, 6502, 6504 }, SCIENCE[] = { 6506, 6508, 6510 }, LIFE[] = { 6512, 6514, 6516 };

    enum stat_kind : u_char { HULL, CREW, REP };

    /* Sectors. Fuel: what a failure or an Emergency Warp burns (wiki "Star Fuel"). Rating and miles: what opens them. */
    struct sector
    {
        const char *name;
        int rating, miles, fuel;
        int max_steps;   // @note the longest missions met there
        int tools;       // @note the random Star Tools of the common prize
        int damage;      // @note what a mistake costs
    };
    enum : u_char { ALPHA, BETA, DELTA, EPSILON, NEXUS, GROWLACTUS, HEART, DESOLATED };
    constexpr sector SECTORS[] = {
        { "Alpha Sector",           0,     0,   25,  4, 2,  12 },
        { "Beta Sector",            600,   20,  40,  5, 3,  14 },
        { "Delta Sector",           2160,  50,  60,  6, 4,  16 },
        { "Epsilon Sector",         3240,  100, 80,  7, 5,  18 },
        { "The Galactic Nexus",     6930,  200, 100, 9, 7,  20 },
        { "Growlactus",             12600, 300, 100, 10, 0, 22 },
        { "The Heart of the Galaxy", 12600, 300, 100, 9, 10, 22 },
        { "The Desolated Waste",    12600, 300, 100, 9, 10, 22 },
    };

    /* Missions and the tools that solve them, in order (wiki "Types of Missions") */
    struct mission
    {
        const char *names;  // @note variants separated by '|'
        const char *intro;
        short steps[10];
    };
    constexpr short TD = TACTICAL_DRONE, TC = TELEPORTER_CHARGE, QS = QUADRISCANNER, GB = GIGABLASTER, GT = GROWTON_TORPEDO,
                    HS = HYPERSHIELDS, AI = AI_BRAIN, CD = CYBORG_DIPLOMAT, SD = STELLAR_DOCUMENTS, SS = STAR_SUPPLIES,
                    SM = SPACE_MEDS, GBO = GALACTIBOLT;
    constexpr mission MISSIONS[] = {
        { "Set a Course", "Star Command wants a new route charted through uncharted space.", { TD, SD } },
        { "Parasite Hunt|Rebel Hunt|Bug Hunt|Spider Hunt|Smuggler Hunt|Xenoid Hunt|Hive Hunt|Pirate Hunt|Greezak Hunt|Robot Hunt",
          "Something nasty has been sighted on a nearby planet. Find it and wipe it out!", { TD, TC, QS, GB, TC } },
        { "Pilot Data|Warfare Data|Storm Data|Collision Data|Asteroid Data|Skeleton Data|Moon Data|Cargo Data|Energy Data|Devastation Data|Radiation Data|Weapons Data|Debris Data|Literary Data",
          "Star Command needs data recovered from a derelict outpost before it's lost to the void.", { TD, TC, QS, TC, SD } },
        { "Rebel Attack|Alien Attack|Mafia Attack|Greezak Attack|Robot Attack|Pirate Attack|Junker Attack|Smuggler Attack|Volcanix Attack|Xenoid Attack",
          "Hostile ships drop out of warp right in front of you!", { TD, HS, GT, GT } },
        { "A Challenge?!", "A rival captain wants to find out whose shields are stronger. Brace yourself!", { TD, HS, HS, HS, HS } },
        { "Outpost Attack|One Angry Ship", "They open fire as soon as you come into range. Maybe it's all a misunderstanding?", { TD, GT, CD, TC, SD, TC } },
        { "Solar Impact!", "A solar flare erupts from the nearby star - and it's headed right for you!", { HS, GBO, SM, AI, TD } },
        { "Salvage Run|Windy Days", "A wrecked freighter drifts nearby, full of things worth salvaging.", { TD, TC, QS, TC } },
        { "Starachnid Attack", "A giant Starachnid has wrapped its legs around your ship!", { TD, GT, SS, GT, GB } },
        { "Miner Rescue", "Miners are trapped in a collapsed asteroid mine, and the debris has hit your ship too.", { GBO, TD, TC, QS, TC, TC } },
        { "Hunter and Prey", "Something is hunting the colonists of a jungle moon.", { TD, AI, TC, GB, TC } },
        { "Life Pod", "A life pod drifts past, its emergency beacon blinking.", { TC, QS, SM, SS } },
        { "Ancient Temple", "An ancient temple has been found on the planet below. The locals guard it closely.", { TD, CD, SS, SD } },
        { "Dark Ship", "A ship with no lights and no signal drifts toward you.", { TD, TC, AI, GT, GT } },
        { "Experimental Salvage", "An experimental prototype is scattered across a debris field.", { TD, TC, TC, TC } },
        { "Ship Rescue", "A distress call! The crew of a crippled ship is stranded.", { TD, TC, QS, SM, TC } },
        { "Bad Taste", "Your crew has been invited to an alien banquet. The food is... still moving.", { TC, CD, SD, GB } },
        { "A Strange One", "A very strange alien would like to come aboard.", { TD, CD, GBO, AI, SD } },
        { "Skeleton Crew", "A ship crewed only by skeletons is hailing you.", { TC, QS, AI, SD } },
        { "Tasty Cakes", "The galaxy's most famous space bakery has been robbed of its cakes!", { TD, TC, QS, AI, QS, GB, TC } },
        { "Ghost Ship", "A ghost ship appears out of nowhere.", { TD, TC, QS, CD, SD, TC } },
        { "Giant Skeleton", "The skeleton of a gigantic space beast floats ahead... is it moving?", { TD, AI, HS, SS } },
        { "Cryonite Crisis", "A Cryonite mining station has frozen over with its crew inside.", { TC, QS, GB, QS, AI, AI, HS, SD, TC } },
        { "Pit O' Trouble", "Your away team fell into a pit on a hostile planet.", { TD, TC, QS, GB, TC, GT } },
        { "Close Encounter", "An unknown ship has matched your course exactly.", { TD, AI, CD, CD, QS, AI } },
        { "Boarding Party", "Intruders have boarded the ship!", { QS, GB, GB } },
        { "Taking Aim", "Snipers have pinned down a colony's defenders.", { TD, TC, GB, TC } },
        { "Junk Punks", "Junk Punks are hacking your systems from their scrap ships.", { AI, TD, GT, AI } },
        { "Escape Pod", "An escape pod is being chased by pirates!", { TD, HS, TC, QS, GB, SM, QS, TC, GT } },
        { "Xenoid Duel|Junker Duel|Rebel Duel|Raider Duel|Pirate Duel", "A lone warship challenges you to a duel.", { TD, HS, GT, AI, GT } },
        { "Space Station Extermination|Moon Extermination|Cargo Ship Extermination|Mining Colony Extermination",
          "Pests have overrun the place. Star Command wants them gone.", { TD, TC, QS, SS, GB, SD } },
        { "Shadow Stalkers", "Shadowy creatures are stalking the corridors of a research station.", { TD, TC, QS, AI, GB, TC, QS, TC, GT } },
        { "Planet Calamity", "A planet's core is collapsing. Get the colonists out!", { TD, TC, AI, TC, HS, GT, TC } },
        { "Scientific Outpost Delivery|Missile Base Delivery|Mining Colony Delivery|Moon Base Delivery",
          "Star Command needs supplies delivered, no questions asked.", { TD, TC, QS, GB, SS, TC } },
        { "Who's There?|She's Gonna Blow!", "Strange noises are coming from an abandoned station.", { TD, TC, QS, AI, QS, GB, TC } },
        { "Doing The Right Thing!|Secret Stash", "A hidden stash has been found, and someone wants it back.", { TD, HS, TC, GB, QS, TC } },
        { "Putting Down Roots", "Settlers want to plant a colony on a world that isn't empty.", { TD, TC, QS, CD, SD, SS } },
        { "Daydreamer", "A dreamy alien prince has wandered off on a dangerous moon.", { TD, TC, CD, GB } },
        { "A Tasty Bite", "Something has taken a bite out of your hull. It wants seconds.", { TD, CD, GBO, QS, AI, GBO, GT } },
        { "Asteroid Rescue|Cargo Ship Rescue|Mining Colony Rescue|Space Station Rescue|Moon Rescue", "People are trapped and running out of air!", { TD, TC, CD, SM, SD } },
        { "Planet Of Echoes", "A planet that repeats everything you say. And everything you do.", { TD, CD, TC, QS, GB, TC } },
        { "Prevent War", "Two alien empires are about to go to war - right on top of you.", { HS, TD, CD, TC, SD, GBO, SS } },
        { "Stuck In The Middle", "You've warped right between two battle fleets.", { TD, HS, AI, CD, AI } },
        { "Space Detective", "A Star Command ship vanished. Find out what happened.", { TD, TC, SD, GT } },
        { "Doctor In The House!", "An alien chieftain is sick and only you can help.", { TD, TC, CD, SM, GB, CD } },
        { "Space Junk Cleanup|Asteroid Cleanup|Radiation Cleanup|Rocket Parts Cleanup", "This lane is a mess. Clean it up for Star Command.", { TD, HS, GT, HS, SD } },
        { "Gross Mistake", "A cargo of slime was delivered to the wrong planet. Oops.", { TD, TC, QS, GB, SS, TC } },
        { "Relic Data|Mineral Data|Weird Contraption", "Something curious has been spotted on the surface.", { TD, TC, QS, TC, SD } },
        { "Blackout", "The power's out all over the ship - and something is out there.", { GBO, TD, HS, GT, GT, GBO } },
        { "Lonely Little Droid", "A lonely little droid is beeping at your airlock.", { CD, TC, SS, QS, GB } },
        { "Doing The Job!", "A simple delivery for Star Command. Simple, they said.", { TD, CD, TC, SS, SD, TC } },
        { "Space Opera", "You've been invited to the galaxy's biggest opera. Something will go wrong.", { TD, TC, CD, CD, GB, SD } },
        { "A New Home", "Refugees need a new home, and the only free planet has a monster.", { TD, CD, GT, CD, SS, SM, HS, GT, CD } },
    };
    constexpr mission GROWLACTUS_MISSION = { "Growlactus", "Growlactus, Devourer of Galaxies, rises before your ship. This is it!",
                                             { TD, HS, GT, CD, GB, AI, TC, QS, GB, TC } };

    /* What calls for each tool (the hint the captain gets), what it does, what a skill fail looks like, and what a mistake costs */
    struct tool_text { short id; const char *hint, *done, *fail; stat_kind hurts; };
    constexpr tool_text TOOL_TEXT[] = {
        { TACTICAL_DRONE, "Your sensors pick something up, but you can't make out what it is.", "The drone's scan shows exactly what you're dealing with.", "The drone flew straight into a space rock.", HULL },
        { TELEPORTER_CHARGE, "The away team is ready - they just need a way to get there (or back).", "Energize! The away team materializes safely.", "The teleporter scrambled the away team a little!", CREW },
        { QUADRISCANNER, "There's something important around here, if only you could find it.", "The Quadriscanner finds what you were looking for.", "The Quadriscanner found a lot of space dust.", CREW },
        { GIGABLASTER, "Hostiles are closing in on your crew!", "Pew pew! The hostiles are driven off.", "The Gigablaster misfired!", CREW },
        { GROWTON_TORPEDO, "A hostile target is in firing range!", "Direct hit!", "The torpedo missed!", HULL },
        { HYPERSHIELDS, "Incoming! Something is about to hit the ship!", "The shields hold!", "The shields flickered and failed!", HULL },
        { AI_BRAIN, "This is too complicated for the crew. The computers need to crunch it.", "The AI Brain solves it in nanoseconds.", "The AI Brain crashed. Have you tried turning it off and on again?", HULL },
        { CYBORG_DIPLOMAT, "Aliens are hailing you. Somebody has to talk to them.", "The Cyborg Diplomat smooths things over.", "The Cyborg Diplomat insulted their mother.", REP },
        { STELLAR_DOCUMENTS, "Star Command wants this done by the book. The paperwork awaits.", "The documents are filed. Star Command is satisfied.", "The documents were filed in triplicate... in the wrong office.", REP },
        { STAR_SUPPLIES, "The locals are in need. A little generosity would go a long way.", "The supplies are gratefully received.", "The Star Supplies spilled all over the cargo bay.", REP },
        { SPACE_MEDS, "Members of the crew are hurt.", "The crew is patched up.", "The Space Meds were past their expiry date.", CREW },
        { GALACTIBOLT, "Something on the ship is broken!", "Repairs complete!", "The Galactibolt shorted out a console!", HULL },
    };
    const tool_text &text_of(short tool)
    {
        for (const tool_text &t : TOOL_TEXT) if (t.id == tool) return t;
        return TOOL_TEXT[0];
    }

    /* Encounters during a voyage, each solved by one tool (wiki "External Missions & Encounters") */
    struct encounter { const char *text; short tool; stat_kind hurts; };
    constexpr encounter ENCOUNTERS[] = {
        { "A grumpy ambassador demands to speak to the captain!", CYBORG_DIPLOMAT, REP },
        { "Your communicators burst into life! It's your mother! Wow!", CYBORG_DIPLOMAT, REP },
        { "Pirates are hacking our computer systems!", AI_BRAIN, HULL },
        { "Star Command are not happy! All they see are the popups when they hail you!", AI_BRAIN, REP },
        { "The reactor's leaking radiation!", SPACE_MEDS, CREW },
        { "Somebody misfiled the mission documents!", STELLAR_DOCUMENTS, REP },
        { "You're contacted by a bureaucrat from Laymtak II.", STELLAR_DOCUMENTS, REP },
        { "A wing of pirate ships swoops in from above!", GROWTON_TORPEDO, HULL },
        { "There's a grinding sound coming from outside...", GROWTON_TORPEDO, HULL },
        { "Your ship engineer is urgently requesting a test fire of the Torpedoes.", GROWTON_TORPEDO, HULL },
        { "Silicoid Worms attached themselves to our shields!", HYPERSHIELDS, HULL },
        { "The Shield Generator is still fluctuating.", HYPERSHIELDS, HULL },
        { "Space debris ahead!", HYPERSHIELDS, HULL },
        { "Rabid space dogs got aboard!", GIGABLASTER, CREW },
        { "Some of the crew are turning disloyal!", GIGABLASTER, CREW },
        { "Space snakes attack!", GIGABLASTER, CREW },
        { "The main cargo door isn't opening.", GALACTIBOLT, HULL },
        { "One of the crew looks out of the window and notices that the left engine is almost hanging off!", GALACTIBOLT, HULL },
        { "The lights throughout the ship are failing. It's getting really dark and hard to see.", GALACTIBOLT, HULL },
        { "Oh dear! It looks like some of the ship's plumbing isn't working.", GALACTIBOLT, HULL },
        { "The refugees of the local starvation crisis are blaming us for it! It's not our fault, but it's damaging our reputation, all the same!", STAR_SUPPLIES, REP },
    };

    /* Prizes (wiki "Rewards"). A pick of several ids gives one of them; `tools` = random Star Tools. Common prizes come with a Buckazoid. */
    struct prize { short ids[3]; short count; bool tools; bool common; };
    constexpr prize ALPHA_PRIZES[] = {
        { {0}, 2, true, true }, { {9002}, 1, false, false }, { {12442}, 1, false, false }, { {6442, 6436, 6430}, 1, false, false },
        { {STAR_FUEL}, 5, false, true }, { {6394}, 2, false, true }, { {6390}, 2, false, true }, { {6386}, 2, false, true },
        { {8250}, 5, false, true }, { {8248}, 5, false, true }, { {6388}, 2, false, true },
    };
    constexpr prize BETA_PRIZES[] = {
        { {0}, 3, true, true }, { {9002}, 1, false, false }, { {12442}, 1, false, false }, { {6442, 6436, 6430}, 1, false, false },
        { {6444, 6438, 6432}, 1, false, false }, { {STAR_FUEL}, 10, false, true }, { {6398}, 1, false, true }, { {6394}, 3, false, true },
        { {6400}, 2, false, true }, { {6390}, 3, false, true }, { {6542}, 1, false, true }, { {6386}, 3, false, true }, { {6544}, 1, false, true },
        { {8250}, 7, false, true }, { {8248}, 7, false, true }, { {6396}, 2, false, true }, { {8246}, 1, false, true }, { {6392}, 2, false, true },
        { {6388}, 3, false, true }, { {6354}, 1, false, false }, { {6352}, 1, false, false }, { {6356}, 1, false, false }, { {6342}, 1, false, false },
        { {6340}, 1, false, false }, { {6458, 6452, 6446}, 1, false, false },
    };
    constexpr prize DELTA_PRIZES[] = {
        { {0}, 4, true, true }, { {9002}, 1, false, false }, { {6500, 6512, 6506}, 1, false, false }, { {8976}, 1, false, false },
        { {6378}, 1, false, false }, { {12442}, 1, false, false }, { {6420}, 1, false, false }, { {6402}, 1, false, true }, { {6370}, 1, false, false },
        { {STAR_FUEL}, 15, false, true }, { {6398}, 1, false, true }, { {8250}, 10, false, true }, { {8248}, 10, false, true }, { {8246}, 2, false, true },
        { {6354}, 1, false, false }, { {6352}, 1, false, false }, { {6356}, 1, false, false }, { {6350}, 1, false, false },
        { {6458, 6452, 6446}, 1, false, false }, { {6460, 6454, 6448}, 1, false, false }, { {6462, 6456, 6450}, 1, false, false },
        { {6380}, 1, false, false }, { {8836}, 1, false, false },
    };
    constexpr prize EPSILON_PRIZES[] = {
        { {0}, 5, true, true }, { {9002}, 1, false, false }, { {6502, 6514, 6508}, 1, false, false }, { {8976}, 1, false, false },
        { {6476, 6470, 6464}, 1, false, false }, { {6478, 6472, 6466}, 1, false, false }, { {6480, 6474, 6468}, 1, false, false },
        { {6360}, 1, false, false }, { {6362}, 1, false, false }, { {6364}, 1, false, false }, { {6366}, 1, false, false }, { {6368}, 1, false, false },
        { {6406}, 4, false, true }, { {6408}, 4, false, true }, { {12442}, 1, false, false }, { {6426}, 1, false, false }, { {6358}, 1, false, false },
        { {6346}, 1, false, false }, { {6348}, 1, false, false }, { {6422}, 1, false, false }, { {STAR_FUEL}, 20, false, true },
        { {13796}, 1, false, false }, { {13800}, 1, false, false }, { {8836}, 1, false, false }, { {6404}, 1, false, true },
    };
    constexpr prize NEXUS_PRIZES[] = {
        { {0}, 7, true, true }, { {6374}, 1, false, false }, { {9002}, 1, false, false }, { {6502, 6514, 6508}, 1, false, false },
        { {6504, 6516, 6510}, 1, false, false }, { {6424}, 1, false, false }, { {12442}, 1, false, false }, { {6748}, 5, false, true },
        { {6494, 6488, 6482}, 1, false, false }, { {6496, 6490, 6484}, 1, false, false }, { {6498, 6492, 6486}, 1, false, false },
        { {6384}, 1, false, false }, { {8948}, 1, false, false }, { {STAR_FUEL}, 30, false, true }, { {13796}, 1, false, false },
        { {13800}, 1, false, false }, { {6410}, 3, false, true }, { {6380}, 1, false, false },
    };
    constexpr prize DESOLATED_PRIZES[] = {
        { {0}, 10, true, true }, { {9712}, 1, false, false }, { {9700}, 5, false, true }, { {9702}, 1, false, false }, { {9692}, 1, false, false },
        { {9696}, 1, false, false }, { {12442}, 1, false, false }, { {11234}, 1, false, false }, { {9714}, 1, false, false }, { {9708}, 5, false, true },
        { {9710}, 1, false, false }, { {13792}, 1, false, false }, { {13794}, 1, false, false }, { {13798}, 1, false, false }, { {11226}, 1, false, false },
    };
    constexpr prize HEART_PRIZES[] = {
        { {0}, 10, true, true }, { {9698}, 1, false, false }, { {9712}, 1, false, false }, { {9690}, 5, false, true }, { {9694}, 1, false, false },
        { {9692}, 1, false, false }, { {9696}, 1, false, false }, { {6424}, 1, false, false }, { {12442}, 1, false, false }, { {9704}, 1, false, false },
        { {6666}, 1, false, false }, { {11234}, 1, false, false }, { {9688}, 5, false, true }, { {9706}, 1, false, false }, { {13792}, 1, false, false },
        { {13794}, 1, false, false }, { {13796}, 1, false, false }, { {13798}, 1, false, false }, { {13800}, 1, false, false }, { {11226}, 1, false, false },
    };
    /* Growlactus, once: one of these (most with a Wriggling Tentacle), and a Vile Vial - Chaos Infection on top */
    struct boss_prize { short id; bool tentacle; };
    constexpr boss_prize GROWLACTUS_PRIZES[] = {
        { 13708, true }, { 8586, true }, { 6782, false }, { 6666, true }, { 6376, true }, { 11164, false },
        { 6412, true }, { 6372, true }, { 6414, true }, { 6382, true }, { 8834, true },
    };
    constexpr short VILE_VIAL_CHAOS = 8538;

    std::span<const prize> prizes_of(u_char s)
    {
        switch (s)
        {
            case ALPHA: return ALPHA_PRIZES;
            case BETA: return BETA_PRIZES;
            case DELTA: return DELTA_PRIZES;
            case EPSILON: return EPSILON_PRIZES;
            case HEART: return HEART_PRIZES;
            case DESOLATED: return DESOLATED_PRIZES;
            default: return NEXUS_PRIZES;
        }
    }

    ::peer &me(ENetEvent &event) { return *static_cast<::peer*>(event.peer->data); }

    long long carried(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : it->count;
    }

    ::world *world_of(const ::peer &p)
    {
        auto w = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return w == worlds.end() ? nullptr : &*w;
    }

    int tier_in(std::span<const short> ids, short id)
    {
        auto it = std::ranges::find(ids, id);
        return it == ids.end() ? -1 : (int)(it - ids.begin());
    }

    /* What the ship has: the best of each component (-1 = none) and of each station */
    struct ship
    {
        int helm{-1}, view{-1}, reactor{-1};
        int tactical{-1}, science{-1}, life{-1};
        int rating() const { return (helm >= 0 ? RATINGS[helm] : 0) + (view >= 0 ? RATINGS[view] : 0) + (reactor >= 0 ? RATINGS[reactor] : 0); }
        bool complete() const { return helm >= 0 && view >= 0 && reactor >= 0; }
        int capacity() const { return reactor < 0 ? 0 : 100 + 25 * reactor; } // @note Imperial Mk.I 100 ... HyperTech Mk.III 375
    };
    ship survey(const ::world &w)
    {
        ship s{};
        for (const ::block &b : w.blocks)
        {
            if (b.fg < 6400 || b.fg > 6520) continue;
            s.helm = std::max(s.helm, tier_in(HELMS, b.fg));
            s.view = std::max(s.view, tier_in(VIEWSCREENS, b.fg));
            s.reactor = std::max(s.reactor, tier_in(REACTORS, b.fg));
            s.tactical = std::max(s.tactical, tier_in(TACTICAL, b.fg));
            s.science = std::max(s.science, tier_in(SCIENCE, b.fg));
            s.life = std::max(s.life, tier_in(LIFE, b.fg));
        }
        return s;
    }

    /* The Reactor makes a Star Fuel every 10 minutes up to its capacity */
    void refuel(::world &w, const ship &s)
    {
        const long long now = std::time(nullptr);
        const int cap = s.capacity();
        if (w.star_fuel >= cap || w.star_fuel_at <= 0) { w.star_fuel_at = now; return; }
        const long long made = (now - w.star_fuel_at) / 600;
        if (made <= 0) return;
        w.star_fuel = (int)std::min<long long>(cap, w.star_fuel + made);
        w.star_fuel_at += made * 600;
    }

    long long miles(const ::peer &p) { return p.profile.stats[(std::size_t)stat::STAR_MILES]; }
    long long skill(const ::peer &p) { return p.profile.stats[(std::size_t)stat::STAR_VOYAGES]; }

    /* The furthest sector the ship and the captain can reach */
    u_char sector_for(const ::peer &p, const ship &s)
    {
        u_char at = ALPHA;
        for (u_char k = BETA; k <= GROWLACTUS; ++k)
            if (s.rating() >= SECTORS[k].rating && miles(p) >= SECTORS[k].miles) at = k;
        if (at == GROWLACTUS && p.profile.growlactus == 1) return HEART;
        if (at == GROWLACTUS && p.profile.growlactus == 2) return DESOLATED;
        return at;
    }

    const mission &mission_of(const ::voyage_state &v) { return v.sector == GROWLACTUS ? GROWLACTUS_MISSION : MISSIONS[v.mission]; }
    int steps_of(const mission &m) { int n = 0; while (n < 10 && m.steps[n] != 0) ++n; return n; }

    std::string pick_name(const char *names)
    {
        std::vector<std::string> out{};
        std::string cur{};
        for (const char *c = names; *c; ++c)
        {
            if (*c == '|') { out.push_back(cur); cur.clear(); }
            else cur += *c;
        }
        out.push_back(cur);
        return out[RandomRange(0, (int)out.size())];
    }

    std::string bar(int v)
    {
        const char *col = v > 60 ? "`2" : v > 30 ? "`6" : "`4";
        return std::format("{}{}%``", col, std::max(v, 1));
    }

    void show_voyage(ENetEvent &event)
    {
        ::peer &p = me(event);
        const ::voyage_state &v = p.voyage;
        const mission &m = mission_of(v);
        const int total = steps_of(m);
        std::string w = std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`w{}``|left|{}|\n"
            "add_smalltext|`5{}`` - Star Voyage|left|\n"
            "add_spacer|small|\n"
            "add_textbox|{}|left|\n",
            v.title, TACTICAL_DRONE, SECTORS[v.sector].name, m.intro);
        if (!v.note.empty()) w += std::format("add_textbox|{}|left|\n", v.note);
        if (v.encounter >= 0) w += std::format("add_textbox|`4Alert!`` {}|left|\n", ENCOUNTERS[v.encounter].text);
        else w += std::format("add_textbox|`w{}``|left|\n", text_of(m.steps[v.step]).hint);
        w += std::format("add_smalltext|Hull: {}    Crew: {}    Reputation: {}|left|\n", bar(v.ship), bar(v.crew), bar(v.rep));
        w += std::format("add_smalltext|Mission progress: `w{}``/`w{}``|left|\n", v.step, total);
        w += "add_spacer|small|\n";
        for (short tool : TOOLS)
        {
            const long long n = carried(p, tool);
            if (n > 0) w += std::format("add_button_with_icon|tool_{0}|`w{1}``|staticBlueFrame|{0}|{2}|\n", tool, id_to_item(tool).raw_name, n);
            else w += std::format("add_button_with_icon|none_{0}|`8{1}``|staticGreyFrame|{2}||\n", tool, id_to_item(tool).raw_name, STAR_TOOL_BACKGROUND);
        }
        w += "add_button_with_icon||END_LIST|noflags|0||\n";
        w += std::format("add_button|warp|`4Emergency Warp`` (`w{}`` Star Fuel)|noflags|0|0|\nadd_quick_exit|\nend_dialog|star_voyage|||\n", SECTORS[v.sector].fuel);
        send_varlist(event.peer, { "OnDialogRequest", w });
    }

    void give(ENetEvent &event, ::peer &p, const ::slot &g, std::string &said)
    {
        if (inventory_room(p, g.id) >= g.count && (std::ranges::find(p.slots, g.id, &::slot::id) != p.slots.end() || (int)p.slots.size() < p.slot_size))
            modify_item_inventory(event, g);
        else if (::world *w = world_of(p)) { object_source = "star voyage prize (backpack full)"; add_object(event, g, p.pos, *w); }
        said += std::format("{}{} `w{}``", said.empty() ? "" : ", ", g.count, id_to_item((u_short)g.id).raw_name);
    }

    void end_window(ENetEvent &event, const std::string &title, const std::string &text)
    {
        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\nadd_label_with_icon|big|{}``|left|{}|\nadd_textbox|{}|left|\nadd_quick_exit|\nend_dialog|star_over|Close||\n", title, TACTICAL_DRONE, text) });
    }

    /* The voyage failed, or the captain warped out: the Reactor pays the sector's Star Fuel */
    void retreat(ENetEvent &event, const std::string &why, bool warp)
    {
        ::peer &p = me(event);
        const ::voyage_state v = p.voyage;
        p.voyage = ::voyage_state{};
        int burned = 0;
        if (::world *w = world_of(p); w && w->name == v.world)
        {
            refuel(*w, survey(*w));
            burned = std::min(w->star_fuel, SECTORS[v.sector].fuel);
            w->star_fuel -= burned;
        }
        if (v.sector == GROWLACTUS && !warp)
        {
            p.profile.growlactus = 2; // @note lost to him: the Desolated Waste from now on
            p.persist();
        }
        const std::string text = std::format("{} The Emergency Warp burned `w{}`` Star Fuel.", why, burned);
        end_window(event, warp ? "`6Emergency Warp" : "`4Voyage failed", text);
        on::ConsoleMessage(event.peer, text);
        security_record(*event.peer, "STAR_VOYAGE", std::format("{} sector={} fuel={}", warp ? "warp" : "failed", SECTORS[v.sector].name, burned), false);
    }

    void succeed(ENetEvent &event)
    {
        ::peer &p = me(event);
        const ::voyage_state v = p.voyage;
        p.voyage = ::voyage_state{};
        std::string got{};
        if (v.sector == GROWLACTUS)
        {
            const boss_prize &b = GROWLACTUS_PRIZES[RandomRange(0, (int)std::size(GROWLACTUS_PRIZES))];
            give(event, p, ::slot(b.id, 1), got);
            if (b.tentacle) give(event, p, ::slot(WRIGGLING_TENTACLE, 1), got);
            give(event, p, ::slot(VILE_VIAL_CHAOS, 1), got);
            p.profile.growlactus = 1;
            earn_achievement(*event.peer, 128); // @note Interstellar Champion
        }
        else
        {
            const std::span<const prize> table = prizes_of(v.sector);
            /* Rare prizes are rare: a common one 9 times in 10 */
            std::vector<const prize*> pool{};
            const bool rare = RandomRange(0, 9) == 0;
            for (const prize &pr : table) if (pr.common != rare) pool.push_back(&pr);
            if (pool.empty()) for (const prize &pr : table) pool.push_back(&pr);
            const prize &pr = *pool[RandomRange(0, (int)pool.size())];
            if (pr.tools)
                for (int k = 0; k < pr.count; ++k) give(event, p, ::slot(TOOLS[RandomRange(0, (int)std::size(TOOLS))], 1), got);
            else
            {
                int n = 0; while (n < 3 && pr.ids[n] != 0) ++n;
                give(event, p, ::slot(pr.ids[RandomRange(0, n)], pr.count), got);
            }
            if (pr.common) give(event, p, ::slot(BUCKAZOID, 1), got);
        }
        if (has_mod(p, mod_kind::SPARKLING_GEMS)) // @note Gemonade: 500 bonus gems a Startopia mission (wiki)
        {
            p.gems += 500;
            on::SetBux(event);
            got += ", `2+500 Gems`` (Sparkling Gems)";
        }
        bump_stat(*event.peer, stat::STAR_VOYAGES);
        legend_track(*event.peer, legend_act::STAR_VOYAGE, 1);
        maybe_catch_malady(*event.peer, malady::CHAOS_INFECTION, 15); // @note "Completing a Startopia voyage" is how Chaos Infection is caught
        bump_stat(*event.peer, stat::STAR_MILES);
        p.add_xp(event, 30);
        p.persist();
        security_record(*event.peer, "STAR_VOYAGE", std::format("success sector={} mission={} prize={}", SECTORS[v.sector].name, v.title, got), false);
        const std::string text = std::format("`2Mission complete!`` Star Command sends its thanks: {}.", got);
        end_window(event, std::format("`2{}", v.title), text);
        on::ConsoleMessage(event.peer, text);
    }

    /* A slip: one in four for a new captain, one in twenty-five for a veteran; the ship's stations steady the hands */
    bool slips(const ::peer &p, const ship &s, stat_kind kind)
    {
        int chance = (int)(250 - std::min<long long>(skill(p), 200));  // @note per mille
        const int station = kind == REP ? s.tactical : kind == HULL ? s.science : s.life;
        if (station >= 0) chance = chance * (3 - station) / 4;
        chance = std::max(chance, 40);
        if (has_mod(p, mod_kind::SPICEY_SKILLS)) chance /= 2; // @note Skill Spice: half the skill fails (wiki)
        if (has_mod(p, mod_kind::MALADY_CHAOS_INFECTION)) chance = chance * 3 / 2; // @note Chaos Infection: "reduced Startopia success"
        return RandomRange(0, 999) < chance;
    }

    void hurt(::voyage_state &v, stat_kind kind, int amount)
    {
        int &stat = kind == HULL ? v.ship : kind == CREW ? v.crew : v.rep;
        stat = std::max(1, stat - amount);
    }

    void heal(::voyage_state &v, short tool)
    {
        if (tool == GALACTIBOLT) v.ship = std::min(100, v.ship + 30);
        if (tool == SPACE_MEDS) v.crew = std::min(100, v.crew + 30);
        if (tool == STAR_SUPPLIES) v.rep = std::min(100, v.rep + 30);
    }

    bool healer(short tool) { return tool == GALACTIBOLT || tool == SPACE_MEDS || tool == STAR_SUPPLIES; }

    /* One tool. false: the voyage is over. */
    bool apply(ENetEvent &event, short tool, const ship &s)
    {
        ::peer &p = me(event);
        ::voyage_state &v = p.voyage;
        const mission &m = mission_of(v);
        const int dmg = SECTORS[v.sector].damage;
        v.note.clear();

        if (v.encounter >= 0)
        {
            const encounter &e = ENCOUNTERS[v.encounter];
            if (tool == e.tool && !slips(p, s, e.hurts)) { v.note = std::format("`2{}``", text_of(tool).done); v.encounter = -1; heal(v, tool); }
            else if (tool == e.tool) { v.note = std::format("`4{}``", text_of(tool).fail); hurt(v, e.hurts, dmg / 2); }
            else { v.note = "`4That didn't help at all!`` The situation gets worse."; hurt(v, e.hurts, dmg); if (healer(tool)) heal(v, tool); }
        }
        else if (tool == m.steps[v.step])
        {
            const tool_text &t = text_of(tool);
            if (slips(p, s, t.hurts)) { v.note = std::format("`4{}`` Try again.", t.fail); hurt(v, t.hurts, dmg / 2); }
            else
            {
                v.note = std::format("`2{}``", t.done);
                heal(v, tool);
                if (++v.step >= steps_of(m)) { succeed(event); return false; }
            }
        }
        else if (healer(tool))
        {
            heal(v, tool);
            v.note = std::format("`2{}``", text_of(tool).done);
        }
        else
        {
            v.note = std::format("`4The {} was no use here!``", id_to_item(tool).raw_name);
            hurt(v, text_of(m.steps[v.step]).hurts, dmg);
        }

        if (v.ship <= 1 || v.crew <= 1 || v.rep <= 1)
        {
            retreat(event, v.ship <= 1 ? "`4The hull is breached!`` You warp home." : v.crew <= 1 ? "`4The crew can't go on!`` You warp home." : "`4Star Command has lost all faith in you!`` You're ordered home.", false);
            return false;
        }
        /* Now and then, trouble on the way */
        if (v.encounter < 0 && RandomRange(0, 7) == 0) v.encounter = RandomRange(0, (int)std::size(ENCOUNTERS));
        return true;
    }

    void show_helm(ENetEvent &event, ::world &w, const ::pos &at)
    {
        ::peer &p = me(event);
        const ship s = survey(w);
        refuel(w, s);
        const u_char sec = sector_for(p, s);
        std::string d = std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wStar Voyage``|left|{}|\n"
            "add_spacer|small|\n"
            "add_textbox|Current region: `5{}``|left|\n"
            "add_smalltext|Ship Rating: `w{}``    Star Miles: `w{}``    Star Captain Skill: `w{}``|left|\n"
            "add_smalltext|Reactor: `w{}``/`w{}`` Star Fuel. A failed voyage or an Emergency Warp burns `w{}``.|left|\n",
            w.blocks[cord(at.x, at.y)].fg, SECTORS[sec].name, s.rating(), miles(p), skill(p), w.star_fuel, s.capacity(), SECTORS[sec].fuel);
        if (!s.complete()) d += "add_textbox|`4This ship can't fly:`` it needs a Helm, a Viewscreen and a Reactor.|left|\n";
        else if (w.star_fuel < SECTORS[sec].fuel) d += "add_textbox|`4Not enough Star Fuel in the Reactor`` to risk a voyage. Wrench the Reactor to add some.|left|\n";
        else d += "add_textbox|Make sure you have plenty of each Star Tool. Engage?|left|\nadd_button|launch|`wEngage!``|noflags|0|0|\n";
        d += std::format("embed_data|x|{}\nembed_data|y|{}\nadd_quick_exit|\nend_dialog|star_helm|Cancel||\n", (int)at.x, (int)at.y);
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    void show_viewscreen(ENetEvent &event, ::world &w, const ::pos &at)
    {
        ::peer &p = me(event);
        const ship s = survey(w);
        const u_char sec = sector_for(p, s);
        auto part = [](const char *what, int tier) {
            return std::format("add_smalltext|{}: {}|left|\n", what, tier >= 0 ? std::format("`w{}``", TIER_NAMES[tier]) : std::string{"`4missing``"});
        };
        auto station = [](const char *what, int tier) {
            return tier >= 0 ? std::format("add_smalltext|{}: `wMk.{}``|left|\n", what, tier == 0 ? "I" : tier == 1 ? "II" : "III") : std::string{};
        };
        std::string d = std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wStar Stats``|left|{}|\n"
            "add_spacer|small|\n"
            "add_smalltext|Star Captain Skill: `w{}``|left|\n"
            "add_smalltext|Star Miles: `w{}``|left|\n"
            "add_smalltext|Ship Rating: `w{}``|left|\n"
            "add_spacer|small|\n",
            w.blocks[cord(at.x, at.y)].fg, skill(p), miles(p), s.rating());
        d += part("Helm", s.helm) + part("Viewscreen", s.view) + part("Reactor", s.reactor);
        d += station("Tactical Console", s.tactical) + station("Science Station", s.science) + station("Life Support", s.life);
        d += std::format("add_spacer|small|\nadd_textbox|Current region: `5{}``|left|\n", SECTORS[sec].name);
        if (sec < GROWLACTUS)
        {
            const sector &next = SECTORS[sec + 1];
            d += std::format("add_smalltext|Next region: `5{}`` - needs a Ship Rating of `w{}`` and `w{}`` Star Miles.|left|\n", next.name, next.rating, next.miles);
        }
        d += "add_quick_exit|\nend_dialog|star_view|Close||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    void show_reactor(ENetEvent &event, ::world &w, const ::pos &at)
    {
        ::peer &p = me(event);
        const ship s = survey(w);
        refuel(w, s);
        std::string d = std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wReactor``|left|{}|\n"
            "add_spacer|small|\n"
            "add_textbox|Star Fuel: `w{}``/`w{}``|left|\n"
            "add_smalltext|The Reactor makes one Star Fuel every 10 minutes until it's full.|left|\n",
            w.blocks[cord(at.x, at.y)].fg, w.star_fuel, s.capacity());
        const long long have = carried(p, STAR_FUEL);
        const int room = std::max(0, s.capacity() - w.star_fuel);
        if (have > 0 && room > 0)
            d += std::format("add_text_input|fuel|Add Star Fuel (you have {}):|{}|5|\nadd_button|add|`wAdd Star Fuel``|noflags|0|0|\n", have, std::min<long long>(have, room));
        else if (room == 0) d += "add_smalltext|The Reactor is full.|left|\n";
        else d += "add_smalltext|You have no Star Fuel.|left|\n";
        d += std::format("embed_data|x|{}\nembed_data|y|{}\nadd_quick_exit|\nend_dialog|star_reactor|Close||\n", (int)at.x, (int)at.y);
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    std::optional<::pos> embedded_at(const ::hPipe &h)
    {
        const int x = atoi(h["x"].c_str()), y = atoi(h["y"].c_str());
        if (!in_world(x, y)) return std::nullopt;
        return ::pos{ x, y };
    }
}

bool is_starship_component(short id)
{
    return tier_in(HELMS, id) >= 0 || tier_in(VIEWSCREENS, id) >= 0 || tier_in(REACTORS, id) >= 0;
}

bool starship_wrench(ENetEvent &event, ::world &world, const ::pos &at)
{
    if (!in_world((int)at.x, (int)at.y)) return false;
    const short fg = world.blocks[cord(at.x, at.y)].fg;
    if (!is_starship_component(fg)) return false;
    ::peer &p = me(event);
    if (tier_in(VIEWSCREENS, fg) >= 0) { show_viewscreen(event, world, at); return true; }
    if (!tile_access(world, p, (int)at.x, (int)at.y)) { on::ConsoleMessage(event.peer, "`4This isn't your ship, Captain.``"); return true; }
    if (tier_in(REACTORS, fg) >= 0) { show_reactor(event, world, at); return true; }
    /* The Helm: back to the voyage in progress, or a new one */
    if (p.voyage.active && p.voyage.world == world.name) { show_voyage(event); return true; }
    show_helm(event, world, at);
    return true;
}

void star_helm_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer &p = me(event);
    if (hPipe["buttonClicked"] != "launch") return;
    ::world *w = world_of(p);
    const auto at = embedded_at(hPipe);
    if (!w || !at || tier_in(HELMS, w->blocks[cord(at->x, at->y)].fg) < 0) return;
    if (!tile_access(*w, p, (int)at->x, (int)at->y)) return;
    const ship s = survey(*w);
    refuel(*w, s);
    const u_char sec = sector_for(p, s);
    if (!s.complete() || w->star_fuel < SECTORS[sec].fuel) return show_helm(event, *w, *at);
    /* One captain at a time on a ship */
    bool busy = false;
    peers(w->name, PEER_SAME_WORLD, [&](ENetPeer &e) {
        const ::peer *o = static_cast<::peer*>(e.data);
        if (o && o != &p && o->voyage.active) busy = true;
    });
    if (busy) return on::ConsoleMessage(event.peer, "`4Someone else is already flying this ship.``");

    ::voyage_state v{};
    v.active = true;
    v.world = w->name;
    v.helm = *at;
    v.sector = sec;
    if (sec != GROWLACTUS)
    {
        std::vector<u_char> pool{};
        for (u_char k = 0; k < (u_char)std::size(MISSIONS); ++k)
            if (steps_of(MISSIONS[k]) <= SECTORS[sec].max_steps) pool.push_back(k);
        v.mission = pool[RandomRange(0, (int)pool.size())];
    }
    v.title = pick_name(mission_of(v).names);
    v.note = "`2Engaging hyperdrive!``";
    p.voyage = v;
    security_record(*event.peer, "STAR_VOYAGE", std::format("start sector={} mission={}", SECTORS[sec].name, v.title), false);
    show_voyage(event);
}

void star_voyage_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer &p = me(event);
    if (!p.voyage.active) return;
    ::world *w = world_of(p);
    if (!w || w->name != p.voyage.world || tier_in(HELMS, w->blocks[cord(p.voyage.helm.x, p.voyage.helm.y)].fg) < 0)
    {
        p.voyage = ::voyage_state{};
        return on::ConsoleMessage(event.peer, "`4Your ship's Helm is gone! The voyage is over.``");
    }
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "warp") return retreat(event, "`6You hit the Emergency Warp and flee home.``", true);
    if (clicked.starts_with("tool_"))
    {
        const short tool = (short)atoi(clicked.substr(5).c_str());
        if (std::ranges::find(TOOLS, tool) == std::end(TOOLS) || carried(p, tool) < 1) return show_voyage(event);
        modify_item_inventory(event, ::slot(tool, -1)); // @note a Star Tool is used up, whatever it did
        if (apply(event, tool, survey(*w))) show_voyage(event);
        return;
    }
    if (clicked.empty()) return; // @note the window was closed: the voyage waits at the Helm
    show_voyage(event);
}

void star_reactor_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer &p = me(event);
    if (hPipe["buttonClicked"] != "add") return;
    ::world *w = world_of(p);
    const auto at = embedded_at(hPipe);
    if (!w || !at || tier_in(REACTORS, w->blocks[cord(at->x, at->y)].fg) < 0 || !tile_access(*w, p, (int)at->x, (int)at->y)) return;
    const ship s = survey(*w);
    refuel(*w, s);
    const long long wanted = std::clamp<long long>(atoll(hPipe["fuel"].c_str()), 0, 100000);
    const int n = (int)std::min<long long>({ wanted, carried(p, STAR_FUEL), (long long)std::max(0, s.capacity() - w->star_fuel) });
    if (n <= 0) return show_reactor(event, *w, *at);
    modify_item_inventory(event, ::slot(STAR_FUEL, (short)-n));
    w->star_fuel += n;
    on::ConsoleMessage(event.peer, std::format("You loaded `w{}`` Star Fuel into the Reactor ({}/{}).", n, w->star_fuel, s.capacity()));
    show_reactor(event, *w, *at);
}

void abandon_voyage(::peer &p)
{
    p.voyage = ::voyage_state{};
}

void starship_blast_components(::world &world)
{
    /* Beside the main door, on its row: Helm, Viewscreen, Reactor (Imperial Mk.I) */
    for (std::size_t i = 0; i < world.blocks.size(); ++i)
    {
        if (id_to_item((u_short)world.blocks[i].fg).type != type::MAIN_DOOR) continue;
        const int x = (int)(i % 100), y = (int)(i / 100);
        const short parts[] = { HELMS[0], VIEWSCREENS[0], REACTORS[0] };
        int placed = 0;
        for (int dx = 2; dx < 98 && placed < 3; ++dx)
            for (int side : { 1, -1 })
            {
                const int tx = x + dx * side;
                if (placed >= 3 || !in_world(tx, y) || world.blocks[cord(tx, y)].fg != 0) continue;
                world.blocks[cord(tx, y)].fg = parts[placed++];
            }
        return;
    }
}
