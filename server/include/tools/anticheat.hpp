#pragma once

/*
  ANTI-CHEAT (server side).

  The client is never trusted. Every detector checks something the official
  client cannot produce, or produces only within known limits, and reports to
  `security_violation` (tools/security.cpp). That function records the event
  for the staff pages and applies the automatic-ban policy managed from the
  website (security_control + security_rules).

    proven      a request a genuine client cannot send: a server-only packet,
                a dialog that was never shown or whose embedded data changed,
                an item the account never held, extreme reach. Counts
                toward the automatic ban.
    suspicious  heuristics (speed, request rates, flooding, moving through walls). Staff
                review only, never an automatic ban.

  Blocking never depends on the rule mode: a forged request is always
  refused. The mode only decides what is recorded and whether it can ban.
*/
namespace anticheat
{
    long long now_ms();

    /* Every received packet: flood control. false = drop it (the peer is being disconnected). */
    bool packet(ENetPeer &peer);
    /* A game packet type that only the server sends. Records it; true = forged. */
    bool forged_packet_type(ENetPeer &peer, int type);

    /* Every OnDialogRequest sent to a client is remembered (proton/Variant.cpp). */
    void dialog_sent(ENetPeer &peer, const std::string &dialog);
    /* A dialog_return must answer a dialog this client was shown, with its embedded data unchanged. */
    bool dialog_genuine(ENetPeer &peer, const std::string &name, const ::hPipe &fields);

    /* The server moved this player (OnSetPos to itself, respawn, world entry). */
    void teleported(ENetPeer &peer);

    /* An item left the backpack (dropped, traded, sold, used up...). */
    void item_left(::peer &p, short id);
    /* The client used an item it does not hold. Desync right after the item left is tolerated. */
    void not_owned(ENetPeer &peer, short id, std::string_view action);

    /* TILE_CHANGE_REQUEST rate (punch, place, wrench). false = ignore this request. */
    bool tile_rate(ENetPeer &peer);
    /* A punch/place/wrench aimed beyond reach (staff excluded by the caller). */
    void out_of_reach(ENetPeer &peer, const ::gamePacket &packet);
    /* A tile request outside the world grid. */
    void invalid_tile(ENetPeer &peer, const ::gamePacket &packet);
    /*
      A pickup request for an object farther than reach (staff excluded by the caller).
      `tiles` is measured from the server-known position, `claimed_tiles` from the
      avatar position the client wrote into the pickup packet (NaN if unusable).
    */
    void far_pickup(ENetPeer &peer, float tiles, float claimed_tiles);
    /* Movement heuristics: speed and moving through solid blocks. */
    void movement(ENetPeer &peer, ::world &world, const ::pos &at);
    /*
      APP_INTEGRITY_FAIL (0x19): the official client reports its own anomaly
      checks (protected values changed, impossible physics), code in int @20.
      Some codes are heuristic, so this is a review signal, never proof.
    */
    void client_integrity(ENetPeer &peer, int code);

    /*
      DUPLICATION GUARD.

      Transfers (drop, pickup, trade...) must conserve every item: what left
      one container arrived in the other. A mismatch means a server bug that
      would clone items; the caller rolls the transfer back and staff get a
      critical alert. Counts are {item id -> amount} totals over all
      containers involved, before and after.
    */
    using totals = std::unordered_map<short, long long>;
    void add_slots(totals &t, const std::vector<::slot> &slots);
    void add_objects(totals &t, const std::vector<::object> &objects);
    bool conserved(ENetPeer &peer, std::string_view transfer, const totals &before, const totals &after);
}
