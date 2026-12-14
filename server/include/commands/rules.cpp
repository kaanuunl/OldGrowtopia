#include "pch.hpp"
#include "tools/create_dialog.hpp"

#include "rules.hpp"

/*
  /rules - the ban announcement ("... (/rules to see the rules!)") points
  here, as in Growtopia.
*/
void rules(ENetEvent& event, const std::string_view text)
{
    send_varlist(event.peer, {
        "OnDialogRequest",
        create_dialog()
            .set_default_color("`o")
            .add_label_with_icon("big", "`wOldGrowtopia Rules``", 242)
            .add_spacer("small")
            .add_textbox("`41.`` No cheats, hacks, bots, macros or modified clients. The anti-cheat bans them automatically.")
            .add_textbox("`42.`` No item duplication or abusing bugs. Report bugs to staff instead - never use them.")
            .add_textbox("`43.`` No scamming: no fake trades, drop games or \"trust tests\".")
            .add_textbox("`44.`` Be respectful: no harassment, hate speech, threats or spam.")
            .add_textbox("`45.`` Never share your account. Staff will never ask for your password.")
            .add_textbox("`46.`` Don't pretend to be staff, and don't sell accounts or items for real money outside the official store.")
            .add_spacer("small")
            .add_textbox("Breaking the rules can get your account banned, up to permanently.")
            .add_quick_exit()
            .end_dialog("rules_info", "Close", "")
    });
}
