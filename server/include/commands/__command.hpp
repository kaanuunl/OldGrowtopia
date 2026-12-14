#pragma once

#include <unordered_map>

extern std::array<std::string_view, 19> cmd_requires_arg;

/** Commands that count as speech - a muted player cannot use them. */
extern std::array<std::string_view, 6> cmd_is_speech;

extern std::unordered_map<std::string_view, std::function<void(ENetEvent&, const std::string_view)>> cmd_pool;


/**
 * Minimum rank of each command - THE SAME AS THE PERMISSION TABLE ON THE SITE.
 *
 *   PLAYER     everyone: help, time, who, /me, gazette, /sb, emotes
 *   MODERATOR  ADMIN on the site: moderation, /warp, /ghost
 *   DEVELOPER  founder: item creation (/find) and test tools
 *
 * A command that is not in the table is open to everyone.
 */
extern std::unordered_map<std::string_view, ::role> cmd_min_role;

/** Whether the player is allowed to use this command. */
bool can_use_command(::role r, std::string_view command);

/** The emote a word starts with ("lovebug" -> "love"), empty if none: Growtopia runs it. */
std::string_view emote_prefix(std::string_view word);
