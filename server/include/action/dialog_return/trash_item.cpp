#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "onVariant/SetClothing.hpp"
#include "tools/create_dialog.hpp"
#include "tools/random.hpp"
#include "database/shouhin.hpp"

#include "achievements.hpp"
#include "trash_item.hpp"

int recycle_value(short id)
{
    /*
      Special values (Growtopia wiki): Diamond Lock and Blue Gem Lock have been 0
      gems since the 2026 Anniversary week; Mini Growtopian 4000, The One Ring
      2000.
    */
    switch (id)
    {
        case 1796: case 7188: return 0;   // Diamond Lock, Blue Gem Lock
        case 1400: return 4000;           // Mini Growtopian
        case 1904: return 2000;           // The One Ring
    }

    /* An item sold for gems in the store: 10% of the price of one unit (World Lock 2000 -> 200) */
    int unit = 0;
    for (const auto &[tab, product] : shouhin_tachi)
    {
        if (product.currency != ::currency::GEMS || product.cost <= 0 || product.items.size() != 1 || !product.picks.empty()) continue; // @note Growtoken and voucher items, packs
        const auto &[item, amount] = product.items.front();
        if (item != id || amount <= 0) continue;
        const int each = product.cost / amount;
        if (unit == 0 || each < unit) unit = each;
    }
    if (unit > 0) return unit / 10;

    const ::item &it = id_to_item(id);
    if (it.rarity <= 0 || it.rarity >= 999) return 0; // @note an item with no rarity
    return -1;
}

int recycle_gems(short id, int count)
{
    const int fixed = recycle_value(id);
    if (fixed >= 0) return fixed * count;

    /* Like breaking a block: 50/50 for a farmable item (max gems > 1), a 1 in 5 chance for the others */
    const int most = rarity_to_gems(id_to_item(id).rarity);
    int gems = 0;
    for (int i = 0; i < count; ++i)
        if (!RandomRange(0, (most > 1) ? 1 : 4)) gems += RandomRange(1, most);
    return gems;
}

/*
  TRASH and RECYCLE (wiki "Trash", "Supporter"): the Trash tool only destroys
  ("There are no other gains from trashing items"); Supporters have the
  Recycle Tool instead, which gives gems for what it destroys. Supporter here:
  supporter_tier() - Supporter or Super Supporter (OldToken top-ups, the
  subscription, the Royal Grow Pass, staff).
*/
static bool recycles(const ::peer &p) { return supporter_tier(p) >= SUPPORTER; }

void show_recycle(ENetEvent& event, short id)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto slot = std::ranges::find(pPeer->slots, id, &::slot::id);
    if (slot == pPeer->slots.end() || slot->count <= 0) return;
    const ::item &item = id_to_item(id);

    if (item.type == type::FIST || item.type == type::WRENCH) return;
    pPeer->recycle_pending = id;
    const bool recycle = recycles(*pPeer);
    const int value = recycle_value(id);
    const std::string worth = !recycle ? std::string{"Trashing gives no gems. `5Supporters`` recycle items for gems instead."}
                            : (value > 0) ? std::format("Recycles for `w{}`` gems each.", value)
                            : (value < 0) ? std::format("Recycles for up to `w{}`` gems each, based on rarity.", rarity_to_gems(item.rarity))
                            : std::string{"`4Recycling this gives no gems.``"};
    send_varlist(event.peer, {
        "OnDialogRequest",
        create_dialog()
            .set_default_color("`o")
            .add_label_with_icon("big", std::format("`4{}`` `w{}``", recycle ? "Recycle" : "Trash", item.raw_name), item.id)
            .add_textbox(std::format("How many to `4destroy``? (you have {})", slot->count))
            .add_smalltext(worth)
            .add_text_input("count", "", 0, 5)
            .embed_data("itemID", item.id)
            .end_dialog("trash_item", "Cancel", "OK")
    });
}

void recycle_confirm(ENetEvent& event, const ::hPipe &hPipe)
{
    auto *p = static_cast<::peer*>(event.peer->data);
    const short id = (short)atoi(hPipe["itemID"].c_str());
    if (id <= 0 || p->recycle_warning != id) return;
    p->recycle_warning = 0;
    if (hPipe["buttonClicked"] == "Cancel") return;
    show_recycle(event, id);
}

void trash_item(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    const short itemID = atoi(hPipe["itemID"].c_str());
    if (itemID <= 0 || pPeer->recycle_pending != itemID) return;
    pPeer->recycle_pending = 0;
    if (hPipe["buttonClicked"] == "Cancel") return;
    int count = atoi(hPipe["count"].c_str());

    const ::item &item = id_to_item(itemID);

    // Only an item in the backpack, at most as many as owned; the fist/wrench cannot be deleted
    auto slot = std::ranges::find(pPeer->slots, itemID, &::slot::id);
    if (slot == pPeer->slots.end() || slot->count <= 0) return;
    if (item.type == type::FIST || item.type == type::WRENCH) return;
    count = std::clamp<int>(count, 0, slot->count);
    if (count == 0) return;
    /* An item offered in a trade cannot be destroyed before the trade ends (ownership is re-checked at the swap, but the window should stay consistent) */
    if (pPeer->trade_with != 0 && std::ranges::find(pPeer->trade_offer, itemID, &::slot::id) != pPeer->trade_offer.end())
    {
        send_varlist(event.peer, { "OnTextOverlay", "You can't recycle an item you're offering in a trade!" });
        return;
    }

    const bool worn = item.cloth_type != clothing::NONE && pPeer->clothing[item.cloth_type] == itemID;
    const bool recycle = recycles(*pPeer);
    const int gems = recycle ? recycle_gems(itemID, count) : 0; // @note only the Recycle Tool (Supporters) gives gems
    if (gems > std::numeric_limits<int>::max() - pPeer->gems) {
        send_varlist(event.peer, {"OnTextOverlay", "You cannot hold any more gems."});
        return;
    }
    const auto before_slots = pPeer->slots;
    const auto before_clothing = pPeer->clothing;
    const int before_gems = pPeer->gems;
    pPeer->emplace(::slot(itemID, (short)-count));
    pPeer->gems += gems;
    bool saved = false;
    { db_transaction tx; if (tx) { pPeer->persist(); saved = tx.commit(); } }
    if (!saved) {
        pPeer->slots = before_slots; pPeer->clothing = before_clothing; pPeer->gems = before_gems;
        send_varlist(event.peer, {"OnTextOverlay", "Recycling could not be saved. Your items have been kept."});
        return;
    }
    send_inventory_state(event);
    bump_stat(*event.peer, stat::TRASHED, count); // @note Trashman, Givin' A Hoot...
    if (worn && pPeer->clothing[item.cloth_type] != itemID) { pPeer->update_effects(); on::SetClothing(*event.peer); } // @note the last unit was being worn: it was taken off
    if (gems > 0)
    {
        on::SetBux(event);
    }
    on::ConsoleMessage(event.peer, recycle ? std::format("{} `w{}`` recycled, `w{}`` gems earned.", count, item.raw_name, gems)
                                           : std::format("{} `w{}`` trashed.", count, item.raw_name));
    send_varlist(event.peer, { "OnPlayPositioned", "audio/trash.wav" }, pPeer->netid);
}
