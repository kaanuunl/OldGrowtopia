#include "pch.hpp"
#include "action/dialog_return/xenonite.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "database/playmods.hpp"
#include "action/dialog_return/rift.hpp"
#include "action/dialog_return/morph.hpp"
#include "action/consumables.hpp"
#include "SetClothing.hpp"

#include <ctime>

namespace
{
    void send_clothing(ENetPeer &target, const ::peer &p)
    {
        send_varlist(&target, {
            "OnSetClothing", 
            CL_Vec3f{p.clothing[clothing::HAIR], p.clothing[clothing::SHIRT], p.clothing[clothing::LEGS]}, 
            CL_Vec3f{p.clothing[clothing::FEET], p.clothing[clothing::FACE], p.clothing[clothing::HAND]}, 
            CL_Vec3f{p.clothing[clothing::BACK], p.clothing[clothing::HEAD], p.clothing[clothing::CHARM]}, 
            ((p.state & S_GHOST) || p.silent) ? -140 : shown_skin(p), // @note a skin mod (Feeling Blue...) wins
            CL_Vec3f{p.clothing[clothing::ANCES], 0.0f, 0.0f}
        }, p.netid);
        send_rift(target, p); // @note the Rift Cape / Wings looks ride with the clothes
        send_morph(target, p); // @note and the morph form (Nix, Edward...)
    }

    /*
      Reach bytes of SET_CHARACTER_STATE (verified in the official client):
      byte 2 = build range, byte 3 = punch range, each 0x80 + extra tiles on top
      of the default 2. The client applies them only to its own avatar and
      resets them on every OnSpawn, so they ride along with every character
      state. Staff build and punch 10 tiles away; developers spawn with
      smstate, which already lifts the client's reach limit.
    */
    constexpr u_int DEFAULT_RANGE = 0x80u;
    constexpr u_int STAFF_RANGE = 0x80u + 8u;
    constexpr int FIREPROOF = 0x200; // @note character state bit: Heat Resist
    constexpr int NO_FACE_STATE = 0x10; // @note character state bit: no face (eyes and mouth hidden)

    ::gamePacket character_state(const ::peer &p)
    {
        const bool staff = p.role >= MODERATOR;
        u_int build = staff ? STAFF_RANGE : DEFAULT_RANGE, punch = build;
        /* Duct tape over the mouth: drawn for everyone while the player is muted or taped (peer::taped) */
        int state = (p.state & ~S_DUCT_TAPE) | (p.taped() ? S_DUCT_TAPE : 0);
        float punch_power = 200.0f, speed = 250.0f, gravity = 1000.0f;

        /* "Punch Power" mod (Sakura's Revenge, the crowns...): the stronger knockback of Xenonite's Strong Punch */
        for (float cloth : p.clothing)
            if (const playmod_item *mod = cloth > 0 ? punch_damage_item((int)cloth) : nullptr;
                mod && (std::string_view{mod->label}.find("Punch Power") != std::string_view::npos || mod->id == RING_OF_FORCE)) punch_power = 500.0f; // @note Ring Of Force: Punch Damage + Punch Power (wiki)
        if ((int)p.clothing[clothing::HAND] == FIRE_HOSE) punch_power = 500.0f; // @note the "Fire Hose" mod: Punch Power + Punch Range

        /* "Punch Range" mods (Stone Spear's Throwing Spear, the spears and lances, "Double Jump + Punch Range: Nix"...): one tile further */
        for (float cloth : p.clothing)
            if (cloth > 0)
                for (const playmod_item *mod : { punch_damage_item((int)cloth), other_mod_item((int)cloth), double_jump_item((int)cloth) })
                    if (mod && (std::string_view{mod->label}.find("Punch Range") != std::string_view::npos ||
                                std::string_view{mod->label} == "Throwing Spear" || mod->id == FIRE_HOSE)) punch = std::max(punch, DEFAULT_RANGE + 1u);

        /* "Build Range" mods (Owls of Athena, Aztec Crown, Neptune's Trident...): build one tile further */
        for (float cloth : p.clothing)
            if (cloth > 0)
                for (const playmod_item *mod : { punch_damage_item((int)cloth), other_mod_item((int)cloth), double_jump_item((int)cloth) })
                    if (mod && std::string_view{mod->label}.find("Build Range") != std::string_view::npos) build = std::max(build, DEFAULT_RANGE + 1u);

        /*
          "High Jump", "Slowfall" and "Speedy" mods of clothing (Guardian Charm, Action Hero
          Helicopter, Angelic Aura, the parasols...): the lower gravity of
          Xenonite's High Jump, and the client's own slow fall
          (CHAR_FLAG2_SLOW_FALL 0x40000, fn 0x100ac8400).
        */
        bool slowfall = false;
        for (float cloth : p.clothing)
            if (cloth > 0)
                for (const playmod_item *mod : { punch_damage_item((int)cloth), other_mod_item((int)cloth), double_jump_item((int)cloth) })
                {
                    if (!mod) continue;
                    const std::string_view label{ mod->label };
                    if (label.find("High Jump") != std::string_view::npos) gravity = std::min(gravity, 700.0f);
                    if (label.find("Slowfall") != std::string_view::npos || label.find("Slow Fall") != std::string_view::npos) slowfall = true;
                    /* "Speedy" (Battalion Chestplate, Phoenix Feet, the Legendary Owl...): the speed of the Speedy mod and Xenonite's Speed; not "Speedy in Water" */
                    if (const std::size_t at = label.find("Speedy"); at != std::string_view::npos && label.substr(at).find("Speedy in Water") != 0)
                        speed = std::max(speed, 310.0f);
                }

        if ((short)p.clothing[clothing::FEET] == 898) speed = std::min(speed, 190.0f); // @note Dear John Tractor: "Tractors are not speedy."

        /*
          The rings (wiki): Ring of Range reaches three tiles further in a world you
          own (11x11), one elsewhere (7x7); Ring Of Water is Fireproof and Speedy in
          Water ("swim at high velocity"), as is every "Speedy in Water" item.
        */
        const auto wears = [&](short id) { return std::ranges::find(p.clothing, (float)id) != p.clothing.end(); };
        float water_speed = 125.0f;
        if (wears(RING_OF_RANGE))
        {
            const auto w = p.recent_worlds.empty() ? worlds.end() : std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
            const u_int extra = (w != worlds.end() && w->owner != 0 && w->owner == p.user_id) ? 3u : 1u;
            build = std::max(build, DEFAULT_RANGE + extra);
            punch = std::max(punch, DEFAULT_RANGE + extra);
        }
        if (wears(RING_OF_WATER)) { state |= FIREPROOF; water_speed = 250.0f; }
        /* The One Ring: "the only item that turns the player invisible" - the client's invisible avatar (clothes and wings too; the wearer sees a faint self) */
        if (wears(THE_ONE_RING)) state |= S_INVISIBLE;
        for (float cloth : p.clothing)
            if (cloth > 0)
                for (const playmod_item *mod : { other_mod_item((int)cloth), double_jump_item((int)cloth) })
                    if (mod && std::string_view{mod->label}.find("Speedy in Water") != std::string_view::npos) water_speed = 250.0f;

        /* The world's Xenonite Crystal grants or blocks powers (staff keep their reach) */
        const xeno::powers x = xeno::powers_for(p);
        if (x.flags & xeno::F_DOUBLE_JUMP) state |= S_DOUBLE_JUMP;
        else if (x.flags & xeno::B_DOUBLE_JUMP) state &= ~S_DOUBLE_JUMP;
        if (x.flags & xeno::F_HIGH_JUMP) gravity = 700.0f;
        if (x.flags & xeno::F_STRONG_PUNCH) punch_power = 500.0f;
        if (x.flags & xeno::F_SPEED) speed = 310.0f;
        if (x.flags2 & xeno::F_HEAT_RESIST) state |= FIREPROOF;
        else if (x.flags2 & xeno::B_HEAT_RESIST) state &= ~FIREPROOF;
        if (x.flags2 & xeno::F_LONG_PUNCH) punch = std::max(punch, DEFAULT_RANGE + 2u);
        else if ((x.flags2 & xeno::B_LONG_PUNCH) && !staff) punch = DEFAULT_RANGE;
        if (x.flags2 & xeno::F_LONG_BUILD) build = std::max(build, DEFAULT_RANGE + 1u);
        else if ((x.flags2 & xeno::B_LONG_BUILD) && !staff) build = DEFAULT_RANGE;

        /* Timed consumable mods: Frozen, Cursed, Muddy, Caffeinated... (consumables.cpp) */
        apply_mods(p, state, speed, gravity);

        /* No-Face ("Mark of Growganoth"): the eyes and the mouth are not drawn */
        if ((int)p.clothing[clothing::FACE] == NO_FACE) state |= NO_FACE_STATE;

        /* Staff, Super Supporters and Supporters keep the larger name and the big wrench (S_SUPER_SUPPORT, CountryState.cpp) */
        if (supporter_tier(p) >= SUPPORTER) state |= S_SUPER_SUPPORT;

        return ::gamePacket {
            .type = (int)(0x14u | ((u_int)p.punch_effect << 8) | (build << 16) | (punch << 24)), // @note PACKET_SET_CHARACTER_STATE: type, punch effect, build range, punch range
            .netid = p.netid,
            .uid = (int)p.profile.lens_color(), // @note @8: the pupils' colour (Contact Lenses; the client draws 0 as black - render data +0x2414)
            .state = mod_flags2(p) | (slowfall ? 0x40000 : 0), // @note @12: the second flag word (CHAR_FLAG2_*), Mind Control, slow fall
            .count = water_speed, // @note gtnoob has this as 'waterspeed' (Ring Of Water, "Speedy in Water": 250)
            .id = state, // @note 0x02 double jump, 04 invisible, 0x200 fireproof, 8192 ducttape ...
            .pos = ::pos{ 1200.0f, punch_power }, // @note @24 acceleration, @28 punch power (knockback)
            .speed = ::pos{ speed, gravity },      // @note @32 speed, @36 gravity (lower = higher jumps)
            .punch = ::pos{ 0, 0 } // @note @48 hair colour: written exactly by state_blob
        };
    }

    /*
      The hair colour is a u32 (0xBBGGRRAA) at @48. It used to go through
      ::pos (float) and an int conversion: the default 0x00FFFFFF tinted every
      hair yellow and any colour above 2^24 lost its low bits ("dyed" hair).
    */
    ::blob state_blob(const ::peer &p, const ::gamePacket &s)
    {
        ::blob b = compress_state(s);
        memcpy(b.data().data() + 48, &p.hair_color, sizeof(u_int));
        memcpy(b.data().data() + 52, &p.profile.eye_color, sizeof(u_int)); // @note the eyes' tint (Eye Drops); 0 = natural
        return b;
    }
}

static bool wears_one_ring(const ::peer &p) { return std::ranges::find(p.clothing, (float)THE_ONE_RING) != p.clothing.end(); }

void on::SetClothing(ENetPeer &peer)
{
    ::peer *pPeer = static_cast<::peer*>(peer.data);

    if (pPeer->netid == 0 || pPeer->recent_worlds.back().empty())
    {
        /* In the menu: only the player themselves - the last world they visited must not get a netID-0 state */
        send_clothing(peer, *pPeer);
        send_data(peer, state_blob(*pPeer, character_state(*pPeer)));
        return;
    }
    /* The transformed item was taken off: its form goes (before the clothes, while the client still knows the item) */
    const bool morph_off = morph_taken_off(*pPeer);
    auto state = character_state(*pPeer);
    const ::blob local = state_blob(*pPeer, state);
    // Staff observers retain the translucent avatar; only the owner's client
    // receives the invisible character flag. Ordinary viewers receive neither.
    // The One Ring's invisibility is for everyone to see (not a staff /invis).
    if (!wears_one_ring(*pPeer)) state.id &= ~S_INVISIBLE;
    const ::blob remote = state_blob(*pPeer, state);
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &target) {
        const ::peer *viewer = static_cast<::peer*>(target.data);
        if (!viewer || hidden_from(*pPeer, *viewer)) return;
        if (morph_off) send_varlist(&target, { "OnClearItemTransforms" }, pPeer->netid);
        send_clothing(target, *pPeer);
        send_data(target, &target == &peer ? local : remote);
    });
}

void on::SendClothingTo(ENetPeer &target, ENetPeer &subject)
{
    const ::peer *p = static_cast<::peer*>(subject.data);
    const ::peer *viewer = static_cast<::peer*>(target.data);
    if (!p || !viewer || hidden_from(*p, *viewer)) return;
    send_clothing(target, *p);
    auto state = character_state(*p);
    if (&target != &subject && !wears_one_ring(*p)) state.id &= ~S_INVISIBLE;
    send_data(target, state_blob(*p, state));
}

void on::RefreshTape(ENetPeer &peer)
{
    ::peer *p = static_cast<::peer*>(peer.data);
    if (!p || !p->authenticated) return;
    const bool taped = p->taped();
    if (taped == p->tape_shown) return;
    p->tape_shown = taped;

    on::SetClothing(peer); // @note the character state carries the tape to everyone in the world
    if (!taped)
        return on::ConsoleMessage(&peer, "`oDuct tape removed. OUCH! (`$Duct Tape`` mod removed)``");

    /* Growtopia's mod line: "Duct tape has covered your mouth! (Duct Tape mod added, 10 mins left)" */
    const long long now = (long long)std::time(nullptr);
    const long long until = p->muted_until < 0 ? -1 : std::max<long long>(p->muted_until, (long long)p->duct_tape_until);
    std::string left{};
    if (until > now)
    {
        const long long minutes = (until - now + 59) / 60, d = minutes / 1440, h = minutes % 1440 / 60, m = minutes % 60;
        if (d > 0) left = std::format("{} day{}, {} hour{}", d, d == 1 ? "" : "s", h, h == 1 ? "" : "s");
        else if (h > 0) left = std::format("{} hour{}, {} min{}", h, h == 1 ? "" : "s", m, m == 1 ? "" : "s");
        else left = std::format("{} min{}", m, m == 1 ? "" : "s");
    }
    on::ConsoleMessage(&peer, std::format("`oDuct tape has covered your mouth! (`$Duct Tape`` mod added{})``",
        left.empty() ? std::string{} : std::format(", `${}`` left", left)));
}
