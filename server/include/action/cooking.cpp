#include "pch.hpp"
#include <chrono>
#include <cmath>
#include <unordered_map>
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "action/maladies.hpp"
#include "action/growch.hpp"
#include "tools/random.hpp"
#include "tools/string.hpp"
#include "cooking.hpp"

namespace
{
    constexpr short SALT = 4568, PEPPER = 4570, SUGAR = 4572, WATER_BUCKET = 822, FLOUR = 4562, DOUGH = 956,
                    MASTER_CHEFS_OVEN = 4620, REPLICATOR = 6412, DUMPLINGS_HAT = 11638, EXQUISITE_ROLLING_PIN = 7310,
                    DETECTIVE_BUTTER_LAMB = 10744, FAILED_BUTTER_LAMB = 10746, DISGUSTING_MESS = 4574, BLAND_MUSH = 4576,
                    GINGERBREAD_COOKIE = 5452, GINGERBREAD_MAN = 5414, MAGNIFICO_BUENO = 6046, MAGNIFICO_SABROSO = 6048,
                    MAGNIFICO_PERFECTO = 6050;
    constexpr std::size_t MAX_INGREDIENTS = 20;
    constexpr int SPICE_PENALTY = 5;           // @note % for each spice more or fewer than the dish wants

    struct added { short id{}; long long at{}; };
    struct oven
    {
        int heat{};                 // @note heat a second, the game's own values: 3 Low, 6 Medium, 9 High (the client: 3 "Cooking on Low", 6 "Medium", else "High")
        std::vector<added> items{};
    };
    std::unordered_map<std::string, std::unordered_map<int, oven>> ovens{}; // @note world -> tile -> what is cooking

    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    struct recipe { short dish; std::vector<short> needs; int spice[3]; }; // @note spice: Salt, Pepper, Sugar
    /* wiki "Cooking Update/Cooking Recipes" (the ingredients; their timing comes from the cook times) */
    const std::vector<recipe> RECIPES = {
        { 8404, { 8394, 4450, 978, 8398 }, { 0, 0, 0 } }, // Alien Bloodied Brains Strudel: Space Poop, Zombie Brain, Slime, Putrid Gas
        { 4594, { 676, 3836, 956, 874 }, { 1, 0, 2 } }, // Apple Strudel: Apple, Honey, Dough, Egg
        { 4604, { 3472, 4602, 4588, 962 }, { 1, 2, 0 } }, // Arroz Con Pollo: Rice, Onion, Chicken Meat, Tomato
        { 4598, { 4580, 956, 4586, 962, 4564 }, { 1, 1, 1 } }, // BBQ Bacon Burger: Ground Beef, Dough, Bacon, Tomato, Lettuce
        { 4600, { 540, 4562, 3428, 3468 }, { 1, 1, 0 } }, // Beer-Battered Fish And Chips: Green Beer, Flour, Potato, Fish Chunk
        { 4596, { 4562, 874, 868, 196 }, { 0, 0, 2 } }, // Berry Crepes: Flour, Egg, Milk, Blueberry
        { 4674, { 4560, 822, 4670, 4666, 4672 }, { 2, 0, 0 } }, // Chips And Guacamole: Salsa, Water Bucket, Corn Meal, Lemon, Avocado
        { 5984, { 874, 4610, 5376, 4624 }, { 0, 0, 2 } }, // Chocolate Bunny: Egg, Baking Chocolate, Chocolate Sprinkles Block, Marshmallow
        { 9456, { 8064, 4610, 5376, 4624 }, { 0, 0, 2 } }, // Chocolate Easter Bilby: Easter Egg - Growtopia, Baking Chocolate, Chocolate Sprinkles Block, Marshmallow
        { 7056, { 4562, 3472, 7054, 4610, 4766 }, { 0, 0, 0 } }, // Coconut Tart: Flour, Rice, Coconut Milk, Baking Chocolate, Cherry
        { 6906, { 4562, 3836, 6958, 5376, 4766 }, { 0, 0, 2 } }, // Composer's Cookie: Flour, Honey, Beat-root Puree, Chocolate Sprinkles Block, Cherry
        { 6316, { 4764, 4984, 868, 196, 6314 }, { 0, 0, 2 } }, // Deep-Fried Tropical Ice Cream: Pineapple Slice, Orange Juice, Milk, Blueberry, Crushed Ice
        { 1474, { 956, 874, 4586, 868 }, { 1, 0, 0 } }, // Eggs Benedict: Dough, Egg, Bacon, Milk
        { 7466, { 7054, 874, 868, 7462, 6314 }, { 0, 0, 2 } }, // Eggnog: Coconut Milk, Egg, Milk, Ground Nutmeg, Crushed Ice
        { 8400, { 8394, 4410, 8392, 8252 }, { 0, 0, 0 } }, // Festering Urchin & Poop Pie: Space Poop, Gruel, Rotting Sea Goo, Sea Urchin
        { 6916, { 874, 7004, 868, 962 }, { 1, 1, 0 } }, // Flashback Flan: Egg, Chrono-Luminescent Liquid, Milk, Tomato
        { 6914, { 822, 4984, 4666, 7000 }, { 0, 0, 3 } }, // Gemonade: Water Bucket, Orange Juice, Lemon, Sprig of Mint
        { 6908, { 6990, 4602, 962, 4666 }, { 0, 1, 1 } }, // Glutton's Gazpacho: Primordial Soup, Onion, Tomato, Lemon
        { 6910, { 4562, 6974, 4764, 196, 4766 }, { 0, 0, 3 } }, // Growlectables: Flour, Caramel, Pineapple Slice, Blueberry, Cherry
        { 4592, { 4560, 956, 3468, 664, 4564 }, { 1, 1, 0 } }, // Homemade Fish Taco: Salsa, Dough, Fish Chunk, Swiss Cheese Block, Lettuce
        { 3240, { 822, 4610, 3836, 868, 4624 }, { 0, 0, 3 } }, // Hot Chocolate: Water Bucket, Baking Chocolate, Honey, Milk, Marshmallow
        { 4768, { 4764, 956, 3622, 4766 }, { 0, 0, 2 } }, // Pineapple Turnover: Pineapple Slice, Dough, Pineapple Daiquiri, Cherry
        { 7464, { 5416, 874, 868, 1198, 7462 }, { 1, 0, 1 } }, // Pumpkin Pie: Gingerbread Dough, Egg, Milk, Pumpkin Block, Ground Nutmeg
        { 8402, { 868, 614, 8396, 8398 }, { 1, 0, 0 } }, // Putrid Gas Filled Blood Maggot Crepes: Milk, Rotten Egg, Burnt Slime, Putrid Gas
        { 8406, { 8392, 3468, 962, 8396 }, { 1, 0, 0 } }, // Rotting Fish Guts Club Sandwich: Rotting Sea Goo, Fish Chunk, Tomato, Burnt Slime
        { 6912, { 7014, 3472, 4602, 868, 962 }, { 1, 1, 1 } }, // Skill Spice: Cosmic 5-Spice Star, Rice, Onion, Milk, Tomato
        { DETECTIVE_BUTTER_LAMB, { 7054, 4670, 4586, 868, 712 }, { 0, 0, 1 } }, // Detective Butter Lamb (Failed Butter Lamb below 90%)
        { GINGERBREAD_COOKIE, { 5416, 3836, 874, 4610, 5376 }, { 0, 0, 2 } }, // Gingerbread Cookie: Gingerbread Dough, Honey, Egg, Baking Chocolate, Chocolate Sprinkles (95%+: a Gingerbread Man)
        { MAGNIFICO_BUENO, { 4580, 4586, 962, 4674, 4666 }, { 1, 1, 0 } }, // Magnifico Carne Guacamole: Ground Beef, Bacon, Tomato, Chips And Guacamole, Lemon (Bueno 60-84%, Sabroso 85-95%, Perfecto 96-100%)
    };

    bool is_oven(short fg) { return id_to_item(fg).type == type::COOKING_OVEN; }
    bool is_spice(short id) { return id == SALT || id == PEPPER || id == SUGAR; }
    bool ingredient(short id) { return id > 0 && id_to_item(id).ingredient != -1; } // @note -1: not something to cook

    /* The heat it has taken (the client's "value": it keeps adding the heat a second itself) */
    int taken(const added &a, int heat, long long now)
    {
        if (id_to_item(a.id).ingredient == 0) return 0; // @note doesn't cook
        return (int)std::min<long long>(1'000'000, (now - a.at) * heat / 1000);
    }
    /* How close to Perfect, 0-100 (-1: not scored - it doesn't cook). The client calls 95-104% Perfect. */
    int score(short id, int value)
    {
        const int cook = id_to_item(id).ingredient;
        if (cook == 0 || cook == -1) return -1;
        if (cook > 0) return std::clamp(100 - std::abs(value * 100 / cook - 100), 0, 100);
        const int pct = value * 100 / -cook; // @note "should not be cooked": Perfect until 100%, then downhill
        return pct < 100 ? 100 : std::clamp(100 - (pct - 100), 0, 100);
    }
    /* The client's own words for it (its tile info, fn 0x100b542b6) */
    std::string state_of(short id, int value)
    {
        const int cook = id_to_item(id).ingredient;
        if (cook == 0) return "`2fine``";
        if (cook < 0)
        {
            const int pct = value * 100 / -cook;
            return pct < 100 ? "`8Perfect``" : pct < 120 ? "`#Overcooked``" : "`bBurnt``";
        }
        const int pct = value * 100 / cook;
        return pct < 20 ? "`3Raw``" : pct < 40 ? "`7Cold``" : pct < 60 ? "`0Uncooked``" : pct < 80 ? "`9Underdone``" : pct < 95 ? "`6Cooked``" :
               pct < 105 ? "`8Perfect``" : pct < 120 ? "`4Well-Done``" : pct < 140 ? "`#Overcooked``" : "`bBurnt``";
    }
    const char *heat_name(int heat) { return heat == 3 ? "`wLow``" : heat == 6 ? "`9Medium``" : "`4High``"; }

    int have(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : it->count;
    }
    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }

    void redraw(ENetEvent &event, ::world &world, int x, int y)
    {
        send_tile_update(event, ::gamePacket{ .punch = ::pos{ (float)x, (float)y } }, world.blocks[cord(x, y)], world);
    }

    /* In it goes; "Water Bucket and Flour combine into Dough" (neither cooks, so they always combine) */
    void put_in(ENetEvent &event, ::world &world, oven &o, short id, int x, int y)
    {
        const long long now = now_ms();
        modify_item_inventory(event, ::slot(id, -1));
        o.items.push_back({ id, now });
        auto water = std::ranges::find(o.items, WATER_BUCKET, &added::id);
        auto flour = std::ranges::find(o.items, FLOUR, &added::id);
        if (water != o.items.end() && flour != o.items.end())
        {
            o.items.erase(std::max(water, flour));
            o.items.erase(std::min(water, flour));
            o.items.push_back({ DOUGH, now });
            say(event, "The `wWater Bucket`` and `wFlour`` turned into `wDough``!");
        }
        else say(event, std::format("In goes the `w{}``!", id_to_item(id).raw_name));
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) {
            send_varlist(&e, { "OnPlayPositioned", "audio/sizzle.wav" }, static_cast<::peer*>(event.peer->data)->netid);
        });
        redraw(event, world, x, y); // @note the client shows each ingredient's state from the tile data
    }

    void show_info(ENetEvent &event, ::world &world, int x, int y)
    {
        const short fg = world.blocks[cord(x, y)].fg;
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`w{}``|left|{}|\nadd_spacer|small|\n", id_to_item(fg).raw_name, fg);
        auto w = ovens.find(world.name);
        const oven *o = nullptr;
        if (w != ovens.end()) if (auto t = w->second.find(cord(x, y)); t != w->second.end() && !t->second.items.empty()) o = &t->second;
        if (!o)
        {
            d += "add_textbox|Cooking is easy! Just use ingredients on your oven! The first ingredient you put in asks you to choose Low, Medium, or High heat. "
                 "You can use whatever heat you like - higher heat gets the job done more quickly, but that also makes it harder to be accurate with your timing.|left|\n"
                 "add_textbox|When you think your food is perfectly cooked, just punch the oven to collect the results!|left|\n"
                 "add_textbox|Some ingredients, like Flour, don't cook at all. Throw those in at any time in the process. But most ingredients need a certain amount of cook time. "
                 "Your best food will be made when all ingredients are Perfect, which means you'll need to put them in the oven at the right time.|left|\n"
                 "add_textbox|A few ingredients, like Lettuce, should not be cooked! If you throw in an ingredient and it says Perfect immediately, it will only go downhill from there!|left|\n"
                 "add_textbox|You also need to spice your food. There are three spices: Sugar, Salt, and Pepper. Different dishes need different amounts of each.|left|\n"
                 "add_textbox|Some ingredients will combine with others to make new ingredients, like Water Bucket and Flour combine into Dough. Put one in right after the other.|left|\n";
        }
        else
        {
            const long long now = now_ms();
            const long long first = std::ranges::min(o->items, {}, &added::at).at;
            d += std::format("add_textbox|`wCooking on ``{}   Elapsed Sec: `w{}``|left|\nadd_spacer|small|\n", heat_name(o->heat), (now - first) / 1000);
            for (const added &a : o->items)
            {
                if (is_spice(a.id)) continue;
                d += std::format("add_label_with_icon|small|`w{}``: {}|left|{}|\n", id_to_item(a.id).raw_name, state_of(a.id, taken(a, o->heat, now)), a.id);
            }
            int sp[3]{};
            for (const added &a : o->items) if (is_spice(a.id)) ++sp[a.id == SALT ? 0 : a.id == PEPPER ? 1 : 2];
            if (sp[0] || sp[1] || sp[2]) d += std::format("add_spacer|small|\nadd_textbox|Spices: `w{}`` Salt, `w{}`` Pepper, `w{}`` Sugar|left|\n", sp[0], sp[1], sp[2]);
            d += "add_spacer|small|\nadd_textbox|Punch the oven to collect your food!|left|\n";
        }
        d += "add_quick_exit|\nend_dialog|cooking_info|Close||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    /* Punch: out it comes - the dish, a Disgusting Mess (the right dish, badly cooked) or Bland Mush (no dish at all) */
    void collect(ENetEvent &event, ::world &world, int x, int y, oven &o)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const long long now = now_ms();
        const short fg = world.blocks[cord(x, y)].fg;
        std::vector<short> got{};
        int sp[3]{}, sum = 0, scored = 0;
        bool burnt = false;
        for (const added &a : o.items)
        {
            if (is_spice(a.id)) { ++sp[a.id == SALT ? 0 : a.id == PEPPER ? 1 : 2]; continue; }
            got.push_back(a.id);
            const int value = taken(a, o.heat, now), sc = score(a.id, value);
            if (sc >= 0) { sum += sc; ++scored; }
            const int cook = id_to_item(a.id).ingredient;
            if (cook > 0 && value * 100 / cook >= 140) burnt = true;
        }
        std::ranges::sort(got);
        const recipe *match = nullptr;
        for (const recipe &r : RECIPES)
        {
            std::vector<short> need = r.needs;
            std::ranges::sort(need);
            if (need == got) { match = &r; break; }
        }
        o.items.clear();
        maybe_catch_malady(*event.peer, malady::FATTY_LIVER, 40); // @note "Fatty Liver (cooking)"

        /* "Ovens may sometimes catch fire; this can be prevented by having placed water on the oven beforehand." */
        ::block &b = world.blocks[cord(x, y)];
        if (burnt && !(b.state[3] & S_WATER) && RandomRange(0, 3) == 0)
        {
            b.state[3] |= S_FIRE;
            on::ConsoleMessage(event.peer, "`4The oven caught fire!``");
        }

        short dish = BLAND_MUSH; // @note "dropped after every incorrectly cooking food"
        int quality = 0;
        if (match)
        {
            quality = scored > 0 ? sum / scored : 100;
            const bool lamb = match->dish == DETECTIVE_BUTTER_LAMB;
            for (int k = 0; k < 3; ++k) quality -= SPICE_PENALTY * std::abs(sp[k] - match->spice[k]);
            if ((short)p->clothing[clothing::HAIR] == DUMPLINGS_HAT) quality += 3;          // @note "Increases food quality by 3%"
            if ((short)p->clothing[clothing::HAND] == EXQUISITE_ROLLING_PIN) quality += 2; // @note "Increases food quality by 2%"
            if (has_mod(*p, mod_kind::MALADY_FATTY_LIVER)) quality -= 15;                  // @note "Too much good food: your cooking suffers."
            quality = std::clamp(quality, 0, 100);
            if (quality < (fg == MASTER_CHEFS_OVEN ? 50 : 60)) dish = DISGUSTING_MESS;        // @note "edible food can be made at 50% or above, instead of 60%"
            else
            {
                dish = match->dish;
                if (dish == GINGERBREAD_COOKIE && quality >= 95 && growch_heart() >= 10) dish = GINGERBREAD_MAN; // @note "before the Growch's heart size is large enough ... a Gingerbread Cookie instead"
                else if (dish == MAGNIFICO_BUENO) dish = quality >= 96 ? MAGNIFICO_PERFECTO : quality >= 85 ? MAGNIFICO_SABROSO : MAGNIFICO_BUENO;
                else if (lamb && quality < 90) dish = FAILED_BUTTER_LAMB;
            }
        }
        const bool food = dish != BLAND_MUSH && dish != DISGUSTING_MESS;
        int count = 1;
        if (food && fg == REPLICATOR && RandomRange(0, 20) == 0) count = 2;              // @note "Has a 5% chance to double foods"
        const bool new_slot = std::ranges::find(p->slots, dish, &::slot::id) == p->slots.end();
        const int fits = (new_slot && (int)p->slots.size() >= p->slot_size) ? 0 : std::min(count, inventory_room(*p, dish));
        if (fits > 0) modify_item_inventory(event, ::slot(dish, (short)fits));
        if (count - fits > 0)
        {
            object_source = "cooking";
            add_object(event, ::slot(dish, (short)(count - fits)), ::pos{ x * 32.0f, y * 32.0f }, world);
        }
        std::string text;
        if (dish == BLAND_MUSH) text = "`wThat's not a recipe... you made `4Bland Mush``.``";
        else if (dish == DISGUSTING_MESS) text = std::format("`wYou cooked it badly (`4{}%``) and made a `4Disgusting Mess``.``", quality);
        else text = std::format("`wYou cooked {}`2{}`` (`2{}%`` quality)!``", count > 1 ? "TWO " : "", id_to_item(dish).raw_name, quality);
        say(event, text);
        on::ConsoleMessage(event.peer, text);
        send_varlist(event.peer, { "OnPlayPositioned", food ? "audio/cumbia_horns.wav" : "audio/bleep_fail.wav" }, p->netid);
        if (food) p->add_xp(event, 1 + quality / 10);
        p->persist();
    }
}

u_int oven_heat(const ::world &world, int index)
{
    auto w = ovens.find(world.name);
    if (w == ovens.end()) return 0;
    auto t = w->second.find(index);
    return (t == w->second.end() || t->second.items.empty()) ? 0u : (u_int)t->second.heat;
}

void write_oven(::blob &blob, const ::world &world, int index)
{
    const oven *o = nullptr;
    if (auto w = ovens.find(world.name); w != ovens.end())
        if (auto t = w->second.find(index); t != w->second.end() && !t->second.items.empty()) o = &t->second;
    if (!o) { blob.u32(0); blob.u32(0); blob.u32(0); return; }
    const long long now = now_ms();
    blob.u32((u_int)o->heat);
    blob.u32((u_int)(o->items.size() * 2));
    for (const added &a : o->items) { blob.u32((u_int)a.id); blob.u32((u_int)taken(a, o->heat, now)); }
    blob.u32(0);
}

void oven_placed(const ::world &world, int index)
{
    if (auto w = ovens.find(world.name); w != ovens.end()) w->second.erase(index);
}

bool cooking_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y) || !is_oven(world.blocks[cord(x, y)].fg)) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const short id = (short)packet.id;
    auto &here = ovens[world.name];
    auto t = here.find(cord(x, y));
    const bool busy = t != here.end() && !t->second.items.empty();

    if (id == 32) { show_info(event, world, x, y); return true; }
    if (id == 18)
    {
        if (!busy) return false; // @note an empty oven is punched like any block
        if (!tile_access(world, *p, x, y) && p->role < MODERATOR) { say(event, "That oven isn't yours!"); return true; }
        collect(event, world, x, y, t->second);
        here.erase(t);
        send_tile_update(event, ::gamePacket{ .punch = ::pos{ (float)x, (float)y } }, world.blocks[cord(x, y)], world); // @note idle again
        return true;
    }
    if (!ingredient(id)) return false; // @note anything else: as usual (a block can't go on an oven anyway)
    if (!tile_access(world, *p, x, y) && p->role < MODERATOR) { say(event, "That oven isn't yours!"); return true; }
    if (have(*p, id) < 1) return true;
    if (!busy)
    {
        /* "The first ingredient you put in asks you to choose Low, Medium, or High heat." */
        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`wChoose the heat``|left|{}|\nadd_spacer|small|\n"
            "add_textbox|Putting in `w{}``. Higher heat cooks faster, but makes it harder to time things right.|left|\nadd_spacer|small|\n"
            "add_button|low|`2Low Heat``|noflags|0|0|\nadd_button|medium|`6Medium Heat``|noflags|0|0|\nadd_button|high|`4High Heat``|noflags|0|0|\n"
            "embed_data|tilex|{}\nembed_data|tiley|{}\nembed_data|item|{}\nadd_quick_exit|\nend_dialog|cooking_heat|Cancel||\n",
            world.blocks[cord(x, y)].fg, id_to_item(id).raw_name, x, y, id) });
        return true;
    }
    if (t->second.items.size() >= MAX_INGREDIENTS) { say(event, "The oven is full!"); return true; }
    put_in(event, world, t->second, id, x, y);
    return true;
}

void cooking_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;
    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    const short id = (short)atoi(hPipe["item"].c_str());
    if (!in_world(x, y) || !is_oven(world->blocks[cord(x, y)].fg) || !ingredient(id)) return;
    if (!tile_access(*world, *p, x, y) && p->role < MODERATOR) return;
    const std::string clicked = hPipe["buttonClicked"];
    const int heat = clicked == "high" ? 9 : clicked == "medium" ? 6 : clicked == "low" ? 3 : 0; // @note the game's heat a second
    if (heat == 0 || have(*p, id) < 1) return;
    oven &o = ovens[world->name][cord(x, y)];
    if (!o.items.empty()) { put_in(event, *world, o, id, x, y); return; } // @note someone else started it meanwhile
    o.heat = heat;
    put_in(event, *world, o, id, x, y);
    say(event, std::format("`wCooking on ``{}!", heat_name(heat)));
}
