#include "pch.hpp"
#include "action/adventure.hpp"
#include "action/maladies.hpp"
#include "action/ghosts.hpp"
#include "action/npc_events.hpp"
#include "action/respawn.hpp"
#include "tools/anticheat.hpp"
#include "database/playmods.hpp"
#include "action/dialog_return/legendary.hpp"
#include "automate/geiger.hpp"
#include "onVariant/SetBux.hpp"
#include "onVariant/SetClothing.hpp"
#include <chrono>

#include "action/special_worlds.hpp"
#include "action/game_generator.hpp"
#include "action/fishing.hpp"
#include "action/consumables.hpp"
#include "gamePacket/tile_change.hpp"
#include "tools/time.hpp"
#include "movement.hpp"

/*
  WORLD BOUNDARIES.

  The client keeps the character inside the world, but in ghost mode (/ghost,
  S_GHOST) collision is off: a staff member jumping repeatedly went over the
  top of the world (y < 0) and got stuck outside; the same can happen at the
  sides and the bottom. A hacked client can also send an out-of-world
  position. The server clamps the position into the world and puts a player
  who strays outside back in with OnSetPos; if an invalid number (NaN/infinity)
  arrives, the player goes to the spawn point.
*/
namespace
{
    constexpr float MIN_X = 0.0f, MIN_Y = 0.0f;
    constexpr float MAX_X = (100 - 1) * 32.0f; // @note the character is 32x32, the position is the top-left corner
    constexpr float MAX_Y = (60 - 1) * 32.0f;
    constexpr float SLACK = 12.0f;             // @note small overflows at the boundary (animation) are allowed

    /*
      SACK O' JOY ("Cheerful Giver", Growtopia): "Wearing this makes you scatter
      your gems around as you move." One of your own gems falls where you are
      for every tile you walk, at most a few a second; none once you have none.
    */
    constexpr long long JOY_GAP_MS = 250;

    /*
      GHOSTS HAVE NO WORLD EDGES. With /ghost on (S_GHOST) staff may fly out
      past the sides and the top (the 5.61 client keeps a noclip player in
      only at the bottom): nothing pulls them back and the others see them
      out there. What the server itself works with (rest, reach, Geiger, drops)
      stays the nearest point inside the world, so no tile outside it is ever
      looked up. With /ghost off again the usual edge brings them back in.
    */
    constexpr float GHOST_ROAM = 200 * 32.0f; // @note how far out the others are shown (a sanity limit, not a wall)

    ::pos inside(const ::pos &at) { return ::pos{ std::clamp(at.x, MIN_X, MAX_X), std::clamp(at.y, MIN_Y, MAX_Y) }; }

    void cheerful_giver(ENetEvent &event, ::peer &p, const ::pos &from, const ::pos &to)
    {
        if (p.gems <= 0 || std::ranges::find(p.clothing, (float)SACK_O_JOY) == p.clothing.end()) return;
        if (std::abs(to.x - from.x) + std::abs(to.y - from.y) < 4.0f) return; // @note standing still
        p.joy_walked += std::abs(to.x - from.x) + std::abs(to.y - from.y);
        const long long now = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
        if (p.joy_walked < 32.0f || now - p.joy_drop_ms < JOY_GAP_MS) return;
        auto w = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        if (w == worlds.end()) return;
        p.joy_walked = 0.0f;
        p.joy_drop_ms = now;
        p.gems -= 1;
        on::SetBux(event);
        object_source = "Sack O' Joy";
        add_object(event, ::slot(112, 1), ::pos{ to.x + 8.0f, to.y + 8.0f }, *w);
    }
}

namespace
{
    constexpr short DEAR_JOHN_TRACTOR = 898;

    /* Dear John Tractor ("Tree Harvesting": "The tractor will do it for you!"): a fully grown tree it drives over is harvested */
    void tractor_harvest(ENetEvent &event, ::peer &p)
    {
        if ((short)p.clothing[clothing::FEET] != DEAR_JOHN_TRACTOR) return;
        auto w = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        if (w == worlds.end()) return;
        const ::pos tile = p.pos.by_32(true);
        if (!in_world((int)tile.x, (int)tile.y)) return;
        const ::block &b = w->blocks[cord((int)tile.x, (int)tile.y)];
        const ::item &seed = id_to_item(b.fg);
        if (b.fg == 0 || seed.type != type::SEED) return;
        auto tree = std::ranges::find(w->trees, tile, &::tree::pos);
        if (tree == w->trees.end() || ticks() - tree->tick < (u_int)std::max(seed.tick, 0)) return; // @note only a grown tree - a sapling would take damage
        tile_change(event, ::gamePacket{ .type = 3, .id = 18, .punch = tile });
    }
}

void movement(ENetEvent& event, ::gamePacket gamePacket)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (pPeer->netid == 0) return; // @note not in a world

    const bool ghost = (pPeer->state & S_GHOST) != 0; // @note no world edges for a ghost (see above)
    ::pos at = gamePacket.pos;
    bool moved_back = false;
    if (!std::isfinite(at.x) || !std::isfinite(at.y))
    {
        at = pPeer->rest_pos;
        moved_back = true;
    }
    else if (!ghost && (at.x < MIN_X - SLACK || at.x > MAX_X + SLACK || at.y < MIN_Y - SLACK || at.y > MAX_Y + SLACK))
    {
        at.x = std::clamp(at.x, MIN_X, MAX_X);
        at.y = std::clamp(at.y, MIN_Y, MAX_Y);
        moved_back = true;
    }
    if (moved_back)
    {
        gamePacket.pos = at;
        gamePacket.speed = ::pos{ 0.0f, 0.0f };
        send_varlist(event.peer, { "OnSetPos", CL_Vec2f{ at.x, at.y } }, pPeer->netid);
    }

    if (ghost)
    {
        gamePacket.pos.x = std::clamp(gamePacket.pos.x, MIN_X - GHOST_ROAM, MAX_X + GHOST_ROAM); // @note what the others are shown
        gamePacket.pos.y = std::clamp(gamePacket.pos.y, MIN_Y - GHOST_ROAM, MAX_Y + GHOST_ROAM);
    }
    const ::pos here = ghost ? inside(gamePacket.pos) : gamePacket.pos; // @note what the server works with: always a point in the world

    if (!moved_back)
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            anticheat::movement(*event.peer, *w, here); // @note speed and wall-clipping heuristics (review only)

    if (!moved_back) cheerful_giver(event, *pPeer, pPeer->pos, here);
    if (!moved_back && std::abs(here.x - pPeer->pos.x) + std::abs(here.y - pPeer->pos.y) >= 4.0f)
        maybe_catch_malady(*event.peer, malady::CHICKEN_FEET, 20000); // @note caught by walking
    pPeer->pos = here;
    if (!moved_back) tractor_harvest(event, *pPeer);
    if (!moved_back)
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            adventure_step(event, *w); // @note an Adventure Brazier with a Torch (action/adventure.cpp)
    if ((short)pPeer->clothing[clothing::HAND] == GEIGER_COUNTER || (short)pPeer->clothing[clothing::HAND] == DEAD_GEIGER_COUNTER)
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            geiger_step(event, *w); // @note the Geiger Counter's signal and finds
    if (pPeer->recent_worlds.back() == LEGENDARY_MOUNTAIN)
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            legendary_orb_touch(event, *w); // @note the Great Legendary Orb
    fishing_moved(event); // @note walking away from the line loses the bait
    if ((gamePacket.state & 0x200) && pPeer->fish_bait != 0) // @note a punch while the line is out: reel in (a punch on bare water is no tile change)
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            fishing_punch(event, *w, true);
    if (pPeer->game.in)
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            game_moved(event, *w, gamePacket.state, gamePacket.punch); // @note goals, flags and punches in a Game Generator game
    if (has_mod(*pPeer, mod_kind::ZOMBIE))
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            zombie_bite(event, *w, gamePacket.state, gamePacket.punch); // @note a zombie's punch infects whoever it lands on
    if ((short)pPeer->clothing[clothing::HAND] == 3716 && (gamePacket.state & 0x200)) // @note Neutron Gun, a punch
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            neutron_beam(event, *w, gamePacket.state, gamePacket.punch); // @note the beam pulls ghosts (action/ghosts.cpp)
    if (gamePacket.state & 0x200) // @note a punch: the Ultra Pinata, the Thanksgiving Turkeys (action/npc_events.cpp)
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            npc_event_punch(event, *w, gamePacket.state, gamePacket.punch);
    if (special_world(pPeer->recent_worlds.back()))
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name); w != worlds.end())
            special_moved(event, *w); // @note the Blarney Stone, the Great Wolf Totem
    pPeer->facing_left = gamePacket.state & state::S_MOVE_LEFT;

    /* add fireproof only take away 1 hp instead of 2 */
    if ((gamePacket.state & state::S_LAVA_HIT) && !has_mod(*pPeer, mod_kind::LAVA_PROOF)) pPeer->pain_hp -= 2; // @note Spike Juice: immune
    if (pPeer->pain_hp <= 0) action::respawn(event, ""), pPeer->pain_hp = 10;

    gamePacket.netid = pPeer->netid;
    state_visuals(*event.peer, std::move(gamePacket)); // finished.
}
