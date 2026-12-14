#pragma once

/** /msg <player> <text>: a private message (Growtopia). */
extern void msg(ENetEvent& event, const std::string_view text);

/** /r <text>: answers the last private message. */
extern void reply(ENetEvent& event, const std::string_view text);
