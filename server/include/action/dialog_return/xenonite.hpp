#pragma once

/*
  XENONITE CRYSTAL (Growtopia): grants or blocks super powers for everyone in
  the world. The settings are the crystal's tile extra (0x12): a u8 and a u32
  of force/block bits, the same bits the client reads.
*/
namespace xeno
{
    enum flag : u_char {
        F_DOUBLE_JUMP = 1 << 0, B_DOUBLE_JUMP = 1 << 1,
        F_HIGH_JUMP = 1 << 2,   B_HIGH_JUMP = 1 << 3,
        F_STRONG_PUNCH = 1 << 4, B_STRONG_PUNCH = 1 << 5,
        F_SPEED = 1 << 6,       B_SPEED = 1 << 7
    };
    enum flag2 : u_int {
        F_HEAT_RESIST = 1 << 0, B_HEAT_RESIST = 1 << 1,
        F_LONG_PUNCH = 1 << 2,  B_LONG_PUNCH = 1 << 3,
        B_POWERUPS = 1 << 4,
        F_LONG_BUILD = 1 << 5,  B_LONG_BUILD = 1 << 6
    };

    struct powers { u_char flags{}; u_int flags2{}; };

    /** The crystal settings of the world the player stands in (none outside a world). */
    extern powers powers_for(const ::peer &p);

    /** Wrench: the owner (or those with access) sets the powers, visitors see them. */
    extern void show(ENetEvent &event, ::world &world, const ::pos &at);
    extern void dialog_return(ENetEvent &event, const ::hPipe &hPipe); // @note "xenonite_edit"

    /** Everyone's character state in the world again (after a change, a new or a broken crystal). */
    extern void refresh(::world &world, bool announce);

    /** One line about the world's crystal for a player entering it ("" when nothing is set). */
    extern std::string summary(const ::world &world);
}
