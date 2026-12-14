#include "pch.hpp"
#include "tools/create_dialog.hpp"
#include "tools/site_role.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/NameChanged.hpp"
#include "action/quit_to_exit.hpp"
#include "lock_edit.hpp"

#include "world_settings.hpp"

/*
  WORLD LOCK SETTINGS (Growtopia) beyond the access list:
    - World Category: the owner picks what kind of world it is
    - World Timer: visitors without access are sent back to the world menu
      after the set number of minutes (0 = off)
    - Home World: /sethome or the lock's checkbox; /home warps there
    - World Key: "Get World Key" gives the owner a key; trading it to someone
      while standing in the world hands the world over to them. No key while
      admins have access, other locks stand in the world or items lie on the
      floor; the key is lost when the owner leaves the world. My First World
      Lock gives no key.
*/
const std::array<std::string_view, 16> WORLD_CATEGORIES{
    "None", "Adventure", "Art", "Farm", "Game", "Information", "Guild", "Music",
    "Parkour", "Puzzle", "Roleplay", "Shop", "Social", "Storage", "Story", "Trade",
};

namespace
{
    constexpr short WORLD_KEY = 1424, MY_FIRST_WORLD_LOCK = 9640;

    int count_of(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it != p.slots.end() ? std::max<int>(0, it->count) : 0;
    }

    ::world *world_at(const ::peer &p)
    {
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it != worlds.end() ? &*it : nullptr;
    }

    /* The world lock tile of the world (not area locks) */
    std::optional<::pos> world_lock_pos(const ::world &world)
    {
        for (int i = 0; i < (int)world.blocks.size(); ++i)
        {
            const ::item &it = id_to_item(world.blocks[i].fg);
            if (it.type == type::LOCK && !is_tile_lock(it.id)) return ::pos{ i % 100, i / 100 };
        }
        return std::nullopt;
    }

    /* Owner wrenching their own world lock, and the dialog's coordinate really is that lock */
    ::world *owned_lock(ENetEvent &event, const ::hPipe &hPipe, ::pos &at)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        ::world *world = world_at(*pPeer);
        at = ::pos{ atoi(hPipe["tilex"].c_str()), atoi(hPipe["tiley"].c_str()) };
        if (!world || !in_world(at.x, at.y) || !is_world_owner(*world, *pPeer)) return nullptr;
        const ::item &lock = id_to_item(world->blocks[cord(at.x, at.y)].fg);
        if (lock.type != type::LOCK || is_tile_lock(lock.id)) return nullptr;
        return world;
    }

    void tell(ENetEvent &event, const std::string &text)
    {
        send_varlist(event.peer, { "OnTalkBubble", static_cast<::peer*>(event.peer->data)->netid, text, 0u, 1u });
    }
}

void show_world_category(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::create_dialog d{};
    d.set_default_color("`o")
        .add_label_with_icon("big", "`wSet World Category``", world.blocks[cord(at.x, at.y)].fg)
        .add_textbox(std::format("Choose what kind of world this is. Current category: `2{}``", WORLD_CATEGORIES[std::min<std::size_t>(world.category, WORLD_CATEGORIES.size() - 1)]))
        .add_spacer("small");
    for (std::size_t i = 0; i < WORLD_CATEGORIES.size(); ++i)
        d.add_button(std::format("cat_{}", i), std::format("`w{}``", WORLD_CATEGORIES[i]));
    d.embed_data("tilex", (int)at.x).embed_data("tiley", (int)at.y);
    send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("world_category", "Back", "") });
}

void world_category_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::pos at{};
    ::world *world = owned_lock(event, hPipe, at);
    if (!world) return;
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked.starts_with("cat_"))
    {
        const int index = atoi(clicked.substr(4).c_str());
        if (index < 0 || index >= (int)WORLD_CATEGORIES.size()) return;
        world->category = (u_char)index;
        world->save();
        on::ConsoleMessage(event.peer, std::format("`wWorld category set to `2{}``.``", WORLD_CATEGORIES[index]));
    }
    show_lock_edit(event, *world, at);
}

void show_world_timer(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::create_dialog d{};
    d.set_default_color("`o")
        .add_label_with_icon("big", "`wSet World Timer``", world.blocks[cord(at.x, at.y)].fg)
        .add_textbox("Visitors without access are sent back to the world menu after this many minutes in your world. 0 turns the timer off.")
        .add_text_input("minutes", "Minutes:", std::to_string(world.timer), 4)
        .embed_data("tilex", (int)at.x)
        .embed_data("tiley", (int)at.y);
    send_varlist(event.peer, { "OnDialogRequest", d.end_dialog("world_timer", "Back", "Set") });
}

void world_timer_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::pos at{};
    ::world *world = owned_lock(event, hPipe, at);
    if (!world) return;
    if (const std::string minutes = hPipe["minutes"]; !minutes.empty())
    {
        const int n = atoi(minutes.c_str());
        if (n < 0 || n > 1440) return tell(event, "`wThe World Timer can be 0 - 1440 minutes.``");
        world->timer = (u_short)n;
        world->save();
        on::ConsoleMessage(event.peer, n == 0 ? std::string{"`wWorld Timer turned off.``"}
                                              : std::format("`wWorld Timer set: visitors can stay `2{} minute{}``.``", n, n == 1 ? "" : "s"));
    }
    show_lock_edit(event, *world, at);
}

void give_world_key(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (world.owner != pPeer->user_id) return tell(event, "`wOnly the world's owner can get its World Key.``");
    if (world.blocks[cord(at.x, at.y)].fg == MY_FIRST_WORLD_LOCK) return tell(event, "`wMy First World Lock has no World Key.``");
    if (std::ranges::any_of(world.access, [](int uid) { return uid != 0; }))
        return tell(event, "`wRemove all admins from the world before getting its World Key.``");
    if (!world.area_locks.empty()) return tell(event, "`wRemove every other lock in the world before getting its World Key.``");
    /*
      Growtopia's World Key conditions: no untradeable blocks placed (they
      can't change hands with the world), and no dropped items lying in the
      open - items sealed inside a solid block don't count. Any dropped item
      used to refuse the key, and untradeable blocks were not checked at all.
    */
    if (has_untradeable_blocks(world, cord(at.x, at.y)))
        return tell(event, "`wRemove the untradeable blocks in this world before getting its World Key.``");
    if (std::ranges::any_of(world.objects, [&](const ::object &o) {
            const int x = (int)std::floor((o.pos.x + 8.0f) / 32.0f), y = (int)std::floor((o.pos.y + 8.0f) / 32.0f); // @note drops lie 0-16 px into their tile
            if (!in_world(x, y)) return true;
            const short fg = world.blocks[cord(x, y)].fg;
            return fg == 0 || id_to_item(fg).collision != collision::FULL; // @note sealed inside a solid block: fine
        }))
        return tell(event, "`wPick up every item lying in the world before getting its World Key.``");
    if (count_of(*pPeer, WORLD_KEY) > 0) return tell(event, "`wYou already have a World Key.``");
    if (modify_item_inventory(event, ::slot(WORLD_KEY, 1)) != 0) return backpack_full(event, WORLD_KEY);
    on::ConsoleMessage(event.peer, "You got a World Key! You can now trade this World to other Players!");
}

void world_key_traded(::world &world, ENetPeer &giver, ENetPeer &receiver)
{
    ::peer *from = static_cast<::peer*>(giver.data);
    ::peer *to = static_cast<::peer*>(receiver.data);
    if (world.owner != from->user_id || from->user_id == to->user_id) return;

    world.owner = to->user_id;
    world.access.fill(0);
    for (std::string &name : from->my_worlds) if (name == world.name) name.clear();
    if (std::ranges::find(to->my_worlds, world.name) == to->my_worlds.end())
        if (auto free = std::ranges::find(to->my_worlds, std::string{}); free != to->my_worlds.end()) *free = world.name;

    /* The key opened the world: it is used up */
    ENetEvent got{ .peer = &receiver };
    if (const int keys = count_of(*to, WORLD_KEY); keys > 0) modify_item_inventory(got, ::slot(WORLD_KEY, (short)-keys));
    if (from->home_world == world.name) from->home_world.clear();

    if (const auto lock = world_lock_pos(world))
    {
        ::block &block = world.blocks[cord(lock->x, lock->y)];
        send_tile_update(got, ::gamePacket{ .id = block.fg, .punch = *lock }, block, world);
    }
    const std::string line = std::format("`5[`w{}`` is the new owner of `2{}``!`5]``", to->growid, world.name);
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        ::peer *other = static_cast<::peer*>(p.data);
        if (other == from || other == to)
        {
            other->display_growid = display_name_in(*other, &world);
            ENetEvent fake{ .peer = &p };
            on::NameChanged(fake);
        }
        on::ConsoleMessage(&p, line);
    });
    world.save();
    from->persist();
    to->persist();
}

void drop_world_keys(ENetEvent &event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (const int keys = count_of(*pPeer, WORLD_KEY); keys > 0)
        modify_item_inventory(event, ::slot(WORLD_KEY, (short)-keys));
}

void enforce_world_timers()
{
    static std::time_t last{};
    const std::time_t moment = std::time(nullptr);
    if (moment - last < 5) return;
    last = moment;

    for (ENetPeer *p : peers())
    {
        ::peer *pPeer = static_cast<::peer*>(p->data);
        if (!pPeer || pPeer->netid == 0 || pPeer->role >= MODERATOR) continue;
        const ::world *world = world_at(*pPeer);
        if (!world || world->timer == 0 || world->owner == 0 || world->owner == pPeer->user_id || has_world_access(*world, *pPeer)) continue;
        if (moment - pPeer->world_entered < (std::time_t)world->timer * 60) continue;
        on::ConsoleMessage(p, std::format("`4World Timer:`` your time in `w{}`` is up!", world->name));
        ENetEvent event{ .peer = p };
        action::quit_to_exit(event, "", false);
    }
}
