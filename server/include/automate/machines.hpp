#pragma once

/*
  AUTOMATION MACHINES (Growtopia, Role Up! update, wiki 2026-10-24):

    Heart of Gaia          - "tell it to target any tree of your choosing, and
                             it will harvest them AUTOMAGICALLY!"
    Tesseract Manipulator  - "target any block of your choosing, and it will
                             break them AUTOMATICALLY! ... will not drop gems"
    Techno-Organic Engine  - breaks blocks OR harvests trees, "and then
                             collecting a target drop", 3,000 at most, no remote

  Fuelled with Gems: one gem an action, an action every 1.5 seconds, from the
  top-left of the world to the bottom-right. A background behind a solid block
  is not broken. Machines work while their world is open (someone is in it).
*/

/** One step of every machine in every open world (call often; keeps its own 1.5 s beat). */
extern void machines_tick();

/** Wrench on a machine: fuel, target, (Techno-Organic Engine) mode and what it keeps. */
extern void show_machine(ENetEvent &event, ::world &world, const ::pos &at);

/** Its answers (dialog "auto_machine"). */
extern void machine_return(ENetEvent &event, const ::hPipe &hPipe);

/** Breaking one is refused while it holds gems or items (the reason; empty when it may be broken). */
extern std::string machine_break_refusal(::world &world, const ::pos &at);
