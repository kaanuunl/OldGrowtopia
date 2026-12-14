#pragma once

/** Weather machine of any kind (classic, special-effect, sprite, infinity). */
extern bool is_weather_machine(const ::item &item);

/** The weather id the world shows now (0 = none). */
extern int active_weather(const ::world &world);

/** Punch: switch the machine on/off; the previously running machine goes off. */
extern void toggle_weather_machine(ENetEvent &event, ::world &world, ::block &block, const ::item &item, const ::pos &at);

/** Wrench: settings of Stuff / Background / Heatwave. false = this machine has no settings. */
extern bool show_weather_settings(ENetEvent &event, ::world &world, const ::pos &at);

extern void weather_return(ENetEvent &event, const ::hPipe &hPipe);
