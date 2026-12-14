#pragma once

namespace action
{
    /**
     * Enters `world_name` (or the header's `name`). With `door_id`, through a
     * door whose destination is "WORLD:ID": the player appears on the door
     * with that ID (Growtopia) - still respawning at the Main Door.
     */
    extern void join_request(ENetEvent& event, const std::string& header, const std::string_view world_name, const std::string_view door_id = {});
}

/**
 * Why `p` may not enter `world` right now - nuked, World-Banned (1 hour,
 * only staff pass) or below the minimum level - as Growtopia's console line;
 * empty when they may enter. Every way into a world goes through this.
 */
extern std::string world_entry_refusal(const ::world &world, const ::peer &p);

/**
 * The same check by world name, for paths that must decide before the player
 * leaves the current world (doors to another world): an unloaded world is
 * read from the database (and dropped again if the entry is refused).
 */
extern std::string world_entry_check(const std::string &name, const ::peer &p);
