#pragma once

/*
  WHAT A RUNNING EVENT ADDS TO THE GAME (automate/events.hpp says which run).

  Growtopia switches event goods on for the event's days only; so does this:
    - the store's event packs (resources/store.txt, flag "event:<key>"): shown at the top of
      the Gems & VIP page and sold only while their event runs (action/store.cpp, action/buy.cpp)
    - event drops: breaking blocks / harvesting trees now and then drops the event's item
      (Harvest Festival mooncakes from any tree - the wiki's rule; the other drops and all
      the chances are OldGrowtopia's):
        Valentine's Week    Golden Booty Chests          St. Patrick's Week  Cloverleafs, Lucky Clovers
        Lunar New Year      Fortune Cookies              Easter Week         Easter eggs
        Cinco de Mayo Week  Fuzzy Pinata Blocks          SummerFest          Fireworks
        Thanksgiving Week   Organic Turkey Feathers      Halloween Week      Halloween Gift Boxes
        WinterFest          Winter Gifts                 Anniversary Week    Party Poppers
        UbiWeek             UbiCrates                    Grow4Good           Grow4Good Gift Hampers
        Super Pineapple Party   Pineapples (also from harvested trees), now and then a Super Pineapple
    - Thanksgiving Week's Friday - Sunday (Black Friday): blocks drop twice the gems
    - Player Appreciation Week: a gift at the first login of each day (Gems and a goodie)
    - Summer Surprise / Super Summer Surprise: smashed, they drop 3 SummerFest items (wiki)
  World events lean on them as well (automate/world_events.cpp): Turkey Rush in Thanksgiving
  Week, Pinata Bash in Cinco de Mayo Week, the Anniversary Party in Anniversary Week, pineapple
  Lucky Drops in the Super Pineapple Party.
*/

/** A block broken the normal way (not a tree, not a seed): maybe the running events' drop. */
extern void event_break_drop(ENetEvent &event, ::world &world, ::pos px, const ::item &item);

/** A tree harvested: maybe the running events' drop (Harvest Festival: a mooncake). */
extern void event_harvest_drop(ENetEvent &event, ::world &world, ::pos px, const ::item &item);

/** The gems a broken block drops, with the running events' bonus (Thanksgiving's Black Friday weekend: x2). */
extern int event_block_gems(int gems);

/** At login: Player Appreciation Week's gift of the day (once per UTC day while it runs). */
extern void event_login_gift(ENetEvent &event);

/** A Super Pineapple Party Crate (8522) or UbiCrate (13160) smashed - placed blocks, broken like a Golden Booty Chest: one prize of its table (database/loot_boxes.hpp). */
extern void event_crate_smashed(ENetEvent &event, ::world &world, ::pos px, short crate);

/** A Summer Surprise (836) or Super Summer Surprise (10004) smashed: its 3 SummerFest items. */
extern void summer_surprise_smashed(ENetEvent &event, ::world &world, ::pos px, bool super);
