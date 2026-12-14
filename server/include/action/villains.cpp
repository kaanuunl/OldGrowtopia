#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/Spawn.hpp"
#include "onVariant/SetBux.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "action/dialog_return/legendary.hpp"
#include "action/carnival.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "villains.hpp"

#include <map>

namespace
{
    constexpr short CRIME_WAVE = 2382, HENCHMAN = 2380;
    constexpr int LIFE = 8, STAY_SECONDS = 24 * 3600, CARDS = 5;

    enum class element : u_char { NONE, FIRE, ICE, MUSCLE, LIGHTNING };
    enum card : short
    {
        HEAT_VISION = 2292, INCINERATE = 2294, FLAME_ON = 2296, LIQUIFY = 2298, OVERHEAT = 2300, DEATH_RAY = 2304,
        ICE_SHARDS = 2308, FROST_BREATH = 2310, ICE_BARRIER = 2312, PUDDLE = 2314, FROZEN_MIRROR = 2316, BAN_HAMMER = 2318,
        SUPER_STRENGTH = 2320, SUPER_SPEED = 2322, ENRAGE = 2324, CRUSH = 2326, REGENERATION = 2328, G_VIRUS = 2330,
        SHOCKING_FIST = 2332, THUNDERSTORM = 2334, OVERCHARGE = 2336, MEGAWATT_PULSE = 2338, RESUSCITATE = 2340, DUCT_TAPE = 2342,
    };
    constexpr short ALL_CARDS[] = { HEAT_VISION, INCINERATE, FLAME_ON, LIQUIFY, OVERHEAT, DEATH_RAY, ICE_SHARDS, FROST_BREATH, ICE_BARRIER, PUDDLE,
        FROZEN_MIRROR, BAN_HAMMER, SUPER_STRENGTH, SUPER_SPEED, ENRAGE, CRUSH, REGENERATION, G_VIRUS, SHOCKING_FIST, THUNDERSTORM, OVERCHARGE,
        MEGAWATT_PULSE, RESUSCITATE, DUCT_TAPE };

    element element_of(short c)
    {
        if (c >= 2292 && c <= 2304) return element::FIRE;
        if (c >= 2308 && c <= 2318) return element::ICE;
        if ((c >= 2320 && c <= 2330) || c == DUCT_TAPE) return element::MUSCLE;
        if (c >= 2332 && c <= 2340) return element::LIGHTNING;
        return element::NONE;
    }
    /* Ice beats Fire, Fire beats Muscle, Muscle beats Lightning, Lightning beats Ice */
    bool counters(element a, element b)
    {
        return (a == element::ICE && b == element::FIRE) || (a == element::FIRE && b == element::MUSCLE) ||
               (a == element::MUSCLE && b == element::LIGHTNING) || (a == element::LIGHTNING && b == element::ICE);
    }
    int recharge_of(short c) { return c == SUPER_SPEED || c == MEGAWATT_PULSE ? 2 : 1; }

    struct villain_kind { const char *name; short portrait; short hand[5]; bool super; short exclusive; short rare_card; bool geiger_only{}; };
    constexpr villain_kind KINDS[] = {
        { "The Firebug",      2344, { FLAME_ON, INCINERATE, OVERHEAT, LIQUIFY, HEAT_VISION }, false, 6816, 0 },
        { "Jimmy Snow",       2346, { ICE_SHARDS, ICE_BARRIER, PUDDLE, FROST_BREATH, FROZEN_MIRROR }, false, 6814, 0 },
        { "Big Bertha",       2348, { SUPER_STRENGTH, CRUSH, ENRAGE, SUPER_SPEED, REGENERATION }, false, 0, 0 },
        { "Shockinator",      2350, { SHOCKING_FIST, THUNDERSTORM, OVERCHARGE, MEGAWATT_PULSE, RESUSCITATE }, false, 0, 0 },
        { "Generic Thug #17", 2352, { SUPER_STRENGTH, SUPER_STRENGTH, ENRAGE, PUDDLE, FROZEN_MIRROR }, false, 0, 0 },
        { "Kat 5",            2354, { THUNDERSTORM, MEGAWATT_PULSE, ICE_BARRIER, ICE_SHARDS, FROST_BREATH }, false, 0, 0 },
        { "Professor Pummel", 2356, { INCINERATE, LIQUIFY, SUPER_SPEED, REGENERATION, ENRAGE }, false, 0, 0 },
        { "Dragon Hand",      2358, { INCINERATE, INCINERATE, MEGAWATT_PULSE, MEGAWATT_PULSE, OVERCHARGE }, false, 6816, 0 },
        { "Dr. Destructo",    2360, { DEATH_RAY, OVERHEAT, FROZEN_MIRROR, ENRAGE, MEGAWATT_PULSE }, true, 5484, DEATH_RAY },
        { "Z. Everett Koop",  2364, { G_VIRUS, G_VIRUS, ICE_SHARDS, ICE_BARRIER, SHOCKING_FIST }, true, 0, G_VIRUS },
        { "Almighty Seth",    2366, { DUCT_TAPE, INCINERATE, FLAME_ON, FROST_BREATH, THUNDERSTORM }, true, 5484, DUCT_TAPE },
        { "Devil Ham",        2368, { BAN_HAMMER, INCINERATE, FROZEN_MIRROR, CRUSH, RESUSCITATE }, true, 15122, BAN_HAMMER },
        /* Geiger Day: found with a Geiger Counter in place of its prize, never from a Crime Wave (wiki "Geiger Day") */
        { "H.R. Geiger",      4694, { G_VIRUS, MEGAWATT_PULSE, ICE_BARRIER, INCINERATE, REGENERATION }, true, 0, 0, true },
    };
    constexpr int HR_GEIGER = (int)std::size(KINDS) - 1;
    /* H.R. Geiger's prizes (wiki "Geiger Day"): the Xenoid set, his portrait, the Alien Egg card */
    constexpr short HR_GEIGER_PRIZES[] = { 4686, 4684, 4690, 4692, 4688, 4694, 4696 };
    /* "Rewards" of Guide:Villains (with the villain's own portrait and its exclusives added when one wins) */
    struct prize { short id; short count; };
    constexpr prize REWARDS[] = {
        { HEAT_VISION, 1 }, { ICE_SHARDS, 1 }, { SUPER_STRENGTH, 1 }, { SHOCKING_FIST, 1 }, { 2142, 1 }, { 2144, 1 }, { 2370, 1 },
        { 3542, 1 }, { 10028, 1 }, { 10030, 1 }, { 10032, 1 }, { 3182, 1 }, { 8258, 10 }, { 112, 100 }, { 112, 500 }, { 7138, 1 },
        { 12466, 1 }, { 12470, 1 }, { 12468, 1 }, { 12506, 1 }, { 8260, 3 }, { 3818, 1 }, { 13784, 1 }, { 8960, 1 },
    };

    struct villain { int netid; int kind; ::pos at; long long until; int fighter{}; };
    std::map<std::string, std::vector<villain>> villains{};

    struct side
    {
        int life{LIFE};
        std::vector<short> hand{};
        short last{}, liquified{};
        std::map<short, int> resting{};     // @note card -> turns until it can be played again
        int burn{}, puddle{}, storm{}, resus{}, regen{}, zombies{}, warnings{}, enrage{};
        bool frozen{}, barrier{}, overheat{}, overcharge{}, see_next{}, block1{};
    };
    struct fight { int uid{}; std::string world{}; int netid{}; side me{}, foe{}; short foe_next{}; std::string log{}; int turn{}; };
    std::map<int, fight> fights{}; // @note by the player's user id

    long long now_s() { return (long long)std::time(nullptr); }
    std::string card_name(short c) { return id_to_item(c).raw_name.substr(id_to_item(c).raw_name.find(" - ") == std::string::npos ? 0 : id_to_item(c).raw_name.find(" - ") + 3); }

    int have(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : std::max<int>(0, it->count);
    }

    villain *find(const std::string &world, int netid)
    {
        auto &list = villains[world];
        auto it = std::ranges::find(list, netid, &villain::netid);
        return it == list.end() ? nullptr : &*it;
    }

    void remove_villain(const std::string &world, int netid)
    {
        auto &list = villains[world];
        std::erase_if(list, [&](const villain &v) { return v.netid == netid; });
        peers(world, PEER_SAME_WORLD, [&](ENetPeer &e) { send_varlist(&e, { "OnRemove", std::format("netID|{}\n", netid), std::format("pId|{}\n", 900000 + netid) }); });
    }

    void spawn_for(ENetPeer &peer, const villain &v)
    {
        on::Spawn(peer, v.netid, 900000 + v.netid, v.at, std::format("`4{}``", KINDS[v.kind].name), "us", false, false, false, "", false);
    }

    /* Cards this side may play this turn */
    std::vector<short> playable(const side &s)
    {
        std::vector<short> out{};
        for (short c : s.hand)
        {
            if (c == s.liquified || c == s.last || s.resting.contains(c)) continue;
            if (s.frozen && element_of(c) != element::FIRE) continue;
            if (std::ranges::find(out, c) == out.end()) out.push_back(c);
        }
        if (out.empty()) for (short c : s.hand) if (c != s.liquified && std::ranges::find(out, c) == out.end()) out.push_back(c); // @note never stuck
        return out;
    }

    /* `hit` from `from` (playing `card`) to `to` */
    void hit(side &from, side &to, int n, short card, std::string &log, const std::string &who_to)
    {
        const element e = element_of(card);
        if (from.enrage > 0) { n += from.enrage; from.enrage = 0; }
        if (e == element::FIRE && from.overheat) n += 1;
        if (e == element::LIGHTNING && from.overcharge) n += 1;
        if (to.barrier && e != element::LIGHTNING) { to.barrier = false; log += std::format(" {}'s Ice Barrier blocks it!", who_to); return; }
        if (to.block1) { n -= 1; to.block1 = false; }
        while (n > 0 && to.zombies > 0) { --to.zombies; --n; log += " A zombie takes the hit!"; }
        if (n <= 0) return;
        to.life -= n;
        log += std::format(" {} takes `w{}`` damage.", who_to, n);
        if (to.burn > 0) { from.life -= 1; log += " The flames burn back for 1!"; }
        if (e == element::MUSCLE) { to.overcharge = false; if (from.storm > 0) { from.storm = 0; log += " The storm ends."; } }
    }

    /* `card` played by `self` against `other` (who played `theirs`) */
    void play(side &self, side &other, short card, short theirs, std::string &log, const std::string &me, const std::string &them)
    {
        switch (card)
        {
            case INCINERATE: hit(self, other, element_of(theirs) == element::MUSCLE ? 2 : 1, card, log, them); break;
            case FLAME_ON: self.life = std::min(self.life + 1, LIFE); self.burn = 3; log += std::format(" {} bursts into flames!", me); break;
            case LIQUIFY:
                hit(self, other, 1, card, log, them);
                if (theirs) { other.liquified = theirs; log += std::format(" `w{}`` melts away!", card_name(theirs)); }
                break;
            case OVERHEAT: self.overheat = true; log += std::format(" {} overheats!", me); break;
            case DEATH_RAY: hit(self, other, 3, card, log, them); break;
            case FROST_BREATH: other.frozen = true; log += std::format(" {} is frozen - only Fire next turn!", them); break;
            case ICE_BARRIER: self.barrier = true; log += std::format(" {} raises an Ice Barrier.", me); break;
            case PUDDLE: other.puddle = 3; log += " A puddle spreads under them..."; break;
            case BAN_HAMMER:
                if (++other.warnings >= 3) { other.life = 0; log += std::format(" Third warning: {} is BANNED!", them); }
                else log += std::format(" {} gets warning #{}.", them, other.warnings);
                break;
            case SUPER_SPEED: hit(self, other, 1, card, log, them); self.see_next = true; break;
            case ENRAGE: self.block1 = true; self.enrage = 1; log += std::format(" {} is enraged!", me); break;
            case CRUSH: if (element_of(theirs) == element::LIGHTNING) hit(self, other, 3, card, log, them); else log += " The Crush hits nothing."; break;
            case REGENERATION: self.life = std::min(self.life + 1, LIFE); self.regen = 1; log += std::format(" {} regenerates.", me); break;
            case G_VIRUS: ++self.zombies; log += " A zombie shambles out!"; break;
            case THUNDERSTORM: other.storm = 2; log += " Storm clouds gather..."; break;
            case OVERCHARGE: self.overcharge = true; log += std::format(" {} is overcharged!", me); break;
            case MEGAWATT_PULSE: hit(self, other, 2, card, log, them); break;
            case RESUSCITATE: self.resus = 3; log += std::format(" {} is ready to bounce back.", me); break;
            default: hit(self, other, 1, card, log, them); break;
        }
        if (element_of(card) == element::LIGHTNING && self.puddle > 0) { self.life -= 1; log += std::format(" {} is zapped in the puddle!", me); }
    }

    void end_turn(side &s, side &o, std::string &log, const std::string &name)
    {
        if (s.storm > 0) { --s.storm; s.life -= 1; log += std::format(" The storm strikes {}!", name); }
        if (o.zombies > 0) { s.life -= 1; log += std::format(" A zombie gnaws {}!", name); }
        if (s.regen > 0) { --s.regen; s.life = std::min(s.life + 1, LIFE); }
        if (s.burn > 0) --s.burn;
        if (s.puddle > 0) --s.puddle;
        if (s.life <= 0 && s.resus > 0) { s.life = 1; s.resus = 0; log += std::format(" {} is resuscitated!", name); }
        if (s.resus > 0) --s.resus;
        for (auto it = s.resting.begin(); it != s.resting.end();) if (--it->second <= 0) it = s.resting.erase(it); else ++it;
    }

    short foe_pick(const side &foe)
    {
        const std::vector<short> can = playable(foe);
        return can[RandomRange(0, (int)can.size())];
    }

    void show(ENetEvent &event, fight &f)
    {
        const villain *v = find(f.world, f.netid);
        const villain_kind &k = KINDS[v ? v->kind : 0];
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`4{}`` - Life: `w{}``|left|{}|\nadd_label_with_icon|small|`wYou`` - Life: `w{}``|left|18|\nadd_spacer|small|\n",
            k.name, std::max(0, f.foe.life), k.portrait, std::max(0, f.me.life));
        if (!f.log.empty()) d += std::format("add_textbox|{}|left|\nadd_spacer|small|\n", f.log);
        if (f.foe_next) d += std::format("add_textbox|`5Super Speed:`` {} is about to play `w{}``!|left|\n", k.name, card_name(f.foe_next));
        if (f.me.frozen) d += "add_textbox|`1You are frozen: only Fire cards this turn.``|left|\n";
        d += "add_textbox|Choose your card:|left|\n";
        const std::vector<short> can = playable(f.me);
        for (short c : f.me.hand)
            if (std::ranges::find(can, c) != can.end()) d += std::format("add_button_with_icon|card_{0}|`w{1}``|staticBlueFrame|{0}||\n", c, card_name(c));
        d += "add_button_with_icon||END_LIST|noflags|0||\n";
        for (short c : f.me.hand)
            if (std::ranges::find(can, c) == can.end()) d += std::format("add_label_with_icon|small|`8{} (resting)``|left|{}|\n", card_name(c), c);
        d += std::format("add_spacer|small|\nembed_data|netID|{}\nadd_button|run|`4Run away``|noflags|0|0|\nend_dialog|crimefight|||\n", f.netid);
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    void give(ENetEvent &event, ::world &world, short id, short count)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        if (id == 112) { p->gems += count; on::SetBux(event); return; }
        const bool new_slot = std::ranges::find(p->slots, id, &::slot::id) == p->slots.end();
        const int fits = (new_slot && (int)p->slots.size() >= p->slot_size) ? 0 : std::min<int>(count, inventory_room(*p, id));
        if (fits > 0) modify_item_inventory(event, ::slot(id, (short)fits));
        if (count - fits > 0)
        {
            object_source = "villain prize";
            add_object(event, ::slot(id, (short)(count - fits)), ::pos{ p->pos.x + 8.0f, p->pos.y + 8.0f }, world);
        }
    }

    void finish(ENetEvent &event, fight &f, int outcome /* 1 won, 0 lost, -1 ran */)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        villain *v = find(f.world, f.netid);
        const villain_kind &k = KINDS[v ? v->kind : 0];
        if (v) v->fighter = 0;
        auto w = std::ranges::find(worlds, f.world, &::world::name);
        if (outcome == 1 && w != worlds.end())
        {
            std::vector<prize> got{};
            const int roll = RandomRange(1, 100);
            if (k.geiger_only) got.push_back({ HR_GEIGER_PRIZES[RandomRange(0, (int)std::size(HR_GEIGER_PRIZES))], 1 });
            else if (k.rare_card && roll <= 10) got.push_back({ k.rare_card, 1 });
            else if (k.exclusive && roll <= 20) got.push_back({ k.exclusive, 1 });
            else if (k.super && roll <= 25) got.push_back({ 2982, 1 }); // @note Blanket Cape: supervillains only
            else if (roll <= 40) got.push_back({ k.portrait, 1 });
            else got.push_back(REWARDS[RandomRange(0, (int)std::size(REWARDS))]);
            if (RandomRange(1, 100) <= 15) got.push_back({ HENCHMAN, 1 }); // @note "awarded with another item"
            std::string list{};
            for (const prize &g : got) { give(event, *w, g.id, g.count); list += std::format("{}`w{}{}``", list.empty() ? "" : ", ", g.count > 1 ? std::format("{} ", g.count) : "", g.id == 112 ? "Gems" : id_to_item(g.id).raw_name); }
            if (has_mod(*p, mod_kind::SUPERHERO_GEMS)) // @note BBQ Bacon Burger: "100 gems for every villain the player defeats"
            {
                p->gems += 100;
                on::SetBux(event);
                list += ", `w100 Gems`` (Superhero Gems)";
            }
            on::ConsoleMessage(event.peer, std::format("`2You defeated {}!`` Your prize: {}", k.name, list));
            send_varlist(event.peer, { "OnTalkBubble", p->netid, std::format("`2I defeated {}!``", k.name), 0u, 1u });
            remove_villain(f.world, f.netid);
            legend_track(*event.peer, legend_act::VILLAIN, 1);
            security_record(*event.peer, "VILLAIN", std::format("defeated {}", k.name), false);
            p->persist();
        }
        else if (outcome == 0) on::ConsoleMessage(event.peer, std::format("`4{} defeated you!`` Your cards are used up. Find more and try again!", k.name));
        else on::ConsoleMessage(event.peer, std::format("You ran away from {}. Your cards are used up.", k.name));
        fights.erase(f.uid);
    }
}

bool summon_villains(ENetEvent &event, ::world &world, const ::pos &tile)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!tile_access(world, *p, (int)tile.x, (int)tile.y) && p->role < MODERATOR)
    {
        send_varlist(event.peer, { "OnTalkBubble", p->netid, "You can only unleash villains where you have access!", 0u, 1u });
        return false;
    }
    auto &list = villains[world.name];
    if (list.size() >= 8) { send_varlist(event.peer, { "OnTalkBubble", p->netid, "There's already enough crime in this world!", 0u, 1u }); return false; }
    for (int k = 0; k < 4; ++k)
    {
        const bool super = RandomRange(1, 100) <= 10;
        std::vector<int> pool{};
        for (int i = 0; i < (int)std::size(KINDS); ++i) if (KINDS[i].super == super && !KINDS[i].geiger_only) pool.push_back(i);
        int x = (int)tile.x, y = (int)tile.y;
        for (int tries = 0; tries < 30; ++tries)
        {
            const int cx = std::clamp((int)tile.x + RandomRange(-8, 8), 0, 99);
            if (world.blocks[cord(cx, y)].fg == 0 || id_to_item(world.blocks[cord(cx, y)].fg).collision != collision::FULL) { x = cx; break; }
        }
        villain v{ ++world.netid_counter, pool[RandomRange(0, (int)pool.size())], ::pos{ x * 32.0f, y * 32.0f }, now_s() + STAY_SECONDS };
        list.push_back(v);
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) { spawn_for(e, v); });
    }
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) {
        on::ConsoleMessage(&e, std::format("`4{} unleashed a Crime Wave!`` Villains are loose in `w{}``! Wrench them to fight.", p->growid, world.name));
    });
    security_record(*event.peer, "CRIME_WAVE", world.name, false);
    return true;
}

bool summon_hr_geiger(ENetEvent &event, ::world &world)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto &list = villains[world.name];
    if (list.size() >= 8) return false;
    const int y = std::clamp((int)((p->pos.y + 16.0f) / 32.0f), 0, 59);
    int x = std::clamp((int)((p->pos.x + 16.0f) / 32.0f), 0, 99);
    for (int tries = 0; tries < 30; ++tries)
    {
        const int cx = std::clamp(x + RandomRange(-4, 4), 0, 99);
        if (world.blocks[cord(cx, y)].fg == 0 || id_to_item(world.blocks[cord(cx, y)].fg).collision != collision::FULL) { x = cx; break; }
    }
    villain v{ ++world.netid_counter, HR_GEIGER, ::pos{ x * 32.0f, y * 32.0f }, now_s() + STAY_SECONDS };
    list.push_back(v);
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) {
        spawn_for(e, v);
        on::ConsoleMessage(&e, std::format("`4{} dug up H.R. Geiger!`` The supervillain is loose in `w{}``! Wrench him to fight.", p->growid, world.name));
    });
    security_record(*event.peer, "HR_GEIGER", world.name, false);
    return true;
}

void show_villains(ENetPeer &peer, ::world &world)
{
    auto it = villains.find(world.name);
    if (it == villains.end()) return;
    for (const villain &v : it->second) spawn_for(peer, v);
}

bool wrench_villain(ENetEvent &event, int netid)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    villain *v = find(p->recent_worlds.back(), netid);
    if (!v) return false;
    const villain_kind &k = KINDS[v->kind];
    if (auto f = fights.find(p->user_id); f != fights.end()) { show(event, f->second); return true; }
    if (v->fighter != 0)
    {
        send_varlist(event.peer, { "OnTalkBubble", p->netid, std::format("Someone is already fighting {}!", k.name), 0u, 1u });
        return true;
    }
    std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`4{}`` - Life: `w{}``|left|{}|\nadd_spacer|small|\n"
        "add_textbox|Select 5 Superpower Cards to begin the game. Each turn you both play a card at once; Ice beats Fire, Fire beats Muscle, Muscle beats Lightning, Lightning beats Ice. A card can't be played twice in a row. Win, lose or run, the 5 cards are used up!|left|\nadd_spacer|small|\n",
        k.name, LIFE, k.portrait);
    int owned = 0;
    for (short c : ALL_CARDS)
        if (const int n = have(*p, c); n > 0) { d += std::format("add_checkbox|pick_{}|`w{}`` ({})|0\n", c, card_name(c), n); ++owned; }
    if (owned < CARDS) d += "add_textbox|`4You need 5 different Superpower Cards to fight!``|left|\n";
    d += std::format("embed_data|netID|{}\nend_dialog|crimefight|Not now|Fight!|\n", netid);
    send_varlist(event.peer, { "OnDialogRequest", d });
    return true;
}

void crimefight_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const int netid = std::atoi(hPipe["netID"].c_str());
    const std::string clicked = hPipe["buttonClicked"];
    auto running = fights.find(p->user_id);
    if (running == fights.end())
    {
        /* The card picks: exactly 5 different cards they own; they're spent now */
        villain *v = find(p->recent_worlds.back(), netid);
        if (!v || v->fighter != 0) return;
        std::vector<short> picked{};
        for (short c : ALL_CARDS) if (hPipe[std::format("pick_{}", c)] == "1" && have(*p, c) > 0) picked.push_back(c);
        if (picked.empty()) return;
        if ((int)picked.size() != CARDS)
        {
            send_varlist(event.peer, { "OnTalkBubble", p->netid, std::format("Pick exactly 5 cards! (you picked {})", picked.size()), 0u, 1u });
            return;
        }
        for (short c : picked) modify_item_inventory(event, ::slot(c, -1));
        p->persist();
        fight f{ p->user_id, p->recent_worlds.back(), netid };
        f.me.hand = picked;
        f.foe.hand.assign(std::begin(KINDS[v->kind].hand), std::end(KINDS[v->kind].hand));
        f.log = std::format("`5{} sneers at you.`` The fight begins!", KINDS[v->kind].name);
        v->fighter = p->user_id;
        auto &stored = fights[p->user_id] = f;
        return show(event, stored);
    }
    fight &f = running->second;
    if (clicked == "run") return finish(event, f, -1);
    if (!clicked.starts_with("card_")) return show(event, f);
    const short mine = (short)std::atoi(clicked.c_str() + 5);
    const std::vector<short> can = playable(f.me);
    if (std::ranges::find(can, mine) == can.end()) return show(event, f);
    const villain *v = find(f.world, f.netid);
    if (!v) { fights.erase(running); return; }
    const std::string name = KINDS[v->kind].name;
    const short theirs = f.foe_next ? f.foe_next : foe_pick(f.foe);
    f.foe_next = 0;

    /* Who counters whom; Frozen Mirror reflects Fire; Overheat keeps Fire from Ice */
    const element em = element_of(mine), et = element_of(theirs);
    bool mine_works = true, theirs_works = true;
    if (counters(em, et) && !(et == element::FIRE && em == element::ICE && f.foe.overheat)) theirs_works = false;
    if (counters(et, em) && !(em == element::FIRE && et == element::ICE && f.me.overheat)) mine_works = false;
    const bool reflect_theirs = mine == FROZEN_MIRROR && et == element::FIRE, reflect_mine = theirs == FROZEN_MIRROR && em == element::FIRE;
    f.me.overheat = f.foe.overheat = false;
    f.me.frozen = f.foe.frozen = false;
    std::string log = std::format("You play `w{}``, {} plays `w{}``.", card_name(mine), name, card_name(theirs));
    if (!mine_works) log += " Your card is countered!";
    if (!theirs_works) log += std::format(" {}'s card is countered!", name);
    if (mine_works) { if (reflect_mine) play(f.me, f.me, mine, theirs, log, "You", "You"); else play(f.me, f.foe, mine, theirs, log, "You", name); }
    if (theirs_works) { if (reflect_theirs) play(f.foe, f.foe, theirs, mine, log, name, name); else play(f.foe, f.me, theirs, mine, log, name, "You"); }
    f.me.last = mine; f.foe.last = theirs;
    f.me.resting[mine] = recharge_of(mine) - 1; if (f.me.resting[mine] <= 0) f.me.resting.erase(mine);
    f.foe.resting[theirs] = recharge_of(theirs) - 1; if (f.foe.resting[theirs] <= 0) f.foe.resting.erase(theirs);
    end_turn(f.me, f.foe, log, "You");
    end_turn(f.foe, f.me, log, name);
    ++f.turn;
    f.log = log;
    if (f.foe.life <= 0) return finish(event, f, 1);
    if (f.me.life <= 0) return finish(event, f, 0);
    if (f.me.see_next) { f.foe_next = foe_pick(f.foe); f.me.see_next = false; } // @note Super Speed: their next card is shown
    show(event, f);
}

void villain_fight_left(::peer &p)
{
    auto it = fights.find(p.user_id);
    if (it == fights.end()) return;
    if (villain *v = find(it->second.world, it->second.netid)) v->fighter = 0;
    fights.erase(it);
}

void villains_tick()
{
    static long long last = 0;
    const long long now = now_s();
    if (now - last < 30) return;
    last = now;
    for (auto &[world, list] : villains)
    {
        std::vector<int> gone{};
        for (const villain &v : list) if (v.until <= now && v.fighter == 0) gone.push_back(v.netid);
        for (int netid : gone) remove_villain(world, netid);
    }
}
