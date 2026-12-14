#include "pch.hpp"
#include "automate/holiday.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "time.hpp"

#include <ctime>

namespace
{
    std::time_t utc_to_time(std::tm t)
    {
#ifdef _WIN32
        return _mkgmtime(&t);
#else
        return timegm(&t);
#endif
    }
}

void command::time(ENetEvent& event, const std::string_view text)
{
    /*
      Growtopia's clock is New York time. The server's local time (the VPS is
      UTC+3) used to be printed under an "EDT/UTC-5" label. Now New York time
      is worked out from UTC: daylight time (UTC-4) from the second Sunday of
      March to the first Sunday of November, otherwise UTC-5.
    */
    const std::time_t now = std::time(nullptr);
    std::tm utc{};
#ifdef _WIN32
    gmtime_s(&utc, &now);
#else
    gmtime_r(&now, &utc);
#endif
    auto nth_sunday = [&](int month, int nth) {
        std::tm first{ .tm_mday = 1, .tm_mon = month, .tm_year = utc.tm_year };
        const std::time_t t = utc_to_time(first);
        std::tm f{};
#ifdef _WIN32
        gmtime_s(&f, &t);
#else
        gmtime_r(&t, &f);
#endif
        return 1 + (7 - f.tm_wday) % 7 + (nth - 1) * 7;
    };
    auto day_index = [](int month, int day, int hour) { return (month * 32 + day) * 24 + hour; };
    const int start = day_index(2, nth_sunday(2, 2), 7), end = day_index(10, nth_sunday(10, 1), 6); // @note 2:00 local = 07:00 / 06:00 UTC
    const int here = day_index(utc.tm_mon, utc.tm_mday, utc.tm_hour);
    const bool dst = here >= start && here < end;
    const std::time_t ny_t = now - (dst ? 4 : 5) * 3600;
    std::tm ny{};
#ifdef _WIN32
    gmtime_s(&ny, &ny_t);
#else
    gmtime_r(&ny_t, &ny);
#endif
    static constexpr std::array<std::string_view, 12> month{ "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December" };
    on::ConsoleMessage(event.peer,
        std::format("`2Growtopia Time ({}): {} {}{}, {:02d}:{:02d}.", dst ? "EDT/UTC-4" : "EST/UTC-5",
            month[ny.tm_mon], ny.tm_mday,
            (ny.tm_mday >= 11 && ny.tm_mday <= 13) ? "th" :
            (ny.tm_mday % 10 == 1) ? "st" :
            (ny.tm_mday % 10 == 2) ? "nd" :
            (ny.tm_mday % 10 == 3) ? "rd" : "th", ny.tm_hour, ny.tm_min
        )
    );
}
