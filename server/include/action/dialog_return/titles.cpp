#include "pch.hpp"
#include "tools/site_role.hpp"
#include "onVariant/NameChanged.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/CountryState.hpp"

#include "titles.hpp"

/*
  TITLES - wrench > Title.

  The titles owned are turned on and off with checkboxes (the Title window in
  Growtopia). Staff use all titles; a player's only title is the Level 125
  Title that arrives at level 125. Because the client has room for only one
  title icon and one letter colour, one of those groups stays on at a time -
  the newly checked one wins. The change goes to everyone in the world
  immediately (OnNameChanged + OnCountryState) and is saved for the site.
*/

void show_titles(ENetEvent& event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const int owned = owned_titles(*pPeer);
    const int active = effective_titles(*pPeer);

    std::string d = "set_default_color|`o\n"
                    "add_label_with_icon|big|`wTitles``|left|1794|\n"
                    "add_spacer|small|\n";
    if (owned == 0)
    {
        d += "add_textbox|You haven't unlocked any titles yet. Reach level 125 to earn the `1Level 125 Title``!|left|\n"
             "end_dialog|title_edit|Close||\n";
        return send_varlist(event.peer, { "OnDialogRequest", d });
    }
    d += "add_textbox|Choose which titles to show. Only one title icon and one name color can be shown at a time.|left|\n"
         "add_spacer|small|\n";
    for (const title::entry &t : title::all)
        if (owned & t.bit)
        {
            if (t.icon > 0) d += std::format("add_label_with_icon|small||left|{}|\n", t.icon);
            d += std::format("add_checkbox|title_{}|{}|{}\n", t.id, t.label, (active & t.bit) ? 1 : 0);
        }
    d += "add_spacer|small|\n"
         "end_dialog|title_edit|Cancel|OK|\n";
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void titles_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const int owned = owned_titles(*pPeer);
    if (owned == 0) return;
    const int before = effective_titles(*pPeer);

    int chosen = 0;
    for (const title::entry &t : title::all)
        if ((owned & t.bit) && atoi(hPipe[std::string("title_") + t.id].c_str()) != 0) chosen |= t.bit;

    /* One icon / one colour: the newly checked one (or the first in the list) stays */
    for (title::kind group : { title::ICON, title::COLOR })
    {
        int keep = 0, first = 0;
        for (const title::entry &t : title::all)
        {
            if (t.how != group || !(chosen & t.bit)) continue;
            if (!first) first = t.bit;
            if (!keep && !(before & t.bit)) keep = t.bit;
        }
        if (!keep) keep = first;
        for (const title::entry &t : title::all)
            if (t.how == group && t.bit != keep) chosen &= ~t.bit;
    }
    pPeer->titles = chosen | title::CONFIGURED;

    auto world = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
    pPeer->display_growid = display_name_in(*pPeer, world != worlds.end() ? &*world : nullptr);
    on::NameChanged(event);   // @note name + title icon to everyone in the world
    on::CountryState(event);  // @note flag titles (Dr., Level 125, badges) to everyone in the world
    pPeer->persist();         // @note so the site sees it at the same time
    on::ConsoleMessage(event.peer, std::format("`wYour titles were updated: {}``", titled_name(*pPeer)));
}
