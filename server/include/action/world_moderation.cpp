#include "pch.hpp"
#include <ctime>

#include "tools/site_role.hpp"
#include "tools/security.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/NameChanged.hpp"
#include "action/quit_to_exit.hpp"
#include "action/respawn.hpp"
#include "automate/scheduler.hpp"

#include "world_moderation.hpp"

namespace
{
    constexpr u_int WORLD_BAN_SECONDS = 60u * 60u;   // @note Growtopia: 1 hour
    constexpr std::time_t KICKALL_COOLDOWN = 10 * 60; // @note Growtopia: 10 minutes

    ::world *world_of(const ::peer &p)
    {
        if (p.netid == 0) return nullptr;
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it != worlds.end() ? &*it : nullptr;
    }

    /*
      Kick, pull, World Ban, /uba and /kickall answer in the CONSOLE only, as in
      Growtopia - never a talk bubble over anyone's head. A bubble used to pop
      over the moderator (and over the one being refused) for every action.
    */
    void tell(ENetPeer *p, const std::string &text)
    {
        if (!p || !p->data) return;
        on::ConsoleMessage(p, text);
    }

    /* The console line everyone in the world reads. */
    void announce(const ::world &world, const ::peer &actor, const std::string &text)
    {
        peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, text); });
    }

    bool contains(const auto &list, int uid)
    {
        return std::ranges::find(list, uid) != list.end();
    }

    /* The tile the player stands on (the centre of the character). */
    ::pos standing_tile(const ::peer &p)
    {
        return ::pos{ (int)std::floor((p.pos.x + 16.0f) / 32.0f), (int)std::floor((p.pos.y + 16.0f) / 32.0f) };
    }

    std::string lower(std::string_view s)
    {
        std::string out{ s };
        std::ranges::transform(out, out.begin(), [](u_char c) { return (char)std::tolower(c); });
        return out;
    }

    /* "kick Name" -> "Name" */
    std::string argument(std::string_view text)
    {
        const std::size_t space = text.find(' ');
        if (space == std::string_view::npos) return {};
        std::string_view rest = text.substr(space + 1);
        while (!rest.empty() && rest.front() == ' ') rest.remove_prefix(1);
        const std::size_t end = rest.find(' ');
        return std::string{ rest.substr(0, end) };
    }

    /* Send to the white door: the checkpoint is ignored (Growtopia /kick). */
    void send_to_door(ENetPeer &target, const ::world &world)
    {
        ::peer *other = static_cast<::peer*>(target.data);
        other->rest_pos = world.spawn;
        ENetEvent fake{ .peer = &target };
        action::respawn(fake, "");
    }
}

ENetPeer *find_in_world(const ::world &world, std::string_view name, const ::peer *viewer)
{
    const std::string want = lower(name);
    if (want.empty()) return nullptr;
    ENetPeer *exact = nullptr, *prefix = nullptr;
    int prefixes = 0;
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        const ::peer *other = static_cast<::peer*>(p.data);
        if (viewer && hidden_from(*other, *viewer)) return; // @note an invisible staff member is not found by name
        const std::string have = lower(other->growid);
        if (have == want) exact = &p;
        else if (have.starts_with(want)) { prefix = &p; ++prefixes; }
    });
    return exact ? exact : (prefixes == 1 ? prefix : nullptr);
}

std::string world_action_denied(::world &world, const ::peer &actor, const ::peer &target, world_action what)
{
    if (actor.user_id == target.user_id)
        switch (what)
        {
            case world_action::KICK: return "You give yourself a solid boot to the backside. But what did that really accomplish?";
            case world_action::PULL: return "Ouch!";
            case world_action::BAN:  return "You are banned from banning yourself!";
        }

    /*
      Nobody - staff included - World Bans the owner or someone with access to
      the World Lock (Growtopia). Staff could, and the ban never held: entry
      lets the owner and access holders in, so the "banned" player walked
      straight back in.
    */
    if (what == world_action::BAN && world.owner != 0 && (target.user_id == world.owner || contains(world.access, target.user_id)))
        return "You can't ban the owner or anyone with access to the `$World Lock``.";

    /* Staff in every world, against a rank lower than their own */
    if (actor.role >= MODERATOR)
        return (target.role >= actor.role) ? "You can't do that to someone of equal or higher rank." : std::string{};
    if (target.role >= MODERATOR) return "`4You can't do that to a moderator!``";

    const bool owner = world.owner != 0 && world.owner == actor.user_id;
    const bool admin = world.owner != 0 && contains(world.access, actor.user_id);

    if (what == world_action::BAN)
    {
        if (!owner && !admin) return "You need access to this world's `$World Lock`` to ban people.";
        if (target.user_id == world.owner || contains(world.access, target.user_id))
            return "You can't ban the owner or anyone with access to the `$World Lock``.";
        return {};
    }

    const char *verb = (what == world_action::KICK) ? "kick" : "pull";
    if (owner) return {}; // @note the owner can act on everyone (those with access included)
    if (admin)
        return (target.user_id == world.owner) ? std::format("You can't {} the owner of this world!", verb) : std::string{};

    /* Area lock: only a player standing in the area it controls */
    const ::pos at = standing_tile(target);
    if (const ::area_lock *area = area_lock_at(world, (int)at.x, (int)at.y);
        area && (area->owner == actor.user_id || contains(area->access, actor.user_id)))
    {
        if (target.user_id == area->owner || (world.owner != 0 && target.user_id == world.owner))
            return std::format("You can't {} the owner of this area!", verb);
        return {};
    }
    return std::format("You can only {} people standing in an area you control.", verb);
}

void world_kick(ENetEvent &event, ENetPeer &target, ::world &world)
{
    const ::peer *actor = static_cast<::peer*>(event.peer->data);
    const ::peer *other = static_cast<::peer*>(target.data);
    /* Growtopia's line (Med, GTPS captures): "<actor> kicks <target>!" - a ghost's name never shows */
    announce(world, *actor, actor->silent ? std::format("`o{}`o was kicked!``", other->growid)
                                          : std::format("{} `4kicks `o{}`o!``", actor->display_growid, other->growid));
    /* "Instantly kills" (Growtopia): everyone sees the death, not only the kicked player */
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        if (&p != &target) send_varlist(&p, { "OnKilled" }, other->netid);
    });
    send_to_door(target, world);
}

void world_pull(ENetEvent &event, ENetPeer &target, ::world &world)
{
    const ::peer *actor = static_cast<::peer*>(event.peer->data);
    ::peer *other = static_cast<::peer*>(target.data);
    other->pos = actor->pos; // @note access/distance checks are done against the new position
    send_varlist(&target, { "OnSetPos", CL_Vec2f{ actor->pos.x, actor->pos.y } }, other->netid);
    announce(world, *actor, actor->silent ? std::format("`o{}`o was pulled!``", other->growid)
                                          : std::format("{} `5pulls `o{}`o!``", actor->display_growid, other->growid));
    send_varlist(&target, { "OnTextOverlay", actor->role >= MODERATOR ? std::string{"You were summoned by a mod"}
                                                                       : std::format("You were pulled by {}", actor->display_growid) });
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        send_varlist(&p, { "OnPlayPositioned", "audio/object_spawn.wav" }, other->netid);
    });
}

void world_ban(ENetEvent &event, ENetPeer &target, ::world &world)
{
    const ::peer *actor = static_cast<::peer*>(event.peer->data);
    const ::peer *other = static_cast<::peer*>(target.data);

    std::erase_if(world.bans, [&](const ::world::world_ban &b) { return b.uid == other->user_id; });
    world.bans.push_back({ other->user_id, (u_int)std::time(nullptr) + WORLD_BAN_SECONDS });

    world.save();
    /* Growtopia (Med, two GTPS captures agree): the world's line, the repair sound, and the actor's own line */
    announce(world, *actor, actor->silent ? std::format("`o{} was `4world banned`o from `w{}`o!``", other->growid, world.name)
                                          : std::format("{} `4world bans `o{} from `w{}`o!``", actor->display_growid, other->growid, world.name));
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) { send_varlist(&p, { "OnPlayPositioned", "audio/repair.wav" }, other->netid); });
    on::ConsoleMessage(event.peer, std::format("You've banned {}`` from `w{}`` for one hour.  You can also type `#/uba`` to unban him/her early.", other->growid, world.name));
    on::ConsoleMessage(&target, std::format("`4You've been banned from `w{}`` for 1 hour.``", world.name));

    /* Leaves the world - `world` must not be used after this (it is dropped from memory if the last visitor goes) */
    ENetEvent fake{ .peer = &target };
    action::quit_to_exit(fake, "", false);
}

void try_world_action(ENetEvent &event, ENetPeer &target, world_action what)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::peer *other = static_cast<::peer*>(target.data);
    ::world *world = world_of(*pPeer);
    if (!world || !other || other->netid == 0 || other->recent_worlds.back() != world->name) return;

    if (const std::string denied = world_action_denied(*world, *pPeer, *other, what); !denied.empty())
        return tell(event.peer, denied);

    const std::string target_name = other->growid;
    const std::string world_name = world->name;

    switch (what)
    {
        case world_action::KICK: world_kick(event, target, *world); break;
        case world_action::PULL: world_pull(event, target, *world); break;
        case world_action::BAN:  world_ban(event, target, *world); break;
    }
    const char *kind = what == world_action::KICK ? "WORLD_KICK" : what == world_action::PULL ? "WORLD_PULL" : "WORLD_BAN";
    security_record(*event.peer, kind, std::format("target={}; world={}", target_name, world_name), true);
}

namespace
{
    void by_name(ENetEvent &event, std::string_view text, world_action what, const char *usage)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        ::world *world = world_of(*pPeer);
        if (!world) return;
        const std::string name = argument(text);
        if (name.empty()) return on::ConsoleMessage(event.peer, std::format("Usage: `${}``", usage));
        ENetPeer *target = find_in_world(*world, name, pPeer);
        if (!target) return on::ConsoleMessage(event.peer, std::format("`4Oops:`` there's nobody called `w{}`` in this world.", name));
        try_world_action(event, *target, what);
    }
}

void cmd_world_kick(ENetEvent& event, const std::string_view text) { by_name(event, text, world_action::KICK, "/kick <player>"); }
void cmd_world_pull(ENetEvent& event, const std::string_view text) { by_name(event, text, world_action::PULL, "/pull <player>"); }
void cmd_world_ban(ENetEvent& event, const std::string_view text)  { by_name(event, text, world_action::BAN,  "/ban <player>"); }

void cmd_world_unban_all(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::world *world = world_of(*pPeer);
    if (!world) return;
    if (!world->owner) return tell(event.peer, "This only works in `$World Locked`` worlds.");
    if (!world_staff_override(*world, *pPeer) && !has_world_access(*world, *pPeer))
        return tell(event.peer, "You need access to this world's `$World Lock`` to do that.");

    world->bans.clear();
    world->save();
    tell(event.peer, std::format("`2You unbanned everyone from `w{}``.``", world->name));
}

void cmd_world_kickall(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::world *world = world_of(*pPeer);
    if (!world) return;
    const bool staff = world_staff_override(*world, *pPeer); // @note not in the world of an equal or higher rank
    if (!world->owner && !staff) return tell(event.peer, "This only works in `$World Locked`` worlds.");
    if (!staff && !has_world_access(*world, *pPeer))
        return tell(event.peer, "You need access to this world's `$World Lock`` to do that.");

    const std::time_t now = std::time(nullptr);
    if (!staff && now < world->kickall_ready)
        return tell(event.peer, std::format("`4/kickall is recharging``, try again in {} minute(s).", (world->kickall_ready - now + 59) / 60));
    world->kickall_ready = now + KICKALL_COOLDOWN;

    announce(*world, *pPeer, pPeer->silent ? std::string{"`4Everyone is being kicked out in 5 seconds!``"}
                                           : std::format("`4{} is kicking everyone out in 5 seconds!``", pPeer->growid));

    /* After 5 seconds: everyone except the owner, those with access and staff goes to the white door */
    const std::string name = world->name, actor = pPeer->growid;
    const bool hidden = pPeer->silent;
    scheduler::after(5, [name, actor, hidden]
    {
        auto it = std::ranges::find(worlds, name, &::world::name);
        if (it == worlds.end()) return;
        ::world &w = *it;
        auto *initiator = find_in_world(w, actor);
        if (!initiator) return;
        auto *admin = static_cast<::peer*>(initiator->data);
        if (!world_staff_override(w, *admin) && !has_world_access(w, *admin)) return;
        int kicked = 0;
        peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            const ::peer *other = static_cast<::peer*>(p.data);
            if (other->role >= MODERATOR || has_world_access(w, *other)) return;
            send_to_door(p, w);
            ++kicked;
        });
        const std::string msg = hidden ? std::format("`4Everyone was kicked out!`` ({} player{})", kicked, kicked == 1 ? "" : "s")
                                       : std::format("`4{} kicked everyone out!`` ({} player{})", actor, kicked, kicked == 1 ? "" : "s");
        peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, msg); });
    });
}

void cmd_unaccess(ENetEvent& event, const std::string_view text)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    ::world *world = world_of(*pPeer);
    if (!world) return;

    std::vector<::pos> changed{};
    if (world->owner && world->owner != pPeer->user_id && contains(world->access, pPeer->user_id))
    {
        for (int &slot : world->access) if (slot == pPeer->user_id) slot = 0;
        for (u_short i = 0; const ::block &b : world->blocks)
        {
            if (b.fg != 0 && id_to_item(b.fg).type == type::LOCK && !is_tile_lock(b.fg)) changed.push_back(::pos{ i % 100, i / 100 });
            ++i;
        }
    }
    for (::area_lock &lock : world->area_locks)
    {
        if (lock.owner == pPeer->user_id || !contains(lock.access, pPeer->user_id)) continue;
        std::erase(lock.access, pPeer->user_id);
        changed.push_back(lock.pos);
    }
    if (changed.empty()) return tell(event.peer, "You don't have access to anyone's locks here.");

    for (const ::pos &at : changed)
    {
        ::block &b = world->blocks[cord(at.x, at.y)];
        send_tile_update(event, ::gamePacket{ .id = b.fg, .punch = at }, b, *world);
    }
    pPeer->display_growid = display_name_in(*pPeer, world);
    on::NameChanged(event);
    const std::string msg = std::format("`w{}`` removed their access from all locks in this world.", pPeer->growid);
    if (pPeer->silent) return on::ConsoleMessage(event.peer, msg); // @note a ghost's name never shows
    peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) { on::ConsoleMessage(&p, msg); });
}
