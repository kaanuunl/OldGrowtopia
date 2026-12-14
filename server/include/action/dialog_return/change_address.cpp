#include "pch.hpp"
#include "action/quit_to_exit.hpp"
#include "action/join_request.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "tools/security.hpp"

#include "change_address.hpp"

/*
  CHANGE OF ADDRESS (Growtopia): "If you own two worlds, you can use this handy
  form to swap their names permanently. See a new name you want that nobody
  wants? Lock it up, and do a name swap! Requires a World Lock in both worlds."

  Used anywhere in a World-Locked world the player owns. They type the other
  world, confirm, and the two worlds trade names: everyone inside either one is
  taken out and brought back into the same world under its new name. The item
  is used up only when the swap is saved.
*/

namespace
{
    constexpr short CHANGE_OF_ADDRESS = 2580;

    std::string upper(std::string s)
    {
        for (char &c : s) c = (char)std::toupper((u_char)c);
        return s;
    }

    bool valid_name(const std::string &name)
    {
        return !name.empty() && name.size() <= 24 && std::ranges::all_of(name, [](char c) { return std::isalnum((u_char)c); });
    }

    /* The World Lock owner of a world (loaded or only saved; 0 = no lock, -1 = no such world) and whether staff nuked it */
    struct world_info { int owner = -1; int nuked = 0; };
    world_info info_of(const std::string &name)
    {
        if (auto it = std::ranges::find(worlds, name, &::world::name); it != worlds.end()) return { it->owner, it->nuked };
        if (!::world::exists(name)) return {};
        world_info info{ 0, 0 };
        ::hStmt hStmt{ "SELECT owner, nuked FROM world WHERE name = ? LIMIT 1" };
        MYSQL_BIND param = make_bind_in(name);
        hStmt.bind_param(&param);
        MYSQL_BIND result[2] = { make_bind_out(info.owner), make_bind_out(info.nuked) };
        mysql_stmt_bind_result(hStmt.pStmt, result);
        hStmt.execute();
        hStmt.fetch();
        return info;
    }

    /* Why this player can't swap `from` with `to` right now (empty = they can) */
    std::string refusal(const ::peer &p, const std::string &from, const std::string &to)
    {
        if (std::ranges::find(p.slots, CHANGE_OF_ADDRESS, &::slot::id) == p.slots.end()) return "You don't have a `wChange of Address`` anymore.";
        if (!valid_name(to)) return "`4Invalid world name.`` Letters and numbers only, up to 24 characters.";
        if (to == from) return "Pick a different world - that's this one!";
        const world_info here = info_of(from), other = info_of(to);
        if (here.owner != p.user_id) return std::format("You need your World Lock in `w{}``.", from);
        if (other.owner == -1) return std::format("There is no world called `w{}``.", to);
        if (other.owner != p.user_id) return std::format("You don't own `w{}``. Both worlds need your World Lock.", to);
        if (here.nuked || other.nuked) return "A world closed by the moderators can't change its address.";
        return {};
    }

    void ask(ENetEvent &event, const std::string &from, const std::string &typed, const std::string &problem)
    {
        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wChange of Address``|left|{}|\n"
            "add_textbox|Swap the names of `w{}`` and another world you own. Both worlds need your World Lock; everyone inside them is moved along with their world.|left|\n"
            "{}"
            "add_text_input|world|Other world:|{}|24|\n"
            "embed_data|from|{}\n"
            "end_dialog|change_address|Cancel|Next|\n",
            CHANGE_OF_ADDRESS, from, problem.empty() ? std::string{} : std::format("add_textbox|{}|left|\n", problem), typed, from) });
    }

    /* Everyone out of both worlds; nobody left means both are saved and dropped from memory */
    std::vector<std::pair<ENetPeer*, std::string>> empty_out(const std::string &a, const std::string &b)
    {
        std::vector<std::pair<ENetPeer*, std::string>> moved{};
        for (const std::string &name : { a, b })
            peers(name, PEER_SAME_WORLD, [&](ENetPeer &p) { moved.emplace_back(&p, name); });
        for (auto &[peer, name] : moved)
        {
            ENetEvent fake{ .peer = peer };
            action::quit_to_exit(fake, "", true);
        }
        for (const std::string &name : { a, b })
            if (auto it = std::ranges::find(worlds, name, &::world::name); it != worlds.end()) { it->save(); worlds.erase(it); }
        return moved;
    }

    bool rename_world(const std::string &from, const std::string &to)
    {
        ::hStmt hStmt{ "UPDATE world SET name = ? WHERE name = ?" };
        MYSQL_BIND params[2] = { make_bind_in(to), make_bind_in(from) };
        hStmt.bind_param(params);
        hStmt.execute();
        return mysql_stmt_affected_rows(hStmt.pStmt) == 1;
    }
}

void show_change_address(ENetEvent &event, const ::world &world)
{
    ask(event, world.name, "", "");
}

void change_address_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (pPeer->netid == 0 || hPipe["buttonClicked"] == "Cancel") return;

    const std::string from = upper(hPipe["from"]), to = upper(hPipe["world"]);
    if (!valid_name(from)) return;
    if (const std::string why = refusal(*pPeer, from, to); !why.empty()) return ask(event, from, to.substr(0, 24), why);

    /* Step 1: the name was typed - confirm first */
    if (hPipe["confirm"] != "1")
        return send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wChange of Address``|left|{0}|\n"
            "add_textbox|`w{1}`` will be called `2{2}`` and `w{2}`` will be called `2{1}``. This can't be undone and uses up the `wChange of Address``.|left|\n"
            "add_textbox|Everyone in either world is moved with their world.|left|\n"
            "embed_data|from|{1}\n"
            "embed_data|world|{2}\n"
            "embed_data|confirm|1\n"
            "end_dialog|change_address|Cancel|Swap names!|\n", CHANGE_OF_ADDRESS, from, to) });

    /* Step 2: swap. Both worlds are emptied and saved, then renamed through a free name in one transaction. */
    const std::string actor = pPeer->growid;
    const auto moved = empty_out(from, to);
    const std::string spare = std::format("~SWAP{}", pPeer->user_id); // @note not a valid world name: nobody can be in it
    bool swapped = false;
    {
        db_transaction tx;
        if (tx && rename_world(from, spare) && rename_world(to, from) && rename_world(spare, to)) swapped = tx.commit();
    }
    if (swapped)
    {
        modify_item_inventory(event, ::slot(CHANGE_OF_ADDRESS, -1));
        security_record(*event.peer, "WORLD_CHANGE_OF_ADDRESS", std::format("{} <-> {}", from, to), true);
    }

    /* Back in, each into the world they were in - under its new name when the swap went through */
    for (auto &[peer, name] : moved)
    {
        ::peer *p = static_cast<::peer*>(peer->data);
        if (!p || p->growid.empty()) continue;
        ENetEvent fake{ .peer = peer };
        const std::string back = !swapped ? name : name == from ? to : from;
        action::join_request(fake, "", back);
        if (swapped) on::ConsoleMessage(peer, std::format("`2Change of Address!`` `w{}`` swapped the names of `w{}`` and `w{}``. You are in `w{}``.", actor, from, to, back));
    }
    if (!swapped) on::ConsoleMessage(event.peer, "`4The names couldn't be swapped.`` Nothing was changed and you still have your Change of Address.");
}
