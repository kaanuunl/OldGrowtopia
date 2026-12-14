#include "pch.hpp"
#include <fstream>

#include "shouhin.hpp"
#include "automate/events.hpp"

std::vector<std::pair<short, shouhin>> shouhin_tachi{};

void parse_store()
{
    std::ifstream file("resources/store.txt");
    for (std::string line; std::getline(file, line); )
    {
        if (line.empty() || line.starts_with("#")) continue; // @note '#' initiates a comment
        std::vector<std::string> pipes = readch(line, '|');
        if (pipes.size() < 9) continue;
        const short tab = (short)stoi(pipes[0]);
        ::shouhin shouhin{
            .btn = pipes[1],
            .name = pipes[2],
            .rttx = pipes[3],
            .description = pipes[4],
            .tex1 = pipes[5].front(),
            .tex2 = pipes[6].front(), // @todo
        };
        if (pipes[7].starts_with("v")) { shouhin.currency = ::currency::VOUCHERS; shouhin.cost = stoi(pipes[7].substr(1)); }
        else
        {
            shouhin.cost = stoi(pipes[7]);
            if (tab == 5) shouhin.currency = ::currency::GROWTOKENS; // @note negative costs on the Grow Tokens tab
        }
        if (pipes.size() > 9)
            for (const std::string &flag : readch(pipes[9], ','))
            {
                if (flag == "once") shouhin.once = true;
                else if (flag == "soon") shouhin.soon = true;
                else if (flag.starts_with("event:")) shouhin.event = event_by_key(std::string_view{flag}.substr(6));
            }
        for (std::string &entry : readch(pipes[8], ','))
        {
            if (entry.empty()) continue;
            if (entry.front() == '?') // @note ?k[*c]:id/id/...
            {
                const std::size_t colon = entry.find(':');
                if (colon == std::string::npos) continue;
                const std::string head = entry.substr(1, colon - 1);
                ::random_pick pick{};
                const std::size_t star = head.find('*');
                pick.picks = stoi(head.substr(0, star));
                if (star != std::string::npos) pick.each = (short)stoi(head.substr(star + 1));
                for (const std::string &id : readch(entry.substr(colon + 1), '/')) if (!id.empty()) pick.pool.emplace_back((short)stoi(id));
                if (!pick.pool.empty() && pick.picks > 0) shouhin.picks.emplace_back(std::move(pick));
                continue;
            }
            std::vector<std::string> co = readch(entry, ':'); // @note 'co' short for colon
            if (co.size() == 2) shouhin.items.emplace_back(stoi(co[0]), stoi(co[1]));
        }
        shouhin_tachi.emplace_back(tab, shouhin);
    }
}

const shouhin *find_shouhin(const std::string &btn)
{
    for (const auto &[tab, product] : shouhin_tachi) if (product.btn == btn) return &product;
    return nullptr;
}
