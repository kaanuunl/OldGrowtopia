#include "pch.hpp"
#include "tools/security.hpp"
#include "tools/random.hpp"
#include "tools/create_dialog.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/quit_to_exit.hpp"
#include "action/join_request.hpp"
#include "commands/__command.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "world_admin.hpp"

/*
  STAFF WORLD TOOLS

  /nuke              Growtopia's world ban: the world becomes inaccessible to
                     players (its owner included), everyone but staff is sent
                     out, and the whole server reads
                     ">> WORLD was nuked from orbit. It's the only way to be sure.
                     Play nice, everybody!". Staff can still enter to look.
  /unnuke [WORLD]    opens a nuked world again (the current one, or by name).
  /clearworld        empties the current world: every block, background, sign,
                     door, machine and dropped item goes; bedrock, the Main
                     Door and the World Lock (owner and access) stay. A full
                     copy of the world row is saved to `world_backup` first,
                     and the staff member confirms by typing the world name.
  /resetworld [WORLD] turns a world back into a brand-new one: everyone in it
                     is taken out, a full copy goes to `world_backup`, and the
                     row is deleted, so the next visit generates fresh dirt,
                     rock, lava, bedrock and a Main Door with no owner. With a
                     name it works on a world nobody can enter (a world whose
                     tiles crash the client).
*/
namespace
{
    ::world *world_of(const ::peer &p)
    {
        if (p.netid == 0) return nullptr;
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it != worlds.end() ? &*it : nullptr;
    }

    std::string upper(std::string_view s)
    {
        std::string out{ s };
        std::ranges::transform(out, out.begin(), [](u_char c) { return (char)std::toupper(c); });
        return out;
    }

    /* "unnuke Name" -> "NAME" (empty when no argument) */
    std::string argument(std::string_view text)
    {
        const std::size_t space = text.find(' ');
        if (space == std::string_view::npos) return {};
        std::string_view rest = text.substr(space + 1);
        while (!rest.empty() && rest.front() == ' ') rest.remove_prefix(1);
        return upper(rest.substr(0, rest.find(' ')));
    }

    /* Everyone in `name` leaves and enters again, so their client loads the new map. */
    void reload_world(const std::string &name)
    {
        std::vector<ENetPeer*> inside = peers(name, PEER_SAME_WORLD);
        for (ENetPeer *p : inside)
        {
            ENetEvent fake{ .peer = p };
            action::quit_to_exit(fake, "", true);
            action::join_request(fake, "", name);
        }
    }

    bool keeps_block(short fg)
    {
        if (fg == 8 /* Bedrock */ || fg == 6 /* Main Door */) return true;
        return fg != 0 && id_to_item(fg).type == type::LOCK && !is_tile_lock(fg); // @note the World Lock and its kin
    }

    /* What a new world is made of: not "placed", so not given back (a cleared world would otherwise hand out thousands of Dirt) */
    bool generated(short id) { return id == 2 /*Dirt*/ || id == 10 /*Rock*/ || id == 14 /*Cave Background*/ || id == 4 /*Lava*/ || id == 8 /*Bedrock*/; }

    /* Everything placed in the world, and what its machines hold: item -> count */
    std::vector<std::pair<short, long long>> placed_items(const ::world &world)
    {
        std::unordered_map<short, long long> n{};
        for (const ::block &b : world.blocks)
        {
            if (b.fg != 0 && !keeps_block(b.fg) && !generated(b.fg)) ++n[b.fg]; // @note a tree gives its seed back (its foreground is the seed)
            if (b.bg != 0 && !generated(b.bg)) ++n[b.bg];
        }
        for (const ::display &d : world.displays) if (d.id > 0) ++n[(short)d.id];
        for (const ::vending &v : world.vendings)
        {
            if (v.item > 0 && v.stock > 0) n[v.item] += v.stock;
            if (v.earned > 0) n[242] += v.earned; // @note its uncollected World Locks
        }
        for (const ::magplant &m : world.magplants) if (m.item > 0 && m.amount > 0) n[m.item] += m.amount;
        std::vector<std::pair<short, long long>> out(n.begin(), n.end());
        std::erase_if(out, [](const auto &e) { return e.first <= 0 || id_to_item((u_short)e.first).id != (u_short)e.first; });
        std::ranges::sort(out);
        return out;
    }
}

namespace
{
}

void cmd_nuke(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::world *world = world_of(*pPeer);
    if (!world) return on::ConsoleMessage(event.peer, "Enter the world you want to nuke first.");
    if (world->name == "START") return on::ConsoleMessage(event.peer, "`4START can't be nuked:`` new players arrive there. Use `$/clearworld`` to clean it.");
    if (world->nuked != 0) return on::ConsoleMessage(event.peer, std::format("`w{}`` is already nuked. `$/unnuke`` opens it again.", world->name));

    world->nuked = (int)std::time(nullptr);
    world->nuked_by = pPeer->growid;
    world->save();
    const std::string name = world->name;
    security_record(*event.peer, "WORLD_NUKE", std::format("world={}", name), true);

    /* Players go out to the world menu; staff stay */
    for (ENetPeer *p : peers(name, PEER_SAME_WORLD))
    {
        ::peer *other = static_cast<::peer*>(p->data);
        if (!other || other->role >= MODERATOR) continue;
        on::ConsoleMessage(p, "`4This world was nuked by a moderator.`` Play nice, everybody!");
        send_varlist(p, { "OnTextOverlay", "`4This world has been nuked.``" });
        ENetEvent fake{ .peer = p };
        action::quit_to_exit(fake, "", false);
    }

    /* Growtopia's server-wide line */
    const std::string line = std::format("`o>> `4{}`` `4was nuked from orbit``. `oIt's the only way to be sure. Play nice, everybody!``", name);
    peers("", PEER_ALL, [&line](ENetPeer &p) {
        const ::peer *other = static_cast<::peer*>(p.data);
        if (other && !other->growid.empty()) on::ConsoleMessage(&p, line);
    });
    on::ConsoleMessage(event.peer, std::format("`2{} is nuked.`` Players can't enter it; `$/unnuke`` opens it again.", name));
}

void cmd_unnuke(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    std::string name = argument(text);
    if (name.empty())
    {
        const ::world *world = world_of(*pPeer);
        if (!world) return on::ConsoleMessage(event.peer, "Usage: `$/unnuke <world>`` (or type it inside the nuked world).");
        name = world->name;
    }
    if (name.size() > 24 || !alnum(name)) return on::ConsoleMessage(event.peer, "That isn't a valid world name.");

    if (auto it = std::ranges::find(worlds, name, &::world::name); it != worlds.end())
    {
        if (it->nuked == 0) return on::ConsoleMessage(event.peer, std::format("`w{}`` isn't nuked.", name));
        it->nuked = 0;
        it->nuked_by.clear();
        it->save();
    }
    else
    {
        if (!::world::exists(name)) return on::ConsoleMessage(event.peer, std::format("There is no world called `w{}``.", name));
        ::hStmt hStmt{ "UPDATE world SET nuked = 0, nuked_by = '' WHERE name = ? AND nuked <> 0" };
        MYSQL_BIND param = make_bind_in(name);
        hStmt.bind_param(&param);
        hStmt.execute();
        if (mysql_stmt_affected_rows(hStmt.pStmt) != 1) return on::ConsoleMessage(event.peer, std::format("`w{}`` isn't nuked.", name));
    }
    security_record(*event.peer, "WORLD_UNNUKE", std::format("world={}", name), true);
    on::ConsoleMessage(event.peer, std::format("`2{} is open again.``", name));
}

void cmd_clearworld(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const ::world *world = world_of(*pPeer);
    if (!world) return on::ConsoleMessage(event.peer, "Enter the world you want to clear first.");

    send_varlist(event.peer, { "OnDialogRequest", create_dialog()
        .set_default_color("`o")
        .add_label_with_icon("big", std::format("`4Clear {}``", world->name), 242)
        .add_textbox(std::format("This removes `4every`` block, background, sign, door, machine, display, vending machine and dropped item in `w{}`` - including what players stored in them.", world->name))
        .add_textbox("Bedrock, the Main Door and the World Lock (with its owner and access) stay. A full copy of the world is saved first, so it can be put back.")
        .add_text_input("confirm", "Type the world name to confirm:", std::string{}, 24)
        .embed_data("world", world->name)
        .end_dialog("clear_world", "Cancel", "`4Clear World``") });
}

void clear_world_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    /* The answer can be sent without typing the command: the rank is checked here too */
    if (!can_use_command((::role)pPeer->role, "clearworld"))
        return security_violation(*event.peer, "FORGED_STAFF_COMMAND", "An ordinary client submitted the /clearworld confirmation.", true);

    ::world *world = world_of(*pPeer);
    if (!world || hPipe["world"] != world->name) return;
    if (upper(hPipe["confirm"]) != world->name)
        return on::ConsoleMessage(event.peer, "`4Not cleared:`` the name you typed didn't match the world.");

    if (!backup_world(*world, pPeer->growid, "clearworld"))
        return on::ConsoleMessage(event.peer, "`4Not cleared:`` the backup copy could not be saved, so nothing was touched.");

    /* What was placed comes back to the backpack of whoever clears the world; what doesn't fit is left at their feet */
    std::vector<std::pair<short, long long>> spill{};
    long long given = 0;
    for (auto [id, count] : placed_items(*world))
    {
        while (count > 0)
        {
            const short take = (short)std::min<long long>(count, 200);
            const int left = (int)modify_item_inventory(event, ::slot(id, take));
            given += take - left;
            count -= take - left;
            if (left > 0) { spill.emplace_back(id, count); break; }
        }
    }
    pPeer->persist();

    for (::block &b : world->blocks)
        if (!keeps_block(b.fg)) b = ::block{};

    std::erase_if(world->doors, [&](const ::door &d) { return !keeps_block(world->blocks[cord(d.pos.x, d.pos.y)].fg); });
    world->objects.clear();
    world->signs.clear();
    world->displays.clear();
    world->vendings.clear();
    world->weathers.clear();
    world->hubs.clear();
    world->magplants.clear();
    world->area_locks.clear();
    world->boards.clear();
    world->providers.clear();
    world->random_blocks.clear();
    world->trees.clear();
    world->weather = ::pos{-1, -1};
    world->save();

    const std::string name = world->name;
    security_record(*event.peer, "WORLD_CLEAR", std::format("world={}; backup=world_backup", name), true);
    reload_world(name); // @note `world` may be reloaded from the database here - not used after this
    peers(name, PEER_SAME_WORLD, [](ENetPeer &p) { on::ConsoleMessage(&p, "`4This world was cleared by staff.``"); });
    on::ConsoleMessage(event.peer, std::format("`2{} is cleared.`` The copy from before is in `world_backup`.", name));
    if (given > 0) on::ConsoleMessage(event.peer, std::format("`2{} placed item{} came back to your backpack.``", given, given == 1 ? "" : "s"));
    if (!spill.empty())
    {
        long long dropped = 0;
        if (::world *now = world_of(*pPeer); now && now->name == name)
        {
            int stacks = 0;
            for (auto [id, count] : spill)
                for (; count > 0 && stacks < 400; ++stacks)
                {
                    const short take = (short)std::min<long long>(count, 200);
                    object_source = "clearworld (backpack full)";
                    add_object(event, ::slot(id, take), ::pos{ pPeer->pos.x + (float)RandomRange(-24, 25), pPeer->pos.y }, *now);
                    count -= take; dropped += take;
                }
            now->save();
        }
        on::ConsoleMessage(event.peer, std::format("`4Your backpack was full:`` {} item{} were left on the floor next to you.", dropped, dropped == 1 ? "" : "s"));
        security_record(*event.peer, "WORLD_CLEAR_SPILL", std::format("world={}; dropped={}", name, dropped), true);
    }
}

void cmd_resetworld(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    std::string name = argument(text);
    if (name.empty())
    {
        const ::world *world = world_of(*pPeer);
        if (!world) return on::ConsoleMessage(event.peer, "Usage: `$/resetworld <world>`` (or type it inside the world).");
        name = world->name;
    }
    if (name.size() > 24 || !alnum(name)) return on::ConsoleMessage(event.peer, "That isn't a valid world name.");
    if (!::world::exists(name)) return on::ConsoleMessage(event.peer, std::format("There is no world called `w{}``.", name));

    send_varlist(event.peer, { "OnDialogRequest", create_dialog()
        .set_default_color("`o")
        .add_label_with_icon("big", std::format("`4Reset {}``", name), 6)
        .add_textbox(std::format("This turns `w{}`` back into a `4brand-new world``: every block, background, lock, owner, access, sign, door, machine, stored item and dropped item goes.", name))
        .add_textbox("Everyone inside is taken out, and the next visit generates fresh dirt, rock, lava and a Main Door. A full copy of the world is saved first, so it can be put back.")
        .add_text_input("confirm", "Type the world name to confirm:", std::string{}, 24)
        .embed_data("world", name)
        .end_dialog("reset_world", "Cancel", "`4Reset World``") });
}

void reset_world_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    /* The answer can be sent without typing the command: the rank is checked here too */
    if (!can_use_command((::role)pPeer->role, "resetworld"))
        return security_violation(*event.peer, "FORGED_STAFF_COMMAND", "An ordinary client submitted the /resetworld confirmation.", true);

    const std::string name = upper(hPipe["world"]);
    if (name.empty() || name.size() > 24 || !alnum(name)) return;
    if (upper(hPipe["confirm"]) != name)
        return on::ConsoleMessage(event.peer, "`4Not reset:`` the name you typed didn't match the world.");
    if (!::world::exists(name)) return on::ConsoleMessage(event.peer, std::format("There is no world called `w{}``.", name));

    /* Everyone inside leaves; the last one out saves the world and takes it out of memory */
    const std::vector<ENetPeer*> inside = peers(name, PEER_SAME_WORLD);
    for (ENetPeer *p : inside)
    {
        on::ConsoleMessage(p, "`4This world is being reset by staff.``");
        ENetEvent fake{ .peer = p };
        action::quit_to_exit(fake, "", true);
    }
    if (auto it = std::ranges::find(worlds, name, &::world::name); it != worlds.end()) worlds.erase(it); // @note its destructor saves it

    bool backed_up = false;
    {
        ::world copy{ name };
        backed_up = backup_world(copy, pPeer->growid, "resetworld");
    } // @note the copy saves itself before the row goes
    bool deleted = false;
    if (backed_up)
    {
        ::hStmt hStmt{ "DELETE FROM world WHERE name = ?" };
        MYSQL_BIND param = make_bind_in(name);
        hStmt.bind_param(&param);
        hStmt.execute();
        deleted = mysql_stmt_affected_rows(hStmt.pStmt) == 1;
    }

    /* Back in: a brand-new world is generated on entry (or the old one, if nothing was touched) */
    for (ENetPeer *p : inside)
    {
        if (p->state != ENET_PEER_STATE_CONNECTED || !p->data) continue;
        ENetEvent fake{ .peer = p };
        action::join_request(fake, "", name);
    }
    if (!backed_up) return on::ConsoleMessage(event.peer, "`4Not reset:`` the backup copy could not be saved, so nothing was touched.");
    if (!deleted) return on::ConsoleMessage(event.peer, "`4Not reset:`` the world could not be removed. The backup copy was saved.");
    security_record(*event.peer, "WORLD_RESET", std::format("world={}; backup=world_backup", name), true);
    on::ConsoleMessage(event.peer, std::format("`2{} is reset`` to a brand-new world. The copy from before is in `world_backup`.", name));
}
