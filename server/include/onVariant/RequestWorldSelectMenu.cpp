#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "RequestWorldSelectMenu.hpp"

void on::RequestWorldSelectMenu(ENetEvent& event) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    
    auto section = [](const auto& range, const std::string &color) 
    {
        std::string result;
        for (const auto &name : range) 
            if (!name.empty()) 
            {
                auto world = std::ranges::find(worlds, name, &::world::name); // @todo reduce iteration.
                result.append((world != worlds.end()) ? 
                    std::format("add_floater|{}|{}|0.5|{}\n", name, shown_visitors(*world), color) : // @note invisible staff are not counted
                    std::format("add_floater|{}|0|0.5|{}\n", name, color));
            }
        return result;
    };

    std::vector<std::string> popular_names{};
    for (const ::world &world : worlds)
        if (!world.nuked && shown_visitors(world) > 0 && !world_jammed(world)) popular_names.emplace_back(world.name); // @note a Signal Jammer (or a nuke) keeps the world off the list

    send_varlist(event.peer, { 
        "OnRequestWorldSelectMenu", 
        std::format(
            "add_filter|\n"
            "add_heading|Top Worlds<ROW2>|\n{}{}"
            "add_heading|My Worlds<CR>|\n{}"
            "add_heading|Recently Visited Worlds<CR>|\n{}",
            "add_floater|wotd_world|\u013B WOTD|0|0.5|3529161471\n", 
            section(popular_names, "3529161471"), 
            section(pPeer->my_worlds, "2147418367"), 
            section(pPeer->recent_worlds, "3417414143")
        ), 
        1
    });
    on::ConsoleMessage(event.peer, std::format("Where would you like to go? (`w{}`` online)", visible_online(*pPeer)));
}