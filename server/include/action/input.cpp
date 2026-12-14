#include "pch.hpp"
#include "action/dialog_return/wrench_menu.hpp"

#include "tools/site_role.hpp"
#include "tools/random.hpp"
#include "commands/__command.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"

#include <ctime>
#include "tools/time.hpp"
#include "tools/public_chat.hpp"
#include "action/maladies.hpp"
#include "input.hpp"

namespace
{
    /*
      isspace() of a negative char is undefined: UTF-8 letters (Turkish
      ş, ğ, ı...) are negative as `char`, and the C runtime read outside its
      table - a line could be cut or dropped at random.
    */
    bool blank(char c) { return std::isspace((u_char)c) != 0; }

    /*
      CHAT DIAGNOSTIC: what became of a chat line (receive.cpp logs its
      shape). The command name is printed only when it is a real command;
      chat text never is.
    */
    void trace(const ::peer &p, const std::string &outcome)
    {
        std::printf("[input] %s: %s\n", p.growid.c_str(), outcome.c_str());
    }
}

std::string muffle(const std::string &text)
{
    /*
      Duct tape (Growtopia): every word comes out as a run of m's and f's of
      about the same length - "mfmm mmfmf". Colour codes are dropped first,
      so `4 can't sneak a readable letter through.
    */
    std::string plain{};
    plain.reserve(text.size());
    for (std::size_t i = 0; i < text.size(); ++i)
    {
        if (text[i] == '`' && i + 1 < text.size()) { ++i; continue; }
        plain += text[i];
    }
    std::string out{};
    out.reserve(plain.size());
    for (std::size_t i = 0; i < plain.size();)
    {
        if (blank(plain[i])) { out += ' '; ++i; continue; }
        std::size_t length = 0;
        while (i < plain.size() && !blank(plain[i]))
        {
            if (((u_char)plain[i] & 0xC0) != 0x80) ++length; // @note one per UTF-8 character
            ++i;
        }
        length = std::clamp<std::size_t>(length, 2, 10);
        out += 'm';
        for (std::size_t k = 1; k < length; ++k) out += RandomRange(0, 9) < 6 ? 'm' : 'f';
    }
    return out;
}

void action::input(ENetEvent& event, const std::string& header)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    ::hPipe hPipe{ header };
    std::string text = hPipe["text"];

    if (text.empty() || text.front() == '\r' || std::ranges::all_of(text, blank))
        return trace(*pPeer, std::format("ignored (empty text, {} bytes)", text.size()));
    text.erase(text.begin(), std::find_if_not(text.begin(), text.end(), blank));
    text.erase(std::find_if_not(text.rbegin(), text.rend(), blank).base(), text.end());
    if (text.empty()) return trace(*pPeer, "ignored (only spaces)"); // @note we recheck if empty since we did trimming.

    /*
      The spam guard counts chat lines only. Slash commands used to count too:
      a few quick ones (/ghost, /invis...) tripped "Spam detected" and the
      command itself was dropped. Commands that need a limit have their own
      cooldowns (/sb, /warp...). Staff are never held back by it.
    */
    const bool command_line = text.starts_with('/');
    const bool counted = !command_line && pPeer->role < MODERATOR;
    u_int now = ticks();
    if (counted)
    {
        pPeer->messages.push_back(now);
        if (pPeer->messages.size() > 5) pPeer->messages.pop_front();
    }
    if (counted && pPeer->messages.size() == 5 && now - pPeer->messages.front() < 6)
    {
        trace(*pPeer, "spam warning");
        on::ConsoleMessage(event.peer,
            "`6>>`4Spam detected! ``Please wait a bit before typing anything else.  "
            "Please note, any form of bot/macro/auto-paste will get all your accounts banned, so don't do it!");
    }
    else if (text.starts_with('/'))
    {
        send_action(*event.peer, "log", std::format("msg| `6{}``", text));
        std::string command = text.substr(1, text.find(' ') - 1);
        /* "/WARP", "/Warp" and "/warp" are the same command (Growtopia); the argument keeps its case */
        for (char &c : command) c = (char)std::tolower((u_char)c);

        auto it = cmd_pool.find(command);
        if (it == cmd_pool.end())
            if (const std::string_view emote = emote_prefix(command); !emote.empty())
            {
                text = std::format("/{}{}", emote, text.substr(1 + command.size())); // @note "/lovebug" runs as "/love"
                command = std::string{emote};
                it = cmd_pool.find(command);
            }
        if (it != cmd_pool.end())
        {
            /* A staff command looks exactly like an unknown command to everyone else (Growtopia) */
            /* /warp is staff's - and every Super Supporter's (Growtopia) */
            if (!can_use_command((::role)pPeer->role, command) && !(command == "warp" && supporter_tier(*pPeer) >= SUPER_SUPPORTER))
            {
                trace(*pPeer, std::format("command /{} refused (rank)", command));
                send_action(*event.peer, "log", "msg|`4Unknown command.`` Enter `$/?`` for a list of valid commands.");
                return;
            }
            /*
              Duct tape covers the commands that speak too (Growtopia: no
              broadcasts while taped) - /me and /sb would be another door
              around the mute.
            */
            if (pPeer->taped() && std::ranges::find(cmd_is_speech, command) != cmd_is_speech.end())
            {
                trace(*pPeer, std::format("command /{} refused (duct tape)", command));
                send_action(*event.peer, "log", "msg|`4Duct tape covers your mouth!`` You can't do that until it comes off.");
                return;
            }
            if (std::ranges::find(cmd_requires_arg, command) != cmd_requires_arg.end() && text.length() <= command.length()+1)
            {
                trace(*pPeer, std::format("command /{} without argument", command));
                send_action(*event.peer, "log", "msg|`4Unknown command.`` Enter `$/?`` for a list of valid commands.");
            }
            else
            {
                trace(*pPeer, std::format("command /{}", command));
                it->second(std::ref(event), std::move(text.substr(1)/* remove the '/' */));
            }
        }
        else
        {
            trace(*pPeer, std::format("unknown command ({} chars)", command.size()));
            send_action(*event.peer, "log", "msg|`4Unknown command.`` Enter `$/?`` for a list of valid commands.");
        }
    }
    else if (pPeer->recent_worlds.back().empty() || pPeer->netid == 0)
    {
        /*
          NO chat without entering a world.

          An empty world name passes the "same world" filter and the message went to
          other players in the world menu (the client normally does not send chat here;
          a hand-crafted packet can).
        */
        trace(*pPeer, "ignored (not in a world)");
        return;
    }
    else
    {
        if (auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
            w != worlds.end() && silenced_by_royal_lock(*w, *pPeer))
        {
            trace(*pPeer, "refused (royal lock silence)");
            send_varlist(event.peer, { "OnTalkBubble", pPeer->netid, "`4SILENCE, peasant!`` Only the king and his builders may speak here.", 0u, 1u });
            return;
        }
        /*
          MUTE = DUCT TAPE (Growtopia). A muted player (staff /mute or the
          site's panel) and one hit with a Duct Tape item still talk, but every
          word comes out muffled, for everyone - the tape on the mouth is drawn
          from the character state (see peer::taped()).
        */
        if (pPeer->taped()) text = muffle(text);
        /* Grumbleteeth (a malady): "chat characters replaced with m and f"; chatting is how it's caught */
        else if (has_mod(*pPeer, mod_kind::MALADY_GRUMBLETEETH)) text = muffle(text);
        else maybe_catch_malady(*event.peer, malady::GRUMBLETEETH, 500);
        /*
          The bubble in the SAME colour as the chat line.

          Previously only the chat line was coloured; in the bubble above the player
          the staff member's text stayed in the default colour.
        */
        const std::string &player_chat = std::format("CP:0_PL:0_OID:_player_chat={}", colored_message(text, (::role)pPeer->role));
        /*
          Name and TEXT in the same colour.

          The original line wrote the name in a fixed `6 (gold) and the text with `$.
          The rule on the site: the role decides the colour and paints the whole text -
          the founder's line dark from start to end, staff purple, the player's white.
        */
        const std::string &message = std::format(
            "CP:0_PL:0_OID:_CT:[W]_ <{}> {}``",
            titled_name(*pPeer),
            colored_message(text, (::role)pPeer->role)
        );
        int heard = 0;
        peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&event, &pPeer, &heard, player_chat, message](ENetPeer& p)
        {
            /* Invisible staff talk only to themselves and the other staff here (no bubble: send_varlist holds it back) */
            const ::peer *viewer = static_cast<::peer*>(p.data);
            if (unlisted_for(*pPeer, *viewer)) return;
            if (ignoring(*viewer, *pPeer)) return; // @note Ignore Player: no bubble, no line
            send_varlist(&p, { "OnTalkBubble", pPeer->netid, player_chat });
            on::ConsoleMessage(&p, pPeer->silent ? std::format("`8[invis]`` {}", message) : message);
            ++heard;
        });
        public_chat::record(*pPeer, text);
        trace(*pPeer, std::format("chat{} to {} in the world", pPeer->taped() ? " (muffled)" : "", heard));
    }
}
