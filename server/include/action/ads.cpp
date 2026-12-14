#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()
#include "tools/social.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "ads.hpp"

namespace
{
    constexpr short GROWSHOW_TV = 9466, AD_CONTROL_BLOCK = 10876;
    constexpr short SURGERY_GATCHA = 9644, LOCKED_AND_LOADED_GATCHA = 9646;
    constexpr int VIEWS_A_DAY = 5;

    int today() { return (int)(std::time(nullptr) / 86400); }

    int views_today(int uid)
    {
        for (const auto &row : social::query(std::format("SELECT day, views FROM growshow_views WHERE uid = {}", uid)))
            if (row.size() >= 2 && std::atoi(row[0].c_str()) == today()) return std::atoi(row[1].c_str());
        return 0;
    }

    void say(ENetEvent &event, const std::string &text)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        send_varlist(event.peer, { "OnTalkBubble", p->netid, text, 0u, 1u });
    }

    void show_tv(ENetEvent &event, int x, int y)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        const int left = std::max(0, VIEWS_A_DAY - views_today(p->user_id));
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wGrowShow TV``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", GROWSHOW_TV, x, y);
        d += "add_textbox|Growtopia's most loved gameshow brings you its very own TV! Watch for `5AMAZING`` prizes: a `wLocked and Loaded Gatcha`` or a `wSurgery Gatcha``.|left|\n";
        d += std::format("add_textbox|You can watch `w{}``/{} more today.|left|\n", left, VIEWS_A_DAY);
        d += left > 0 ? "end_dialog|growshow_tv|Close|Watch|\n" : "add_textbox|`4Come back tomorrow for more prizes!``|left|\nend_dialog|growshow_tv|Close||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    void show_control(ENetEvent &event, ::world &world, int x, int y)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        std::string d = std::format("set_default_color|`o\nadd_label_with_icon|big|`wAd Control Block``|left|{}|\nadd_spacer|small|\nembed_data|tilex|{}\nembed_data|tiley|{}\n", AD_CONTROL_BLOCK, x, y);
        if (!is_world_owner(world, *p) && !world_staff_override(world, *p))
        {
            d += "add_textbox|Only the world owner can check this world's ad earnings.|left|\nend_dialog|ad_control|Close||\n";
            send_varlist(event.peer, { "OnDialogRequest", d });
            return;
        }
        d += "add_textbox|Ad gem earnings in this world: `w0`` Gems (`w30,000`` at most can wait here).|left|\n";
        d += "add_smalltext|Players watching ads in your world earn you gems. OldGrowtopia shows no third-party ads, so there is nothing to collect, and the sky's background ads and airplanes are always off.|left|\n";
        d += "end_dialog|ad_control|Close||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }
}

bool ads_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet)
{
    const int x = (int)packet.punch.x, y = (int)packet.punch.y;
    if (!in_world(x, y)) return false;
    const short fg = world.blocks[cord(x, y)].fg;
    /* Placing a second Ad Control Block */
    if (packet.id == AD_CONTROL_BLOCK && fg == 0)
    {
        if (std::ranges::any_of(world.blocks, [](const ::block &b) { return b.fg == AD_CONTROL_BLOCK; }))
        {
            say(event, "Air Traffic Safety Regulations prohibit more than one Ad Control Block in a world.");
            return true;
        }
        return false;
    }
    if (packet.id != 32) return false;
    if (fg == GROWSHOW_TV) { show_tv(event, x, y); return true; }
    if (fg == AD_CONTROL_BLOCK) { show_control(event, world, x, y); return true; }
    return false;
}

void growshow_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->recent_worlds.back().empty()) return;
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (w == worlds.end()) return;
    const int x = std::atoi(hPipe["tilex"].c_str()), y = std::atoi(hPipe["tiley"].c_str());
    if (!in_world(x, y) || w->blocks[cord(x, y)].fg != GROWSHOW_TV) return;
    const int seen = views_today(p->user_id);
    if (seen >= VIEWS_A_DAY) return say(event, "You've watched all of today's shows. Come back tomorrow!");
    const short prize = RandomRange(0, 2) == 0 ? SURGERY_GATCHA : LOCKED_AND_LOADED_GATCHA;
    const bool new_slot = std::ranges::find(p->slots, prize, &::slot::id) == p->slots.end();
    if (inventory_room(*p, prize) < 1 || (new_slot && (int)p->slots.size() >= p->slot_size)) return backpack_full(event, prize, "Make room for your prize.");
    social::exec(std::format("INSERT INTO growshow_views (uid, day, views) VALUES ({0}, {1}, 1) ON DUPLICATE KEY UPDATE views = IF(day = {1}, views + 1, 1), day = {1}", p->user_id, today()));
    modify_item_inventory(event, ::slot(prize, 1));
    p->persist();
    security_record(*event.peer, "GROWSHOW_TV", std::format("prize={} views_today={}", prize, seen + 1), false);
    say(event, std::format("`5And the prize goes to... you!`` A `w{}``!", id_to_item(prize).raw_name));
    on::ConsoleMessage(event.peer, std::format("GrowShow TV: you won a `w{}``! (`w{}``/{} today)", id_to_item(prize).raw_name, seen + 1, VIEWS_A_DAY));
}

void ad_control_return(ENetEvent &, const ::hPipe &) {}
