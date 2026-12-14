#pragma once

constexpr short RIFT_CAPE = 10424;
constexpr short RIFT_WINGS = 11478;

/** OnRiftCape / OnRiftWings of `subject` to `target`, if they wear either. */
extern void send_rift(ENetPeer &target, const ::peer &subject);

/** The customisation window of the worn Rift Cape or Rift Wings (both styles). */
extern void show_rift(ENetEvent &event, bool wings);

/** Answer of `dialog_rift_cape` / `dialog_rift_wings`. */
extern void rift_cape_return(ENetEvent &event, const ::hPipe &hPipe);
extern void rift_wings_return(ENetEvent &event, const ::hPipe &hPipe);
