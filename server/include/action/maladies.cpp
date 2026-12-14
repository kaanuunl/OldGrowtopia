#include "pch.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/consumables.hpp"
#include "maladies.hpp"

namespace
{
    constexpr short MALADY_ICON = 8502;      // @note "Dummy Item for Surgical Maladies": the mod's icon
    constexpr short MED_A_CHECK = 8500;
    constexpr int MALADY_SECONDS = 4 * 3600, VICIOUS_SECONDS = 8 * 3600;
    constexpr int VICIOUS_CHANCE = 20;        // @note 1 in 20 vials: "rarely inflict a Vicious version"

    struct malady_info { const char *name; short prize; short vial; };
    constexpr malady_info INFO[] = {
        { "", 0, 0 },
        { "Torn Punching Muscle", 8478, 0 },    // @note Punchy Fist
        { "Gem Cuts",             8480, 0 },    // @note Gem Hair
        { "Chicken Feet",         8482, 0 },    // @note Chicken Feet
        { "Grumbleteeth",         8484, 0 },    // @note Terrifying Toothface
        { "Broken Heart",         8486, 0 },    // @note Loving Halo
        { "Chaos Infection",      8488, 8538 }, // @note Chaos Corruption
        { "Moldy Guts",           8490, 8540 }, // @note Block o' Barf
        { "Brainworms",           8492, 8542 }, // @note Wormtouch
        { "Lupus",                8494, 8544 }, // @note Snakewolf
        { "Ecto-Bones",           8496, 8546 }, // @note Ghostking's Glory
        { "Fatty Liver",          8498, 8548 }, // @note The Fattenator
    };
    static_assert(std::size(INFO) == (std::size_t)malady::COUNT);

    ::peer &of(ENetPeer &e) { return *static_cast<::peer*>(e.data); }
}

mod_kind malady_mod(malady m)
{
    return (mod_kind)((int)mod_kind::MALADY_TORN_PUNCHING_MUSCLE + (int)m - 1);
}

const char *malady_name(malady m)
{
    return (int)m > 0 && (int)m < (int)malady::COUNT ? INFO[(int)m].name : "";
}

short malady_prize(malady m)
{
    return (int)m > 0 && (int)m < (int)malady::COUNT ? INFO[(int)m].prize : 0;
}

malady malady_of(const ::peer &p)
{
    for (int k = 1; k < (int)malady::COUNT; ++k)
        if (has_mod(p, malady_mod((malady)k))) return (malady)k;
    return malady::NONE;
}

bool malady_vicious(const ::peer &p)
{
    return has_mod(p, mod_kind::MALADY_VICIOUS);
}

bool give_malady(ENetPeer &target, malady m, bool vicious)
{
    ::peer &p = of(target);
    if (m == malady::NONE || malady_of(p) != malady::NONE) return false;
    const int seconds = vicious ? VICIOUS_SECONDS : MALADY_SECONDS;
    add_mod(target, malady_mod(m), MALADY_ICON, seconds);
    if (vicious) add_mod(target, mod_kind::MALADY_VICIOUS, MALADY_ICON, seconds);
    on::ConsoleMessage(&target, std::format("`4You've caught {}{}!`` Find a surgeon - lie on a Hospital Bed and have them operate on you.",
        vicious ? "a Vicious " : "", malady_name(m)));
    security_record(target, "MALADY", std::format("{}{}", vicious ? "vicious " : "", malady_name(m)), false);
    p.persist();
    return true;
}

void maybe_catch_malady(ENetPeer &peer, malady m, int one_in)
{
    ::peer &p = of(peer);
    if (p.netid == 0 || malady_of(p) != malady::NONE || has_mod(p, mod_kind::RECOVERING)) return;
    if (RandomRange(0, std::max(1, one_in)) != 0) return;
    give_malady(peer, m, false);
}

void cure_malady(ENetPeer &peer)
{
    ::peer &p = of(peer);
    bool any = false;
    for (::timed_mod &t : p.timed_mods)
        if (t.kind == mod_kind::MALADY_VICIOUS || (t.kind >= mod_kind::MALADY_TORN_PUNCHING_MUSCLE && t.kind <= mod_kind::MALADY_FATTY_LIVER)) { t.until = 0; any = true; }
    if (any) expire_mods(peer);
}

int malady_item(ENetEvent &event, ENetPeer *target, bool on_self, short item)
{
    malady vial = malady::NONE;
    for (int k = 1; k < (int)malady::COUNT; ++k) if (INFO[k].vial == item) vial = (malady)k;
    if (vial == malady::NONE && item != MED_A_CHECK) return -1;
    ::peer &me = of(*event.peer);
    ENetPeer *who = target ? target : event.peer;
    ::peer &o = of(*who);
    auto say = [&](const std::string &text) { send_varlist(event.peer, { "OnTalkBubble", me.netid, text, 0u, 1u }); };
    if (!on_self && !target) { say("Use this on a player!"); return 0; }

    if (item == MED_A_CHECK)
    {
        /* "Use the advanced tech of the Med-A-Check to scan your patient! Only has enough power for one check" */
        const malady m = malady_of(o);
        const std::string name = who == event.peer ? std::string{ "You" } : o.growid;
        if (m == malady::NONE) say(std::format("`2Med-A-Check: {} {} no malady.``", name, who == event.peer ? "have" : "has"));
        else say(std::format("`4Med-A-Check: {} {} {}{}!``", name, who == event.peer ? "have" : "has", malady_vicious(o) ? "a Vicious " : "", malady_name(m)));
        return 1;
    }
    /* "this deadly vial will afflict ANYONE it touches ... (Except if they already have another malady)" */
    if (o.role >= MODERATOR && who != event.peer) { say("`4That has no effect on staff!``"); return 0; }
    if (malady_of(o) != malady::NONE) { say(who == event.peer ? "You already have a malady!" : std::format("`w{}`` already has a malady!", o.growid)); return 0; }
    const bool vicious = RandomRange(0, VICIOUS_CHANCE) == 0;
    give_malady(*who, vial, vicious);
    if (who != event.peer)
    {
        say(std::format("You afflicted `w{}`` with {}{}!", o.growid, vicious ? "a `4Vicious`` " : "", malady_name(vial)));
        security_record(*event.peer, "VILE_VIAL", std::format("target={} malady={} vicious={}", o.growid, malady_name(vial), vicious), false);
    }
    return 1;
}
