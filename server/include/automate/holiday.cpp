#include "pch.hpp"

#include "holiday.hpp"
#include "events.hpp"

u_char holiday = H_NONE;

std::tm localtime()
{
    std::time_t now  = std::time(nullptr);

    return *std::localtime(&now);
}

/* The client's holiday theme follows the events running now (automate/events.cpp: calendar or staff) */
void check_for_holiday()
{
    holiday = event_on(game_event::VALENTINES) ? H_VALENTINES
            : event_on(game_event::PATRICKS)   ? H_PATRICKS
            : event_on(game_event::SUMMERFEST) ? H_SUMMERFEST
            : event_on(game_event::G4G)        ? H_G4G
            : H_NONE;
}

std::string game_theme_string()
{
    switch (holiday)
    {
        case H_VALENTINES: return "valentines-theme";
        case H_PATRICKS:   return "patricks-theme";
        case H_SUMMERFEST: return "summerfest-theme";
        case H_G4G:        return "g4g-theme";
    }
    return "";
}

/* The gazette's title and the login line: the first event running now (every running event greets at login, enter_game.cpp) */
std::pair<std::string, std::string> holiday_greeting()
{
    for (int i = 0; i < (int)game_event::COUNT; ++i)
        if (event_on((game_event)i)) return { std::format("`5{}``", event_name((game_event)i)), event_greetings().front() };
    return {"", ""};
}

/*
  THE GAZETTE BANNER: the OldGrowtopia banner of the first event running now
  (the same event as the gazette's title line), the everyday one otherwise.
  Our art (scripts/event-banners.mjs - keep its FILES table the same as this
  one, in game_event order) is served under the names of old gazette buttons
  that only Starship Hull blocks name as their extraFile: a block never uses
  its extraFile, it is a download hint. decode_items() writes our hashes from
  game-overrides/hashes.txt into the items.dat we send, so every client
  downloads all of them once at login and a new event needs nothing more.
  The website shows the same pictures (public/brand/gazette/<key>.png).
*/
static constexpr const char *EVENT_BANNERS[(int)game_event::COUNT] = {
    "interface/large/gazette/gazette_3columns_feature_btn01.rttex",   // HALLOWEEN
    "interface/large/gazette/gazette_3columns_feature_btn02.rttex",   // WINTERFEST
    "interface/large/gazette/gazette_3columns_forum_btn01.rttex",     // PATRICKS
    "interface/large/gazette/gazette_5columns_social_btn01.rttex",    // CARNIVAL
    "interface/large/gazette/gazette_5columns_social_btn02.rttex",    // VALENTINES
    "interface/large/gazette/gazette_5columns_social_btn03.rttex",    // LUNAR
    "interface/large/gazette/gazette_5columns_social_btn04.rttex",    // EASTER
    "interface/large/gazette/gazette_5columns_social_btn05.rttex",    // CINCO
    "interface/large/gazette/gazette_3columns_policy_btn01.rttex",    // SUMMERFEST
    "interface/large/gazette/gazette_3columns_policy_btn02.rttex",    // HARVEST
    "interface/large/gazette/gazette_3columns_policy_btn03.rttex",    // THANKSGIVING
    "interface/large/gazette/gazette_3columns_community_btn01.rttex", // ANNIVERSARY
    "interface/large/gazette/gazette_3columns_community_btn02.rttex", // PAW
    "interface/large/gazette/gazette_3columns_community_btn03.rttex", // UBIWEEK
    "interface/large/gazette/gazette_3columns_feature_btn03.rttex",   // G4G
    "interface/large/gazette/gazette_3columns_forum_btn03.rttex",     // PINEAPPLE
    "interface/large/gazette/gazette_3columns_feature_btn04.rttex",   // GEIGER_DAY
};

std::string holiday_banner()
{
    for (int i = 0; i < (int)game_event::COUNT; ++i)
        if (event_on((game_event)i)) return EVENT_BANNERS[i];
    return "interface/large/news_banner.rttex"; // @note no event: the everyday OldGrowtopia banner under this name (game-overrides/)
}