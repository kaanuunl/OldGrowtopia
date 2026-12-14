#include "pch.hpp"
#include "tools/anticheat.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"
#include "vending.hpp"

#include "boards.hpp"

/*
  MAILBOX, BULLETIN BOARD, DONATION BOX - as in Growtopia.

  These items could be placed but nothing happened when they were opened with
  the wrench.

    Mailbox (Mailbox, Blue Mailbox...): a visitor writes a letter with the
      wrench; the world owner / those with access read the letters (with the
      sender's name) and empty the box. Whoever punches it sees how many
      letters there are.
    Bulletin board (Bulletin Board, Guestbook...): everyone reads the messages;
      those with access change the "anyone can write" and "hide names" settings,
      delete messages and clear the board. When full, the oldest message goes.
    Donation box (Donation Box...): a visitor leaves an item of rarity 2+ with a
      note; those with access pick the donations and take them. A full box
      cannot be broken.

  At most 20 entries each (BOARD_LIMIT). Characters that would break the window
  ("|", end of line) are stripped from the texts.
*/

namespace
{
    constexpr short LETTER_ICON = 660; // @note Growtopia's letter icon (Letter)

    /* Permission to read/take: everyone in a world without a lock; in a locked one the owner, the access list, staff (a public world is not enough). */
    bool board_access(::world &world, const ::peer &p, const ::pos &at)
    {
        if (p.role >= MODERATOR || world.owner == p.user_id) return true;
        if (const auto *area = area_lock_at(world, (int)at.x, (int)at.y))
            return area->owner == p.user_id || std::ranges::find(area->access, p.user_id) != area->access.end();
        return !world.owner || has_world_access(world, p);
    }

    std::string clean_text(std::string text, std::size_t max)
    {
        std::erase_if(text, [](char c) { return c == '|' || (unsigned char)c < 0x20; });
        while (!text.empty() && text.front() == ' ') text.erase(text.begin());
        while (!text.empty() && text.back() == ' ') text.pop_back();
        if (text.size() > max) text.resize(max);
        return text;
    }

    void bubble(ENetEvent &event, const std::string &text)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, text, 0u, 1u });
    }

    /* The tile in the window's answer: must be inside the world and of the expected type. */
    ::world *board_world(ENetEvent &event, const ::hPipe &hPipe, ::pos &at, u_char want)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
        if (world == worlds.end()) return nullptr;
        const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
        if (!in_world(x, y)) return nullptr;
        if (id_to_item(world->blocks[cord(x, y)].fg).type != want) return nullptr;
        at = ::pos{x, y};
        return &*world;
    }

    std::string header(const ::world &world, const ::pos &at)
    {
        const ::block &b = world.blocks[cord(at.x, at.y)];
        return std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`w{}``|left|{}|\n"
            "embed_data|tilex|{}\n"
            "embed_data|tiley|{}\n",
            id_to_item(b.fg).raw_name, b.fg, (int)at.x, (int)at.y);
    }
}

::board &board_at(::world &world, const ::pos &at)
{
    auto it = std::ranges::find(world.boards, at, &::board::pos);
    if (it != world.boards.end()) return *it;
    return world.boards.emplace_back(::board{ .pos = at });
}

std::size_t board_count(const ::world &world, const ::pos &at)
{
    auto it = std::ranges::find(world.boards, at, &::board::pos);
    return it != world.boards.end() ? it->entries.size() : 0;
}

/* -------------------------------- MAILBOX --------------------------------- */

void show_mailbox(ENetEvent& event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const ::board &box = board_at(world, at);
    std::string d = header(world, at);

    if (board_access(world, *pPeer, at))
    {
        d += box.entries.empty()
            ? std::string{"add_textbox|Your mailbox is empty.|left|\n"}
            : std::format("add_textbox|You have `w{}`` letter(s):|left|\n", box.entries.size());
        for (const ::board_entry &e : box.entries)
            d += std::format("add_label_with_icon|small|`w{}``: `o{}``|left|{}|\n", e.name, e.text, LETTER_ICON);
        d += "add_spacer|small|\n";
        if (!box.entries.empty()) d += "add_button|mailbox_empty|`4Empty Mailbox``|noflags|0|0|\n";
        d += "end_dialog|mailbox_edit|Close||\n";
    }
    else if (box.entries.size() >= BOARD_LIMIT)
        d += "add_textbox|`4This mailbox is full!`` Try again after the owner empties it.|left|\n"
             "end_dialog|mailbox_edit|Close||\n";
    else
        d += "add_textbox|Want to leave a message for the owner?|left|\n"
             "add_text_input|sign_text|||50|\n"
             "end_dialog|mailbox_edit|Cancel|Send Letter|\n";
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void mailbox_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::pos at{};
    ::world *world = board_world(event, hPipe, at, type::MAILBOX);
    if (!world) return;
    ::board &box = board_at(*world, at);

    if (hPipe["buttonClicked"] == "mailbox_empty")
    {
        if (!board_access(*world, *pPeer, at)) return;
        box.entries.clear();
        return bubble(event, "`wYou emptied the mailbox.``");
    }
    if (board_access(*world, *pPeer, at)) return; // @note the owner does not write a letter to themselves

    const std::string text = clean_text(hPipe["sign_text"], 100);
    if (text.empty()) return;
    if (pPeer->is_muted()) return bubble(event, "`4You are muted.`` You can't send letters.");
    if (box.entries.size() >= BOARD_LIMIT) return bubble(event, "`4This mailbox is full!``");

    box.entries.push_back({ .uid = pPeer->user_id, .name = pPeer->growid, .text = text, .time = (u_int)std::time(nullptr) });
    bubble(event, "`2Your letter was delivered!``");
    peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        send_varlist(&p, { "OnPlayPositioned", "audio/page_turn.wav" }, pPeer->netid);
    });
}

/* ---------------------------- BULLETIN BOARD ----------------------------- */

void show_bulletin(ENetEvent& event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const ::board &board = board_at(world, at);
    const bool access = board_access(world, *pPeer, at);
    std::string d = header(world, at);

    if (board.entries.empty()) d += "add_textbox|The board is empty.|left|\n";
    for (std::size_t i = 0; i < board.entries.size(); ++i)
    {
        const ::board_entry &e = board.entries[i];
        const std::string who = (board.flags & BOARD_HIDE_NAMES) ? std::string{} : std::format("`w{}``: ", e.name);
        d += std::format("add_label_with_icon|small|{}`o{}``|left|{}|\n", who, e.text, LETTER_ICON);
        if (access) d += std::format("add_button|remove_{}_{}|`4Remove`` message from `w{}``|noflags|0|0|\n", e.time, e.uid, e.name);
    }
    d += "add_spacer|small|\n";
    if (access || (board.flags & BOARD_PUBLIC))
        d += "add_textbox|Add a message:|left|\n"
             "add_text_input|sign_text|||50|\n";
    if (access)
    {
        d += std::format(
            "add_spacer|small|\n"
            "add_checkbox|checkbox_public|Public can add messages|{}\n"
            "add_checkbox|checkbox_hidenames|Hide names|{}\n",
            (board.flags & BOARD_PUBLIC) ? 1 : 0, (board.flags & BOARD_HIDE_NAMES) ? 1 : 0);
        if (!board.entries.empty()) d += "add_button|bulletin_clear|`4Clear Board``|noflags|0|0|\n";
    }
    d += "end_dialog|bulletin_edit|Cancel|OK|\n";
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void bulletin_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::pos at{};
    ::world *world = board_world(event, hPipe, at, type::BULLETIN);
    if (!world) return;
    ::board &board = board_at(*world, at);
    const bool access = board_access(*world, *pPeer, at);
    const std::string clicked = hPipe["buttonClicked"];

    if (access)
    {
        if (clicked == "bulletin_clear")
        {
            board.entries.clear();
            return bubble(event, "`wYou cleared the board.``");
        }
        if (clicked.starts_with("remove_"))
        {
            /* The button is tied to the message itself (time + author): the right message is deleted even if a new message arrives while the window is open */
            const std::string key = clicked.substr(7);
            std::erase_if(board.entries, [&](const ::board_entry &e) { return std::format("{}_{}", e.time, e.uid) == key; });
            return show_bulletin(event, *world, at);
        }
        u_char flags = 0;
        if (atoi(hPipe["checkbox_public"].c_str()) != 0) flags |= BOARD_PUBLIC;
        if (atoi(hPipe["checkbox_hidenames"].c_str()) != 0) flags |= BOARD_HIDE_NAMES;
        board.flags = flags;
    }

    const std::string text = clean_text(hPipe["sign_text"], 100);
    if (text.empty()) return;
    if (!access && !(board.flags & BOARD_PUBLIC)) return bubble(event, "`4Only players with access can post here.``");
    if (pPeer->is_muted()) return bubble(event, "`4You are muted.`` You can't post messages.");
    if (board.entries.size() >= BOARD_LIMIT) board.entries.erase(board.entries.begin()); // @note when full, the oldest goes
    board.entries.push_back({ .uid = pPeer->user_id, .name = pPeer->growid, .text = text, .time = (u_int)std::time(nullptr) });
    bubble(event, "`2Message posted!``");
}

/* ------------------------------ DONATION BOX ------------------------------ */

/*
  As in Growtopia: EVERYONE (the owner included) puts an item of rarity 2+ into
  the box with "Give Gift", with an optional note, and it is announced to the
  world; the owner / those with access pick the gifts one by one or take all of
  them. Previously the owner and those with access could not put gifts in, and
  there was no announcement when one was put in.
*/
void show_donation(ENetEvent& event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const ::board &box = board_at(world, at);
    std::string d = header(world, at);

    if (board_access(world, *pPeer, at))
    {
        if (box.entries.empty()) d += "add_textbox|`$The box is empty.``|left|\n";
        else d += std::format("add_textbox|You have `w{}`` gift{} in the box:|left|\n", box.entries.size(), box.entries.size() == 1 ? "" : "s");
        for (const ::board_entry &e : box.entries)
            d += std::format("add_checkbox|take_{}_{}|`w{} {}`` from `w{}``{}|0\n", e.time, e.uid,
                e.count, id_to_item(e.item).raw_name, e.name, e.text.empty() ? "" : std::format(" - \"{}\"", e.text));
        if (!box.entries.empty())
            d += "add_button|donation_take|`wRetrieve Selected``|noflags|0|0|\n"
                 "add_button|donation_takeall|`wRetrieve All``|noflags|0|0|\n";
    }
    else d += std::format("add_textbox|`$You see a donation box with `w{}`` gift{} in it.``|left|\n", box.entries.size(), box.entries.size() == 1 ? "" : "s");

    d += "add_spacer|small|\n";
    if (box.entries.size() >= BOARD_LIMIT) d += "add_textbox|`4The box is full!``|left|\n";
    else d += "add_item_picker|donate_item|`wGive Gift`` (Min rarity: `52``)|Choose an item to put in the box!|\n";
    d += "end_dialog|donation_edit|Close||\n";
    send_varlist(event.peer, { "OnDialogRequest", d });
}

namespace
{
    /* Whether it can be given as a gift; if not, why */
    std::string gift_problem(const ::peer &p, short id)
    {
        const ::item &item = id_to_item(id);
        if (inventory_count(p, id) <= 0) return "`4You don't have that item.``";
        if ((item.cat & CAT_UNTRADEABLE) || item.type == type::FIST || item.type == type::WRENCH || id == MAGPLANT_REMOTE_ID)
            return "`4You can't give that away!``";
        if (item.type == type::FISH) return "You can't put a live fish in the box! That would be mean.";
        if (item.rarity < 2) return "This box only accepts items rarity 2+ or greater";
        if (p.trade_with != 0 && std::ranges::find(p.trade_offer, id, &::slot::id) != p.trade_offer.end())
            return "`4You're offering that in a trade!``";
        return {};
    }
}

void donation_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::pos at{};
    ::world *world = board_world(event, hPipe, at, type::DONATION_BOX);
    if (!world) return;
    ::board &box = board_at(*world, at);
    const std::string clicked = hPipe["buttonClicked"];

    /* Owner / someone with access: take the gifts */
    if (clicked == "donation_take" || clicked == "donation_takeall")
    {
        if (!board_access(*world, *pPeer, at)) return;
        const auto before_slots = pPeer->slots;
        const auto before_entries = box.entries;
        ::block &block = world->blocks[cord(at.x, at.y)];
        const u_char before_flags = block.state[2];
        int taken = 0, left = 0;
        std::vector<::board_entry> keep{};
        for (::board_entry &e : box.entries)
        {
            const bool wanted = clicked == "donation_takeall" || atoi(hPipe[std::format("take_{}_{}", e.time, e.uid)].c_str()) != 0;
            if (wanted && inventory_room(*pPeer, e.item) >= e.count)
            {
                pPeer->emplace(::slot(e.item, e.count));
                ++taken;
            }
            else
            {
                if (wanted) ++left;
                keep.push_back(std::move(e));
            }
        }
        box.entries = std::move(keep);
        block.state[2] = box.entries.empty() ? block.state[2] & ~S_TOGGLE : block.state[2] | S_TOGGLE;
        bool saved = false;
        { db_transaction tx; if (tx) { pPeer->persist(); world->save(); saved = tx.commit(); } }
        if (!saved) {
            pPeer->slots = before_slots; box.entries = before_entries; block.state[2] = before_flags;
            return bubble(event, "The gifts could not be saved. Please try again.");
        }
        send_inventory_state(event);
        send_tile_update(event, ::gamePacket{.id = block.fg, .punch = at}, block, *world);
        if (taken > 0) bubble(event, std::format("`wYou took `2{}`` gift{} out of the box.``", taken, taken == 1 ? "" : "s"));
        if (left > 0) backpack_full(event, 0, "Some gifts didn't fit and stay in the box.");
        if (taken == 0 && left == 0) bubble(event, "`wSelect the gifts you want to take first.``");
        return;
    }

    /* "Give Gift": item chosen -> count and note */
    const short id = (short)atoi(hPipe["donate_item"].c_str());
    if (id <= 0) return;
    if (inventory_count(*pPeer, id) <= 0) anticheat::not_owned(*event.peer, id, "donate");
    if (const std::string problem = gift_problem(*pPeer, id); !problem.empty()) return bubble(event, problem);
    if (box.entries.size() >= BOARD_LIMIT) return bubble(event, "`4The box is full!``");

    pPeer->donation_pending = id;
    pPeer->donation_at = at;
    pPeer->donation_world = world->name;
    const ::item &item = id_to_item(id);
    const int have = inventory_count(*pPeer, id);
    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`w{}``|left|{}|\n"
        "embed_data|tilex|{}\n"
        "embed_data|tiley|{}\n"
        "embed_data|itemid|{}\n"
        "add_textbox|How many to put in the box as a gift? (Note: You will `4LOSE`` the items you give!)|left|\n"
        "add_text_input|donate_count|Count:|{}|3|\n"
        "add_text_input|donate_comment|Optional Note:||60|\n"
        "end_dialog|donation_confirm|Cancel|OK|\n",
        item.raw_name, id, (int)at.x, (int)at.y, id, have) });
}

void donation_confirm(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::pos at{};
    ::world *world = board_world(event, hPipe, at, type::DONATION_BOX);
    if (!world) return;
    ::board &box = board_at(*world, at);

    const short id = (short)atoi(hPipe["itemid"].c_str());
    if (id <= 0 || pPeer->donation_pending != id || pPeer->donation_at != at || pPeer->donation_world != world->name) return;
    pPeer->donation_pending = 0;
    if (hPipe["buttonClicked"] == "Cancel") return;
    if (const std::string problem = gift_problem(*pPeer, id); !problem.empty()) return bubble(event, problem);
    const int count = std::clamp(atoi(hPipe["donate_count"].c_str()), 0, inventory_count(*pPeer, id));
    if (count <= 0) return;
    if (box.entries.size() >= BOARD_LIMIT) return bubble(event, "`4The box is full!``");

    const ::item &item = id_to_item(id);
    const bool worn = item.cloth_type != clothing::NONE && pPeer->clothing[item.cloth_type] == id;
    const auto before_slots = pPeer->slots;
    const auto before_clothing = pPeer->clothing;
    ::block &block = world->blocks[cord(at.x, at.y)];
    const u_char before_flags = block.state[2];
    pPeer->emplace(::slot(id, (short)-count));
    u_int gift_key = (u_int)std::time(nullptr);
    while (std::ranges::any_of(box.entries, [&](const ::board_entry &e) { return e.uid == pPeer->user_id && e.time == gift_key; })) ++gift_key;
    box.entries.push_back({ .uid = pPeer->user_id, .name = pPeer->growid, .text = clean_text(hPipe["donate_comment"], 60),
                            .item = id, .count = (short)count, .time = gift_key });
    block.state[2] |= S_TOGGLE;

    bool saved = false;
    { db_transaction tx; if (tx) { pPeer->persist(); world->save(); saved = tx.commit(); } }
    if (!saved) {
        pPeer->slots = before_slots; pPeer->clothing = before_clothing; box.entries.pop_back(); block.state[2] = before_flags;
        return bubble(event, "The gift could not be saved. Your items have been kept.");
    }
    send_inventory_state(event);
    send_tile_update(event, ::gamePacket{.id = block.fg, .punch = at}, block, *world);
    if (worn && pPeer->clothing[item.cloth_type] != id) { pPeer->update_effects(); on::SetClothing(*event.peer); }

    const std::string box_name = id_to_item(world->blocks[cord(at.x, at.y)].fg).raw_name;
    const std::string msg = std::format("`5[```w{}`` places `5{}`` `2{}`` into the {}`5]``", pPeer->growid, count, item.raw_name, box_name);
    peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        on::ConsoleMessage(&p, msg);
        send_varlist(&p, { "OnTalkBubble", pPeer->netid, msg, 0u });
    });
}
