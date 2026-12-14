#include "pch.hpp"
#include "action/ghosts.hpp"
#include "action/dialog_return/growscan.hpp"
#include "automate/machines.hpp"
#include "action/dialog_return/surgery.hpp"
#include "action/startopia.hpp"
#include "action/growch.hpp"
#include "action/game_generator.hpp"
#include "action/dialog_return/legendary.hpp"
#include "action/dialog_return/achievements.hpp"
#include "automate/scheduler.hpp"
#include "tools/site_bridge.hpp"
#include "action/dialog_return/life_goals.hpp"
#include "action/dialog_return/xenonite.hpp"
#include "tools/interactions.hpp"
#include "tools/anticheat.hpp"

#include "tools/site_role.hpp"
#include "onVariant/NameChanged.hpp"
#include "onVariant/SetClothing.hpp"
#include "onVariant/Action.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "commands/weather.hpp"
#include "action/consumables.hpp"
#include "item_activate.hpp"
#include "tools/random.hpp"
#include "tools/time.hpp"
#include "tools/create_dialog.hpp"
#include "action/dialog_return/vending.hpp"
#include "action/dialog_return/weather.hpp"
#include "action/dialog_return/telephone.hpp"
#include "action/dialog_return/magplant.hpp"
#include "action/dialog_return/change_address.hpp"
#include "action/dialog_return/display_block.hpp"
#include "action/dialog_return/premium.hpp"
#include "action/dialog_return/area_lock.hpp"
#include "action/dialog_return/lock_edit.hpp"
#include "action/dialog_return/boards.hpp"
#include "action/dialog_return/vip_entrance.hpp"
#include "action/dialog_return/friend_entrance.hpp"
#include "tools/social.hpp"
#include "database/playmods.hpp"
#include "action/quit_to_exit.hpp"
#include "action/join_request.hpp"
#include "item_activate_object.hpp"
#include "action/combiner.hpp"
#include "action/special_worlds.hpp"
#include "action/carnival.hpp"
#include "action/fishing.hpp"
#include "action/forging.hpp"
#include "action/fish_training.hpp"
#include "action/spirit_board.hpp"
#include "automate/geiger.hpp"
#include "automate/event_goods.hpp"
#include "action/cooking.hpp"
#include "action/cybot.hpp"
#include "action/fish_tank.hpp"
#include "action/ads.hpp"
#include "action/heart_monitor.hpp"
#include "action/outfits.hpp"
#include "action/security_camera.hpp"
#include "action/auction.hpp"
#include "action/fossils.hpp"
#include "action/adventure.hpp"
#include "action/maladies.hpp"
#include "action/steam.hpp"

#include "tile_change.hpp"

/*
  "Punch Damage" (Enhanced Digging) mod: blocks break one hit earlier.
  Which items give it comes from the Growtopia wiki list (playmods.hpp):
  besides pickaxes there are axes, hammers, gloves, wings... it does not
  matter which slot they are worn in.
*/
static bool has_digging_bonus(const ::peer &p)
{
    for (float cloth : p.clothing)
        if (cloth > 0 && punch_damage_item((int)cloth)) return true;
    return has_mod(p, mod_kind::PUNCH_DAMAGE); // @note Blood Truffle Biscuits with Sweet Radish Pie: "break blocks faster" for 10 minutes
}

/*
  Rayman's Fist turns one punch into several: those extra requests are made
  here by the server, not by the client, so the anti-cheat must not judge them.
*/
static bool multi_punch{};

void tile_change(ENetEvent& event, ::gamePacket gamePacket) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const bool from_client = !multi_punch;
    try
    {
        auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
        if (world == worlds.end()) return;

        /*
          THE CLIENT IS NOT TRUSTED.

          The coordinate went straight into `blocks[...]`: an out-of-world
          value meant a memory overflow and a server crash. The item ID was
          never checked either - an item NOT in the backpack could be placed
          (place it, break it, let it drop: unlimited copies), and consumable
          items and clothing could be used without owning them. Every item
          other than the fist (18) and the wrench (32) must be in the backpack.
        */
        if (!in_world((int)gamePacket.punch.x, (int)gamePacket.punch.y))
        {
            if (from_client) anticheat::invalid_tile(*event.peer, gamePacket);
            return;
        }

        /*
          Reach distance: a player cannot break a tile at the far end of the
          world or place a block there. Because movement packets can lag, the
          limit is wide (6 tiles); anything beyond the client's own limit is
          cheating anyway.
        */
        {
            const ::pos me = pPeer->pos.by_32(true);
            if (pPeer->role < MODERATOR && (std::abs(me.x - gamePacket.punch.x) > 6 || std::abs(me.y - gamePacket.punch.y) > 6))
            {
                if (from_client) anticheat::out_of_reach(*event.peer, gamePacket);
                return;
            }
        }
        /* The Neutron Gun "has no impact on our world": its punch is the beam (action/ghosts.cpp), it breaks nothing */
        if (gamePacket.id == 18 && (short)pPeer->clothing[clothing::HAND] == 3716) return;
        /* HELL, GROWGANOTH, BLARNEY, WOLFWORLD: players only play there (action/special_worlds.cpp) */
        if (gamePacket.id == 18 && fishing_punch(event, *world)) return; // @note reeling in (action/fishing.cpp)
        if (gamePacket.id == 18 && game_punch_tile(event, *world, gamePacket.punch)) return; // @note a Game Block in a game (action/game_generator.cpp)
        if (carnival_tile(event, *world, gamePacket)) return; // @note booths, the Ringmaster, the games (action/carnival.cpp)
        if (forging_tile(event, *world, gamePacket)) return;  // @note the Forge and the Anvil (action/forging.cpp)
        if (fish_port_tile(event, *world, gamePacket)) return; // @note Training Ports (action/fish_training.cpp)
        if (geiger_charger_tile(event, *world, gamePacket)) return; // @note Geiger Chargers (automate/geiger.cpp)
        if (cooking_tile(event, *world, gamePacket)) return; // @note ovens: ingredients in, a punch to collect (action/cooking.cpp)
        if (cybot_tile(event, *world, gamePacket)) return;   // @note CyBots: commands in, the wrench window (action/cybot.cpp)
        if (fish_tank_tile(event, *world, gamePacket)) return; // @note Fish Tank Ports: the fish window, only on a Fish Tank (action/fish_tank.cpp)
        if (ads_tile(event, *world, gamePacket)) return;       // @note GrowShow TV, Ad Control Block (action/ads.cpp)
        if (outfit_tile(event, *world, gamePacket)) return;    // @note Phone Booth, Mannequin (action/outfits.cpp)
        if (cctv_tile(event, *world, gamePacket)) return;      // @note Security Cameras: the record, 8 a world (action/security_camera.cpp)
        if (auction_tile(event, *world, gamePacket)) return;   // @note the Auction Block; no editing while an auction runs (action/auction.cpp)
        if (fossil_tile(event, *world, gamePacket)) return;    // @note Fossil Rocks, the Fossil Brush, Fossil Prep Stations (action/fossils.cpp)
        if (adventure_tile(event, *world, gamePacket)) return; // @note Adventure Items, Gateway To Adventure, Path Marker (action/adventure.cpp)
        if (special_tile_refused(event, *world, gamePacket)) return;
        /* LEGENDARYMOUNTAIN can't be broken or built on (only the wizard's mountain magic lives there) */
        if (world->name == LEGENDARY_MOUNTAIN && pPeer->role < MODERATOR && gamePacket.id != 32 &&
            (gamePacket.id == 18 || id_to_item(gamePacket.id).cloth_type == clothing::NONE && id_to_item(gamePacket.id).type != type::CONSUMEABLE))
            throw std::runtime_error("`wThe mountain's ancient magic won't let you do that here.``");
        /*
          MAGPLANT REMOTE.

          While the remote is held, a block that is built is taken not from the
          backpack but from the linked machine. The client sends the remote's ID
          (5640); here it is converted to the item in the machine and goes
          through the normal placement path below (lock, collision and type rules
          apply unchanged).
        */
        ::magplant *remote = nullptr;
        if (gamePacket.id == MAGPLANT_REMOTE_ID)
        {
            if (inventory_count(*pPeer, MAGPLANT_REMOTE_ID) <= 0) return anticheat::not_owned(*event.peer, MAGPLANT_REMOTE_ID, "build with a remote");
            if (pPeer->remote_world == world->name) remote = magplant_at(*world, pPeer->remote_pos);
            if (!remote || remote->item == 0 || world->blocks[cord(remote->pos.x, remote->pos.y)].fg != 5638/*MAGPLANT 5000: the only one with a remote*/)
                throw std::runtime_error("This remote isn't linked to a `wMAGPLANT 5000`` anymore.");
            if (remote->amount <= 0) throw std::runtime_error("The `wMAGPLANT 5000`` is empty!");

            const ::item &goods = id_to_item(remote->item);
            if (goods.cloth_type != clothing::NONE || goods.type == type::CONSUMEABLE)
                throw std::runtime_error("You can only build blocks with the remote.");
            gamePacket.id = remote->item;
        }

        /* Cost of the placed block: from the machine with the remote, otherwise from the backpack. */
        auto consume_one = [&](short id, bool notify_client)
        {
            if (remote)
            {
                --remote->amount;
                ::block &machine = world->blocks[cord(remote->pos.x, remote->pos.y)];
                send_tile_update(event, ::gamePacket{.id = machine.fg, .punch = remote->pos}, machine, *world);
                return;
            }
            if (notify_client) modify_item_inventory(event, ::slot(id, -1));
            else pPeer->emplace(::slot(id, -1));
        };

        if (!remote && gamePacket.id != 18 && gamePacket.id != 32)
        {
            auto owned = std::ranges::find(pPeer->slots, (short)gamePacket.id, &::slot::id);
            if (owned == pPeer->slots.end() || owned->count <= 0) return anticheat::not_owned(*event.peer, (short)gamePacket.id, "place");
        }

        ::block &block = world->blocks[cord(gamePacket.punch.x, gamePacket.punch.y)];

        const ::item &item = id_to_item((gamePacket.id != 32 && gamePacket.id != 18) ? gamePacket.id : (block.fg != 0) ? block.fg : block.bg);
        if (item.id == 0) return;
        const bool public_use = gamePacket.id == 18 && ((public_interaction_item(item) && (block.state[2] & S_PUBLIC)) ||
            (item.type == type::CHEMICAL_COMBINER && public_combiner(block))); // @note an Art Wall behind a combiner: anyone may use it
        /*
          Consumables used on yourself (potions, food, tokens, seed packs), the
          Blasts (they make a new world) and the Megaphone work in any world, as
          in Growtopia - a lock used to swallow them without a word. Those used
          on a block (paint, water, glue, sprays...) still need build access.
        */
        /* ...as do wands and throwables aimed at a player, and the Eldritch Flame / Water Balloon */
        auto player_there = [&]() {
            bool found = false;
            peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
                const ::peer *o = static_cast<::peer*>(p.data);
                if (o && o != pPeer && o->netid != 0 && o->pos.by_32(true) == gamePacket.punch) found = true;
            });
            return found;
        };
        const bool use_anywhere = item.type == type::CONSUMEABLE && gamePacket.id != 18 && gamePacket.id != 32 &&
            (gamePacket.punch == pPeer->pos.by_32(true) || item.raw_name.ends_with(" Blast") || item.id == 2480 ||
             item.id == 3102 || item.id == 3064 || player_there() ||
             (item.id == WINTER_GIFT && growch_number(world->name) >= 0)); // @note tapping the Growch with a Winter Gift

        if (block.state[3] & S_FIRE) // @note allow anyone to take out fire
            if (pPeer->clothing[clothing::HAND] == FIRE_HOSE)
            {
                remove_fire(event, gamePacket, block, *world);
                return; // @note avoid hitting the block
            }

        /*
          ACCESS - AREA LOCK first (Small/Big/Huge/Builder's Lock).

          In Growtopia the area lock rule outranks the world lock: in a locked
          world, in an area marked "Allow anyone to Build and Break" EVERYONE
          builds/breaks; so do those on the access list. Conversely, those who
          have access to the world lock (admins) cannot build in an area unless
          they are separately added to the area lock. The world lock used to be
          checked first: in a locked world a public area was never opened to a
          visitor.
        */
        const ::area_lock *area = area_lock_at(*world, (int)gamePacket.punch.x, (int)gamePacket.punch.y);
        if (area && !public_use && !use_anywhere && !(item.cat & CAT_PUBLIC) && gamePacket.id != 32 &&
            !can_build_in_area(*world, *area, *pPeer, gamePacket.id == 18, world->blocks[cord(area->pos.x, area->pos.y)].fg == 4994))
            throw std::runtime_error(std::format("`w[```oThat area is owned by {}`o]``", owner_label(area->owner)));

        if (!public_use && !use_anywhere && !(item.cat & CAT_PUBLIC) && !(area && gamePacket.id != 32)) // @note the decision for the area lock's tile was made above
            if ((world->owner && !world->is_public && !world_staff_override(*world, *pPeer)) && // @note staff only over a lower rank's lock
                (pPeer->user_id != world->owner && std::ranges::find(world->access, pPeer->user_id) == world->access.end()))
            {
                /*
                  A visitor without access still interacts with some blocks
                  (Growtopia): with the wrench: mailbox / bulletin board /
                  donation box (write a letter, read, donate), vending (buy),
                  magplant and display (look), lock ("unable to pick the lock");
                  with the fist: the number of letters in the mailbox (the block
                  takes no damage). They were all silently blocked before.
                */
                if (gamePacket.id == 18 && item.type == type::MAILBOX)
                {
                    const std::size_t n = board_count(*world, gamePacket.punch);
                    throw std::runtime_error(n == 0 ? std::string{"`wThe mailbox is empty.``"}
                        : std::format("`wThere {} `2{}`` letter{} in the mailbox.``", n == 1 ? "is" : "are", n, n == 1 ? "" : "s"));
                }
                /* Growtopia: punching someone's lock tells whose it is ("@Name's World Lock. (No Access)") */
                if (gamePacket.id == 18 && item.type == type::LOCK)
                {
                    const auto lock = std::ranges::find(world->area_locks, gamePacket.punch, &::area_lock::pos);
                    throw std::runtime_error(lock_punch_status(*world, lock != world->area_locks.end() ? &*lock : nullptr, *pPeer, item.raw_name));
                }
                const bool visitor_wrench = gamePacket.id == 32 && (
                    item.type == type::MAILBOX || item.type == type::BULLETIN || item.type == type::DONATION_BOX ||
                    item.type == type::VENDING_MACHINE || item.type == type::MAGPLANT || item.type == type::DISPLAY_BLOCK ||
                    item.type == type::LOCK || item.type == type::XENONITE || item.id == 3898/*Telephone*/ || item.id == 9270/*Vending Hub*/);
                if (!visitor_wrench) return;
            }

        bool tile_update{};
        bool lock_visuals{}; // @todo this looks sloppy
        bool area_lock_placed{};
        
        if (gamePacket.id == 18) // @note punching a block
        {
            /*
              The Legendary Wizard is wrenched for his quests; punching smashes
              him like any block: "This item can't be destroyed - smashing it
              will return it to your backpack if you have room!" (CAT_RETURN).
            */
            if (!multi_punch) // @note put all multiple punch features here
            {
                multi_punch = true;
                if (pPeer->clothing[clothing::HAND] == 5480) // @note Rayman's Fist
                {
                    ::gamePacket copy_gamePacket = gamePacket;

                    /* @note up and down */
                    if (gamePacket.punch.y == gamePacket.pos.by_32(true).y)
                    {
                        copy_gamePacket.punch.x += (pPeer->facing_left) ? -1 : 1;
                        tile_change(event, std::move(copy_gamePacket));
                        
                        copy_gamePacket.punch.x += (pPeer->facing_left) ? -1 : 1;
                        tile_change(event, std::move(copy_gamePacket));
                    }
                    /* @note left and right <- -> */
                    else if (gamePacket.punch.x == gamePacket.pos.by_32(true).x)
                    {
                        copy_gamePacket.punch.y += (gamePacket.punch.y < gamePacket.pos.by_32(true).y) ? -1 : 1;
                        tile_change(event, std::move(copy_gamePacket));

                        copy_gamePacket.punch.y += (gamePacket.punch.y < gamePacket.pos.by_32(true).y) ? -1 : 1;
                        tile_change(event, std::move(copy_gamePacket));
                    }
                    /* @note horizontal adjacent \/ */
                    else if (gamePacket.punch.y != gamePacket.pos.by_32(true).y)
                    {
                        copy_gamePacket.punch.x += (pPeer->facing_left) ? -1 : 1;
                        copy_gamePacket.punch.y += (gamePacket.punch.y < gamePacket.pos.by_32(true).y) ? -1 : 1;
                        tile_change(event, std::move(copy_gamePacket));

                        copy_gamePacket.punch.x += (pPeer->facing_left) ? -1 : 1;
                        copy_gamePacket.punch.y += (gamePacket.punch.y < gamePacket.pos.by_32(true).y) ? -1 : 1;
                        tile_change(event, std::move(copy_gamePacket));
                    }
                }
                multi_punch = false;
            }
            u_char apply_damage_value{}; // @note used to change a tile value without using send_tile_update() 
            bool staff_strong{}; // @note staff can break bedrock

            if (pPeer->clothing[clothing::HAND] == 2952/*Digger's Spade*/)
            {
                if(item.id == 2/*Dirt*/ || item.id == 14)
                {
                    if (block.fg != 0) block.hits[0] = 3;
                    else block.hits[1] = 3;
    
                    int color = (item.id ==  2/*Dirt*/) ? RandomRange(0x02, 0x03)/* @note idk if this is the correct one, at least by looking at the color it looks like dirt*/ : 
                                  (item.id == 14/*Cave Background*/) ? RandomRange(0x0e, 0x0f) : 0x02;

                    send_particle_effect(event, gamePacket.punch.by_32(), {color, 0x61});
                }
            }
            /*
              Roulette Wheel and Slot Machine (Growtopia): the punch starts the
              spin and the result is told when it stops. The result used to
              ride on the client's packet delay, which the client ignored - it
              showed at once, and every punch threw another one. Now the server
              itself waits the spin out, and punches while it spins do nothing.
            */
            constexpr int SPIN_MS = 2300;
            auto start_spin = [&]() {
                using clock = std::chrono::steady_clock;
                const u_short tile = (u_short)cord(gamePacket.punch.x, gamePacket.punch.y);
                const auto now = clock::now();
                std::erase_if(world->spinning, [&](const auto &w) { return w.second <= now; });
                if (std::ranges::find(world->spinning, tile, &std::pair<u_short, clock::time_point>::first) != world->spinning.end()) return false;
                world->spinning.emplace_back(tile, now + std::chrono::milliseconds(SPIN_MS + 200));
                return true;
            };
            /* To EVERYONE in the world when the spin ends (the spinner may have left by then); an invisible staff member's name never shows */
            auto tell_world = [&](const std::string &message, const char *sound) {
                const std::string where = world->name;
                const int netid = pPeer->netid, uid = pPeer->user_id;
                scheduler::after_ms(SPIN_MS, [where, netid, uid, message, sound]() {
                    const ::peer *spinner = nullptr;
                    peers(where, PEER_SAME_WORLD, [&](ENetPeer &p) { const ::peer *o = static_cast<::peer*>(p.data); if (o && o->user_id == uid && o->netid == netid) spinner = o; });
                    if (!spinner) return;
                    peers(where, PEER_SAME_WORLD, [&](ENetPeer& peer)
                    {
                        if (hidden_from(*spinner, *static_cast<::peer*>(peer.data))) return;
                        send_varlist(&peer, { "OnTalkBubble", netid, message });
                        on::ConsoleMessage(&peer, message);
                        if (sound) send_varlist(&peer, { "OnPlayPositioned", sound }, netid);
                    });
                });
            };
            switch (item.id)
            {
                case 758: // @note Roulette Wheel
                {
                    if (!start_spin()) break;
                    const u_char number = RandomRange(0, 37); // @note 0-36: RandomRange leaves out the upper bound
                    static constexpr std::array<int, 18> red{1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36};
                    const char color = number == 0 ? '2' : std::ranges::find(red, number) != red.end() ? '4' : 'b';
                    tell_world(std::format("[{} spun the wheel and got `{}{}``!]", chat_name(*pPeer), color, number), nullptr);
                    break;
                }
                case 756: // @note Slot Machine
                {
                    /* Growtopia: "Big money, big money, no whammies.... (odds of pretend winning are 1 in 10)" */
                    if (!start_spin()) break;
                    const bool won = RandomRange(0, 10) == 0;
                    tell_world(won ? std::format("[{} pulled the slot machine and `2WON``!]", chat_name(*pPeer))
                                   : std::format("[{} pulled the slot machine and `4lost``.]", chat_name(*pPeer)),
                               won ? "audio/slot_win.wav" : nullptr);
                    break;
                }
            }
            switch (item.type)
            {
                case type::STRONG:
                {
                    /*
                      Bedrock and similar unbreakable blocks: ONLY staff can
                      break them, in 3 hits (`needed` below). No drops.
                    */
                    if (pPeer->role < MODERATOR) throw std::runtime_error("It's too strong to break.");
                    staff_strong = true;
                    break;
                }
                case type::DISPLAY_BLOCK:
                {
                    if (std::ranges::find(world->displays, gamePacket.punch, &::display::pos) != world->displays.end())
                        throw std::runtime_error("Take the item out first (wrench it).");
                    break;
                }
                case type::VENDING_MACHINE:
                {
                    auto machine = std::ranges::find(world->vendings, gamePacket.punch, &::vending::pos);
                    if (machine != world->vendings.end() && (machine->stock > 0 || machine->earned > 0))
                        throw std::runtime_error("Empty the machine and collect the World Locks first.");
                    /* Growtopia: a machine inside a public area lock can be broken only by the lock's owner/those with access */
                    if (const ::area_lock *a = area_lock_at(*world, (int)gamePacket.punch.x, (int)gamePacket.punch.y);
                        a && a->is_public && !world_staff_override(*world, *pPeer) && a->owner != pPeer->user_id && world->owner != pPeer->user_id &&
                        std::ranges::find(a->access, pPeer->user_id) == a->access.end())
                        throw std::runtime_error("You can't break a Vending Machine in a public area.");
                    break;
                }
                case type::MAGPLANT:
                {
                    const ::magplant *m = magplant_at(*world, gamePacket.punch);
                    if (m && m->amount > 0)
                        throw std::runtime_error("Empty the machine first (wrench it and retrieve the items).");
                    break;
                }
                case type::AUTO_BREAK_BLOCK: case type::AUTO_BREAK_TREE: case type::AUTO_BREAK:
                {
                    if (const std::string why = machine_break_refusal(*world, gamePacket.punch); !why.empty())
                        throw std::runtime_error(why);
                    break;
                }
                case type::MAILBOX: // @note anyone who punches sees how many letters there are (breaking continues)
                {
                    const std::size_t n = board_count(*world, gamePacket.punch);
                    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid,
                        n == 0 ? std::string{"`wThe mailbox is empty.``"} : std::format("`wThere {} `2{}`` letter{} in the mailbox.``", n == 1 ? "is" : "are", n, n == 1 ? "" : "s"), 0u, 1u });
                    break;
                }
                case type::DONATION_BOX:
                {
                    if (board_count(*world, gamePacket.punch) > 0)
                        throw std::runtime_error("Empty the donation box first (wrench it and take the gifts).");
                    break;
                }
                case type::MAIN_DOOR:
                {
                    /* Only staff break a Main Door (3 hits, like bedrock); a world without one is closed to players (join_request.cpp) */
                    if (pPeer->role < MODERATOR) throw std::runtime_error("(stand over and punch to use)");
                    staff_strong = true;
                    break;
                }
                case type::LOCK:
                {
                    if (is_tile_lock(item.id))
                    {
                        /* An area lock can be broken only by its owner (or staff) */
                        auto area = std::ranges::find(world->area_locks, gamePacket.punch, &::area_lock::pos);
                        if (area != world->area_locks.end() && area->owner != pPeer->user_id &&
                            !(world_staff_override(*world, *pPeer) && account_role(area->owner) < pPeer->role))
                            throw std::runtime_error(lock_punch_status(*world, &*area, *pPeer, item.raw_name));
                        break;
                    }

                    if (world->owner != pPeer->user_id && !(pPeer->role >= DEVELOPER && world_staff_override(*world, *pPeer)))
                        throw std::runtime_error(lock_punch_status(*world, nullptr, *pPeer, item.raw_name));
                    /*
                      Growtopia keeps the World Lock in place while untradeable
                      blocks are in the world, and while the backpack has no room
                      for it (the lock would otherwise drop and could be lost).
                    */
                    if (has_untradeable_blocks(*world, cord(gamePacket.punch.x, gamePacket.punch.y)))
                        throw std::runtime_error("Can't smash the World Lock while Untradeable blocks exist!");
                    if (inventory_room(*pPeer, item.id) < 1) { backpack_full(event, item.id); return; }
                    break;
                }
                case type::VIP_ENTRANCE:
                {
                    /* Growtopia: only the world owner (who alone may place one) can break it */
                    if (!is_world_owner(*world, *pPeer) && !world_staff_override(*world, *pPeer))
                        throw std::runtime_error("Only the world owner can place a VIP Entrance, since only the world owner can destroy one.");
                    break;
                }
                case type::PROVIDER:
                {
                    /*
                      A provider (ATM, chicken, cow, coffee maker, science
                      station...) gives its product when the time is up. The time
                      used to be ignored: every punch produced a product/gem
                      (unlimited gems) and the provider could not be broken. If it
                      is not ready, the punch does normal damage and the block can
                      be broken.
                    */
                    auto provider = std::ranges::find(world->providers, gamePacket.punch, &::tree::pos);
                    const bool ready = provider == world->providers.end() || ticks() - provider->tick >= (u_int)std::max(item.tick, 0);
                    if (ready)
                    {
                        switch (item.id)
                        {
                            case 1008: // @note ATM
                            {
                                u_char gems = RandomRange(1, 100); // @note source: https://growtopia.fandom.com/wiki/ATM_Machine
                                for (short i : {100, 50, 10, 5, 1}/* gem type */)
                                    for (; gems >= i; gems -= i/* downgrade type */)
                                        add_drop(event, {112, i}, gamePacket.punch.by_32(), *world);
                                        
                                break;
                            }
                            case 872:/*chicken*/ case 866:/*cow*/ case 1632:/*coffee maker*/ case 3888:/*sheep*/
                            {
                                add_drop(event, ::slot(item.id+2, RandomRange(1, 2)), gamePacket.punch.by_32(), *world);
                                break;
                            }
                            case 5116:/*tea set*/
                            {
                                add_drop(event, ::slot(item.id-2, RandomRange(1, 2)), gamePacket.punch.by_32(), *world);
                                break;
                            }
                            case 2798:/*well*/
                            {
                                add_drop(event, ::slot(822/*water bucket*/, RandomRange(1, 2)), gamePacket.punch.by_32(), *world);
                                break;
                            }
                            case 3044:/*Tackle Box*/ // @note "provides one or two of any seven of the following baits every two days" (wiki)
                            {
                                static constexpr short baits[] = { 2914/*Wiggly Worm*/, 3012/*Shiny Flashy Thing*/, 3014/*Salmon Eggs*/, 3016/*Fishing Fly*/,
                                                                   3018/*Shrimp Lure*/, 5528/*Mega-Pellet Bait*/, 5526/*Uranium Glowing Lure*/ };
                                add_drop(event, ::slot(baits[RandomRange(0, (int)std::size(baits))], (short)RandomBetween(1, 2)), gamePacket.punch.by_32(), *world);
                                break;
                            }
                            case 928:/*science station*/ // @note source: https://growtopia.fandom.com/wiki/Science_Station
                            {
                                short chemcial = 
                                    (!RandomRange(0, 16)) ? chemcial = 918/*P*/ : 
                                    (!RandomRange(0, 8))  ? chemcial = 920/*B*/ : 
                                    (!RandomRange(0, 6))  ? chemcial = 924/*Y*/ : 
                                    (!RandomRange(0, 4))  ? chemcial = 916/*R*/ : chemcial = 914/*G*/;
                                add_drop(event, {chemcial, 1}, gamePacket.punch.by_32(), *world);
                                break;
                            }
                        }
                        if (provider == world->providers.end()) world->providers.emplace_back(ticks(), 0, gamePacket.punch);
                        else provider->tick = ticks();
                        send_tile_update(event, std::move(gamePacket), block, *world); // @note update countdown on provider.

                        pPeer->add_xp(event, 1);
                        life::provider(event); // @note Life Goal "Harvest providers"
                        return;
                    }
                    break;
                }
                case type::SEED:
                {
                    auto tree = std::ranges::find(world->trees, gamePacket.punch, &::tree::pos);
                    if (tree == world->trees.end()) // @note a tree with no record (old record): so that end() is not read and the server does not crash
                        tree = world->trees.emplace(world->trees.end(), ticks(), RandomRange(1, 3), gamePacket.punch);
                    if (ticks() - tree->tick < (u_int)std::max(item.tick, 0)) break; // @note not grown yet: normal damage, it can be broken

                    /*
                      HARVEST - in a SINGLE punch, as in Growtopia.

                      Previously 99 damage was written to the block and it was
                      left to the normal breaking path: since the client sees only
                      one damage packet, it left the tree in place (while on the
                      server it vanished), and apart from the fruit no gem or seed
                      dropped at all. Now: fruit (blocks), gems and a chance-based
                      seed are dropped; the client is told that the tree was
                      harvested with SEND_TILE_TREE_STATE. What drops goes first
                      to a Magplant that collects that item.
                    */
                    const ::pos at = gamePacket.punch;
                    const ::pos px = at.by_32();
                    const int fruit = std::max<int>(1, tree->fruit);
                    add_drop(event, ::slot(item.id - 1, (short)RandomRange(1, fruit)), px, *world);
                    {
                        u_char gems = RandomRange(1, rarity_to_gems(item.rarity));
                        for (short g : {10, 5, 1})
                            for (; gems >= g; gems -= g)
                                add_drop(event, {112, g}, px, *world);
                    }
                    if (!RandomRange(0, 3)) add_drop(event, ::slot(item.id, 1), px, *world); // @note 25% seed

                    state_visuals(*event.peer, ::gamePacket{
                        .type  = 0x0c, // @note PACKET_SEND_TILE_TREE_STATE
                        .netid = pPeer->netid,
                        .uid   = -1,
                        .punch = at
                    });
                    block.fg = 0;
                    block.hits[0] = 0;
                    block.state[2] = 0x00;
                    std::erase_if(world->trees, [&](const ::tree &t) { return t.pos == at; });
                    pPeer->add_xp(event, std::trunc(1.0f + item.rarity / 5.0f));
                    life::harvested(event, item); // @note Life Goal "Harvest rarity from trees"
                    harvest_ghost(*world, at, item.rarity); // @note Harvest Festival: an Ancestor Ghost (action/ghosts.cpp)
                    event_harvest_drop(event, *world, px, item); // @note Harvest Festival: mooncakes from any tree (automate/event_goods.cpp)
                    return;
                }
                case type::WEATHER_MACHINE:
                case type::SFX_WEATHER_MACHINE:
                case type::SPRITE_WEATHER_MACHINE:
                case type::INFINITY_WEATHER_MACHINE:
                {
                    /* Every kind of weather machine; the one that ran before switches off (see dialog_return/weather.cpp) */
                    toggle_weather_machine(event, *world, block, item, gamePacket.punch);
                    break;
                }
                case type::TOGGLEABLE_BLOCK:
                case type::TOGGLEABLE_ANIMATED_BLOCK:
                case type::CHEST:
                {
                    block.state[2] ^= S_TOGGLE;
                    break;
                }
                case type::STEAM_BLOCK:
                {
                    if (item.id == 3768) block.state[2] ^= S_TOGGLE; // @note Steam Crank: "When punched, this pipe rotates between horizontal and vertical"
                    break;
                }
                case type::CHEMICAL_COMBINER:
                {
                    /* Laboratory, ovens, Vehicle Replicator: open / shut; shut on three stacks they mix (action/combiner.cpp) */
                    block.state[2] ^= S_TOGGLE;
                    combiner_punched(event, *world, block, gamePacket.punch);
                    break;
                }
                case type::RANDOM:
                {
                    apply_damage_value = 
                        (item.id == 456/*Dice*/) ? RandomRange(0, 5) : 
                        (item.id == 1300/*Roshambo*/) ? RandomRange(1, 3) : 0;

                    auto random = std::ranges::find(world->random_blocks, gamePacket.punch, &::random_block::pos);
                    if (random == world->random_blocks.end())
                    {
                        world->random_blocks.emplace_back(::random_block{apply_damage_value, gamePacket.punch});
                    }
                    else random->value = apply_damage_value;
                    break;
                }
            }
            /* Fire Hose: "This does no damage to blocks at all, but it puts out fires with great ease!" */
            if (pPeer->clothing[clothing::HAND] == FIRE_HOSE)
            {
                state_visuals(*event.peer, ::gamePacket{.type = 0x08, .netid = pPeer->netid, .id = 0, .punch = gamePacket.punch});
                send_tile_update(event, ::gamePacket{.id = block.fg, .punch = gamePacket.punch}, block, *world);
                return;
            }
            if (public_use && !can_edit_tile(*world, *pPeer, (int)gamePacket.punch.x, (int)gamePacket.punch.y))
            {
                // Public use permits activation, never destruction of the owner's block.
                state_visuals(*event.peer, ::gamePacket{.type = 0x08, .netid = pPeer->netid, .id = 0, .punch = gamePacket.punch});
                send_tile_update(event, ::gamePacket{.id = block.fg, .punch = gamePacket.punch}, block, *world);
                return;
            }
            /*
              HOW MANY HITS TO BREAK.

              Normally as many as the item's `hits` value. Pickaxes (the
              "Enhanced Digging" of Growtopia) reduce it by one hit; staff break
              bedrock in 3 hits. Because the client breaks the block by its own
              counter, the damage written into the damage packet is per hit: it
              reaches the block's full durability (hits x 6) in `needed` hits.
            */
            const int base_hits = std::max<int>(1, item.hits);
            int needed = base_hits;
            if (staff_strong) needed = 3;
            else if (has_digging_bonus(*pPeer)) needed = std::max(1, base_hits - 1);
            if (!staff_strong && has_mod(*pPeer, mod_kind::MALADY_TORN_PUNCHING_MUSCLE)) needed += std::max(1, needed / 2); // @note Torn Punching Muscle: "reduced punch damage"
            const int damage = (int)std::ceil(6.0 * base_hits / needed);
            maybe_catch_malady(*event.peer, malady::TORN_PUNCHING_MUSCLE, 5000); // @note caught by punching

            tile_apply_damage(event, gamePacket, block, apply_damage_value, damage);

            if (block.hits[0] >= needed) block.fg = 0, block.hits[0] = 0;
            else if (block.hits[1] >= needed) block.bg = 0, block.hits[1] = 0;
            else return;

            if (staff_strong)
            {
                std::erase_if(world->doors, [&](const ::door &d) { return d.pos == gamePacket.punch; });
                block.state[2] = 0x00;
                send_tile_update(event, ::gamePacket{.id = 0, .punch = gamePacket.punch}, block, *world); // @note the client does not know by itself that the bedrock was broken
                return;
            }
            life::smashed(event, item); // @note Life Goals "Smash blocks" / "Smash rarity"
            
            /*
              The records of the broken tile are deleted. They used to stay: a
              new door placed at the same spot got the old label, a new sign got
              the old text.
            */
            if (block.fg == 0)
            {
                const ::pos at = gamePacket.punch;
                std::erase_if(world->doors,    [&](const ::door &d)    { return d.pos == at; });
                std::erase_if(world->signs,    [&](const ::sign &d)    { return d.pos == at; });
                std::erase_if(world->trees,    [&](const ::tree &d)    { return d.pos == at; });
                std::erase_if(world->displays, [&](const ::display &d) { return d.pos == at; });
                std::erase_if(world->vendings, [&](const ::vending &d) { return d.pos == at; });
                std::erase_if(world->weathers, [&](const ::weather_setting &d) { return d.pos == at; });
                std::erase_if(world->hubs, [&](const ::hub_setting &d) { return d.pos == at; });
                /* The Xenonite Crystal is gone: its powers go with it (a new crystal starts clear) */
                if (item.type == type::XENONITE && (world->xeno_flags != 0 || world->xeno_flags2 != 0))
                {
                    world->xeno_flags = 0;
                    world->xeno_flags2 = 0;
                    xeno::refresh(*world, false);
                }
                /* The running weather machine is gone: the sky clears for everyone */
                if (world->weather == at)
                {
                    world->weather = ::pos{-1, -1};
                    peers(world->name, PEER_SAME_WORLD, [](ENetPeer &p) { send_varlist(&p, { "OnSetCurrentWeather", NO_AD_SKY }); });
                }
                if (magplant_at(*world, at)) relink_magplant_remotes(*world, at, 0); // @note the remotes of the broken machine go too
                std::erase_if(world->magplants, [&](const ::magplant &d) { return d.pos == at; });
                std::erase_if(world->machines, [&](const ::machine &d) { return d.pos == at; });
                std::erase_if(world->boards, [&](const ::board &d) { return d.pos == at; });
                std::erase_if(world->providers, [&](const ::tree &d) { return d.pos == at; });
                if (item.type == type::HEART_MONITOR) heart_monitor_removed(*world, cord((int)at.x, (int)at.y));
                if (item.type == type::BOOTH || item.type == type::MANNEQUIN) outfit_cleared(*world, cord((int)at.x, (int)at.y));
                if (item.type == type::FOSSIL_PREP_STATION) fossil_prep_cleared(*world, cord((int)at.x, (int)at.y));
                std::erase_if(world->vip_entrances, [&](const ::vip_entrance &d) { return d.pos == at; }); // @note The List goes with the door
                std::erase_if(world->friend_entrances, [&](const ::friend_entrance &d) { return d.pos == at; });
                std::vector<u_short> unlocked{};
                if (auto lock = std::ranges::find(world->area_locks, at, &::area_lock::pos); lock != world->area_locks.end())
                    unlocked = lock->tiles;
                std::erase_if(world->area_locks, [&](const ::area_lock &d) { return d.pos == at; });
                /* The area lock is gone: the locked-tile markers on the client should go too */
                for (u_short index : unlocked)
                {
                    if (index == (u_short)cord(at.x, at.y)) continue;
                    ::block &b = world->blocks[index];
                    send_tile_update(event, ::gamePacket{.id = b.fg, .punch = ::pos{index % 100, index / 100}}, b, *world);
                }
                std::erase_if(world->random_blocks, [&](const ::random_block &d) { return d.pos == at; });
            }

            /* @todo update these changes with tile_update() */
            block.state[2] = 0x00; // @note reset tile direction
            block.state[3] &= ~S_VANISH; // @note remove paint
            
            if (item.id == 392/*Heartstone*/ || item.id == 3402/*GBC*/ || item.id == 9350/*Super GBC*/)
            {
                short reward =
                    (!RandomRange(0, 99)) ? 1458 : // @note GHC
                    (!RandomRange(0, 20)) ? 362 : // @note Angel Wings
                    (!RandomRange(0, 8))  ? 366 : // @note Heartbow
                    (!RandomRange(0, 8))  ? 1470 : // @note Ruby Necklace
                    (!RandomRange(0, 20)) ? 2384 : // @note Love Bug
                    (!RandomRange(0, 4))  ? 2396 : // @note Valensign
                    (!RandomRange(0, 10)) ? 3388 : // @note Heartbreaker Hammer
                    (!RandomRange(0, 10)) ? 2390 : // @note Teeny Angel Wings
                    (!RandomRange(0, 10)) ? 3396 : // @note Lovebird Pendant
                    (!RandomRange(0, 2))  ? 3404 : // @note Sour Lollipop
                    (!RandomRange(0, 4))  ? 3406 : // @note Sweet Lollipop
                    (!RandomRange(0, 2))  ? 3408 : // @note Pink Marble Arch
                    388; // @note Perfume
                    // @todo add all the remaining drops - https://growtopia.fandom.com/wiki/Golden_Booty_Chest

                add_drop(event, ::slot(reward, (reward == 3408 || reward == 3404) ? 10 : 1), gamePacket.punch.by_32(), *world);
                if (reward == 1458)
                {
                    std::string message = std::format("msg|`4The Power of Love! `2{} found a `#Golden Heart Crystal`2 in a `#{}`2!", pPeer->growid, item.raw_name);
                    if (pPeer->silent) send_action(*event.peer, "log", message.c_str()); // @note invisible: no server-wide name
                    else peers(pPeer->recent_worlds.back(), PEER_ALL, [message](ENetPeer &p)
                    {
                        send_action(p, "log", message.c_str());
                    });
                }
                if (++pPeer->gbc_pity % 100 == 0 && modify_item_inventory(event, ::slot{9350, 1}) != 0) // @note Super GBC every 100th
                {
                    bridge::queue_item(*pPeer, 9350, 1, "Golden Booty Chest reward");
                    backpack_full(event, 9350, "It will be delivered when you make room.");
                }
            }
            else if (item.id == 836/*Summer Surprise*/ || item.id == 10004/*Super Summer Surprise*/)
            {
                summer_surprise_smashed(event, *world, gamePacket.punch.by_32(), item.id == 10004); // @note 3 SummerFest items (automate/event_goods.cpp)
            }
            else if (item.id == 8522/*Super Pineapple Party Crate*/ || item.id == 13160/*UbiCrate*/)
            {
                event_crate_smashed(event, *world, gamePacket.punch.by_32(), item.id); // @note one of its prizes (database/loot_boxes.hpp; automate/event_goods.cpp)
            }
            else if (item.type == type::LOCK && !is_tile_lock(item.id))
            {
                /* Growtopia tells the whole world (breaking it used to be silent) */
                const std::string removed = std::format("`5[```w{}`` has had its `$World Lock`` removed!`5]``", world->name);
                peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, removed); });
                /* The world leaves its owner's "Locked Worlds" (My Worlds) at once, not at their next login */
                peers("", PEER_ALL, [&](ENetPeer &p) {
                    ::peer *owner = static_cast<::peer*>(p.data);
                    if (owner && owner->user_id == world->owner) std::ranges::replace(owner->my_worlds, world->name, std::string{});
                });
                world->owner = 0; // @todo have a seperate thing for 'range_lock'
                world->access.fill(0); // @note when the lock goes, the accesses go too (Growtopia)
                /* Everyone's name colour in the world (owner green, access light green) goes back to normal */
                peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
                    ::peer *other = static_cast<::peer*>(p.data);
                    const std::string name = display_name_in(*other, &*world);
                    if (name == other->display_growid) return;
                    other->display_growid = name;
                    ENetEvent fake{ .peer = &p };
                    on::NameChanged(fake);
                });
            }

            if (item.id == 13820) // @note Ghost Hunter's Crate (Ghost Hunter's Pack): "When broken" 5 Ghost Jars and one random bonus (wiki)
            {
                static constexpr std::pair<short, short> bonus[] = { {6090, 2}/*Neutron Focus Core*/, {6084, 5}/*Containment Field Power Node*/,
                    {6082, 2}/*Ghost Trap*/, {6062, 3}/*Spirit Board*/, {6060, 1}/*Dark Spirit Board*/, {3720, 5}/*Ghost Jar*/ };
                const ::pos px = gamePacket.punch.by_32();
                add_drop(event, ::slot(3720, 5), px, *world);
                const auto &[id, count] = bonus[RandomRange(0, (int)std::size(bonus))];
                add_drop(event, ::slot(id, count), px, *world);
            }
            else if (item.cat & CAT_RETURN) // @note flag: can come together with other bits
            {
                /*
                  "This item can't be destroyed - smashing it will return it to
                  your backpack if you have room!" Straight into the backpack: it
                  used to be dropped at the packet's position and picked up from
                  there, so it stayed on the floor whenever that was out of reach.
                  With no room it waits, like any delivery, until there is.
                */
                if (modify_item_inventory(event, ::slot(item.id, 1)) != 0)
                {
                    bridge::queue_item(*pPeer, item.id, 1, "Smashed (returns to the backpack)");
                    backpack_full(event, item.id, "It will be delivered when you make room.");
                }
            }
            else if (u_char(item.property) & 04) { } // @note "This item never drops any seeds."; should it drop a block?
            else // @note normal break (drop gem, seed, block & give XP)
            {
                if (item.type != type::SEED)
                { /* gem drop */
                    /* if greater than 1, assume it's a farmable.*/
                    const u_char rarity_to_gem = rarity_to_gems(item.rarity);

                    const bool lucky = has_mod(*pPeer, mod_kind::LUCKY); // @note Lucky Clover, Rabbit's Foot: better drops
                    if (!RandomRange(0, (rarity_to_gem > 1 || lucky) ? 1 : 4)) // @note double chances if farmable.
                    {
                        /* @todo merge gems more effectively */
                        u_char gems = (u_char)std::min(250, event_block_gems(RandomRange(1, rarity_to_gem))); // @note Thanksgiving's Black Friday weekend: x2 (automate/event_goods.cpp)
                        /* Gemmin' Juice ("Gem Bonus"): a 10% chance of double gems (wiki) */
                        if (has_mod(*pPeer, mod_kind::GEM_BONUS) && RandomRange(0, 10) == 0) gems = (u_char)std::min(250, gems * 2);
                        else if (has_mod(*pPeer, mod_kind::GUILD_GEMS) && RandomRange(0, 100) == 0) gems = (u_char)std::min(250, gems * 2); // @note Guild Potion - Gems: "a 1% bonus chance of Extra Gems"
                        for (short i : {10, 5, 1}/* gem type */)
                            for (; gems >= i; gems -= i/* downgrade type */)
                                add_drop(event, {112, i}, gamePacket.punch.by_32(), *world);
                    }
                    if (has_mod(*pPeer, mod_kind::BREAKING_GEMS) && RandomRange(0, 10) == 0) add_drop(event, {112, 1}, gamePacket.punch.by_32(), *world); // @note Arroz Con Pollo: "a 10% chance of making one extra gem drop"
                    if (has_mod(*pPeer, mod_kind::GUILD_BLOCKS) && RandomRange(0, 100) == 0) add_drop(event, ::slot(item.id, 1), gamePacket.punch.by_32(), *world); // @note Guild Potion - Blocks: "a 1% bonus chance of an extra block drop"
                    if (!RandomRange(0, (rarity_to_gem > 1 || lucky) ? 2 : 4)) add_drop(event, ::slot(item.id + 1, 1), gamePacket.punch.by_32(), *world); 
                    else if (!RandomRange(0, (rarity_to_gem > 1 || lucky) ? 4 : 8)) add_drop(event, ::slot(item.id, 1), gamePacket.punch.by_32(), *world);
                    if (item.id == 2 && !RandomRange(0, 39)) add_drop(event, ::slot(2914, 1), gamePacket.punch.by_32(), *world); // @note Dirt: now and then a Wiggly Worm (bait)
                    event_break_drop(event, *world, gamePacket.punch.by_32(), item); // @note the running events' drops (automate/event_goods.cpp)
                } /* ~gem drop */

                pPeer->add_xp(event, std::trunc(1.0f + item.rarity / 5.0f));
            }
        } // @note delete im, id
        else if (item.cloth_type != clothing::NONE) 
        {
            if (gamePacket.punch != pPeer->pos.by_32(true)) throw std::runtime_error("To wear clothing, use on yourself");

            item_activate(event, gamePacket);
            return; 
        }
        else if (item.type == type::CONSUMEABLE) 
        {
            if (item.raw_name.find(" Blast") != std::string::npos)
            {
                send_varlist(event.peer, {
                    "OnDialogRequest",
                    std::format(
                        "set_default_color|`o\n"
                        "embed_data|id|{0}\n"
                        "add_label_with_icon|big|`w{1}``|left|{0}|\n"
                        "add_label|small|This item creates a new world! Enter a unique name for it.|left\n"
                        "add_text_input|name|New World Name||24|\n"
                        "end_dialog|create_blast|Cancel|Create!|\n", // @todo rgt "Create!" is a purple-ish pink color
                        item.id, item.raw_name
                    )
                });
            }

            if (item.raw_name.find("Paint Bucket - ") != std::string::npos && pPeer->clothing[clothing::HAND] != 3494) throw std::runtime_error("you need a Paintbrush to apply paint!");
            if (item.raw_name.find("Hair Dye") != std::string::npos)
            {
                if (gamePacket.punch != pPeer->pos.by_32(true)) throw std::runtime_error("Don't spill your dye!");
                else if (world->blocks[cord(pPeer->pos.by_32(true).x, pPeer->pos.by_32(true).y)].fg != 230/*Bathtub*/) throw std::runtime_error("You'll make a huge mess if you do that outside the Bathtub!");

                on::Action(event, "shower");
                // audio/shower.wav
                send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "You dyed your hair!", 0u, 1u });
            }
            float color{}; // @note the color of the particle effect.
            float particle{};
            switch (item.id)
            {
                case 1404: // @note Door Mover
                {
                    /* Growtopia: only the world's owner moves its White Door, and the mover is used up */
                    if (!is_world_owner(*world, *pPeer)) throw std::runtime_error("You need to own this world to move its door!");
                    if (!door_mover(*world, gamePacket.punch)) throw std::runtime_error("There's no room to put the door there! You need 2 empty spaces vertically.");
                    modify_item_inventory(event, ::slot(item.id, -1));

                    std::string remember_name = world->name;
                    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer& p) 
                    { 
                        ENetEvent fake{.peer = &p};
                        action::quit_to_exit(fake, "", true); // @note everyone in world exits
                        action::join_request(fake, "", remember_name); // @note everyone in world re-joins
                    });
                    return;
                }
                case SUBSCRIPTION_TOKEN: case ROYAL_GROW_PASS_TOKEN:
                case 9266: case 6856: case 6858: case 6860: case 8186: case 6862: // @note 1-, 3-, 14-, 30-, 30-, 365-day Subscription Tokens
                {
                    /* Growtopia: used on yourself (dialog_return/premium.cpp) */
                    if (gamePacket.punch != pPeer->pos.by_32(true)) throw std::runtime_error("Use this on yourself!");
                    use_premium_token(event, item.id);
                    return;
                }
                case 2580: // @note Change of Address
                {
                    /* Swaps the names of two worlds the player owns (dialog_return/change_address.cpp); used up only when the swap is saved */
                    if (world->owner == 0 || world->owner != pPeer->user_id) throw std::runtime_error("You can only use this in a world you own with a World Lock!");
                    show_change_address(event, *world);
                    return;
                }
                case 822: // @note Water Bucket
                {
                    if (block.state[3] & S_FIRE) remove_fire(event, gamePacket, block, *world);
                    else block.state[3] ^= S_WATER;
                    break;
                }
                case 1866: // @note Block Glue
                {
                    block.state[3] ^= S_GLUE;
                    break;
                }
                case 3062: // @note Pocket Lighter
                {
                    if (block.fg == 0 && block.bg == 0) throw std::runtime_error("There's nothing to burn!");
                    if (block.state[3] & (S_FIRE | S_WATER)) return; // @note avoid fire on water & fire on fire

                    block.state[3] |= S_FIRE;

                    std::string message = "`7[```4MWAHAHAHA!! FIRE FIRE FIRE```7]``";
                    // To EVERYONE in the world (it used to be sent again to the one who lit the fire once per player)
                    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer& p) 
                    {
                        send_varlist(&p, { "OnTalkBubble", pPeer->netid, message, 0u });
                        on::ConsoleMessage(&p, message);
                    });
                    particle = 0x96;

                    if (block.fg == 3090) // @note Highly Combustible Box
                    {
                        block.fg = 3128; // @note Combusted Box
                        if (!(block.state[2] & S_TOGGLE)/*closed*/) {} // @todo recipes: https://growtopia.fandom.com/wiki/Guide:Highly_Combustible_Box
                    }
                    break;
                }
                case 3404:/*Sour Lollipop*/ case 3406:/*Sweet Lollipop*/
                {
                    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "`#YUM!:D", 0u });

                    break;
                }
                case 3400: // @note Love Potion #8
                {
                    if (block.fg != 10) return; // @note Rock

                    block.fg = 392; // @note Heartstone
                    particle = 0x2c;
                    break;
                }
                /*
                  GROW SPRAYS - sprayed on a tree, they shorten the growth time:
                  Grow Spray Fertilizer 1 hour, Deluxe Grow Spray 24 hours,
                  Ultra Grow Spray instantly (at most 30 days' worth).
                */
                case 228: case 10672: case 1778: case 1062:
                {
                    const ::item &seed = id_to_item(block.fg);
                    if (block.fg == 0 || seed.type != type::SEED) throw std::runtime_error("Use this on a tree that is still growing!");
                    auto tree = std::ranges::find(world->trees, gamePacket.punch, &::tree::pos);
                    if (tree == world->trees.end())
                        tree = world->trees.emplace(world->trees.end(), ticks(), RandomRange(1, 3), gamePacket.punch);

                    const u_int grow = (u_int)std::max(seed.tick, 0);
                    const u_int elapsed = ticks() - tree->tick;
                    if (elapsed >= grow) throw std::runtime_error("This tree is already fully grown!");

                    const u_int boost = (item.id == 1062) ? 30u * 86400u : (item.id == 1778) ? 86400u : 3600u;
                    tree->tick = (tree->tick > boost) ? tree->tick - boost : 0u;
                    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid,
                        (ticks() - tree->tick >= grow) ? "`2The tree is fully grown!``" : std::format("`wYou sprayed the tree with `2{}``!``", item.raw_name), 0u, 1u });
                    particle = 0x2c;
                    color = bgra::GREEN;
                    break;
                }
                /*
                  WORLD SPRAYS - every growing tree of the world at once (wiki):
                  Ultra World Spray up to 30 days of growth, Deluxe World Spray
                  24 hours. "can only be used by the WORLD OWNER".
                */
                case 12600: case 13574:
                {
                    if (pPeer->role < MODERATOR && (world->owner == 0 || world->owner != pPeer->user_id))
                        throw std::runtime_error("Only the world owner can use this!");
                    const u_int boost = (item.id == 12600) ? 30u * 86400u : 86400u;
                    int sprayed = 0;
                    for (::tree &tree : world->trees)
                    {
                        if (!in_world((int)tree.pos.x, (int)tree.pos.y)) continue;
                        ::block &tb = world->blocks[cord(tree.pos.x, tree.pos.y)];
                        const ::item &seed = id_to_item(tb.fg);
                        if (tb.fg == 0 || seed.type != type::SEED) continue;
                        if (ticks() - tree.tick >= (u_int)std::max(seed.tick, 0)) continue; // @note already grown
                        tree.tick = (tree.tick > boost) ? tree.tick - boost : 0u;
                        ::gamePacket at = gamePacket;
                        at.punch = tree.pos;
                        send_tile_update(event, at, tb, *world);
                        ++sprayed;
                    }
                    if (sprayed == 0) throw std::runtime_error("There are no growing trees in this world!");
                    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, std::format("`wYou sprayed the world with `2{}``: `2{}`` tree{} grew!``", item.raw_name, sprayed, sprayed == 1 ? "" : "s"), 0u, 1u });
                    particle = 0x2c;
                    color = bgra::GREEN;
                    break;
                }
                case 1488: // @note Experience Potion
                {
                    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "`#GULP! You got smarter!", 0u });
                    pPeer->add_xp(event, 10000);
                    break;
                }
                case 5706: case 8970: // @note Small Seed Pack, Bountiful Seed Pack
                {
                    /* Growtopia: opened on yourself - 5 random seeds, one of them rare (the Bountiful pack: 5 Bountiful seeds) */
                    if (gamePacket.punch != pPeer->pos.by_32(true)) throw std::runtime_error("Use this on yourself!");
                    std::vector<short> common{}, rare{};
                    for (const ::item &it : items)
                    {
                        if (it.type != type::SEED || it.raw_name.starts_with("null")) continue;
                        if (item.id == 8970) { if (it.raw_name.starts_with("Bountiful ")) common.push_back((short)it.id); continue; }
                        if (it.rarity >= 1 && it.rarity <= 12) common.push_back((short)it.id);
                        else if (it.rarity >= 13 && it.rarity <= 60) rare.push_back((short)it.id);
                    }
                    if (common.empty()) return;
                    std::vector<short> seeds{};
                    for (int k = 0; k < 4; ++k) seeds.push_back(common[(std::size_t)RandomRange(0, (int)common.size())]);
                    const std::vector<short> &last = (item.id == 5706 && !rare.empty()) ? rare : common;
                    seeds.push_back(last[(std::size_t)RandomRange(0, (int)last.size())]);
                    int new_slots = 0;
                    for (std::size_t k = 0; k < seeds.size(); ++k)
                        if (std::ranges::find(pPeer->slots, seeds[k], &::slot::id) == pPeer->slots.end() &&
                            std::ranges::find(seeds.begin(), seeds.begin() + (long)k, seeds[k]) == seeds.begin() + (long)k) ++new_slots;
                    if ((int)pPeer->slots.size() + new_slots > pPeer->slot_size) { backpack_full(event, item.id, "Make room for 5 seeds first."); return; }
                    modify_item_inventory(event, ::slot(item.id, -1));
                    std::string got{};
                    for (short seed : seeds)
                    {
                        modify_item_inventory(event, ::slot(seed, 1));
                        got += std::format("{}`w{}``", got.empty() ? "" : ", ", id_to_item(seed).raw_name);
                    }
                    on::ConsoleMessage(event.peer, std::format("`wYou opened the `2{}`` and got: {}``", item.raw_name, got));
                    return;
                }
                case 1680: case 5766: case 1406: // @note Super Fireworks, Chinese Fireworks, Skyrocket
                case 834: // @note Fireworks
                {
                    fireworks(event, gamePacket.punch.by_32());
                    break;
                }
                case 2480: // @note Megaphone - the item is consumed when the broadcast is made (dialog_return/megaphone.cpp)
                {
                    send_varlist(event.peer, {
                        "OnDialogRequest",
                        ::create_dialog()
                            .set_default_color("`o")
                            .add_label_with_icon("big", "`wMegaphone``", item.id)
                            .add_textbox("Enter a message you want to broadcast to every player in Growtopia! This will use up 1 Megaphone")
                            .add_text_input("message", "", "", 128)
                            .end_dialog("megaphone", "Nevermind", "Broadcast")
                    });
                    return; // @note NOT consumed here: so that someone who says "Nevermind" does not lose the item
                }
                case 408: // @note Duct Tape
                {
                    /*
                      10 minutes, has no effect on staff.

                      The tape used to stay without a time limit (until the player
                      reconnected) and could be stuck on staff too.
                    */
                    bool taped = false;
                    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer& p) 
                    {
                        ::peer *_p = static_cast<::peer*>(p.data);
                        if (_p == pPeer || _p->role >= MODERATOR) return;

                        if (gamePacket.punch == _p->pos.by_32(true))
                        {
                            _p->duct_tape_until = std::time(nullptr) + 600;
                            on::RefreshTape(p); // @note draws the tape for everyone and writes the mod line
                            taped = true;
                        }
                    });
                    if (!taped) return; // @note if it did not stick to anyone, the item is not used up
                    break;
                }
                case 3478: // @note Paint Bucket - Red
                {
                    block.state[3] = (block.state[3] & ~S_VANISH) | S_RED; // @note the new colour does not mix over the old one
                    color = bgra::RED, particle = 0xa8; 
                    break;
                }
                case 3480: // @note Paint Bucket - Yellow
                {
                    block.state[3] = (block.state[3] & ~S_VANISH) | S_YELLOW; // @note the new colour does not mix over the old one
                    color = bgra::GREEN | bgra::RED, particle = 0xa8;
                    break;
                }
                case 3482: // @note Paint Bucket - Green
                {
                    block.state[3] = (block.state[3] & ~S_VANISH) | S_GREEN; // @note the new colour does not mix over the old one
                    color = bgra::GREEN, particle = 0xa8;
                    break;
                }
                case 3484: // @note Paint Bucket - Aqua
                {
                    block.state[3] = (block.state[3] & ~S_VANISH) | S_AQUA; // @note the new colour does not mix over the old one
                    color = bgra::BLUE | bgra::GREEN, particle = 0xa8;
                    break;
                }
                case 3486: // @note Paint Bucket - Blue
                {
                    block.state[3] = (block.state[3] & ~S_VANISH) | S_BLUE; // @note the new colour does not mix over the old one
                    color = bgra::BLUE, particle = 0xa8;
                    break;
                }
                case 3488: // @note Paint Bucket - Purple
                {
                    block.state[3] = (block.state[3] & ~S_VANISH) | S_PURPLE; // @note the new colour does not mix over the old one
                    color = bgra::BLUE | bgra::RED, particle = 0xa8; // @note blue + red
                    break;
                }
                case 3490: // @note Paint Bucket - Charcoal
                {
                    block.state[3] = (block.state[3] & ~S_VANISH) | S_CHARCOAL; // @note the new colour does not mix over the old one
                    color = bgra::BLUE | bgra::GREEN | bgra::RED | bgra::ALPHA, particle = 0xa8; // @note max will provide a pure black color. idk if growtopia is the same.
                    break;
                }
                case 3492: // @note Paint Bucket - Vanish
                {
                    block.state[3] &= ~S_VANISH;
                    color = bgra::BLUE | bgra::GREEN | bgra::RED, particle = 0xa8; // @todo get exact color. I just guessed T-T
                    break;
                }
                /* Hair dye: it used to say "you dyed it" without ever changing the hair colour */
                case 3822: pPeer->hair_color = bgra::RED | bgra::ALPHA; on::SetClothing(*event.peer); break;   // Red Hair Dye
                case 3824: pPeer->hair_color = bgra::GREEN | bgra::ALPHA; on::SetClothing(*event.peer); break; // Green Hair Dye
                case 3826: pPeer->hair_color = bgra::BLUE | bgra::ALPHA; on::SetClothing(*event.peer); break;  // Blue Hair Dye
                case 3828: pPeer->hair_color = bgra::ALPHA; on::SetClothing(*event.peer); break;                // Black Hair Dye
                default:
                    if (item.raw_name.ends_with(" Blast")) return; // @note the Blast dialog above takes it from here
                    /* Food, potions, wands and throwables (action/consumables.cpp) */
                    switch (use_consumable(event, *world, item, gamePacket.punch))
                    {
                        case consumed::USED:
                            modify_item_inventory(event, ::slot(item.id, -1));
                            pPeer->add_xp(event, has_mod(*pPeer, mod_kind::CONSUMABLE_XP) ? 3 : 1); // @note Pineapple Turnover: triple XP for using consumables
                            bump_stat(*event.peer, stat::CONSUMED); // @note Paint The Town Blue, Splat!...
                            return;
                        case consumed::KEPT: return;
                        case consumed::NOT_HANDLED: break;
                    }
                    /* Not made here yet: say so instead of silence (the item is not used up) */
                    throw std::runtime_error(std::format("`w{}`` can't be used in OldGrowtopia yet.", item.raw_name));
            }
            if (particle > 0.0f)
            {
                send_particle_effect(event, gamePacket.punch.by_32(), {color, particle});
            }
            send_tile_update(event, std::move(gamePacket), block, *world);

            modify_item_inventory(event, ::slot(item.id, -1));
            pPeer->add_xp(event, 1);
            return;
        }
        else if (gamePacket.id == 32)
        {
            /* A Telephone can be used by anyone (Growtopia) */
            if (item.id == 3898)
            {
                show_telephone(event, gamePacket.punch);
                return;
            }
            if (item.type == type::SPIRIT_BOARD) // @note a seance (action/spirit_board.cpp)
            {
                show_spirit_board(event, *world, gamePacket.punch);
                return;
            }
            if (item.type == type::XENONITE) // @note owner/access: settings; visitors: what it does
            {
                xeno::show(event, *world, gamePacket.punch);
                return;
            }
            if (item.id == LEGENDARY_WIZARD)
            {
                show_legendary_wizard(event, *world, gamePacket.punch);
                return;
            }
            if (item.type == type::STARTOPIA_BLOCK && starship_wrench(event, *world, gamePacket.punch)) return; // @note Helm, Reactor, Viewscreen (startopia.cpp)
            if ((item.type == type::GAME_BLOCK || item.type == type::GAME_GENERATOR) && game_wrench(event, *world, gamePacket.punch)) return; // @note the Game Pack (game_generator.cpp)
            if (item.id == SURG_E || item.id == TRAIN_E)
            {
                start_surgery(event, *world, gamePacket.punch); // @note Surg-E / Train-E: wrench it to operate
                return;
            }
            if (item.type == type::AUTO_BREAK_BLOCK || item.type == type::AUTO_BREAK_TREE || item.type == type::AUTO_BREAK)
            {
                show_machine(event, *world, gamePacket.punch); // @note Tesseract Manipulator, Heart of Gaia, Techno-Organic Engine
                return;
            }
            if (item.type == type::GROWSCAN) // @note GrowScan 9000: world blocks and floating items
            {
                show_growscan(event, *world, gamePacket.punch);
                return;
            }
            if (item.id == 9270) // @note Vending Hub - Checkout Counter
            {
                show_vending_hub(event, *world, gamePacket.punch, "");
                return;
            }
            if (public_interaction_item(item))
            {
                if (!can_configure_interaction(*world, *pPeer, (int)gamePacket.punch.x, (int)gamePacket.punch.y)) return;
                send_varlist(event.peer, {"OnDialogRequest", std::format(
                    "set_default_color|`o\nadd_label_with_icon|big|`wEdit {}``|left|{}|\n"
                    "add_checkbox|checkbox_public|Is open to public|{}\n"
                    "add_smalltext|Public access allows activation, not breaking this block.|left|\n"
                    "embed_data|tilex|{}\nembed_data|tiley|{}\nend_dialog|interaction_edit|Cancel|OK|\n",
                    item.raw_name, item.id, (block.state[2] & S_PUBLIC) ? 1 : 0, gamePacket.punch.x, gamePacket.punch.y)});
                return;
            }
            switch (item.type)
            {
                case type::LOCK:
                {
                    if (is_tile_lock(item.id))
                    {
                        show_area_lock(event, *world, gamePacket.punch);
                        break;
                    }

                    // The owner (or the founder) opens the settings window - see dialog_return/lock_edit.cpp
                    if (is_world_owner(*world, *pPeer)) show_lock_edit(event, *world, gamePacket.punch);
                    /* Someone with access: "Remove My Access" (Growtopia) */
                    else if (std::ranges::find(world->access, pPeer->user_id) != world->access.end())
                        show_world_lock_access(event, *world, gamePacket.punch);
                    /* Everyone else (Growtopia): the visitor used to get no answer at all */
                    else throw std::runtime_error("I'm `4unable`` to pick the lock.");
                    break;
                }
                case type::VIP_ENTRANCE:
                {
                    /* The List is the world owner's to edit (Growtopia) - dialog_return/vip_entrance.cpp */
                    if (is_world_owner(*world, *pPeer) || world_staff_override(*world, *pPeer)) show_vip_entrance(event, *world, gamePacket.punch);
                    break;
                }
                case type::FRIEND_ENTRANCE:
                    show_friend_entrance(event, *world, gamePacket.punch);
                    break;
                case type::DOOR:
                case type::PORTAL:
                {
                    if (!can_edit_tile(*world, *pPeer, (int)gamePacket.punch.x, (int)gamePacket.punch.y)) break;
                    std::string label, dest, id, password{};
                    bool open = true;
                    for (::door& door : world->doors)
                        if (door.pos == gamePacket.punch) { label = door.label, dest = door.dest, id = door.id, open = door.is_public, password = door.password; break; }

                    /*
                      A Password Door asks for its password instead of "Is open to
                      public" (the password is who may pass, its owner too).
                    */
                    const std::string access = (item.id == PASSWORD_DOOR)
                        ? std::format(
                            "add_text_input|door_password|Password|{}|{}|\n"
                            "add_smalltext|Anyone who walks into this door must enter the `2Password`` - you too. Leave it empty for an ordinary door.|left|\n",
                            password, DOOR_PASSWORD_MAX)
                        : std::format("add_checkbox|checkbox_locked|Is open to public|{}\n", open ? 1 : 0);
                    send_varlist(event.peer, {
                        "OnDialogRequest",
                        std::format(
                            "set_default_color|`o\n"
                            "add_label_with_icon|big|`wEdit {}``|left|{}|\n"
                            "add_text_input|door_name|Label|{}|100|\n"
                            "add_popup_name|DoorEdit|\n"
                            "add_text_input|door_target|Destination|{}|24|\n"
                            "add_smalltext|Enter a Destination in this format: `2WORLDNAME:ID``|left|\n"
                            "add_smalltext|Leave `2WORLDNAME`` blank (:ID) to go to the door with `2ID`` in the `2Current World``.|left|\n"
                            "add_text_input|door_id|ID|{}|11|\n"
                            "add_smalltext|Set a unique `2ID`` to target this door as a Destination from another!|left|\n"
                            "{}"
                            "embed_data|tilex|{}\n"
                            "embed_data|tiley|{}\n"
                            "end_dialog|door_edit|Cancel|OK|", 
                            item.raw_name, item.id, label, dest, id, access, gamePacket.punch.x, gamePacket.punch.y
                        )
                    });
                    break;
                }
                case type::SIGN:
                {
                    if (!can_edit_tile(*world, *pPeer, (int)gamePacket.punch.x, (int)gamePacket.punch.y)) break;
                    std::string label{};
                    for (::sign& sign : world->signs)
                        if (sign.pos == gamePacket.punch) { label = sign.label; break; }

                    send_varlist(event.peer, {
                        "OnDialogRequest",
                        std::format(
                            "set_default_color|`o\n"
                            "add_popup_name|SignEdit|\n"
                            "add_label_with_icon|big|`wEdit {}``|left|{}|\n"
                            "add_textbox|What would you like to write on this sign?``|left|\n"
                            "add_text_input|sign_text||{}|128|\n"
                            "embed_data|tilex|{}\n"
                            "embed_data|tiley|{}\n"
                            "end_dialog|sign_edit|Cancel|OK|", 
                            item.raw_name, item.id, label, gamePacket.punch.x, gamePacket.punch.y
                        )
                    });
                    break;
                }
                case type::ENTRANCE:
                {
                    if (!can_edit_tile(*world, *pPeer, (int)gamePacket.punch.x, (int)gamePacket.punch.y)) break;
                    send_varlist(event.peer, {
                        "OnDialogRequest",
                        std::format(
                            "set_default_color|`o\n"
                            "add_label_with_icon|big|`wEdit {}``|left|{}|\n"
                            "add_checkbox|checkbox_public|Is open to public|{}\n"
                            "embed_data|tilex|{}\n"
                            "embed_data|tiley|{}\n"
                            "end_dialog|gateway_edit|Cancel|OK|\n", 
                            item.raw_name, item.id, to_char((block.state[2] & S_PUBLIC)), gamePacket.punch.x, gamePacket.punch.y
                        )
                    });
                    break;
                }
                case type::DISPLAY_BLOCK:
                {
                    show_display(event, *world, gamePacket.punch); // @note dialog_return/display_block.cpp
                    break;
                }
                case type::VENDING_MACHINE:
                {
                    show_vending(event, *world, gamePacket.punch);
                    break;
                }
                case type::SFX_WEATHER_MACHINE:
                case type::SPRITE_WEATHER_MACHINE:
                {
                    show_weather_settings(event, *world, gamePacket.punch); // @note Stuff, Background, Heatwave
                    break;
                }
                case type::MAGPLANT:
                {
                    show_magplant(event, *world, gamePacket.punch);
                    break;
                }
                case type::MAILBOX:      show_mailbox(event, *world, gamePacket.punch); break;
                case type::BULLETIN:     show_bulletin(event, *world, gamePacket.punch); break;
                case type::DONATION_BOX: show_donation(event, *world, gamePacket.punch); break;
            }
            return; // @note leave early else wrench will act as a block unlike fist which breaks. this is cause of state_visuals()
        }
        else // @note placing a block
        {
            if (block.fg != 0) // @note placing something ontop of exisitng block
            {
                bool update_tile{};
                switch (items[world->blocks[cord(gamePacket.punch.x, gamePacket.punch.y)].fg].type)
                {
                    case type::DISPLAY_BLOCK:
                    {
                        /*
                          DISPLAY BLOCK: a single item is displayed.

                          Previously the placed item was written ON TOP of the block
                          (the display vanished) and `displays` was not saved. Now
                          the item goes into the display and the block stays in
                          place; the editor takes it back with the wrench. An
                          untradeable item cannot be displayed.
                        */
                        /* Growtopia: in a locked world only the owner fills Display Blocks - admins can't */
                        if (!can_fill_display(*world, *pPeer))
                            throw std::runtime_error("Only the block's owner can place items in it");
                        if (std::ranges::find(world->displays, gamePacket.punch, &::display::pos) != world->displays.end())
                            throw std::runtime_error("Something is already on display. Wrench it to take it off.");
                        if ((item.cat & CAT_UNTRADEABLE) || item.type == type::FIST || item.type == type::WRENCH)
                            throw std::runtime_error("You can't display that.");

                        world->displays.emplace_back((u_int)item.id, gamePacket.punch);
                        consume_one(item.id, true);
                        send_tile_update(event, ::gamePacket{.id = block.fg, .punch = gamePacket.punch}, block, *world);
                        return; // @note the block does not change
                    }
                    case type::VENDING_MACHINE:
                    {
                        throw std::runtime_error("Wrench the machine to put items in it.");
                    }
                    case type::SEED:
                    {
                        auto tree = std::ranges::find(world->trees, gamePacket.punch, &::tree::pos);
                        if (tree == world->trees.end())
                            tree = world->trees.emplace(world->trees.end(), ticks(), RandomRange(1, 3), gamePacket.punch);
                        if (block.state[2] == S_SPLICED) throw std::runtime_error("It would be too dangerous to try to mix three seeds.");
                        for (::item &item : items)
                        {
                            if ((item.splice[0] == gamePacket.id && item.splice[1] == block.fg) ||
                                (item.splice[1] == gamePacket.id && item.splice[0] == block.fg) /* allow reverse splice combo */)
                            {
                                const ::item &splice0 = id_to_item(item.splice[0]);
                                const ::item &splice1 = id_to_item(item.splice[1]);

                                send_varlist(event.peer, {
                                    "OnTalkBubble", 
                                    pPeer->netid, 
                                    std::format("`w{}`` and `w{}`` have been spliced to make a `${} Tree``!", 
                                        splice0.raw_name, splice1.raw_name, item.raw_name.substr(0, item.raw_name.length()-5/* seed*/)), // @todo this is hardcoded
                                    0u, 1u
                                });
                                tree->tick = ticks();
                                block.state[2] = S_SPLICED; // @todo handle for multiple flags

                                block.fg = item.id;
                                update_tile = true;
                                break;
                            }
                        }
                        if (block.state[2] != S_SPLICED) throw std::runtime_error(std::format("Hmm, it looks like `w{}`` and `w{}`` can't be spliced.", id_to_item(block.fg).raw_name, id_to_item(gamePacket.id).raw_name));
                        break;
                    }
                }
                if (update_tile)
                {
                    consume_one((short)gamePacket.id, true);
                    send_tile_update(event, std::move(gamePacket), block, *world);
                    return;
                }
            }
            if ((item.type == type::BACKGROUND && block.bg != 0) ||
                (item.type != type::BACKGROUND && block.fg != 0)) return; // @note an extra check, i will later make this cleaner.
            /*
              A solid block on a tile any part of someone's body is in traps them:
              they were stuck between blocks. The character is drawn in a 32x32
              box (pos = its top-left), the body takes about 20x28 of it and can
              straddle two tiles - the old check looked at the placer's own
              tile only. Players in /ghost walk through walls anyway.
            */
            if (item.collision == collision::FULL)
            {
                const float left = gamePacket.punch.x * 32.0f, top = gamePacket.punch.y * 32.0f;
                auto overlaps = [&](const ::pos &at) {
                    return at.x + 6.0f < left + 32.0f && at.x + 26.0f > left && at.y + 4.0f < top + 32.0f && at.y + 32.0f > top;
                };
                bool occupied = overlaps(gamePacket.pos) || overlaps(pPeer->pos);
                peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
                    const ::peer *other = static_cast<::peer*>(p.data);
                    if (other && other != pPeer && other->netid != 0 && !(other->state & S_GHOST) && overlaps(other->pos)) occupied = true;
                });
                if (occupied) return;
            }
            /* A machine whose client data the server can't write yet would freeze every client that sees it */
            if (client_data_unknown(item))
                throw std::runtime_error(std::format("`w{}`` can't be placed in OldGrowtopia yet.", item.raw_name));
            /* One Main Door per world */
            if (item.type == type::MAIN_DOOR && std::ranges::any_of(world->blocks, [](const ::block &b) { return id_to_item(b.fg).type == type::MAIN_DOOR; }))
                throw std::runtime_error("This world already has a Main Door!");
            /* Growtopia: only the world owner places a VIP Entrance (and only they may break it) */
            if (item.type == type::VIP_ENTRANCE && !is_world_owner(*world, *pPeer) && !world_staff_override(*world, *pPeer))
                throw std::runtime_error("Only the world owner can place a VIP Entrance, since only the world owner can destroy one.");
            /* "Only the owner of a world can place this board for safety reasons." */
            if (item.id == 6060 && !is_world_owner(*world, *pPeer) && !world_staff_override(*world, *pPeer))
                throw std::runtime_error("Only the owner of a world can place a `wDark Spirit Board``, for safety reasons.");
            /* Growtopia: one of each of these per world */
            if (item.id == 226 || item.id == 1276 || item.id == 1278 || item.id == 4992 || item.type == type::XENONITE)
                if (std::ranges::any_of(world->blocks, [&](const ::block &b) { return b.fg == item.id; }))
                    throw std::runtime_error(std::format("This world already has a {} somewhere on it, installing two would be dangerous!", item.raw_name));
            switch (item.type)
            {
                case type::DOOR:
                {
                    world->doors.emplace_back("","","", gamePacket.punch);
                    tile_update = true;
                    break;
                }
                case type::SIGN:
                {
                    world->signs.emplace_back("", gamePacket.punch);
                    tile_update = true;
                    break;
                }
                case type::LOCK:
                {
                    /*
                      LOCK PLACEMENT RULES (Growtopia):
                        - if the world is locked, only the world's owner places a lock
                          (those with access, and others in a public world, cannot)
                        - no lock is placed inside someone else's area lock
                        - if there is SOMEONE ELSE's lock in the world, a World Lock
                          cannot be placed
                    */
                    if (!world_staff_override(*world, *pPeer)) // @note staff only in a lower rank's world
                    {
                        auto no_locks = [](int owner) {
                            return std::runtime_error(std::format("`w{}`` allows public building here, but no locks.", growid_of(owner)));
                        };
                        if (world->owner && world->owner != pPeer->user_id) throw no_locks(world->owner);
                        if (const ::area_lock *a = area_lock_at(*world, (int)gamePacket.punch.x, (int)gamePacket.punch.y);
                            a && a->owner != pPeer->user_id) throw no_locks(a->owner);
                        if (!is_tile_lock(item.id) && std::ranges::any_of(world->area_locks, [&](const ::area_lock &l) { return l.owner != pPeer->user_id; }))
                            throw std::runtime_error("Your `$World Lock`` can't be placed in this world unless everyone else's locks are removed.");
                    }

                    if (is_tile_lock(item.id))
                    {
                        place_area_lock(*world, *pPeer, (short)item.id, gamePacket.punch); // @note throws if there is an error, the block is not placed
                        area_lock_placed = true;
                        lock_milestone(*event.peer, 1); // @note Mine, All Mine
                        /* Growtopia: "Area locked." for the placer only; everyone hears the lock */
                        send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "Area locked.", 0u, 1u });
                        peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) {
                            send_varlist(&p, { "OnPlayPositioned", "audio/use_lock.wav" }, pPeer->netid);
                        });
                        tile_update = true;
                        break;
                    }

                    if (!world->owner)
                    {
                        world->owner = pPeer->user_id;
                        lock_visuals = true;
                        /* Mine, All Mine / This Land Is My Land / Showoff (Diamond Lock) / Big Showoff (Blue Gem Lock) */
                        lock_milestone(*event.peer, item.id == 1796 ? 3 : item.id == 7188 ? 4 : 2);

                        if (pPeer->role == ::PLAYER) // @note staff stay in their role colour and with `@`
                        {
                            pPeer->display_growid = display_name_in(*pPeer, &*world);
                            on::NameChanged(event);
                        }
                        if (std::ranges::find(pPeer->my_worlds, world->name) == pPeer->my_worlds.end()) 
                        {
                            std::ranges::rotate(pPeer->my_worlds, pPeer->my_worlds.begin() + 1);
                            pPeer->my_worlds.back() = world->name;
                        }
                        std::string placed_message = std::format("`5[```w{}`` has been `$World Locked`` by {}`5]``", world->name, chat_name(*pPeer));
                        const std::string anonymous = std::format("`5[```w{}`` has been `$World Locked```5]``", world->name);
                        peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&event, &pPeer, placed_message, anonymous](ENetPeer& peer) 
                        {
                            const bool hidden = hidden_from(*pPeer, *static_cast<::peer*>(peer.data));
                            send_varlist(&peer, { "OnTalkBubble", pPeer->netid, placed_message });
                            on::ConsoleMessage(&peer, hidden ? anonymous : placed_message); // @note an invisible staff member's name never shows
                        });
                    }
                    else throw std::runtime_error("Only one `$World Lock`` can be placed in a world, you'd have to remove the other one first.");
                    break;
                }
                case type::SEED:
                {
                    /* Ring of Nature: "Reduces the grow time of seeds by 2% when planting" - and the player says "Accelerated tree growth!" */
                    const bool nature = std::ranges::find(pPeer->clothing, (float)RING_OF_NATURE) != pPeer->clothing.end();
                    world->trees.emplace_back(ticks() - premium_head_start(*pPeer, item) - (has_mod(*pPeer, mod_kind::TREE_GROWTH) ? (u_int)std::max(0, item.tick) / 20 : 0u)
                        - (has_mod(*pPeer, mod_kind::GUILD_GROW) ? (u_int)std::max(0, item.tick) / 20 : 0u) // @note Guild Potion - Grow: 5% shorter
                        - (nature ? (u_int)std::max(0, item.tick) / 50 : 0u),
                        RandomRange(1, 3), gamePacket.punch); // @note subscribers' trees grow faster; Apple Strudel: 5% faster
                    if (nature) send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "Accelerated tree growth!", 0u, 1u });
                    block.state[2] = 0x11; // @todo
                    tile_update = true;
                    life::planted(event, item); // @note Life Goal "Plant rarity of seeds"
                    break;
                }
                case type::XENONITE:
                {
                    /* Growtopia: World-Locked worlds only (one per world: above); a new crystal starts with no powers set */
                    if (world->owner == 0) throw std::runtime_error("This item can only be used in World-Locked worlds!");
                    world->xeno_flags = 0;
                    world->xeno_flags2 = 0;
                    tile_update = true;
                    break;
                }
                case type::SPIRIT_STORAGE:
                {
                    ssu_placed(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y)); // @note a new unit starts empty
                    break;
                }
                case type::STEAM_ENGINE:
                {
                    steam_engine_placed(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y)); // @note a new engine starts cold
                    break;
                }
                case type::COOKING_OVEN: oven_placed(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y)); break; // @note a new oven is empty
                case type::CYBLOCK_BOT: cybot_placed(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y)); break;  // @note a new CyBot has no commands
                case type::FOSSIL_PREP_STATION: fossil_prep_cleared(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y)); tile_update = true; break; // @note an empty station
                case type::BOOTH: case type::MANNEQUIN: outfit_cleared(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y)); tile_update = true; break; // @note an empty booth / bare mannequin
                case type::HEART_MONITOR: heart_monitor_placed(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y), *pPeer); tile_update = true; break; // @note the placer's
                case type::FISH_TANK_PORT: fish_tank_placed(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y)); tile_update = true; break; // @note an empty tank
                case type::GEIGER_CHARGER:
                {
                    geiger_charger_placed(*world, cord((int)gamePacket.punch.x, (int)gamePacket.punch.y)); // @note a new charger starts empty
                    break;
                }
                case type::VIP_ENTRANCE:
                {
                    /* A new VIP Entrance is closed with an empty List; the world owner fills it with the wrench */
                    std::erase_if(world->vip_entrances, [&](const ::vip_entrance &v) { return v.pos == gamePacket.punch; });
                    world->vip_entrances.push_back({ .pos = gamePacket.punch, .owner = world->owner ? world->owner : pPeer->user_id });
                    block.state[2] &= ~(S_PUBLIC | S_LOCKED);
                    tile_update = true;
                    break;
                }
                case type::FRIEND_ENTRANCE:
                {
                    if (world->owner == 0) throw std::runtime_error("This item can only be used in World-Locked worlds!");
                    auto friends = social::friends_of(pPeer->user_id);
                    if (friends.size() > FRIEND_ENTRANCE_LIMIT) friends.resize(FRIEND_ENTRANCE_LIMIT);
                    std::erase_if(world->friend_entrances, [&](const ::friend_entrance &v) { return v.pos == gamePacket.punch; });
                    world->friend_entrances.push_back({ .pos = gamePacket.punch, .owner = pPeer->user_id, .friends = std::move(friends) });
                    block.state[2] &= ~(S_PUBLIC | S_LOCKED);
                    tile_update = true;
                    break;
                }
                case type::ENTRANCE:
                {
                    /*
                      Growtopia: when an entrance (Portcullis, Wooden Gate...) is
                      placed it lets through only those with access; to open it to
                      everyone, "Is open to public" is checked with the wrench. In a
                      world without a lock / in a public area the client lets
                      everybody through anyway.
                    */
                    block.state[2] &= ~(S_PUBLIC | S_LOCKED);
                    tile_update = true;
                    break;
                }
                case type::PROVIDER:
                {
                    // @note the duration starts the moment it is placed
                    std::erase_if(world->providers, [&](const ::tree &d) { return d.pos == gamePacket.punch; });
                    world->providers.emplace_back(ticks(), 0, gamePacket.punch);
                    tile_update = true;
                    break;
                }
                case type::MAGPLANT:
                {
                    std::erase_if(world->magplants, [&](const ::magplant &d) { return d.pos == gamePacket.punch; });
                    tile_update = true; // @note so that the extra data (empty machine) goes to the client
                    break;
                }
                case type::SFX_WEATHER_MACHINE:
                case type::SPRITE_WEATHER_MACHINE:
                {
                    /* Growtopia: one Weather Machine - Stuff / - Background per world */
                    if (item.id == 3832 || item.id == 5000)
                        for (const ::block &other : world->blocks)
                            if (other.fg == item.id) throw std::runtime_error("You can only have one of these per world!");
                    std::erase_if(world->weathers, [&](const ::weather_setting &d) { return d.pos == gamePacket.punch; });
                    tile_update = true; // @note the machine's settings (defaults) go to the client
                    break;
                }
            }
            block.state[2] |= (pPeer->facing_left) ? S_LEFT : S_RIGHT;
            (item.type == type::BACKGROUND) ? block.bg = gamePacket.id : block.fg = gamePacket.id;
            consume_one(item.id, false);
            bump_stat(*event.peer, stat::PLACED); // @note Builder, Pro Builder...
        }
        /*
          Echo packet.

          When the placement echo arrives with the client's own netid, the client
          DEDUCTS the item in the packet from its backpack; if the item is not in
          the backpack (a block placed with the remote is in the machine, not in
          the backpack) it re-selects the selected item and refreshes the UI -
          this cuts off place-while-holding and the in-hand animation. That is
          why a block placed with the remote gets netid = -1 ("a block was placed
          in the world"). The client plays the placement animation ITSELF on
          touch; for that it only needs to know the machine's position through
          `OnPlanterActivated` (see link_magplant_remote).
        */
        gamePacket.netid = remote ? -1 : pPeer->netid; // @todo sometimes rgt has this as 0
        state_visuals(*event.peer, std::move(gamePacket)); // finished.
        if (tile_update) 
        {
            send_tile_update(event, std::move(gamePacket), block, *world);
        }
        if (area_lock_placed)
            send_area_lock(event, *world, gamePacket.punch); // @note so the client knows the locked tiles (placement/break preview)
        if (lock_visuals) 
        {
            state_visuals(*event.peer, ::gamePacket{
                .type = 0x0f, // @note PACKET_SEND_LOCK
                .netid = world->owner, 
                .state = state::S_EXTENDED, 
                .id = gamePacket.id,
                .punch = gamePacket.punch
            });
        }
    }
    catch (const std::exception& exc)
    {
        send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, exc.what(), 0u, 1u });
        return;
    }
}
