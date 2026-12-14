#include "pch.hpp"
#include <ctime>
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "tools/site_bridge.hpp"
#include "vending.hpp" // @note inventory_room()

#include "premium.hpp"
#include "grow_pass.hpp"

/*
  1-YEAR SUBSCRIPTION and ROYAL GROW PASS (Growtopia), bought on the website
  with OldToken (the store's buttons open the page); the website delivers the
  token, the player uses it on themselves.

  1-Year Subscription Token: a year of 9,600 Gems and 1 World Lock every day,
  a chance of doubling any XP, shorter grow times, the subscriber skins and
  Super Supporter broadcast prices.
  Royal Grow Pass Token: a month of 5,500 Gems a day (claimed in the Grow Pass
  window), double Grow Pass points, 300 Grow Pass points
  and 4,000 Gems for each day of the season (month) already gone, every Daily
  Bonus whatever the Awesomeness, shorter grow times, a small chance of bonus
  XP, the exclusive skins and Supporter broadcast prices.

  Growtopia gives no exact rate for the XP chance and the grow time cut:
  10% / 5% chance of double XP and a 5% shorter grow time are used here.
*/

namespace
{
    constexpr long long DAY = 86400;
    constexpr int SUB_DAILY_GEMS = 9600, ROYAL_DAILY_GEMS = 5500, ROYAL_SEASON_GEMS = 4000, ROYAL_POINTS = 300;
    constexpr short WORLD_LOCK = 242;

    int utc_day() { return (int)(std::time(nullptr) / DAY); }

    std::string days_left(long long until)
    {
        const long long left = until - (long long)std::time(nullptr);
        const long long days = std::max<long long>(0, (left + DAY - 1) / DAY);
        return std::format("{} day{}", days, days == 1 ? "" : "s");
    }

    void give_gems(ENetEvent &event, int gems)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        p->gems = (int)std::min<long long>((long long)p->gems + gems, std::numeric_limits<int>::max());
        on::SetBux(event);
    }
}

void premium_daily(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const bool sub = subscribed(*p), royal = royal_pass(*p);
    if ((!sub && !royal) || p->premium_day == utc_day()) return;
    p->premium_day = utc_day();

    if (sub)
    {
        give_gems(event, SUB_DAILY_GEMS);
        if (inventory_room(*p, WORLD_LOCK) >= 1) modify_item_inventory(event, ::slot(WORLD_LOCK, 1));
        else bridge::queue_item(*p, WORLD_LOCK, 1, "Subscription daily World Lock");
        on::ConsoleMessage(event.peer, std::format("`2Subscription:`` your daily `2{} Gems`` and `21 World Lock``. ({} left)", SUB_DAILY_GEMS, days_left(p->sub_until)));
    }
    /* The Royal Grow Pass's Gems are claimed in the Grow Pass window ("the ability to claim 5,500 gems per day"; grow_pass.cpp) */
    if (royal && p->royal_gems_day != utc_day())
        on::ConsoleMessage(event.peer, std::format("`5Royal Grow Pass:`` your daily `2{} Gems`` are waiting - claim them in the Grow Pass (wrench yourself > Grow Pass, or /growpass). ({} left)",
            ROYAL_DAILY_GEMS, days_left(p->royal_until)));
    p->persist();
}

void use_premium_token(ENetEvent &event, short id)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    const long long now = (long long)std::time(nullptr);
    /* The 1-Year Subscription Token and the shorter ones (1, 3, 14, 30 and 365 days) */
    const int sub_days = id == SUBSCRIPTION_TOKEN || id == 6862 ? 365 : id == 6860 || id == 8186 ? 30 : id == 6858 ? 14 : id == 6856 ? 3 : id == 9266 ? 1 : 0;
    if (sub_days > 0)
    {
        p->sub_until = std::max(now, p->sub_until) + sub_days * DAY;
        on::ConsoleMessage(event.peer, std::format("`2Your {} is active!`` Every day: `29,600 Gems`` and `21 World Lock``, a chance of double XP, shorter grow times and the subscriber skins. ({} left)",
            sub_days == 365 ? std::string{"1-Year Subscription"} : std::format("{}-Day Subscription", sub_days), days_left(p->sub_until)));
    }
    else if (id == ROYAL_GROW_PASS_TOKEN)
    {
        p->royal_until = std::max(now, p->royal_until) + 30 * DAY;
        grow_pass_sync(*p); // @note the points belong to this month's season
        p->pass_points += ROYAL_POINTS;
        /* 4,000 Gems for every day of the season (this month) already gone */
        const std::time_t t = (std::time_t)now;
        std::tm utc{};
        gmtime_r(&t, &utc);
        const int gone = std::max(0, utc.tm_mday - 1);
        if (gone > 0) give_gems(event, gone * ROYAL_SEASON_GEMS);
        on::ConsoleMessage(event.peer, std::format("`5Your Royal Grow Pass is active!`` `2+{} Grow Pass points``{}. Every day: `2{} Gems`` to claim in the Grow Pass, double Grow Pass points, every Daily Bonus, shorter grow times and the Royal skins. ({} left)",
            ROYAL_POINTS, gone > 0 ? std::format(" and `2{} Gems`` for the {} day{} of this season already gone", gone * ROYAL_SEASON_GEMS, gone, gone == 1 ? "" : "s") : std::string{},
            ROYAL_DAILY_GEMS, days_left(p->royal_until)));
    }
    else return;

    modify_item_inventory(event, ::slot(id, -1));
    security_record(*event.peer, "PREMIUM_ACTIVATED", std::format("item={} sub_until={} royal_until={}", id, p->sub_until, p->royal_until), true);
    p->persist();
    on::SetBux(event);          // @note Super Supporter (subscription)
    on::SkinUnlocks(*event.peer);
    premium_daily(event);
}

std::string premium_effects(const ::peer &p)
{
    std::string out{};
    if (subscribed(p)) out += std::format("add_label_with_icon|small|`w1-Year Subscription`` ({} left)|left|{}|\n", days_left(p.sub_until), SUBSCRIPTION_TOKEN);
    if (royal_pass(p)) out += std::format("add_label_with_icon|small|`5Royal Grow Pass`` ({} left, {} points)|left|{}|\n", days_left(p.royal_until), p.pass_points, ROYAL_GROW_PASS_TOKEN);
    return out;
}

u_short premium_xp(const ::peer &p, u_short xp)
{
    const int chance = subscribed(p) ? 10 : royal_pass(p) ? 20 : 0; // @note 1 in 10 / 1 in 20
    if (chance && RandomRange(0, chance) == 0) return (u_short)std::min<int>(xp * 2, std::numeric_limits<u_short>::max());
    return xp;
}

u_int premium_head_start(const ::peer &p, const ::item &seed)
{
    if (!subscribed(p) && !royal_pass(p)) return 0;
    return (u_int)std::max(0, seed.tick) / 20; // @note 5% shorter
}
