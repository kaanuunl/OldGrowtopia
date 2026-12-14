#include "pch.hpp"
#include "tools/anticheat.hpp"
#include "tools/create_dialog.hpp"
#include "drop.hpp"

void action::drop(ENetEvent& event, const std::string& header)
{
    const ::hPipe fields{header};
    const std::string itemID = fields["itemID"];
    
    const ::item &item = id_to_item(atoi(itemID.c_str()));
    
    if (item.cat & CAT_UNTRADEABLE) // @note flag: can come together with other bits too
    {
        send_varlist(event.peer, { "OnTextOverlay", "You can't drop that." });
        return;
    }
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    /* A switched-on Mini-Mod: nobody drops anything in this world (Growtopia) */
    if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
        w != worlds.end() && pPeer->role < MODERATOR && world_toggled(*w, 4758))
    {
        send_varlist(event.peer, { "OnTextOverlay", "A Mini-Mod is guarding this world - you can't drop anything here!" });
        return;
    }
    
    for (const ::slot &slot : pPeer->slots)
        if (slot.id == item.id) 
        {
            send_varlist(event.peer, { 
                "OnDialogRequest", 
                create_dialog()
                    .set_default_color("`o")
                    .add_label_with_icon("big", std::format("`wDrop {}``", item.raw_name), item.id)
                    .add_textbox("How many to drop?")
                    .add_text_input("count", "", slot.count, 5)
                    .embed_data("itemID", item.id)
                    .end_dialog("drop_item")
            });
            return;
        }
    anticheat::not_owned(*event.peer, item.id, "drop");
}