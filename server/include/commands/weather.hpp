#pragma once

extern int get_weather_id(u_int item_id);

/*
  NO AD BOARDS IN THE SKY.

  The official client draws Anzu advertising billboards in the default sky
  while the world's current weather is 0 or 4 (it tests `weather & ~4`). Old
  Growtopia had none. Weather 23 builds the very same default background
  (sun, hills, clouds) in the client's weather factory, without the boards,
  so the default sky always goes out as 23.
*/
constexpr int NO_AD_SKY = 23;
constexpr int sky_weather(int id) noexcept { return (id & ~4) == 0 ? NO_AD_SKY : id; }

extern void weather(ENetEvent& event, const std::string_view text);
