#pragma once

namespace action
{
    extern void input(ENetEvent& event, const std::string& header);
}

/** Duct-taped speech (Growtopia): each word becomes a run of m's and f's. */
extern std::string muffle(const std::string &text);
