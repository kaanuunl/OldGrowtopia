#pragma once

/*
  SPECIAL WORLDS (Growtopia): worlds the developers own, built here by code
  and rebuilt whenever they are loaded. The system account
  (SPECIAL_WORLD_OWNER, OldGrowtopia) owns each with a World Lock beside the Main
  Door; players don't build or break in them, only play, and other staff
  only with the founder's access (world_staff_override()).

    HELL           the cursed serve their 10 minutes here (Curse Wand).
                   "The door laughs at you."; no respawning out of it.
                   Old Growtopia's HELL is everyone's: anyone visits,
                   builds and breaks there; nobody can lock it. Its
                   layout is made once, then kept.
    GROWGANOTH     Halloween Week. Climb past the Creepstone Platforms and
                   Evil Eyes to the Maw at the top, then drop a stack into
                   it as a sacrifice: a prize by the sacrifice's rarity (more
                   items, better odds), or a set swap (Dragon Tail -> Devil
                   Tail...). The Sigil Of K'Tesh takes you straight to the
                   Maw. Out of season: "GROWGANOTH WILL RISE AGAIN!!!"
    BLARNEY1-10    St. Patrick's Week parkours. Walking past the Blarney
                   Stone at the end gives a Blarney Pebble and a prize, once
                   a day per stone (the day's first prize is doubled).
                   BLARNEY has a door to each.
    WOLFWORLD1-9   reached only by blowing a Wolf Whistle: 10 minutes to
                   reach the Great Wolf Totem for a prize and a Wolf Ticket;
                   seven different ones earn a Challenge of Fenrir.

  Blocked names (SETH, HAMUMU, ADMIN...) and EXIT can't be entered.
*/

/** The founder (SPECIAL_WORLD_OWNER, Founder) owns the world, with a World Lock beside its Main Door. */
extern void claim_for_founder(::world &world);

/** "To reduce confusion..." for a blocked name, the EXIT line for EXIT; empty when the name is fine. */
extern std::string world_name_refusal(const std::string &name, const ::peer &p);

/** A world built here (not by players). */
extern bool special_world(const std::string &name);

/** A world the system account (OldGrowtopia) owns: the special worlds, LEGENDARYMOUNTAIN and START. */
extern bool system_owned_world(const std::string &name);

/** Builds a special world's layout; false when the name isn't one. */
extern bool build_special_world(::world &world);

/** A world read back from the database: a special world is rebuilt; HELL (everyone's) keeps what was built in it. */
extern void loaded_special_world(::world &world);

/** Why `p` may not enter (HELL without a curse, WOLFWORLD without a whistle); empty when they may. */
extern std::string special_entry_refusal(const ::world &world, const ::peer &p);

/** Building, breaking or locking in a special world: refused here for players (true = handled). */
extern bool special_tile_refused(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** HELL's Main Door won't let the cursed out (true = refused). */
extern bool special_door_refused(ENetEvent &event, ::world &world);

/** No respawning out of HELL while cursed (true = refused). */
extern bool special_respawn_refused(ENetEvent &event);

/** The player moved: the Blarney Stone, the Great Wolf Totem. */
extern void special_moved(ENetEvent &event, ::world &world);

/** A stack dropped on `tile`: the Maw of Growganoth takes it (true = sacrificed, nothing lands). */
extern bool special_sacrifice(ENetEvent &event, ::world &world, short id, short count, int tile_x, int tile_y);

/** Wolf Whistle, Sigil Of K'Tesh / Elder Sigil used on yourself: 1 used, 0 kept, -1 not one of these. */
extern int special_consumable(ENetEvent &event, ::world &world, short item_id);

/** Every second: the Creepstone Platforms and Evil Eyes of Growganoth, the Wolfworld clock. */
extern void special_worlds_tick();
