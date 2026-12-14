#include "pch.hpp"

#include "site_role.hpp"
#include "action/dialog_return/grow_pass.hpp" // @note grow_royal_place()

::role site_role_to_game(const std::string& site_role)
{
    if (site_role == "FOUNDER")   return ::FOUNDER;
    if (site_role == "DEVELOPER") return ::DEVELOPER;
    if (site_role == "ADMIN")     return ::MODERATOR;
    return ::PLAYER;
}

char role_color(::role r)
{
    switch (r)
    {
        case ::FOUNDER:   return 'b'; /* black: the OldGrowtopia system account (#000000 on the site) */
        case ::DEVELOPER: return '8'; /* orange since 2026-10-31 (the site uses #ff9445) */
        case ::MODERATOR: return '5'; /* purple, #ebb7ff on the site */
        default:          return 'w'; /* white */
    }
}

const char* role_prefix(::role r)
{
    return (r == ::PLAYER) ? "" : "@";
}

std::string colored_name(const std::string& growid, ::role r)
{
    return std::format("`{}{}{}``", role_color(r), role_prefix(r), growid);
}

/* Last season's Grow Pass Leaderboard: 1st Gold, 2nd Silver, 3rd Bronze Grow Royal of the Month Title (grow_pass.cpp) */
static int grow_royal_title(const ::peer &p)
{
    switch (grow_royal_place(p))
    {
        case 1: return title::ROYAL_GOLD;
        case 2: return title::ROYAL_SILVER;
        case 3: return title::ROYAL_BRONZE;
        default: return 0;
    }
}

int owned_titles(const ::peer &p)
{
    if ((::role)p.role >= ::MODERATOR)
    {
        int every = 0;
        for (const title::entry &e : title::all) every |= e.bit;
        return every;
    }
    return ((p.level[0] >= 125) ? title::MAX_LEVEL : 0) | (p.profile.legend_title ? title::LEGEND : 0) // @note the Legendary Title: Quest For Honor
         | grow_royal_title(p);                                                                          // @note last season's Grow Pass Leaderboard top three
}

int effective_titles(const ::peer &p)
{
    int t = p.titles & ~title::CONFIGURED;
    if (!(p.titles & title::CONFIGURED) && p.level[0] >= 125) t |= title::MAX_LEVEL; // @note the level 125 title is on by default
    if (!(p.titles & title::CONFIGURED)) t |= grow_royal_title(p);                   // @note so is a Grow Royal of the Month Title
    t &= owned_titles(p);

    /* The client has room for only one title icon and one letter colour: the first enabled one in the list wins */
    bool icon = false, color = false;
    for (const title::entry &e : title::all)
    {
        if (!(t & e.bit)) continue;
        if (e.how == title::ICON)  { if (icon)  t &= ~e.bit; icon = true; }
        if (e.how == title::COLOR) { if (color) t &= ~e.bit; color = true; }
    }
    return t;
}

std::string titled_name(const ::peer &p)
{
    const ::role r = (::role)p.role;
    const int t = effective_titles(p);

    /*
      A player's name goes WITHOUT a COLOR CODE: the client draws an uncoloured
      name in white and makes it glow blue with the Level 125 Title
      (|maxLevel). If the name was painted with `w, that code overrode the
      client's title colour.
    */
    if (r == ::PLAYER) return p.growid;

    std::string letters = p.growid;
    if (t & (title::GROW4GOOD | title::PARTY_ANIMAL))
    {
        /* Grow4Good: each letter a different pastel colour. Party Animal: purple, yellow, green repeating. */
        static constexpr char pastel[] = { '!', '@', '$', '^', '&', 'p', '3' };
        static constexpr char party[]  = { '5', '9', '2' };
        const bool g4g = t & title::GROW4GOOD;
        letters.clear();
        for (size_t i = 0; i < p.growid.size(); ++i)
            letters += std::format("`{}{}", g4g ? pastel[i % std::size(pastel)] : party[i % std::size(party)], p.growid[i]);
    }

    std::string out = std::format("`{}{}{}", role_color(r), role_prefix(r), letters);
    if (t & title::DOCTOR) out = "`4Dr.``" + out;                          // @note the client paints the name red with the |doctor flag
    if (t & title::LEGEND) out += std::format("`{} of Legend", role_color(r)); // @note the client looks for the " of Legend``" ending
    return out + "``";
}

/*
  Wrench Customization (the Grow Pass's Wrench Styles and Decorations): the
  same JSON carries "WrenchCustomization" {WrenchIconID, WrenchForegroundID,
  WrenchForegroundCanRotate} - item ids, read by the client next to the title
  icon (5.61 fn 0x1007ff73b; a missing TitleIconID skips only the title). The
  player has to carry the style / decoration.
*/
static std::string wrench_json(const ::peer &p)
{
    const auto carries = [&](short id) { return id > 0 && std::ranges::any_of(p.slots, [&](const ::slot &s) { return s.id == id && s.count > 0; }); };
    const short icon = carries(p.profile.wrench_icon) ? p.profile.wrench_icon : 0;
    const short fg = carries(p.profile.wrench_fg) ? p.profile.wrench_fg : 0;
    if (icon == 0 && fg == 0) return "";
    return std::format("\"WrenchCustomization\":{{\"WrenchIconID\":{},\"WrenchForegroundID\":{},\"WrenchForegroundCanRotate\":false}}", icon, fg);
}

std::string title_json(const ::peer &p)
{
    const int t = effective_titles(p);
    std::string fields{};
    for (const title::entry &e : title::all)
        if ((t & e.bit) && e.how == title::ICON)
        {
            fields = std::format(",\"TitleIconID\":{},\"RenderType\":{},\"RenderScale\":1.0", e.icon, e.render);
            break;
        }
    if (const std::string wrench = wrench_json(p); !wrench.empty()) fields += "," + wrench;
    if (fields.empty()) return "";
    return std::format("{{\"PlayerWorldID\":{}{}}}", p.netid, fields);
}

std::string chat_name(const ::peer &p)
{
    return p.display_growid.starts_with('`') ? p.display_growid : std::format("`w{}``", p.display_growid);
}

std::string display_name_in(const ::peer &p, const ::world *world)
{
    if ((::role)p.role == ::PLAYER && world)
    {
        if (world->owner != 0 && p.user_id == world->owner) return std::format("`2{}``", p.growid);
        if (std::ranges::find(world->access, p.user_id) != world->access.end()) return std::format("`^{}``", p.growid);
    }
    return titled_name(p);
}

const char* role_label(::role r)
{
    switch (r)
    {
        case ::FOUNDER:   return "Founder";
        case ::DEVELOPER: return "Developer";
        case ::MODERATOR: return "Moderator";
        default:          return "Player";
    }
}

std::string colored_message(const std::string& text, ::role r)
{
    return std::format("`{}{}", role_color(r), text);
}
