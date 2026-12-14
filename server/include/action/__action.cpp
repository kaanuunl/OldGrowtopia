#include "pch.hpp"
#include "action/account_security.hpp"

#include "protocol.hpp"
#include "tankIDName.hpp"
#include "refresh_item_data.hpp"
#include "enter_game.hpp"

#include "dialog_return.hpp"
#include "friends.hpp"

#include "join_request.hpp"
#include "quit_to_exit.hpp"
#include "respawn.hpp"
#include "setSkin.hpp"
#include "input.hpp"
#include "drop.hpp"
#include "info.hpp"
#include "trash.hpp"
#include "wrench.hpp"
#include "itemfavourite.hpp"
#include "inventoryfavuitrigger.hpp"
#include "store.hpp"
#include "storenavigate.hpp"
#include "buy.hpp"
#include "trade.hpp"
#include "action/dialog_return/grow_pass.hpp"
#include "redeem_code.hpp"

#include "quit.hpp"

#include "__action.hpp"

std::unordered_map<std::string, std::function<void(ENetEvent&, const std::string&)>> action_pool
{
    {"protocol", std::bind(&action::protocol, std::placeholders::_1, std::placeholders::_2)},
    {"tankIDName", std::bind(&action::tankIDName, std::placeholders::_1, std::placeholders::_2)},
    {"action|refresh_item_data", std::bind(&action::refresh_item_data, std::placeholders::_1, std::placeholders::_2)}, 
    {"action|enter_game", std::bind(&action::enter_game, std::placeholders::_1, std::placeholders::_2)},
    
    {"action|dialog_return", std::bind(&action::dialog_return, std::placeholders::_1, std::placeholders::_2)},
    {"action|friends", std::bind(&action::friends, std::placeholders::_1, std::placeholders::_2)},
    {"action|AccountSecurity", std::bind(&account_security, std::placeholders::_1, std::placeholders::_2)}, // @note pause menu: Secure My Account

    {"action|join_request", [](ENetEvent &event, const std::string &header) { action::join_request(event, header, ""); }},
    {"action|quit_to_exit", std::bind(&action::quit_to_exit, std::placeholders::_1, std::placeholders::_2, false)},
    {"action|respawn", std::bind(&action::respawn, std::placeholders::_1, std::placeholders::_2)},
    {"action|respawn_spike", std::bind(&action::respawn, std::placeholders::_1, std::placeholders::_2)},
    {"action|setSkin", std::bind(&action::setSkin, std::placeholders::_1, std::placeholders::_2)},
    {"action|setRoleSkin", std::bind(&action::setRoleSkin, std::placeholders::_1, std::placeholders::_2)}, // @note "Select a role skin" (setSkin.cpp)
    {"action|input", std::bind(&action::input, std::placeholders::_1, std::placeholders::_2)},
    {"action|drop", std::bind(&action::drop, std::placeholders::_1, std::placeholders::_2)},
    {"action|info", std::bind(&action::info, std::placeholders::_1, std::placeholders::_2)},
    {"action|trash", std::bind(&action::trash, std::placeholders::_1, std::placeholders::_2)},
    {"action|wrench", std::bind(&action::wrench, std::placeholders::_1, std::placeholders::_2)},
    {"action|itemfavourite", std::bind(&action::itemfavourite, std::placeholders::_1, std::placeholders::_2)},
    {"action|inventoryfavuitrigger", std::bind(&action::inventoryfavuitrigger, std::placeholders::_1, std::placeholders::_2)},
    {"action|store", std::bind(&action::store, std::placeholders::_1, std::placeholders::_2)},
    {"action|storenavigate", std::bind(&action::storenavigate, std::placeholders::_1, std::placeholders::_2)},
    {"action|buy", std::bind(&action::buy, std::placeholders::_1, std::placeholders::_2, "")},
    {"action|battlepasspopup", &grow_pass_popup}, // @note the store's season banner (OPENDIALOG&battlepasspopup): the Grow Pass window
    {"action|showredeemcodewindow", &redeem_code_window}, // @note the store's Redeem Code button

    {"action|trade_started", std::bind(&action::trade_started, std::placeholders::_1, std::placeholders::_2)},
    {"action|trade_cancel", std::bind(&action::trade_cancel, std::placeholders::_1, std::placeholders::_2)},
    {"action|mod_trade", std::bind(&action::mod_trade, std::placeholders::_1, std::placeholders::_2)},
    {"action|rem_trade", std::bind(&action::rem_trade, std::placeholders::_1, std::placeholders::_2)},
    {"action|trade_lock", std::bind(&action::trade_lock, std::placeholders::_1, std::placeholders::_2)},
    {"action|trade_accept", std::bind(&action::trade_accept, std::placeholders::_1, std::placeholders::_2)},

    {"action|quit", std::bind(&action::quit, std::placeholders::_1, std::placeholders::_2)}
};