#pragma once

/*
  EVENTS (Growtopia's calendar): the event worlds open only while their event
  runs, as in Growtopia.

    Halloween Week       October 24 - November 3    GROWGANOTH
    WinterFest           December 14 - January 4    GROWCH
    St. Patrick's Week   March 14 - 21              BLARNEY1-10
    Carnival             one Friday-Sunday a month  CARNIVAL, CARNIVAL1-50
                         (the "random Friday" is picked from the month
                         itself, the same for everyone)
    Valentine's Week     February 13 - 20
    Lunar New Year       a week from the new moon (a table, 2026-2032)
    Easter Week          Thursday before Easter Sunday - Wednesday after
    Cinco de Mayo Week   May 1 - 7
    SummerFest           July 10 - 17
    Harvest Festival     a week around the Mid-Autumn Festival (a table)
    Thanksgiving Week    around the fourth Thursday of November
    Geiger Day           the 5th of every month (first held May 5, 2017):
                         counters charge in 15 minutes, Irradiated lasts 15,
                         V-Necks and Hazmat gear among the finds, H.R. Geiger
    Anniversary Week, Player Appreciation Week, UbiWeek, Grow4Good and the
    Super Pineapple Party have no fixed date in Growtopia (they are
    announced each year): they run only when staff open them.

  Staff open or close any of them ahead of the calendar with /event or on the
  website (Staff panel > Events); the switches live in server_control.events
  (one digit per event, in this order), so they survive a restart. The game
  writes which ones run into server_control.events_live for the website.
*/

enum class game_event : u_char
{
    HALLOWEEN, WINTERFEST, PATRICKS, CARNIVAL,                 // @note the order is the storage order: append only
    VALENTINES, LUNAR, EASTER, CINCO, SUMMERFEST, HARVEST, THANKSGIVING,
    ANNIVERSARY, PAW, UBIWEEK, G4G, PINEAPPLE,
    GEIGER_DAY,
    COUNT
};

/** The events running now as server_control.events_live stores them ("1001..."); empty when nothing changed since the last call. */
extern std::string live_events_if_changed();

/** The login and gazette lines of the events running now (one per event). */
extern std::vector<std::string> event_greetings();

/** Is the event running now (calendar, or a staff switch)? */
extern bool event_on(game_event e);

/** The event of a /event key ("summerfest"...); -1 for an unknown key (resources/store.txt "event:<key>"). */
extern int event_by_key(std::string_view key);

/** The event's name ("Halloween Week"...). */
extern const char *event_name(game_event e);

/** When the calendar runs it next (or now): "October 24 - November 3". */
extern std::string event_dates(game_event e);

/** Staff switch: 0 = the calendar decides, 1 = open, 2 = closed. */
extern void set_event_mode(game_event e, int mode);

/** The switches as server_control.events stores them ("0120"); read by the site bridge every 10 s. */
extern void load_event_modes(const std::string &stored);

/** /event <key> [on|off|auto] - the keys: halloween winterfest patricks carnival valentines lunar easter cinco summerfest harvest thanksgiving anniversary paw ubiweek g4g pineapple geiger */
extern void cmd_event(ENetEvent &event, const std::string_view text);
