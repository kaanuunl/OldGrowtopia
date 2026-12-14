#include "pch.hpp"
#include "action/maladies.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/quit_to_exit.hpp"
#include "action/join_request.hpp"
#include "action/consumables.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "automate/events.hpp"
#include "automate/holiday.hpp"
#include "database/event_prizes.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "carnival.hpp"
#include "action/dialog_return/legendary.hpp" // @note LEGENDARY_MOUNTAIN
#include "growch.hpp"
#include "special_worlds.hpp"

#include <map>

namespace
{
    constexpr short WORLD_LOCK_ID = 242;
    constexpr short MAIN_DOOR = 6, BEDROCK = 8, DIRT = 2, CAVE_BG = 14, SIGN = 20, DOOR = 12, CHECKPOINT = 410, DEATH_SPIKES = 162, LAVA = 4;
    constexpr short LAVA_ROCK = 380, BONEY_BLOCK = 1236, CREEPSTONE = 1222, EVIL_EYE = 1226, DANGER_SIGN = 28;
    constexpr short CELTIC_BLOCK = 1514, CELTIC_BG = 13352, GREEN_BLOCK = 176, GOLDEN_BLOCK = 260, BLARNEY_STONE = 1508, BLARNEY_PEBBLE = 1510;
    constexpr short DARK_STONE = 8262, DARK_STONE_BG = 8264, WOLFY_BLOCK = 3136, GREAT_WOLF_TOTEM = 2994;
    constexpr short WOLF_WHISTLE = 2992, WOLF_TICKET = 4354, CHALLENGE_OF_FENRIR = 4364, SIGIL_OF_KTESH = 1220, ELDER_SIGIL = 13994, DARK_KINGS_OFFERING = 10328;
    constexpr short WM_APOCALYPSE = 4486, WM_SPOOKY = 1210, WM_PADDYS = 5716, WM_HOWLING = 3534;
    constexpr int WOLF_SECONDS = 600, WOLF_WORLDS = 9, BLARNEY_WORLDS = 10, FENRIR_AFTER = 7;

    /* The Maw of Growganoth, where sacrifices fall */
    constexpr int MAW_X0 = 44, MAW_X1 = 55, MAW_Y0 = 3, MAW_Y1 = 7;

    long long now_s() { return (long long)std::time(nullptr); }

    /* "BLARNEY7" -> 7 for prefix BLARNEY; 0 for the bare prefix; -1 when it doesn't match */
    int numbered(const std::string &name, std::string_view prefix)
    {
        if (!name.starts_with(prefix)) return -1;
        const std::string rest = name.substr(prefix.size());
        if (rest.empty()) return 0;
        if (rest.size() > 2 || !std::ranges::all_of(rest, [](char c) { return std::isdigit((u_char)c); }) || rest[0] == '0') return -1;
        return std::atoi(rest.c_str());
    }
    int blarney_number(const std::string &name) { const int n = numbered(name, "BLARNEY"); return n <= BLARNEY_WORLDS ? n : -1; }
    int wolf_number(const std::string &name) { const int n = numbered(name, "WOLFWORLD"); return n <= WOLF_WORLDS ? n : -1; }

    struct rng
    {
        u_int s;
        explicit rng(const std::string &seed) : s(2166136261u) { for (char c : seed) s = (s ^ (u_char)c) * 16777619u; if (!s) s = 1; }
        u_int next() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; }
        int range(int lo, int hi) { return lo + (int)(next() % (u_int)(hi - lo + 1)); }
    };

    /* A world drawn tile by tile, then put in place */
    struct canvas
    {
        std::vector<::block> b = std::vector<::block>(6000, ::block{0, 0});
        std::vector<::sign> signs{};
        std::vector<::door> doors{};
        ::pos weather{-1, -1};

        ::block &at(int x, int y) { return b[cord(x, y)]; }
        void fg(int x, int y, short id) { if (in_world(x, y)) at(x, y).fg = id; }
        void bg(int x, int y, short id) { if (in_world(x, y)) at(x, y).bg = id; }
        void rect(int x0, int y0, int x1, int y1, short id) { for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) fg(x, y, id); }
        void back(int x0, int y0, int x1, int y1, short id) { for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) bg(x, y, id); }
        void bedrock() { rect(0, 54, 99, 59, BEDROCK); back(0, 54, 99, 59, CAVE_BG); }
        void main_door(int x, int y) { fg(x, y, MAIN_DOOR); fg(x, y + 1, BEDROCK); doors.emplace_back(::door("EXIT", "", "", ::pos(x, y))); }
        void sign(int x, int y, const std::string &text, short id = SIGN) { fg(x, y, id); signs.emplace_back(::sign(text, ::pos(x, y))); }
        void door_to(int x, int y, const std::string &label, const std::string &dest) { fg(x, y, DOOR); doors.emplace_back(::door(label, dest, "", ::pos(x, y))); }
        /* A weather machine switched on, out of reach inside the bedrock */
        void sky(short machine) { fg(99, 59, machine); at(99, 59).state[2] |= S_TOGGLE; weather = ::pos(99, 59); }
    };

    /*
      The owner of every special world: the founder's account (environment
      SPECIAL_WORLD_OWNER, "OldGrowtopia" - the system account - by default). Looked up again every minute
      (an account deleted and made again gets a new uid), every 10 seconds
      while that GrowID has no game account yet - the worlds stay unowned.
    */
    int special_world_owner()
    {
        static int uid = 0;
        static std::time_t asked = 0;
        if (std::time(nullptr) - asked < (uid != 0 ? 60 : 10)) return uid;
        asked = std::time(nullptr);
        uid = 0;
        const char *env = std::getenv("SPECIAL_WORLD_OWNER");
        std::string name = env && *env ? env : "OldGrowtopia";
        std::erase_if(name, [](char ch) { return !std::isalnum((u_char)ch) && ch != '_'; });
        if (name.empty() || mysql_query(db, std::format("SELECT uid FROM peer WHERE LOWER(growid) = LOWER('{}') LIMIT 1", name).c_str())) return 0;
        if (MYSQL_RES *result = mysql_store_result(db))
        {
            if (MYSQL_ROW row = mysql_fetch_row(result); row && row[0]) uid = std::atoi(row[0]);
            mysql_free_result(result);
        }
        return uid;
    }
}

/* The founder's World Lock beside the Main Door ("World Locked by Founder"); nothing when the founder is unknown */
void claim_for_founder(::world &world)
{
    world.owner = special_world_owner();
    if (world.owner == 0) return;
    if (std::ranges::any_of(world.blocks, [](const ::block &b) { return b.fg == WORLD_LOCK_ID; })) return; // @note already locked (a saved world)
    int door = -1;
    for (int i = 0; i < (int)world.blocks.size(); ++i) if (id_to_item(world.blocks[i].fg).type == type::MAIN_DOOR) { door = i; break; }
    const int x = door >= 0 ? door % 100 : 0, y = door >= 0 ? door / 100 : 0;
    for (const int lx : { x - 1, x + 1, x - 2, x + 2 })
        if (in_world(lx, y) && world.blocks[cord(lx, y)].fg == 0) { world.blocks[cord(lx, y)].fg = WORLD_LOCK_ID; return; }
    if (world.blocks[0].fg == 0) world.blocks[0].fg = WORLD_LOCK_ID;
}

namespace
{
    void put(::world &world, canvas &c)
    {
        world.blocks = std::move(c.b);
        world.doors = std::move(c.doors);
        world.signs = std::move(c.signs);
        world.weather = c.weather;
        world.trees.clear(); world.objects.clear(); world.vendings.clear(); world.displays.clear(); world.weathers.clear();
        world.providers.clear(); world.random_blocks.clear(); world.boards.clear(); world.area_locks.clear(); world.machines.clear();
        world.magplants.clear(); world.hubs.clear(); world.vip_entrances.clear(); world.friend_entrances.clear();
        world.access = {};
        world.is_public = false;
        world.minimum_entry_level = 1;
        world.nuked = 0;
    }

    /* A flat world with its Main Door: the base of the quiet layouts */
    canvas flat(short ground = DIRT)
    {
        canvas c{};
        c.bedrock();
        c.rect(0, 52, 99, 53, ground);
        c.back(0, 52, 99, 53, CAVE_BG);
        c.main_door(50, 51);
        return c;
    }

    /*
      A parkour from the Main Door (bottom left) to `goal`: lanes of stepping
      stones 2-3 wide, 2-3 tiles apart, going right then left and so on, each
      lane 7 rows above the last with a staircase between them and a
      Checkpoint at its start. The floor under it all is Death Spikes.
    */
    struct parkour_style { short stone, wall, back, goal; int lanes, gap_min, gap_max; };

    void parkour(canvas &c, rng &r, const parkour_style &s)
    {
        c.bedrock();
        c.back(0, 0, 99, 53, s.back);
        c.rect(0, 52, 9, 53, s.wall);
        c.rect(10, 53, 99, 53, s.wall);
        c.rect(10, 52, 99, 52, DEATH_SPIKES);
        c.main_door(3, 51);
        int y = 50;
        bool right = true;
        for (int lane = 0; lane < s.lanes; ++lane)
        {
            const int base = y;
            int x = right ? 10 : 89;
            bool first = true;
            while (right ? x <= 89 : x >= 6)
            {
                const int len = r.range(2, 3);
                const int sy = std::clamp(base + r.range(-1, 1), base - 1, base + 1);
                for (int k = 0; k < len; ++k) c.fg(right ? x + k : x - k, sy, s.stone);
                if (first) { c.fg(right ? x : x, sy - 1, CHECKPOINT); first = false; }
                x += (right ? 1 : -1) * (len + r.range(s.gap_min, s.gap_max));
            }
            const bool last = lane == s.lanes - 1;
            const int edge = right ? 94 : 2;
            if (last)
            {
                /* The goal: a wide ledge with the prize on it */
                c.rect(edge - 1, base, edge + 3, base, s.wall);
                c.fg(edge + 1, base - 1, s.goal);
                break;
            }
            /* The staircase up to the next lane */
            for (int step = 0; step < 4; ++step)
            {
                const int sx = edge + (step % 2 ? 3 : 0);
                c.rect(sx, base - 2 * step, sx + 1, base - 2 * step, s.stone);
            }
            y = base - 7;
            right = !right;
        }
    }

    /* ---------------- the layouts ---------------- */

    /*
      The old HELL (wiki "HELL" and its world render): an ordinary world -
      dirt, rocks and lava over the bedrock - that everybody builds in, under a
      starry night sky. In the top left corner a World Lock of the system
      account, open to everyone (anyone builds and breaks, nobody else locks),
      and a Signal Jammer switched on beside it: HELL is JAMMED.
    */
    constexpr short SIGNAL_JAMMER = 226, WM_NIGHT = 934;

    /* The corner: the public World Lock at (0,0) and the jammer at (1,0); true when something changed */
    bool hell_corner(::world &world)
    {
        const int owner = special_world_owner();
        if (owner == 0 || world.blocks.size() != 6000) return false; // @note no system account yet: nothing to lock it with
        bool changed = false;
        ::block &lock = world.blocks[cord(0, 0)];
        if (lock.fg != WORLD_LOCK_ID) { lock = ::block{ WORLD_LOCK_ID, lock.bg }; changed = true; }
        if (!(lock.state[2] & S_PUBLIC)) { lock.state[2] |= S_PUBLIC; changed = true; } // @note "public": the world's flag is read back from its lock
        ::block &jammer = world.blocks[cord(1, 0)];
        if (jammer.fg != SIGNAL_JAMMER) { jammer = ::block{ SIGNAL_JAMMER, jammer.bg }; changed = true; }
        if (!(jammer.state[2] & S_TOGGLE)) { jammer.state[2] |= S_TOGGLE; changed = true; }
        if (world.owner != owner || !world.is_public || !world.access.empty()) { world.owner = owner; world.is_public = true; world.access = {}; changed = true; }
        if (std::erase_if(world.area_locks, [](const ::area_lock &l) { return l.pos.y == 0 && l.pos.x <= 1; }) > 0) changed = true;
        return changed;
    }

    void build_hell(::world &world)
    {
        canvas c{};
        for (int y = 37; y < 60; ++y)
            for (int x = 0; x < 100; ++x)
            {
                c.bg(x, y, CAVE_BG);
                if (y >= 54) c.fg(x, y, BEDROCK);
                else if (y >= 38 && y < 50 && RandomRange(0, 38) <= 1) c.fg(x, y, 10); // @note rock, as in every new world
                else if (y > 50 && RandomRange(0, 8) < 3) c.fg(x, y, LAVA);
                else c.fg(x, y, DIRT);
            }
        const int door = RandomRange(2, 96);
        c.main_door(door, 36);
        c.sky(WM_NIGHT);
        put(world, c);
        world.owner = 0;
        hell_corner(world);
    }

    std::vector<::pos> &blinkers(const std::string &world)
    {
        static std::map<std::string, std::vector<::pos>> list{};
        return list[world];
    }

    void build_growganoth(::world &world)
    {
        if (!event_on(game_event::HALLOWEEN))
        {
            canvas c = flat(BONEY_BLOCK);
            c.sign(48, 51, "`4GROWGANOTH WILL RISE AGAIN!!!``", DANGER_SIGN);
            c.sign(52, 51, std::format("`wHalloween Week``: {}", event_dates(game_event::HALLOWEEN)));
            c.sky(WM_SPOOKY);
            put(world, c);
            blinkers(world.name).clear();
            return;
        }
        canvas c{};
        c.bedrock();
        c.rect(0, 52, 99, 53, BONEY_BLOCK);
        c.back(0, 52, 99, 53, CAVE_BG);
        c.main_door(50, 51);
        c.fg(50, 52, BEDROCK);
        /* The climb: Creepstone Platforms two rows apart, swaying left and right, Evil Eyes along it */
        std::vector<::pos> &blink = blinkers(world.name);
        blink.clear();
        constexpr int SWAY[] = { 0, 3, 6, 3, 0, -3, -6, -3 };
        int k = 0;
        for (int y = 49; y >= 10; y -= 2, ++k)
        {
            const int x = 49 + SWAY[k % 8];
            for (int dx = 0; dx < 3; ++dx) c.fg(x + dx, y, CREEPSTONE);
            if (k % 3 == 2) for (int dx = 0; dx < 3; ++dx) blink.emplace_back(x + dx, y); // @note every third step comes and goes
            if (k % 4 == 1) c.fg(x - 3, y - 1, EVIL_EYE);
            if (k % 4 == 3) c.fg(x + 5, y - 1, EVIL_EYE);
        }
        /* The Maw: a mouth of bone at the top, entered from the last step below it */
        c.rect(40, 8, 60, 8, BONEY_BLOCK);
        c.rect(44, 9, 46, 9, CREEPSTONE); // @note the last step up into the Maw
        c.rect(MAW_X0 - 1, 2, MAW_X1 + 1, 2, BONEY_BLOCK);
        c.rect(MAW_X0 - 1, 3, MAW_X0 - 1, 5, BONEY_BLOCK);
        c.rect(MAW_X1 + 1, 3, MAW_X1 + 1, 5, BONEY_BLOCK);
        c.fg(MAW_X0 + 1, 7, EVIL_EYE);
        c.fg(MAW_X1 - 1, 7, EVIL_EYE);
        c.sign(48, 51, "`4Climb to the Maw of Growganoth and drop him a sacrifice!`` The more you give, the better his gift.");
        c.sky(WM_SPOOKY);
        put(world, c);
    }

    /*
      GROWCH (WinterFest): the Growch towers over a snowy field; his body is
      Inviso-Blocks to stand on and tap with Winter Gifts, the sky draws him
      (angry or happy, action/growch.cpp). Giving Trees around him.
    */
    void build_growch(::world &world)
    {
        constexpr short SNOW = 5396, SNOWY_ROCKS = 1356, INVISO = 1398, GIVING_TREE = 3200, SNOW_BG = 14;
        canvas c = flat(SNOW);
        if (!event_on(game_event::WINTERFEST))
        {
            c.sign(48, 51, std::format("The Growch is sulking somewhere far away. He'll be back for `wWinterFest`` ({}).", event_dates(game_event::WINTERFEST)));
            put(world, c);
            return;
        }
        c.back(0, 0, 99, 51, SNOW_BG);
        c.rect(0, 51, 4, 51, SNOWY_ROCKS);
        c.rect(95, 51, 99, 51, SNOWY_ROCKS);
        /* The Growch: a big body standing on the snow, the Main Door at his feet */
        c.fg(50, 51, 0);
        c.doors.clear(); // @note flat()'s door in the middle is under him now
        c.rect(36, 24, 64, 51, INVISO);
        c.rect(40, 18, 60, 23, INVISO);
        for (const int x : { 8, 18, 26 }) c.fg(x, 51, GIVING_TREE);
        c.sign(31, 51, "`wThe Growch`` hates giving, kindness and holidays. Tap him with a `wWinter Gift`` to make his teeny tiny heart grow!");
        c.main_door(34, 51);
        put(world, c);
    }

    void build_blarney_hub(::world &world)
    {
        canvas c = flat(CELTIC_BLOCK);
        c.back(0, 0, 99, 51, CELTIC_BG);
        for (int n = 1; n <= BLARNEY_WORLDS; ++n)
            c.door_to(54 + 4 * (n - 1) % 44, 51, std::format("BLARNEY{}", n), std::format("BLARNEY{}", n));
        c.sign(46, 51, event_on(game_event::PATRICKS)
            ? std::string{"`2Kiss the Blarney Stone``at the end of each BLARNEY for a Blarney Pebble, once a day!"}
            : std::format("`2Sure 'n begorrah, the Blarney will return!`` (`w{}``)", event_dates(game_event::PATRICKS)));
        c.sky(WM_PADDYS);
        put(world, c);
    }

    void build_blarney(::world &world, int n)
    {
        if (!event_on(game_event::PATRICKS))
        {
            canvas c = flat(CELTIC_BLOCK);
            c.sign(47, 51, "Aye, 'tis a fine day for not doing parkour!");
            c.sign(53, 51, "Sure 'n begorrah, the Blarney will return!");
            put(world, c);
            return;
        }
        canvas c{};
        rng r{ world.name };
        parkour(c, r, { GREEN_BLOCK, CELTIC_BLOCK, CELTIC_BG, BLARNEY_STONE, 3 + n % 3, 2, n > 5 ? 3 : 2 });
        c.sky(WM_PADDYS);
        put(world, c);
    }

    void build_wolf_hub(::world &world)
    {
        canvas c = flat(DARK_STONE);
        c.back(0, 0, 99, 51, DARK_STONE_BG);
        c.sign(48, 51, "`wWOLFWORLD``: blow a `wWolf Whistle`` to be sent to one of the nine Wolfworlds. You'll have 10 minutes to reach the `wGreat Wolf Totem``!");
        c.sky(WM_HOWLING);
        put(world, c);
    }

    void build_wolfworld(::world &world, int n)
    {
        canvas c{};
        rng r{ world.name };
        parkour(c, r, { n % 2 ? DARK_STONE : WOLFY_BLOCK, DARK_STONE, DARK_STONE_BG, GREAT_WOLF_TOTEM, 4 + n % 3, 2, n > 4 ? 3 : 2 });
        c.sky(WM_HOWLING);
        put(world, c);
    }

    /* ---------------- prizes ---------------- */

    /* Into the backpack; what doesn't fit lands at their feet */
    void give(ENetEvent &event, ::world &world, short id, short count)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const bool new_slot = std::ranges::find(p->slots, id, &::slot::id) == p->slots.end();
        const int fits = (new_slot && (int)p->slots.size() >= p->slot_size) ? 0 : std::min<int>(count, inventory_room(*p, id));
        if (fits > 0) modify_item_inventory(event, ::slot(id, (short)fits));
        if (count - fits > 0)
        {
            object_source = "event prize";
            add_object(event, ::slot(id, (short)(count - fits)), ::pos{ p->pos.x + 8.0f, p->pos.y + 8.0f }, world);
        }
        p->persist();
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
        on::ConsoleMessage(event.peer, text);
    }

    u_int today()
    {
        const std::tm t = localtime();
        return (u_int)((t.tm_year + 1900) * 10000 + (t.tm_mon + 1) * 100 + t.tm_mday);
    }

    void kiss_blarney(ENetEvent &event, ::world &world, int n)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        if (p->profile.event_day != today()) { p->profile.event_day = today(); p->profile.blarney_kissed = 0; }
        const u_short bit = (u_short)(1u << (n - 1));
        if (p->profile.blarney_kissed & bit) return;
        const bool first_today = p->profile.blarney_kissed == 0;
        p->profile.blarney_kissed |= bit;
        const event_prize &prize = BLARNEY_PRIZES[RandomRange(0, (int)std::size(BLARNEY_PRIZES))];
        const short count = (short)(prize.count * (first_today ? 2 : 1));
        give(event, world, BLARNEY_PEBBLE, 1);
        give(event, world, prize.id, count);
        say(event, std::format("`2You kissed the Blarney Stone!`` You got a `wBlarney Pebble`` and `w{} {}``{}", count, id_to_item(prize.id).raw_name,
            first_today ? " (the day's first kiss: double!)" : "."));
        const CL_Vec2f centre{ p->pos.x + 16.0f, p->pos.y + 16.0f };
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) { send_varlist(&e, { "OnParticleEffect", 46u, centre, 0.0f, 0.0f }); });
    }

    void finish_wolfworld(ENetEvent &event, ::world &world, int n)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        if (p->wolf_world != world.name || p->wolf_until <= now_s()) return;
        p->wolf_until = 0;
        p->wolf_world.clear();
        /* Most common first: each prize is half as likely as the one before it, the rarest a little better than that */
        int pick = 0;
        while (pick + 1 < (int)std::size(WOLF_PRIZES) && RandomRange(0, 99) < 55) ++pick;
        const event_prize &prize = WOLF_PRIZES[pick];
        give(event, world, prize.id, prize.count);
        give(event, world, WOLF_TICKET, 1);
        std::string line = std::format("`2You conquered {}!`` The Great Wolf Totem gives you `w{} {}`` and a `wWolf Ticket``.", world.name, prize.count, id_to_item(prize.id).raw_name);
        p->profile.wolf_done |= (u_short)(1u << (n - 1));
        if (std::popcount((u_int)p->profile.wolf_done) >= FENRIR_AFTER)
        {
            p->profile.wolf_done = 0;
            give(event, world, CHALLENGE_OF_FENRIR, 1);
            line += " `5Fenrir himself challenges you: a Challenge of Fenrir!``";
        }
        else line += std::format(" (`w{}``/{} Wolfworlds toward the Challenge of Fenrir)", std::popcount((u_int)p->profile.wolf_done), FENRIR_AFTER);
        say(event, line);
        security_record(*event.peer, "WOLFWORLD", std::format("{} completed: prize {}", world.name, prize.id), false);
        maybe_catch_malady(*event.peer, malady::LUPUS, 10); // @note "Completing a WOLFWORLD" is how Lupus is caught
        action::quit_to_exit(event, "", false);
    }

    void sacrifice_prize(ENetEvent &event, ::world &world, short id, short count)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const ::item &item = id_to_item(id);
        /* Dark King's Offering: one of the dark conversions each */
        if (id == DARK_KINGS_OFFERING)
        {
            for (int k = 0; k < count; ++k)
            {
                const swap_prize &s = GROWGANOTH_GUARANTEED[RandomRange(0, (int)std::size(GROWGANOTH_GUARANTEED))];
                give(event, world, s.to, 1);
                say(event, std::format("`4Growganoth`` accepts your `wDark King's Offering`` and gives you a `w{}``!", id_to_item(s.to).raw_name));
                peers("", PEER_ALL, [&](ENetPeer &e) {
                    on::ConsoleMessage(&e, std::format("`4Growganoth honors `w{}`` with a Rare `w{}`` for their Dark King's Offering``", p->growid, id_to_item(s.to).raw_name));
                });
            }
            return;
        }
        /* The set swaps, one for one */
        if (auto s = std::ranges::find(GROWGANOTH_GUARANTEED, id, &swap_prize::from); s != std::end(GROWGANOTH_GUARANTEED))
        {
            give(event, world, s->to, count);
            say(event, std::format("`4Growganoth`` devours your `w{} {}`` and spits out `w{} {}``!", count, item.raw_name, count, id_to_item(s->to).raw_name));
            return;
        }
        /* By rarity: more items, more tries at a better prize */
        const int rarity = item.rarity >= 999 ? 1 : std::max<int>(1, item.rarity);
        std::vector<const rarity_prize*> fit{};
        for (const rarity_prize &r : GROWGANOTH_REGULAR) if (r.rarity <= rarity) fit.push_back(&r);
        if (fit.empty()) return;
        const int tries = 1 + (int)std::floor(std::log2((double)std::max<short>(1, count)));
        const rarity_prize *best = fit[RandomRange(0, (int)fit.size())];
        for (int t = 1; t < tries; ++t)
        {
            const rarity_prize *other = fit[RandomRange(0, (int)fit.size())];
            if (other->rarity > best->rarity) best = other;
        }
        give(event, world, best->id, 1);
        say(event, std::format("`4Growganoth`` devours your `w{} {}`` and spits out a `w{}``!", count, item.raw_name, id_to_item(best->id).raw_name));
    }
}

/* ---------------- the interface ---------------- */

std::string world_name_refusal(const std::string &name, const ::peer &p)
{
    if (name == "EXIT") return "Exit from what? Click back if you're done playing!";
    static constexpr std::string_view BLOCKED[] = { "SETH", "HAMUMU", "ADMIN", "GOD", "SATAN", "HITLER", "RTSOFT", "HEROMAN", "SYSTEM", "MIKEHOMMEL", "SKIDS", "MODERATOR", "GODS", "THEGODS" };
    if (p.role < MODERATOR && std::ranges::find(BLOCKED, std::string_view{name}) != std::end(BLOCKED))
        return "To reduce confusion, that is not a valid world name. Try another?";
    return {};
}

bool system_owned_world(const std::string &name)
{
    /* The game's own worlds: the special worlds, LEGENDARYMOUNTAIN and START belong to the system account */
    return special_world(name) || name == LEGENDARY_MOUNTAIN || name == "START";
}

bool special_world(const std::string &name)
{
    return name == "GROWGANOTH" || blarney_number(name) >= 0 || wolf_number(name) >= 0 || carnival_world(name) || growch_number(name) >= 0;
}

bool build_special_world(::world &world)
{
    const std::string &name = world.name;
    /* HELL: laid out once, when it is made - then it is everyone's world (old Growtopia), not the system account's */
    if (name == HELL_WORLD) { build_hell(world); return true; }
    if (name == "GROWGANOTH") build_growganoth(world);
    else if (const int b = blarney_number(name); b == 0) build_blarney_hub(world);
    else if (b > 0) build_blarney(world, b);
    else if (const int w = wolf_number(name); w == 0) build_wolf_hub(world);
    else if (w > 0) build_wolfworld(world, w);
    else if (carnival_world(name)) build_carnival(world);
    else if (growch_number(name) >= 0) build_growch(world);
    else return false;
    claim_for_founder(world);
    return true;
}

std::string special_entry_refusal(const ::world &world, const ::peer &p)
{
    if (p.role >= MODERATOR) return {};
    /* HELL (old Growtopia): open to every visitor - only the cursed can't leave it (special_door_refused, special_respawn_refused) */
    if (wolf_number(world.name) > 0 && (p.wolf_world != world.name || p.wolf_until <= now_s()))
        return "`4You can only reach a Wolfworld by blowing a `wWolf Whistle``.``";
    return {};
}

void loaded_special_world(::world &world)
{
    if (world.name != HELL_WORLD) { build_special_world(world); return; }
    /*
      HELL stays as it is (its builds are its history); only its corner is
      kept: the system account's public World Lock and the jammer beside it.
    */
    if (hell_corner(world)) world.save();
}

bool special_tile_refused(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (p->role >= MODERATOR) return false;
    /* HELL: everyone builds and breaks there; nobody locks it, and its lock and jammer stay */
    if (world.name == HELL_WORLD)
    {
        if (packet.id != 32 && (int)packet.punch.y == 0 && (int)packet.punch.x <= 1)
        {
            send_varlist(event.peer, { "OnTalkBubble", p->netid, "`wHELL's lock and jammer stay where they are!``", 0u, 1u });
            return true;
        }
        if (packet.id == 18 || packet.id == 32 || id_to_item(packet.id).type != type::LOCK) return false;
        send_varlist(event.peer, { "OnTalkBubble", p->netid, "`wHELL belongs to everyone - it can't be locked!``", 0u, 1u });
        return true;
    }
    if (!special_world(world.name)) return false;
    if (packet.id == 32) return false; // @note the wrench: signs and doors can be read
    const ::item &item = id_to_item(packet.id);
    if (packet.id != 18 && item.type == type::CONSUMEABLE) return false; // @note potions, the Sigil, the Wolf Whistle...
    if (packet.id == 18) return true; // @note nothing here breaks
    send_varlist(event.peer, { "OnTalkBubble", p->netid, item.type == type::LOCK
        ? "`wThis is a special world - it can't be locked!``" : "`wYou can't build in a special world!``", 0u, 1u });
    return true;
}

bool special_door_refused(ENetEvent &event, ::world &world)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (world.name != HELL_WORLD || p->role >= MODERATOR || !has_mod(*p, mod_kind::CURSED)) return false;
    send_varlist(event.peer, { "OnTalkBubble", p->netid, "The door laughs at you.", 0u, 1u });
    send_varlist(event.peer, ::VariantList{ "OnZoomCamera", 10000.0f, 1000u });
    send_varlist(event.peer, ::VariantList{ "OnSetFreezeState", 0u }, p->netid);
    return true;
}

bool special_respawn_refused(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (p->recent_worlds.back() != HELL_WORLD || p->role >= MODERATOR || !has_mod(*p, mod_kind::CURSED)) return false;
    send_varlist(event.peer, { "OnTalkBubble", p->netid, "I can't respawn right now!", 0u, 1u });
    return true;
}

void special_moved(ENetEvent &event, ::world &world)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (carnival_world(world.name)) return carnival_moved(event, world);
    const int tx = (int)std::floor((p->pos.x + 16.0f) / 32.0f), ty = (int)std::floor((p->pos.y + 16.0f) / 32.0f);
    if (!in_world(tx, ty)) return;
    if (const int b = blarney_number(world.name); b > 0 && event_on(game_event::PATRICKS))
    {
        if (world.blocks[cord(tx, ty)].fg == BLARNEY_STONE) kiss_blarney(event, world, b);
        return;
    }
    if (const int w = wolf_number(world.name); w > 0)
    {
        for (int dx = -1; dx <= 1; ++dx)
            if (in_world(tx + dx, ty) && world.blocks[cord(tx + dx, ty)].fg == GREAT_WOLF_TOTEM) return finish_wolfworld(event, world, w);
    }
}

bool special_sacrifice(ENetEvent &event, ::world &world, short id, short count, int tile_x, int tile_y)
{
    if (world.name != "GROWGANOTH" || !event_on(game_event::HALLOWEEN)) return false;
    if (tile_x < MAW_X0 || tile_x > MAW_X1 || tile_y < MAW_Y0 || tile_y > MAW_Y1) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    modify_item_inventory(event, ::slot(id, (short)-count));
    p->persist();
    security_record(*event.peer, "GROWGANOTH", std::format("sacrificed {} x{}", id, count), false);
    sacrifice_prize(event, world, id, count);
    send_varlist(event.peer, { "OnPlayPositioned", "audio/terraform.wav" }, p->netid);
    return true;
}

int special_consumable(ENetEvent &event, ::world &world, short item_id)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (item_id == SIGIL_OF_KTESH || item_id == ELDER_SIGIL)
    {
        if (world.name != "GROWGANOTH" || !event_on(game_event::HALLOWEEN))
        {
            send_varlist(event.peer, { "OnTalkBubble", p->netid, "The sigil fizzles... try using it near Growganoth!", 0u, 1u });
            return 0;
        }
        p->pos = ::pos{ 50 * 32.0f, 7 * 32.0f };
        send_varlist(event.peer, { "OnSetPos", CL_Vec2f{ p->pos.x, p->pos.y } }, p->netid);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, "`4Growganoth's maw opens before you...``", 0u, 1u });
        return 1;
    }
    if (item_id == WOLF_WHISTLE)
    {
        if (wolf_number(world.name) > 0)
        {
            send_varlist(event.peer, { "OnTalkBubble", p->netid, "You're already in the Wolfworld!", 0u, 1u });
            return 0;
        }
        const std::string to = std::format("WOLFWORLD{}", RandomRange(1, WOLF_WORLDS));
        p->wolf_world = to;
        p->wolf_until = now_s() + (has_mod(*p, mod_kind::MALADY_LUPUS) ? 8 * 60 : WOLF_SECONDS); // @note Lupus: "WOLFWORLD completion time reduced to 8 minutes"
        on::ConsoleMessage(event.peer, "`5You blow the Wolf Whistle...`` You have `w10 minutes`` to reach the `wGreat Wolf Totem``!");
        action::quit_to_exit(event, "", true);
        action::join_request(event, "", to);
        return 1;
    }
    return -1;
}

void special_worlds_tick()
{
    carnival_tick(); // @note game clocks run in milliseconds
    growch_tick();
    static long long last = 0;
    const long long now = now_s();
    if (now == last) return;
    last = now;

    /* A special world loaded before the founder's account existed (or changed) follows the founder now (the lookup is cached) */
    if (now % 10 == 0)
        for (::world &w : worlds)
            if (system_owned_world(w.name)) claim_for_founder(w);

    /* Growganoth's Creepstone Platforms come and go, his Evil Eyes open and shut */
    if (now % 3 == 0 && event_on(game_event::HALLOWEEN))
        for (::world &w : worlds)
        {
            if (w.name != "GROWGANOTH" || w.visitors <= 0) continue;
            ENetPeer *any = nullptr;
            peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &e) { if (!any) any = &e; });
            if (!any) continue;
            ENetEvent ev{ .peer = any };
            const bool gone = (now / 3) % 2 == 1;
            for (const ::pos &at : blinkers(w.name))
            {
                ::block &b = w.blocks[cord(at.x, at.y)];
                const short want = gone ? 0 : CREEPSTONE;
                if (b.fg == want) continue;
                b.fg = want;
                send_tile_update(ev, ::gamePacket{ .id = want, .punch = at }, b, w);
            }
            for (int i = 0; i < (int)w.blocks.size(); ++i)
            {
                ::block &b = w.blocks[i];
                if (b.fg != EVIL_EYE) continue;
                b.state[2] ^= S_TOGGLE;
                send_tile_update(ev, ::gamePacket{ .id = EVIL_EYE, .punch = ::pos(i % 100, i / 100) }, b, w);
            }
        }

    /* The Wolfworld's 10 minutes */
    for (ENetPeer *e : peers("", PEER_ALL))
    {
        ::peer *p = static_cast<::peer*>(e->data);
        if (!p || p->wolf_world.empty() || p->wolf_until > now) continue;
        const bool inside = p->recent_worlds.back() == p->wolf_world;
        p->wolf_world.clear();
        p->wolf_until = 0;
        if (!inside) continue;
        ENetEvent ev{ .peer = e };
        on::ConsoleMessage(e, "`5The power of the wolf wears off...`` You return to the real world.");
        action::quit_to_exit(ev, "", false);
    }
}
