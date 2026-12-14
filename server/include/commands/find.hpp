#pragma once

extern void find(ENetEvent& event, const std::string_view text);

/** The /find window for `text` (empty: the client's own searchable list). */
/** The first /find window: the client's searchable item list. */
extern void show_find_home(ENetEvent& event);

extern void show_find(ENetEvent& event, std::string_view text);
