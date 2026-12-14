#pragma once

/* /ghost (staff only): no-collision movement until offline; does not toggle /invis. */
extern void ghost(ENetEvent& event, const std::string_view text);
