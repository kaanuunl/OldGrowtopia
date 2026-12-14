#pragma once

/*
  SPIRIT BOARD / DARK SPIRIT BOARD (B.O.O. Update, May 2018; wiki "Spirit Board",
  "Dark Spirit Board", "Boss Ghost").

  Wrenched, the board holds a seance. With nobody else near the planchette only
  wobbles; with enough people within 3 tiles (2 for a Spirit Board, 5 for a Dark
  Spirit Board) the spirit answers:
    "What do you require of us?"  - an item it wants worn: its first letter, how
                                    many must wear it, its rarity and one of the
                                    seeds it is spliced from ("How is it made?"
                                    may name the other one);
    "How can we bring you here?"  - once enough of them wear it: a riddle about
                                    its mood; everyone at the board must do that
                                    emote at the same time.
  Then a Spirit Board lets 1-5 Ghosts or Mind Ghosts out; a Dark Spirit Board
  explodes, lets 6-8 out, or summons the Boss Ghost.
*/

/** Wrench on a Spirit Board or a Dark Spirit Board. */
extern void show_spirit_board(ENetEvent &event, ::world &world, const ::pos &tile);

/** "spirit_board": the questions. */
extern void spirit_board_return(ENetEvent &event, const ::hPipe &hPipe);

/** An emote (the client's /name: "wave", "idk", "fold"...): the answer to a board's riddle. */
extern void spirit_board_emote(ENetPeer &peer, std::string_view emote);
