#pragma once

namespace on
{
    /**
     * Sends the player's clothing and character state (double jump, punch effect)
     * to EVERYONE IN THE WORLD. Clothing used to go only to the player themselves:
     * others never saw what they had just put on.
     */
    extern void SetClothing(ENetPeer &peer);

    /** Sends the clothing and state of `subject` to `target` only (to someone who just entered the world). */
    extern void SendClothingTo(ENetPeer &target, ENetPeer &subject);

    /**
     * Duct tape (mute) started or ended: redraws the player for everyone in the
     * world and writes Growtopia's mod line ("Duct tape has covered your
     * mouth!" / "Duct tape removed. OUCH!"). Does nothing when unchanged.
     */
    extern void RefreshTape(ENetPeer &peer);
}
