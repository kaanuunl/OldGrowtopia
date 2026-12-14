/*
  OldGrowtopia protocol fuzzer - against the ISOLATED test stack's sanitizer build
  of the game server (scripts/loadtest/fuzz.Dockerfile), never production.

  Each bot logs in like a real client, enters its own world and then, statefully:
    - places and wrenches blocks around its spawn (dialogs open),
    - answers every dialog it was shown with that dialog's own buttons, inputs and
      hidden fields - values mutated (huge, negative, non-numeric, long, format
      characters...), sometimes with a hidden field changed or a dialog it never saw,
    - sends every text action and chat command with hostile arguments,
    - sends game packets of every type with hostile ids, coordinates, floats and
      lengths, and raw garbage of every message type.
  A bot that is disconnected (kicked or banned by the anti-cheat) comes back under a
  new name. The server's sanitizer report, not this program, is the verdict.

  usage: fuzzbot <host> <port> <bots> <seconds> <seed> <role PLAYER|ADMIN|DEVELOPER> <prefix>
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
#include <initializer_list>
#include <limits>
#include <random>
#include <string>
#include <vector>

namespace
{
    std::mt19937_64 rng;
    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
    long long wall_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count(); }
    int rnd(int lo, int hi) { return (int)(lo + rng() % (unsigned long long)(hi - lo + 1)); }
    bool chance(int percent) { return rnd(1, 100) <= percent; }
    template<typename T, std::size_t N> const T &pick(const T (&a)[N]) { return a[rng() % N]; }
    template<typename T> const T &pick(const std::vector<T> &v) { return v[rng() % v.size()]; }
    const char *one_of(std::initializer_list<const char*> l) { return *(l.begin() + rng() % l.size()); }

    std::string base64(const std::string &in)
    {
        std::string out((in.size() + 2) / 3 * 4 + 1, '\0');
        out.resize(EVP_EncodeBlock((unsigned char*)out.data(), (const unsigned char*)in.data(), (int)in.size()));
        return out;
    }
    std::string token_for(const std::string &name, const std::string &secret, const std::string &role)
    {
        const std::string payload = "growId|" + name + "\nuserId|fuzz-" + name + "\nrole|" + role + "\nat|" + std::to_string(wall_ms());
        unsigned char mac[EVP_MAX_MD_SIZE]; unsigned int len = 0;
        HMAC(EVP_sha256(), secret.data(), (int)secret.size(), (const unsigned char*)payload.data(), payload.size(), mac, &len);
        std::string hex; char b[3];
        for (unsigned i = 0; i < len; ++i) { std::snprintf(b, sizeof b, "%02x", mac[i]); hex += b; }
        return base64(payload + "\nsig|" + hex);
    }

    void send_raw(ENetPeer *peer, const std::vector<unsigned char> &buf, bool reliable = true)
    {
        ENetPacket *p = enet_packet_create(buf.data(), buf.size(), reliable ? ENET_PACKET_FLAG_RELIABLE : 0);
        if (enet_peer_send(peer, 0, p) != 0) enet_packet_destroy(p);
    }
    void send_text(ENetPeer *peer, const std::string &body, int type = 2)
    {
        std::vector<unsigned char> buf(4 + body.size() + 1, 0);
        std::memcpy(buf.data(), &type, 4);
        std::memcpy(buf.data() + 4, body.data(), body.size());
        send_raw(peer, buf);
    }

    /* ---------------------------------------------------------------- hostile values */
    const int ITEMS[] = { 0, 1, 2, 3, 4, 6, 8, 10, 12, 14, 18, 20, 32, 112, 202, 204, 206, 226, 242, 340, 350, 362, 408, 428, 610, 656, 658, 756, 758, 762, 898, 1008, 1240, 1400, 1420, 1422, 1436,
        1486, 1682, 1684, 1696, 1796, 1874, 1876, 1904, 2072, 2204, 2242, 2408, 2410, 2946, 2978, 3002, 3004, 3066, 3270, 3496, 3694, 3832, 3898, 3918, 3932, 3934, 3936, 3938, 4132, 4134,
        4296, 4322, 4426, 4802, 5000, 5638, 5666, 5814, 5958, 6016, 6028, 6286, 6946, 6948, 7188, 8196, 9640, 10858, 11304, 11550, 13200, 15546, 15610, 15674, 15678, 15680, 16147, 16148, 16200,
        32767, 32768, 65535, 65536, -1, -2, -18, -242, 100000, 2147483647, -2147483647 - 1 };
    const int NUMBERS[] = { 0, 1, -1, 2, 3, 5, 10, 59, 60, 99, 100, 101, 199, 200, 201, 255, 256, 5999, 6000, 6001, 32767, 32768, 65535, 65536, 1000000, 2147483647, -2147483647 - 1, -100, -200, -32768, -65536 };
    const char *STRINGS[] = { "", "0", "1", "-1", "200", "201", "999999999999999999999", "-999999999999999999999", "1e9", "0x10", "NaN", "abc", " ", "%s%s%s%n", "{}{}{0}{:d}", "`4red``", "`", "``",
        "|", "a|b|c", "\\n", "'", "' OR '1'='1", "\"; DROP TABLE peer; --", "<CR>", "add_button|x|y|noflags|0|0|", "end_dialog|x||y|", "../../../etc/passwd", "EXIT", "START", "ADMIN", "Founder",
        "@Founder", "true", "false", "null", "18446744073709551616", "2147483648", "-2147483649", "3.4028235e38", "1.5", ".", "-", "+", "\t", "\r", "\x01\x02\x03", "\xff\xfe\xfd", "çğıöşü", "😀" };
    std::string long_string() { return std::string((size_t)rnd(1, chance(10) ? 9000 : 300), (char)pick("Aa0`|%{\n ")); }
    std::string value()
    {
        const int k = rnd(0, 9);
        if (k <= 3) return std::to_string(pick(NUMBERS));
        if (k <= 5) return std::to_string(pick(ITEMS));
        if (k == 6) return long_string();
        return pick(STRINGS);
    }
    float hostile_float()
    {
        static const float F[] = { 0.0f, -0.0f, 1.0f, -1.0f, 32.0f, 3199.0f, 1919.0f, 3200.0f, 1e9f, -1e9f, 3.4e38f, -3.4e38f, std::numeric_limits<float>::infinity(), -std::numeric_limits<float>::infinity(),
            std::numeric_limits<float>::quiet_NaN(), 1e-30f, 65536.0f, 2147483648.0f };
        return chance(60) ? pick(F) : (float)rnd(-400, 3600);
    }

    const char *ACTIONS[] = { "refresh_item_data", "enter_game", "dialog_return", "friends", "AccountSecurity", "join_request", "quit_to_exit", "respawn", "respawn_spike", "setSkin", "setRoleSkin",
        "input", "drop", "info", "trash", "wrench", "itemfavourite", "inventoryfavuitrigger", "store", "storenavigate", "buy", "battlepasspopup", "showredeemcodewindow", "trade_started", "trade_cancel",
        "mod_trade", "rem_trade", "trade_lock", "trade_accept", "killstore", "noop", "growid", "eventmenu", "validate_world", "gohomeworld", "world_button", "claimdailyreward" };
    const char *KEYS[] = { "itemID", "count", "netid", "netID", "name", "invitedWorld", "item", "selection", "color", "text", "status", "location", "id", "tilex", "tiley", "buttonClicked", "dialog_name",
        "x", "y", "amount", "price", "code", "target", "n", "search", "world", "door", "label", "user", "token" };
    const char *COMMANDS[] = { "help", "?", "msg", "r", "me", "ignore", "trade", "friends", "status", "stats", "time", "who", "news", "rules", "mods", "growpass", "sb", "bc", "cb", "sethome", "home",
        "pull", "kick", "ban", "uba", "uban", "kickall", "unaccess", "staff", "warp", "ghost", "invis", "serverban", "serverunban", "mute", "unmute", "serverkick", "nuke", "unnuke", "clearworld",
        "resetworld", "droplog", "find", "punch", "skin", "weather", "event", "endauction", "silent", "noname", "love", "cry", "dance", "wave", "lovebug", "nosuchcommand" };
    /* Blocks worth placing and wrenching: every special tile with its own window or data */
    const int PLACE[] = { 2, 12, 20, 202, 204, 206, 242, 428, 610, 656, 658, 756, 758, 762, 1008, 1240, 1420, 1422, 1436, 1682, 2072, 2242, 2408, 2410, 2946, 2978, 3002, 3004, 3270, 3496, 3694, 3832,
        3898, 3938, 4296, 4322, 4426, 4802, 5000, 5638, 5814, 5958, 6016, 6286, 6946, 6948, 8196, 9640, 13200, 15546, 1796, 7188, 340, 5666, 4584, 14, 6 };

    /* ---------------------------------------------------------------- game packets */
    std::vector<unsigned char> game_packet(int type, int netid, int uid, int state, float count, int id, float px, float py, float sx, float sy, int tx, int ty, int extra = 0)
    {
        std::vector<unsigned char> b(60 + (size_t)extra, 0);
        const int four = 4; std::memcpy(b.data(), &four, 4);
        std::memcpy(b.data() + 4, &type, 4); std::memcpy(b.data() + 8, &netid, 4); std::memcpy(b.data() + 12, &uid, 4);
        std::memcpy(b.data() + 16, &state, 4); std::memcpy(b.data() + 20, &count, 4); std::memcpy(b.data() + 24, &id, 4);
        std::memcpy(b.data() + 28, &px, 4); std::memcpy(b.data() + 32, &py, 4); std::memcpy(b.data() + 36, &sx, 4); std::memcpy(b.data() + 40, &sy, 4);
        std::memcpy(b.data() + 48, &tx, 4); std::memcpy(b.data() + 52, &ty, 4);
        const int size = chance(50) ? extra : pick(NUMBERS);
        std::memcpy(b.data() + 56, &size, 4);
        for (int i = 0; i < extra; ++i) b[60 + i] = (unsigned char)rng();
        return b;
    }

    /* ---------------------------------------------------------------- the server's calls */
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
                std::string s((const char*)d + at, len); at += len;
                if (index == 0) out.fn = s; else if (out.text.empty()) out.text = s;
            }
            else if (type == 9 || type == 5 || type == 1) { int v = 0; if (at + 4 > n) return false; std::memcpy(&v, d + at, 4); at += 4; if (index == 2) out.a2 = v; if (index == 3) out.a3 = v; }
            else if (type == 3) at += 8;
            else if (type == 4) at += 12;
            else return false;
        }
        return true;
    }

    /* A dialog the server showed: its name, hidden fields, buttons and inputs */
    struct dialog { std::string name; std::vector<std::pair<std::string, std::string>> embeds; std::vector<std::string> buttons, inputs; };
    dialog parse_dialog(const std::string &text)
    {
        dialog d;
        size_t at = 0;
        while (at < text.size())
        {
            size_t end = text.find('\n', at); if (end == std::string::npos) end = text.size();
            const std::string line = text.substr(at, end - at); at = end + 1;
            std::vector<std::string> f; size_t p = 0;
            while (true) { const size_t q = line.find('|', p); f.push_back(line.substr(p, q == std::string::npos ? q : q - p)); if (q == std::string::npos) break; p = q + 1; }
            if (f.size() < 2) continue;
            if (f[0] == "end_dialog") { d.name = f[1]; for (size_t i = 2; i < f.size() && i < 4; ++i) if (!f[i].empty()) d.buttons.push_back(f[i]); }
            else if (f[0] == "embed_data" && f.size() >= 3) d.embeds.emplace_back(f[1], f[2]);
            else if (f[0].starts_with("add_button") || f[0] == "add_custom_button" || f[0] == "add_image_button" || f[0] == "add_small_font_button") { if (!f[1].empty()) d.buttons.push_back(f[1]); }
            else if (f[0] == "add_text_input" || f[0] == "add_text_input_password" || f[0] == "add_text_box_input" || f[0] == "add_checkbox" || f[0] == "add_item_picker" || f[0] == "add_player_picker") d.inputs.push_back(f[1]);
        }
        return d;
    }

    enum phase { CONNECT1, LOGIN1, CONNECT2, JOINING, IN_WORLD, DEAD };
    struct bot
    {
        int id{}, lives{}; std::string base, name, world;
        phase ph{ CONNECT1 };
        ENetPeer *peer{};
        int token{}, uid{}, netid{ 1 };
        long long next{}, born{};
        int tx{ 50 }, ty{ 24 };
        bool redirecting{};
        std::vector<dialog> dialogs;
    };
}

int main(int argc, char **argv)
{
    if (argc < 8) { std::fprintf(stderr, "usage: fuzzbot host port bots seconds seed role prefix\n"); return 2; }
    const char *secret_env = std::getenv("AUTH_SECRET");
    if (!secret_env || !*secret_env) { std::fprintf(stderr, "AUTH_SECRET missing\n"); return 2; }
    const std::string secret = secret_env, host_name = argv[1], role = argv[6], prefix = argv[7];
    const int port = std::atoi(argv[2]), bots_n = std::atoi(argv[3]), seconds = std::atoi(argv[4]);
    rng.seed((unsigned long long)std::atoll(argv[5]));
    const int rate_ms = std::getenv("FUZZ_GAP_MS") ? std::max(2, std::atoi(std::getenv("FUZZ_GAP_MS"))) : 12; // @note ~80 packets a second per bot: under the flood limit

    enet_initialize();
    ENetHost *host = enet_host_create(ENET_ADDRESS_TYPE_IPV4, nullptr, (size_t)bots_n * 2 + 16, 2, 0, 0);
    host->checksum = enet_crc32; host->usingNewPacket = 1; enet_host_compress_with_range_coder(host);
    ENetAddress server{}; server.type = ENET_ADDRESS_TYPE_IPV4; server.port = (enet_uint16)port;
    if (enet_address_set_host(&server, ENET_ADDRESS_TYPE_IPV4, host_name.c_str()) != 0) { std::fprintf(stderr, "resolve failed\n"); return 1; }

    std::vector<bot> bots(bots_n);
    const auto connect_bot = [&](bot &b) {
        b.peer = enet_host_connect(host, &server, 2, 0);
        if (b.peer) { b.peer->data = &b; enet_peer_timeout(b.peer, 0, 8000, 20000); } else b.ph = DEAD;
    };
    const auto restart = [&](bot &b) {
        ++b.lives; b.name = b.base + "x" + std::to_string(b.lives); b.ph = CONNECT1; b.dialogs.clear(); b.redirecting = false; b.born = now_ms();
        connect_bot(b);
    };
    for (int i = 0; i < bots_n; ++i)
    {
        bots[i].id = i; bots[i].base = prefix + std::to_string(i); bots[i].name = bots[i].base;
        bots[i].world = "FZ" + prefix + std::to_string(chance(50) ? i : i / 2); // @note half share a world with a neighbour
        std::transform(bots[i].world.begin(), bots[i].world.end(), bots[i].world.begin(), ::toupper);
        bots[i].born = now_ms();
        connect_bot(bots[i]);
    }

    const long long started = now_ms();
    long long sent = 0, last_report = started, dialogs_seen = 0, answers = 0, reconnects = 0;

    const auto fuzz_once = [&](bot &b) {
        ENetPeer *p = b.peer;
        const int near_x = b.tx + rnd(-4, 4), near_y = b.ty + rnd(-3, 1);
        const int k = rnd(0, 99);
        if (k < 22 && !b.dialogs.empty())
        {
            /* Answer a dialog that was shown: its own fields, hostile values */
            const dialog &d = b.dialogs[b.dialogs.size() - 1 - (size_t)rnd(0, (int)std::min<size_t>(b.dialogs.size() - 1, 5))];
            std::string body = "action|dialog_return\ndialog_name|" + d.name + "\n";
            for (const auto &[key, val] : d.embeds) body += key + "|" + (chance(3) ? value() : val) + "\n";
            for (const std::string &in : d.inputs) if (chance(85)) body += in + "|" + (chance(35) ? std::to_string(rnd(0, 3)) : value()) + "\n";
            if (chance(92) && !d.buttons.empty())
            {
                std::string button = pick(d.buttons);
                if (chance(12)) { const size_t us = button.rfind('_'); if (us != std::string::npos) button = button.substr(0, us + 1) + value(); } // @note royal_1 -> royal_<hostile>
                body += "buttonClicked|" + button + "\n";
            }
            else if (chance(50)) body += "buttonClicked|" + value() + "\n";
            if (chance(10)) body += std::string(pick(KEYS)) + "|" + value() + "\n";
            send_text(p, body); ++answers;
        }
        else if (k < 30)
        {
            /* Open windows: wrench yourself, someone, a tile; the store; commands with windows */
            const int w = rnd(0, 6);
            if (w == 0) send_text(p, "action|wrench\n|netid|" + std::to_string(chance(80) ? b.netid : pick(NUMBERS)) + "\n");
            else if (w == 1) send_text(p, "action|store\nlocation|gem\n");
            else if (w == 2) send_text(p, std::string("action|input\n|text|/") + one_of({ "growpass", "find", "status", "trade", "friends", "staff", "weather", "event", "help" }) + "\n");
            else if (w == 3) send_text(p, std::string("action|") + one_of({ "showredeemcodewindow", "battlepasspopup", "friends", "AccountSecurity", "eventmenu" }) + "\n");
            else if (w == 4) send_text(p, "action|buy\nitem|" + std::string(one_of({ "main", "player", "locks", "activities", "creativity", "token", "voucher", "starter_farmer_pack", "upgrade_backpack", "small_lock", "world_lock", "soulbinder", "pet_battle_pack", "farm_pack", "auction_block", "royal_grow_pass_v" })) + "\n");
            else send_raw(p, game_packet(3, 0, 0, 0, 0, 32, 0, 0, 0, 0, near_x, near_y)); // @note wrench a tile
        }
        else if (k < 44)
        {
            /* Build: place special blocks around the spawn, punch them, use items on them */
            const int item = chance(70) ? pick(PLACE) : pick(ITEMS);
            send_raw(p, game_packet(3, 0, 0, 0, 0, chance(25) ? 18 : item, 0, 0, 0, 0, chance(90) ? near_x : pick(NUMBERS), chance(90) ? near_y : pick(NUMBERS)));
        }
        else if (k < 58)
        {
            /* Any text action with hostile fields */
            std::string body = std::string("action|") + pick(ACTIONS) + "\n";
            for (int i = rnd(0, 5); i > 0; --i) body += (chance(15) ? "|" : "") + std::string(pick(KEYS)) + "|" + value() + "\n";
            send_text(p, body, chance(92) ? 2 : 3);
        }
        else if (k < 68)
        {
            std::string body = "action|input\n|text|";
            if (chance(80)) { body += "/" + std::string(pick(COMMANDS)); for (int i = rnd(0, 3); i > 0; --i) body += " " + value(); }
            else body += value();
            send_text(p, body + "\n");
        }
        else if (k < 90)
        {
            /* Game packets of every type */
            const int type = chance(80) ? rnd(0, 40) : pick(NUMBERS);
            send_raw(p, game_packet(type | (chance(15) ? (rnd(0, 255) << 8) : 0) | (chance(5) ? (int)(rng() & 0xffff0000) : 0), chance(60) ? b.netid : pick(NUMBERS), pick(NUMBERS),
                chance(50) ? (int)(rng() & 0xffffffff) : pick(NUMBERS), hostile_float(), pick(ITEMS), hostile_float(), hostile_float(), hostile_float(), hostile_float(),
                chance(60) ? near_x : pick(NUMBERS), chance(60) ? near_y : pick(NUMBERS), chance(25) ? rnd(0, 600) : 0), chance(85));
        }
        else if (k < 96)
        {
            /* Raw garbage: every message type, every length */
            std::vector<unsigned char> raw((size_t)rnd(1, chance(8) ? 20000 : 120)); // @note not 0: ENet's range coder reads a null buffer (the sender crashes, not the server)
            for (auto &c : raw) c = (unsigned char)rng();
            if (raw.size() >= 4 && chance(85)) { const int type = rnd(0, 9); std::memcpy(raw.data(), &type, 4); }
            send_raw(p, raw, chance(80));
        }
        else if (k < 98)
        {
            /* A dialog never shown, or a login block in the middle of the game */
            if (chance(50)) send_text(p, "action|dialog_return\ndialog_name|" + std::string(one_of({ "find_item", "find_amount", "trash_item", "drop_item", "auction", "grow_pass", "redeem_code", "popup", "lock_edit", "vending", "wl_bank", "staff_punish", "title_edit" })) + "\nbuttonClicked|" + value() + "\nitemID|" + value() + "\ncount|" + value() + "\n");
            else send_text(p, "requestedName|" + value() + "\nprotocol|225\nuser|" + value() + "\ntoken|" + value() + "\n");
        }
        else send_text(p, "action|join_request\nname|" + (chance(70) ? b.world : value()) + "\ninvitedWorld|0\n"); // @note world hopping
        ++sent;
    };

    while (now_ms() - started < seconds * 1000LL)
    {
        ENetEvent ev;
        int serviced = enet_host_service(host, &ev, 2);
        while (serviced > 0)
        {
            bot *b = ev.peer ? static_cast<bot*>(ev.peer->data) : nullptr;
            if (ev.type == ENET_EVENT_TYPE_RECEIVE && b)
            {
                const unsigned char *d = ev.packet->data; const size_t n = ev.packet->dataLength;
                int msg = 0; if (n >= 4) std::memcpy(&msg, d, 4);
                if (msg == 1)
                {
                    if (b->ph == CONNECT1) { send_text(b->peer, "protocol|225\nltoken|" + token_for(b->name, secret, role) + "\nplatformID|1\nadc|1\n"); b->ph = LOGIN1; }
                    else if (b->ph == CONNECT2)
                    {
                        send_text(b->peer, "requestedName|" + b->name + "\nprotocol|225\ngame_version|5.55\ncbits|1552\nplayer_age|25\nGDPR|1\ncategory|_-5100\ntotalPlaytime|0\nklv|0\nhash2|-305319022\nmeta|localhost\n"
                            "fhash|-716928004\nplatformID|1\ndeviceVersion|0\ncountry|tr\nhash|-305319022\nmac|02:00:00:00:00:00\nwk|NONE0\nlmode|1\nuser|" + std::to_string(b->uid) + "\ntoken|" + std::to_string(b->token) + "\nUUIDToken|0\ndoorID|0\naat|2\n");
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
                        if (c.fn == "OnSendToServer" && b->ph == LOGIN1) { b->token = c.a2; b->uid = c.a3; b->redirecting = true; enet_peer_disconnect_later(b->peer, 0); }
                        else if (c.fn == "OnSpawn" && c.text.find("type|local") != std::string::npos)
                        {
                            b->ph = IN_WORLD; b->next = now_ms() + 400;
                            if (const size_t at = c.text.find("netID|"); at != std::string::npos) b->netid = std::atoi(c.text.c_str() + at + 6);
                            if (const size_t at = c.text.find("posXY|"); at != std::string::npos)
                            {
                                b->tx = std::atoi(c.text.c_str() + at + 6) / 32;
                                if (const size_t bar = c.text.find('|', at + 6); bar != std::string::npos) b->ty = std::atoi(c.text.c_str() + bar + 1) / 32;
                            }
                        }
                        else if (c.fn == "OnDialogRequest")
                        {
                            dialog dlg = parse_dialog(c.text);
                            if (!dlg.name.empty()) { b->dialogs.push_back(std::move(dlg)); if (b->dialogs.size() > 12) b->dialogs.erase(b->dialogs.begin()); ++dialogs_seen; }
                        }
                    }
                }
                enet_packet_destroy(ev.packet);
            }
            else if (ev.type == ENET_EVENT_TYPE_DISCONNECT && b)
            {
                if (b->redirecting) { b->redirecting = false; b->ph = CONNECT2; connect_bot(*b); }
                else { ++reconnects; restart(*b); }
            }
            serviced = enet_host_check_events(host, &ev);
        }

        const long long t = now_ms();
        for (bot &b : bots)
        {
            if (b.ph == IN_WORLD && b.peer && t >= b.next) { fuzz_once(b); b.next = t + rate_ms; }
            else if (b.ph != IN_WORLD && b.ph != DEAD && t - b.born > 30000) { if (b.peer) enet_peer_reset(b.peer); ++reconnects; restart(b); } // @note stuck logging in
        }
        if (t - last_report >= 5000)
        {
            last_report = t;
            int in_world = 0; for (bot &b : bots) if (b.ph == IN_WORLD) ++in_world;
            std::printf("{\"t\":%.0f,\"in_world\":%d,\"sent\":%lld,\"dialogs\":%lld,\"answers\":%lld,\"reconnects\":%lld}\n", (t - started) / 1000.0, in_world, sent, dialogs_seen, answers, reconnects);
            std::fflush(stdout);
        }
    }
    std::printf("DONE sent=%lld dialogs=%lld answers=%lld reconnects=%lld\n", sent, dialogs_seen, answers, reconnects);
    enet_host_destroy(host);
    enet_deinitialize();
    return 0;
}
