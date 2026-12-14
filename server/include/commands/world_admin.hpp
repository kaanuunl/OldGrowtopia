#pragma once

/* Staff world tools (world_admin.cpp): /nuke, /unnuke, /clearworld. */
extern void cmd_nuke(ENetEvent& event, const std::string_view text);
extern void cmd_unnuke(ENetEvent& event, const std::string_view text);
extern void cmd_clearworld(ENetEvent& event, const std::string_view text);
extern void cmd_resetworld(ENetEvent& event, const std::string_view text);

/* The /clearworld confirmation dialog ("clear_world"). */
extern void clear_world_return(ENetEvent &event, const ::hPipe &hPipe);

/* The /resetworld confirmation dialog ("reset_world"). */
extern void reset_world_return(ENetEvent &event, const ::hPipe &hPipe);
