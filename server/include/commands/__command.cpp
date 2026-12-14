#include "pch.hpp"
#include "action/auction.hpp"
#include "automate/geiger.hpp" // @note /geiger
#include "action/dialog_return/grow_pass.hpp"
#include "onVariant/Action.hpp"
#include "time.hpp"
#include "status.hpp"
#include "action/dialog_return/wrench_menu.hpp"
#include "find.hpp"
#include "warp.hpp"
#include "automate/events.hpp"
#include "automate/world_events.hpp" // @note /worldevent
#include "punch.hpp"
#include "skin.hpp"
#include "sb.hpp"
#include "who.hpp"
#include "me.hpp"
#include "news.hpp"
#include "weather.hpp"
#include "ghost.hpp"
#include "invis.hpp"
#include "home.hpp"
#include "moderate.hpp"
#include "mods.hpp"
#include "rules.hpp"
#include "msg.hpp"
#include "world_admin.hpp"
#include "renderworld.hpp"
#include "action/trade.hpp"
#include "action/friends.hpp"
#include "action/world_moderation.hpp"
#include "__command.hpp"

/* emote commands all dispatch to on::Action. listed once here so the
 * cmd_pool registration and the /help text stay in sync automatically.
 * The client (4.19) animates the OnAction ones; the faces (/smile /cry /sad
 * /mad /wink) come from the emoticon in a talk bubble, as when typed (:'( ...).
 * /march has no animation in this client, so it is not offered. */
static constexpr std::string_view emotes[]{
    "wave", "dance", "dance2", "dab", "love", "kiss", "sleep", "yes", "no", "omg",
    "idk", "shrug", "furious", "rolleyes", "eyeroll", "foldarms", "fa", "stubborn", "fold",
    "sassy", "facepalm", "fp", "smh", "shy", "grumpy", "troll", "cheer", "laugh", "lol",
    "smile", "cry", "sad", "mad", "wink"
};

std::string_view emote_prefix(std::string_view word)
{
    /* Growtopia: "/lovebug" still runs /love - the longest emote the word starts with */
    std::string_view best{};
    for (std::string_view emote : emotes)
        if (emote.size() >= 3 && word.starts_with(emote) && emote.size() > best.size()) best = emote; // @note "/noname" is not "/no": two-letter emotes need the exact word
    return best;
}

/* named commands, shown in /help (Growtopia lists the bare names, no usage hints) */
static constexpr std::array<std::string_view, 48> named_help{
    "/?", "/help", "/msg", "/r", "/me", "/ignore", "/trade", "/friends", "/status", "/stats", "/time", "/who", "/news", "/rules", "/mods",
    "/growpass", "/sb", "/bc", "/cb", "/sethome", "/home", "/renderworld",
    "/pull", "/kick", "/ban", "/uba", "/uban", "/kickall", "/unaccess",
    "/staff", "/warp", "/ghost", "/invis", "/serverban", "/serverunban", "/mute", "/unmute", "/serverkick",
    "/nuke", "/unnuke", "/clearworld", "/resetworld", "/droplog", "/find", "/punch", "/skin", "/weather", "/event"
};


std::array<std::string_view, 19> cmd_requires_arg{
    "msg", "r", "sb", "bc", "cb", "warp", "punch", "skin", "me", "weather",
    "serverban", "serverunban", "mute", "unmute", "serverkick",
    "trade", "kick", "pull", "ban"
};

/*
  Muting covers these commands too.

  `/me` and `/sb` are other forms of speech; if a muted player cannot type in chat
  but can still shout from here, the mute does nothing.
*/
std::array<std::string_view, 6> cmd_is_speech{ "me", "sb", "bc", "cb", "msg", "r" };

/*
  PERMISSION TABLE.

  No command used to have a rank check: `/find` gave ANY player 200 of any item
  they wanted (World Lock, Diamond Lock...) - the economy and the market would
  have collapsed with one command. `/ghost` let you walk through walls, `/punch`
  and `/skin` changed your look without owning the item, and `/weather` was fake
  weather on the screen of whoever typed it. All of them now depend on the rank
  on the site.
*/
std::unordered_map<std::string_view, ::role> cmd_min_role{
    {"serverban", MODERATOR}, {"serverunban", MODERATOR}, {"mute", MODERATOR},
    {"unmute", MODERATOR}, {"serverkick", MODERATOR},
    {"warp", MODERATOR}, {"ghost", MODERATOR}, {"invis", MODERATOR}, {"staff", MODERATOR},
    {"nuke", MODERATOR}, {"unnuke", MODERATOR}, {"clearworld", MODERATOR}, {"resetworld", MODERATOR},
    {"find", MODERATOR}, {"droplog", MODERATOR}, {"event", MODERATOR}, {"worldevent", MODERATOR}, {"punch", DEVELOPER}, {"skin", DEVELOPER}, {"weather", DEVELOPER},
    {"geiger", DEVELOPER}, // @note where this world's radioactive source is (automate/geiger.cpp)
    {"endauction", MODERATOR}, // @note ends this world's auction now (action/auction.cpp)
};

bool can_use_command(::role r, std::string_view command)
{
    const auto it = cmd_min_role.find(command);
    return it == cmd_min_role.end() || r >= it->second;
}

/* if you plan to use this outside of this file, please include in __command.hpp (^-^) - and just make it a void. */
auto help_return = [](ENetEvent& event, const std::string_view text) 
{
    /* The list depends on the player's rank: commands they cannot use are not shown. */
    const ::peer &p = *static_cast<::peer*>(event.peer->data);
    const ::role r = (::role)p.role;
    std::string list{};
    for (std::string_view entry : named_help)
        if (can_use_command(r, entry.substr(1)) || (entry == "/warp" && supporter_tier(p) >= SUPER_SUPPORTER))
            list += std::format("{}{}", list.empty() ? "" : " ", entry);
    for (std::string_view emote : emotes)
        list += std::format(" /{}", emote);

    send_action(*event.peer, "log", std::format("msg|>> Commands: {} \0", list));
};

std::unordered_map<std::string_view, std::function<void(ENetEvent&, const std::string_view)>> cmd_pool = []
{
    std::unordered_map<std::string_view, std::function<void(ENetEvent&, const std::string_view)>> pool
    {
        {"help", help_return },
        {"?", help_return },
        {"time", &command::time}, // @note namespace is to prevent mismatching C time
        {"status", &status},
        {"ignore", &cmd_ignore},
        {"stats", &stats},
        {"droplog", &droplog},
        {"geiger", &cmd_geiger},
        {"event", &cmd_event}, // @note staff: open or close the event worlds (automate/events.cpp)
        {"worldevent", &cmd_worldevent}, // @note staff: a surprise world event here now (automate/world_events.cpp)
        {"msg", &msg},
        {"friends", [](ENetEvent &event, const std::string_view) { action::friends(event, ""); }}, // @note Growtopia: opens the friends menu
        {"r", &reply},
        {"find", &find},
        {"warp", &warp},
        {"punch", &punch},
        {"skin", &skin},
        {"sb", &sb},
        {"bc", &bc},
        {"cb", &cb},
        {"who", &who},
        {"mods", &mods},
        {"me", &me},
        {"news", &news},
        {"rules", &rules},
        {"weather", &weather},
        {"ghost", &ghost},
        {"invis", &invis},
        {"sethome", &sethome},
        {"home", &home},
        {"staff", &staff},
        /* Server-wide (staff only) - these used to be /ban /unban /kick; those names are now world commands (Growtopia) */
        {"serverban", &ban},
        {"serverunban", &unban},
        {"mute", &mute},
        {"unmute", &unmute},
        {"serverkick", &kick},
        /* Trade and world moderation (Growtopia) */
        {"trade", &cmd_trade},
        {"growpass", &cmd_growpass},
        {"kick", &cmd_world_kick},
        {"pull", &cmd_world_pull},
        {"ban", &cmd_world_ban},
        {"uba", &cmd_world_unban_all},
        {"uban", &cmd_world_unban_all},
        {"kickall", &cmd_world_kickall},
        {"unaccess", &cmd_unaccess},
        {"renderworld", &cmd_renderworld}, // @note the owner puts a picture of the world on the website
        /* Staff world tools (world_admin.cpp) */
        {"nuke", &cmd_nuke},
        {"unnuke", &cmd_unnuke},
        {"clearworld", &cmd_clearworld},
        {"resetworld", &cmd_resetworld},
        {"endauction", &cmd_endauction}
    };

    for (std::string_view emote : emotes)
        pool.emplace(emote, &on::Action);

    return pool;
}();
