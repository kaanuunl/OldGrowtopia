#pragma once

extern void socialportal(ENetEvent& event, const ::hPipe &hPipe);

/* Friends */
extern void show_friends(ENetEvent& event);
extern void friends_return(ENetEvent& event, const ::hPipe &hPipe);
extern void friend_options_return(ENetEvent& event, const ::hPipe &hPipe);
extern void add_friend(ENetEvent& event, ::peer &target);
extern void remove_friend_of(ENetEvent& event, ::peer &target);
extern void social_login(ENetEvent& event);

/* Guild */
extern void show_guild(ENetEvent& event);
extern void guild_return(ENetEvent& event, const ::hPipe &hPipe);
extern void guild_member_return(ENetEvent& event, const ::hPipe &hPipe);
extern void invite_to_guild(ENetEvent& event, ::peer &target);
