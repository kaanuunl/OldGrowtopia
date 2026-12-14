#include "pch.hpp"
#include "tools/create_dialog.hpp"
#include "commands/weather.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "weather.hpp"

/*
  WEATHER MACHINES (Growtopia).

  Punching a weather machine switches it on or off; only one machine drives a
  world's weather, so switching one on switches the previous one off. The
  configurable machines are wrenched by the world's owner/access (or in an
  unlocked world by anyone):
    - Weather Machine - Stuff:      any item from the backpack rains down, with
                                     gravity (negative rises), spin and inverted sky
    - Weather Machine - Background: any Background Block fills the sky
    - Weather Machine - Heatwave:   the heat wave's colour (red, green, blue)
  The client draws these from the machine's tile data (world.cpp, extras 0x28
  and 0x31), so a change is sent as a tile update and the weather is re-sent.
*/
namespace
{
    constexpr short STUFF = 3832, BACKDROP = 5000, HEATWAVE = 3694; // @note BACKDROP: "BACKGROUND" is an item type name

    ::weather_setting &setting_at(::world &world, const ::pos &at)
    {
        auto it = std::ranges::find(world.weathers, at, &::weather_setting::pos);
        if (it != world.weathers.end()) return *it;
        ::weather_setting fresh{ .pos = at };
        return world.weathers.emplace_back(fresh);
    }

    bool can_configure(::world &world, const ::peer &p, int x, int y)
    {
        if (p.role >= MODERATOR || is_world_owner(world, p)) return true;
        if (const ::area_lock *area = area_lock_at(world, x, y))
            return area->owner == p.user_id || std::ranges::find(area->access, p.user_id) != area->access.end();
        return !world.owner || has_world_access(world, p);
    }

    int have(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it != p.slots.end() ? std::max<int>(0, it->count) : 0;
    }

    void tell(ENetEvent &event, const std::string &text)
    {
        send_varlist(event.peer, { "OnTalkBubble", static_cast<::peer*>(event.peer->data)->netid, text, 0u, 1u });
    }

    /* Everyone in the world gets the machine's new data and, if it runs, the weather again */
    void refresh(ENetEvent &event, ::world &world, const ::pos &at)
    {
        ::block &block = world.blocks[cord(at.x, at.y)];
        send_tile_update(event, ::gamePacket{.id = block.fg, .punch = at}, block, world);
        if (world.weather == at && (block.state[2] & S_TOGGLE))
        {
            const int id = sky_weather(get_weather_id(block.fg));
            peers(world.name, PEER_SAME_WORLD, [id](ENetPeer &p) { send_varlist(&p, { "OnSetCurrentWeather", id }); });
        }
    }

    u_int bgra_of(int r, int g, int b) { return ((u_int)b << 24) | ((u_int)g << 16) | ((u_int)r << 8) | 0xffu; }
}

bool is_weather_machine(const ::item &item)
{
    return item.type == type::WEATHER_MACHINE || item.type == type::SFX_WEATHER_MACHINE ||
           item.type == type::SPRITE_WEATHER_MACHINE || item.type == type::INFINITY_WEATHER_MACHINE;
}

int active_weather(const ::world &world)
{
    if (!in_world(world.weather.x, world.weather.y)) return 0;
    const ::block &block = world.blocks[cord(world.weather.x, world.weather.y)];
    if (!(block.state[2] & S_TOGGLE) || !is_weather_machine(id_to_item(block.fg))) return 0;
    return get_weather_id(block.fg);
}

void toggle_weather_machine(ENetEvent &event, ::world &world, ::block &block, const ::item &item, const ::pos &at)
{
    /* Switching a machine on switches the one that ran before off */
    if (!(block.state[2] & S_TOGGLE) && world.weather != at && in_world(world.weather.x, world.weather.y))
    {
        ::block &previous = world.blocks[cord(world.weather.x, world.weather.y)];
        if ((previous.state[2] & S_TOGGLE) && is_weather_machine(id_to_item(previous.fg)))
        {
            previous.state[2] &= ~S_TOGGLE;
            send_tile_update(event, ::gamePacket{.id = previous.fg, .punch = world.weather}, previous, world);
        }
    }
    block.state[2] ^= S_TOGGLE;
    world.weather = at;

    const int id = sky_weather((block.state[2] & S_TOGGLE) ? get_weather_id(item.id) : 0);
    peers(world.name, PEER_SAME_WORLD, [id](ENetPeer &p) { send_varlist(&p, { "OnSetCurrentWeather", id }); });
}

bool show_weather_settings(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const ::block &block = world.blocks[cord(at.x, at.y)];
    if (block.fg != STUFF && block.fg != BACKDROP && block.fg != HEATWAVE) return false;
    if (!can_configure(world, *pPeer, at.x, at.y))
    {
        tell(event, "`wThis weather machine belongs to the world's owner.``");
        return true;
    }

    const ::weather_setting &w = setting_at(world, at);
    ::create_dialog dialog{};
    dialog.set_default_color("`o")
        .add_label_with_icon("big", std::format("`w{}``", id_to_item(block.fg).raw_name), block.fg)
        .add_spacer("small");

    if (block.fg == STUFF)
    {
        dialog.add_item_picker("choose", std::format("Item: `2{}``", w.item > 0 ? id_to_item(w.item).raw_name : "None"), "Select any item to rain down")
            .add_text_input("gravity", "Gravity:", std::to_string(w.gravity), 5)
            .add_raw(std::format("add_checkbox|spin|Spin Items|{}\nadd_checkbox|invert|Invert Sky Colors|{}\n", (w.flags & 1) ? 1 : 0, (w.flags & 2) ? 1 : 0))
            .add_smalltext("Gravity from -500 to 500: positive values fall, negative values rise.");
    }
    else if (block.fg == BACKDROP)
    {
        const int current = w.item > 0 ? w.item : 14;
        dialog.add_textbox("Choose any Background Block from your backpack, and your world will look like you filled it up with that block!")
            .add_item_picker("choose", std::format("Background: `2{}``", id_to_item(current).raw_name), "Select any Background Block");
    }
    else
    {
        const u_int c = w.color ? w.color : HEATWAVE_DEFAULT;
        dialog.add_textbox("Adjust the color of your heat wave here, by including 0-255 of Red, Green, and Blue")
            .add_text_input("red", "Red:", std::to_string((c >> 8) & 0xff), 3)
            .add_text_input("green", "Green:", std::to_string((c >> 16) & 0xff), 3)
            .add_text_input("blue", "Blue:", std::to_string((c >> 24) & 0xff), 3);
    }
    dialog.add_spacer("small")
        .embed_data("tilex", (int)at.x)
        .embed_data("tiley", (int)at.y);
    send_varlist(event.peer, { "OnDialogRequest", dialog.end_dialog("weatherspcl", "Cancel", "Okay") });
    return true;
}

void weather_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;

    const int x = atoi(hPipe["tilex"].c_str()), y = atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y)) return;
    const ::pos at{x, y};
    const short fg = world->blocks[cord(x, y)].fg;
    if ((fg != STUFF && fg != BACKDROP && fg != HEATWAVE) || !can_configure(*world, *pPeer, x, y)) return;

    ::weather_setting &w = setting_at(*world, at);
    const std::string picked = hPipe["choose"];
    if (!picked.empty())
    {
        /* The item picker answers at once: take the item, then show the window again */
        const int id = atoi(picked.c_str());
        if (id <= 0 || id >= (int)items.size() || have(*pPeer, (short)id) <= 0) return;
        if (fg == BACKDROP && id_to_item(id).type != type::BACKGROUND)
            return tell(event, "`wThat's not a Background Block!``");
        w.item = id;
        refresh(event, *world, at);
        show_weather_settings(event, *world, at);
        return;
    }

    if (fg == STUFF && !hPipe["gravity"].empty())
    {
        w.gravity = std::clamp(atoi(hPipe["gravity"].c_str()), -500, 500);
        w.flags = (u_char)((hPipe["spin"] == "1" ? 1 : 0) | (hPipe["invert"] == "1" ? 2 : 0));
    }
    else if (fg == HEATWAVE && !hPipe["red"].empty())
    {
        const int r = std::clamp(atoi(hPipe["red"].c_str()), 0, 255);
        const int g = std::clamp(atoi(hPipe["green"].c_str()), 0, 255);
        const int b = std::clamp(atoi(hPipe["blue"].c_str()), 0, 255);
        if (r < 40 && g < 40 && b < 40) return tell(event, "`wYou can't make a heatwave that dark (one of the colors must be 40+)!``");
        w.color = bgra_of(r, g, b);
    }
    else return;
    refresh(event, *world, at);
}
