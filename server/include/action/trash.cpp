#include "pch.hpp"
#include "tools/anticheat.hpp"
#include "tools/create_dialog.hpp"
#include "action/dialog_return/trash_item.hpp"
#include "trash.hpp"

/*
  RECYCLE (Recycle Tool).

  In Growtopia the trash can in the backpack is "Recycle": the item is destroyed
  and gems are given in return - for an item that can be bought in the store 10%
  of its price (World Lock 200 gems), for the others random by rarity (like
  breaking a block). For an untradeable item a warning comes first. The amount
  is computed by `recycle_value` (trash_item.cpp).
*/
void action::trash(ENetEvent& event, const std::string& header)
{
    ::hPipe hPipe{ header };
    const short id = (short)atoi(hPipe["itemID"].c_str());
    const ::item &item = id_to_item(id);
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    pPeer->recycle_pending = pPeer->recycle_warning = 0;
    if (item.type == type::FIST || item.type == type::WRENCH)
    {
        send_varlist(event.peer, { "OnTextOverlay", "You'd be sorry if you lost that!" });
        return;
    }
    auto slot = std::ranges::find(pPeer->slots, id, &::slot::id);
    if (id <= 0 || slot == pPeer->slots.end() || slot->count <= 0) return anticheat::not_owned(*event.peer, id, "recycle");

    if ((item.cat & CAT_UNTRADEABLE) && id != 1424) // @note a World Key is just thrown away
    {
        pPeer->recycle_warning = id;
        send_varlist(event.peer, {
            "OnDialogRequest",
            create_dialog()
                .set_default_color("`o")
                .add_label_with_icon("big", "`4Warning!``", item.id)
                .add_textbox(std::format("`w{}`` is `4UNTRADEABLE``. Once recycled it's gone for good - you can never trade for another one.", item.raw_name))
                .add_textbox("Are you sure you want to recycle it?")
                .embed_data("itemID", item.id)
                .end_dialog("recycle_confirm", "Cancel", "Continue")
        });
        return;
    }
    show_recycle(event, id);
}
