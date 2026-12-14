#include "pch.hpp"
#include "tools/security_network.hpp"
#include "tools/security.hpp"
#include "tools/anticheat.hpp"
#include "action/__action.hpp"
#include "gamePacket/_gamePacket.hpp"
#include "receive.hpp"

#include <ranges>

std::string last_packet_kind{};

namespace
{
    /* Protocol words the shape may print as they are; anything else prints as its length. */
    bool protocol_word(std::string_view s)
    {
        static constexpr std::array<std::string_view, 6> words{ "action", "input", "text", "", "|", "log" };
        return std::ranges::find(words, s) != words.end();
    }

    /*
      The last few packet kinds of a connection, consecutive repeats folded
      ("game 0x00 x5"): the chat diagnostic prints them with the chat line, to
      show what the real client sent around it.
    */
    void remember_kind(::peer &p, const std::string &kind)
    {
        if (!p.packet_trail.empty())
        {
            std::string &last = p.packet_trail.back();
            if (last == kind) { last += " x2"; return; }
            if (last.starts_with(kind + " x"))
            {
                last = std::format("{} x{}", kind, std::atoi(last.c_str() + kind.size() + 2) + 1);
                return;
            }
        }
        p.packet_trail.push_back(kind);
        while (p.packet_trail.size() > 6) p.packet_trail.pop_front();
    }
}

std::string text_packet_shape(std::span<const enet_uint8> data)
{
    if (data.size() < 4) return "short";
    std::string out = std::format("type {} {}B {}", (int)data[0], data.size(), data.back() == 0 ? "nul" : "no-nul");
    std::string body{ data.begin() + 4, data.end() };
    if (!body.empty() && body.back() == '\0') body.pop_back();
    out += std::format(" cr={} :", std::ranges::count(body, '\r'));
    for (const auto line : body | std::views::split('\n'))
    {
        std::string_view l{ line.begin(), line.end() };
        out += " ";
        bool first = true;
        for (const auto field : l | std::views::split('|'))
        {
            std::string_view f{ field.begin(), field.end() };
            if (!first) out += '|';
            first = false;
            if (!f.empty() && f.back() == '\r') { f.remove_suffix(1); out += protocol_word(f) ? std::string{f} + "\\r" : std::format("[{}]\\r", f.size()); }
            else out += protocol_word(f) ? std::string{f} : std::format("[{}]", f.size());
        }
        out += " /";
    }
    return out;
}

void receive(ENetEvent& event)
{
    std::span<const enet_uint8> data{event.packet->data, event.packet->dataLength};
    /*
      Check the length FIRST: an empty packet was read out of bounds via `data[0]`,
      and a text packet shorter than 5 bytes crashed the server through the range
      `end() - 1 < begin() + 4`.
    */
    if (data.empty())
    {
        enet_packet_destroy(event.packet);
        return;
    }
    auto *player = static_cast<::peer*>(event.peer->data);
    if (!player) { enet_packet_destroy(event.packet); return; }
    /* Flood control before any parsing: a flooding connection is closed (tools/anticheat.cpp). */
    if (!anticheat::packet(*event.peer)) { enet_packet_destroy(event.packet); return; }
    /*
      NO PACKET MAY STOP THE SERVER. A handler that throws (a std::stoi on text
      that is no number, an .at() past the end, a bad_alloc on a hostile
      length...) used to end the whole process through std::terminate: one
      packet, every player disconnected (action|itemfavourite, found by the
      fuzzer on 2026-11-11). The packet is dropped, the sender is reported and
      the game goes on.
    */
    try
    {
    switch (data[0ull])
    {
        case 2: case 3:
        {
            // Current mobile login blocks can exceed 800 bytes. Bound text without truncating them.
            if (data.size() < 5ull || data.size() > 16ull * 1024ull) { remember_kind(*player, std::format("text {}B dropped", data.size())); break; }
            /*
              THE TEXT, ROBUSTLY.

              The client always sends one terminator byte after the text, but
              it is not always 0: about every other chat line ended in a stray
              byte ("/invis" arrived as 7 bytes and was an unknown command, the
              second try worked - live [chat-shape] logs, 23 Oct). The last
              byte is the terminator whatever its value (as every Growtopia
              server treats it). A NUL inside ends the text, and "\r\n" line
              endings become "\n": with them the action was "action|input\r",
              which matched no handler and the line vanished without a trace.
            */
            std::string header{data.begin() + 4, data.end() - 1};
            if (const std::size_t nul = header.find('\0'); nul != std::string::npos) header.resize(nul);
            for (std::size_t cr = header.find("\r\n"); cr != std::string::npos; cr = header.find("\r\n", cr))
                header.erase(cr, 1);
            while (!header.empty() && (header.back() == '\r' || header.back() == '\n')) header.pop_back();
            /*
              Log ONLY the first line (the action name).

              The whole packet used to be written: the ltoken (the signed token
              that is enough to log in), password fields and chat content sat
              in the pm2 log. Anyone with access to the log could log in as
              someone else during the token's validity period.
            */
            const std::string first_line = header.substr(0, header.find('\n'));
            if (!player->authenticated && (first_line.starts_with("requestedName|") || first_line.starts_with("tankIDName|")))
                player->client_mac = security_network::login_mac(header);
            /*
              LOG SAFETY: the line is the player's. It used to go out whole:
              up to 16 KB, control and escape characters included - a client
              could print fake server lines ("[login] ... role=DEVELOPER") and,
              at the flood limit, roll the 100 MB of kept logs over in seconds
              (evidence gone). Printable ASCII only, at most 72 characters.
            */
            {
                std::string shown{};
                for (char c : first_line)
                {
                    if (shown.size() >= 72) { shown += "..."; break; }
                    shown += (c >= 0x20 && c < 0x7f) ? c : '?';
                }
                std::puts(shown.c_str());
            }
            /*
              CHAT DIAGNOSTIC: the owner's client needed two tries for a chat
              line or a command. The line's shape (never its content) and the
              packet kinds that came just before it show what the real client
              sends; action::input then logs what became of it.
            */
            if (first_line == "action|input")
            {
                std::string before{};
                for (const std::string &k : player->packet_trail) before += (before.empty() ? "" : ", ") + k;
                std::printf("[chat-shape] %s: %s | before: %s\n", player->growid.c_str(), text_packet_shape(data).c_str(), before.empty() ? "-" : before.c_str());
            }
            last_packet_kind = first_line.substr(0, 40);
            remember_kind(*player, first_line.starts_with("action|") || first_line.starts_with("protocol") || first_line.starts_with("tankIDName") || first_line.starts_with("requestedName")
                ? first_line.substr(0, first_line.find('|', first_line.starts_with("action|") ? 7 : 0)) : std::string{"text ?"});

            std::ranges::replace(header, '\n', '|');
            const std::vector<std::string> pipes = readch(header, '|');
            if (pipes.size() < 2) break;

            std::string action{};
            if (pipes[0ull] == "protocol" || pipes[0ull] == "tankIDName")
            {
                action = pipes[0ull];
            }
            /*
              Login block that arrives after the redirect.

              The Growtopia login uses two connections. On the second one the
              client starts with `tankIDName|` if it has a saved account name,
              and with `requestedName|` if it does NOT. Because login goes
              through the site for us, the client has no saved name and the
              block used to arrive with `requestedName|`:

                  requestedName|
                  f|1
                  protocol|225
                  ...
                  user|1
                  token|1124737807

              The router did not recognise this, so the packet went to NO
              handler and the client waited forever on the "Logging on..."
              screen. Both are the same login block and go to the same place.
            */
            else if (pipes[0ull] == "requestedName")
            {
                action = "tankIDName";
            }
            else action = std::format("{}|{}", pipes[0ull], pipes[1ull]);

            const bool login = action == "protocol" || action == "tankIDName";
            if ((login && player->authenticated) || (!login && !player->authenticated && action != "action|quit"))
            {
                if (action == "action|input") std::printf("[input] %s: ignored (not logged in yet)\n", player->growid.c_str());
                break;
            }
            if (const auto i = action_pool.find(action); i != action_pool.end())
                i->second(event, header);
            break;
        }
        case 4:
        {
            if (event.packet->dataLength < sizeof(::gamePacket)) break;
            if (!player->authenticated && data[4] != 0x1a) break;

            ::gamePacket gamePacket = make_gamePacket(event.packet->data);
            last_packet_kind = std::format("game 0x{:02x}", gamePacket.type & 0xff);
            /* SET_ICON_STATE carries the typing state in tileX (1 typing, 0 stopped, 2 a menu open): the chat diagnostic shows it */
            remember_kind(*player, (gamePacket.type & 0xff) == 0x12 ? std::format("{}={}", last_packet_kind, (int)gamePacket.punch.x) : last_packet_kind);
            if (anticheat::forged_packet_type(*event.peer, gamePacket.type)) break;
            /* Punch/place/wrench rate: requests beyond what any client can send are dropped. */
            if ((gamePacket.type & 0xff) == 0x03 && player->authenticated && !anticheat::tile_rate(*event.peer)) break;
            /* APP_INTEGRITY_FAIL: the official client's own anomaly self-report - a review signal, never proof. */
            if ((gamePacket.type & 0xff) == 0x19) { anticheat::client_integrity(*event.peer, gamePacket.id); break; }
            gamePacket.size = event.packet->dataLength - sizeof(::gamePacket); // @todo did i do this right? or check for flag ::EXTENDED

            if (const auto i = gamePacket_pool.find(gamePacket.type); i != gamePacket_pool.end())
                i->second(event, std::move(gamePacket));
            break;
        }
        default: remember_kind(*player, std::format("msg {} {}B", (int)data[0], data.size())); // @note any other message type, for the chat diagnostic
    }
    }
    catch (const std::exception &error)
    {
        std::printf("[error] packet handler threw (%s): %s\n", last_packet_kind.c_str(), error.what());
        if (event.peer->data) security_violation(*event.peer, "HANDLER_EXCEPTION", std::format("{} threw: {}", last_packet_kind, std::string{ error.what() }.substr(0, 80)), false);
    }
    catch (...)
    {
        std::printf("[error] packet handler threw (%s): unknown\n", last_packet_kind.c_str());
    }
    enet_packet_destroy(event.packet);
}
