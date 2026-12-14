#pragma once

/** Wrench > Titles: the window to turn titles on/off. */
extern void show_titles(ENetEvent& event);

/** Answer of the `title_edit` window. */
extern void titles_return(ENetEvent& event, const ::hPipe &hPipe);
