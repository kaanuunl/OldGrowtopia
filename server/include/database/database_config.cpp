#include "pch.hpp"
#include <fstream>
#include <charconv>
#include <cstdlib>

#include "database_config.hpp"

::database_config gDb_config{};

void ::database_config::init()
{
    std::ifstream istrm("mysql_login.txt");
    if (!istrm.is_open())
    {
        // Keep the legacy first-run file, but never persist environment credentials.
        if (!std::getenv("GAME_DB_HOST") && !std::getenv("GAME_DB_USER") &&
            !std::getenv("GAME_DB_PASSWORD") && !std::getenv("GAME_DB_PORT") &&
            !std::getenv("GAME_DB_NAME"))
        {
            std::ofstream ostrm("mysql_login.txt");
            ostrm << std::format("host|{}\nuser|{}\npassword|{}", host, user, passwd);
        }
    } // @note close ostrm
    else
    {
        for (std::string line; std::getline(istrm, line); ) 
        {
            ::hPipe hPipe{ line };

            if (!hPipe["host"].empty()) this->host = hPipe["host"];
            else if (!hPipe["user"].empty()) this->user = hPipe["user"];
            else if (!hPipe["password"].empty()) this->passwd = hPipe["password"];
        }
    } // @note delete pipes

    if (const char *value = std::getenv("GAME_DB_HOST")) host = value;
    if (const char *value = std::getenv("GAME_DB_USER")) user = value;
    if (const char *value = std::getenv("GAME_DB_PASSWORD")) passwd = value;
    if (const char *value = std::getenv("GAME_DB_NAME")) name = value;
    if (const char *value = std::getenv("GAME_DB_PORT"))
    {
        const std::string text{value};
        const auto result = std::from_chars(text.data(), text.data() + text.size(), port);
        if (result.ec != std::errc{} || result.ptr != text.data() + text.size() ||
            port == 0 || port > 65535)
        {
            std::fprintf(stderr, "[MariaDB] GAME_DB_PORT must be an integer from 1 to 65535\n");
            std::exit(EXIT_FAILURE);
        }
    }
    const bool valid_name = !name.empty() && name.size() <= 64 &&
        std::all_of(name.begin(), name.end(), [](unsigned char ch) {
            return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
                (ch >= '0' && ch <= '9') || ch == '_';
        });
    if (!valid_name || host.empty() || user.empty())
    {
        std::fprintf(stderr, "[MariaDB] GAME_DB_HOST/USER must be nonempty and GAME_DB_NAME must contain 1-64 ASCII letters, digits or underscores\n");
        std::exit(EXIT_FAILURE);
    }
}
