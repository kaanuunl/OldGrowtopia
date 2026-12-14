#include "pch.hpp"
#include "tools/create_dialog.hpp"
#include "automate/holiday.hpp"
#include "https/server_data.hpp" // @note gServer_data.loginurl - site address
#include "automate/events.hpp"
#include "tools/site_bridge.hpp"

#include "RequestGazette.hpp"

/*
  WHAT'S NEW and the events running now. The update notes come from the
  website (src/lib/updates.ts, mirrored into server_control.gazette): the
  first line is the title, every other line one change. The same notes are on
  the website's panel page.
*/
static std::string gazette_news(bool staff)
{
    std::string out{};
    for (const std::string &line : event_greetings())
        out += std::format("add_textbox|{}|left|\nadd_spacer|small|\n", line);
    const std::string notes = bridge::gazette(staff); // @note players never see the staff-only lines
    bool first = true;
    for (std::size_t at = 0; at < notes.size(); )
    {
        std::size_t end = notes.find('\n', at);
        if (end == std::string::npos) end = notes.size();
        std::string line = notes.substr(at, end - at);
        at = end + 1;
        std::erase_if(line, [](char c) { return c == '|' || c == '\r'; });
        if (line.empty()) continue;
        out += first ? std::format("add_label_with_icon|small|`w{}``|left|5016|\n", line) : std::format("add_smalltext|`o- {}``|left|\n", line);
        first = false;
    }
    if (!first) out += "add_spacer|small|\n";
    return out;
}

void on::RequestGazette(ENetEvent& event)
{
    std::tm time = localtime();
    std::vector<std::string> month = { "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December" };

    /*
      THE OLDGROWTOPIA GAZETTE.

      The earlier content was left over from another server: it announced events
      that do NOT exist here (SummerFest, Phoenix items, a Gem pack campaign), the
      Discord button went to that server's community, and privacy and terms went
      to Ubisoft's pages. Now it only describes things that really work on this
      server, and every link goes to our own site.
    */
    const std::string site = std::format("https://{}", gServer_data.loginurl);

    std::string dialog = ::create_dialog()
        .set_default_color("`o")
        .add_label_with_icon("big", "`wThe OldGrowtopia Gazette``", 5016)
        .add_spacer("small")
        .add_image_button("banner", holiday_banner(), "bannerlayout", "")
        .add_spacer("small")
        .add_textbox(std::format("`w{} {}{}: {}|", month[time.tm_mon], time.tm_mday,
            (time.tm_mday >= 11 && time.tm_mday <= 13) ? "th" :
            (time.tm_mday % 10 == 1) ? "st" :
            (time.tm_mday % 10 == 2) ? "nd" :
            (time.tm_mday % 10 == 3) ? "rd" : "th", holiday_greeting().first))
        .add_spacer("small")
        .add_raw(gazette_news(static_cast<::peer*>(event.peer->data)->role >= ::MODERATOR))
        .add_textbox("Welcome to `2OldGrowtopia``! The classic Growtopia you remember - build worlds, lock them, farm and trade with friends, no pay-to-win.")
        .add_spacer("small")
        .add_textbox("Your `wGrowID`` works on the website too: check item prices, trade on the market and manage your worlds from the player panel.")
        .add_spacer("small")
        .add_textbox("Stuck or found a bug? Open a support ticket on the website - staff answer there. Be kind, no scamming: the rules apply in-game and on the site alike.")
        .add_spacer("small")
        .add_url_button("gazette_Site", "`wOpen website``", "noflags", site + "/panel", "Open the OldGrowtopia website?")
        .add_url_button("gazette_Support", "`wSupport``", "noflags", site + "/support", "Open support on the website?")
        // No terms button in the game: the user agreement is accepted on the website at sign-up.
        .add_quick_exit().add_spacer("small")
        .end_dialog("gazette", "", "OK");

    send_varlist(event.peer, { "OnDialogRequest", dialog });
}
