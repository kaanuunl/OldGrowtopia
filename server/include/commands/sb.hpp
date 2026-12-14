#pragma once

extern void sb(ENetEvent& event, const std::string_view text);
extern void bc(ENetEvent& event, const std::string_view text);
extern void cb(ENetEvent& event, const std::string_view text);

/**
 * Super broadcast - /sb and Megaphone go through the same path.
 *
 * @param charge  true: gems are taken from the player (/sb); false: the cost was
 *                paid elsewhere (the Megaphone item was consumed)
 * @return whether the broadcast was sent (not blocked by cooldown, gems or a mute)
 */
extern bool super_broadcast(ENetEvent& event, std::string message, bool charge);
