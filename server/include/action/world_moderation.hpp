#pragma once

/*
  WORLD MODERATION - as in Growtopia (wrench menu and commands):

    Kick  (/kick)  : the target dies and respawns at the white door (the checkpoint is ignored)
    Pull  (/pull)  : the target is teleported next to the puller
    World Ban (/ban): the target is thrown out of the world and cannot enter for 1 hour; /uba removes them all
    /kickall       : after 5 s everyone except the owner/those with access/staff
                     goes to the white door; once every 10 minutes
    /unaccess      : the player gives up their own access to all locks in this world

  Permission (Growtopia wiki "World Lock", "Lock"):
    - the owner of the world lock kicks/pulls everyone (those with access included)
    - those with access kick/pull everyone EXCEPT the owner
    - the owner/those with access of an area lock kick/pull only a player standing
      IN THAT AREA
    - World Ban only on a world lock; the owner and those with access cannot be banned
    - players cannot touch staff (moderator/founder); staff can apply it in every
      world to those of lower rank than themselves
*/

enum class world_action : u_char { KICK, PULL, BAN };

/** The reason to show the player if the action cannot be done; empty if it can. */
extern std::string world_action_denied(::world &world, const ::peer &actor, const ::peer &target, world_action what);

/** Applies the action (check the permission first with `world_action_denied`). */
extern void world_kick(ENetEvent &event, ENetPeer &target, ::world &world);
extern void world_pull(ENetEvent &event, ENetPeer &target, ::world &world);
extern void world_ban(ENetEvent &event, ENetPeer &target, ::world &world);

/** Buttons in the wrench menu / commands: permission + application + error bubble. */
extern void try_world_action(ENetEvent &event, ENetPeer &target, world_action what);

/** Commands: /kick /pull /ban /uba /kickall /unaccess */
extern void cmd_world_kick(ENetEvent& event, const std::string_view text);
extern void cmd_world_pull(ENetEvent& event, const std::string_view text);
extern void cmd_world_ban(ENetEvent& event, const std::string_view text);
extern void cmd_world_unban_all(ENetEvent& event, const std::string_view text);
extern void cmd_world_kickall(ENetEvent& event, const std::string_view text);
extern void cmd_unaccess(ENetEvent& event, const std::string_view text);

/** The player in this world (match on the start of the name, case-insensitive); nullptr if none. */
/* `viewer`: whose eyes - an invisible staff member is "not here" for anyone else (nullptr = everyone counts). */
extern ENetPeer *find_in_world(const ::world &world, std::string_view name, const ::peer *viewer = nullptr);
