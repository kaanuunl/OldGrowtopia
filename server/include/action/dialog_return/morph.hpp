#pragma once

/*
  MORPH (Growtopia wiki "Mods/Morph"): "allows the player to switch between
  its wearable form and its morph form by wrenching oneself and clicking
  'Transform'" - Nix, Edward, Yasuke, the Space pets, the Brawlhalla and
  Assassin's Creed heroes...

  The client draws the morph form only when the server tells it to
  (OnSetItemTransform <item> on the wearer's netID, 5.60 client); every
  transform of a player is switched off with OnClearItemTransforms. The form
  rides with the clothes: whoever is sent a player's clothes is also sent
  their transform.
*/

/** Items with the Morph mod (the wiki's "Morph" category, matched to items.dat by name). */
extern bool morph_item(int id) noexcept;

/** The Transform buttons of your own wrench menu (one per worn Morph item). */
extern std::string morph_buttons(const ::peer &p);

/** A Transform button of your own wrench menu; false when `clicked` isn't one. */
extern bool morph_button(ENetEvent &event, const std::string &clicked);

/** After `subject`'s clothes went to `target`: their morph form, if they are transformed. */
extern void send_morph(ENetPeer &target, const ::peer &subject);

/** The transformed item was taken off: forget it. true = the world must be told (OnClearItemTransforms). */
extern bool morph_taken_off(::peer &p);
