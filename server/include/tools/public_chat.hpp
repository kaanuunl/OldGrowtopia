#pragma once
#include <string_view>

namespace public_chat
{
    enum class kind { world, action, broadcast };
    // Call only AFTER an accepted public message has been broadcast. Never raw input or /msg.
    void record(const ::peer &player, std::string_view text, kind type = kind::world);
    void tick(bool flush = false);
}
