#pragma once

/*
  LOCK ACCESS OFFERS - as in Growtopia: when the owner adds a player to a lock
  (World Lock or area lock), access is not granted immediately. The player gets
  "<owner> wants to add you to a <lock>. Wrench yourself to accept.";
  the player wrenches themselves and accepts or rejects the offer.
*/

/** The owner offers `target` access to this lock (messages included). */
extern void offer_lock_access(ENetEvent &event, ENetPeer &target, ::world &world, const ::pos &lock);

/** Pending offer rows in this world for the player who wrenched themselves (window text). */
extern std::string access_offer_rows(const ::peer &p);

/** "Accept Access" / "Reject Access" in the wrench menu. */
extern void accept_lock_access(ENetEvent &event);

/** Answer of the "Accept Access To World" confirmation (`acceptaccess`): the access is granted here. */
extern void accept_access_return(ENetEvent &event, const ::hPipe &hPipe);
extern void reject_lock_access(ENetEvent &event);

/** Offers are dropped when the player leaves the world. */
extern void drop_access_offers(::peer &p);
