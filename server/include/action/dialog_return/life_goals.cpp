#include "pch.hpp"
#include "tools/create_dialog.hpp"
#include "tools/string.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "telephone.hpp"
#include "achievements.hpp"
#include "grow_pass.hpp"
#include "legendary.hpp"

#include "life_goals.hpp"

#include <random>

/*
  CRAZY JIM'S LIFE GOALS (Growtopia) - dial 12345 on a Telephone.

    - Three goals at a time. An unfinished goal waits for you; a finished one
      is replaced at 00:00 UTC.
    - Goals: smash blocks, smash rarity, harvest rarity from trees, plant
      rarity of seeds, harvest providers, earn XP, deliver items or Gems.
    - Every finished goal pays its prize (Gems, XP or seeds) and 1% Awesomeness
      (up to 100%). The more awesome you are, the harder the goals and the
      better the prizes.
    - Daily Bonuses unlock with Awesomeness: Gem Bonus (5%), Token Bonus (30%)
      and Life Bonus (60%: a Growtoken for finishing all three goals). The ones
      that need fishing, surgery, Geiger counting, crime fighting, Lobster
      Traps, Wolfworld, pet battles, Chemsynth or cooking are listed but those
      activities are not in OldGrowtopia yet.
*/
namespace
{
    enum kind : u_char { NONE, SMASH_BLOCKS, SMASH_RARITY, HARVEST_RARITY, PLANT_RARITY, PROVIDERS, EARN_XP, DELIVER_ITEMS, DELIVER_GEMS, KIND_END };
    enum prize : u_char { PRIZE_GEMS = 1, PRIZE_XP, PRIZE_SEEDS };

    constexpr short CRAZY_JIM = 3902, GROWTOKEN = 1486;

    std::mt19937 &rng() { static std::mt19937 r{ std::random_device{}() }; return r; }
    int roll(int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng()); }
    int today() { return (int)(std::time(nullptr) / 86400); }
    int round_to(double v, int step) { return std::max(step, (int)std::lround(v / step) * step); }

    int count_of(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it != p.slots.end() ? std::max<int>(0, it->count) : 0;
    }

    int room_for(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        if (it != p.slots.end()) return std::max(0, 200 - (int)it->count);
        return ((int)p.slots.size() < p.slot_size) ? 200 : 0;
    }

    bool valid_item(int id) { return id > 0 && id < (int)items.size(); }

    /* Farmable blocks and their seeds: what Crazy Jim asks for */
    const std::vector<short> &deliver_pool()
    {
        static const std::vector<short> pool = [] {
            std::vector<short> out{};
            for (const ::item &it : items)
            {
                if ((it.type != type::FOREGROUND && it.type != type::BACKGROUND) || (it.cat & CAT_UNTRADEABLE)) continue;
                if (it.rarity < 2 || it.rarity > 40 || it.id + 1 >= (int)items.size()) continue;
                if (items[it.id + 1].type != type::SEED) continue;
                out.push_back((short)it.id);
                out.push_back((short)(it.id + 1));
            }
            return out;
        }();
        return pool;
    }

    /* Seeds of farmable blocks, by rarity: the seed prizes */
    const std::vector<short> &seed_pool()
    {
        static const std::vector<short> pool = [] {
            std::vector<short> out{};
            for (const ::item &it : items)
            {
                if (it.type != type::SEED || it.id == 0 || (it.cat & CAT_UNTRADEABLE)) continue;
                const ::item &block = items[it.id - 1];
                if ((block.type != type::FOREGROUND && block.type != type::BACKGROUND) || block.rarity < 1 || block.rarity > 100) continue;
                out.push_back((short)it.id);
            }
            std::ranges::stable_sort(out, {}, [](short id) { return items[id - 1].rarity; });
            return out;
        }();
        return pool;
    }

    std::string goal_text(const ::life_goal &g)
    {
        switch (g.kind)
        {
            case SMASH_BLOCKS:   return std::format("Smash {} blocks", g.target);
            case SMASH_RARITY:   return std::format("Smash {} rarity of blocks", g.target);
            case HARVEST_RARITY: return std::format("Harvest {} rarity from trees", g.target);
            case PLANT_RARITY:   return std::format("Plant {} rarity of seeds", g.target);
            case PROVIDERS:      return std::format("Harvest {} providers", g.target);
            case EARN_XP:        return std::format("Earn {} XP", g.target);
            case DELIVER_ITEMS:  return std::format("Deliver {} {}", g.target, items[g.item].raw_name);
            case DELIVER_GEMS:   return std::format("Deliver {} Gems", g.target);
            default:             return "";
        }
    }

    short goal_icon(const ::life_goal &g)
    {
        switch (g.kind)
        {
            case SMASH_BLOCKS:   return 18;   // @note Fist
            case SMASH_RARITY:   return 2;    // @note Dirt
            case HARVEST_RARITY:
            case PLANT_RARITY:   return 3;    // @note Dirt Seed
            case PROVIDERS:      return 872;  // @note Chicken
            case EARN_XP:        return 1488; // @note Experience Potion
            case DELIVER_ITEMS:  return g.item;
            case DELIVER_GEMS:   return 112;  // @note Gems
            default:             return CRAZY_JIM;
        }
    }

    std::string prize_text(const ::life_goal &g)
    {
        switch (g.prize)
        {
            case PRIZE_GEMS:  return std::format("{} Gems", g.amount);
            case PRIZE_XP:    return std::format("{} XP", g.amount);
            case PRIZE_SEEDS: return std::format("{} {}", g.amount, items[g.prize_item].raw_name);
            default:          return "";
        }
    }

    /* A new goal: a kind the other two slots don't have; harder and better paid with more Awesomeness */
    ::life_goal roll_goal(int awesomeness, const std::array<::life_goal, 3> &others)
    {
        const double harder = 1.0 + awesomeness / 50.0, better = 1.0 + awesomeness / 25.0;
        ::life_goal g{};
        do g.kind = (u_char)roll(SMASH_BLOCKS, DELIVER_GEMS);
        while (std::ranges::any_of(others, [&](const ::life_goal &o) { return o.kind == g.kind; }));

        switch (g.kind)
        {
            case SMASH_BLOCKS:   g.target = round_to(roll(100, 250) * harder, 10); break;
            case SMASH_RARITY:   g.target = round_to(roll(800, 2000) * harder, 50); break;
            case HARVEST_RARITY: g.target = round_to(roll(400, 1200) * harder, 50); break;
            case PLANT_RARITY:   g.target = round_to(roll(400, 1200) * harder, 50); break;
            case PROVIDERS:      g.target = round_to(roll(10, 30) * harder, 1); break;
            case EARN_XP:        g.target = round_to(roll(300, 1000) * harder, 50); break;
            case DELIVER_GEMS:   g.target = round_to(roll(500, 2000) * harder, 50); break;
            case DELIVER_ITEMS:
            {
                const std::vector<short> &pool = deliver_pool();
                if (pool.empty()) { g.kind = SMASH_BLOCKS; g.target = 100; break; }
                g.item = pool[roll(0, (int)pool.size() - 1)];
                const ::item &it = items[g.item];
                const int rarity = std::max<int>(1, it.type == type::SEED ? items[g.item - 1].rarity : it.rarity);
                g.target = std::clamp((int)std::lround(320.0 / (rarity + 4) * (1.0 + awesomeness / 100.0)), 5, 200);
                break;
            }
        }

        g.prize = (u_char)roll(PRIZE_GEMS, PRIZE_SEEDS);
        if (g.prize == PRIZE_SEEDS)
        {
            /* The rarer seeds open up with Awesomeness */
            const std::vector<short> &pool = seed_pool();
            const int cap = 10 + awesomeness;
            const auto end = std::ranges::find_if(pool, [&](short id) { return items[id - 1].rarity > cap; });
            const int n = (int)std::distance(pool.begin(), end);
            if (n > 0)
            {
                g.prize_item = pool[roll(std::max(0, n - 40), n - 1)];
                g.amount = roll(3, 10);
            }
            else g.prize = PRIZE_GEMS;
        }
        if (g.prize == PRIZE_GEMS) g.amount = round_to(roll(100, 400) * better, 10);
        if (g.prize == PRIZE_XP)   g.amount = round_to(roll(150, 500) * better, 10);
        return g;
    }

    /* Empty slots and goals finished before today get a new goal */
    void refresh_goals(::peer &p)
    {
        const int day = today();
        for (std::size_t i = 0; i < p.life.goals.size(); ++i)
        {
            ::life_goal &g = p.life.goals[i];
            if (g.kind != NONE && (g.done_day == 0 || g.done_day >= day)) continue;
            std::array<::life_goal, 3> others = p.life.goals;
            others[i] = {};
            g = roll_goal(p.life.awesomeness, others);
        }
    }

    /* Royal Grow Pass (Growtopia): every Daily Bonus is open, whatever the Awesomeness */
    int bonus_awesomeness(const ::peer &p) { return royal_pass(p) ? 100 : p.life.awesomeness; }

    bool life_bonus_ready(const ::peer &p)
    {
        return bonus_awesomeness(p) >= 60 && p.life.life_day != today() &&
               std::ranges::all_of(p.life.goals, [](const ::life_goal &g) { return g.kind != NONE && g.done_day != 0; });
    }

    /* Life Bonus (60%): a Growtoken for finishing all three goals */
    void life_bonus(ENetEvent &event, ::peer &p)
    {
        if (!life_bonus_ready(p)) return;
        if (room_for(p, GROWTOKEN) < 1)
            return backpack_full(event, GROWTOKEN, "Make room and claim the Life Bonus from Crazy Jim's Life Goals.");
        p.life.life_day = today();
        modify_item_inventory(event, ::slot(GROWTOKEN, 1));
        on::ConsoleMessage(event.peer, "`2Life Bonus!`` You finished all 3 Life Goals and got a `2Growtoken``!");
        send_varlist(event.peer, { "OnTalkBubble", p.netid, "`2Life Bonus!`` +1 Growtoken", 0u, 1u });
        grow_pass_earn(p, PASS_DAILY_BONUS); // @note every Daily Bonus is 10 Grow Pass Points
        life::growtoken_earned(event);
    }

    void complete(ENetEvent &event, ::peer &p, ::life_goal &g)
    {
        g.done_day = today(); // @note first: a nested XP prize cannot finish it twice
        g.progress = g.target;
        p.life.awesomeness = std::min(100, p.life.awesomeness + 1);

        std::string got = prize_text(g);
        switch (g.prize)
        {
            case PRIZE_GEMS: p.gems += g.amount; on::SetBux(event); break;
            case PRIZE_SEEDS:
                if (room_for(p, g.prize_item) >= g.amount) modify_item_inventory(event, ::slot(g.prize_item, (short)g.amount));
                else
                {
                    const int gems = g.amount * 50;
                    p.gems += gems;
                    on::SetBux(event);
                    got = std::format("{} Gems (no room for the seeds)", gems);
                    backpack_full(event, g.prize_item, "Your Life Goal reward was paid in Gems instead.");
                }
                break;
            default: break;
        }
        on::ConsoleMessage(event.peer, std::format("`2Life Goal complete!`` {} - you got `2{}`` and are now `2{}%`` awesome!", goal_text(g), got, p.life.awesomeness));
        send_varlist(event.peer, { "OnTalkBubble", p.netid, "`2Life Goal complete!``", 0u, 1u });
        send_varlist(event.peer, { "OnPlayPositioned", "audio/piano_nice.wav" }, p.netid);
        if (g.prize == PRIZE_XP) p.add_xp(event, (u_short)g.amount);
        grow_pass_earn(p, PASS_LIFE_GOAL); // @note 20 Grow Pass Points per Life Goal
        life_bonus(event, p);
    }

    void progress(ENetEvent &event, u_char kind, int amount)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        if (!p || amount <= 0 || p->growid.empty()) return;
        refresh_goals(*p);
        for (::life_goal &g : p->life.goals)
        {
            if (g.kind != kind || g.done_day != 0) continue;
            g.progress = (int)std::min<long long>((long long)g.progress + amount, g.target);
            if (g.progress >= g.target) complete(event, *p, g);
        }
    }

    void deliver(ENetEvent &event, ::peer &p, std::size_t i)
    {
        refresh_goals(p);
        if (i >= p.life.goals.size()) return;
        ::life_goal &g = p.life.goals[i];
        if (g.done_day != 0) return;
        const int need = g.target - g.progress;
        int give = 0;
        if (g.kind == DELIVER_GEMS)
        {
            give = std::min(need, std::max(0, p.gems));
            if (give <= 0) return;
            p.gems -= give;
            on::SetBux(event);
            on::ConsoleMessage(event.peer, std::format("`wYou shoved `2{} Gems`` through the phone.``", give));
        }
        else if (g.kind == DELIVER_ITEMS)
        {
            give = std::min(need, count_of(p, g.item));
            if (give <= 0) return;
            modify_item_inventory(event, ::slot(g.item, (short)-give));
            on::ConsoleMessage(event.peer, std::format("`wYou shoved `2{} {}`` through the phone.``", give, items[g.item].raw_name));
        }
        else return;
        g.progress += give;
        if (g.progress >= g.target) complete(event, p, g);
        p.persist();
    }

    void show_bonuses(ENetEvent &event)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        struct bonus { int pct; const char *name; const char *text; bool here; };
        static constexpr bonus list[]{
            { 5, "Gem Bonus", "Earn [level x 10] Gems in a day for [level] bonus Gems", true },
            { 10, "Fish Bonus", "Double fish for your first catch", false },
            { 15, "Surgery Bonus", "Double prize for your first surgery", false },
            { 20, "Geiger Bonus", "Double prize for your first Geiger Counter find", false },
            { 25, "Super Bonus", "Double prize for your first villain defeated", false },
            { 30, "Token Bonus", "1,000 XP with your first Growtoken of the day", true },
            { 35, "Lobster Bonus", "Double items in your first Lobster Trap", false },
            { 40, "Wolf Bonus", "Double prize for your first Wolfworld", false },
            { 45, "Pet Bonus", "A bonus Pet Trainer Medal for your first pet battle", false },
            { 50, "Synth Bonus", "Double prize for your first Chemsynth", false },
            { 55, "Cooking Bonus", "A Mac n' Cheese Star for your first meal cooked", false },
            { 60, "Life Bonus", "A Growtoken for finishing all 3 Life Goals", true },
            { 65, "Mega Bonus", "2 Growtokens for earning all the other Daily Bonuses", false },
        };
        const int day = today();
        ::create_dialog d{};
        d.set_default_color("`o")
            .add_label_with_icon("big", "`wDaily Bonuses``", CRAZY_JIM)
            .add_textbox(std::format("The more awesome you are, the more Daily Bonuses you get - once a day each. You are `2{}%`` awesome.", p->life.awesomeness))
            .add_spacer("small");
        for (const bonus &b : list)
        {
            std::string state{};
            if (!b.here) state = "`8not in OldGrowtopia yet``";
            else if (bonus_awesomeness(*p) < b.pct) state = std::format("`4needs {}% Awesomeness``", b.pct);
            else
            {
                const bool used = (b.pct == 5 && p->life.gem_day == day) || (b.pct == 30 && p->life.token_day == day) || (b.pct == 60 && p->life.life_day == day);
                state = used ? "`2earned today``" : "`2ready``";
            }
            d.add_textbox(std::format("`w{}`` ({}%): {} - {}", b.name, b.pct, b.text, state));
        }
        d.add_spacer("small")
            .add_button("goals", "Back");
        send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("phone_lifegoals", "Hang Up", "") });
    }
}

/* ------------------------------ saved state ------------------------------ */

std::string life_state::encode() const
{
    std::string out = std::format("1|{}|{}|{}|{}|{}|{}", awesomeness, life_day, token_day, gem_day, gems_day, gems_today);
    for (const ::life_goal &g : goals)
        out += std::format("|{},{},{},{},{},{},{},{}", (int)g.kind, g.target, g.progress, g.item, (int)g.prize, g.amount, g.prize_item, g.done_day);
    out += std::format("|{}", paw_day); // @note after the three goals (older saves end with them)
    return out;
}

void life_state::decode(const std::string &text)
{
    *this = {};
    const std::vector<std::string> parts = readch(text, '|');
    if (parts.size() < 7 || parts[0] != "1") return;
    awesomeness = std::clamp(atoi(parts[1].c_str()), 0, 100);
    life_day = atoi(parts[2].c_str());
    token_day = atoi(parts[3].c_str());
    gem_day = atoi(parts[4].c_str());
    gems_day = atoi(parts[5].c_str());
    gems_today = std::max(0, atoi(parts[6].c_str()));
    for (std::size_t i = 0; i < goals.size() && 7 + i < parts.size(); ++i)
    {
        const std::vector<std::string> f = readch(parts[7 + i], ',');
        if (f.size() < 8) continue;
        ::life_goal g{};
        g.kind = (u_char)std::clamp(atoi(f[0].c_str()), 0, (int)KIND_END - 1);
        g.target = std::max(1, atoi(f[1].c_str()));
        g.progress = std::clamp(atoi(f[2].c_str()), 0, g.target);
        g.item = (short)atoi(f[3].c_str());
        g.prize = (u_char)std::clamp(atoi(f[4].c_str()), (int)PRIZE_GEMS, (int)PRIZE_SEEDS);
        g.amount = std::clamp(atoi(f[5].c_str()), 0, 100'000);
        g.prize_item = (short)atoi(f[6].c_str());
        g.done_day = std::max(0, atoi(f[7].c_str()));
        if (g.kind == DELIVER_ITEMS && !valid_item(g.item)) continue; // @note an unknown item: a new goal is rolled
        if (g.prize == PRIZE_SEEDS && !valid_item(g.prize_item)) g.prize = PRIZE_GEMS;
        goals[i] = g;
    }
    if (parts.size() > 7 + goals.size()) paw_day = std::max(0, atoi(parts[7 + goals.size()].c_str()));
}

/* ------------------------------ progress hooks ------------------------------ */

/*
  The same hooks count the achievements (achievements.cpp), the Legendary
  Quest's steps (legendary.cpp) and the Seed Diary.
*/
void life::smashed(ENetEvent &event, const ::item &item)
{
    progress(event, SMASH_BLOCKS, 1);
    if (item.rarity > 0 && item.rarity < 999) progress(event, SMASH_RARITY, item.rarity);
    bump_stat(*event.peer, stat::SMASHED);
    legend_track(*event.peer, legend_act::SMASH, 1);
    if (item.rarity > 0 && item.rarity < 999)
    {
        bump_stat(*event.peer, stat::SMASH_RARITY, item.rarity);
        legend_track(*event.peer, legend_act::SMASH_RARITY, item.rarity);
    }
}

void life::harvested(ENetEvent &event, const ::item &seed)
{
    if (seed.rarity > 0 && seed.rarity < 999) progress(event, HARVEST_RARITY, seed.rarity);
    bump_stat(*event.peer, stat::HARVESTED);
    if (seed.rarity > 0 && seed.rarity < 999)
    {
        bump_stat(*event.peer, stat::FRUIT_RARITY, seed.rarity);
        legend_track(*event.peer, legend_act::FRUIT_RARITY, seed.rarity);
    }
}

void life::planted(ENetEvent &event, const ::item &seed)
{
    if (seed.rarity > 0 && seed.rarity < 999) progress(event, PLANT_RARITY, seed.rarity);
    ::peer *p = static_cast<::peer*>(event.peer->data);
    /* Seed Diary: every kind of seed planted is logged (Novice / Pro / Expert Botanist) */
    if (p && p->profile.log_seed((short)seed.id))
    {
        on::ConsoleMessage(event.peer, std::format("`2Seed Diary:`` `w{}`` logged! (`w{}`` seeds logged)", seed.raw_name, p->profile.seeds_logged()));
        check_achievements(*event.peer);
    }
    if (seed.rarity > 0 && seed.rarity < 999)
    {
        bump_stat(*event.peer, stat::PLANT_RARITY, seed.rarity);
        legend_track(*event.peer, legend_act::PLANT_RARITY, seed.rarity);
    }
}

void life::provider(ENetEvent &event)
{
    progress(event, PROVIDERS, 1);
    bump_stat(*event.peer, stat::PROVIDERS);
    legend_track(*event.peer, legend_act::PROVIDERS, 1);
}

void life::xp(ENetEvent &event, int amount)
{
    progress(event, EARN_XP, amount);
    bump_stat(*event.peer, stat::XP_EARNED, amount);
    legend_track(*event.peer, legend_act::XP, amount);
}

void life::gems_picked(ENetEvent &event, int amount)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || amount <= 0) return;
    const int day = today();
    if (p->life.gems_day != day) { p->life.gems_day = day; p->life.gems_today = 0; }
    p->life.gems_today = (int)std::min<long long>((long long)p->life.gems_today + amount, 1'000'000'000);
    if (bonus_awesomeness(*p) < 5 || p->life.gem_day == day) return;
    const int level = p->level.front();
    if (p->life.gems_today < level * 10) return;
    p->life.gem_day = day;
    p->gems += level;
    on::SetBux(event);
    on::ConsoleMessage(event.peer, std::format("`2Gem Bonus!`` You earned {} Gems today and got `2{}`` bonus Gems.", level * 10, level));
    grow_pass_earn(*p, PASS_DAILY_BONUS);
}

void life::growtoken_earned(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    bump_stat(*event.peer, stat::TOKENS);
    legend_track(*event.peer, legend_act::TOKENS, 1);
    if (!p || bonus_awesomeness(*p) < 30 || p->life.token_day == today()) return;
    p->life.token_day = today();
    on::ConsoleMessage(event.peer, "`2Token Bonus!`` Your first Growtoken today came with `21,000 XP``.");
    grow_pass_earn(*p, PASS_DAILY_BONUS);
    p->add_xp(event, 1000);
}

/* ------------------------------ phone windows ------------------------------ */

void life::show_goals(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    refresh_goals(*p);
    ::create_dialog d{};
    d.set_default_color("`o")
        .add_label_with_icon("big", "`wCrazy Jim's Life Goals``", CRAZY_JIM)
        .add_textbox(std::format("You are `2{}%`` awesome! Every Life Goal you finish makes you 1% more awesome - and the more awesome you are, the harder my goals and the better my prizes. Unfinished goals wait for you; finished ones are replaced at midnight (UTC).", p->life.awesomeness))
        .add_spacer("small");
    for (std::size_t i = 0; i < p->life.goals.size(); ++i)
    {
        const ::life_goal &g = p->life.goals[i];
        d.add_label_with_icon("small", std::format("`w{}``", goal_text(g)), goal_icon(g));
        if (g.done_day != 0)
            d.add_smalltext(std::format("`2Done!`` You got {}. A new goal comes at midnight (UTC).", prize_text(g)));
        else
        {
            d.add_smalltext(std::format("Progress: `w{}/{}`` - Prize: `2{}``", g.progress, g.target, prize_text(g)));
            const int need = g.target - g.progress;
            if (g.kind == DELIVER_GEMS && p->gems > 0)
                d.add_button(std::format("deliver_{}", i), std::format("`wDeliver {} Gems``", std::min(need, p->gems)));
            if (g.kind == DELIVER_ITEMS && count_of(*p, g.item) > 0)
                d.add_button(std::format("deliver_{}", i), std::format("`wDeliver {} {}``", std::min(need, count_of(*p, g.item)), items[g.item].raw_name));
        }
        d.add_spacer("small");
    }
    if (life_bonus_ready(*p))
        d.add_button("claimlife", "`2Claim the Life Bonus`` (1 Growtoken)");
    d.add_button("bonuses", "`wDaily Bonuses``")
        .add_button("back", "Back");
    send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("phone_lifegoals", "Hang Up", "") });
}

void life::goals_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "bonuses") return show_bonuses(event);
    if (clicked == "goals") return show_goals(event);
    if (clicked == "back") return show_crazy_jim_menu(event);
    if (clicked == "claimlife") { life_bonus(event, *p); p->persist(); return show_goals(event); }
    if (clicked.size() == 9 && clicked.starts_with("deliver_"))
    {
        deliver(event, *p, (std::size_t)(clicked[8] - '0'));
        return show_goals(event);
    }
}
