#include "pch.hpp"

#include "gateway_edit.hpp"

/*
  TEXT LIMITS (the client's own input lengths). The texts used to be stored as
  sent: a text packet carries up to 16 KB, so a world of such signs outgrew the
  world row (the save failed) and its map packet weighed megabytes for every
  visitor.
*/
namespace
{
    constexpr std::size_t SIGN_MAX = 128, DOOR_LABEL_MAX = 100, DOOR_TARGET_MAX = 49 /* WORLD:ID */, DOOR_ID_MAX = 24;
    std::string bounded(std::string text, std::size_t most)
    {
        std::erase_if(text, [](char c) { return (u_char)c < 0x20 && c != '\t'; }); // @note no control characters
        if (text.size() > most) text.resize(most);
        return text;
    }
}

void gateway_edit(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    const short tilex = atoi(hPipe["tilex"].c_str());
    const short tiley = atoi(hPipe["tiley"].c_str());

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    /*
      In a locked world only the owner/those with access; on an area lock's tile
      the rules of that lock (previously only the world was checked: in a world
      without a lock anyone could change the door/sign in someone else's area).
      The coordinate must be inside the world and the tile must be of the expected
      type.
    */
    if (!in_world(tilex, tiley) || !can_edit_tile(*world, *pPeer, tilex, tiley)) return;

    block &block = world->blocks[cord(tilex, tiley)];
    const u_char kind = id_to_item(block.fg).type;
    const std::string dialog = hPipe["dialog_name"];

    if (dialog == "sign_edit")
    {
        if (kind != type::SIGN) return;
        auto sign = std::ranges::find(world->signs, ::pos{tilex, tiley}, &::sign::pos);
        if (sign != world->signs.end())
        {
            sign->label = bounded(hPipe["sign_text"], SIGN_MAX);
        }
        else {
            world->signs.emplace_back(::sign(bounded(hPipe["sign_text"], SIGN_MAX), ::pos{tilex, tiley}));
        }
    }
    else if (dialog == "door_edit")
    {
        if (kind != type::DOOR && kind != type::PORTAL) return;
        auto door = std::ranges::find(world->doors, ::pos{tilex, tiley}, &::door::pos);
        if (door == world->doors.end())
            door = world->doors.emplace(world->doors.end(), "", "", "", ::pos{ tilex, tiley });
        door->label = bounded(hPipe["door_name"], DOOR_LABEL_MAX);
        door->dest = bounded(hPipe["door_target"], DOOR_TARGET_MAX);
        door->id = bounded(hPipe["door_id"], DOOR_ID_MAX);
        if (block.fg == PASSWORD_DOOR)
        {
            /* Its dialog has the password instead of "Is open to public": the password decides, the door stays public */
            std::string password = hPipe["door_password"].substr(0, DOOR_PASSWORD_MAX);
            while (!password.empty() && std::isspace((u_char)password.back())) password.pop_back();
            while (!password.empty() && std::isspace((u_char)password.front())) password.erase(password.begin());
            door->password = password;
            door->is_public = true;
        }
        /* "Is open to public" - if unchecked only those with access pass (Growtopia) */
        else door->is_public = atoi(hPipe["checkbox_locked"].c_str()) != 0;
    }
    else if (dialog == "gateway_edit")
    {
        if (kind != type::ENTRANCE) return;
        /*
          Entrance: ONLY the PUBLIC (0x80) flag. 0x10 used to be written for closed -
          on the client that flag means "sapling" and has nothing to do with the door.
          The client tells from the lock information who has no access to the door.
        */
        block.state[2] &= ~(S_PUBLIC | S_LOCKED);
        // atoi: an empty/corrupt value becomes 0 - stoi threw an exception and crashed the server
        if (atoi(hPipe["checkbox_public"].c_str())) block.state[2] |= S_PUBLIC;
    }

    world->save();
    send_tile_update(event, {
        .id = block.fg,
        .punch = { tilex, tiley }
    }, block, *world);
}
