#pragma once

/** World categories an owner can pick from the World Lock (index = world.category). */
extern const std::array<std::string_view, 16> WORLD_CATEGORIES;

extern void show_world_category(ENetEvent &event, ::world &world, const ::pos &at);
extern void world_category_return(ENetEvent &event, const ::hPipe &hPipe);   // @note "world_category"

extern void show_world_timer(ENetEvent &event, ::world &world, const ::pos &at);
extern void world_timer_return(ENetEvent &event, const ::hPipe &hPipe);      // @note "world_timer"

/** "Get World Key" from the lock's window. */
extern void give_world_key(ENetEvent &event, ::world &world, const ::pos &at);

/** A World Key changed hands in a trade: the owner's world goes to the receiver. */
extern void world_key_traded(::world &world, ENetPeer &giver, ENetPeer &receiver);

/** Leaving the world: a World Key in the backpack is lost. */
extern void drop_world_keys(ENetEvent &event);

/** Sends visitors whose World Timer ran out back to the world menu (call often). */
extern void enforce_world_timers();
