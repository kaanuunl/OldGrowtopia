#include "pch.hpp"
#include <chrono>
#include <unordered_map>
#include "tools/random.hpp"
#include "tools/create_dialog.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/ghosts.hpp"
#include "spirit_board.hpp"

namespace
{
    constexpr short DARK_SPIRIT_BOARD = 6060, SPIRIT_BOARD_ID = 6062;
    constexpr int RADIUS = 3;                  // @note "must stand within a 3 block radius of the board"
    constexpr long long TOGETHER_MS = 5000;    // @note "all players must complete the correct command at the same time"

    /* The riddles (wiki); /fp only from the Dark Spirit Board */
    struct mood { std::string_view emote, line; bool dark_only; };
    constexpr mood MOODS[] = {
        { "no",       "and I don't like it...", false },
        { "cheer",    "and I'm SOOOOOOOoooo hyped! ...", false },
        { "wave",     "and I feel like greeting someone...", false },
        { "rolleyes", "and you're unbelievable. I mean, really?! Come on...", false },
        { "idk",      "Meh...", false },                  // @note /idk or /shrug
        { "dance",    "And I just want to party...", false },
        { "fold",     "I am not impressed...", false },   // @note /fa or /fold
        { "furious",  "and I'm so mad i could scream...", false },
        { "yes",      "Is everything good?...", false },
        { "love",     "I feel love in the air...", false },
        { "fp",       "and I can't believe what just happened. I mean, WHY?...", true },
    };

    struct seance
    {
        short board{};
        short item{};       // @note what the spirit wants worn
        int wearers{};      // @note by how many of them
        int mood{ -1 };     // @note the riddle asked (MOODS), -1 before "How can we bring you here?"
        std::unordered_map<int, long long> did{}; // @note user id -> when they showed the mood
    };
    std::unordered_map<std::string, seance> seances{}; // @note "WORLD:tile index"

    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    std::string key_of(const ::world &world, int x, int y) { return std::format("{}:{}", world.name, cord(x, y)); }
    bool dark(short board) { return board == DARK_SPIRIT_BOARD; }
    std::size_t needed(short board) { return dark(board) ? 5 : 2; } // @note "Requires 5 brave Growtopians" / "at least two players"
    bool wears(const ::peer &p, short id) { return std::ranges::any_of(p.clothing, [id](float c) { return (short)c == id; }); }

    /* Those within 3 tiles of the board */
    std::vector<ENetPeer*> around(const ::world &world, int x, int y)
    {
        std::vector<ENetPeer*> out{};
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) {
            const ::peer *p = static_cast<::peer*>(e.data);
            if (!p || p->netid == 0 || (p->state & S_GHOST) || (p->state & S_INVISIBLE)) return;
            const int px = (int)((p->pos.x + 16.0f) / 32.0f), py = (int)((p->pos.y + 16.0f) / 32.0f);
            if (std::abs(px - x) <= RADIUS && std::abs(py - y) <= RADIUS) out.push_back(&e);
        });
        return out;
    }
    std::size_t wearing(const std::vector<ENetPeer*> &here, short item)
    {
        return (std::size_t)std::ranges::count_if(here, [item](ENetPeer *e) { return wears(*static_cast<::peer*>(e->data), item); });
    }

    /* Clothes spliced from two seeds: what a spirit may ask for (a Dark Spirit Board asks for rarer ones) */
    short pick_item(bool is_dark)
    {
        static std::vector<short> pools[2]{};
        std::vector<short> &pool = pools[is_dark ? 1 : 0];
        if (pool.empty())
            for (const ::item &it : items)
            {
                if (it.type != type::CLOTHING || it.cloth_type >= clothing::ANCES || (it.cat & CAT_UNTRADEABLE)) continue;
                if (it.rarity < 1 || it.rarity > (is_dark ? 80 : 50)) continue;
                if ((std::size_t)it.id + 1 >= items.size()) continue;
                const ::item &seed = items[it.id + 1];
                if (seed.type != type::SEED || seed.splice[0] == 0 || seed.splice[1] == 0) continue;
                pool.push_back((short)it.id);
            }
        return pool.empty() ? 0 : pool[RandomRange(0, (int)pool.size())];
    }

    seance &seance_of(const ::world &world, int x, int y, short board)
    {
        seance &s = seances[key_of(world, x, y)];
        if (s.board != board || s.item == 0) // @note a new board (or another one put here): a new spirit
        {
            s = seance{ .board = board, .item = pick_item(dark(board)) };
            s.wearers = dark(board) ? RandomRange(2, 6) : RandomRange(1, 3);
        }
        return s;
    }

    void send(ENetPeer &peer, ::create_dialog &d, int x, int y)
    {
        d.embed_data("tilex", x).embed_data("tiley", y);
        send_varlist(&peer, { "OnDialogRequest", d.end_dialog("spirit_board", "Close", "") });
    }
    ::create_dialog head(short board)
    {
        ::create_dialog d{};
        d.set_default_color("`o").add_label_with_icon("big", std::format("`w{}``", id_to_item(board).raw_name), board);
        return d;
    }
    void wobble(ENetPeer &peer, short board, int x, int y)
    {
        ::create_dialog d = head(board);
        d.add_textbox("You sense a presence in the room...")
            .add_textbox("The planchette wobbles and then remains still...")
            .add_textbox("Perhaps you need more people to help.");
        send(peer, d, x, y);
    }
    void questions(::create_dialog &d)
    {
        d.add_spacer("small")
            .add_button("require", "What do you require of us?")
            .add_button("bring", "How can we bring you here?");
    }
    void item_clues(ENetPeer &peer, const seance &s, int x, int y, int seed)
    {
        const ::item &it = id_to_item(s.item);
        const ::item &made = id_to_item(items[it.id + 1].splice[std::clamp(seed, 0, 1)]);
        ::create_dialog d = head(s.board);
        d.add_textbox("The planchette drifts from letter to letter...")
            .add_textbox(std::format("It begins with `w{}``...", it.raw_name.empty() ? '?' : (char)std::toupper((unsigned char)it.raw_name[0])))
            .add_textbox(s.wearers == 1 ? "`wOne`` of you must wear it..." : std::format("`w{}`` of you must wear it...", s.wearers))
            .add_textbox(std::format("Its rarity is `w{}``...", it.rarity))
            .add_textbox(std::format("It is made with a `w{}``...", made.raw_name))
            .add_spacer("small")
            .add_button("made", "How is it made?")
            .add_button("bring", "How can we bring you here?");
        send(peer, d, x, y);
    }

    /* Everyone at the board showed the mood together: the spirit comes over */
    void answered(ENetPeer &by, ::world &world, int x, int y, short board)
    {
        seances.erase(key_of(world, x, y));
        const ::pos tile{ (float)x, (float)y };
        auto tell = [&](const std::string &line) { peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &o) { on::ConsoleMessage(&o, line); }); };
        ENetEvent event{ .peer = &by };
        send_particle_effect(event, tile.by_32(), { 0.0f, (float)0x2c });

        if (!dark(board))
        {
            const int n = release_ghosts(world, tile, RandomRange(1, 6)); // @note "Between 1-5 Ghosts (regular ghost or mind ghost)"
            if (n == 0) return tell("`5The spirit fades away...`` (a `wGhost Charm`` keeps ghosts out of this world)");
            return tell(std::format("`5The planchette spins wildly - {} ghost{} slip{} through from the Other Side!``", n, n == 1 ? "" : "s", n == 1 ? "s" : ""));
        }
        /* "it will either make the board explode and nothing happens, spawns in 6-8 Ghosts/Mind Ghosts or will summon the Boss Ghost" */
        const int roll = RandomRange(0, 100);
        if (roll >= 70 && summon_boss_ghost(world, tile))
            return tell("`4A BOSS GHOST HAS BEEN SUMMONED!`` Trap it in a containment field and weaken it with Neutron Guns!");
        if (roll >= 25)
        {
            const int n = release_ghosts(world, tile, RandomRange(6, 9));
            if (n > 0) return tell(std::format("`4The veil is torn!`` {} ghosts pour out of the Dark Spirit Board!", n));
        }
        ::block &b = world.blocks[cord(x, y)];
        b.fg = 0;
        b.hits[0] = 0;
        send_tile_update(event, ::gamePacket{ .punch = tile }, b, world);
        send_particle_effect(event, tile.by_32(), { 0.0f, (float)0x61 });
        tell("`4The Dark Spirit Board explodes!`` The powers from beyond the veil were too strong for it.");
    }
}

void show_spirit_board(ENetEvent &event, ::world &world, const ::pos &tile)
{
    const int x = (int)tile.x, y = (int)tile.y;
    if (!in_world(x, y)) return;
    const short board = (short)world.blocks[cord(x, y)].fg;
    if (board != SPIRIT_BOARD_ID && board != DARK_SPIRIT_BOARD) return;
    if (around(world, x, y).size() < needed(board)) return wobble(*event.peer, board, x, y);
    seance_of(world, x, y, board);
    ::create_dialog d = head(board);
    d.add_textbox("You sense a presence in the room...")
        .add_textbox("The planchette slowly comes to life and begins to drift across the board...")
        .add_textbox("Ask your questions.");
    questions(d);
    send(*event.peer, d, x, y);
}

void spirit_board_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->recent_worlds.back().empty()) return;
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    int x = -1, y = -1;
    try { x = std::stoi(hPipe["tilex"]); y = std::stoi(hPipe["tiley"]); } catch (...) { return; }
    if (!in_world(x, y)) return;
    const short board = (short)w->blocks[cord(x, y)].fg;
    if (board != SPIRIT_BOARD_ID && board != DARK_SPIRIT_BOARD) return;

    const std::vector<ENetPeer*> here = around(*w, x, y);
    if (std::ranges::find(here, event.peer) == here.end()) return; // @note a seance is held at the board
    if (here.size() < needed(board)) return wobble(*event.peer, board, x, y);
    seance &s = seance_of(*w, x, y, board);
    if (s.item == 0) return;

    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "require")
    {
        ::create_dialog d = head(board);
        d.add_textbox("I need a specific item to be worn to build up enough energy for me to come over.")
            .add_spacer("small")
            .add_button("item", "What item do we need?")
            .add_button("bring", "How can we bring you here?");
        return send(*event.peer, d, x, y);
    }
    if (clicked == "item") return item_clues(*event.peer, s, x, y, 0);
    if (clicked == "made") return item_clues(*event.peer, s, x, y, RandomRange(0, 2)); // @note "may provide another seed needed to splice the item"
    if (clicked != "bring") return;

    if (wearing(here, s.item) < (std::size_t)s.wearers)
    {
        ::create_dialog d = head(board);
        d.add_textbox("The planchette wobbles...")
            .add_textbox("There is not enough energy here for me to come over.")
            .add_textbox("I need a specific item to be worn to build up enough energy for me to come over.")
            .add_spacer("small")
            .add_button("item", "What item do we need?");
        return send(*event.peer, d, x, y);
    }
    if (s.mood < 0)
    {
        std::vector<int> pick{};
        for (int i = 0; i < (int)std::size(MOODS); ++i) if (!MOODS[i].dark_only || dark(board)) pick.push_back(i);
        s.mood = pick[RandomRange(0, (int)pick.size())];
        s.did.clear();
    }
    ::create_dialog d = head(board);
    d.add_textbox("The mood in the room needs to match mine...")
        .add_textbox("...")
        .add_textbox(std::string{ MOODS[s.mood].line });
    send(*event.peer, d, x, y);
}

void spirit_board_emote(ENetPeer &peer, std::string_view emote)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p || p->netid == 0 || p->recent_worlds.back().empty() || seances.empty()) return;
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    const std::string prefix = w->name + ":";
    const long long now = now_ms();
    for (auto it = seances.begin(); it != seances.end(); ++it)
    {
        if (!it->first.starts_with(prefix) || it->second.mood < 0 || MOODS[it->second.mood].emote != emote) continue;
        const int index = std::atoi(it->first.c_str() + prefix.size()), x = index % 100, y = index / 100;
        seance &s = it->second;
        if (!in_world(x, y) || w->blocks[cord(x, y)].fg != s.board) continue;
        const std::vector<ENetPeer*> here = around(*w, x, y);
        if (std::ranges::find(here, &peer) == here.end()) continue;
        s.did[p->user_id] = now;
        if (here.size() < needed(s.board) || wearing(here, s.item) < (std::size_t)s.wearers) continue;
        const bool together = std::ranges::all_of(here, [&](ENetPeer *e) {
            auto d = s.did.find(static_cast<::peer*>(e->data)->user_id);
            return d != s.did.end() && now - d->second <= TOGETHER_MS;
        });
        if (!together) continue;
        const short board = s.board;
        answered(peer, *w, x, y, board); // @note erases the seance: stop here
        return;
    }
}
