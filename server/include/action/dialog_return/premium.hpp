#pragma once

constexpr short SUBSCRIPTION_TOKEN = 8188;   // @note 1-Year Subscription Token
constexpr short ROYAL_GROW_PASS_TOKEN = 11304;

/** Consumes a 1-Year Subscription / Royal Grow Pass token used on yourself. */
extern void use_premium_token(ENetEvent &event, short id);

/** The day's subscription / Royal Grow Pass rewards, once per UTC day (login and activation). */
extern void premium_daily(ENetEvent &event);

/** "Active effects" lines for the wrench menu. */
extern std::string premium_effects(const ::peer &p);

/** XP after the subscribers' chance of doubling it. */
extern u_short premium_xp(const ::peer &p, u_short xp);

/** Seconds a premium player's new tree starts ahead (the growtime reduction). */
extern u_int premium_head_start(const ::peer &p, const ::item &seed);
