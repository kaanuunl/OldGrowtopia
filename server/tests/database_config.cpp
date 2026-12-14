#include "pch.hpp"
#include "database/database_config.hpp"
#include <cstdlib>

int main(int argc, char **argv)
{
    if (argc != 6) return 2;
    database_config config;
    config.init();
    const bool matches = config.host == argv[1] &&
        config.port == static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) &&
        config.user == argv[3] && config.passwd == argv[4] && config.name == argv[5];
    if (!matches) std::fprintf(stderr, "Database configuration differs from test fixture\n");
    return matches ? 0 : 3;
}
