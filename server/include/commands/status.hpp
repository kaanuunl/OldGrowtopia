#pragma once

/** /status (Growtopia): your world, the worlds before it, backpack slots, active effects and mods. */
extern void status(ENetEvent& event, const std::string_view text);

/** /stats (Growtopia): server uptime, players online and active worlds. */
extern void stats(ENetEvent& event, const std::string_view text);

/** /droplog (staff): where the last items on this world's floor came from - who and why. */
extern void droplog(ENetEvent& event, const std::string_view text);
