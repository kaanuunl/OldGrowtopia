#include "pch.hpp"
#include <optional>
#include "action/join_request.hpp"
#include "action/quit_to_exit.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/adventure.hpp"
#include "doors.hpp"

void release_door_zoom(ENetEvent &event)
{
    const ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    send_varlist(event.peer, ::VariantList{ "OnZoomCamera", 10000.0f, 1000u });
    send_varlist(event.peer, ::VariantList{ "OnSetFreezeState", 0u }, pPeer->netid);
}

static bool same_id(const std::string &a, std::string_view b)
{
    return std::ranges::equal(a, b, [](char x, char y) { return std::toupper((u_char)x) == std::toupper((u_char)y); });
}

bool go_through_door(ENetEvent &event, ::world &world, const ::door *door)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    /*
      Destination format (Growtopia): "WORLD", "WORLD:ID" or ":ID" in the same
      world. The ID is the ID field of the door in the destination world.
    */
    const std::string dest = door ? door->dest : std::string{};
    const std::size_t colon = dest.find(':');
    std::string target_world = dest.substr(0, colon);
    const std::string target_id = (colon == std::string::npos) ? std::string{} : dest.substr(colon + 1);
    for (char &c : target_world) c = (char)std::toupper((u_char)c);

    if (!dest.empty() && (target_world.empty() || target_world == world.name))
    {
        /* To a door in the same world */
        if (!target_id.empty())
            for (const ::door &d : world.doors)
                if (!d.id.empty() && same_id(d.id, target_id))
                {
                    pPeer->pos = d.pos.by_32();
                    send_varlist(event.peer, ::VariantList{ "OnSetPos", CL_Vec2f{ pPeer->pos.x, pPeer->pos.y } }, pPeer->netid);
                    release_door_zoom(event);
                    return false;
                }
        /* A Path Marker with that ID (action/adventure.cpp) */
        if (::pos marker{}; path_marker_with_id(world, target_id, marker))
        {
            pPeer->pos = marker.by_32();
            send_varlist(event.peer, ::VariantList{ "OnSetPos", CL_Vec2f{ pPeer->pos.x, pPeer->pos.y } }, pPeer->netid);
            release_door_zoom(event);
            return false;
        }
    }
    else if (!target_world.empty() && target_world.size() <= 24 && alnum(target_world))
    {
        /*
          Decided BEFORE leaving: a door into a world the player may not enter
          (World Ban, nuke, level) keeps them where they are, with the reason.
        */
        if (const std::string why = world_entry_check(target_world, *pPeer); !why.empty())
        {
            on::ConsoleMessage(event.peer, why);
            release_door_zoom(event);
            return false;
        }
        action::quit_to_exit(event, "", true);
        action::join_request(event, "", target_world, target_id); // @note on the door with that ID, else the Main Door
        return true;
    }

    /* A door with no destination (or a destination not found): to the white door / the checkpoint */
    pPeer->pos = pPeer->rest_pos;
    send_varlist(event.peer, ::VariantList{ "OnSetPos", CL_Vec2f{ pPeer->rest_pos.x, pPeer->rest_pos.y } }, pPeer->netid);
    release_door_zoom(event);
    return false;
}

void ask_door_password(ENetEvent &event, const ::pos &at)
{
    release_door_zoom(event); // @note the dialog comes instead of the walk through
    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`w{}``|left|{}|\n"
        "add_textbox|The door requires a password.|left|\n"
        "add_text_input|password|Password||{}|\n"
        "embed_data|tilex|{}\n"
        "embed_data|tiley|{}\n"
        "end_dialog|password_reply|Cancel|OK|\n",
        id_to_item(PASSWORD_DOOR).raw_name, PASSWORD_DOOR, DOOR_PASSWORD_MAX, at.x, at.y) });
}

void password_door_reply(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (pPeer->recent_worlds.back().empty() || pPeer->netid == 0) return;
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || world->blocks[cord(x, y)].fg != PASSWORD_DOOR) return;
    auto door = std::ranges::find(world->doors, ::pos{ x, y }, &::door::pos);
    if (door == world->doors.end()) return;

    /* Still at the door (the answer must not carry them through it from afar) */
    if (std::abs(pPeer->pos.x - x * 32.0f) > 3 * 32.0f || std::abs(pPeer->pos.y - y * 32.0f) > 3 * 32.0f) return;

    /* The password, without the spaces around it and without case (a phone's keyboard capitalises the first letter) */
    std::string typed = hPipe["password"];
    while (!typed.empty() && std::isspace((u_char)typed.back())) typed.pop_back();
    while (!typed.empty() && std::isspace((u_char)typed.front())) typed.erase(typed.begin());
    if (!door->password.empty() && !same_id(door->password, typed))
    {
        send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "`4Wrong password!``", 0u, 1u });
        return;
    }
    send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "`2The door opens!``", 0u, 1u });
    go_through_door(event, *world, &*door);
}
