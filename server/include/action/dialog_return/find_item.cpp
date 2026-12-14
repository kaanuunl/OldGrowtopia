#include "pch.hpp"
#include "tools/security.hpp"
#include "tools/create_dialog.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "onVariant/SetClothing.hpp"

#include "commands/__command.hpp"
#include "commands/find.hpp"
#include "find_item.hpp"
#include <charconv>

namespace
{
    /*
      The dialog answer can be sent DIRECTLY without typing `/find`; if the
      permission were checked only in the command, a hand-crafted packet could
      produce items.
    */
    bool staff_only(ENetEvent &event, const char *what)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        if (can_use_command((::role)pPeer->role, "find")) return true;
        security_violation(*event.peer, "FORGED_STAFF_ITEM_GRANT", std::format("An ordinary client submitted the staff-only {}.", what), true);
        return false;
    }

    bool valid_item(int item_id) { return item_id > 0 && item_id <= std::numeric_limits<short>::max() && id_to_item(item_id).id == item_id; }
}

/* What the /find window was searching for: the search box, or the search the results came from */
static std::string search_of(const ::hPipe &hPipe)
{
    std::string s = hPipe["n"];
    if (s.empty()) s = hPipe["search"];
    std::erase_if(s, [](char c) { return c == '|' || c == '\n' || c == '\r'; });
    if (s.size() > 40) s.resize(40);
    return s;
}

/* /find: an item was picked from the list - ask how many */
void find_item(ENetEvent& event, const ::hPipe &hPipe)
{
    if (!staff_only(event, "item creation dialog")) return;
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    /* The window's Search button (or Enter in the search box): search again with what was typed */
    const auto button = readch(hPipe["buttonClicked"], '_');
    if (button.size() < 2 || button[0] != "searchableItemListButton") return show_find(event, hPipe["n"]);
    const std::string id = button[1];
    const int item_id = atoi(id.c_str());
    if (id.empty() || !valid_item(item_id)) return;

    const ::item &item = id_to_item(item_id);
    auto have = std::ranges::find(pPeer->slots, (short)item_id, &::slot::id);
    ::create_dialog d{};
    d.set_default_color("`o")
        .add_label_with_icon("big", std::format("`w{}``", item.raw_name), item_id)
        .add_textbox(std::format("How many do you want? (1-200, you have {})", have != pPeer->slots.end() ? std::max<int>(0, have->count) : 0))
        .add_text_input("count", "Amount:", "1", 3)
        .embed_data("itemID", item_id)
        .embed_data("search", search_of(hPipe));
    send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("find_amount", "Cancel", "Get") });
}

/* /find: the amount was chosen */
void find_amount(ENetEvent& event, const ::hPipe &hPipe)
{
    if (!staff_only(event, "item amount dialog")) return;
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    const int item_id = atoi(hPipe["itemID"].c_str());
    if (!valid_item(item_id)) return;
    const std::string amount = hPipe["count"];
    int count{};
    const auto [end, error] = std::from_chars(amount.data(), amount.data() + amount.size(), count);
    if (error != std::errc{} || end != amount.data() + amount.size() || count < 1 || count > 200)
        return on::ConsoleMessage(event.peer, "`4Enter a whole amount from 1 to 200.``");

    const int added = count - (int)modify_item_inventory(event, ::slot((short)item_id, (short)count));
    const ::item &item = id_to_item(item_id);
    if (added <= 0) return backpack_full(event, (short)item_id);
    pPeer->persist();
    on::ConsoleMessage(event.peer, std::format("`2Added {} {} to your backpack.``", added, item.raw_name));
    if (added < count) backpack_full(event, (short)item_id, std::format("Only {} of {} fitted.", added, count));
    security_record(*event.peer, "STAFF_ITEM_GRANT", std::format("item={} amount={}", item_id, added), true);
    show_find_home(event); // @note the first window again, like a new /find
}
