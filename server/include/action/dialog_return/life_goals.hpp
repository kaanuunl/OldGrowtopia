#pragma once

/* Crazy Jim's Life Goals (Growtopia): progress hooks, the phone windows and the Daily Bonuses. */
namespace life
{
    extern void smashed(ENetEvent &event, const ::item &item);   // @note a block broken by punching
    extern void harvested(ENetEvent &event, const ::item &seed); // @note a tree harvested
    extern void planted(ENetEvent &event, const ::item &seed);   // @note a seed planted
    extern void provider(ENetEvent &event);                      // @note a provider collected
    extern void xp(ENetEvent &event, int amount);                // @note XP earned
    extern void gems_picked(ENetEvent &event, int amount);       // @note Gems picked up (Gem Bonus)
    extern void growtoken_earned(ENetEvent &event);              // @note Token Bonus: 1,000 XP with the first Growtoken of the day

    extern void show_goals(ENetEvent &event);
    extern void goals_return(ENetEvent &event, const ::hPipe &hPipe); // @note "phone_lifegoals"
}
