#pragma once

/*
  IN-GAME TRADING - Growtopia protocol (verified from the client code):

    server -> client
      OnStartTrade(name, netid)            the trade window opens
      OnTradeStatus(netid, own label, other's label, data)
          data: "add_slot|<item>|<count>" lines + "locked|0" + "reset_locks|1"
                (resets acceptance, the accept button is locked for 2 s) + "accepted|0/1"
      OnForceTradeEnd                      the window closes
    client -> server
      action|trade_started  netid|x      the window opened
      action|mod_trade      itemID|x     an item was chosen from the backpack
      action|rem_trade      itemID|x     an item in the offer was touched
      action|trade_accept   status|0/1 + "item|<item>|<count>" (the counter-offer, as the player saw it)
      action|trade_cancel

  When both sides accept, the window closes and "Trade Confirmation" opens;
  if both say "Do The Trade!" the swap is made. At most 4 stacks; an untradeable
  item cannot be offered; just before the swap, ownership and backpack room are
  checked again.
*/

namespace action
{
    extern void trade_started(ENetEvent& event, const std::string& header);
    extern void trade_cancel(ENetEvent& event, const std::string& header);
    extern void mod_trade(ENetEvent& event, const std::string& header);
    extern void rem_trade(ENetEvent& event, const std::string& header);
    extern void trade_lock(ENetEvent& event, const std::string& header);
    extern void trade_accept(ENetEvent& event, const std::string& header);
}

/** "Trade" in the wrench menu and /trade: request a trade with `target`. */
extern void start_trade(ENetEvent &event, ENetPeer &target);
extern void cmd_trade(ENetEvent& event, const std::string_view text);

/** Window answers: `trade_item` (count) and `trade_confirm`. */
extern void trade_item_return(ENetEvent& event, const ::hPipe &hPipe);
extern void trade_confirm_return(ENetEvent& event, const ::hPipe &hPipe);

/**
 * Cancels the trade (leaving the world, disconnect, cancel button). The other
 * side is shown `overlay` (not shown if empty).
 */
extern void cancel_trade(ENetPeer &peer, const std::string &overlay = "Trade was canceled by the other player.");
