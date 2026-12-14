#pragma once

namespace on
{
    extern void SetBux(ENetEvent& event);

    /**
     * The store's Grow Voucher card (the "G" left of the gems): the count of
     * Grow Vouchers (item 10858) in the backpack. Never sent before, so the
     * client drew whatever its counter held - a garbage negative number on
     * new accounts. Sent at login and before every store page.
     */
    extern void SetVouchers(ENetPeer &peer);

    /** Unlocks the skin colours the player is entitled to (staff: all of them). */
    extern void SkinUnlocks(ENetPeer &peer);
}
