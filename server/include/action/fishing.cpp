#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "action/dialog_return/legendary.hpp"
#include "action/carnival.hpp"
#include "automate/events.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "action/maladies.hpp"
#include "fishing.hpp"

namespace
{
    constexpr short FISHING_ROD = 2912, EZ_ROD = 3008, LICORICE_ROD = 3010, GOLDENROD = 3040, CURSED_ROD = 3100, RAINBOW_ROD = 5740, THANKSGIVING_ROD = 10262;
    constexpr short RELIABLE_ANOMAROD = 6254, PRISTINE_ANOMAROD = 6256, EXQUISITE_ANOMAROD = 6258, ELEGANT_ANOMAROD = 6932;
    constexpr short RODS[] = { FISHING_ROD, EZ_ROD, LICORICE_ROD, GOLDENROD, CURSED_ROD, RAINBOW_ROD, THANKSGIVING_ROD, RELIABLE_ANOMAROD, PRISTINE_ANOMAROD, EXQUISITE_ANOMAROD, ELEGANT_ANOMAROD };

    /* The regular baits, worst first: each can also fish up the next one */
    constexpr short BAITS[] = { 2914, 3012, 3014, 3016, 3018, 3020 }; // @note Wiggly Worm, Shiny Flashy Thing, Salmon Eggs, Fishing Fly, Shrimp Lure, Whizmo Gizmo
    constexpr short OTHERWORLDLY[] = { 4246, 4248, 3098 };            // @note Minor, Lesser, Otherworldly Bait
    constexpr short CANDY_CANE_BAIT = 3218, CATCH_OF_THE_DAY = 3432, URANIUM_LURE = 5526, MEGA_PELLET = 5528;

    struct fish { short id; short max_lb; };
    constexpr fish REGULAR[] = { {3000, 15}, {3026, 30}, {3030, 50}, {3038, 70}, {3032, 90}, {3034, 120}, {3036, 160}, {3814, 160}, {4958, 200}, {3024, 200}, {7744, 200} };
    constexpr fish HALLOWEEN[] = { {3094, 200}, {3092, 200}, {3096, 200} };
    constexpr fish WINTER[] = { {3226, 180}, {3224, 150}, {3220, 200}, {3222, 120}, {5448, 200}, {5450, 50} };
    /* What else comes up on the line (Guide:Fishing "Non-fish") */
    constexpr short JUNK[] = { 3022, 444, 8966, 8964, 3810, 1520, 1522, 3448, 3028, 8256, 846, 1542, 3008, 344, 3184, 10026 };
    constexpr short BRAINWORMS = 8542;

    constexpr float SPLASH_PARTICLE = 35.0f; // @note the client's water splash (with audio/splash.wav), 10 at a time

    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    short rod_of(const ::peer &p)
    {
        const short hand = (short)p.clothing[clothing::HAND];
        return std::ranges::find(RODS, hand) != std::end(RODS) ? hand : 0;
    }

    int bait_tier(short bait)
    {
        if (const auto it = std::ranges::find(BAITS, bait); it != std::end(BAITS)) return (int)(it - std::begin(BAITS)) + 1;
        if (const auto it = std::ranges::find(OTHERWORLDLY, bait); it != std::end(OTHERWORLDLY)) return 4 + (int)(it - std::begin(OTHERWORLDLY));
        if (bait == CANDY_CANE_BAIT || bait == CATCH_OF_THE_DAY) return 5;
        if (bait == URANIUM_LURE || bait == MEGA_PELLET) return 6;
        return 0;
    }

    void gone_fishin(const ::peer &p, int mode, const ::pos &tile)
    {
        const ::blob blob = compress_state(::gamePacket{ .type = (int)(0x1fu | ((u_int)mode << 24)), .netid = p.netid, .punch = tile });
        peers(p.recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &e) { send_data(e, blob); });
    }

    void end_line(::peer &p, bool tell_world = true)
    {
        if (p.fish_bait == 0) return;
        if (tell_world && p.netid != 0) gone_fishin(p, 2, p.fish_tile);
        p.fish_bait = 0;
        p.fish_bite_at = p.fish_bite_end = 0;
    }

    void say(ENetPeer &peer, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(peer.data);
        send_varlist(&peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
        on::ConsoleMessage(&peer, text);
    }

    long long next_bite(const ::peer &p)
    {
        const int base = RandomRange(4000, 12000);
        return now_ms() + (rod_of(p) == LICORICE_ROD ? base / 2 : base);
    }

    void give(ENetEvent &event, ::world &world, short id, short count)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const bool new_slot = std::ranges::find(p->slots, id, &::slot::id) == p->slots.end();
        const int fits = (new_slot && (int)p->slots.size() >= p->slot_size) ? 0 : std::min<int>(count, inventory_room(*p, id));
        if (fits > 0) modify_item_inventory(event, ::slot(id, (short)fits));
        if (count - fits > 0)
        {
            object_source = "fishing";
            add_object(event, ::slot(id, (short)(count - fits)), ::pos{ p->pos.x + 8.0f, p->pos.y + 8.0f }, world);
        }
    }

    /* The catch: a fish of the bait's kind and size, sometimes something else, sometimes the next bait */
    void land(ENetEvent &event, ::world &world)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const short bait = p->fish_bait, rod = rod_of(*p);
        const int tier = bait_tier(bait);
        if (RandomRange(1, 100) <= 8)
        {
            const short junk = JUNK[RandomRange(0, (int)std::size(JUNK))];
            give(event, world, junk, 1);
            say(*event.peer, std::format("You caught a `w{}``!", id_to_item(junk).raw_name));
            return;
        }
        const fish *pool = REGULAR; int n = (int)std::size(REGULAR);
        if (std::ranges::find(OTHERWORLDLY, bait) != std::end(OTHERWORLDLY)) { pool = HALLOWEEN; n = (int)std::size(HALLOWEEN); }
        else if (bait == CANDY_CANE_BAIT) { pool = WINTER; n = (int)std::size(WINTER); }
        /* Better baits reach the bigger fish of the pool */
        const int reach = pool == REGULAR ? std::clamp(3 + 2 * tier, 1, n) : n;
        const fish &f = pool[RandomRange(0, reach)];
        double share = 0.15 + 0.85 * std::pow(RandomRange(0, 1000) / 1000.0, 1.6 - tier * 0.15);
        if (rod == GOLDENROD) share *= 1.25;
        else if (rod == EXQUISITE_ANOMAROD) share *= 1.10;
        if (has_mod(*p, mod_kind::FISHING_SKILL)) share *= 1.05; // @note Beer-Battered Fish And Chips: "Catch 5% larger fish!"
        short lb = (short)std::clamp((int)std::lround(f.max_lb * share), 1, (int)f.max_lb);
        if (has_mod(*p, mod_kind::GUILD_BIG_FISH) && RandomRange(0, 10) == 0) lb = (short)std::min(200, lb * 2); // @note Guild Potion - Big Fish: "a 10% chance of catching a fish with double the size"
        if (has_mod(*p, mod_kind::MALADY_BRAINWORMS)) lb = (short)std::max(1, lb * 3 / 4); // @note Brainworms: "reduced fishing skill"
        const bool perfect = lb == f.max_lb;
        give(event, world, f.id, lb);
        std::string line = std::format("You caught a `w{} lb {}``!{}", lb, id_to_item(f.id).raw_name, perfect ? " `5It's a perfect fish!``" : "");
        if (perfect && RandomRange(1, 100) <= 25) { give(event, world, BRAINWORMS, 1); line += " And a `wVile Vial - Brainworms``!"; }
        if (const auto it = std::ranges::find(BAITS, bait); it != std::end(BAITS) && it + 1 != std::end(BAITS) && RandomRange(1, 100) <= 15)
        {
            give(event, world, *(it + 1), 1);
            line += std::format(" Something else was on the hook: a `w{}``!", id_to_item(*(it + 1)).raw_name);
        }
        if (has_mod(*p, mod_kind::FISH_GEMS) && lb >= 5) // @note Homemade Fish Taco: "1 gem for every 5lbs of fish the player catches (e.g. 25lb for 5 gems)"
        {
            p->gems += lb / 5;
            on::SetBux(event);
            line += std::format(" `2Fishy Gems:`` +{} Gems!", lb / 5);
        }
        if (has_mod(*p, mod_kind::SPARKLING_GEMS)) // @note Gemonade: 125 bonus gems a fish (wiki)
        {
            p->gems += 125;
            on::SetBux(event);
            line += " `2Sparkling Gems:`` +125 Gems!";
        }
        say(*event.peer, line);
        p->add_xp(event, 1 + lb / 20);
        maybe_catch_malady(*event.peer, malady::BRAINWORMS, 150); // @note "Catching fish" is how Brainworms is caught
        ring_track(*event.peer, legend_act::FISH_LB, lb);
        security_record(*event.peer, "FISHING", std::format("caught {} x{} with bait {}", f.id, lb, bait), false);
    }
}

int fishing_bait(ENetEvent &event, ::world &world, short item_id, const ::pos &tile)
{
    if (bait_tier(item_id) == 0) return -1;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto bubble = [&](const std::string &text) { send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u }); return 0; };
    if (!rod_of(*p)) return bubble("You need to be holding a fishing rod to fish!");
    const int tx = (int)tile.x, ty = (int)tile.y;
    if (!in_world(tx, ty) || !(world.blocks[cord(tx, ty)].state[3] & S_WATER)) return bubble("Use bait on water to fish!");
    const ::pos me = p->pos.by_32(true);
    if (std::abs(me.x - tile.x) > 1 || std::abs(me.y - tile.y) > 1) return bubble("You need to stand closer to the water!");
    if (p->fish_bait != 0) return bubble("You're already fishing!");
    p->fish_bait = item_id;
    p->fish_tile = tile;
    p->fish_from = p->pos;
    p->fish_bite_at = next_bite(*p);
    p->fish_bite_end = 0;
    p->fish_cast = now_ms();
    gone_fishin(*p, 0, tile);
    return 1;
}

bool fishing_punch(ENetEvent &event, ::world &world, bool from_movement)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const long long now = now_ms();
    /*
      The punch that reels in reaches the server as the movement's punch flag
      (the client sends no tile change for a punch on bare water) and, over a
      tile with something in it, as a tile change too: whichever comes first
      reels in, the other is the same punch.
    */
    if (p->fish_bait == 0) return p->fish_reeled != 0 && now - p->fish_reeled < 400;
    if (from_movement && now - p->fish_cast < 800) return false; // @note the arm still swinging from the cast
    p->fish_reeled = now;
    const bool biting = p->fish_bite_end != 0 && now <= p->fish_bite_end;
    if (biting || (rod_of(*p) == THANKSGIVING_ROD && now >= p->fish_bite_at)) land(event, world); // @note the Thanksgiving rod never misses
    else say(*event.peer, "`4Too soon!`` The fish got away with your bait.");
    end_line(*p);
    return true;
}

void fishing_moved(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (p->fish_bait == 0) return;
    if (std::abs(p->pos.x - p->fish_from.x) <= 8.0f && std::abs(p->pos.y - p->fish_from.y) <= 8.0f) return;
    end_line(*p);
    on::ConsoleMessage(event.peer, "You moved and lost your bait.");
}

void fishing_stop(::peer &p) { end_line(p, false); }

void fishing_tick()
{
    const long long now = now_ms();
    for (ENetPeer *e : peers("", PEER_ALL))
    {
        ::peer *p = static_cast<::peer*>(e->data);
        if (!p || p->fish_bait == 0 || p->netid == 0) continue;
        if (p->fish_bite_end != 0 && now > p->fish_bite_end)
        {
            /* Missed it: another splash later */
            p->fish_bite_end = 0;
            p->fish_bite_at = next_bite(*p);
            continue;
        }
        if (p->fish_bite_end == 0 && now >= p->fish_bite_at)
        {
            p->fish_bite_end = now + (rod_of(*p) == EZ_ROD ? 3000 : 1500);
            const CL_Vec2f at{ p->fish_tile.x * 32.0f + 16.0f, p->fish_tile.y * 32.0f + 16.0f };
            peers(p->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &v) {
                for (int k = 0; k < 6; ++k) send_varlist(&v, { "OnParticleEffect", (u_int)SPLASH_PARTICLE, at, (float)RandomRange(200, 340), 0.5f });
            });
            send_varlist(e, { "OnPlayPositioned", "audio/splash.wav" }, p->netid);
        }
    }
}
