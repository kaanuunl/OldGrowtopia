#pragma once

#include <string>

#include "database/peer.hpp"

/*
    Role colours - THE SAME TABLE AS THE SITE.

    Authority is decided on the site and reaches the game with a signed token.
    The colour must come from there too, otherwise the player sees one colour
    on the site and another in the game.

        site #ffffff (white)   ->  `w   PLAYER
        site #ebb7ff (purple)  ->  `5   ADMIN
        site #ff9445 (orange)  ->  `8   DEVELOPER
        site #000000 (black)   ->  `b   FOUNDER (the OldGrowtopia system account)

    The site uses the exact colour from the client's palette (game/roles.ts).
    `8 is NOT black, it is ORANGE; the founder was written with it for a
    while. `0 is not black either, it means "return to default".

    Staff names start with `@` - so who is staff can be seen at a glance.
*/

/** Maps the role name on the site to the game's numeric role. */
::role site_role_to_game(const std::string& site_role);

/** The colour code of the role: PLAYER `w, MODERATOR `5, DEVELOPER `8 (orange). */
char role_color(::role r);

/** Name prefix of the role: "@" for staff, empty for players. */
const char* role_prefix(::role r);

/**
 * Name as shown in the game - the name tag, the player list and the chat should match.
 *
 * Example: for DEVELOPER  `8@Founder``
 */
std::string colored_name(const std::string& growid, ::role r);

/**
 * Writes the chat text in the role's colour.
 *
 * The name is coloured by `colored_name` but it resets the colour at the end
 * (``); if a colour code is not put at the start of the text too, the rest of
 * the message returns to the default colour. So that the founder's line is
 * dark FROM START TO END.
 */
std::string colored_message(const std::string& text, ::role r);

/*
  TITLES - the Title menu in Growtopia (wrench > Title).

  How the client (2026 version) draws a title, from the client code:
    - NAME : the name text. If the name ends with " of Legend``", the client
             draws the Legendary Orb flag and the large name itself; the "Dr."
             prefix is part of the name
    - FLAG : `OnCountryState` flag: maxLevel (glowing blue name), doctor
             (red name), ccBadge / ttBadge (blue / TikTok tick), master,
             donor, euphoriaTitle
    - ICON : second argument of `OnNameChanged` / `titleIcon|` JSON of OnSpawn:
             {"PlayerWorldID":netid,"TitleIconID":item,"RenderType":r}.
             r = 0 on both sides of the name, 1 on its left. The client has
             room for only one title icon: only one ICON title at a time
    - COLOR: name coloured letter by letter (Grow4Good pastel + g4g flag, Party
             Animal purple-yellow-green). Only one COLOR title at a time

  Staff can use all titles; a player's only title is the Level 125 Title
  that arrives at level 125.
*/
namespace title
{
    enum : int
    {
        LEGEND        = 1 << 0,
        DOCTOR        = 1 << 1,
        MENTOR        = 1 << 2,
        GROW4GOOD     = 1 << 3,
        MAX_LEVEL     = 1 << 4,
        THANKSGIVING  = 1 << 6,
        CC_BADGE      = 1 << 7,
        TT_BADGE      = 1 << 8,
        MASTER        = 1 << 9,
        DONOR         = 1 << 10,
        EUPHORIA      = 1 << 11,
        OLD_TIMER     = 1 << 12,
        PARTY_ANIMAL  = 1 << 13,
        ROYAL_GOLD    = 1 << 14,
        ROYAL_SILVER  = 1 << 15,
        ROYAL_BRONZE  = 1 << 16,
        AWARD_WINNING = 1 << 17,
        ROYAL_WINTER  = 1 << 18,
        PBL_ORGANIZER = 1 << 19,
        PBL_MODERATOR = 1 << 20,

        CONFIGURED    = 1 << 30  // @note the player saved the Title menu at least once (Level 125 is on by default)
    };
    enum kind : u_char { NAME, FLAG, ICON, COLOR };
    struct entry { int bit; const char *id; const char *label; kind how; const char *flag; short icon; int render; };
    inline constexpr entry all[] = {
        { LEGEND,        "legend",       "`9Legendary Title`` (of Legend)",         NAME,  "",              0,     0 },
        { MAX_LEVEL,     "maxlevel",     "`1Level 125 Title``",                     FLAG,  "maxLevel",      0,     0 },
        { DOCTOR,        "doctor",       "`4Dr. Title``",                           FLAG,  "doctor",        0,     0 },
        { MENTOR,        "mentor",       "`2Mentor Title``",                        ICON,  "",              9472,  1 },
        { GROW4GOOD,     "grow4good",    "`!Grow4Good Title``",                     COLOR, "",              0,     0 },
        { CC_BADGE,      "ccbadge",      "`eContent Creator Badge``",               FLAG,  "ccBadge",       0,     0 },
        { TT_BADGE,      "ttbadge",      "`wTikTok Creator Badge``",                FLAG,  "ttBadge",       0,     0 },
        { THANKSGIVING,  "thanksgiving", "`6Thanksgiving Title``",                  ICON,  "",              10320, 0 },
        { OLD_TIMER,     "oldtimer",     "`o10-Year Anniversary Title``",           ICON,  "",              4370,  0 },
        { PARTY_ANIMAL,  "partyanimal",  "`5Party `9Animal `2Title``",              COLOR, "",              0,     0 },
        { ROYAL_GOLD,    "royalgold",    "`9Gold Grow Royal of the Month Title``",  ICON,  "",              14408, 0 },
        { ROYAL_SILVER,  "royalsilver",  "`7Silver Grow Royal of the Month Title``",ICON,  "",              14410, 0 },
        { ROYAL_BRONZE,  "royalbronze",  "`8Bronze Grow Royal of the Month Title``",ICON,  "",              14412, 0 },
        { AWARD_WINNING, "awardwinning", "`9Award-Winning Title``",                 ICON,  "",              15114, 0 },
        { ROYAL_WINTER,  "royalwinter",  "`1Royal Winter Title``",                  ICON,  "",              15856, 0 },
        { PBL_ORGANIZER, "pblorganizer", "`2Pet Battle League Organizer``",         ICON,  "",              15478, 1 },
        { PBL_MODERATOR, "pblmoderator", "`2Pet Battle League Moderator``",         ICON,  "",              15480, 1 },
        { MASTER,        "master",       "`5Master Title``",                        FLAG,  "master",        0,     0 },
        { DONOR,         "donor",        "`eDonor Title``",                         FLAG,  "donor",         0,     0 },
        { EUPHORIA,      "euphoria",     "`pEuphoria Title``",                      FLAG,  "euphoriaTitle", 0,     0 },
    };
}

/** Titles the player owns: staff all of them, players the Level 125 Title at level 125. */
int owned_titles(const ::peer &p);

/** Visible titles (enabled and owned). */
int effective_titles(const ::peer &p);

/** Name with title and role colour for the name tag and chat (Dr., letter colours, of Legend). */
std::string titled_name(const ::peer &p);

/** Title icon JSON (2nd argument of OnNameChanged, titleIcon| of OnSpawn); empty if there is no icon title. */
std::string title_json(const ::peer &p);

/**
 * Name in chat/console lines: if the name tag has no colour code (a player) it
 * is painted white - so that in lines like "<name entered>" the name does not
 * take the surrounding colour.
 */
std::string chat_name(const ::peer &p);

/**
 * Name tag in a world: staff get the titled role name everywhere; a player gets
 * dark green (`2) if they own the world, light green (`^) if they have access,
 * otherwise the titled name.
 */
std::string display_name_in(const ::peer &p, const ::world *world);

/** Readable name of the role (next to the name in system lines), as the site names it: Founder / Developer / Moderator. */
const char* role_label(::role r);
