#include "pch.hpp"
#include "action/security_camera.hpp"
#include "action/growch.hpp"
#include "action/game_generator.hpp"
#include "action/dialog_return/area_lock.hpp" // @note growid_of()
#include "action/dialog_return/xenonite.hpp"
#include "tools/site_role.hpp"
#include "onVariant/EmoticonDataChanged.hpp"
#include "onVariant/Spawn.hpp"
#include "onVariant/BillboardChange.hpp"
#include "onVariant/SetClothing.hpp"
#include "onVariant/CountryState.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "commands/weather.hpp"
#include "action/dialog_return/weather.hpp"
#include "tools/time.hpp"
#include "action/consumables.hpp"

#include "action/dialog_return/achievements.hpp"
#include "action/dialog_return/legendary.hpp"
#include "action/special_worlds.hpp"
#include "action/villains.hpp"
#include "action/ghosts.hpp"
#include "action/npc_events.hpp"
#include "action/setSkin.hpp"
#include "action/heart_monitor.hpp"
#include "action/adventure.hpp"
#include "join_request.hpp"

namespace { constexpr int WORLD_CAPACITY = 100; } // @note players in a world at once (Growtopia: 65-100); staff are never refused

std::string world_entry_refusal(const ::world &world, const ::peer &p)
{
    /* LEGENDARYMOUNTAIN: only for those on a Legendary Quest (Growtopia) */
    if (const std::string why = legendary_mountain_refusal(world, p); !why.empty()) return why;
    /* HELL only for the cursed, a Wolfworld only through a Wolf Whistle (special_worlds.cpp) */
    if (const std::string why = special_entry_refusal(world, p); !why.empty()) return why;
    /* Curse Wand (Growtopia): 10 minutes in HELL, no other world lets you in */
    if (const std::string cursed = curse_refusal(p, world.name); !cursed.empty()) return cursed;
    /* /nuke (Growtopia): a nuked world is closed to every player, its owner included; staff may look in */
    if (world.nuked != 0 && p.role < MODERATOR) return "`4That world is inaccessible.``";
    /* A world whose Main Door was broken (only staff can) has no way in: staff only */
    if (p.role < MODERATOR && std::ranges::none_of(world.blocks, [](const ::block &b) { return id_to_item(b.fg).type == type::MAIN_DOOR; }))
        return "`4That world is inaccessible.`` It has no Main Door.";
    /*
      World ban (/ban, "World Ban"): out for 1 hour, whoever they are - only
      staff walk past it. Owners and access holders can't be banned at all
      (world_moderation.cpp); they used to be let through here, so a ban that
      staff put on an access holder never held.
    */
    if (!world_staff_override(world, p) && is_world_banned(world, p.user_id)) // @note staff only past a lower rank's ban
        return "`4Oh no! ``You've been banned from that world by its owner! Try again later after ban wears off.";
    /*
      Minimum entry level - the setting existed but was never applied.
      The owner, those with build permission and staff always get in.
    */
    const bool privileged = world_staff_override(world, p) || p.user_id == world.owner ||
        std::ranges::find(world.access, p.user_id) != world.access.end();
    if (!privileged && p.level[0] < world.minimum_entry_level)
        return std::format("`4{}`` requires level `w{}`` to enter.", world.name, (int)world.minimum_entry_level);
    return {};
}

std::string world_entry_check(const std::string &name, const ::peer &p)
{
    auto it = std::ranges::find(worlds, name, &::world::name);
    const bool loaded_here = it == worlds.end();
    if (loaded_here)
    {
        if (!::world::exists(name)) return {}; // @note a new world: anyone may make it
        it = worlds.emplace(worlds.end(), name);
    }
    const std::string why = world_entry_refusal(*it, p);
    if (!why.empty() && loaded_here && it->visitors == 0) worlds.erase(it); // @note don't keep a world nobody entered
    return why;
}

void action::join_request(ENetEvent& event, const std::string& header, const std::string_view world_name, const std::string_view door_id)
{
    try 
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        ::hPipe hPipe{ header };

        std::string name =  hPipe["name"];
        if (name.empty() && !world_name.empty()) name = world_name;

        if (name.length() > 24) throw std::runtime_error(""); // @note impossible unless using a proxy since client caps at 24
        if (!alnum(name)) throw std::runtime_error("Sorry, spaces and special characters are not allowed in world or door names.  Try again.");

        for (char &c : name) c = std::toupper(c); // @note start -> START
        /* Growtopia: blocked names (SETH, HAMUMU, ADMIN...) and EXIT */
        if (const std::string why = world_name_refusal(name, *pPeer); !why.empty()) throw std::runtime_error(why);
        
        auto it = std::ranges::find(worlds, name, &::world::name);
        if (it == worlds.end()) 
            it = worlds.emplace(worlds.end(), name);
            
        ::world &world = *it;
        /* A special world is the founder's: owned by the current founder account before anyone sees it (special_worlds.cpp) */
        if (system_owned_world(world.name)) claim_for_founder(world);

        /* Nuked, World-Banned or under the minimum level: refused with Growtopia's line */
        if (const std::string why = world_entry_refusal(world, *pPeer); !why.empty())
        {
            on::ConsoleMessage(event.peer, why);
            if (world.visitors == 0) worlds.erase(it); // @note if nobody is there, don't keep it in memory
            throw std::runtime_error("");
        }
        /*
          A FULL WORLD (wiki "Worlds": "A world can hold a maximum of 65-100
          people at the same time"): 100 here. Staff always get in, and someone
          already inside (a door within the world) isn't counted twice.
        */
        if (pPeer->role < MODERATOR)
        {
            int inside = 0;
            peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { if (p.data != pPeer) ++inside; });
            if (inside >= WORLD_CAPACITY)
            {
                on::ConsoleMessage(event.peer, std::format("`4That world is full!`` `w{}`` already has {} players in it - try again in a little while.", world.name, inside));
                if (world.visitors == 0) worlds.erase(it);
                throw std::runtime_error("");
            }
        }
        heart_monitor_sync(world); // @note each Heart Monitor beats only while its owner is online (action/heart_monitor.cpp)
        {
            ::blob blob = compress_state(::gamePacket{ .type = 0x04, /*PACKET_SEND_MAP_DATA*/ .state = state::S_EXTENDED });
            blob.push_back(world.serialize(staff_view_for(*pPeer))); // @note staff: entrances and locked doors open (world.hpp)

            ENetPacket *packet = enet_packet_create(blob.data().data(), blob.size(), ENET_PACKET_FLAG_RELIABLE);
            if (enet_peer_send(event.peer, 0, packet)) enet_packet_destroy(packet);
        } // @note delete blob
        {
            std::string *this_world = std::ranges::find(pPeer->recent_worlds, world.name);
            std::string *end = pPeer->recent_worlds.end();
            std::string *first = this_world != end ? this_world : pPeer->recent_worlds.begin();

            std::rotate(first, first + 1, end);
            pPeer->recent_worlds.back() = world.name;
        } // @note delete name, first
        on::EmoticonDataChanged(event);

        /*
          Name tag: staff appear in the role colour and with `@` IN EVERY WORLD
          (in Growtopia a moderator's name stays pink even in a world they own).
          The owner's dark green and the light green for those with access apply to players only.
          Previously a staff member's name in their own world was written with `2,
          and the `@` and the role colour disappeared.
        */
        pPeer->display_growid = titled_name(*pPeer);
        if (pPeer->role == ::PLAYER)
        {
            /* Growtopia: owner dark green (`2), someone with access light green (`^) */
            if (pPeer->user_id == world.owner) 
                pPeer->display_growid = std::format("`2{}``", pPeer->growid);
            else if (std::ranges::find(world.access, pPeer->user_id) != world.access.end()) 
                pPeer->display_growid = std::format("`^{}``", pPeer->growid);
        }

        pPeer->rest_pos = world.spawn;
        pPeer->world_entered = std::time(nullptr); // @note the World Timer counts from here
        pPeer->pos = world.spawn; // @note so the position from the previous world does not stay (reach distance is measured against it)
        /* Through a door to "WORLD:ID": on that door (the IDs compare without case, as the same world's do) */
        if (!door_id.empty())
        {
            bool arrived = false;
            for (const ::door &d : world.doors)
                if (!d.id.empty() && std::ranges::equal(d.id, door_id, [](char a, char b) { return std::toupper((u_char)a) == std::toupper((u_char)b); }))
                {
                    pPeer->pos = d.pos.by_32();
                    arrived = true;
                    break;
                }
            if (::pos marker{}; !arrived && path_marker_with_id(world, door_id, marker)) pPeer->pos = marker.by_32(); // @note a Path Marker with that ID (action/adventure.cpp)
        }

        /* A non-zero netID nobody in the world is using (see world.hpp netid_counter) */
        auto taken = [&](int id) {
            bool used = false;
            peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { if (static_cast<::peer*>(p.data)->netid == id) used = true; });
            return used;
        };
        do { if (++world.netid_counter <= 0) world.netid_counter = 1; } while (taken(world.netid_counter));
        pPeer->netid = world.netid_counter;
        peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&event, &pPeer, &world](ENetPeer& peer/*send to everyone in world*/) 
        {
            ::peer *pOthers = static_cast<::peer*>(peer.data); // @note everyone in world's peer.data
            
            if (pOthers->user_id != pPeer->user_id)
            {
                /* A /invis staff member is never spawned for players (both directions) */
                if (!hidden_from(*pOthers, *pPeer))
                {
                    on::Spawn(*event.peer, pOthers->netid, pOthers->user_id, pOthers->pos, pOthers->display_growid, country_state(*pOthers), pOthers->role, pOthers->role >= DEVELOPER, false, title_json(*pOthers), false); // @note an invisible avatar reaches only staff, drawn translucent by its clothing
                    on::SendClothingTo(*event.peer, peer);        // @note so the newcomer sees the others' clothing and state
                    on::CountryStateTo(*event.peer, *pOthers);    // @note ...and their title badges too
                }
                if (!hidden_from(*pPeer, *pOthers))
                    on::Spawn(peer, pPeer->netid, pPeer->user_id, pPeer->pos, pPeer->display_growid, country_state(*pPeer), pPeer->role, pPeer->role >= DEVELOPER, false, title_json(*pPeer), false);
                if (!pPeer->silent)
                    on::ConsoleMessage(&peer, std::format("`5<{} entered, `w{}`` others here>``", chat_name(*pPeer), visible_in_world(world.name, *pOthers)));
            }
            

            if (pOthers->user_id != pPeer->user_id && !pPeer->silent) // @note only /invis suppresses entry notices
            {
                send_varlist(&peer, {
                    "OnTalkBubble",
                    pPeer->netid,
                    std::format("`5<{} entered, `w{}`` others here>``", chat_name(*pPeer), visible_in_world(world.name, *pOthers)),
                    1u
                });
            }
        });
        /* smstate on the player's own avatar: the zoom-out and the unlimited reach - every staff member alike (moderators too) */
        on::Spawn(*event.peer, pPeer->netid, pPeer->user_id, pPeer->pos, pPeer->display_growid, country_state(*pPeer), pPeer->role, pPeer->role >= MODERATOR, true, title_json(*pPeer), pPeer->silent);
        show_villains(*event.peer, world); // @note a Crime Wave's villains (action/villains.cpp)
        show_ghosts(*event.peer, world);   // @note the world's ghosts and ghost jars (action/ghosts.cpp)
        show_npc_events(*event.peer, world); // @note an Ultra Pinata / Thanksgiving Turkeys on the loose (action/npc_events.cpp)
        show_role_skins(*event.peer, world.name); // @note role skins (action/setSkin.cpp)

        /* Trade Billboards are off: old Growtopia had none (the wrench button is gone too) */

        send_varlist(event.peer, {
            "OnSetPos", 
            CL_Vec2f{pPeer->pos.x, pPeer->pos.y} // @note the Main Door, or the door a "WORLD:ID" destination named
        }, pPeer->netid);

        /* What is switched on in the world (Growtopia): World NAME [NOPUNCH, IMMUNE, JAMMED, ANTIGRAVITY] entered */
        std::string situation{};
        for (const auto &[id, mark] : { std::pair<short, const char*>{1276, "`2NOPUNCH``"}, {1278, "`2IMMUNE``"}, {226, "`4JAMMED``"}, {4992, "`2ANTIGRAVITY``"} })
            if (world_toggled(world, id)) situation += (situation.empty() ? "" : ", ") + std::string{mark};
        on::ConsoleMessage(event.peer, 
            std::format(
                "World `w{}`` {}entered.  There are `w{}`` other people here, `w{}`` online.", 
                world.name, situation.empty() ? std::string{} : std::format("`0[``{}`0]`` ", situation),
                visible_in_world(world.name, *pPeer), visible_online(*pPeer)
            )
        );
        /* Growtopia: "[WORLD World Locked by OWNER]" after entering a locked world */
        if (world.owner != 0)
            on::ConsoleMessage(event.peer, std::format("`5[```w{}`` `$World Locked`` by {}`5]``", world.name, owner_label(world.owner)));
        /* The weather of a machine that is on (a newcomer used to see a clear sky); the default sky without ad boards otherwise */
        send_varlist(event.peer, { "OnSetCurrentWeather", growch_sky(world) >= 0 ? growch_sky(world) : sky_weather(active_weather(world)) }); // @note the Growch's world: him in the sky
        if (world.nuked != 0)
            on::ConsoleMessage(event.peer, std::format("`4This world is nuked``{}. Players can't enter it; `$/unnuke`` opens it again.",
                world.nuked_by.empty() ? std::string{} : std::format(" (by `w{}``)", world.nuked_by)));
        /* The world's Xenonite Crystal: which powers it grants or blocks */
        if (const std::string xeno_line = xeno::summary(world); !xeno_line.empty())
            on::ConsoleMessage(event.peer, xeno_line);
        ++world.visitors;
        on::SetClothing(*event.peer);
        on::CountryState(event);
        /* Social Butterfly / Social Monarch / Kevin Bacon: everyone in the world counts the newcomer */
        peers(world.name, PEER_SAME_WORLD, [](ENetPeer &p) { check_achievements(p); });
        game_entered(event, world); // @note a Game Generator game in progress: colours, Late Joins
        cctv_record(world, *pPeer, cctv_event::ENTER); // @note Security Camera (action/security_camera.cpp)
    }
    catch (const std::exception& exc)
    {
        /* The reason ("Sorry, spaces and special characters...", "Exit from what?"...) used to be dropped */
        if (exc.what() && *exc.what()) on::ConsoleMessage(event.peer, exc.what());
        send_varlist(event.peer, { "OnFailedToEnterWorld" });
        return;
    }
}
