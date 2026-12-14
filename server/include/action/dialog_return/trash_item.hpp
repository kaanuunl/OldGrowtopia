#pragma once

extern void trash_item(ENetEvent& event, const ::hPipe &hPipe);

/** For an untradeable item after the warning: the recycle window. */
extern void recycle_confirm(ENetEvent& event, const ::hPipe &hPipe);

/** The "Recycle <item>" window (how many units, how many gems). */
extern void show_recycle(ENetEvent& event, short id);

/**
 * Recycle gems for one unit: >= 0 if fixed (10% of the store price,
 * special items), -1 if random by rarity.
 */
extern int recycle_value(short id);

/** Gems to give for `count` units (for random ones each unit is rolled separately). */
extern int recycle_gems(short id, int count);
