#include "pch.hpp"
#include "tools/anticheat.hpp"

#include "dialog_return/__dialog_return.hpp"

#include "action/dialog_return.hpp"

void action::dialog_return(ENetEvent& event, const std::string& header) 
{
    ::hPipe hPipe{ header };
    if (hPipe["buttonClicked"] == "Cancel" && hPipe["dialog_name"] != "trade_confirm") {
        auto *p = static_cast<::peer*>(event.peer->data);
        p->recycle_pending = p->recycle_warning = p->donation_pending = 0;
        return;
    }

    // @note found at ./action/dialog_return/
    const std::string name = hPipe["dialog_name"];
    if (const auto it = dialog_return_pool.find(name); it != dialog_return_pool.end())
    {
        /* Only a dialog this client was shown, with its embedded tile/item/player data unchanged. */
        if (!anticheat::dialog_genuine(*event.peer, name, hPipe)) return;
        /*
          DUCT TAPE (Growtopia's mute) stops every other way of talking too:
          editing signs and doors, broadcasting, and writing on mailboxes,
          bulletin boards and donation boxes.
        */
        if (static_cast<::peer*>(event.peer->data)->taped() &&
            (name == "door_edit" || name == "sign_edit" || name == "megaphone" ||
             ((name == "mailbox_edit" || name == "bulletin_edit") && !hPipe["sign_text"].empty()) ||
             (name == "donation_confirm" && !hPipe["donate_comment"].empty()) ||
             (name == "mannequin" && !hPipe["text"].empty()) || name == "adventure_edit" || name == "gateway_edit" ||
             (name == "guild" && (!hPipe["guild_name"].empty() || !hPipe["guild_statement"].empty()))))
        {
            send_action(*event.peer, "log", "msg|`4Duct tape covers your mouth!`` You can't write anything until it comes off.");
            return;
        }
        it->second(std::ref(event), std::move(hPipe));
    }
}