#include "pch.hpp"
#include "tools/social.hpp"
#include "tools/security.hpp"
#include "tools/market_price.hpp"
#include "tools/site_role.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "onVariant/SetClothing.hpp"
#include "onVariant/NameChanged.hpp"
#include "commands/moderate.hpp"
#include "commands/msg.hpp"
#include "action/join_request.hpp"
#include "action/quit_to_exit.hpp"
#include "action/consumables.hpp"
#include "achievements.hpp"
#include "vending.hpp" // @note inventory_room()

#include "wrench_menu.hpp"

namespace
{
    constexpr short WORLD_LOCK = 242, DIAMOND_LOCK = 1796, BLUE_GEM_LOCK = 7188;
    constexpr short TRADE_SCAN = 13816, TRADE_SCAN_CREDIT = 13818;
    constexpr int SEED_PAGE = 60;

    ::peer &me(ENetEvent &event) { return *static_cast<::peer*>(event.peer->data); }

    void dialog(ENetEvent &event, const std::string &d) { send_varlist(event.peer, { "OnDialogRequest", d }); }

    std::string clean(std::string s, std::size_t max)
    {
        std::erase_if(s, [](char c) { return c == '|' || c == '\n' || c == '\r'; });
        if (s.size() > max) s.resize(max);
        return s;
    }

    long long carried(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : it->count;
    }

    bool fits(const ::peer &p, short id, int count)
    {
        const bool new_slot = std::ranges::find(p.slots, id, &::slot::id) == p.slots.end();
        return inventory_room(p, id) >= count && !(new_slot && (int)p.slots.size() >= p.slot_size);
    }

    /* ------------------------------ Set Online Status ------------------------------ */

    /* The client looks up these three checkboxes by name and treats them as one choice */
    void show_online_status(ENetEvent &event)
    {
        const ::peer &p = me(event);
        dialog(event, std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wSet Online Status``|left|1366|\n"
            "add_spacer|small|\n"
            "add_textbox|Let your friends know if you're around. Your status shows in their friends list.|left|\n"
            "add_checkbox|checkbox_status_online|`2Online``|{}\n"
            "add_checkbox|checkbox_status_busy|`6Busy``|{}\n"
            "add_checkbox|checkbox_status_away|`4Away``|{}\n"
            "add_quick_exit|\n"
            "end_dialog|set_online_status|Cancel|OK|\n",
            p.profile.online_status == 0 ? 1 : 0, p.profile.online_status == 1 ? 1 : 0, p.profile.online_status == 2 ? 1 : 0));
    }

    /* ------------------------------ Personalize Player Profile ------------------------------ */

    void show_personalize(ENetEvent &event)
    {
        const ::peer &p = me(event);
        auto shown = [&](u_int bit) { return (p.profile.hide & bit) ? 0 : 1; };
        dialog(event, std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wPersonalize Player Profile``|left|18|\n"
            "add_spacer|small|\n"
            "add_textbox|Choose what other players see when they wrench you.|left|\n"
            "add_checkbox|show_level|Show my Level|{}\n"
            "add_checkbox|show_achievements|Show my Achievements|{}\n"
            "add_checkbox|show_account_age|Show my Account Age|{}\n"
            "add_checkbox|show_guild|Show my Guild|{}\n"
            "add_checkbox|show_world|Show the world I'm in to friends|{}\n"
            "add_quick_exit|\n"
            "end_dialog|personalize_profile|Cancel|Save|\n",
            shown(HIDE_LEVEL), shown(HIDE_ACHIEVEMENTS), shown(HIDE_ACCOUNT_AGE), shown(HIDE_GUILD), shown(HIDE_WORLD)));
    }

    /* ------------------------------ Wardrobe ------------------------------ */

    std::string outfit_text(const std::array<short, 10> &o)
    {
        std::string out{};
        int n = 0;
        for (short id : o)
            if (id > 0) out += std::format("{}`w{}``", n++ ? ", " : "", id_to_item(id).raw_name);
        return n ? out : std::string{"`8(empty)``"};
    }

    void show_wardrobe(ENetEvent &event)
    {
        const ::peer &p = me(event);
        std::string d =
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wWardrobe``|left|1462|\n"
            "add_spacer|small|\n"
            "add_textbox|Save what you're wearing and put a whole outfit on with one button. Only clothes in your backpack can be worn.|left|\n";
        for (int i = 0; i < WARDROBE_OUTFITS; ++i)
        {
            const auto &o = p.profile.wardrobe[i];
            const bool empty = std::ranges::all_of(o, [](short id) { return id <= 0; });
            d += std::format("add_spacer|small|\nadd_label|small|`wOutfit {}``|left|\nadd_smalltext|{}|left|\n", i + 1, outfit_text(o));
            d += std::format("add_button|save_{}|Save what I'm wearing|noflags|0|0|\n", i);
            if (!empty) d += std::format("add_button|wear_{}|`2Wear this outfit``|noflags|0|0|\nadd_button|clear_{}|Clear|noflags|0|0|\n", i, i);
        }
        d += "add_quick_exit|\nend_dialog|wardrobe|Close||\n";
        dialog(event, d);
    }

    /* ------------------------------ Notebook ------------------------------ */

    void show_notebook(ENetEvent &event)
    {
        const ::peer &p = me(event);
        std::string text = p.profile.notebook;
        std::ranges::replace(text, '\n', ' ');
        dialog(event, std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wNotebook``|left|1426|\n"
            "add_spacer|small|\n"
            "add_textbox|Your own notes - only you can read them.|left|\n"
            "add_text_box_input|notes||{}|{}|10|\n"
            "add_quick_exit|\n"
            "end_dialog|notebook|Cancel|Save|\n", clean(text, NOTEBOOK_MAX), NOTEBOOK_MAX));
    }

    /* ------------------------------ Seed Diary ------------------------------ */

    void show_seed_diary(ENetEvent &event, int page)
    {
        const ::peer &p = me(event);
        std::vector<short> logged{};
        for (int id = 1; id < (int)items.size(); ++id)
            if (p.profile.seed_logged((short)id)) logged.push_back((short)id);
        int all = 0;
        for (const ::item &it : items) if (it.type == type::SEED && !it.raw_name.starts_with("null_item")) ++all;
        const int pages = std::max(1, ((int)logged.size() + SEED_PAGE - 1) / SEED_PAGE);
        page = std::clamp(page, 0, pages - 1);
        std::string d = std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wSeed Diary``|left|3|\n"
            "add_spacer|small|\n"
            "add_textbox|Every kind of seed you plant is logged here. You have logged `w{}`` of `w{}`` seeds.|left|\n"
            "add_smalltext|Novice Botanist at 15, Pro Botanist at 200, Expert Botanist at 800.|left|\n"
            "add_spacer|small|\n", logged.size(), all);
        if (logged.empty()) d += "add_textbox|`8Plant a seed to start your diary!``|left|\n";
        for (int i = page * SEED_PAGE; i < std::min<int>((int)logged.size(), (page + 1) * SEED_PAGE); ++i)
            d += std::format("add_button_with_icon|seed_{0}|`w{1}``|staticBlueFrame|{0}||\n", logged[i], id_to_item(logged[i]).raw_name);
        if (!logged.empty()) d += "add_button_with_icon||END_LIST|noflags|0||\n";
        if (page > 0) d += "add_button|prev_page|`wPrevious Page``|noflags|0|0|\n";
        if (page + 1 < pages) d += "add_button|next_page|`wNext Page``|noflags|0|0|\n";
        d += std::format("embed_data|page|{}\nadd_quick_exit|\nend_dialog|seed_diary|Close||\n", page);
        dialog(event, d);
    }

    /* ------------------------------ Growmojis ------------------------------ */

    void show_growmojis(ENetEvent &event)
    {
        static constexpr std::pair<const char*, const char*> CODES[] = {
            { "wl", "World Lock" }, { "yes", "Yes" }, { "no", "No" }, { "love", "Love" }, { "oops", "Oops" }, { "shy", "Shy" },
            { "wink", "Wink" }, { "tongue", "Tongue" }, { "agree", "Agree" }, { "sleep", "Sleep" }, { "punch", "Punch" },
            { "music", "Music" }, { "build", "Build" }, { "megaphone", "Megaphone" }, { "sigh", "Sigh" }, { "mad", "Mad" },
            { "wow", "Wow" }, { "dance", "Dance" }, { "see-no-evil", "See No Evil" }, { "bheart", "Broken Heart" },
            { "heart", "Heart" }, { "grow", "Grow" }, { "gems", "Gems" }, { "kiss", "Kiss" }, { "gtoken", "Growtoken" },
            { "lol", "LOL" }, { "smile", "Smile" }, { "cool", "Cool" }, { "cry", "Cry" }, { "vend", "Vend" }, { "bunny", "Bunny" },
            { "cactus", "Cactus" }, { "pine", "Super Pineapple" }, { "peace", "Peace Sign" }, { "terror", "Terrified Face" },
            { "troll", "Trollface" }, { "evil", "Evil Devil" }, { "fireworks", "Fireworks" }, { "football", "Football" },
            { "alien", "Alien" }, { "party", "Party" }, { "pizza", "Pizza" }, { "clap", "Clapping Hands" }, { "song", "Songpyeon" },
            { "ghost", "Ghost" }, { "nuke", "Nuke" }, { "halo", "Halo" }, { "turkey", "Turkey" }, { "gift", "Gift" },
            { "cake", "Cake" }, { "heartarrow", "Heart with Arrow" }, { "lucky", "Lucky Token" }, { "shamrock", "Shamrock" },
            { "grin", "Grin" }, { "ill", "Ill" }, { "eyes", "Eyes" }, { "weary", "Weary" }, { "moyai", "Moyai" }, { "plead", "Pleading" },
        };
        std::string d =
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wGrowmojis``|left|5770|\n"
            "add_spacer|small|\n"
            "add_textbox|Type a Growmoji's code in chat to use it - for example `w(wl)``. All of these are unlocked for you:|left|\n"
            "add_spacer|small|\n";
        for (const auto &[code, name] : CODES) d += std::format("add_smalltext|`w({})``  {}|left|\n", code, name);
        d += "add_quick_exit|\nend_dialog|growmojis|Close||\n";
        dialog(event, d);
    }

    /* ------------------------------ Marvelous Missions ------------------------------ */

    struct mission
    {
        const char *name;
        int needs;                                       // @note the mission that unlocks it (-1 = none)
        std::vector<std::pair<short, short>> items;      // @note item, count
        std::vector<short> prize;
    };
    const mission MISSIONS[] = {
        { "Myths and Legends : Finding the Swamp Monster", -1, { {3166, 1}, {7428, 1}, {10028, 2}, {10030, 2}, {8390, 200}, {6984, 100} }, { 10692, 10690 } },
        { "Myths and Legends : Here come the Shady Agents", 0, { {9734, 1}, {1150, 1}, {7948, 1}, {8394, 200}, {1954, 100}, {2035, 10} }, { 10686 } },
        { "Myths and Legends : The Search for Nessie", 0, { {10248, 1}, {9442, 1}, {4828, 1}, {7996, 1}, {822, 200}, {2974, 10} }, { 10688 } },
        { "Myths and Legends : Mothman Rising", 1, { {10680, 1}, {6818, 1}, {7350, 1}, {9610, 1}, {1206, 1}, {10726, 1} }, { 10684 } },
        { "Myths and Legends : The Menace of the Mini Minokawa", 2, { {9430, 1}, {10578, 1}, {6842, 1}, {2856, 100}, {1834, 100}, {2722, 1} }, { 10694 } },
        { "Myths and Legends : The Eye of the Heavens", 4, { {2714, 200}, {7044, 2}, {11098, 2}, {9690, 200}, {10676, 5}, {10144, 10} }, { 11120 } },
    };

    bool mission_done(const ::peer &p, int i) { return (p.profile.missions >> i) & 1u; }
    bool mission_open(const ::peer &p, int i) { return MISSIONS[i].needs < 0 || mission_done(p, MISSIONS[i].needs); }

    void show_missions(ENetEvent &event)
    {
        const ::peer &p = me(event);
        std::string d =
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wMarvelous Missions``|left|10692|\n"
            "add_spacer|small|\n"
            "add_textbox|Submit the items a mission asks for to win its prize. Each prize can be claimed only once.|left|\n";
        for (int i = 0; i < (int)std::size(MISSIONS); ++i)
        {
            const mission &m = MISSIONS[i];
            d += std::format("add_spacer|small|\nadd_label_with_icon|small|{}{}``|left|{}|\n", mission_done(p, i) ? "`2" : mission_open(p, i) ? "`w" : "`8", m.name, m.prize.front());
            if (!mission_open(p, i)) { d += std::format("add_smalltext|`8Unlocks after \"{}\".``|left|\n", MISSIONS[m.needs].name); continue; }
            if (mission_done(p, i)) { d += "add_smalltext|`2Completed!``|left|\n"; continue; }
            bool ready = true;
            for (const auto &[id, n] : m.items)
            {
                const long long have = carried(p, id);
                ready = ready && have >= n;
                d += std::format("add_smalltext|{}{} x `w{}`` ({}/{})``|left|\n", have >= n ? "`2" : "`o", n, id_to_item(id).raw_name, std::min<long long>(have, n), n);
            }
            std::string prize{};
            for (short id : m.prize) prize += std::format("{}`w{}``", prize.empty() ? "" : " and ", id_to_item(id).raw_name);
            d += std::format("add_smalltext|Prize: {}|left|\n", prize);
            if (ready) d += std::format("add_button|submit_{}|`2Submit``|noflags|0|0|\n", i);
        }
        d += "add_quick_exit|\nend_dialog|marvelous_missions|Close||\n";
        dialog(event, d);
    }

    void submit_mission(ENetEvent &event, int i)
    {
        ::peer &p = me(event);
        if (i < 0 || i >= (int)std::size(MISSIONS) || mission_done(p, i) || !mission_open(p, i)) return;
        const mission &m = MISSIONS[i];
        for (const auto &[id, n] : m.items) if (carried(p, id) < n) return show_missions(event);
        for (short id : m.prize) if (!fits(p, id, 1)) return backpack_full(event, id, "Make room for the prize, then submit again.");
        for (const auto &[id, n] : m.items) modify_item_inventory(event, ::slot(id, (short)-n));
        for (short id : m.prize) modify_item_inventory(event, ::slot(id, 1));
        p.profile.missions |= 1u << i;
        p.persist();
        security_record(*event.peer, "MARVELOUS_MISSION", std::format("mission={}", m.name), false);
        on::ConsoleMessage(event.peer, std::format("`2Mission complete:`` `w{}``!", m.name));
        show_missions(event);
    }

    /* ------------------------------ Trade-Scan ------------------------------ */

    void show_trade_scan(ENetEvent &event, const std::string &result = {})
    {
        const ::peer &p = me(event);
        dialog(event, std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wTrade-Scan``|left|{}|\n"
            "add_spacer|small|\n"
            "add_textbox|A database of items being traded in the economy. One `wTrade-Scan Credit`` shows the average price of one item. One World Lock buys five credits.|left|\n"
            "add_textbox|You have `w{}`` Trade-Scan Credits.|left|\n"
            "{}"
            "add_spacer|small|\n"
            "add_item_picker|scan_item|`wScan an item``|Choose the item to scan|\n"
            "add_button|buy_credits|Buy 5 credits for 1 World Lock|noflags|0|0|\n"
            "add_quick_exit|\n"
            "end_dialog|trade_scan|Close||\n",
            TRADE_SCAN, carried(p, TRADE_SCAN_CREDIT), result.empty() ? std::string{} : std::format("add_spacer|small|\n{}", result)));
    }

    /* ------------------------------ World Lock Bank ------------------------------ */

    /*
      THE WORLD LOCK BANK keeps the locks that don't fit the backpack's 200 of
      each (website: User.lockBank). OldDice winnings above the limit go into it
      and OldDice bets take from it when the backpack runs out. The game never
      writes the balance itself: a deposit (locks out of the backpack) or a
      withdrawal goes into `wl_bank_moves`, the website settles it within a few
      seconds (src/lib/wl-bank.ts: into the bank, or out of it into the backpack
      through the lock wallet) and mirrors every balance into `peer.site_wl`,
      which this window shows. The website manages the same bank.
    */
    long long site_balance(const ::peer &p)
    {
        const auto rows = social::query(std::format("SELECT site_wl FROM peer WHERE growid='{}' LIMIT 1", social::esc(p.growid)));
        return rows.empty() || rows[0].empty() ? 0 : std::max(0ll, std::atoll(rows[0][0].c_str()));
    }

    std::string recent_moves(const ::peer &p)
    {
        std::string out{};
        for (const auto &r : social::query(std::format("SELECT amount, result FROM wl_bank_moves WHERE growid='{}' ORDER BY id DESC LIMIT 5", social::esc(p.growid))))
        {
            if (r.size() < 2) continue;
            const long long amount = std::atoll(r[0].c_str());
            const int result = std::atoi(r[1].c_str());
            out += std::format("add_smalltext|{} `w{}`` World Locks - {}|left|\n", amount > 0 ? "Deposit" : "Withdrawal", amount > 0 ? amount : -amount,
                result == 1 ? "`2done``" : result == 2 ? "`4refused``" : "`6on its way``");
        }
        return out;
    }

    /* A balance kept in the old game-only bank moves to the website once */
    void migrate_old_bank(ENetEvent &event)
    {
        ::peer &p = me(event);
        if (p.wl_bank <= 0) return;
        const long long amount = p.wl_bank;
        bool saved = false;
        {
            db_transaction tx;
            if (tx)
            {
                p.wl_bank = 0;
                p.persist();
                social::exec(std::format("INSERT INTO wl_bank_moves (growid, amount, created_at) VALUES ('{}', {}, {})", social::esc(p.growid), amount, (long long)std::time(nullptr)));
                social::exec(std::format("UPDATE peer SET site_wl = site_wl + {} WHERE growid='{}'", amount, social::esc(p.growid)));
                saved = tx.commit();
            }
        }
        if (!saved) p.wl_bank = amount;
    }

    /*
      The window: the bank's balance, the backpack (the lock wallet: the same as the website balance,
      site_bridge.cpp sync_locks), and Deposit / Withdraw. A balance left in the old game-only bank
      still moves in once.
    */
    void show_bank(ENetEvent &event, const std::string &note = {})
    {
        migrate_old_bank(event);
        const ::peer &p = me(event);
        const long long wl = carried(p, WORLD_LOCK), dl = carried(p, DIAMOND_LOCK), bgl = carried(p, BLUE_GEM_LOCK);
        const long long bank = site_balance(p);
        /* Website changes still on their way (a full backpack, or a loss waiting for the next locks) */
        long long waiting = 0;
        for (const auto &r : social::query(std::format("SELECT COALESCE(SUM(delta), 0) FROM lock_sync WHERE growid='{}' AND applied_at = 0 AND strict = 0", social::esc(p.growid))))
            if (!r.empty()) waiting = std::atoll(r[0].c_str());
        const std::string waiting_line = waiting > 0
            ? std::format("add_smalltext|`w{}`` World Locks are on their way into your backpack (they move in when there is room).|left|\n", waiting)
            : waiting < 0 ? std::format("add_smalltext|`4{}`` World Locks spent on the website are still owed: they are taken from the next locks you get.``|left|\n", -waiting) : std::string{};
        const std::string moves = recent_moves(p);
        dialog(event, std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wWorld Lock Bank``|left|8878|\n" // @note the Safe Vault's picture, as on the website
            "add_spacer|small|\n"
            "add_textbox|In the bank: `2{}`` World Locks.|left|\n"
            "add_smalltext|In your backpack: `w{}`` World Locks, `w{}`` Diamond Locks, `w{}`` Blue Gem Locks.|left|\n"
            "add_smalltext|A backpack holds at most 200 of each lock: keep the rest here and take them out whenever you need them. You can manage the bank on the website too.|left|\n"
            "{}"
            "add_spacer|small|\n"
            "add_text_input|amount|World Locks:||9|\n"
            "add_button|deposit|Deposit from my backpack|noflags|0|0|\n"
            "add_button|withdraw|Withdraw to my backpack|noflags|0|0|\n"
            "{}{}"
            "add_quick_exit|\n"
            "end_dialog|wl_bank|Close||\n",
            bank, wl, dl, bgl, waiting_line,
            moves.empty() ? std::string{} : "add_spacer|small|\nadd_smalltext|`wRecent:``|left|\n" + moves,
            note.empty() ? std::string{} : std::format("add_textbox|{}|left|\n", note)));
    }

    /* Hands out `wls` as Blue Gem Locks, Diamond Locks and World Locks; false (nothing given) when it doesn't fit */
    bool give_locks(ENetEvent &event, long long wls)
    {
        ::peer &p = me(event);
        const short bgl = (short)std::min<long long>(wls / 10000, 200);
        const short dl = (short)std::min<long long>((wls - bgl * 10000ll) / 100, 200);
        const long long rest = wls - bgl * 10000ll - dl * 100ll;
        if (rest > 200) return false;
        if ((bgl && !fits(p, BLUE_GEM_LOCK, bgl)) || (dl && !fits(p, DIAMOND_LOCK, dl)) || (rest && !fits(p, WORLD_LOCK, (int)rest))) return false;
        if (bgl) modify_item_inventory(event, ::slot(BLUE_GEM_LOCK, bgl));
        if (dl) modify_item_inventory(event, ::slot(DIAMOND_LOCK, dl));
        if (rest) modify_item_inventory(event, ::slot(WORLD_LOCK, (short)rest));
        return true;
    }

    void bank_move(ENetEvent &event, bool deposit, long long amount)
    {
        ::peer &p = me(event);
        if (amount <= 0 || amount > 10'000'000) return show_bank(event, "`4Enter an amount of World Locks.``");
        if (p.trade_with != 0) return show_bank(event, "`4Finish your trade first.``");
        const std::string who = social::esc(p.growid);
        if (!deposit)
        {
            if (amount > site_balance(p)) return show_bank(event, "`4You don't have that many World Locks.``");
            bool saved = false;
            {
                db_transaction tx;
                if (tx)
                {
                    social::exec(std::format("INSERT INTO wl_bank_moves (growid, amount, created_at) VALUES ('{}', {}, {})", who, -amount, (long long)std::time(nullptr)));
                    social::exec(std::format("UPDATE peer SET site_wl = GREATEST(0, site_wl - {}) WHERE growid='{}'", amount, who)); // @note reserved until the website settles it
                    saved = tx.commit();
                }
            }
            if (!saved) return show_bank(event, "`4That could not be saved. Try again.``");
            security_record(*event.peer, "WL_BANK_WITHDRAW", std::format("wls={}", amount), false);
            return show_bank(event, std::format("`2Withdrawing {} World Locks``: they arrive in your backpack in a few seconds (if it has room for them).", amount));
        }
        const long long wl = carried(p, WORLD_LOCK), dl = carried(p, DIAMOND_LOCK), bgl = carried(p, BLUE_GEM_LOCK);
        if (wl + dl * 100 + bgl * 10000 < amount) return show_bank(event, "`4You don't carry that many World Locks.``");
        /* Take World Locks first, then Diamond and Blue Gem Locks, and give the change back */
        const auto before_slots = p.slots;
        long long take_wl = std::min(wl, amount), left = amount - take_wl;
        long long take_dl = std::min(dl, (left + 99) / 100);
        left = std::max(0ll, left - take_dl * 100);
        long long take_bgl = std::min(bgl, (left + 9999) / 10000);
        const long long change = take_wl + take_dl * 100 + take_bgl * 10000 - amount;
        if (take_wl) modify_item_inventory(event, ::slot(WORLD_LOCK, (short)-take_wl));
        if (take_dl) modify_item_inventory(event, ::slot(DIAMOND_LOCK, (short)-take_dl));
        if (take_bgl) modify_item_inventory(event, ::slot(BLUE_GEM_LOCK, (short)-take_bgl));
        auto put_back = [&]() {
            if (take_wl) modify_item_inventory(event, ::slot(WORLD_LOCK, (short)take_wl));
            if (take_dl) modify_item_inventory(event, ::slot(DIAMOND_LOCK, (short)take_dl));
            if (take_bgl) modify_item_inventory(event, ::slot(BLUE_GEM_LOCK, (short)take_bgl));
        };
        if (change > 0 && !give_locks(event, change))
        {
            put_back();
            return show_bank(event, "`4Your change doesn't fit in your backpack - make room first.``");
        }
        bool saved = false;
        {
            db_transaction tx;
            if (tx)
            {
                p.persist();
                social::exec(std::format("INSERT INTO wl_bank_moves (growid, amount, created_at) VALUES ('{}', {}, {})", who, amount, (long long)std::time(nullptr)));
                social::exec(std::format("UPDATE peer SET site_wl = site_wl + {} WHERE growid='{}'", amount, who));
                saved = tx.commit();
            }
        }
        if (!saved)
        {
            p.slots = before_slots;
            send_inventory_state(event);
            return show_bank(event, "`4That could not be saved. Your locks are kept.``");
        }
        security_record(*event.peer, "WL_BANK_DEPOSIT", std::format("wls={}", amount), false);
        show_bank(event, std::format("`2Deposited {} World Locks.``", amount));
    }

    /* ------------------------------ My Worlds ------------------------------ */

    void show_my_worlds(ENetEvent &event, int tab)
    {
        const ::peer &p = me(event);
        tab = std::clamp(tab, 0, 2);
        std::string list{};
        auto add = [&](const std::string &name) {
            if (!name.empty() && list.find(std::format("|go_{}|", name)) == std::string::npos)
                list += std::format("add_button|go_{0}|{0}|noflags|0|0|\n", name);
        };
        /* The tabs of btn_tabs2.rttex, row by row: Locked Worlds, Home World, Favorite Worlds */
        const char *title = tab == 0 ? "Locked Worlds" : tab == 1 ? "Home World" : "Favorite Worlds";
        const char *about = tab == 0 ? "Place a World Lock in a world to lock it. Break your World Lock to unlock a world."
                          : tab == 1 ? "Your home world - set it with /sethome or a World Lock; /home takes you there."
                          : "The worlds you marked as favorites - add the world you are in below.";
        if (tab == 0) for (auto it = p.my_worlds.rbegin(); it != p.my_worlds.rend(); ++it) add(*it);
        else if (tab == 1) add(p.home_world);
        else for (auto it = p.fav_worlds.rbegin(); it != p.fav_worlds.rend(); ++it) add(*it);
        if (list.empty()) list = "add_textbox|`8Nothing here yet.``|left|\n";
        if (tab == 2 && !p.recent_worlds.back().empty() && p.recent_worlds.back() != "EXIT")
        {
            const bool fav = std::ranges::find(p.fav_worlds, p.recent_worlds.back()) != p.fav_worlds.end();
            list += std::format("add_spacer|small|\nadd_button|{}|{} `w{}``|noflags|0|0|\n",
                fav ? "fav_remove" : "fav_add", fav ? "Remove from Favorites:" : "Add to Favorites:", p.recent_worlds.back());
        }
        dialog(event, std::format(
            "set_default_color|`o\n"
            "start_custom_tabs|\n"
            "add_custom_button|myWorldsUiTab_0|image:interface/large/btn_tabs2.rttex;image_size:228,92;frame:{},0;width:0.15;|\n"
            "add_custom_button|myWorldsUiTab_1|image:interface/large/btn_tabs2.rttex;image_size:228,92;frame:{},1;width:0.15;|\n"
            "add_custom_button|myWorldsUiTab_2|image:interface/large/btn_tabs2.rttex;image_size:228,92;frame:{},2;width:0.15;|\n"
            "end_custom_tabs|\n"
            "add_label|big|{}|left|0|\n"
            "add_spacer|small|\n"
            "add_textbox|{}|left|\n"
            "add_spacer|small|\n"
            "{}"
            "add_spacer|small|\n"
            "end_dialog|worlds_list||Back|\n"
            "add_quick_exit|\n",
            tab == 0 ? 1 : 0, tab == 1 ? 1 : 0, tab == 2 ? 1 : 0, title, about, list));
    }

    /** Favorite Worlds: adds or removes the world the player is in, then shows the tab again. */
    void toggle_favorite(ENetEvent &event, bool add)
    {
        ::peer &p = me(event);
        const std::string world = p.recent_worlds.back();
        if (world.empty() || world == "EXIT") return;
        std::erase(p.fav_worlds, world);
        if (add)
        {
            if (p.fav_worlds.size() >= FAV_WORLDS_MAX) p.fav_worlds.erase(p.fav_worlds.begin()); // @note the oldest makes room
            p.fav_worlds.emplace_back(world);
        }
        show_my_worlds(event, 2);
    }

    void go_to_world(ENetEvent &event, std::string name)
    {
        for (char &c : name) c = (char)std::toupper((u_char)c);
        if (name.empty() || name.size() > 24 || !std::ranges::all_of(name, [](char c) { return std::isalnum((u_char)c); })) return;
        ::peer &p = me(event);
        if (p.recent_worlds.back() == name) return;
        if (const std::string why = world_entry_check(name, p); !why.empty()) return on::ConsoleMessage(event.peer, why);
        send_action(*event.peer, "log", std::format("msg|Magically warping to world `5{}``...", name));
        action::quit_to_exit(event, "", true);
        action::join_request(event, "", name);
    }

    /* ------------------------------ another player ------------------------------ */

    void show_worn(ENetEvent &event, const ::peer &other)
    {
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`w{}``'s clothes|left|1426|\nadd_spacer|small|\n", other.growid);
        int n = 0;
        for (float c : other.clothing)
            if (c > 0) { ++n; d += std::format("add_label_with_icon|small|`w{}``|left|{}|\n", id_to_item((u_short)c).raw_name, (int)c); }
        if (!n) d += "add_textbox|Nothing! Not even socks.|left|\n";
        dialog(event, d + "add_quick_exit|\nend_dialog|view_clothes|Close||\n");
    }

    void show_inventory_of(ENetEvent &event, const ::peer &other)
    {
        std::string d = std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`w{}``'s backpack|left|{}|\nadd_spacer|small|\n"
            "add_textbox|`w{}`` Gems, `w{}``/`w{}`` slots, `w{}`` World Locks in the bank (website balance).|left|\nadd_spacer|small|\n",
            other.growid, 9412, other.gems, other.slots.size(), other.slot_size, site_balance(other));
        for (const ::slot &s : other.slots)
            d += std::format("add_button_with_icon|inv_{0}|`w{1}``|staticBlueFrame|{0}|{2}|\n", s.id, id_to_item(s.id).raw_name, s.count);
        d += "add_button_with_icon||END_LIST|noflags|0||\n";
        dialog(event, d + "add_quick_exit|\nend_dialog|view_inventory|Close||\n");
    }

    void staff_form(ENetEvent &event, const ::peer &other, const char *what)
    {
        const bool ban = std::string_view{what} == "ban";
        dialog(event, std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`4{} `w{}``|left|{}|\n"
            "add_spacer|small|\n"
            "add_text_input|minutes|Minutes (0 = permanent):|{}|7|\n"
            "{}"
            "embed_data|target|{}\n"
            "embed_data|what|{}\n"
            "add_quick_exit|\n"
            "end_dialog|staff_punish|Cancel|{}|\n",
            ban ? "Server Ban" : "Mute", other.growid, ban ? 732 : 408, ban ? 60 : 10,
            ban ? "add_text_input|reason|Reason:||60|\n" : "", other.growid, what, ban ? "`4Ban``" : "`4Mute``"));
    }

    bool staff_over(const ::peer &staff, const ::peer &other) { return staff.role >= MODERATOR && other.role < staff.role; }

    /*
      Wrench Customization: the Wrench Styles and Decorations of the Grow Pass
      the player carries. Tap one to wear it on the wrench next to your name,
      tap it again to take it off; everyone in the world sees it at once (the
      title JSON's "WrenchCustomization", site_role.cpp title_json).
    */
    bool wrench_part(short id, bool style)
    {
        const std::string &n = id_to_item(id).raw_name;
        return n.ends_with(style ? "Wrench Style" : "Wrench Decoration");
    }

    void show_wrench_customization(ENetEvent &event)
    {
        ::peer &p = me(event);
        std::string styles{}, decorations{};
        for (const ::slot &s : p.slots)
        {
            if (s.count <= 0) continue;
            if (wrench_part(s.id, true))
                styles += std::format("add_button_with_icon|wc_style_{0}|`w{1}``|{2}|{0}||\n", s.id, id_to_item(s.id).raw_name, p.profile.wrench_icon == s.id ? "staticPurpleFrame" : "staticBlueFrame");
            else if (wrench_part(s.id, false))
                decorations += std::format("add_button_with_icon|wc_deco_{0}|`w{1}``|{2}|{0}||\n", s.id, id_to_item(s.id).raw_name, p.profile.wrench_fg == s.id ? "staticPurpleFrame" : "staticBlueFrame");
        }
        std::string d = "set_default_color|`o\nadd_label_with_icon|big|`wWrench Customization``|left|32|\nadd_spacer|small|\n"
                        "add_textbox|Change how the wrench next to your name looks with the Wrench Styles and Decorations of the Grow Pass. Tap one to wear it, tap it again to take it off.|left|\n"
                        "add_spacer|small|\nadd_label|small|`wWrench Styles``|left|\n";
        d += styles.empty() ? std::string{"add_smalltext|`8You don't have a Wrench Style - you're using the classic wrench.``|left|\n"} : styles + "add_button_with_icon||END_LIST|noflags|0||\n";
        d += "add_spacer|small|\nadd_label|small|`wWrench Decorations``|left|\n";
        d += decorations.empty() ? std::string{"add_smalltext|`8You don't have a Wrench Decoration.``|left|\n"} : decorations + "add_button_with_icon||END_LIST|noflags|0||\n";
        if (p.profile.wrench_icon != 0 || p.profile.wrench_fg != 0) d += "add_spacer|small|\nadd_button|wc_classic|`wBack to the classic wrench``|noflags|0|0|\n";
        d += "add_spacer|small|\nadd_quick_exit|\nend_dialog|wrench_customization|Close||\n";
        dialog(event, d);
    }

    void wrench_customization_return(ENetEvent &event, const std::string &clicked)
    {
        ::peer &p = me(event);
        const bool style = clicked.starts_with("wc_style_"), deco = clicked.starts_with("wc_deco_");
        if (clicked == "wc_classic") p.profile.wrench_icon = p.profile.wrench_fg = 0;
        else if (style || deco)
        {
            const short id = (short)std::atoi(clicked.substr(style ? 9 : 8).c_str());
            const bool carried = std::ranges::any_of(p.slots, [&](const ::slot &s) { return s.id == id && s.count > 0; });
            if (id <= 0 || !carried || !wrench_part(id, style)) return show_wrench_customization(event);
            short &worn = style ? p.profile.wrench_icon : p.profile.wrench_fg;
            worn = worn == id ? 0 : id;
            on::ConsoleMessage(event.peer, worn == 0 ? std::format("`oYou took off the `w{}``.``", id_to_item(id).raw_name)
                                                     : std::format("`oYour wrench now wears the `w{}``!``", id_to_item(id).raw_name));
        }
        else return;
        p.persist();
        on::NameChanged(event); // @note the wrench next to the name, for everyone in the world
        show_wrench_customization(event);
    }
}

/* ============================== public ============================== */

long long account_age_days(const ::peer &p)
{
    return p.created_at > 0 ? std::max<long long>(0, (std::time(nullptr) - p.created_at) / 86400) : 0;
}

double hours_played(const ::peer &p)
{
    const long long session = p.session_started > 0 ? std::max<long long>(0, std::time(nullptr) - p.session_started) : 0;
    return (double)(p.profile.played + session) / 3600.0;
}

const char *online_status_text(const ::peer &p)
{
    return p.profile.online_status == 1 ? "`6Busy``" : p.profile.online_status == 2 ? "`4Away``" : "`2Online``";
}

const std::vector<std::string> &wrench_menu_dialogs()
{
    static const std::vector<std::string> names{
        "set_online_status", "personalize_profile", "wardrobe", "notebook", "seed_diary", "growmojis", "marvelous_missions",
        "trade_scan", "battle_pets", "wrench_customization", "wl_bank", "card_battle_license", "worlds_list",
        "send_pm", "report_player", "staff_punish", "view_clothes", "view_inventory"
    };
    return names;
}

bool wrench_menu_button(ENetEvent &event, const std::string &clicked)
{
    ::peer &p = me(event);
    if (clicked == "open_personlize_profile") show_personalize(event);
    else if (clicked == "set_online_status") show_online_status(event);
    else if (clicked == "wardrobe_customization") show_wardrobe(event);
    else if (clicked == "seed_diary_customization") show_seed_diary(event, 0);
    else if (clicked == "notebook_edit") show_notebook(event);
    else if (clicked == "emojis") show_growmojis(event);
    else if (clicked == "marvelous_missions") show_missions(event);
    else if (clicked == "trade_scan") show_trade_scan(event);
    else if (clicked == "open_worldlock_storage") show_bank(event);
    else if (clicked == "my_worlds") show_my_worlds(event, 0);
    else if (clicked == "alist") show_achievements(event);
    else if (clicked == "pets")
        dialog(event,
            "set_default_color|`o\nadd_label_with_icon|big|`wBattle Pets``|left|3552|\nadd_spacer|small|\n"
            "add_textbox|You don't have any Battle Pets yet. Catch one with a Battle Pet Cage and equip a Battle Leash to battle with it!|left|\n"
            "add_quick_exit|\nend_dialog|battle_pets|Close||\n");
    else if (clicked == "wrench_customization") show_wrench_customization(event);
    else if (clicked == "renew_pvp_license")
        dialog(event,
            "set_default_color|`o\nadd_label_with_icon|big|`wCard Battle License``|left|3552|\nadd_spacer|small|\n"
            "add_textbox|Card Battles are disabled for now (as in Growtopia, /pvpcard is switched off). Your license will be offered here when they come back.|left|\n"
            "add_quick_exit|\nend_dialog|card_battle_license|Close||\n");
    else return false;
    return true;
}

bool wrench_other_button(ENetEvent &event, const std::string &clicked, ENetPeer &target)
{
    ::peer &p = me(event);
    ::peer &other = *static_cast<::peer*>(target.data);
    if (clicked == "show_clothes") show_worn(event, other);
    else if (clicked == "sendpm")
        dialog(event, std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`wSend a message to {}``|left|1366|\nadd_spacer|small|\n"
            "add_text_input|text|Message:||120|\nembed_data|target|{}\nadd_quick_exit|\nend_dialog|send_pm|Cancel|Send|\n", other.growid, other.growid));
    else if (clicked == "ignore_player")
    {
        if (other.role >= MODERATOR) on::ConsoleMessage(event.peer, "Clever perhaps, but definitely not wise.");
        else if (p.profile.ignores(other.user_id))
        {
            std::erase(p.profile.ignored, other.user_id);
            on::ConsoleMessage(event.peer, std::format("`oYou're no longer ignoring `w{}``.``", other.growid));
        }
        else
        {
            p.profile.ignored.push_back(other.user_id);
            on::ConsoleMessage(event.peer, std::format("`oYou're now ignoring `w{}``. You won't see their chat or messages. Wrench them again to stop.``", other.growid));
        }
        p.persist();
    }
    else if (clicked == "report_player")
        dialog(event, std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`4Report {}``|left|732|\nadd_spacer|small|\n"
            "add_textbox|Tell the moderators what happened. False reports can get you punished.|left|\n"
            "add_text_input|reason|Reason:||120|\nembed_data|target|{}\nadd_quick_exit|\nend_dialog|report_player|Cancel|Report|\n", other.growid, other.growid));
    else if (!staff_over(p, other)) return false;
    else if (clicked == "view_inventory") show_inventory_of(event, other);
    else if (clicked == "freeze")
    {
        add_mod(target, mod_kind::FROZEN, 0, 300);
        on::ConsoleMessage(event.peer, std::format("`2{}`` is frozen for 5 minutes.", other.growid));
        security_record(*event.peer, "STAFF_FREEZE", std::format("target={}", other.growid), false);
    }
    else if (clicked == "unfreeze")
    {
        for (::timed_mod &m : other.timed_mods) if (m.kind == mod_kind::FROZEN) m.until = 0;
        expire_mods(target);
        on::ConsoleMessage(event.peer, std::format("`2{}`` can move again.", other.growid));
    }
    else if (clicked == "server_kick") kick(event, std::format("serverkick {}", other.growid));
    else if (clicked == "server_ban") staff_form(event, other, "ban");
    else if (clicked == "server_mute") staff_form(event, other, "mute");
    else if (clicked == "server_unmute") unmute(event, std::format("unmute {}", other.growid));
    else return false;
    return true;
}

void wrench_menu_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer &p = me(event);
    const std::string name = hPipe["dialog_name"], clicked = hPipe["buttonClicked"];

    if (name == "set_online_status")
    {
        if (clicked == "Cancel") return;
        const u_char before = p.profile.online_status;
        p.profile.online_status = hPipe["checkbox_status_busy"] == "1" ? 1 : hPipe["checkbox_status_away"] == "1" ? 2 : 0;
        if (p.profile.online_status != before) p.persist();
        on::ConsoleMessage(event.peer, std::format("`oYour status is now {}.``", online_status_text(p)));
    }
    else if (name == "personalize_profile")
    {
        if (clicked == "Cancel") return;
        u_int hide = 0;
        if (hPipe["show_level"] != "1") hide |= HIDE_LEVEL;
        if (hPipe["show_achievements"] != "1") hide |= HIDE_ACHIEVEMENTS;
        if (hPipe["show_account_age"] != "1") hide |= HIDE_ACCOUNT_AGE;
        if (hPipe["show_guild"] != "1") hide |= HIDE_GUILD;
        if (hPipe["show_world"] != "1") hide |= HIDE_WORLD;
        p.profile.hide = hide;
        p.persist();
        on::ConsoleMessage(event.peer, "`2Your profile is saved.``");
    }
    else if (name == "wardrobe")
    {
        const std::size_t us = clicked.find('_');
        if (us == std::string::npos) return;
        const int i = atoi(clicked.substr(us + 1).c_str());
        if (i < 0 || i >= WARDROBE_OUTFITS) return;
        auto &o = p.profile.wardrobe[i];
        if (clicked.starts_with("save_"))
        {
            for (std::size_t s = 0; s < o.size(); ++s) o[s] = s < p.clothing.size() ? (short)p.clothing[s] : 0;
            on::ConsoleMessage(event.peer, std::format("`2Outfit {} saved.``", i + 1));
        }
        else if (clicked.starts_with("clear_")) o.fill(0);
        else if (clicked.starts_with("wear_"))
        {
            int missing = 0;
            for (std::size_t s = 0; s < o.size() && s < p.clothing.size(); ++s)
            {
                const short id = o[s];
                if (id <= 0) { p.clothing[s] = 0; continue; }
                if (id_to_item(id).cloth_type != s || std::ranges::find(p.slots, id, &::slot::id) == p.slots.end()) { ++missing; continue; }
                p.clothing[s] = id;
            }
            p.update_effects();
            on::SetClothing(*event.peer);
            on::ConsoleMessage(event.peer, missing ? std::format("`oOutfit {} is on - `4{}`` of its items aren't in your backpack.``", i + 1, missing)
                                                   : std::format("`2Outfit {} is on!``", i + 1));
        }
        p.persist();
        show_wardrobe(event);
    }
    else if (name == "notebook")
    {
        if (clicked == "Cancel") return;
        p.profile.notebook = clean(hPipe["notes"], NOTEBOOK_MAX);
        p.persist();
        on::ConsoleMessage(event.peer, "`2Notebook saved.``");
    }
    else if (name == "seed_diary")
    {
        const int page = atoi(hPipe["page"].c_str());
        if (clicked == "next_page") show_seed_diary(event, page + 1);
        else if (clicked == "prev_page") show_seed_diary(event, page - 1);
    }
    else if (name == "marvelous_missions")
    {
        if (clicked.starts_with("submit_")) submit_mission(event, atoi(clicked.substr(7).c_str()));
    }
    else if (name == "trade_scan")
    {
        if (clicked == "buy_credits")
        {
            if (carried(p, WORLD_LOCK) < 1) return show_trade_scan(event, "add_textbox|`4You need a World Lock for that.``|left|\n");
            if (!fits(p, TRADE_SCAN_CREDIT, 5)) return backpack_full(event, TRADE_SCAN_CREDIT);
            modify_item_inventory(event, ::slot(WORLD_LOCK, -1));
            modify_item_inventory(event, ::slot(TRADE_SCAN_CREDIT, 5));
            return show_trade_scan(event, "add_textbox|`2You got 5 Trade-Scan Credits.``|left|\n");
        }
        const int item = atoi(hPipe["scan_item"].c_str());
        if (item <= 0 || item >= (int)items.size()) return;
        if (carried(p, TRADE_SCAN_CREDIT) < 1) return show_trade_scan(event, "add_textbox|`4You need a Trade-Scan Credit to scan an item.``|left|\n");
        modify_item_inventory(event, ::slot(TRADE_SCAN_CREDIT, -1));
        const double avg = market::average((short)item);
        const std::string price = avg <= 0.0 ? std::string{"`8not traded enough to tell``"}
            : avg >= 100.0 ? std::format("about `w{:.2f}`` Diamond Locks (`w{:.0f}`` World Locks)", avg / 100.0, avg)
            : avg >= 1.0 ? std::format("about `w{:.1f}`` World Locks", avg) : std::format("about `w{:.0f}`` per World Lock", 1.0 / avg);
        show_trade_scan(event, std::format("add_label_with_icon|small|`w{}``: {}|left|{}|\n", id_to_item((u_short)item).raw_name, price, item));
    }
    else if (name == "wl_bank")
    {
        if (clicked != "deposit" && clicked != "withdraw") return;
        const std::string amount = hPipe["amount"];
        if (amount.empty() || amount.size() > 9 || !std::ranges::all_of(amount, [](char c) { return std::isdigit((u_char)c); }))
            return show_bank(event, "`4Enter an amount of World Locks.``");
        bank_move(event, clicked == "deposit", std::stoll(amount));
    }
    else if (name == "wrench_customization") wrench_customization_return(event, clicked);
    else if (name == "worlds_list")
    {
        if (clicked.starts_with("myWorldsUiTab_")) show_my_worlds(event, atoi(clicked.substr(14).c_str()));
        else if (clicked == "fav_add" || clicked == "fav_remove") toggle_favorite(event, clicked == "fav_add");
        else if (clicked.starts_with("go_")) go_to_world(event, clicked.substr(3));
        else if (!clicked.empty() && clicked != "Back") go_to_world(event, clicked); // @note the old list: the button is the world's name
    }
    else if (name == "send_pm")
    {
        const std::string text = clean(hPipe["text"], 120), target = clean(hPipe["target"], 24);
        if (clicked == "Cancel" || text.empty() || target.empty()) return;
        if (p.taped()) return on::ConsoleMessage(event.peer, "`4Duct tape covers your mouth!`` You can't do that until it comes off.");
        msg(event, std::format("msg /{} {}", target, text));
    }
    else if (name == "report_player")
    {
        const std::string reason = clean(hPipe["reason"], 120), target = clean(hPipe["target"], 24);
        if (clicked == "Cancel" || target.empty()) return;
        security_record(*event.peer, "PLAYER_REPORT", std::format("target={} world={} reason={}", target, p.recent_worlds.back(), reason), false);
        peers("", PEER_ALL, [&](ENetPeer &e) {
            const ::peer *staff = static_cast<::peer*>(e.data);
            if (staff && staff->role >= MODERATOR)
                on::ConsoleMessage(&e, std::format("`4[REPORT]`` `w{}`` reported `w{}`` in `w{}``: {}", p.growid, target, p.recent_worlds.back(), reason.empty() ? "(no reason)" : reason));
        });
        on::ConsoleMessage(event.peer, std::format("`2Thanks!`` Your report about `w{}`` was sent to the moderators.", target));
    }
    else if (name == "staff_punish")
    {
        if (clicked == "Cancel" || p.role < MODERATOR) return;
        const std::string target = clean(hPipe["target"], 24), what = hPipe["what"];
        std::string minutes = hPipe["minutes"];
        if (minutes.empty() || minutes.size() > 7 || !std::ranges::all_of(minutes, [](char c) { return std::isdigit((u_char)c); })) minutes = "0";
        if (what == "ban") ban(event, std::format("serverban {} {} {}", target, minutes, clean(hPipe["reason"], 60)));
        else if (what == "mute") mute(event, std::format("mute {} {}", target, minutes));
    }
}

void cmd_ignore(ENetEvent &event, const std::string_view text)
{
    ::peer &p = me(event);
    std::string name{ text.substr(std::min(text.size(), text.find(' ') == std::string_view::npos ? text.size() : text.find(' ') + 1)) };
    std::erase_if(name, [](char c) { return std::isspace((u_char)c); });
    if (name.empty()) return on::ConsoleMessage(event.peer, "Usage: `$/ignore`` player");
    if (name.size() > 24) return;
    std::string lower_name = name;
    for (char &c : lower_name) c = (char)std::tolower((u_char)c);
    ENetPeer *found = nullptr;
    peers(p.recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &e) {
        const ::peer *o = static_cast<::peer*>(e.data);
        std::string g = o->growid;
        for (char &c : g) c = (char)std::tolower((u_char)c);
        if (g == lower_name && !hidden_from(*o, p)) found = &e;
    });
    if (!found) return on::ConsoleMessage(event.peer, std::format("`4There is nobody called `w{}`` here.``", name));
    if (found == event.peer) return on::ConsoleMessage(event.peer, "Don't look now, but that person is IN YOUR HOUSE!");
    wrench_other_button(event, "ignore_player", *found);
}
