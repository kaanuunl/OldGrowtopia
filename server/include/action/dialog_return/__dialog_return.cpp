#include "pch.hpp"
#include "grow_pass.hpp"
#include "action/redeem_code.hpp"
#include "tools/interactions.hpp"

#include "popup.hpp"
#include "action/carnival.hpp"
#include "action/villains.hpp"
#include "action/fish_training.hpp"
#include "drop_item.hpp"
#include "trash_item.hpp"
#include "find_item.hpp"
#include "gateway_edit.hpp"
#include "action/friends.hpp"
#include "action/doors.hpp"
#include "billboard_edit.hpp"
#include "lock_edit.hpp"
#include "create_blast.hpp"
#include "change_address.hpp"
#include "rift.hpp"
#include "growscan.hpp"
#include "automate/machines.hpp"
#include "legendary.hpp"
#include "surgery.hpp"
#include "action/startopia.hpp"
#include "action/game_generator.hpp"
#include "achievements.hpp"
#include "wrench_menu.hpp"
#include "display_block.hpp"
#include "socialportal.hpp"
#include "megaphone.hpp"
#include "vending.hpp"
#include "weather.hpp"
#include "telephone.hpp"
#include "action/spirit_board.hpp"
#include "life_goals.hpp"
#include "xenonite.hpp"
#include "world_settings.hpp"
#include "magplant.hpp"
#include "area_lock.hpp"
#include "titles.hpp"
#include "boards.hpp"
#include "vip_entrance.hpp"
#include "friend_entrance.hpp"
#include "access_offer.hpp"
#include "action/trade.hpp"
#include "commands/world_admin.hpp"
#include "action/cooking.hpp"
#include "action/cybot.hpp"
#include "action/fish_tank.hpp"
#include "action/ads.hpp"
#include "action/outfits.hpp"
#include "action/security_camera.hpp"
#include "action/auction.hpp"
#include "action/adventure.hpp"
#include "commands/renderworld.hpp"

#include "__dialog_return.hpp"

std::unordered_map<std::string, std::function<void(ENetEvent &, const ::hPipe &)>> dialog_return_pool
{
    {"popup", std::bind(&popup, std::placeholders::_1, std::placeholders::_2)},

    {"drop_item", std::bind(&drop_item, std::placeholders::_1, std::placeholders::_2)},
    {"trash_item", std::bind(&trash_item, std::placeholders::_1, std::placeholders::_2)},
    {"find_item", std::bind(&find_item, std::placeholders::_1, std::placeholders::_2)},
    {"find_amount", std::bind(&find_amount, std::placeholders::_1, std::placeholders::_2)},

    {"gateway_edit", std::bind(&gateway_edit, std::placeholders::_1, std::placeholders::_2)},
    {"interaction_edit", std::bind(&interaction_edit, std::placeholders::_1, std::placeholders::_2)},
    {"door_edit", std::bind(&gateway_edit, std::placeholders::_1, std::placeholders::_2)},
    {"password_reply", std::bind(&password_door_reply, std::placeholders::_1, std::placeholders::_2)},
    {"sign_edit", std::bind(&gateway_edit, std::placeholders::_1, std::placeholders::_2)},

    {"lock_edit", std::bind(&lock_edit, std::placeholders::_1, std::placeholders::_2)},

    {"create_blast", std::bind(&create_blast, std::placeholders::_1, std::placeholders::_2)},
    {"socialportal", std::bind(&socialportal, std::placeholders::_1, std::placeholders::_2)},
    {"trade_history", [](ENetEvent &event, const ::hPipe &h) { if (h["buttonClicked"] == "back") action::friends(event, ""); }}, // @note Trade History's Back: the Social Portal
    {"friends", std::bind(&friends_return, std::placeholders::_1, std::placeholders::_2)},
    {"friend_options", std::bind(&friend_options_return, std::placeholders::_1, std::placeholders::_2)},
    {"guild", std::bind(&guild_return, std::placeholders::_1, std::placeholders::_2)},
    {"guild_member", std::bind(&guild_member_return, std::placeholders::_1, std::placeholders::_2)},
    {"megaphone", std::bind(&megaphone, std::placeholders::_1, std::placeholders::_2)},
    {"vending", std::bind(&vending_return, std::placeholders::_1, std::placeholders::_2)},
    {"vending_confirm", std::bind(&vending_confirm_return, std::placeholders::_1, std::placeholders::_2)},
    {"vending_hub", std::bind(&vending_hub_return, std::placeholders::_1, std::placeholders::_2)},
    {"weatherspcl", std::bind(&weather_return, std::placeholders::_1, std::placeholders::_2)},
    {"use_phone", std::bind(&telephone_return, std::placeholders::_1, std::placeholders::_2)},
    {"world_category", std::bind(&world_category_return, std::placeholders::_1, std::placeholders::_2)},
    {"world_timer", std::bind(&world_timer_return, std::placeholders::_1, std::placeholders::_2)},
    {"phone_crazyjim", std::bind(&crazy_jim_return, std::placeholders::_1, std::placeholders::_2)},
    {"phone_boo", std::bind(&boo_return, std::placeholders::_1, std::placeholders::_2)}, // @note 52368: the B.O.O. clears the world's ghosts
    {"spirit_board", std::bind(&spirit_board_return, std::placeholders::_1, std::placeholders::_2)}, // @note a seance (action/spirit_board.cpp)
    {"phone_lifegoals", std::bind(&life::goals_return, std::placeholders::_1, std::placeholders::_2)},
    {"phone_salesman_buy", std::bind(&sales_man_buy_return, std::placeholders::_1, std::placeholders::_2)},
    {"xenonite_edit", std::bind(&xeno::dialog_return, std::placeholders::_1, std::placeholders::_2)},
    {"phone_salesman", std::bind(&sales_man_return, std::placeholders::_1, std::placeholders::_2)},
    {"magplant", std::bind(&magplant_return, std::placeholders::_1, std::placeholders::_2)},
    {"area_lock_edit", std::bind(&area_lock_return, std::placeholders::_1, std::placeholders::_2)},
    {"revoke_lock_access", std::bind(&revoke_lock_access, std::placeholders::_1, std::placeholders::_2)},
    {"mailbox_edit", std::bind(&mailbox_return, std::placeholders::_1, std::placeholders::_2)},
    {"bulletin_edit", std::bind(&bulletin_return, std::placeholders::_1, std::placeholders::_2)},
    {"donation_edit", std::bind(&donation_return, std::placeholders::_1, std::placeholders::_2)},
    {"donation_confirm", std::bind(&donation_confirm, std::placeholders::_1, std::placeholders::_2)},
    {"title_edit", std::bind(&titles_return, std::placeholders::_1, std::placeholders::_2)},
    {"revoke_world_access", std::bind(&revoke_world_access, std::placeholders::_1, std::placeholders::_2)},
    {"trade_item", std::bind(&trade_item_return, std::placeholders::_1, std::placeholders::_2)},
    {"trade_confirm", std::bind(&trade_confirm_return, std::placeholders::_1, std::placeholders::_2)},
    {"recycle_confirm", std::bind(&recycle_confirm, std::placeholders::_1, std::placeholders::_2)},
    {"clear_world", std::bind(&clear_world_return, std::placeholders::_1, std::placeholders::_2)},
    {"reset_world", std::bind(&reset_world_return, std::placeholders::_1, std::placeholders::_2)},
    {"grow_pass", std::bind(&grow_pass_return, std::placeholders::_1, std::placeholders::_2)},
    {"redeem_code", &redeem_code_return},
    {"growscan", std::bind(&growscan_return, std::placeholders::_1, std::placeholders::_2)},
    {"auto_machine", std::bind(&machine_return, std::placeholders::_1, std::placeholders::_2)},
    {"surgery", std::bind(&surgery_return, std::placeholders::_1, std::placeholders::_2)},
    {"cooking_heat", std::bind(&cooking_return, std::placeholders::_1, std::placeholders::_2)},
    {"cybot_edit", std::bind(&cybot_return, std::placeholders::_1, std::placeholders::_2)},
    {"fish_tank", std::bind(&fish_tank_return, std::placeholders::_1, std::placeholders::_2)},
    {"growshow_tv", std::bind(&growshow_return, std::placeholders::_1, std::placeholders::_2)},
    {"phone_booth", std::bind(&phone_booth_return, std::placeholders::_1, std::placeholders::_2)},
    {"security_camera", std::bind(&cctv_return, std::placeholders::_1, std::placeholders::_2)},
    {"auction", std::bind(&auction_return, std::placeholders::_1, std::placeholders::_2)},
    {"adventure_gateway", std::bind(&adventure_return, std::placeholders::_1, std::placeholders::_2)},
    {"adventure_edit", std::bind(&adventure_return, std::placeholders::_1, std::placeholders::_2)},
    {"path_marker", std::bind(&adventure_return, std::placeholders::_1, std::placeholders::_2)},
    {"mannequin", std::bind(&mannequin_return, std::placeholders::_1, std::placeholders::_2)},
    {"ad_control", std::bind(&ad_control_return, std::placeholders::_1, std::placeholders::_2)},
    {"star_helm", std::bind(&star_helm_return, std::placeholders::_1, std::placeholders::_2)},
    {"star_voyage", std::bind(&star_voyage_return, std::placeholders::_1, std::placeholders::_2)},
    {"star_reactor", std::bind(&star_reactor_return, std::placeholders::_1, std::placeholders::_2)},
    {"game_generator", std::bind(&game_generator_return, std::placeholders::_1, std::placeholders::_2)},
    {"game_piece", std::bind(&game_piece_return, std::placeholders::_1, std::placeholders::_2)},
    {"carnival_booth", std::bind(&carnival_booth_return, std::placeholders::_1, std::placeholders::_2)},
    {"ringmaster", std::bind(&ringmaster_return, std::placeholders::_1, std::placeholders::_2)},
    {"crimefight", std::bind(&crimefight_return, std::placeholders::_1, std::placeholders::_2)},
    {"fish_port", std::bind(&fish_port_return, std::placeholders::_1, std::placeholders::_2)},
    {"legendary_wizard", std::bind(&legendary_wizard_return, std::placeholders::_1, std::placeholders::_2)},
    {"achievements", std::bind(&achievements_return, std::placeholders::_1, std::placeholders::_2)},
    {"vip_edit", std::bind(&vip_entrance_return, std::placeholders::_1, std::placeholders::_2)},
    {"change_address", std::bind(&change_address_return, std::placeholders::_1, std::placeholders::_2)},
    {"dialog_rift_cape", std::bind(&rift_cape_return, std::placeholders::_1, std::placeholders::_2)},
    {"display_block", std::bind(&display_block_return, std::placeholders::_1, std::placeholders::_2)},
    {"dialog_rift_wings", std::bind(&rift_wings_return, std::placeholders::_1, std::placeholders::_2)},
    {"friends_entrance_edit", std::bind(&friend_entrance_return, std::placeholders::_1, std::placeholders::_2)},
    {"acceptaccess", std::bind(&accept_access_return, std::placeholders::_1, std::placeholders::_2)},
    /* The wrench menu's windows (wrench_menu.cpp) */
    {"set_online_status", &wrench_menu_return},
    {"personalize_profile", &wrench_menu_return},
    {"wardrobe", &wrench_menu_return},
    {"notebook", &wrench_menu_return},
    {"seed_diary", &wrench_menu_return},
    {"growmojis", &wrench_menu_return},
    {"marvelous_missions", &wrench_menu_return},
    {"trade_scan", &wrench_menu_return},
    {"battle_pets", &wrench_menu_return},
    {"wrench_customization", &wrench_menu_return},
    {"wl_bank", &wrench_menu_return},
    {"card_battle_license", &wrench_menu_return},
    {"worlds_list", &wrench_menu_return},
    {"send_pm", &wrench_menu_return},
    {"report_player", &wrench_menu_return},
    {"staff_punish", &wrench_menu_return},
    {"view_clothes", &wrench_menu_return},
    {"view_inventory", &wrench_menu_return},
    {"render_world", &render_world_return}, // @note /renderworld (commands/renderworld.cpp)
};
