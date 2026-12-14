#include "pch.hpp"
#include "tools/social.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "holiday.hpp"
#include "events.hpp"

#include <atomic>
#include <cmath>
#include <ranges>

namespace
{
    constexpr int COUNT = (int)game_event::COUNT;
    std::array<std::atomic<u_char>, COUNT> modes{}; // @note 0 calendar, 1 open, 2 closed

    constexpr const char *KEYS[COUNT] = {
        "halloween", "winterfest", "patricks", "carnival", "valentines", "lunar", "easter", "cinco", "summerfest",
        "harvest", "thanksgiving", "anniversary", "paw", "ubiweek", "g4g", "pineapple", "geiger" };
    constexpr const char *NAMES[COUNT] = {
        "Halloween Week", "WinterFest", "St. Patrick's Week", "Carnival", "Valentine's Week", "Lunar New Year", "Easter Week",
        "Cinco de Mayo Week", "SummerFest", "Harvest Festival", "Thanksgiving Week", "Anniversary Week", "Player Appreciation Week",
        "UbiWeek", "Grow4Good", "Super Pineapple Party", "Geiger Day" };
    /* The line players see at login and in the gazette while the event runs */
    constexpr const char *GREETINGS[COUNT] = {
        "`4Halloween Week is here!`` Climb to the Maw in `wGROWGANOTH`` - if you dare.",
        "`2Happy WinterFest!`` Spread some holiday cheer.",
        "`2Happy St. Patrick's Week!`` Kiss the Blarney Stones in `wBLARNEY``.",
        "`5The Carnival is in town!`` Win prizes at `wCARNIVAL``.",
        "`4Happy Valentine's Week!``",
        "`4Happy Lunar New Year!``",
        "`5Easter Week is here!`` Happy egg hunting!",
        "`2Cinco de Mayo Week!`` Fiesta time!",
        "`3Party down, it's `4SummerFest!`` Collect Fireworks and celebrate!``",
        "`6The Harvest Festival is here!`` Mooncakes for everyone!",
        "`5Happy Thanksgiving Week!``",
        "`9It's Anniversary Week!`` Thanks for growing with us!",
        "`9Player Appreciation Week!`` This one is for you!",
        "`5UbiWeek is on!`` Special items all week.",
        "It's `2Grow4Good!`` Complete tasks, earn rewards and contribute to a great cause!",
        "`6Super Pineapple Party!`` Pineapples everywhere!",
        "`2It's Geiger Day!`` Geiger Counters charge in 15 minutes - go hunt for radiation!" };
    constexpr const char *MONTHS[12] = { "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December" };

    /* The Carnival's Friday of a month: one of its Fridays, picked from the month itself */
    int carnival_friday(int year, int month /*0-11*/)
    {
        std::tm first{};
        first.tm_year = year - 1900; first.tm_mon = month; first.tm_mday = 1; first.tm_hour = 12;
        std::mktime(&first);
        const int first_friday = 1 + (5 - first.tm_wday + 7) % 7;
        int fridays = 0;
        for (int d = first_friday; d <= 31; d += 7)
        {
            std::tm t = first; t.tm_mday = d;
            std::mktime(&t);
            if (t.tm_mon != month) break;
            ++fridays;
        }
        const u_int seed = (u_int)(year * 12 + month) * 2654435761u;
        return first_friday + 7 * (int)((seed >> 16) % (u_int)std::max(1, fridays - 1)); // @note never the last Friday, so Sunday stays in the month
    }

    /* A date as (month 0-11, day); {-1, -1} when unknown */
    struct ymd { int month, day; };

    std::time_t day_of(int year, ymd at)
    {
        std::tm t{}; t.tm_year = year - 1900; t.tm_mon = at.month; t.tm_mday = at.day; t.tm_hour = 12;
        return std::mktime(&t);
    }

    /* `now` lies from `before` days to `after` days around `at` (that year) */
    bool in_window(const std::tm &now, ymd at, int before, int after)
    {
        if (at.month < 0) return false;
        std::tm n = now; n.tm_hour = 12; n.tm_min = n.tm_sec = 0;
        const long long days = (long long)std::llround(std::difftime(std::mktime(&n), day_of(now.tm_year + 1900, at)) / 86400.0);
        return days >= before && days <= after;
    }

    /* Western Easter Sunday (the anonymous Gregorian computus) */
    ymd easter_sunday(int y)
    {
        const int a = y % 19, b = y / 100, c = y % 100, d = b / 4, e = b % 4, f = (b + 8) / 25, g = (b - f + 1) / 3;
        const int h = (19 * a + b - d - g + 15) % 30, i = c / 4, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 22 * l) / 451;
        const int month = (h + l - 7 * m + 114) / 31, day = (h + l - 7 * m + 114) % 31 + 1;
        return { month - 1, day };
    }

    /* The first day of the Lunar New Year */
    ymd lunar_new_year(int y)
    {
        switch (y)
        {
            case 2026: return { 1, 17 }; case 2027: return { 1, 6 }; case 2028: return { 0, 26 }; case 2029: return { 1, 13 };
            case 2030: return { 1, 3 }; case 2031: return { 0, 23 }; case 2032: return { 1, 11 };
        }
        return { -1, -1 };
    }

    /* The Mid-Autumn Festival (the Harvest Festival's day) */
    ymd mid_autumn(int y)
    {
        switch (y)
        {
            case 2026: return { 8, 25 }; case 2027: return { 8, 15 }; case 2028: return { 9, 3 }; case 2029: return { 8, 22 };
            case 2030: return { 8, 12 }; case 2031: return { 9, 1 }; case 2032: return { 8, 19 };
        }
        return { -1, -1 };
    }

    /* The fourth Thursday of November */
    ymd thanksgiving(int y)
    {
        std::tm first{}; first.tm_year = y - 1900; first.tm_mon = 10; first.tm_mday = 1; first.tm_hour = 12;
        std::mktime(&first);
        return { 10, 1 + (4 - first.tm_wday + 7) % 7 + 21 };
    }

    std::string window_text(int year, ymd at, int before, int after)
    {
        if (at.month < 0) return "no date yet - staff open it";
        std::time_t from = day_of(year, at) + (std::time_t)before * 86400, to = day_of(year, at) + (std::time_t)after * 86400;
        const std::tm a = *std::localtime(&from), b = *std::localtime(&to);
        return a.tm_mon == b.tm_mon ? std::format("{} {} - {}", MONTHS[a.tm_mon], a.tm_mday, b.tm_mday)
                                    : std::format("{} {} - {} {}", MONTHS[a.tm_mon], a.tm_mday, MONTHS[b.tm_mon], b.tm_mday);
    }

    bool on_calendar(game_event e, const std::tm &t)
    {
        const int m = t.tm_mon, d = t.tm_mday;
        switch (e)
        {
            case game_event::HALLOWEEN: return (m == 9 && d >= 24) || (m == 10 && d <= 3);
            case game_event::WINTERFEST: return (m == 11 && d >= 14) || (m == 0 && d <= 4);
            case game_event::PATRICKS: return m == 2 && d >= 14 && d <= 21;
            case game_event::CARNIVAL:
            {
                const int friday = carnival_friday(t.tm_year + 1900, m);
                return d >= friday && d <= friday + 2;
            }
            case game_event::VALENTINES: return m == 1 && d >= 13 && d <= 20;
            case game_event::LUNAR: return in_window(t, lunar_new_year(t.tm_year + 1900), 0, 6);
            case game_event::EASTER: return in_window(t, easter_sunday(t.tm_year + 1900), -3, 3);
            case game_event::CINCO: return m == 4 && d >= 1 && d <= 7;
            case game_event::SUMMERFEST: return m == 6 && d >= 10 && d <= 17;
            case game_event::HARVEST: return in_window(t, mid_autumn(t.tm_year + 1900), -3, 3);
            case game_event::THANKSGIVING: return in_window(t, thanksgiving(t.tm_year + 1900), -3, 3);
            case game_event::GEIGER_DAY: return d == 5; // @note monthly; the first one was May 5, 2017
            default: return false; // @note Anniversary, PAW, UbiWeek, Grow4Good, Super Pineapple Party: staff open them
        }
    }

    void save()
    {
        std::string stored{};
        for (const auto &m : modes) stored += (char)('0' + m.load());
        social::exec(std::format("UPDATE server_control SET events='{}', updated_at={} WHERE id=1", stored, (long long)std::time(nullptr)));
    }
}

bool event_on(game_event e)
{
    if (e >= game_event::COUNT) return false;
    switch (modes[(int)e].load())
    {
        case 1: return true;
        case 2: return false;
    }
    return on_calendar(e, localtime());
}

const char *event_name(game_event e) { return e < game_event::COUNT ? NAMES[(int)e] : ""; }

int event_by_key(std::string_view key)
{
    for (int i = 0; i < COUNT; ++i) if (key == KEYS[i]) return i;
    return -1;
}

std::string event_dates(game_event e)
{
    const std::tm now = localtime();
    switch (e)
    {
        case game_event::HALLOWEEN: return "October 24 - November 3";
        case game_event::WINTERFEST: return "December 14 - January 4";
        case game_event::PATRICKS: return "March 14 - 21";
        case game_event::CARNIVAL:
        {
            int year = now.tm_year + 1900, month = now.tm_mon;
            int friday = carnival_friday(year, month);
            if (now.tm_mday > friday + 2) { if (++month == 12) month = 0, ++year; friday = carnival_friday(year, month); }
            return std::format("{} {} - {}", MONTHS[month], friday, friday + 2);
        }
        case game_event::VALENTINES: return "February 13 - 20";
        case game_event::LUNAR: return window_text(now.tm_year + 1900, lunar_new_year(now.tm_year + 1900), 0, 6);
        case game_event::EASTER: return window_text(now.tm_year + 1900, easter_sunday(now.tm_year + 1900), -3, 3);
        case game_event::CINCO: return "May 1 - 7";
        case game_event::SUMMERFEST: return "July 10 - 17";
        case game_event::HARVEST: return window_text(now.tm_year + 1900, mid_autumn(now.tm_year + 1900), -3, 3);
        case game_event::THANKSGIVING: return window_text(now.tm_year + 1900, thanksgiving(now.tm_year + 1900), -3, 3);
        case game_event::GEIGER_DAY: return "the 5th of every month";
        default: return "no fixed date - staff open it";
    }
}

void set_event_mode(game_event e, int mode)
{
    if (e >= game_event::COUNT) return;
    modes[(int)e] = (u_char)std::clamp(mode, 0, 2);
    save();
}

void load_event_modes(const std::string &stored)
{
    for (int i = 0; i < COUNT && i < (int)stored.size(); ++i)
        if (stored[i] >= '0' && stored[i] <= '2') modes[i] = (u_char)(stored[i] - '0');
}

std::string live_events_if_changed()
{
    static std::string last{};
    std::string now{};
    for (int i = 0; i < COUNT; ++i) now += event_on((game_event)i) ? '1' : '0';
    if (now == last) return {};
    last = now;
    return now;
}

std::vector<std::string> event_greetings()
{
    std::vector<std::string> out{};
    for (int i = 0; i < COUNT; ++i) if (event_on((game_event)i)) out.emplace_back(GREETINGS[i]);
    return out;
}

void cmd_event(ENetEvent &event, const std::string_view text)
{
    std::vector<std::string> words{};
    for (const auto part : text | std::views::split(' '))
        if (std::string w{ part.begin(), part.end() }; !w.empty()) words.push_back(w);
    if (words.size() >= 3)
    {
        const auto it = std::ranges::find_if(KEYS, [&](const char *k) { return words[1] == k; });
        const int mode = words[2] == "on" ? 1 : words[2] == "off" ? 2 : words[2] == "auto" ? 0 : -1;
        if (it != std::end(KEYS) && mode >= 0)
        {
            const game_event e = (game_event)(it - std::begin(KEYS));
            set_event_mode(e, mode);
            on::ConsoleMessage(event.peer, std::format("`w{}`` is now {}.", event_name(e),
                mode == 1 ? "`2open``" : mode == 2 ? "`4closed``" : std::format("on its calendar (`w{}``, {})", event_dates(e), event_on(e) ? "`2open now``" : "`4closed now``")));
            return;
        }
    }
    std::string list{};
    for (int i = 0; i < COUNT; ++i)
        list += std::format("\n`w{}`` ({}): {}{} - {}", NAMES[i], KEYS[i], event_on((game_event)i) ? "`2open``" : "`4closed``",
            modes[i] == 1 ? " (opened by staff)" : modes[i] == 2 ? " (closed by staff)" : "", event_dates((game_event)i));
    on::ConsoleMessage(event.peer, "`oUsage: /event <key> <on|off|auto>`` - also on the website (Staff panel > Events)" + list);
}
