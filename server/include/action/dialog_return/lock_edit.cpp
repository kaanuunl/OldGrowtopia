#include "pch.hpp"
#include "tools/site_role.hpp"
#include "onVariant/NameChanged.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "tools/create_dialog.hpp"
#include "access_offer.hpp"
#include "world_settings.hpp"

#include "lock_edit.hpp"

/*
  WORLD LOCK SETTINGS.

  The old window had a bunch of buttons that did not work (music tempo, main
  world, world timer, category, world key) and the answer of the "add player"
  selection was never processed: the access list could not be filled in any
  way. The settings were not saved either. Now only the working ones:
    - build permission: add a player in the world, remove those in the list
    - public (anyone can break and place)
    - disable custom music blocks
    - minimum entry level (applied by join_request)
  All of them are written to the `world` row (world.cpp ~world).
*/

namespace
{
    /* GrowID from a user ID - to show the name in the access list. */
    std::string name_of(int uid)
    {
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
            const ::peer *other = static_cast<::peer*>(p.data);
            if (other->user_id == uid) return other->growid;
        }
        std::string out = std::format("#{}", uid);
        if (mysql_query(db, std::format("SELECT growid FROM peer WHERE uid = {} LIMIT 1", uid).c_str())) return out;
        if (MYSQL_RES *result = mysql_store_result(db))
        {
            if (MYSQL_ROW row = mysql_fetch_row(result); row && row[0]) out = row[0];
            mysql_free_result(result);
        }
        return out;
    }
}

void show_lock_edit(ENetEvent& event, ::world &world, const ::pos &at)
{
    const ::block &block = world.blocks[cord(at.x, at.y)];
    const ::item &lock = id_to_item(block.fg);
    const ::peer *viewer = static_cast<::peer*>(event.peer->data);

    /*
      The real server's window (a capture kept in upstream Gurotopia): the
      access list is a column of ticked names - untick and OK removes them -
      then "Add", the public/music settings, home, level, timer, category and
      key, in that order. Ours had "Remove" buttons, a "Give build access"
      picker and its own labels.
    */
    std::string rows{};
    for (int uid : world.access)
        if (uid != 0) rows += std::format("add_checkbox|checkbox_{}|{}|1\n", uid, name_of(uid));
    const bool full = std::ranges::find(world.access, 0) == world.access.end();
    const std::string d = std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`wEdit {}``|left|{}|\n"
        "add_popup_name|LockEdit|\n"
        "add_label|small|`wAccess list:``|left\n"
        "embed_data|tilex|{}\n"
        "embed_data|tiley|{}\n"
        "add_spacer|small|\n"
        "{}"
        "add_spacer|small|\n"
        "{}"
        "add_checkbox|checkbox_public|Allow anyone to Build and Break|{}\n"
        "add_checkbox|checkbox_disable_music|Disable Custom Music Blocks|{}\n"
        "add_text_input|tempo|Music BPM|{}|3|\n"
        "add_checkbox|checkbox_disable_music_render|Make Custom Music Blocks invisible|{}\n"
        "add_checkbox|checkbox_set_as_home_world|Set as Home World|{}|\n"
        "add_text_input|minimum_entry_level|World Level: |{}|3|\n"
        "add_smalltext|Set minimum world entry level.|\n"
        "add_button|sessionlength_dialog|`wSet World Timer``{}|noflags|0|0|\n"
        "add_button|changecat|`wCategory: {}``|noflags|0|0|\n"
        "{}"
        "{}"
        "end_dialog|lock_edit|Cancel|OK|\n",
        lock.raw_name, block.fg, (int)at.x, (int)at.y,
        rows.empty() ? std::string{"add_label|small|Currently, you're the only one with access.``|left\n"} : rows,
        full ? std::string{"add_label|small|`4(max players added)``|left\n"} : std::string{"add_player_picker|playerNetID|`wAdd``|\n"},
        world.is_public ? "1" : "0",
        (world.lock_state & DISABLE_MUSIC) ? "1" : "0",
        (int)world.bpm,
        (world.lock_state & DISABLE_MUSIC_RENDER) ? "1" : "0",
        viewer->home_world == world.name ? 1 : 0,
        (int)world.minimum_entry_level,
        world.timer == 0 ? std::string{} : std::format(" ({} min)", world.timer),
        WORLD_CATEGORIES[std::min<std::size_t>(world.category, WORLD_CATEGORIES.size() - 1)],
        block.fg == 9640 ? std::string{} : std::string{"add_button|getKey|Get World Key|noflags|0|0|\n"}, // @note not for My First World Lock
        /* The "Ye Royal Options" options of the Royal Lock */
        block.fg == ROYAL_LOCK_ID ? std::format(
            "add_spacer|small|\n"
            "add_label|small|`wYe Royal Options:``|left\n"
            "add_checkbox|checkbox_silence|SILENCE, Peasants!|{}\n"
            "add_smalltext|Players without access can't talk or use /me in this world.|left|\n"
            "add_checkbox|checkbox_rainbow|Rainbows For The King!|{}\n"
            "add_smalltext|Everyone with access leaves a rainbow trail. Peasant Radar shows you where everyone is.|left|\n",
            (world.lock_state & SILENCE) ? 1 : 0, (world.lock_state & RAINBOWS) ? 1 : 0) : std::string{}
    );
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void lock_edit(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    ::pos pos{};
    pos.x = atoi(hPipe["tilex"].c_str());
    pos.y = atoi(hPipe["tiley"].c_str());

    // Only the world's owner; the coordinate must be inside the world and really be a world lock
    if (!in_world(pos.x, pos.y) || !is_world_owner(*world, *pPeer)) return;
    ::block &block = world->blocks[cord(pos.x, pos.y)];
    if (id_to_item(block.fg).type != type::LOCK || is_tile_lock(block.fg)) return;

    const std::string clicked = hPipe["buttonClicked"];

    /*
      When access changes: the lock tile (access list -> keyhole) and the player's
      name colour (light green for access) go to everyone in the world immediately.
    */
    auto access_changed = [&](int uid) {
        world->save();
        send_tile_update(event, { .id = block.fg, .punch = pos }, block, *world);
        peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            ::peer *other = static_cast<::peer*>(p.data);
            if (other->user_id != uid) return;
            other->display_growid = display_name_in(*other, &*world);
            ENetEvent fake{ .peer = &p };
            on::NameChanged(fake);
        });
    };

    /* --- World category, World Timer, World Key (world_settings.cpp) --- */
    if (clicked == "changecat") return show_world_category(event, *world, pos);
    if (clicked == "sessionlength_dialog") return show_world_timer(event, *world, pos);
    if (clicked == "getKey") return give_world_key(event, *world, pos);

    /*
      --- Remove from access: names left unticked (Growtopia) ---

      The world reads "<name> was removed from a World Lock." and the removed
      player is told who did it; only the owner used to see "Build access
      removed."
    */
    {
        const std::string &lock_name = id_to_item(block.fg).raw_name;
        for (int &slot : world->access)
        {
            const int uid = slot;
            if (uid == 0 || hPipe[std::format("checkbox_{}", uid)] != "0") continue;
            slot = 0;
            const std::string line = std::format("`w{}```o was removed from a {}```o.", name_of(uid), lock_name);
            peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, line); });
            for (ENetPeer &p : std::span(host->peers, host->peerCount))
            {
                if (p.state != ENET_PEER_STATE_CONNECTED || !p.data || static_cast<::peer*>(p.data)->user_id != uid) continue;
                const ::peer *removed = static_cast<::peer*>(p.data);
                send_varlist(&p, { "OnTalkBubble", removed->netid,
                    std::format("{}`w has `4removed`w your access from a lock on world `w{}`w.", pPeer->display_growid, world->name), 0u, 1u });
                send_varlist(&p, { "OnPlayPositioned", "audio/dialog_cancel.wav" }, removed->netid);
            }
            access_changed(uid);
        }
    }

    /*
      --- Add player (a player in the world is selected) ---

      Growtopia: access is OFFERED, the player accepts from their own wrench menu
      (see access_offer.cpp). It used to be given the moment it was selected.
      The other settings of the window come in the same answer too; they are
      processed below.
    */
    if (const std::string picked = hPipe["playerNetID"]; !picked.empty())
    {
        const int netid = atoi(picked.c_str());
        ENetPeer *target = nullptr;
        peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            if (static_cast<::peer*>(p.data)->netid == netid) target = &p;
        });
        if (!target)
            send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "Oops, it looks like that player has already left the world.", 0u, 1u });
        else offer_lock_access(event, *target, *world, pos);
    }

    const bool was_public = world->is_public;
    world->is_public = atoi(hPipe["checkbox_public"].c_str());
    if (atoi(hPipe["checkbox_disable_music"].c_str()) != 0)
        world->lock_state |= DISABLE_MUSIC;
    else world->lock_state &= ~DISABLE_MUSIC;
    if (atoi(hPipe["checkbox_disable_music_render"].c_str()) != 0)
        world->lock_state |= DISABLE_MUSIC_RENDER;
    else world->lock_state &= ~DISABLE_MUSIC_RENDER;
    if (const std::string tempo = hPipe["tempo"]; !tempo.empty())
    {
        const int bpm = atoi(tempo.c_str());
        if (bpm < 20 || bpm > 200)
            send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "`wThe Music BPM must be between 20 and 200.``", 0u, 1u });
        else world->bpm = (u_char)bpm;
    }
    world->minimum_entry_level = (u_char)std::clamp(atoi(hPipe["minimum_entry_level"].c_str()), 1, 125);
    /* Home World (also /sethome) */
    {
        const std::string home = hPipe["checkbox_set_as_home_world"].empty() ? hPipe["checkbox_home"] : hPipe["checkbox_set_as_home_world"];
        if (home == "1") pPeer->home_world = world->name;
        else if (!home.empty() && pPeer->home_world == world->name) pPeer->home_world.clear();
    }
    if (block.fg == ROYAL_LOCK_ID)
    {
        const bool silence = atoi(hPipe["checkbox_silence"].c_str()) != 0;
        const bool rainbow = atoi(hPipe["checkbox_rainbow"].c_str()) != 0;
        if (silence != bool(world->lock_state & SILENCE))
        {
            const std::string msg = silence ? "`5[`wThe King has silenced the peasants!`5]``" : "`5[`wThe peasants may speak again.`5]``";
            peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, msg); });
        }
        world->lock_state = (u_char)((world->lock_state & ~(SILENCE | RAINBOWS)) | (silence ? SILENCE : 0) | (rainbow ? RAINBOWS : 0));
    }

    if (world->is_public) 
         block.state[2] |= S_PUBLIC;
    else block.state[2] &= ~S_PUBLIC;
    /* Only when it really changed - it used to be written on every OK */
    if (was_public != world->is_public)
        on::ConsoleMessage(event.peer, std::format("`2{}`` has set the `$World Lock`` to {}``", pPeer->growid, (block.state[2] & S_PUBLIC) ? "`$PUBLIC" : "`4PRIVATE"));

    world->save();
    send_tile_update(event, {
        .id = block.fg,
        .punch = pos
    }, block, *world);
}


void show_world_lock_access(ENetEvent& event, ::world &world, const ::pos &at)
{
    const ::block &block = world.blocks[cord(at.x, at.y)];
    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`wEdit {}``|left|{}|\n"
        "embed_data|tilex|{}\n"
        "embed_data|tiley|{}\n"
        "add_label|small|This lock is owned by `w{}``, but I have access on it.|left\n"
        "end_dialog|revoke_world_access|Cancel|Remove My Access|\n",
        id_to_item(block.fg).raw_name, block.fg, (int)at.x, (int)at.y, name_of(world.owner)) });
}

void revoke_world_access(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    ::block &block = world->blocks[cord(x, y)];
    if (id_to_item(block.fg).type != type::LOCK || is_tile_lock(block.fg)) return;
    if (std::ranges::find(world->access, pPeer->user_id) == world->access.end()) return;

    for (int &slot : world->access) if (slot == pPeer->user_id) slot = 0;
    const std::string msg = std::format("`w{}`` removed their access from a {}.", pPeer->growid, id_to_item(block.fg).raw_name);
    peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, msg); });
    send_tile_update(event, { .id = block.fg, .punch = ::pos{x, y} }, block, *world);
    pPeer->display_growid = display_name_in(*pPeer, &*world);
    on::NameChanged(event);
    world->save();
}
