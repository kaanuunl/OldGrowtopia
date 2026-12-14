#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "tools/security.hpp"
#include "forging.hpp"

#include <map>

namespace
{
    constexpr short ANVIL = 3176, FORGE_ID = 3194, NUCLEAR_FUEL = 3196, SMITHING_TOOLS = 3180, RING_OF_SMITHING = 3174, BLACKSMITHS_APRON = 3178;
    constexpr int READY = 1000, HOTTEST = 1500;

    struct forge_recipe { short out; short count; short material; short design; };
    /* Generated from Guide:Forging */
    constexpr forge_recipe RECIPES[] = {
        { 3304, 100, 3302, 0 }, // 80's Tape Deck <- 100 Tempered Party Tunes
        { 6844, 100, 6838, 0 }, // Amber Necklace <- 100 Amber Resin
        { 5284, 100, 5282, 0 }, // Celestial Blade <- 100 Celestial Dust
        { 3422, 100, 3420, 0 }, // Cobra Statuette <- 100 Roasted Cobra
        { 4544, 100, 4542, 4538 }, // Cosmic Bridle <- 100 Star Iron Ingot + Bridle Design
        { 4174, 100, 4172, 0 }, // Death Metal Block <- 100 Demonic Skull
        { 6332, 100, 6330, 0 }, // Flaming Feathers <- 100 Embers
        { 3244, 100, 3242, 0 }, // Icy Axe Blade <- 100 Tempered Axe Fragment
        { 3692, 100, 3612, 3690 }, // Iron Buckle <- 100 Deep Iron Ingot + Buckle Design
        { 11658, 100, 11656, 0 }, // Lucky Golden Crest <- 100 Lucky Golden Ingot
        { 9404, 100, 9402, 9406 }, // Magic Armor Plate <- 100 Magic Ingot + Magic Armor Plate Design
        { 11236, 100, 9402, 11234 }, // Magic Infused Blade <- 100 Magic Ingot + Magic Infused Blade Design
        { 3614, 100, 3612, 0 }, // Pick Blade <- 100 Deep Iron Ingot
        { 3744, 100, 3762, 0 }, // Shark-Tooth Necklace <- 100 Shark Tooth
        { 4336, 100, 4334, 0 }, // Spare Body <- 100 Spare Body Part
        { 4180, 100, 4178, 0 }, // Spiked Collar <- 100 Tempered Steel Spike
        { 3312, 100, 3310, 0 }, // Steampunk Gearbox <- 100 Steampunk Sprocket
        { 3190, 100, 3186, 0 }, // Sword Blade <- 100 Tempered Steel Fragment
        { 7142, 50, 7140, 0 }, // Tamed Looming Triffid <- 50 Wriggling Tentacle
        { 3192, 100, 3184, 0 }, // Warrior's Shield <- 100 Shield Fragment
        { 3534, 100, 3540, 0 }, // Weather Machine - Howling Sky <- 100 Charbroiled Wolf Emblem
    };

    /* A Forge's heat: degrees and when they were last counted (memory only) */
    struct heat { int degrees{}; long long at{}; };
    std::map<std::string, std::map<int, heat>> forges{};

    long long now_s() { return (long long)std::time(nullptr); }

    int &degrees(const std::string &world, int index)
    {
        heat &h = forges[world][index];
        const long long now = now_s();
        if (h.at) h.degrees = (int)std::max<long long>(0, h.degrees - (now - h.at)); // @note a degree a second
        h.at = now;
        return h.degrees;
    }

    int have(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : std::max<int>(0, it->count);
    }

    bool wearing(const ::peer &p, short id) { return std::ranges::any_of(p.clothing, [id](float c) { return (short)c == id; }); }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }
}

bool forging_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    const short fg = world.blocks[cord(x, y)].fg;
    if (fg != FORGE_ID && fg != ANVIL) return false;
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!tile_access(world, *p, x, y) && p->role < MODERATOR) return false; // @note the lock's rules decide

    if (fg == FORGE_ID)
    {
        int &d = degrees(world.name, cord(x, y));
        if (packet.id == NUCLEAR_FUEL)
        {
            if (have(*p, NUCLEAR_FUEL) < 1) return true;
            if (d >= HOTTEST) { say(event, "The Forge can't get any hotter!"); return true; }
            modify_item_inventory(event, ::slot(NUCLEAR_FUEL, -1));
            d = std::min(HOTTEST, d + 100);
            say(event, std::format("The Forge is now `w{}`` degrees.{}", d, d >= READY ? " `2It's ready for forging!``" : ""));
            return true;
        }
        if (packet.id == 32) { say(event, std::format("The Forge is `w{}`` degrees.{}", d, d >= READY ? " `2Ready!``" : " Fuel it with `wNuclear Fuel``.")); return true; }
        return false;
    }

    /* The Anvil: anything but the fist and wrench is something to forge */
    if (packet.id == 18 || packet.id == 32 || packet.id <= 0) return false;
    if (have(*p, (short)packet.id) <= 0) return true;
    int forge_at = -1;
    for (const int dx : { 1, -1 }) if (in_world(x + dx, y) && world.blocks[cord(x + dx, y)].fg == FORGE_ID) { forge_at = cord(x + dx, y); break; }
    if (forge_at < 0) { say(event, "The Anvil needs a `wForge`` right next to it."); return true; }
    if (!wearing(*p, RING_OF_SMITHING) || !wearing(*p, BLACKSMITHS_APRON)) { say(event, "You need to wear a `wRing Of Smithing`` and a `wBlacksmith's Apron`` to forge."); return true; }
    int &d = degrees(world.name, forge_at);
    if (d < READY) { say(event, std::format("The Forge isn't hot enough! (`w{}``/1,000 degrees)", d)); return true; }
    if (have(*p, SMITHING_TOOLS) < 1) { say(event, "You need `wCrystal Smithing Tools`` to forge."); return true; }
    const forge_recipe *r = nullptr;
    for (const forge_recipe &c : RECIPES)
        if (c.material == packet.id && (c.design == 0 ? r == nullptr : have(*p, c.design) > 0)) r = &c; // @note a recipe that needs a design wins when the design is there
    if (!r) { say(event, "That can't be forged into anything."); return true; }
    if (have(*p, r->material) < r->count) { say(event, std::format("You need `w{} {}`` to forge a `w{}``.", r->count, id_to_item(r->material).raw_name, id_to_item(r->out).raw_name)); return true; }
    const bool new_slot = std::ranges::find(p->slots, r->out, &::slot::id) == p->slots.end();
    if (inventory_room(*p, r->out) < 1 || (new_slot && (int)p->slots.size() >= p->slot_size)) { backpack_full(event, r->out, "Make room for what you're forging."); return true; }
    modify_item_inventory(event, ::slot(r->material, (short)-r->count));
    modify_item_inventory(event, ::slot(SMITHING_TOOLS, -1));
    modify_item_inventory(event, ::slot(r->out, 1));
    d = 0; // @note forging drains the Forge
    p->persist();
    security_record(*event.peer, "FORGE_ID", std::format("{} x{} -> {}", r->material, r->count, r->out), false);
    say(event, std::format("`2CLANG! CLANG!`` You forged a `w{}``!", id_to_item(r->out).raw_name));
    return true;
}
