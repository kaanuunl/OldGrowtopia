/*
  OldGrowtopia load test: many simulated players against the ISOLATED Mac test
  stack (never production). One ENet host drives every bot, the way the real
  client talks to the server:

    1. protocol|225 + a site-signed ltoken  -> OnSendToServer (one-time token)
    2. reconnect with requestedName/token/user, enter_game, join_request
    3. in the world: a movement packet twice a second, /time every 3 seconds
       (its answer times the server's command handling), a chat line every
       15 seconds (fanned out to the world), like a busy player.

  usage: loadbot <host> <port> <bots> <hold-seconds> <worlds> <prefix> [ramp-per-second]
  AUTH_SECRET comes from the environment (the test stack's own key).
  Prints one JSON summary line per second and a final summary.
*/
#include <enet/enet.h>
#include <openssl/hmac.h>
#include <openssl/evp.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

namespace
{
    long long now_ms()
    {
        return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
    }
    long long wall_ms()
    {
        return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
    }

    std::string base64(const std::string &in)
    {
        std::string out((in.size() + 2) / 3 * 4 + 1, '\0');
        const int n = EVP_EncodeBlock(reinterpret_cast<unsigned char*>(out.data()), reinterpret_cast<const unsigned char*>(in.data()), (int)in.size());
        out.resize(n);
        return out;
    }

    std::string token_for(const std::string &name, const std::string &secret)
    {
        const std::string payload = "growId|" + name + "\nuserId|load-" + name + "\nrole|PLAYER\nat|" + std::to_string(wall_ms());
        unsigned char mac[EVP_MAX_MD_SIZE]; unsigned int len = 0;
        HMAC(EVP_sha256(), secret.data(), (int)secret.size(), reinterpret_cast<const unsigned char*>(payload.data()), payload.size(), mac, &len);
        std::string hex; char b[3];
        for (unsigned i = 0; i < len; ++i) { std::snprintf(b, sizeof b, "%02x", mac[i]); hex += b; }
        return base64(payload + "\nsig|" + hex);
    }

    void send_text(ENetPeer *peer, const std::string &body)
    {
        std::vector<unsigned char> buf(4 + body.size() + 1, 0);
        const int type = 2;
        std::memcpy(buf.data(), &type, 4);
        std::memcpy(buf.data() + 4, body.data(), body.size());
        ENetPacket *p = enet_packet_create(buf.data(), buf.size(), ENET_PACKET_FLAG_RELIABLE);
        if (enet_peer_send(peer, 0, p) != 0) enet_packet_destroy(p);
    }

    /* TILE_CHANGE_REQUEST (type 3): punch (item 18) or place an item at a tile */
    void send_tile(ENetPeer *peer, int item, int tx, int ty)
    {
        unsigned char b[60] = {};
        const int four = 4, three = 3;
        std::memcpy(b, &four, 4);
        std::memcpy(b + 4, &three, 4);
        std::memcpy(b + 24, &item, 4);
        std::memcpy(b + 48, &tx, 4);
        std::memcpy(b + 52, &ty, 4);
        ENetPacket *p = enet_packet_create(b, sizeof b, ENET_PACKET_FLAG_RELIABLE);
        if (enet_peer_send(peer, 0, p) != 0) enet_packet_destroy(p);
    }

    void send_move(ENetPeer *peer, float x, float y, bool left)
    {
        unsigned char b[60] = {};
        const int four = 4, flags = left ? 0x10 : 0x20;
        std::memcpy(b, &four, 4);              // NET_MESSAGE_GAME_PACKET, type 0 = STATE
        std::memcpy(b + 16, &flags, 4);
        std::memcpy(b + 28, &x, 4);
        std::memcpy(b + 32, &y, 4);
        ENetPacket *p = enet_packet_create(b, sizeof b, 0);    // movement is unreliable, as in the client
        if (enet_peer_send(peer, 0, p) != 0) enet_packet_destroy(p);
    }

    /* A CALL_FUNCTION game packet: its function name and the int arguments 2, 3 (OnSendToServer) */
    struct call { std::string fn; int a2{}, a3{}; std::string text; };
    bool parse_call(const unsigned char *d, size_t n, call &out)
    {
        if (n < 61) return false;
        int msg; std::memcpy(&msg, d, 4);
        if (msg != 4 || d[4] != 1) return false;
        size_t at = 60;
        const int count = d[at++];
        for (int i = 0; i < count && at + 2 <= n; ++i)
        {
            const int index = d[at++], type = d[at++];
            if (type == 2)
            {
                if (at + 4 > n) return false;
                unsigned len; std::memcpy(&len, d + at, 4); at += 4;
                if (at + len > n) return false;
                std::string s(reinterpret_cast<const char*>(d + at), len); at += len;
                if (index == 0) out.fn = s; else if (out.text.empty()) out.text = s;
            }
            else if (type == 9 || type == 5 || type == 1) { int v = 0; if (at + 4 > n) return false; std::memcpy(&v, d + at, 4); at += 4; if (index == 2) out.a2 = v; if (index == 3) out.a3 = v; }
            else if (type == 3) at += 8;
            else if (type == 4) at += 12;
            else return false;
        }
        return true;
    }

    enum phase { CONNECT1, LOGIN1, CONNECT2, JOINING, IN_WORLD, FAILED, DONE };
    struct bot
    {
        int id{}; std::string name, world;
        phase ph{ CONNECT1 };
        ENetPeer *peer{};
        int token{}, uid{};
        long long started{}, spawned{}, last_move{}, cmd_at{}, next_cmd{}, next_chat{}, next_tile{}, next_sb{};
        int step{};
        float x{}, y{}; bool left{};
        bool redirecting{};
    };

    std::vector<double> pct(std::vector<double> v)
    {
        if (v.empty()) return { 0, 0, 0, 0 };
        std::sort(v.begin(), v.end());
        auto at = [&](double p) { return v[std::min(v.size() - 1, (size_t)std::ceil(v.size() * p) - (p > 0 ? 1 : 0))]; };
        return { at(0.5), at(0.95), at(0.99), v.back() };
    }
}

int main(int argc, char **argv)
{
    if (argc < 7) { std::fprintf(stderr, "usage: loadbot host port bots hold worlds prefix [ramp]\n"); return 2; }
    const char *secret_env = std::getenv("AUTH_SECRET");
    if (!secret_env || !*secret_env) { std::fprintf(stderr, "AUTH_SECRET missing\n"); return 2; }
    const std::string secret = secret_env, host_name = argv[1], prefix = argv[6];
    const int port = std::atoi(argv[2]), bots_n = std::atoi(argv[3]), hold = std::atoi(argv[4]), worlds = std::max(1, std::atoi(argv[5]));
    const int ramp = argc > 7 ? std::max(1, std::atoi(argv[7])) : 20;
    /* LOADBOT_HEAVY=1: farming (punch the dirt under you 3 times, put Dirt back: 4 tile requests a second) and a /sb every minute */
    const bool heavy = std::getenv("LOADBOT_HEAVY") != nullptr;

    enet_initialize();
    ENetHost *host = enet_host_create(ENET_ADDRESS_TYPE_IPV4, nullptr, (size_t)bots_n * 2 + 16, 2, 0, 0);
    if (!host) { std::fprintf(stderr, "no host\n"); return 1; }
    host->checksum = enet_crc32;
    host->usingNewPacket = 1;
    enet_host_compress_with_range_coder(host);
    ENetAddress server{}; server.type = ENET_ADDRESS_TYPE_IPV4; server.port = (enet_uint16)port;
    if (enet_address_set_host(&server, ENET_ADDRESS_TYPE_IPV4, host_name.c_str()) != 0) { std::fprintf(stderr, "resolve failed\n"); return 1; }

    std::vector<bot> bots(bots_n);
    for (int i = 0; i < bots_n; ++i)
    {
        bots[i].id = i;
        bots[i].name = prefix + std::to_string(i);
        bots[i].world = "LOADW" + prefix + std::to_string(i % worlds);
        std::transform(bots[i].world.begin(), bots[i].world.end(), bots[i].world.begin(), ::toupper);
    }

    const auto connect_bot = [&](bot &b) {
        b.peer = enet_host_connect(host, &server, 2, 0);
        if (!b.peer) { b.ph = FAILED; return; }
        b.peer->data = &b;
        enet_peer_timeout(b.peer, 0, 10000, 30000);
    };

    std::vector<double> join_ms, cmd_ms, rtt_ms, steady_rtt;
    long long started = now_ms(), last_report = started, end_at = 0;
    int launched = 0, failures = 0, disconnects = 0, packets_in = 0, timeouts = 0;
    std::string fail_reason;

    while (true)
    {
        const long long t = now_ms();
        /* ramp up */
        const int want = std::min(bots_n, (int)((t - started) / 1000.0 * ramp) + 1);
        while (launched < want) { bots[launched].started = t; connect_bot(bots[launched]); ++launched; }

        ENetEvent ev;
        int serviced = enet_host_service(host, &ev, 5);
        while (serviced > 0)
        {
            bot *b = ev.peer ? static_cast<bot*>(ev.peer->data) : nullptr;
            if (ev.type == ENET_EVENT_TYPE_RECEIVE && b)
            {
                ++packets_in;
                const unsigned char *d = ev.packet->data; const size_t n = ev.packet->dataLength;
                int msg = 0; if (n >= 4) std::memcpy(&msg, d, 4);
                if (msg == 1)
                {
                    if (b->ph == CONNECT1) { send_text(b->peer, "protocol|225\nltoken|" + token_for(b->name, secret) + "\nplatformID|1\nadc|1\n"); b->ph = LOGIN1; }
                    else if (b->ph == CONNECT2)
                    {
                        send_text(b->peer, "requestedName|" + b->name + "\nprotocol|225\ngame_version|5.55\ncbits|1552\nplayer_age|25\nGDPR|1\ncategory|_-5100\ntotalPlaytime|0\n"
                            "klv|0\nhash2|-305319022\nmeta|localhost\nfhash|-716928004\nplatformID|1\ndeviceVersion|0\ncountry|tr\nhash|-305319022\n"
                            "mac|02:00:00:00:00:00\nwk|NONE0\nlmode|1\nuser|" + std::to_string(b->uid) + "\ntoken|" + std::to_string(b->token) + "\nUUIDToken|0\ndoorID|0\naat|2\n");
                        send_text(b->peer, "action|enter_game\n");
                        send_text(b->peer, "action|join_request\nname|" + b->world + "\ninvitedWorld|0\n");
                        b->ph = JOINING;
                    }
                }
                else if (msg == 4)
                {
                    call c;
                    if (parse_call(d, n, c))
                    {
                        if (c.fn == "OnSendToServer" && b->ph == LOGIN1)
                        {
                            b->token = c.a2; b->uid = c.a3; b->redirecting = true;
                            enet_peer_disconnect_later(b->peer, 0);
                        }
                        else if (c.fn == "OnSpawn" && b->ph == JOINING && c.text.find("type|local") != std::string::npos)
                        {
                            b->ph = IN_WORLD; b->spawned = t; join_ms.push_back((double)(t - b->started));
                            b->x = 1600.0f + (float)(b->id % 20) * 32.0f; b->y = heavy ? 36.0f * 32.0f : 700.0f; // @note heavy: on the surface (row 36, dirt from row 37)
                            b->next_tile = t + 2000 + (b->id * 53) % 1000; b->next_sb = t + 10000 + (b->id * 211) % 60000;
                            b->next_cmd = t + 1000 + (b->id * 37) % 3000; b->next_chat = t + 5000 + (b->id * 131) % 15000;
                        }
                        else if (c.fn == "OnConsoleMessage" && b->cmd_at > 0 && c.text.find("Growtopia Time") != std::string::npos)
                        {
                            cmd_ms.push_back((double)(t - b->cmd_at)); b->cmd_at = 0;
                        }
                    }
                }
                else if (msg == 3 && b->ph < IN_WORLD)
                {
                    const std::string s(reinterpret_cast<const char*>(d) + 4, n > 4 ? n - 4 : 0);
                    if (s.find("logon_fail") != std::string::npos || s.find("OVERLOADED") != std::string::npos || s.find("Too many") != std::string::npos)
                        if (fail_reason.empty()) fail_reason = s.substr(0, 160);
                }
                enet_packet_destroy(ev.packet);
            }
            else if (ev.type == ENET_EVENT_TYPE_DISCONNECT && b)
            {
                if (b->redirecting) { b->redirecting = false; b->ph = CONNECT2; connect_bot(*b); }
                else if (b->ph != DONE)
                {
                    if (b->ph == IN_WORLD) ++disconnects; else ++failures;
                    if (std::getenv("LOADBOT_VERBOSE")) std::fprintf(stderr, "DROP bot=%d phase=%d t=%.1f in_world_for=%.1f data=%u\n", b->id, (int)b->ph, (t - started) / 1000.0, b->spawned ? (t - b->spawned) / 1000.0 : 0.0, ev.data);
                    b->ph = FAILED; b->peer = nullptr;
                }
            }
            serviced = enet_host_check_events(host, &ev);
        }

        /* play */
        for (bot &b : bots)
        {
            if (b.ph != IN_WORLD || !b.peer) continue;
            if (t - b.last_move >= 500)
            {
                b.last_move = t;
                b.x += b.left ? -12.0f : 12.0f;
                if (b.x > 2600.0f) b.left = true; else if (b.x < 600.0f) b.left = false;
                send_move(b.peer, b.x, b.y, b.left);
            }
            if (b.cmd_at == 0 && t >= b.next_cmd) { send_text(b.peer, "action|input\n|text|/time\n"); b.cmd_at = t; b.next_cmd = t + 3000; }
            else if (b.cmd_at > 0 && t - b.cmd_at > 10000) { b.cmd_at = 0; } // @note lost answer
            if (t >= b.next_chat) { send_text(b.peer, "action|input\n|text|load test " + std::to_string(b.id) + "\n"); b.next_chat = t + 15000; }
            if (heavy && t >= b.next_tile)
            {
                const int tx = std::clamp((int)(b.x / 32.0f), 1, 98), ty = 37;
                if (b.step % 4 == 3) send_tile(b.peer, 2, tx, ty); // @note Dirt back where it was broken
                else send_tile(b.peer, 18, tx, ty);                // @note punch
                ++b.step; b.next_tile = t + 250;
            }
            if (heavy && t >= b.next_sb) { send_text(b.peer, "action|input\n|text|/sb heavy load " + std::to_string(b.id) + "\n"); b.next_sb = t + 61000; }
        }

        if (t - last_report >= 1000)
        {
            last_report = t;
            int in_world = 0, joining = 0, failed = 0;
            for (bot &b : bots)
            {
                if (b.ph == IN_WORLD) { ++in_world; if (b.peer) rtt_ms.push_back((double)b.peer->roundTripTime); }
                else if (b.ph == FAILED) ++failed;
                else if (b.ph != DONE) ++joining;
            }
            const auto r = pct(rtt_ms), c = pct(cmd_ms);
            std::printf("{\"t\":%.0f,\"in_world\":%d,\"joining\":%d,\"failed\":%d,\"rtt_p50\":%.0f,\"rtt_p95\":%.0f,\"cmd_p50\":%.0f,\"cmd_p95\":%.0f,\"cmd_p99\":%.0f,\"pk_in\":%d}\n",
                (t - started) / 1000.0, in_world, joining, failed, r[0], r[1], c[0], c[1], c[2], packets_in);
            std::fflush(stdout);
            if (!end_at && launched == bots_n && joining == 0) end_at = t + hold * 1000LL;
            if (!end_at && t - started > (bots_n / ramp + 120) * 1000LL) end_at = t + hold * 1000LL; // @note stragglers never finish joining
            if (end_at && t >= end_at) break;
            if (end_at) { steady_rtt.insert(steady_rtt.end(), rtt_ms.begin(), rtt_ms.end()); rtt_ms.clear(); } // @note the steady-state window only
        }
    }

    int in_world = 0;
    for (bot &b : bots) if (b.ph == IN_WORLD) ++in_world;
    const auto j = pct(join_ms), c = pct(cmd_ms), r = pct(steady_rtt);
    std::printf("SUMMARY {\"bots\":%d,\"in_world\":%d,\"login_failures\":%d,\"dropped\":%d,\"timeouts\":%d,\"join_p50\":%.0f,\"join_p95\":%.0f,\"cmd_p50\":%.0f,\"cmd_p95\":%.0f,\"cmd_p99\":%.0f,\"cmd_max\":%.0f,\"cmd_samples\":%zu,\"rtt_p50\":%.0f,\"rtt_p95\":%.0f,\"rtt_p99\":%.0f,\"fail\":\"%s\"}\n",
        bots_n, in_world, failures, disconnects, timeouts, j[0], j[1], c[0], c[1], c[2], c[3], cmd_ms.size(), r[0], r[1], r[2], fail_reason.c_str());
    for (bot &b : bots) if (b.peer) { b.ph = DONE; enet_peer_disconnect(b.peer, 0); }
    const long long until = now_ms() + 3000;
    ENetEvent ev;
    while (now_ms() < until && enet_host_service(host, &ev, 50) >= 0) if (ev.type == ENET_EVENT_TYPE_RECEIVE) enet_packet_destroy(ev.packet);
    enet_host_destroy(host);
    enet_deinitialize();
    return 0;
}
