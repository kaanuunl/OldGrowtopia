#include "pch.hpp"
#include "tools/random.hpp"
#include "tools/site_bridge.hpp"
#include "database/loot_boxes.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "holiday.hpp"
#include "events.hpp"
#include "event_goods.hpp"

namespace
{
    template <std::size_t N>
    short pick(const short (&pool)[N]) { return pool[RandomRange(0, (int)N)]; }

    /* The seven classic mooncakes: "each can be obtained from any tree during the Harvest Festival" (wiki) */
    constexpr short MOONCAKES[] = { 1058 /*Harmony*/, 1094 /*Peace*/, 1096 /*Longevity*/, 1098 /*Prosperity*/, 1828 /*Balance*/, 3870 /*Ancestor*/, 7058 /*Purity*/ };
    /* Cinco de Mayo 2025 put Fuzzy Pinata Blocks on block breaking */
    constexpr short FUZZY_PINATA[] = { 15446, 15448, 15450, 15452, 15454 };
    /* The Easter eggs of the first egg hunts */
    constexpr short EASTER_EGGS[] = { 2544 /*Striped*/, 2546 /*Polka Dots*/, 2548 /*Jagged*/, 2550 /*Wavey*/, 2552 /*Checkered*/, 2554 /*Rainbow*/ };
    /* The SummerFest 2025 items (wiki: "added as part of SummerFest 2025") */
    constexpr short SUMMER_ITEMS[] = { 15516, 15518, 15520, 15522, 15524, 15526, 15528, 15530, 15532, 15534 };
    /* Player Appreciation Week: one of these with the day's Gems (tradeable, never legendary) */
    constexpr short PAW_GIFTS[] = { 528 /*Lucky Clover*/, 4370 /*Party Popper*/, 5750 /*Fortune Cookie*/, 4752 /*Super Pineapple*/, 3402 /*Golden Booty Chest*/, 2480 /*Megaphone*/ };

    constexpr short FIREWORKS = 834, SUPER_FIREWORKS = 1680, WINTER_GIFT = 1360;
    constexpr short GOLDEN_BOOTY_CHEST = 3402, CLOVERLEAF = 2412, LUCKY_CLOVER = 528, FORTUNE_COOKIE = 5750, LUCKY_FORTUNE_COOKIE = 9286;
    constexpr short TURKEY_FEATHER = 10320, HALLOWEEN_GIFT_BOX = 12830, PARTY_POPPER = 4370, UBICRATE = 13160;
    constexpr short PINEAPPLE = 2734, SUPER_PINEAPPLE = 4752, G4G_HAMPER = 11756;
    constexpr int PAW_GEMS = 2500;

    int utc_day() { return (int)(std::time(nullptr) / 86400); }

    /* Thanksgiving Week's last three days (its Friday - Sunday): "Black Friday" */
    bool black_friday()
    {
        if (!event_on(game_event::THANKSGIVING)) return false;
        const int wday = localtime().tm_wday;
        return wday == 5 || wday == 6 || wday == 0;
    }
}

void event_break_drop(ENetEvent &event, ::world &world, ::pos px, const ::item &item)
{
    (void)item;
    auto drop = [&](short id) { add_drop(event, ::slot(id, 1), px, world); };
    /* One roll per running event; chances are per broken block */
    if (event_on(game_event::CINCO) && !RandomRange(0, 150)) drop(pick(FUZZY_PINATA));
    if (event_on(game_event::EASTER) && !RandomRange(0, 150)) drop(pick(EASTER_EGGS));
    if (event_on(game_event::SUMMERFEST) && !RandomRange(0, 120)) drop(FIREWORKS); // @note the greeting: "Collect Fireworks and celebrate!"
    if (event_on(game_event::WINTERFEST) && !RandomRange(0, 150)) drop(WINTER_GIFT); // @note for the Growch (action/growch.cpp)
    if (event_on(game_event::VALENTINES) && !RandomRange(0, 100)) drop(GOLDEN_BOOTY_CHEST); // @note smash it for Valentine's surprises (gamePacket/tile_change.cpp)
    if (event_on(game_event::PATRICKS))
    {
        if (!RandomRange(0, 400)) drop(LUCKY_CLOVER);
        else if (!RandomRange(0, 80)) drop(CLOVERLEAF);
    }
    if (event_on(game_event::LUNAR))
    {
        if (!RandomRange(0, 800)) drop(LUCKY_FORTUNE_COOKIE);
        else if (!RandomRange(0, 120)) drop(FORTUNE_COOKIE);
    }
    if (event_on(game_event::THANKSGIVING) && !RandomRange(0, 150)) drop(TURKEY_FEATHER);
    if (event_on(game_event::HALLOWEEN) && !RandomRange(0, 400)) drop(HALLOWEEN_GIFT_BOX);
    if (event_on(game_event::ANNIVERSARY) && !RandomRange(0, 150)) drop(PARTY_POPPER);
    if (event_on(game_event::UBIWEEK) && !RandomRange(0, 400)) drop(UBICRATE);
    if (event_on(game_event::PINEAPPLE))
    {
        if (!RandomRange(0, 1500)) drop(SUPER_PINEAPPLE);
        else if (!RandomRange(0, 60)) drop(PINEAPPLE);
    }
    if (event_on(game_event::G4G) && !RandomRange(0, 400)) drop(G4G_HAMPER);
}

void event_harvest_drop(ENetEvent &event, ::world &world, ::pos px, const ::item &item)
{
    /* Rarer trees give a mooncake a little more often: 1 in 10 at most rarities, 1 in 5 from rarity 50 */
    if (event_on(game_event::HARVEST) && !RandomRange(0, item.rarity >= 50 ? 5 : 10))
        add_drop(event, ::slot(pick(MOONCAKES), 1), px, world);
    if (event_on(game_event::PINEAPPLE) && !RandomRange(0, 20))
        add_drop(event, ::slot(PINEAPPLE, 1), px, world);
}

int event_block_gems(int gems)
{
    return black_friday() ? gems * 2 : gems;
}

void event_login_gift(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->growid.empty() || !event_on(game_event::PAW) || p->life.paw_day == utc_day()) return;
    p->life.paw_day = utc_day();
    p->gems = (int)std::min<long long>((long long)p->gems + PAW_GEMS, std::numeric_limits<int>::max());
    on::SetBux(event);
    const short gift = pick(PAW_GIFTS);
    const bool waits = modify_item_inventory(event, ::slot(gift, 1)) != 0;
    if (waits) bridge::queue_item(*p, gift, 1, "Player Appreciation Week gift");
    on::ConsoleMessage(event.peer, std::format("`9Player Appreciation Week:`` thanks for playing! Today's gift: `2{} Gems`` and `w1 {}``{}.",
        PAW_GEMS, id_to_item((u_short)gift).raw_name, waits ? " (it arrives when you make room in your backpack)" : ""));
    p->persist();
}

void event_crate_smashed(ENetEvent &event, ::world &world, ::pos px, short crate)
{
    const loot_box *box = loot_box_of(crate);
    if (!box || box->n <= 0) return;
    const loot_item &prize = box->items[RandomRange(0, box->n)];
    add_drop(event, ::slot(prize.id, prize.count), px, world);
}

void summer_surprise_smashed(ENetEvent &event, ::world &world, ::pos px, bool super)
{
    /*
      "When smashed, a Summer Surprise will drop 3 limited SummerFest items" (wiki). A drop is a
      SummerFest item (1 in 4; the Super one 1 in 2: "increased chances of getting super valuable
      rewards"), otherwise Fireworks (5) or a Super Fireworks.
    */
    for (int i = 0; i < 3; ++i)
    {
        const int roll = RandomRange(0, 100);
        if (roll < (super ? 50 : 25)) add_drop(event, ::slot(pick(SUMMER_ITEMS), 1), px, world);
        else if (roll < (super ? 75 : 70)) add_drop(event, ::slot(FIREWORKS, 5), px, world);
        else add_drop(event, ::slot(SUPER_FIREWORKS, 1), px, world);
    }
}
