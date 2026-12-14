#include "pch.hpp"
#include "tools/security.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "onVariant/SetClothing.hpp"
#include "achievements.hpp"
#include "vending.hpp" // @note inventory_room()

#include "action/carnival.hpp"
#include "legendary.hpp"

namespace
{
    enum class lq : u_char { DELIVER, GEMS, SMASH, SMASH_RARITY, PLANT_RARITY, TOKENS, XP, PROVIDERS, FRUIT_RARITY,
                             PVP, SURGERY, VILLAINS, GEIGER, FISH, STAR_VOYAGE };

    struct step
    {
        lq kind;
        long long amount;
        std::array<short, 9> items{}; // @note DELIVER: any of these (0 = end)
    };

    struct quest
    {
        const char *name;
        short reward;        // @note 0 = the Legendary Title
        const char *reward_name;
        std::array<step, 20> steps;
    };

    constexpr short ORB = 1794; // @note Legendary Orb

    constexpr step D(long long n, short a, short b = 0) { return { lq::DELIVER, n, { a, b } }; }

    /* Growtopia wiki "Legendary Quest": every step of the nine quests */
    const quest QUESTS[] = {
        { "Quest For Honor", 0, "the Legendary Title", {
            D(2000, 442), step{ lq::PVP, 100 }, step{ lq::SMASH, 5000 }, D(600, 1422), step{ lq::PLANT_RARITY, 50000 },
            step{ lq::TOKENS, 50 }, D(3, 1462), step{ lq::XP, 10000 }, D(1000, 784), step{ lq::GEMS, 100000 },
            step{ lq::SMASH_RARITY, 100000 }, step{ lq::SURGERY, 100 }, step{ lq::PROVIDERS, 1000 }, D(3, 1458), step{ lq::FRUIT_RARITY, 100000 },
            D(1, 1614, 12188), D(3, 1680), D(10, 1672), D(3, 1280), D(1, ORB) } },
        { "Quest For Fire", 1782, "the Dragon of Legend", {
            D(2000, 4), step{ lq::PVP, 100 }, step{ lq::SMASH, 5000 }, D(600, 598), step{ lq::PLANT_RARITY, 50000 },
            step{ lq::TOKENS, 50 }, D(10, 900), step{ lq::XP, 10000 }, D(1000, 1114), step{ lq::GEMS, 100000 },
            step{ lq::SMASH_RARITY, 100000 }, step{ lq::SURGERY, 100 }, step{ lq::PROVIDERS, 1000 }, D(3, 1576), step{ lq::FRUIT_RARITY, 100000 },
            step{ lq::DELIVER, 1, { 394, 6014, 8034, 9298, 10574, 11592, 13052, 14184, 15076 } }, D(1, 15520), D(1000, 1128), D(3, 1206), D(1, ORB) } },
        { "Quest Of Steel", 1780, "the Legendbot-009", {
            D(2000, 914), step{ lq::PVP, 100 }, step{ lq::SMASH, 5000 }, D(600, 254), step{ lq::PLANT_RARITY, 50000 },
            step{ lq::TOKENS, 50 }, D(3, 1274), step{ lq::XP, 10000 }, D(1000, 324), step{ lq::GEMS, 100000 },
            step{ lq::SMASH_RARITY, 100000 }, step{ lq::SURGERY, 100 }, step{ lq::PROVIDERS, 1000 }, D(3, 1250), step{ lq::FRUIT_RARITY, 100000 },
            D(1, 1602, 11012), D(5, 1354), D(5, 1396), D(2, 8284), D(1, ORB) } },
        { "Quest Of The Heavens", 1784, "the Legendary Wings", {
            D(1000, 728), step{ lq::PVP, 100 }, step{ lq::SMASH, 5000 }, D(600, 156), step{ lq::PLANT_RARITY, 50000 },
            step{ lq::TOKENS, 50 }, D(3, 1550), step{ lq::XP, 10000 }, D(800, 678), step{ lq::GEMS, 100000 },
            step{ lq::SMASH_RARITY, 100000 }, step{ lq::SURGERY, 100 }, step{ lq::PROVIDERS, 1000 }, D(20, 1672), step{ lq::FRUIT_RARITY, 100000 },
            D(3, 1460), D(100, 818), D(1, 1674, 9758), D(50, 1574), D(1, ORB) } },
        { "Quest For The Blade", 2592, "the Legendary Katana", {
            D(1000, 684), step{ lq::PVP, 100 }, step{ lq::SMASH, 5000 }, D(600, 604), step{ lq::PLANT_RARITY, 50000 },
            step{ lq::TOKENS, 50 }, D(3, 2386), step{ lq::XP, 10000 }, D(800, 690), step{ lq::GEMS, 100000 },
            step{ lq::SMASH_RARITY, 100000 }, step{ lq::VILLAINS, 100 }, step{ lq::GEIGER, 100 }, D(20, 810), step{ lq::FRUIT_RARITY, 100000 },
            D(1, 2002), D(10, 2456), D(20, 2572), D(20, 2266), D(1, ORB) } },
        { "Quest For Candour", 6026, "the Whip of Truth", {
            D(2000, 1050), step{ lq::PVP, 100 }, step{ lq::SMASH, 10000 }, D(1000, 6080), step{ lq::PLANT_RARITY, 100000 },
            step{ lq::TOKENS, 50 }, D(10, 4880), step{ lq::XP, 20000 }, D(5, 5202), step{ lq::GEMS, 140000 },
            step{ lq::SMASH_RARITY, 200000 }, step{ lq::VILLAINS, 100 }, step{ lq::FISH, 20 }, D(3, 5276), step{ lq::FRUIT_RARITY, 200000 },
            D(5, 6028), D(3, 5650), step{ lq::DELIVER, 1, { 6094, 7334, 7968 } }, D(3, 5078), D(1, ORB) } },
        { "Quest For The Sky", 7734, "the Legendary Dragon Knight's Wings", {
            D(2000, 5042), step{ lq::PVP, 100 }, step{ lq::SMASH, 10000 }, D(1000, 1736), step{ lq::PLANT_RARITY, 100000 },
            step{ lq::TOKENS, 50 }, D(10, 2982), step{ lq::XP, 20000 }, D(800, 1936), step{ lq::GEMS, 140000 },
            step{ lq::SMASH_RARITY, 200000 }, step{ lq::SURGERY, 100 }, step{ lq::FISH, 10 }, D(10, 1824), step{ lq::FRUIT_RARITY, 200000 },
            D(1, 4302, 13566), D(5, 7762), D(1, 5754), D(10, 7728), D(1, ORB) } },
        { "Quest Of The Owl", 11142, "the Legendary Owl", {
            D(2000, 8206), step{ lq::PVP, 100 }, step{ lq::SMASH, 10000 }, D(50, 10160), step{ lq::PLANT_RARITY, 100000 },
            step{ lq::TOKENS, 50 }, D(50, 11152), step{ lq::XP, 20000 }, D(10, 10130), step{ lq::GEMS, 100000 },
            step{ lq::SMASH_RARITY, 200000 }, step{ lq::VILLAINS, 100 }, step{ lq::FISH, 10 }, D(1, 10634, 14598), step{ lq::FRUIT_RARITY, 200000 },
            D(2, 7416), D(3, 11050), D(1, 10724), D(1, 10576), D(1, ORB) } },
        { "Quest Of The Mech", 11140, "the Legendary Destroyer", {
            D(2000, 9390), step{ lq::PVP, 100 }, step{ lq::SMASH, 10000 }, D(150, 10214), step{ lq::PLANT_RARITY, 100000 },
            step{ lq::TOKENS, 50 }, D(15, 8952), step{ lq::XP, 20000 }, D(10, 10332), step{ lq::GEMS, 100000 },
            step{ lq::SMASH_RARITY, 200000 }, step{ lq::STAR_VOYAGE, 100 }, step{ lq::PROVIDERS, 1000 }, D(3, 2952), step{ lq::FRUIT_RARITY, 200000 },
            D(10, 11076), D(5, 9376), D(1, 11008), D(1, 10806), D(1, ORB) } },
    };
    constexpr int QUEST_COUNT = (int)std::size(QUESTS);
    constexpr int MIN_LEVEL = 40;

    std::string thousands(long long n)
    {
        std::string s = std::to_string(n), out{};
        for (int i = 0; i < (int)s.size(); ++i)
        {
            if (i && (s.size() - i) % 3 == 0) out += ',';
            out += s[i];
        }
        return out;
    }

    std::string items_text(const step &s)
    {
        std::string out{};
        int n = 0;
        for (short id : s.items) if (id) ++n;
        for (int i = 0; i < n; ++i)
            out += std::format("{}`w{}``", i == 0 ? "" : i + 1 == n ? " or " : ", ", id_to_item(s.items[i]).raw_name);
        return out;
    }

    std::string step_text(const step &s)
    {
        switch (s.kind)
        {
            case lq::DELIVER:      return std::format("Deliver {} {}.", thousands(s.amount), items_text(s));
            case lq::GEMS:         return std::format("Deliver {} `wGems``.", thousands(s.amount));
            case lq::SMASH:        return std::format("Break {} blocks.", thousands(s.amount));
            case lq::SMASH_RARITY: return std::format("Break {} rarity worth of blocks.", thousands(s.amount));
            case lq::PLANT_RARITY: return std::format("Plant seeds that add up to {} rarity.", thousands(s.amount));
            case lq::TOKENS:       return std::format("Earn {} `wGrowtokens``.", thousands(s.amount));
            case lq::XP:           return std::format("Earn {} XP.", thousands(s.amount));
            case lq::PROVIDERS:    return std::format("Collect from {} providers.", thousands(s.amount));
            case lq::FRUIT_RARITY: return std::format("Collect {} rarity worth of fruit from trees.", thousands(s.amount));
            case lq::PVP:          return std::format("Kill {} players in PvP with a Game Generator.", thousands(s.amount));
            case lq::SURGERY:      return std::format("Complete {} successful surgeries.", thousands(s.amount));
            case lq::VILLAINS:     return std::format("Defeat {} villains.", thousands(s.amount));
            case lq::GEIGER:       return std::format("Find {} radioactive items with a Geiger Counter.", thousands(s.amount));
            case lq::FISH:         return std::format("Train {} fishes.", thousands(s.amount));
            case lq::STAR_VOYAGE:  return std::format("Complete {} Star Voyages.", thousands(s.amount));
        }
        return {};
    }

    /* Steps with no game on this server yet: the wizard lets them through */
    bool waived(lq) { return false; } // @note every step has its game now: PvP (game_generator.cpp), Star Voyages (startopia.cpp)

    const quest *running(const ::peer &p)
    {
        return p.profile.legend_quest >= 1 && p.profile.legend_quest <= QUEST_COUNT ? &QUESTS[p.profile.legend_quest - 1] : nullptr;
    }

    bool wizard_here(::world &world, const ::pos &at)
    {
        return in_world((int)at.x, (int)at.y) && world.blocks[cord(at.x, at.y)].fg == LEGENDARY_WIZARD;
    }

    std::string head(int x, int y)
    {
        return std::format("set_default_color|`o\nadd_label_with_icon|big|`wLegendary Wizard``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", LEGENDARY_WIZARD, x, y);
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
        on::ConsoleMessage(event.peer, text);
    }

    /* The step just finished: the next one (let through if it needs a game we lack), or the end */
    void advance(ENetPeer &peer, ::peer &p)
    {
        const quest *q = running(p);
        if (!q) return;
        ++p.profile.legend_step;
        p.profile.legend_progress = 0;
        legend_milestone(peer, p.profile.legend_step);
        while (p.profile.legend_step < 20 && waived(q->steps[p.profile.legend_step].kind))
        {
            on::ConsoleMessage(&peer, std::format("`9Legendary Wizard``: \"{}\" - that one is beyond this land; I'll let it pass.", step_text(q->steps[p.profile.legend_step])));
            ++p.profile.legend_step;
            legend_milestone(peer, p.profile.legend_step);
        }
        if (p.profile.legend_step < 20)
            on::ConsoleMessage(&peer, std::format("`9Legendary Wizard``: Well done! Step {} of 20: {}", p.profile.legend_step + 1, step_text(q->steps[p.profile.legend_step])));
        p.persist();
    }

    void finish(ENetEvent &event, ::world &world, const ::pos &at)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const quest *q = running(*p);
        if (!q) return;
        if (q->reward != 0)
        {
            const bool new_slot = std::ranges::find(p->slots, q->reward, &::slot::id) == p->slots.end();
            if (inventory_room(*p, q->reward) < 1 || (new_slot && (int)p->slots.size() >= p->slot_size))
                return backpack_full(event, q->reward, "Make room for your legendary item, then talk to the wizard again.");
            modify_item_inventory(event, ::slot(q->reward, 1));
        }
        else
        {
            p->profile.legend_title = true;
            on::SetClothing(*event.peer); // @note the title shows at once
        }
        security_record(*event.peer, "LEGENDARY_QUEST", std::format("quest={} reward={}", q->name, q->reward), false);
        p->profile.legend_quest = 0;
        p->profile.legend_step = 0;
        p->profile.legend_progress = 0;
        legend_milestone(*event.peer, 20);

        /* The wizard disappears (Growtopia) */
        ::block &b = world.blocks[cord(at.x, at.y)];
        b.fg = 0;
        send_tile_update(event, ::gamePacket{ .id = 0, .punch = at }, b, world);
        p->persist();
        say(event, std::format("`9You are LEGENDARY!`` The wizard gives you {} and vanishes in a puff of smoke!", q->reward_name));
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &other) {
            if (&other != event.peer) on::ConsoleMessage(&other, std::format("`9{}`` completed the `w{}`` and became LEGENDARY!", p->growid, q->name));
        });
    }

    void show_choice(ENetEvent &event, int x, int y)
    {
        std::string d = head(x, y) +
            "add_textbox|Greetings, traveler! I am the Legendary Wizard. Embark on a Legendary Quest and, when it is done, a legendary item will be yours. Only one quest at a time - choose wisely!|left|\n"
            "add_spacer|small|\n";
        for (int i = 0; i < QUEST_COUNT; ++i)
            d += std::format("add_button|quest_{}|`w{}`` - {}|noflags|0|0|\n", i, QUESTS[i].name, QUESTS[i].reward_name);
        d += "add_quick_exit|\nend_dialog|legendary_wizard|Goodbye||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    void show_step(ENetEvent &event, int x, int y)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const quest *q = running(*p);
        const step &s = q->steps[p->profile.legend_step];
        std::string d = head(x, y) + std::format("add_textbox|`w{}``: step `w{}`` of `w20``.|left|\nadd_spacer|small|\nadd_textbox|{}|left|\n",
            q->name, p->profile.legend_step + 1, step_text(s));
        if (s.kind == lq::DELIVER)
        {
            long long have = 0;
            for (short id : s.items) if (id) if (auto it = std::ranges::find(p->slots, id, &::slot::id); it != p->slots.end()) have += it->count;
            d += std::format("add_smalltext|Delivered: `w{}``/`w{}``. You carry `w{}``.|left|\n", thousands(p->profile.legend_progress), thousands(s.amount), thousands(have));
            if (have > 0) d += "add_button|deliver|`wDeliver``|noflags|0|0|\n";
        }
        else if (s.kind == lq::GEMS)
        {
            d += std::format("add_smalltext|Delivered: `w{}``/`w{}`` Gems. You have `w{}``.|left|\n", thousands(p->profile.legend_progress), thousands(s.amount), thousands(std::max(0, p->gems)));
            if (p->gems > 0) d += "add_button|deliver|`wDeliver Gems``|noflags|0|0|\n";
        }
        else d += std::format("add_smalltext|Progress: `w{}``/`w{}``|left|\n", thousands(std::min(p->profile.legend_progress, s.amount)), thousands(s.amount));
        d += "add_spacer|small|\nadd_button|give_up|`4Give up this quest``|noflags|0|0|\nadd_quick_exit|\nend_dialog|legendary_wizard|Goodbye||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }
}

void legend_track(ENetPeer &peer, legend_act what, long long amount)
{
    ring_track(peer, what, amount); // @note the Ringmaster's Quest For The Ring counts the same deeds (action/carnival.cpp)
    if (what == legend_act::CARNIVAL_WIN || what == legend_act::FISH_LB) return; // @note Ringmaster tasks only
    ::peer *p = static_cast<::peer*>(peer.data);
    const quest *q = p ? running(*p) : nullptr;
    if (!q || amount <= 0 || p->profile.legend_step >= 20) return;
    const step &s = q->steps[p->profile.legend_step];
    const lq want = what == legend_act::SMASH ? lq::SMASH : what == legend_act::SMASH_RARITY ? lq::SMASH_RARITY :
                    what == legend_act::PLANT_RARITY ? lq::PLANT_RARITY : what == legend_act::TOKENS ? lq::TOKENS :
                    what == legend_act::XP ? lq::XP : what == legend_act::PROVIDERS ? lq::PROVIDERS :
                    what == legend_act::SURGERY ? lq::SURGERY : what == legend_act::GEIGER ? lq::GEIGER :
                    what == legend_act::VILLAIN ? lq::VILLAINS : what == legend_act::FISH_TRAINED ? lq::FISH :
                    what == legend_act::PVP_KILL ? lq::PVP : what == legend_act::STAR_VOYAGE ? lq::STAR_VOYAGE : lq::FRUIT_RARITY;
    if (s.kind != want) return;
    p->profile.legend_progress = std::min(p->profile.legend_progress + amount, s.amount);
    if (p->profile.legend_progress >= s.amount) advance(peer, *p);
}

void show_legendary_wizard(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!wizard_here(world, at)) return;
    if (world.owner != p->user_id && p->role < MODERATOR)
        return say(event, "`9Legendary Wizard``: I only speak to the owner of this world.");
    if (p->level.front() < MIN_LEVEL)
        return say(event, std::format("`9Legendary Wizard``: Come back when you are Level {}, young one. Legends aren't made overnight!", MIN_LEVEL));

    const quest *q = running(*p);
    if (!q) return show_choice(event, (int)at.x, (int)at.y);
    while (p->profile.legend_step < 20 && waived(q->steps[p->profile.legend_step].kind)) advance(*event.peer, *p);
    if (p->profile.legend_step >= 20) return finish(event, world, at);
    show_step(event, (int)at.x, (int)at.y);
}

void legendary_wizard_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;
    const ::pos at{ (float)atoi(hPipe["tilex"].c_str()), (float)atoi(hPipe["tiley"].c_str()) };
    if (!wizard_here(*world, at) || (world->owner != p->user_id && p->role < MODERATOR) || p->level.front() < MIN_LEVEL) return;
    const std::string clicked = hPipe["buttonClicked"];

    if (clicked.starts_with("quest_") && !running(*p))
    {
        const int i = atoi(clicked.substr(6).c_str());
        if (i < 0 || i >= QUEST_COUNT) return;
        std::string d = head((int)at.x, (int)at.y) + std::format(
            "add_textbox|`w{}``: the reward is {}. Twenty steps stand between you and legend - the first one is: {}|left|\n"
            "add_textbox|Are you sure? You can only be on one quest at a time.|left|\n"
            "embed_data|quest|{}\n"
            "add_button|start|`2Begin the quest!``|noflags|0|0|\nadd_quick_exit|\nend_dialog|legendary_wizard|Not yet||\n",
            QUESTS[i].name, QUESTS[i].reward_name, step_text(QUESTS[i].steps[0]), i);
        send_varlist(event.peer, { "OnDialogRequest", d });
        return;
    }
    if (clicked == "start" && !running(*p))
    {
        const int i = atoi(hPipe["quest"].c_str());
        if (i < 0 || i >= QUEST_COUNT) return;
        p->profile.legend_quest = (u_char)(i + 1);
        p->profile.legend_step = 0;
        p->profile.legend_progress = 0;
        p->persist();
        say(event, std::format("`9Legendary Wizard``: So it begins! `w{}``, step 1 of 20: {}", QUESTS[i].name, step_text(QUESTS[i].steps[0])));
        return;
    }

    const quest *q = running(*p);
    if (!q) return;
    if (clicked == "give_up")
    {
        std::string d = head((int)at.x, (int)at.y) +
            "add_textbox|Give up the quest? Everything delivered so far is lost.|left|\n"
            "add_button|give_up_yes|`4Yes, give up``|noflags|0|0|\nadd_quick_exit|\nend_dialog|legendary_wizard|No||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
        return;
    }
    if (clicked == "give_up_yes")
    {
        p->profile.legend_quest = 0;
        p->profile.legend_step = 0;
        p->profile.legend_progress = 0;
        p->persist();
        say(event, "`9Legendary Wizard``: Perhaps legend is not your destiny... yet.");
        return;
    }
    if (clicked == "deliver" && p->profile.legend_step < 20)
    {
        const step &s = q->steps[p->profile.legend_step];
        const long long need = s.amount - p->profile.legend_progress;
        if (need <= 0) return;
        if (s.kind == lq::GEMS)
        {
            const long long give = std::min<long long>(need, std::max(0, p->gems));
            if (give <= 0) return;
            p->gems -= (int)give;
            on::SetBux(event);
            p->profile.legend_progress += give;
        }
        else if (s.kind == lq::DELIVER)
        {
            long long given = 0;
            for (short id : s.items)
            {
                if (!id || given >= need) continue;
                auto it = std::ranges::find(p->slots, id, &::slot::id);
                if (it == p->slots.end()) continue;
                const short take = (short)std::min<long long>(it->count, need - given);
                modify_item_inventory(event, ::slot(id, (short)-take));
                given += take;
            }
            if (given <= 0) return;
            p->profile.legend_progress += given;
        }
        else return;
        if (p->profile.legend_progress >= s.amount)
        {
            advance(*event.peer, *p);
            if (p->profile.legend_step >= 20) return finish(event, *world, at);
        }
        else p->persist();
        show_step(event, (int)at.x, (int)at.y);
    }
}

/* ------------------------------ LEGENDARYMOUNTAIN ------------------------------ */

void generate_legendary_mountain(::world &world)
{
    constexpr short DIRT = 2, BEDROCK = 8, ROCK = 10, CAVE_BG = 14, SPIKES = 162, PLATFORM = 1324, CLOUDS = 728, MAIN_DOOR = 6;
    std::vector<::block> blocks(6000, ::block{0, 0});
    auto at = [&](int x, int y) -> ::block & { return blocks[cord(x, y)]; };
    for (int y = 52; y < 60; ++y)
        for (int x = 0; x < 100; ++x) { at(x, y).bg = CAVE_BG; at(x, y).fg = y == 59 ? BEDROCK : DIRT; }
    /* The foot of the mountain: the Main Door on bedrock, then death spikes all the way under the climb */
    at(4, 51).fg = MAIN_DOOR;
    at(4, 52).fg = BEDROCK;
    for (int x = 10; x < 100; ++x) at(x, 51).fg = SPIKES;
    /* The climb: two-tile rock ledges, three tiles across and two up each, to the summit */
    int x = 7, y = 49;
    for (int k = 0; k < 20; ++k)
    {
        at(x, y).fg = PLATFORM; at(x + 1, y).fg = PLATFORM;
        if (k % 5 == 4) for (int r = y + 1; r < 51; ++r) at(x + 1, r).fg = ROCK; // @note a rock pillar now and then
        x += 3; y -= 2;
    }
    /* The summit: a rock ridge with the Great Legendary Orb on it, clouds around */
    for (int sx = x - 1; sx <= std::min(99, x + 12); ++sx) at(sx, y + 1).fg = ROCK;
    at(std::min(99, x + 6), y).fg = GREAT_LEGENDARY_ORB;
    for (const auto &[cx, cy] : std::initializer_list<std::pair<int, int>>{ {20, 20}, {21, 20}, {22, 20}, {40, 14}, {41, 14}, {88, 18}, {89, 18}, {90, 18}, {12, 30}, {13, 30} })
        if (at(cx, cy).fg == 0) at(cx, cy).fg = CLOUDS;
    world.blocks = std::move(blocks);
    world.doors.clear();
    world.doors.emplace_back(::door("EXIT", "", "", ::pos(4, 51)));
    world.trees.clear();
    world.objects.clear();
}

std::string legendary_mountain_refusal(const ::world &world, const ::peer &p)
{
    if (world.name != LEGENDARY_MOUNTAIN || p.role >= MODERATOR || p.profile.legend_quest != 0) return {};
    return "`4Only those on a Legendary Quest may climb the Legendary Mountain.``";
}

void legendary_orb_touch(ENetEvent &event, ::world &world)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (world.name != LEGENDARY_MOUNTAIN) return;
    const int tx = (int)std::floor((p->pos.x + 16.0f) / 32.0f), ty = (int)std::floor((p->pos.y + 16.0f) / 32.0f);
    if (!in_world(tx, ty) || world.blocks[cord(tx, ty)].fg != GREAT_LEGENDARY_ORB) return;
    if (std::ranges::find(p->slots, LEGENDARY_ORB, &::slot::id) != p->slots.end()) return; // @note one at a time (Growtopia)
    if (inventory_room(*p, LEGENDARY_ORB) < 1 || (int)p->slots.size() >= p->slot_size)
        return backpack_full(event, LEGENDARY_ORB, "Make room for the Legendary Orb.", 5000);
    modify_item_inventory(event, ::slot(LEGENDARY_ORB, 1));
    p->persist();
    /* The same burst as a level up (Growtopia) */
    const CL_Vec2f centre{ p->pos.x + 16.0f, p->pos.y + 16.0f };
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) { send_varlist(&e, { "OnParticleEffect", 46u, centre, 0.0f, 0.0f }); });
    say(event, "`9You found a Legendary Orb!`` Take it to the Legendary Wizard.");
    security_record(*event.peer, "LEGENDARY_ORB", "touched the Great Legendary Orb", false);
}
