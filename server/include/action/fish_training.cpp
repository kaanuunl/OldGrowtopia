#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "action/dialog_return/legendary.hpp"
#include "tools/security.hpp"
#include "fish_training.hpp"

namespace
{
    constexpr short TRAINING_PORT_ID = 5530, FISH_TANK = 3004, FISH_CHUNK = 3468, FISH_FLAKES = 5536, FISH_MEDICINE = 5532, FISH_REVIVER = 5534;
    constexpr int LEVELS[10] = { 100, 150, 175, 250, 350, 450, 600, 750, 1000, 1500 };
    constexpr int HUNGER_SECONDS = 120;   // @note a point of hunger every 2 minutes
    constexpr int DEATH_AFTER = 3600;     // @note starving (0) this long and it dies

    struct food { short id; short xp100; };   // @note XP per pound x 100
    struct trainee { short fish; short max_lb; food foods[3]; int nfoods; short rewards[3]; int nrewards; };
    /* Generated from Guide:Fish Training */
    constexpr trainee TRAINEES[] = {
        { 3000, 15, { { 3036, 80 }, { 3026, 250 }, { 3038, 120 } }, 3, { 5586, 5604 }, 2 }, // Goldfish
        { 3036, 160, { { 3030, 150 }, { 3038, 150 }, { 3034, 200 } }, 3, { 5590 }, 1 }, // Sunfish
        { 3026, 30, { { 3034, 110 }, { 3036, 150 }, { 3000, 200 } }, 3, { 5588, 5606 }, 2 }, // Catfish
        { 3038, 70, { { 3034, 150 }, { 3026, 300 }, { 3030, 300 } }, 3, { 5592 }, 1 }, // Bass
        { 3034, 120, { { 3032, 110 }, { 3036, 169 }, { 3000, 180 } }, 3, { 5594 }, 1 }, // Mahi Mahi
        { 3030, 50, { { 3036, 100 }, { 3814, 150 }, { 3026, 300 } }, 3, { 5596, 5608 }, 2 }, // Dogfish
        { 3024, 200, { { 3000, 180 }, { 5580, 600 }, { 3814, 108 } }, 3, { 5598 }, 1 }, // Whale
        { 4958, 200, { { 3032, 50 }, { 3026, 100 }, { 5552, 800 } }, 3, { 5564, 5562 }, 2 }, // Sand Shark
        { 3814, 160, { { 3032, 50 }, { 3024, 150 }, { 4958, 200 } }, 3, { 5560, 5558 }, 2 }, // Stonefish
        { 3032, 90, { { 4958, 150 }, { 3024, 200 }, { 5538, 600 } }, 3, { 5570 }, 1 }, // Gar
        { 7744, 200, { { 5574, 1000 } }, 1, { 7746 }, 1 }, // Dragon Turtle
        { 5538, 160, { { 5580, 633 }, { 5574, 800 } }, 2, { 5540 }, 1 }, // Maidmare Fish
        { 5542, 60, { { 4958, 150 }, { 3024, 200 }, { 5580, 600 } }, 3, { 5546, 5544 }, 2 }, // Double-Headed Angel-Devil Fish
        { 5580, 190, { { 3024, 120 }, { 4958, 180 }, { 5574, 500 } }, 3, { 5584, 5582 }, 2 }, // Weird Manta Ray
        { 5548, 60, { { 5538, 800 }, { 3038, 80 } }, 2, { 5550, 6804, 15378 }, 3 }, // Absolutely Real Elephant Fish
        { 5552, 120, { { 3032, 50 }, { 5538, 800 }, { 4958, 200 } }, 3, { 5556, 5554 }, 2 }, // Cuttlefish
        { 5574, 190, { { 3814, 33 }, { 3024, 140 }, { 5552, 800 } }, 3, { 5578, 5576 }, 2 }, // Alpha Great White Shark
        { 3092, 200, { { 3032, 50 }, { 5574, 700 } }, 2, { 7134, 7118 }, 2 }, // Skeletal Shark
        { 3096, 200, { { 5580, 500 }, { 5552, 1000 } }, 2, { 7132, 7120 }, 2 }, // Demon Angler
        { 5448, 200, { { 3226, 1200 }, { 3224, 1500 }, { 3220, 2000 } }, 3, { 7472, 7470, 7468 }, 3 }, // Mr. Narwhal
        { 3440, 100, { { 3814, 40 }, { 5580, 800 }, { 5548, 1500 } }, 3, { 5572 }, 1 }, // Mutant Fish
        { 3544, 100, { { 3032, 60 }, { 3026, 130 }, { 3038, 130 } }, 3, { 5600, 5610 }, 2 }, // Picasso Triggerfish
        { 3438, 100, { { 3026, 110 }, { 5552, 800 }, { 5538, 800 } }, 3, { 5568, 5566 }, 2 }, // Seahorse
        { 3434, 100, { { 3034, 70 }, { 3030, 110 }, { 5552, 800 } }, 3, { 5736, 5738 }, 2 }, // Rainbowfish
        { 3436, 100, { { 3000, 50 }, { 3814, 80 }, { 5548, 1500 } }, 3, { 5986, 5988 }, 2 }, // Totally Legit Bunnyfish
        { 3550, 100, { { 3036, 30 }, { 3026, 70 }, { 5580, 900 } }, 3, { 6036, 6038 }, 2 }, // Axolotl
        { 3620, 100, { { 3030, 25 }, { 3034, 25 }, { 4958, 100 } }, 3, { 6106, 6108 }, 2 }, // Pineapple Fish
        { 3746, 100, { { 3814, 50 }, { 5552, 1000 }, { 5542, 1500 } }, 3, { 6318, 6320 }, 2 }, // Firefin
        { 5100, 100, { { 5574, 800 }, { 5580, 1000 } }, 2, { 7060, 7022 }, 2 }, // Koi Fish
        { 10264, 100, { { 3000, 60 }, { 4958, 100 }, { 3224, 2000 } }, 3, { 8462, 8464 }, 2 }, // Turkey Fish
        { 3458, 50, { { 3452, 225 }, { 3450, 300 }, { 3460, 1000 } }, 3, { 11124, 11146 }, 2 }, // Crawdad
        { 3452, 100, { { 3450, 230 }, { 3458, 400 }, { 3460, 1000 } }, 3, { 11122, 11144 }, 2 }, // Purple Shore Crab
        { 3456, 100, { { 3458, 100 }, { 3452, 300 } }, 2, { 8606, 8604, 14158 }, 3 }, // Dungeonist Crab
        { 3450, 150, { { 3454, 100 }, { 3458, 200 }, { 3460, 2000 } }, 3, { 11126, 11148 }, 2 }, // Lobster
        { 3460, 200, { { 3458, 200 }, { 3452, 200 }, { 3456, 6500 } }, 3, { 11128, 11150, 14612 }, 3 }, // Hermit Crab
        { 3454, 200, { { 3450, 180 }, { 3454, 1290 }, { 3456, 5000 } }, 3, { 11130, 11152 }, 2 }, // Alaskan King Crab
    };

    const trainee *trainee_of(short fish)
    {
        for (const trainee &t : TRAINEES) if (t.fish == fish) return &t;
        return nullptr;
    }

    long long now_s() { return (long long)std::time(nullptr); }

    ::fish_port *port_at(::world &w, const ::pos &at)
    {
        auto it = std::ranges::find(w.fish_ports, at, &::fish_port::pos);
        return it == w.fish_ports.end() ? nullptr : &*it;
    }

    /* Hunger now (it drops a point every 2 minutes); a fish left starving too long dies */
    int hunger_now(::fish_port &f)
    {
        if (f.state == 2) return 0;
        const long long now = now_s();
        const long long elapsed = std::max(0ll, now - f.fed_at);
        const long long left = f.hunger - elapsed / HUNGER_SECONDS;
        if (left <= 0)
        {
            const long long starving_since = f.fed_at + (long long)f.hunger * HUNGER_SECONDS;
            if (now - starving_since >= DEATH_AFTER) f.state = 2; // @note dead
            return 0;
        }
        return (int)left;
    }

    void set_hunger(::fish_port &f, int h) { f.hunger = std::clamp(h, 0, 100); f.fed_at = now_s(); }

    const char *mood(::fish_port &f)
    {
        if (f.state == 2) return "`4Dead``";
        if (f.state == 1) return "`4Sick``";
        const int h = hunger_now(f);
        if (f.state == 2) return "`4Dead``";
        if (h <= 0) return "`4Almost Dying``";
        if (h <= 10) return "`4Starving``";
        if (h <= 30) return "`6Hungry``";
        if (h <= 50) return "`6Slightly Hungry``";
        if (h <= 70) return "`2Content``";
        if (h <= 90) return "`2Moderately Full``";
        return "`5Super Full``";
    }

    int have(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : std::max<int>(0, it->count);
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }

    void refresh(ENetEvent &event, ::world &w, const ::pos &at)
    {
        ::block &b = w.blocks[cord(at.x, at.y)];
        send_tile_update(event, ::gamePacket{ .id = b.fg, .punch = at }, b, w);
    }

    void show(ENetEvent &event, ::world &w, const ::pos &at)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wTraining Port``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", TRAINING_PORT_ID, (int)at.x, (int)at.y);
        ::fish_port *f = port_at(w, at);
        if (!f || f->fish == 0)
        {
            d += "add_textbox|Add a perfect fish (a whole fish at its full size) to train it.|left|\n";
            int n = 0;
            for (const trainee &t : TRAINEES)
                if (have(*p, t.fish) >= t.max_lb) { d += std::format("add_button_with_icon|add_{0}|`w{1}`` ({2} lb)|staticBlueFrame|{0}||\n", t.fish, id_to_item(t.fish).raw_name, t.max_lb); ++n; }
            if (n) d += "add_button_with_icon||END_LIST|noflags|0||\n";
            else d += "add_textbox|`4You have no perfect fish to train.``|left|\n";
        }
        else
        {
            const trainee *t = trainee_of(f->fish);
            const int need = f->level < 10 ? LEVELS[f->level] : 0;
            d += std::format("add_label_with_icon|small|`w{}`` - Level `w{}``/10|left|{}|\n", id_to_item(f->fish).raw_name, (int)f->level, f->fish);
            if (f->level < 10) d += std::format("add_smalltext|XP: `w{}``/{}|left|\n", f->xp, need);
            d += std::format("add_smalltext|Mood: {}|left|\n", mood(*f));
            if (t)
            {
                std::string foods{};
                for (int k = 0; k < t->nfoods; ++k) foods += std::format("{}`w{}`` ({:.1f} XP/lb)", foods.empty() ? "" : ", ", id_to_item(t->foods[k].id).raw_name, t->foods[k].xp100 / 100.0);
                d += std::format("add_smalltext|It eats: {}, `wFish Chunks`` (1 XP) and `wFish Flakes`` (50 XP). Tap food on the port to feed it.|left|\n", foods);
            }
            if (f->state == 1) d += "add_smalltext|`4It's sick from overeating! Give it `wFish Medicine``.``|left|\n";
            if (f->state == 2) d += "add_smalltext|`4It's dead! A `wFish Reviver`` can bring it back.``|left|\n";
            if (f->level >= 10) d += "add_button|reward|`2Training complete - collect the reward!``|noflags|0|0|\n";
            if (f->owner == p->user_id || p->role >= MODERATOR) d += "add_button|remove|Remove the fish|noflags|0|0|\n";
        }
        d += "end_dialog|fish_port|Close||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    void gain(ENetEvent &event, ::fish_port &f, int xp)
    {
        if (f.level >= 10) return;
        f.xp += xp;
        while (f.level < 10 && f.xp >= LEVELS[f.level])
        {
            f.xp -= LEVELS[f.level];
            ++f.level;
            say(event, f.level >= 10 ? std::format("`5Your {} finished its training!`` Wrench the port for the reward.", id_to_item(f.fish).raw_name)
                                     : std::format("`2Your {} reached level {}!``", id_to_item(f.fish).raw_name, (int)f.level));
        }
        if (f.level >= 10) f.xp = 0;
    }
}

void write_fish_port(::blob &blob, const ::world &world, const ::pos &at)
{
    auto it = std::ranges::find(world.fish_ports, at, &::fish_port::pos);
    const bool has = it != world.fish_ports.end() && it->fish != 0;
    blob.u32(has ? (u_int)it->max_lb : 0u);           // @note size
    blob.u8(0);
    blob.u8(has && it->level >= 10 ? 1 : 0);          // @note done
    blob.u32(has ? (u_int)it->fish : 0u);             // @note the fish
    blob.u32(0);
    blob.u32(0);                                       // @note remaining
    blob.u32(has ? (u_int)it->level : 0u);             // @note progress
    blob.u32(has ? (u_int)it->level : 0u);             // @note look
    blob.u32(0);                                       // @note rate
    blob.u32(10);                                      // @note target
    blob.u8(1);                                        // @note paused: the server keeps the time
}

bool fish_port_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y) || world.blocks[cord(x, y)].fg != TRAINING_PORT_ID) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    ::fish_port *f = port_at(world, packet.punch);
    if (packet.id == 18)
    {
        if (f && f->fish != 0) { say(event, "Remove the fish before breaking the port!"); return true; }
        return false;
    }
    if (!tile_access(world, *p, x, y) && p->role < MODERATOR) return false; // @note the lock's rules decide
    if (packet.id == 32) { show(event, world, packet.punch); return true; }
    if (!f || f->fish == 0) { say(event, "There's no fish in this port. Wrench it to add one."); return true; }
    const short id = (short)packet.id;
    if (have(*p, id) <= 0) return true;
    hunger_now(*f);
    if (id == FISH_REVIVER)
    {
        if (f->state != 2) { say(event, "It isn't dead!"); return true; }
        modify_item_inventory(event, ::slot(id, -1));
        f->state = 0; set_hunger(*f, 40);
        say(event, "`2It's alive!`` Your fish swims again.");
    }
    else if (id == FISH_MEDICINE)
    {
        if (f->state != 1) { say(event, "It isn't sick."); return true; }
        modify_item_inventory(event, ::slot(id, -1));
        f->state = 0; set_hunger(*f, 70);
        say(event, "Your fish feels better.");
    }
    else
    {
        if (f->state == 2) { say(event, "It's dead... a `wFish Reviver`` could help."); return true; }
        if (f->state == 1) { say(event, "It's sick - give it `wFish Medicine`` first."); return true; }
        if (f->level >= 10) { say(event, "It's done training! Wrench the port for the reward."); return true; }
        const trainee *t = trainee_of(f->fish);
        int xp = 0, fill = 0, used = 1;
        if (id == FISH_CHUNK) { xp = 1; fill = 1; }
        else if (id == FISH_FLAKES) { xp = 50; fill = 10; }
        else if (t)
        {
            for (int k = 0; k < t->nfoods; ++k)
                if (t->foods[k].id == id)
                {
                    used = have(*p, id); // @note a fish is fed whole: all its pounds
                    xp = std::max(1, used * t->foods[k].xp100 / 100);
                    fill = std::max(1, used / 4);
                }
        }
        if (xp == 0) { say(event, "Your fish won't eat that!"); return true; }
        modify_item_inventory(event, ::slot(id, (short)-used));
        const int h = hunger_now(*f) + fill;
        if (h > 110) { f->state = 1; set_hunger(*f, 100); say(event, "`4Too much food!`` Your fish got sick."); }
        else { set_hunger(*f, h); gain(event, *f, xp); say(event, std::format("Your fish gobbles it up! `w+{}`` XP ({}).", xp, mood(*f))); }
    }
    p->persist();
    world.save();
    refresh(event, world, packet.punch);
    return true;
}

void fish_port_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || w->blocks[cord(x, y)].fg != TRAINING_PORT_ID) return;
    if (!tile_access(*w, *p, x, y) && p->role < MODERATOR) return;
    const ::pos at{ x, y };
    const std::string clicked = hPipe["buttonClicked"];
    ::fish_port *f = port_at(*w, at);
    if (clicked.starts_with("add_"))
    {
        if (f && f->fish != 0) return;
        if (w->blocks[cord(x, y)].bg != FISH_TANK) { say(event, "The Training Port must be placed on a `wFish Tank``!"); return; }
        const short fish = (short)std::atoi(clicked.c_str() + 4);
        const trainee *t = trainee_of(fish);
        if (!t || have(*p, fish) < t->max_lb) return;
        modify_item_inventory(event, ::slot(fish, (short)-t->max_lb));
        if (!f) { w->fish_ports.push_back(::fish_port{ at }); f = &w->fish_ports.back(); }
        f->fish = fish; f->max_lb = t->max_lb; f->level = 0; f->xp = 0; f->state = 0; f->owner = p->user_id;
        set_hunger(*f, 60);
        say(event, std::format("Your `w{}`` is in the Training Port. Keep it fed!", id_to_item(fish).raw_name));
    }
    else if (clicked == "remove" && f && f->fish != 0 && (f->owner == p->user_id || p->role >= MODERATOR))
    {
        if (f->state != 2 && inventory_room(*p, f->fish) < f->max_lb) { backpack_full(event, f->fish, "Make room for your fish."); return; }
        if (f->state != 2) modify_item_inventory(event, ::slot(f->fish, f->max_lb));
        say(event, f->state == 2 ? "You remove the dead fish." : "You take your fish back.");
        std::erase_if(w->fish_ports, [&](const ::fish_port &e) { return e.pos == at; });
    }
    else if (clicked == "reward" && f && f->fish != 0 && f->level >= 10)
    {
        const trainee *t = trainee_of(f->fish);
        if (!t || t->nrewards == 0) return;
        const short prize = t->rewards[std::rand() % t->nrewards];
        const bool new_slot = std::ranges::find(p->slots, prize, &::slot::id) == p->slots.end();
        if (inventory_room(*p, prize) < 1 || (new_slot && (int)p->slots.size() >= p->slot_size)) { backpack_full(event, prize, "Make room for the reward."); return; }
        modify_item_inventory(event, ::slot(prize, 1));
        security_record(*event.peer, "FISH_TRAINING", std::format("{} trained: reward {}", f->fish, prize), false);
        say(event, std::format("`5Training complete!`` Your reward: `w{}``!", id_to_item(prize).raw_name));
        legend_track(*event.peer, legend_act::FISH_TRAINED, 1);
        std::erase_if(w->fish_ports, [&](const ::fish_port &e) { return e.pos == at; });
    }
    else return;
    p->persist();
    w->save();
    refresh(event, *w, at);
}
