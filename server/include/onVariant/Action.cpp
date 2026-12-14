#include "pch.hpp"
#include "action/spirit_board.hpp"
#include "Action.hpp"

void on::Action(ENetEvent& event, const std::string_view text) 
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    const std::string_view name = text.substr(0, text.find(' ')); // @note "/wave hi" is still /wave

    /*
      Faces (Growtopia /smile /cry /sad /mad /wink): the client puts on the
      face from the emoticon in the player's talk bubble, the same as when
      ":'(" is typed - it has no OnAction for them.
    */
    const std::string_view face =
        (name == "smile") ? ":)" : (name == "cry") ? ":'(" : (name == "sad") ? ":(" :
        (name == "mad") ? ">:(" : (name == "wink") ? ";)" : "";
    if (!face.empty())
    {
        if (pPeer->netid == 0 || pPeer->recent_worlds.back().empty()) return;
        const int netid = pPeer->netid;
        peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) {
            send_varlist(&p, { "OnTalkBubble", netid, std::string{face}, 0u }, netid);
        });
        return;
    }

    std::string_view to_slang = 
        (name == "facepalm") ? "fp" : 
        (name == "shrug") ? "idk" : 
        (name == "foldarms") ? "fold" : 
        (name == "fa") ? "fold" : 
        (name == "stubborn") ? "fold" : 
        (name == "eyeroll") ? "rolleyes" : 
        (name == "laugh") ? "lol" : 
        (name == "kiss") ? "love" : name;
    const std::string action = '/' + std::string(to_slang);
    spirit_board_emote(*event.peer, to_slang); // @note the answer to a Spirit Board's riddle

    /*
      An emote is for EVERYONE in the world (Growtopia): it used to reach only
      the player who typed it. send_varlist keeps a /invis staff member's
      emote from players (netid filter).
    */
    if (pPeer->netid == 0 || pPeer->recent_worlds.back().empty())
        return send_varlist(event.peer, { "OnAction", action }, pPeer->netid);
    const int netid = pPeer->netid;
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) {
        send_varlist(&p, { "OnAction", action }, netid);
    });
}
