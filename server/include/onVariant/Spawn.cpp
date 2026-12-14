#include "pch.hpp"

#include "Spawn.hpp"

void on::Spawn(ENetPeer &peer, signed netID, signed userID, ::pos posXY, std::string name, std::string country, bool mstate, bool smstate, bool local, const std::string &title_icon, bool invisible) 
{
    /*
      If the name already ends with "``" it is not appended again: the client detects the
      Legendary title from the name ending in " of Legend``", and an extra "``" broke that.
    */
    if (!name.ends_with("``")) name += "``";
    /*
      posXY is in PIXELS, like every position the client uses (movement,
      OnSetPos). It used to be divided by 32: a player already standing in the
      world was drawn at tile-numbers-as-pixels, up in the top-left corner,
      and only "appeared" for a newcomer once their next movement packet
      arrived - players were invisible while they stood still.
    */
    const ::pos at = (std::isfinite(posXY.x) && std::isfinite(posXY.y)) ? posXY : ::pos{0.0f, 0.0f};
    send_varlist(&peer, {
        "OnSpawn",
        std::format(
            "spawn|avatar\nnetID|{}\nuserID|{}\ncolrect|0|0|20|30\nposXY|{}|{}\nname|{}\n{}country|{}\ninvis|{}\nmstate|{}\nsmstate|{}\nonlineID|\n{}",
            netID, userID, (int)std::clamp(at.x, 0.0f, 99.0f * 32.0f), (int)std::clamp(at.y, 0.0f, 59.0f * 32.0f), name,
            title_icon.empty() ? std::string{} : std::format("titleIcon|{}\n", title_icon),
            country, to_char(invisible), to_char(mstate), to_char(smstate), (local) ? "type|local\n" : ""
        )
    }, -1, 0xffffffff);
}
