/*
    @copyright gurotopia (c) 2024-05-25
    @version parent SHA: 7d52e21d120625f1011bed6b844a9409d07fedc1 2026-8-31
*/
#include "include/pch.hpp"
#include "include/eventType/_eventType.hpp"

#include "include/database/shouhin.hpp" // @note init_shouhin_tachi()
#include "include/https/https.hpp" // @note https::listener()
#include "include/https/server_data.hpp" // @note gServer_data
#include "include/database/database_config.hpp" // @note load_database_config(), gDatabase_config
#include "include/automate/holiday.hpp" // @note holiday
#include "include/tools/site_bridge.hpp" // @note bridge::tick() - site <-> game
#include "include/automate/scheduler.hpp" // @note scheduler::tick()
#include "include/action/special_worlds.hpp"
#include "include/action/fishing.hpp"
#include "include/action/villains.hpp"
#include "include/action/ghosts.hpp"
#include "include/action/npc_events.hpp"
#include "include/automate/world_events.hpp"
#include "include/action/auction.hpp" // @note auction_tick(): Auction Blocks end
#include "include/action/fossils.hpp" // @note fossil_tick(): Fossil Rocks appear
#include "include/action/steam.hpp"
#include "include/action/dimension.hpp" // @note dimension_tick(): Dimension Blocks flicker every five seconds
#include "include/automate/geiger.hpp" // @note geiger_tick(): rings while standing still, Dead Geiger Counters charging
#include "include/automate/machines.hpp"
#include "include/action/game_generator.hpp"  // @note machines_tick(): Heart of Gaia, Tesseract Manipulator, Techno-Organic Engine
#include "include/eventType/connect.hpp" // @note drop_idle_logins(), host_slots()
#include "include/eventType/receive.hpp" // @note last_packet_kind
#include <csignal>
#include <thread>
#include <unordered_map>
#include <algorithm>
#include <cstdio>
#include <cstdlib>

namespace
{
    volatile std::sig_atomic_t gSignal = 0;

    /*
      PROFILE (GAME_PROFILE=1): where the game thread's time goes - per packet
      kind (action name or game packet type) and per periodic job - printed
      every 10 seconds, heaviest first. Off unless asked for (load tests).
    */
    struct prof_entry { long long calls{}, us{}; };
    std::unordered_map<std::string, prof_entry> prof{};
    const bool profiling = [] { const char *v = std::getenv("GAME_PROFILE"); return v && *v == '1'; }();
    void prof_add(const std::string &what, long long us) { if (profiling) { auto &e = prof[what]; ++e.calls; e.us += us; } }
    /* A periodic job that throws is logged and skipped this round: it never ends the server */
    template<typename F> void guarded(const char *what, F &&f)
    {
        try { f(); }
        catch (const std::exception &error) { std::printf("[error] %s threw: %s\n", what, error.what()); }
        catch (...) { std::printf("[error] %s threw\n", what); }
    }
    template<typename F> void timed(const char *what, F &&f)
    {
        if (!profiling) return guarded(what, f);
        const auto t = std::chrono::steady_clock::now();
        guarded(what, f);
        prof_add(what, std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - t).count());
    }
    void prof_report()
    {
        static auto last = std::chrono::steady_clock::now();
        if (!profiling || std::chrono::steady_clock::now() - last < std::chrono::seconds(10)) return;
        last = std::chrono::steady_clock::now();
        std::vector<std::pair<std::string, prof_entry>> rows(prof.begin(), prof.end());
        std::ranges::sort(rows, [](const auto &a, const auto &b) { return a.second.us > b.second.us; });
        long long total = 0;
        for (const auto &[_, e] : rows) total += e.us;
        std::string line = std::format("[prof] 10 s: {} ms busy |", total / 1000);
        for (std::size_t i = 0; i < rows.size() && i < 14; ++i)
            line += std::format(" {} {}ms/{}", rows[i].first, rows[i].second.us / 1000, rows[i].second.calls);
        std::printf("%s\n", line.c_str());
        prof.clear();
    }
}
static void signal_handler(int signal) { gSignal = signal; }

int main()
{
    /*
      Make the output UNBUFFERED.

      pm2 attaches the process to a pipe; when the C runtime sees a pipe it makes
      stdout fully buffered, and not a single line came out until the program
      exited. Since the server runs continuously the log was never visible, and
      diagnosis became impossible.
    */
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::setvbuf(stderr, nullptr, _IONBF, 0);

    std::signal(SIGINT, signal_handler);
    std::signal(SIGTERM, signal_handler);
#ifdef SIGHUP // @note unix
    std::signal(SIGHUP, signal_handler); // @note PuTTY, SSH problems
#endif

    /* libary version checker */
    std::printf("openssl/openssl %s\n", OpenSSL_version(OPENSSL_VERSION_STRING));

    mysql_library_init(0, NULL, NULL);
    enet_initialize();
    {
        gServer_data.init(); // @note ./server_data.php
        ENetAddress address{
            .type = ENET_ADDRESS_TYPE_IPV4, 
            .port = gServer_data.port
        };

        /*
          Slots follow the online player limit (GAME_MAX_PLAYERS, connect.cpp): at
          least 128; with 4 per address and the 3-minute login limit, filling the
          server still takes many addresses.
        */
        host = enet_host_create (ENET_ADDRESS_TYPE_IPV4, &address, host_slots()/* max peer count */, 2ull, 0u, 0u);
        if (!host)
        {
            std::fprintf(stderr, "Cannot bind game UDP port %u\n", (unsigned)address.port);
            enet_deinitialize();
            mysql_library_end();
            return EXIT_FAILURE;
        }
        /*
            The 443 listener is OFF.

            The C++ server would open its own HTTPS server and serve server_data.php
            itself. In our setup the site proxy (proxy/tls.mjs) holds 443: the login
            screen, the panel and /cache go through it, and it presents a REAL
            certificate via Cloudflare.

            If the listener here were opened, either the port would clash or the client
            would reject the self-signed certificate (-1202). server_data.php already
            comes back from the site's end - both are not needed.
        */
        // std::thread(&https::listener).detach();
    } // @note delete address
    host->usingNewPacketForServer = true;
    host->checksum = enet_crc32;
    enet_host_compress_with_range_coder(host);

    gDb_config.init();
    mysql_connect();
    decode_items();      // @note reads items.dat into legible class members (id, item name, ect)
    parse_store();       // @todo thread loop this so the store can update without restarting server (stored in .\resource\store.txt)
    check_for_holiday(); // @note check for any holidays using local time (your VPS or local time) - @todo thread loop so it can change the holiday without restarting
    bridge::boot();      // @note site bridge: after a crash, clear the "online" traces

    ENetEvent event{};
    const char *shutdown_file = std::getenv("GAME_SHUTDOWN_FILE");
    auto last_housekeeping = std::chrono::steady_clock::now();
    while (!gSignal)
    {
        /*
          ALL waiting events are handled before the periodic work. Only one used to
          be handled per loop, and the shutdown-file check and the idle-login scan
          ran after every single packet; with many players the queue lagged behind.
          A pass that holds the loop for long is logged with its cause.
        */
        using ms = std::chrono::milliseconds;
        const auto service_started = std::chrono::steady_clock::now();
        const int serviced = enet_host_service(host, &event, profiling ? 0 : 100/*ms*/); // @note profiling: no idle wait inside the measured call
        if (profiling) prof_add("enet:service", std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - service_started).count());
        if (profiling && serviced == 0) std::this_thread::sleep_for(std::chrono::milliseconds(1)); // @note idle: the wait the 100 ms timeout would have done, outside the measurement
        if (serviced > 0)
        {
            do
            {
                const auto started = std::chrono::steady_clock::now();
                /* Connect / disconnect / receive: an exception in one of them never ends the server (receive.cpp has its own guard too) */
                try
                {
                    if (const auto i = eventType_pool.find(event.type); i != eventType_pool.end())
                        i->second(event);
                }
                catch (const std::exception &error) { std::printf("[error] event %d threw: %s\n", (int)event.type, error.what()); }
                catch (...) { std::printf("[error] event %d threw\n", (int)event.type); }
                if (profiling)
                    prof_add(event.type == ENET_EVENT_TYPE_RECEIVE ? last_packet_kind : std::format("event {}", (int)event.type),
                        std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - started).count());
                const long long took = std::chrono::duration_cast<ms>(std::chrono::steady_clock::now() - started).count();
                /* The packet's kind (action name or game packet type, never its content) tells which handler was slow */
                if (took >= 50) std::printf("[slow] event %d (%s) took %lld ms\n", (int)event.type, last_packet_kind.c_str(), took);
            } while (enet_host_check_events(host, &event) > 0);
            /* @note no enet_host_flush() here: flushing after every batch cost batching (load test 2026-11-08: more CPU, a longer latency tail); the next enet_host_service sends the replies */
        }
        const auto handled = std::chrono::steady_clock::now();

        /*
          Site bridge.

          `enet_host_service` returns on every idle second; the bridge has its own
          interval (10 s), so frequent calls are harmless. A separate thread is NOT
          opened: the MariaDB connection is single and shared, and using it from two
          places would break it.
        */
        timed("tick:bridge", [] { bridge::tick(); });
        timed("tick:scheduler", [] { scheduler::tick(); }); // @note scheduled jobs (e.g. /kickall after 5 s)
        timed("tick:machines", [] { machines_tick(); });   // @note automation machines, every 1.5 s
        timed("tick:special", [] { special_worlds_tick(); }); // @note Growganoth's platforms and eyes, the Wolfworld clock, the Carnival
        timed("tick:games", [] { games_tick(); });          // @note Game Generator clocks
        timed("tick:fishing", [] { fishing_tick(); });        // @note splashes on the fishing lines
        timed("tick:villains", [] { villains_tick(); });       // @note villains leave after 24 hours
        timed("tick:ghosts", [] { ghosts_tick(); });         // @note ghosts fly, touch, get caught (action/ghosts.cpp)
        timed("tick:npc", [] { npc_events_tick(); });
        timed("tick:world_events", [] { world_events_tick(); }); // @note a surprise in a busy world every 20-40 minutes (automate/world_events.cpp)     // @note the Ultra Pinata and the Thanksgiving Turkeys run about for 90 s (action/npc_events.cpp)
        timed("tick:steam", [] { steam_tick(); });          // @note jets of steam move a tile every 100 ms (action/steam.cpp)
        timed("tick:geiger", [] { geiger_tick(); });         // @note Geiger Counters ping every 250 ms, moving or not (automate/geiger.cpp)
        timed("tick:dimension", [] { dimension_tick(); });      // @note Dimension Blocks: on for a moment every five seconds (action/dimension.cpp)
        timed("tick:auction", [] { auction_tick(); });        // @note auctions whose time is up are settled (action/auction.cpp)
        timed("tick:fossil", [] { fossil_tick(); });         // @note Fossil Rocks appear in loaded worlds (action/fossils.cpp)
        prof_report();
        const auto ticked = std::chrono::steady_clock::now();
        if (ticked - last_housekeeping >= std::chrono::milliseconds(500))
        {
            last_housekeeping = ticked;
            drop_idle_logins(); // @note a connection that never logs in loses its slot after 3 minutes
            if (shutdown_file && *shutdown_file)
            {
                if (FILE *request = std::fopen(shutdown_file, "rb"))
                {
                    std::fclose(request);
                    gSignal = SIGTERM;
                }
            }
        }
        const long long tick_ms = std::chrono::duration_cast<ms>(ticked - handled).count();
        if (tick_ms >= 50) std::printf("[slow] bridge/scheduler tick %lld ms\n", tick_ms);
    }

    /*
      SHUTDOWN: tell the players and SAVE EVERYTHING. Connections used to be cut
      without saving - the inventory changes of the last 5 seconds (the autosave
      interval) were lost. When the client drops it tries to reconnect on its own;
      when the server comes back the player continues from where they left off.
    */
    peers("", PEER_ALL, [](ENetPeer &p) {
        if (!p.data) return;
        send_action(p, "log", "msg|`4Server is restarting.`` You'll be reconnected automatically in a moment.");
        static_cast<::peer*>(p.data)->persist();
    });
    enet_host_flush(host);
    bridge::shutdown();
    safe_disconnect_peers(gSignal);
    /*
      The worlds are saved BEFORE the connection is closed. `worlds` used to be
      destroyed at program exit - AFTER mysql_close: the saves went to a closed
      connection, and the last changes were lost on every restart.
    */
    worlds.clear();
    mysql_close(db); // @note deletes db (MYSQL* allocation)
    mysql_library_end();

    puts("oldgrowtopia server stopped [EXIT_SUCCESS]");
    return EXIT_SUCCESS;
}
