#include "pch.hpp"
#include "action/special_worlds.hpp"
#include "action/fish_training.hpp"
#include "action/ghosts.hpp"
#include "action/steam.hpp"
#include "automate/geiger.hpp"
#include "action/cooking.hpp"
#include "action/cybot.hpp"
#include "action/fish_tank.hpp"
#include "action/heart_monitor.hpp"
#include "action/outfits.hpp"
#include "action/fossils.hpp"
#include "tools/site_bridge.hpp"
#include "tools/social.hpp"
#include "tools/random.hpp"
#include "tools/time.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "world.hpp"
#include "action/dialog_return/legendary.hpp"

#include <cstring>

char get_type(const ::item &item)
{
    if (item.id == DATA_BEDROCK) return '\x2a'; // @note the world's data tile
    switch (item.type)
    {
        case type::MAIN_DOOR: case type::DOOR: case type::PORTAL: return '\x01';
        case type::SIGN: return '\x02';
        case type::LOCK: return '\x03';
        case type::SEED: return '\x04';
        case type::RANDOM: return '\x08';
        case type::PROVIDER: return '\x09';
        case type::DISPLAY_BLOCK: return '\x17';
        case type::VENDING_MACHINE: return '\x18';
        case type::MAGPLANT: return '\x3e'; // @note "item sucker" on the client
        /*
          Tesseract Manipulator, Heart of Gaia, Techno-Organic Engine. The client
          needs their extra data: without it a Heart of Gaia froze and dropped
          every client that saw it, and its world could no longer be entered.
        */
        case type::AUTO_BREAK_BLOCK: return '\x45';
        case type::AUTO_BREAK_TREE: return '\x46';
        case type::AUTO_BREAK: return '\x47';

        /*
          Other items for which the client expects EXTRA DATA.

          The client reads a tile's extra data according to the item's type. For the
          items below no extra data used to be written at all: when one was placed the
          client took the bytes of the following tiles for its data, and when the world
          was re-entered everything after that tile loaded corrupted (the Magplant
          looked broken for the same reason). They have no function on the server yet;
          at least empty/default data is written so the world does not get corrupted.
        */
        case type::MAILBOX: return '\x06';
        case type::BULLETIN: return '\x07';
        case type::ACHIEVEMENT: return '\x0a';
        case type::HEART_MONITOR: return '\x0b';
        case type::DONATION_BOX: return '\x0c';
        case type::MANNEQUIN: return '\x0e';
        case type::MAGIC_EGG: return '\x0f';
        case type::GAME_BLOCK: return '\x10';
        case type::GAME_GENERATOR: return '\x11';
        case type::XENONITE: return '\x12';
        case type::BOOTH: return '\x13';
        case type::CRYSTAL: return '\x14';
        case type::CRIME_IN_PROGRESS: return '\x15';
        case type::FISH_TANK_PORT: return '\x19';
        case type::FORGE: return '\x1b';
        case type::GIVING_TREE: return '\x1c';
        case type::STEAM_ORGAN: return '\x1e';
        case type::SEWING_MACHINE: return '\x20';
        case type::COUNTRY_FLAG: return '\x21';
        case type::LOBSTER_TRAP: return '\x22';
        case type::PAINTING_EASEL: return '\x23';
        case type::PET_TRAINER: return '\x25';
        case type::STEAM_ENGINE: return '\x26';
        case type::LOCK_BOT: return '\x27';
        case type::SFX_WEATHER_MACHINE: return '\x28';
        case type::SPIRIT_STORAGE: return '\x29';
        case type::GEIGER_CHARGER: return '\x39';
        case type::COOKING_OVEN: return '\x37';   // @note 5.61: u32 heat | u32 n | n x u32 | u32 (parser 0x100b63b53)
        case type::CYBLOCK_BOT: return '\x3f';    // @note action/cybot.cpp
        case type::CONTAINMENT_FIELD_POWER_NODE: return '\x43';
        case type::SPIRIT_BOARD: return '\x44';
        case type::DISPLAY_SHELF: return '\x2b';
        case type::VIP_ENTRANCE: return '\x2c';
        case type::FRIEND_ENTRANCE: return '\x51';
        case type::CHALLENGE_TIMER: return '\x2d';
        case type::FISH_MOUNT: return '\x2f';
        case type::PORTRAIT: return '\x30';
        case type::SPRITE_WEATHER_MACHINE: return '\x31';
        case type::FOSSIL_PREP_STATION: return '\x32';
        case type::DNA_PROCESSOR: return '\x33';
        case type::GROWSCAN: return '\x42'; // @note GrowScan 9000: one byte (client 4.19)
        case type::TRAINING_PORT: return '\x3d'; // @note its fish (action/fish_training.cpp)
    }
    return '\x00';
}

namespace
{
    /* Empty data the client expects for extra-data types that have no function. */
    void write_default_extra(::blob &blob, char type)
    {
        auto str = [&]() { blob.i16(0); };           // @note empty text (u16 length)
        auto u16s = [&](int n) { for (int i = 0; i < n; ++i) blob.i16(0); };
        auto u32s = [&](int n) { for (int i = 0; i < n; ++i) blob.u32(0); };
        switch (type)
        {
            case '\x06': case '\x07': case '\x0c': str(); str(); str(); blob.u8(0); break; // mailbox, bulletin, donation box
            case '\x0a': u32s(1); blob.u8(0); break;                    // achievement block
            case '\x0b': u32s(1); str(); break;                         // heart monitor
            case '\x0e': str(); blob.u8(0); u32s(1); u16s(9); break;    // mannequin
            case '\x0f': u32s(1); break;                                // magic egg
            case '\x10': blob.u8(0); break;                             // game block
            case '\x12': blob.u8(0); u32s(1); break;                    // xenonite
            case '\x13': u16s(9); break;                                // phone booth
            case '\x14': str(); break;                                  // crystal
            case '\x15': str(); u32s(1); blob.u8(0); break;             // crime in progress
            case '\x19': blob.u8(0); u32s(1); break;                    // fish tank
            case '\x1b': u32s(1); break;                                // forge
            case '\x1c': u16s(1); u32s(1); break;                       // giving tree
            case '\x1e': blob.u8(0); u32s(1); break;                    // steam organ
            case '\x20': u16s(1); break;                                // sewing machine
            case '\x21': str(); break;                                  // country flag
            case '\x23': u32s(1); str(); break;                         // painting easel
            case '\x25': str(); u32s(2); break;                         // pet trainer
            case '\x26': case '\x27': case '\x28': case '\x29': case '\x32': case '\x39':
                u32s(1); break;                                         // steam engine, lock bot, weather, spirit storage, fossil prep, geiger charger
            case '\x2b': u32s(4); break;                                // display shelf
            case '\x2c': blob.u8(0); u32s(2); break;                    // vip entrance
            case '\x2f': str(); u32s(1); blob.u8(0); break;             // fish mount
            case '\x30': str(); u32s(7); u16s(2); break;                // portrait
            case '\x31': u32s(2); blob.u8(0); break;                    // guild/stuff weather machine
            case '\x42': blob.u8(0); break;                             // growscan 9000
            case '\x44': u32s(1); str(); str(); u32s(1); break;        // spirit board (5.61: u32, 2 texts, u32 count + count x u32)
            case '\x45': case '\x46': u32s(3); break;                 // tesseract manipulator, heart of gaia (a 4th u32 only from world version 8)
            default: break;                                             // game generator, lobster trap, challenge timer, dna: no data
        }
    }
}

void block::reset()
{
    this->fg = 0;
    this->bg = 0;
    for (u_char &s : this->state) s = 0;
}

::blob block::to_blob() const
{
    blob blob;
    blob.i16(this->fg);
    blob.i16(this->bg);
    blob.u8(this->state[0]);
    blob.u8(this->state[1]);
    blob.u8(this->state[2]);
    blob.u8(this->state[3]);

    return blob;
}

::blob object::to_blob() const
{
    blob blob;
    blob.i16(this->id);
    blob.f32(this->pos.x);
    blob.f32(this->pos.y);
    blob.i16(this->count);
    blob.i32(this->uid);

    return blob;
}

::blob door::to_blob() const
{
    blob blob;
    blob.i16(this->label.length());
    for (char c : this->label) blob.u8(c);
    blob.u8(this->is_public ? 0x00 : DOOR_LOCKED); // @note client: 0x08 = locked door (shows `w<Locked>`` to someone without access)

    return blob;
}

::blob sign::to_blob() const
{
    blob blob;
    blob.i16(this->label.length());
    for (char c : this->label) blob.u8(c);
    blob.u32(this->idk);

    return blob;
}

::blob tree::to_blob(bool seconds) const
{
    blob blob;
    blob.i32((seconds) ? ticks() - this->tick : this->tick);
    blob.u8(this->fruit);

    return blob;
}

/*
  TILE EXTRA DATA - A SINGLE WRITER.

  The world data sent to the client (serialize), a single tile update
  (send_tile_update) and the database record must use the same format. There
  used to be three separate copies and they had drifted apart:
    - if there was NO record for a door/sign/tree, no extra data was written at
      all but the type byte was written (or the loader kept reading): all the
      following tiles shifted and the world loaded corrupted
    - for Display Block (0x17) and Vending Machine (0x18) the type byte was
      written but their data was never written
  If no record is found a DEFAULT value is written; the byte stream never shifts.

  @param for_client  to the client (tree: elapsed seconds, lock data) or
                     to the database (tree: raw time, no lock data)
*/
void write_tile_extra(::blob &blob, const ::world &world, const ::block &block, const ::pos &at, bool for_client, bool staff_view)
{
    const char type = get_type(id_to_item(block.fg));
    if (type <= '\x00') return;
    if (for_client) blob.u8(type);

    switch (type)
    {
        case '\x01': /*doors, portal*/
        {
            auto door = std::ranges::find(world.doors, at, &::door::pos);
            ::door shown = (door != world.doors.end()) ? *door : ::door("", "", "", at);
            if (staff_view && for_client) shown.is_public = true; // @note staff enter locked doors (staff_view_for)
            blob.push_back(shown.to_blob());
            break;
        }
        case '\x02': /*sign*/
        {
            auto sign = std::ranges::find(world.signs, at, &::sign::pos);
            blob.push_back((sign != world.signs.end()) ? sign->to_blob() : ::sign("", at).to_blob());
            break;
        }
        case '\x03': /*lock*/
        {
            if (!for_client) break; // @note lock settings are in separate columns
            /*
              The client's lock format: u8 setting | u32 owner | u32 n | n x u32 access.
              Previously n was written but the ids were NOT: all the tiles after a lock
              that had access granted shifted on the client. The client draws the keyhole
              (owner green, access empty, others red) from this list.
            */
            if (is_tile_lock(block.fg))
            {
                /* Area lock: the owner is the lock's owner, not the world's */
                const ::area_lock *area = nullptr;
                for (const ::area_lock &l : world.area_locks) if (l.pos == at) { area = &l; break; }
                /* Area lock settings: 0x01 ignore empty air, 0x40 only allow building, 0x80 admins are limited */
                blob.u8(area ? (u_char)((area->ignore_air ? 0x01 : 0) | (area->build_only ? 0x40 : 0) | (area->admins_limited ? 0x80 : 0)) : 0);
                blob.i32(area ? area->owner : 0);
                blob.i32(area ? (int)area->access.size() : 0);
                if (area) for (int uid : area->access) blob.i32(uid);
                break;
            }
            /* A custom Music BPM travels as a negative entry at the end of the access list (Growtopia) */
            const bool custom_bpm = world.bpm != 100;
            blob.u8(world.lock_state & ~SILENCE); // @note SILENCE is server-only
            blob.i32(world.owner);
            blob.i32((int)std::ranges::count_if(world.access, [](int uid) { return uid != 0; }) + (custom_bpm ? 1 : 0));
            for (int uid : world.access) if (uid != 0) blob.i32(uid);
            if (custom_bpm) blob.i32(-(int)world.bpm);
            break;
        }
        case '\x04': /*seed*/
        {
            auto tree = std::ranges::find(world.trees, at, &::tree::pos);
            blob.push_back((tree != world.trees.end()) ? tree->to_blob(for_client) : ::tree(for_client ? 0 : ticks(), 0, at).to_blob(for_client));
            break;
        }
        case '\x08': /*dice, roshambo*/
        {
            /*
              The client expects a 1-byte face value in this tile. The type byte used to be
              written without the value: in a world with a die placed all the following
              tiles shifted.
            */
            if (!for_client) break; // @note the value is not saved, the die starts from scratch
            auto random = std::ranges::find(world.random_blocks, at, &::random_block::pos);
            blob.u8((random != world.random_blocks.end()) ? random->value : 0);
            break;
        }
        case '\x09': /*provider: ATM, chicken, cow, science station...*/
        {
            /* The client expects the elapsed time (seconds); when it is ready it draws the product above it. */
            if (!for_client) break; // @note in the `providers` column
            auto provider = std::ranges::find(world.providers, at, &::tree::pos);
            blob.u32((provider != world.providers.end()) ? ticks() - provider->tick : 0x7fffffffu);
            break;
        }
        case '\x2c': /*vip entrance: u8 flags | u32 owner | u32 n | n x u32 user ID (The List)*/
        {
            if (!for_client) break; // @note in the `vip_entrances` column
            auto vip = std::ranges::find(world.vip_entrances, at, &::vip_entrance::pos);
            const bool set = vip != world.vip_entrances.end();
            blob.u8(0);
            blob.i32(set ? vip->owner : world.owner);
            blob.i32(set ? (int)vip->list.size() : 0);
            if (set) for (int uid : vip->list) blob.i32(uid);
            break;
        }
        case '\x2a': /* Data Bedrock: u8 0 | u8 0 - at our world version (0) the client reads nothing more */
        {
            if (!for_client) break;
            blob.u8(0);
            blob.u8(0);
            break;
        }
        case '\x51': /* Friends Entrance: u32 owner | u16 unknown | u16 count | count x u32 friend ID */
        {
            if (!for_client) break; // Owner records have their own column; old block blobs stay readable.
            const auto entrance = std::ranges::find(world.friend_entrances, at, &::friend_entrance::pos);
            const bool found = entrance != world.friend_entrances.end();
            const auto count = found ? std::min(entrance->friends.size(), FRIEND_ENTRANCE_LIMIT) : 0;
            blob.i32(found ? entrance->owner : world.owner);
            blob.i16(0); // Undocumented reserved field, not VIP flags.
            blob.i16(static_cast<short>(count));
            if (found) for (std::size_t i = 0; i < count; ++i) blob.i32(entrance->friends[i]);
            break;
        }
        case '\x3e': /*magplant*/
        {
            if (!for_client) break; // @note in the `magplants` column
            auto m = std::ranges::find(world.magplants, at, &::magplant::pos);
            const bool set = m != world.magplants.end() && m->item != 0;
            blob.u32(set ? (u_int)m->item : 0u);
            blob.u32(set ? (u_int)m->amount : 0u);
            /*
              u16 flags: low byte magnet (collecting), high byte remote.
              If the remote byte is not ON, the client does not draw the picture of the
              item in the machine over the Magplant Remote in the backpack.
            */
            blob.i16(set ? (block.fg == 5638 ? 0x0101 : 0x0001) : 0); // @note only the MAGPLANT 5000 has a remote
            blob.u32((u_int)magplant_capacity(block.fg));
            break;
        }
        case '\x29': /*spirit storage unit: the ghosts it holds (the client shows 5% each)*/
        {
            if (for_client) blob.u32(ssu_ghosts(world, cord((int)at.x, (int)at.y)));
            break;
        }
        case '\x26': /*steam engine: its temperature (the client cools it a degree a second)*/
        {
            if (for_client) blob.u32(steam_engine_temp(world, cord((int)at.x, (int)at.y)));
            break;
        }
        case '\x37': /*cooking oven: heat a second (0 idle, 3/6/9), (ingredient, heat taken) pairs, 0 - the client keeps cooking them itself (action/cooking.cpp)*/
        {
            if (for_client) write_oven(blob, world, cord((int)at.x, (int)at.y));
            break;
        }
        case '\x3f': /*CyBot: its commands and whether it runs (action/cybot.cpp)*/
        {
            if (for_client) write_cybot(blob, world, cord((int)at.x, (int)at.y));
            break;
        }
        case '\x39': /*geiger charger: the seconds the counter inside has charged (0 = empty)*/
        {
            if (for_client) blob.u32(geiger_charger_seconds(world, cord((int)at.x, (int)at.y)));
            break;
        }
        case '\x43': /*containment field power node: power, its field's other corners*/
        {
            if (for_client) write_containment_node(blob, world, at);
            break;
        }
        case '\x32': /*Fossil Prep Station: seconds until the fossil is ready (action/fossils.cpp)*/
        {
            if (for_client) write_fossil_prep(blob, world, cord((int)at.x, (int)at.y));
            break;
        }
        case '\x13': /*Phone Booth: the stored outfit (action/outfits.cpp)*/
        {
            if (for_client) write_phone_booth(blob, world, cord((int)at.x, (int)at.y));
            break;
        }
        case '\x0e': /*Mannequin: its sign and clothes (action/outfits.cpp)*/
        {
            if (for_client) write_mannequin(blob, world, cord((int)at.x, (int)at.y));
            break;
        }
        case '\x0b': /*Heart Monitor: its owner (action/heart_monitor.cpp)*/
        {
            if (for_client) write_heart_monitor(blob, world, cord((int)at.x, (int)at.y));
            break;
        }
        case '\x19': /*Fish Tank Port: the fish swimming in the tank (action/fish_tank.cpp)*/
        {
            if (for_client) write_fish_tank(blob, world, cord((int)at.x, (int)at.y));
            break;
        }
        case '\x3d': /*training port*/
        {
            if (for_client) write_fish_port(blob, world, at); // @note in the `fish_ports` column
            break;
        }
        default:
        {
            if (for_client && type == '\x10') // @note a game piece: its team (action/game_generator.cpp)
            {
                auto piece = std::ranges::find(world.game_pieces, at, &::game_piece::pos);
                blob.u8(piece != world.game_pieces.end() ? piece->team : 0);
                break;
            }
            if (for_client) write_default_extra(blob, type);
            break;
        }
        case '\x47': /*techno-organic engine: 3 x u32, then the item sucker block - the drop it keeps*/
        {
            if (!for_client) break; // @note in the `machines` column
            blob.u32(0u); blob.u32(0u); blob.u32(0u);
            const ::machine *m = nullptr;
            for (const ::machine &it : world.machines) if (it.pos == at) m = &it;
            const bool set = m && m->collect != 0;
            blob.u32(set ? (u_int)m->collect : 0u);
            blob.u32(set ? (u_int)m->collected : 0u);
            blob.i16(set ? 0x0001 : 0);             // @note magnet on, no remote
            blob.u32((u_int)TECHNO_CAPACITY);
            break;
        }
        case '\x12': /*xenonite crystal: u8 + u32 force/block bits*/
        {
            if (!for_client) break; // @note in the `xenonite` column
            blob.u8(world.xeno_flags);
            blob.u32(world.xeno_flags2);
            break;
        }
        case '\x17': /*display block*/
        {
            if (!for_client) break; // @note in the `displays` column
            auto display = std::ranges::find(world.displays, at, &::display::pos);
            blob.u32((display != world.displays.end()) ? display->id : 0u);
            break;
        }
        case '\x28': /*weather machine (Background, Heatwave, ...)*/
        {
            if (!for_client) break; // @note in the `weathers` column
            auto w = std::ranges::find(world.weathers, at, &::weather_setting::pos);
            const bool set = w != world.weathers.end();
            if (block.fg == 5000) blob.u32(set && w->item > 0 ? (u_int)w->item : 14u); // @note Background: the block (Cave Background by default)
            else if (block.fg == 3694) blob.u32(set && w->color ? w->color : HEATWAVE_DEFAULT); // @note Heatwave: the colour (the client's own default orange)
            else blob.u32(0u);
            break;
        }
        case '\x31': /*weather machine (Stuff, Guild)*/
        {
            if (!for_client) break; // @note in the `weathers` column
            auto w = std::ranges::find(world.weathers, at, &::weather_setting::pos);
            const bool set = w != world.weathers.end();
            blob.u32(set ? (u_int)w->item : 0u);
            blob.u32(set ? (u_int)w->gravity : 50u);
            blob.u8(set ? w->flags : 0);
            break;
        }
        case '\x18': /*vending machine*/
        {
            if (!for_client) break; // @note in the `vendings` column
            auto machine = std::ranges::find(world.vendings, at, &::vending::pos);
            /*
              OUT OF STOCK (Growtopia): the client draws the "out of stock" sign
              over a machine whose item is set and whose price is 0. A sold-out
              machine used to go out as item 0 - an empty, unset machine, no
              sign. A machine selling lots (items per World Lock) is out of
              stock once a whole lot no longer fits in it.
            */
            const bool has_item = machine != world.vendings.end() && machine->item != 0;
            const bool stocked = has_item && machine->stock > 0 && (machine->price >= 0 || machine->stock >= -machine->price);
            blob.u32(has_item ? (u_int)machine->item : 0u);
            blob.i32(stocked ? machine->price : 0);
            break;
        }
    }
}

::blob world::serialize(bool staff_view)
{
    blob blob;
    blob.i16(0x00); // @todo my rgt world says: 19 00
    blob.i32(0x00); // @todo my rgt world says: 40 00 00 00
    blob.i16(this->name.length());
    for (char c : this->name) blob.u8(c);

    const int y = this->blocks.size() / 100;
    const int x = this->blocks.size() / y;
    blob.i32(x);
    blob.i32(y);
    blob.i16(this->blocks.size());

    /*@todo*/
    blob.i32(0x00);
    blob.i16(0x00);
    blob.u8(0x00);

    /* The sky ad boards are switched off by the weather (sky_weather, commands/weather.hpp), not by a Data Bedrock */
    for (u_short i = 0; const ::block &block : this->blocks)
    {
        blob.push_back(client_block_blob(*this, block, i, staff_view));

        const ::pos block_pos{i % x, i / x};
        if (block.fg == 6/*Main Door*/) this->spawn = block_pos.by_32(false);
        if (id_to_item(block.fg).type == type::LOCK && !is_tile_lock(block.fg))
            this->is_public = (block.state[2] & S_PUBLIC); // @note the world lock's flag
        /* The machine that is on drives the weather (its position is not saved, the switch is) */
        if (const ::item &it = id_to_item(block.fg); (block.state[2] & S_TOGGLE) &&
            (it.type == type::WEATHER_MACHINE || it.type == type::SFX_WEATHER_MACHINE ||
             it.type == type::SPRITE_WEATHER_MACHINE || it.type == type::INFINITY_WEATHER_MACHINE))
            this->weather = block_pos;
        write_tile_extra(blob, *this, block, block_pos, true, staff_view);
        ++i;
    }
    /*@todo*/
    blob.i32(0x00);
    blob.i32(0x00);
    blob.i32(0x00);

    blob.i32((int)this->objects.size());
    blob.i32(this->last_object_uid);
    for (const ::object &object : this->objects) 
    {
        blob.push_back(object.to_blob());
    }
    return blob;
}

bool world::exists(const std::string& name)
{
    ::hStmt hStmt{ "SELECT 1 FROM world WHERE name = ? LIMIT 1" };

    MYSQL_BIND param = make_bind_in(name); // WHERE
    hStmt.bind_param(&param);
    hStmt.execute();

    return (!mysql_stmt_store_result(hStmt.pStmt) && mysql_stmt_num_rows(hStmt.pStmt) > 0);
}

template<typename T>
void world::mysql_insert(const std::string& column, const T& value)
{
    ::hStmt hStmt{ std::format("INSERT INTO world ({}) VALUES (?)", column).c_str() };

    MYSQL_BIND param = make_bind_in(value); // VALUES
    hStmt.bind_param(&param);
    hStmt.execute();
}
template void world::mysql_insert<signed>(const std::string&, const signed&);
template void world::mysql_insert<unsigned>(const std::string&, const unsigned&);
template void world::mysql_insert<float>(const std::string&, const float&);
template void world::mysql_insert<std::string>(const std::string&, const std::string&);
template void world::mysql_insert<::blob>(const std::string&, const ::blob&);

template<typename T>
void world::mysql_update(const std::string& column, const T& value)
{
    if (this->collect) { this->collect->set(column, value); return; }
    ::hStmt hStmt{ std::format("UPDATE world SET {} = ? WHERE name = ?", column).c_str() };

    MYSQL_BIND params[2] = {
        make_bind_in(value),      // SET
        make_bind_in(this->name) // WHERE
    };
    hStmt.bind_param(params);
    hStmt.execute();
}
template void world::mysql_update<signed>(const std::string&, const signed&);
template void world::mysql_update<unsigned>(const std::string&, const unsigned&);
template void world::mysql_update<float>(const std::string&, const float&);
template void world::mysql_update<std::string>(const std::string&, const std::string&);
template void world::mysql_update<::blob>(const std::string&, const ::blob&);

template<typename T>
T world::mysql_select(const std::string &column, const std::string &arg)
{
    T value{};
    ::hStmt hStmt{ std::format("SELECT {}({}) FROM world WHERE name = ? LIMIT 1", arg, column).c_str() };

    MYSQL_BIND param = make_bind_in(this->name); // WHERE
    hStmt.bind_param(&param);

    u_long length = 0;
    MYSQL_BIND result = make_bind_out(value);
    result.length = &length;
    mysql_stmt_bind_result(hStmt.pStmt, &result);

    hStmt.execute();
    fetch_whole(hStmt.pStmt, result, length, value); // @note so a world record larger than 60 KB is not truncated

    return value;
}

namespace
{
    /* The access list is read on the site too: a plain JSON array, e.g. [12,57]. */
    std::string access_json(const std::array<int, 20> &access)
    {
        std::string out = "[";
        for (int uid : access)
        {
            if (uid == 0) continue;
            if (out.size() > 1) out += ',';
            out += std::to_string(uid);
        }
        return out + "]";
    }

    void parse_access(const std::string &json, std::array<int, 20> &access)
    {
        access.fill(0);
        std::size_t n = 0;
        for (std::size_t i = 0; i < json.size() && n < access.size(); ++i)
        {
            if (!std::isdigit((u_char)json[i])) continue;
            int uid = 0;
            while (i < json.size() && std::isdigit((u_char)json[i])) uid = uid * 10 + (json[i++] - '0');
            if (uid > 0) access[n++] = uid;
        }
    }

    /* Objects on the ground - the new format starts with this marker (the old one had no count). */
    constexpr u_int OBJECTS_V2 = 0xFFFFFFFFu;
}

void world::mysql_select_all()
{
    this->name = this->mysql_select<std::string>("name");
    this->owner = this->mysql_select<int>("owner");

    /* Lock settings - they used to never be saved and were reset on every restart */
    this->lock_state = (u_char)this->mysql_select<int>("lock_state");
    this->minimum_entry_level = (u_char)std::clamp(this->mysql_select<int>("min_level"), 1, 125);
    if (const int tempo = this->mysql_select<int>("bpm"); tempo >= 20 && tempo <= 200) this->bpm = (u_char)tempo;
    this->category = (u_char)std::clamp(this->mysql_select<int>("category"), 0, 15);
    this->timer = (u_short)std::clamp(this->mysql_select<int>("world_timer"), 0, 1440);
    {
        const int xeno = std::max(0, this->mysql_select<int>("xenonite"));
        this->xeno_flags = (u_char)(xeno & 0xff);
        this->xeno_flags2 = (u_int)(xeno >> 8) & 0x7fu;
    }
    parse_access(this->mysql_select<std::string>("access_list"), this->access);
    this->nuked = std::max(0, this->mysql_select<int>("nuked"));
    this->nuked_by = this->mysql_select<std::string>("nuked_by");
    {
        this->trees.clear();
        this->doors.clear();   // @note it used to not be cleared: copies piled up on every reload
        this->signs.clear();
        ::blob blob = this->mysql_select<::blob>("blocks");
        this->blocks.assign(cord(0, 60), ::block{});

        const int x = this->blocks.size() / 60;
        int pos{};
        for (u_short i = 0; ::block &block : this->blocks)
        {
            blob.read_i16(block.fg, pos);
            blob.read_i16(block.bg, pos);
            blob.read_u8(block.state[0], pos);
            blob.read_u8(block.state[1], pos);
            blob.read_u8(block.state[2], pos);
            blob.read_u8(block.state[3], pos);

            const ::pos block_pos{i % x, i / x};
            switch (get_type(id_to_item(block.fg)))
            {
                case '\x01': /*doors, portal*/
                {
                    ::door &door = this->doors.emplace_back("","","", block_pos);
                    blob.read_string(door.label, pos);
                    u_char flags{};
                    blob.read_u8(flags, pos); // @note 0 in old records (public)
                    door.is_public = !(flags & DOOR_LOCKED);
                    break;
                }
                case '\x02': /*sign*/
                {
                    ::sign &sign = this->signs.emplace_back("", block_pos);
                    blob.read_string(sign.label, pos);
                    blob.read_u32(sign.idk, pos);
                    break;
                }
                case '\x04': /*seed*/
                {
                    ::tree &tree = this->trees.emplace_back(0, 0, block_pos);
                    blob.read_u32(tree.tick, pos);
                    blob.read_u8(tree.fruit, pos);
                    break;
                }
            }
            ++i;
        }
        if (blob.broken() && blob.size() > 0)
            std::fprintf(stderr, "[world] %s: block data incomplete/corrupt - loaded the readable part\n", this->name.c_str());
    } // @note delete blob, i
    {
        ::blob blob = this->mysql_select<::blob>("objects");
        this->objects.clear();
        int pos{};
        u_int head{};
        blob.read_u32(head, pos);

        std::size_t count{};
        if (head == OBJECTS_V2)
        {
            blob.read_u32(this->last_object_uid, pos);
            u_int n{};
            blob.read_u32(n, pos);
            count = n;
        }
        else
        {
            /*
              Old format: only the last uid and the objects (no count). The count used to
              be taken as the "last uid"; after an item was picked up the two came apart
              and data beyond the end was read. The count is derived from the size.
            */
            this->last_object_uid = head;
            count = (blob.size() >= 4) ? (blob.size() - 4) / 16 : 0;
        }
        count = std::min<std::size_t>(count, 20000);
        this->objects.reserve(count);
        for (std::size_t n = 0; n < count && !blob.broken(); ++n)
        {
            ::object object{};
            short id{}, amount{};
            u_int x{}, y{};
            blob.read_i16(id, pos);
            blob.read_u32(x, pos); std::memcpy(&object.pos.x, &x, sizeof(float));
            blob.read_u32(y, pos); std::memcpy(&object.pos.y, &y, sizeof(float));
            blob.read_i16(amount, pos);
            blob.read_u32(object.uid, pos);
            if (blob.broken()) break;
            object.id = (u_short)id;
            object.count = (u_short)amount;
            if (object.id != 0 && object.count > 0) this->objects.push_back(object);
            this->last_object_uid = std::max(this->last_object_uid, object.uid);
        }
    } // @note delete blob
    {
        /* Display Block contents: i32 count, [i16 x, i16 y, i32 item] */
        ::blob blob = this->mysql_select<::blob>("displays");
        this->displays.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            short x{}, y{}; int id{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i32(id, pos);
            if (!blob.broken() && in_world(x, y) && id > 0) this->displays.emplace_back((u_int)id, ::pos{(int)x, (int)y});
        }
    }
    {
        /* Weather machine settings: i32 count, [i16 x, i16 y, i32 item, i32 gravity, u8 flags, u32 colour] */
        ::blob blob = this->mysql_select<::blob>("weathers");
        this->weathers.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            short x{}, y{}; ::weather_setting w{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i32(w.item, pos); blob.read_i32(w.gravity, pos);
            blob.read_u8(w.flags, pos); blob.read_u32(w.color, pos);
            w.pos = ::pos{(int)x, (int)y};
            if (!blob.broken() && in_world(x, y)) this->weathers.push_back(w);
        }
    }
    {
        /* Vending Hubs: i32 count, [i16 x, i16 y, u8 column] */
        ::blob blob = this->mysql_select<::blob>("hubs");
        this->hubs.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            short x{}, y{}; u_char column{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_u8(column, pos);
            if (!blob.broken() && in_world(x, y)) this->hubs.push_back(::hub_setting{ .pos = ::pos{(int)x, (int)y}, .column = column != 0 });
        }
    }
    {
        /* Vending Machines: i32 count, [i16 x, i16 y, i16 item, i32 stock, i32 price, i32 earnings, i32 owner] */
        ::blob blob = this->mysql_select<::blob>("vendings");
        this->vendings.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            ::vending v{};
            short x{}, y{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i16(v.item, pos);
            blob.read_i32(v.stock, pos); blob.read_i32(v.price, pos); blob.read_i32(v.earned, pos); blob.read_i32(v.owner, pos);
            if (blob.broken() || !in_world(x, y)) break;
            v.pos = ::pos{(int)x, (int)y};
            this->vendings.push_back(v);
        }
    }
    {
        /* Magplants: i32 count, [i16 x, i16 y, i16 item, i32 amount, i32 owner] */
        ::blob blob = this->mysql_select<::blob>("magplants");
        this->magplants.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            ::magplant m{};
            short x{}, y{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i16(m.item, pos);
            blob.read_i32(m.amount, pos); blob.read_i32(m.owner, pos);
            if (blob.broken() || !in_world(x, y)) break;
            m.pos = ::pos{(int)x, (int)y};
            m.amount = std::clamp(m.amount, 0, MAGPLANT_LIMIT);
            this->magplants.push_back(m);
        }
    }
    {
        ::blob blob = this->mysql_select<::blob>("fish_ports");
        this->fish_ports.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            ::fish_port f{};
            short x{}, y{};
            int lo{}, hi{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i16(f.fish, pos); blob.read_i16(f.max_lb, pos); blob.read_u8(f.level, pos);
            blob.read_i32(f.xp, pos); blob.read_i32(f.hunger, pos); blob.read_i32(lo, pos); blob.read_i32(hi, pos); blob.read_u8(f.state, pos); blob.read_i32(f.owner, pos);
            if (blob.broken() || !in_world(x, y)) break;
            f.pos = ::pos{(int)x, (int)y};
            f.fed_at = ((long long)hi << 32) | (u_int)lo;
            f.level = std::min<u_char>(f.level, 10);
            this->fish_ports.push_back(f);
        }
    }
    {
        /* The Game Generator: rules, then i32 count x [i16 x, i16 y, u8 team] (action/game_generator.cpp) */
        ::blob blob = this->mysql_select<::blob>("game_rules");
        int pos{}, version{};
        blob.read_i32(version, pos);
        if (!blob.broken() && version == 1)
        {
            ::game_rules r{};
            u_char teams{}, lives{}, min_team{}, max_team{}, bits{}, ph{}, bh{};
            short len{};
            blob.read_i16(len, pos);
            if (len >= 0 && len <= 40 && !blob.broken())
            {
                std::string name{};
                for (short k = 0; k < len; ++k) { u_char c{}; blob.read_u8(c, pos); name += (char)c; }
                r.name = name;
            }
            blob.read_u8(teams, pos); blob.read_u8(lives, pos); blob.read_i32(r.time, pos); blob.read_i32(r.goal, pos);
            blob.read_u8(min_team, pos); blob.read_u8(max_team, pos);
            blob.read_i32(r.pts_kill, pos); blob.read_i32(r.pts_last, pos); blob.read_i32(r.pts_goal, pos);
            blob.read_i32(r.pts_flag, pos); blob.read_i32(r.pts_smash, pos); blob.read_i32(r.pts_die, pos);
            blob.read_u8(bits, pos); blob.read_u8(ph, pos); blob.read_u8(bh, pos);
            int n{};
            blob.read_i32(n, pos);
            if (!blob.broken())
            {
                r.teams = std::min<u_char>(teams, 4); r.lives = std::min<u_char>(lives, 100); r.min_team = min_team; r.max_team = max_team;
                r.respawn_on_score = bits & 1; r.reset_on_score = bits & 2; r.owner_plays = bits & 4; r.late_joins = bits & 8;
                r.smash_enemy = bits & 16; r.smash_own = bits & 32; r.player_hits = std::min<u_char>(ph, 20); r.block_hits = bh;
                this->game = r;
                this->game_pieces.clear();
                for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
                {
                    short x{}, y{}; u_char team{};
                    blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_u8(team, pos);
                    if (blob.broken() || !in_world(x, y)) break;
                    this->game_pieces.push_back(::game_piece{ ::pos{(int)x, (int)y}, std::min<u_char>(team, 4) });
                }
            }
        }
    }
    {
        /* The starship (Startopia): i32 Star Fuel in the Reactor, i32 when it last made one (unix seconds) */
        ::blob blob = this->mysql_select<::blob>("starship");
        int pos{}, fuel{}, at{};
        blob.read_i32(fuel, pos); blob.read_i32(at, pos);
        if (!blob.broken()) { this->star_fuel = std::clamp(fuel, 0, 100000); this->star_fuel_at = (u_int)at; }
    }
    {
        /* Automation machines: i32 count, [i16 x, i16 y, i16 target, i32 gems, u8 trees, i16 collect, i32 collected, u16 cursor, i32 owner] */
        ::blob blob = this->mysql_select<::blob>("machines");
        this->machines.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            ::machine m{};
            short x{}, y{}, cursor{};
            u_char trees{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i16(m.target, pos);
            blob.read_i32(m.gems, pos); blob.read_u8(trees, pos); blob.read_i16(m.collect, pos);
            blob.read_i32(m.collected, pos); blob.read_i16(cursor, pos); blob.read_i32(m.owner, pos);
            if (blob.broken() || !in_world(x, y)) break;
            m.pos = ::pos{(int)x, (int)y};
            m.trees = trees != 0;
            m.cursor = (u_short)std::clamp<int>((u_short)cursor, 0, 5999);
            m.gems = std::clamp(m.gems, 0, MACHINE_GEM_LIMIT);
            m.collected = std::clamp(m.collected, 0, TECHNO_CAPACITY);
            this->machines.push_back(m);
        }
    }
    {
        /*
          Mailbox / bulletin board / donation box: i32 -1 | i32 count |
          [i16 x, i16 y, u8 flags, i16 n, n x (i32 uid, str name, str text, i16 item, i16 count, u32 time)]
        */
        ::blob blob = this->mysql_select<::blob>("boards");
        this->boards.clear();
        int pos{}, version{}, n{};
        blob.read_i32(version, pos);
        blob.read_i32(n, pos);
        for (int k = 0; version == -1 && k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            ::board b{};
            short x{}, y{}, entries{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_u8(b.flags, pos); blob.read_i16(entries, pos);
            for (int e = 0; e < std::clamp<int>(entries, 0, (int)BOARD_LIMIT) && !blob.broken(); ++e)
            {
                ::board_entry en{};
                blob.read_i32(en.uid, pos); blob.read_string(en.name, pos); blob.read_string(en.text, pos);
                blob.read_i16(en.item, pos); blob.read_i16(en.count, pos); blob.read_u32(en.time, pos);
                b.entries.push_back(std::move(en));
            }
            if (blob.broken() || !in_world(x, y)) break;
            b.pos = ::pos{(int)x, (int)y};
            this->boards.push_back(std::move(b));
        }
    }
    {
        /*
          Area locks. v3: i32 -3 | i32 count | [i16 x, i16 y, i32 owner, u8 flags, i16 n, n x i32 access, i16 m, m x u16 tile]
          flags: 1 public, 2 ignore empty air, 4 "Only Allow Building!", 8 "Admins Are Limited".
          In v2, 4 = building allowed, 8 = breaking allowed; in v1, flag = public.
        */
        ::blob blob = this->mysql_select<::blob>("area_locks");
        this->area_locks.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        const int version = (n == -3) ? 3 : (n == -2) ? 2 : 1;
        if (version > 1) blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            ::area_lock l{};
            short x{}, y{}, na{}, nt{};
            u_char pub{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i32(l.owner, pos); blob.read_u8(pub, pos);
            blob.read_i16(na, pos);
            for (int a = 0; a < std::clamp<int>(na, 0, 20) && !blob.broken(); ++a) { int uid{}; blob.read_i32(uid, pos); l.access.push_back(uid); }
            blob.read_i16(nt, pos);
            for (int t = 0; t < std::clamp<int>(nt, 0, 6000) && !blob.broken(); ++t) { short idx{}; blob.read_i16(idx, pos); l.tiles.push_back((u_short)idx); }
            if (blob.broken() || !in_world(x, y)) break;
            l.pos = ::pos{(int)x, (int)y};
            if (version == 3)
            {
                l.is_public = pub & 1; l.ignore_air = pub & 2; l.build_only = pub & 4; l.admins_limited = pub & 8;
            }
            else if (version == 2)
            {
                l.is_public = pub & 1; l.ignore_air = pub & 2; l.build_only = (pub & 4) && !(pub & 8);
            }
            else l.is_public = pub != 0;
            this->area_locks.push_back(std::move(l));
        }
    }
    {
        /* Providers: i32 count, [i16 x, i16 y, u32 last collection (unix)] */
        ::blob blob = this->mysql_select<::blob>("providers");
        this->providers.clear();
        int pos{}, n{};
        blob.read_i32(n, pos);
        for (int k = 0; k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            short x{}, y{}; u_int tick{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_u32(tick, pos);
            if (blob.broken() || !in_world(x, y)) break;
            this->providers.emplace_back(tick, 0, ::pos{(int)x, (int)y});
        }
    }
    {
        /*
          The destination and ID of doors. The block data held only the label and the
          flag: when a world was dropped from memory and reopened, the doors had NO
          DESTINATION (they did not lead to another world/door).
            i32 -1 | i32 count | [i16 x, i16 y, str destination, str id]
            i32 -2 | i32 count | [i16 x, i16 y, str destination, str id, str password]
        */
        ::blob blob = this->mysql_select<::blob>("doors");
        int pos{}, version{}, n{};
        blob.read_i32(version, pos);
        blob.read_i32(n, pos);
        for (int k = 0; (version == -1 || version == -2) && k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            short x{}, y{};
            std::string dest{}, id{}, password{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_string(dest, pos); blob.read_string(id, pos);
            if (version == -2) blob.read_string(password, pos);
            if (blob.broken() || !in_world(x, y)) break;
            auto door = std::ranges::find(this->doors, ::pos{(int)x, (int)y}, &::door::pos);
            if (door == this->doors.end()) continue; // @note the door was broken
            door->dest = dest;
            door->id = id;
            door->password = password.substr(0, DOOR_PASSWORD_MAX);
        }
    }
    {
        /* VIP Entrances: i32 -1 | i32 count | [i16 x, i16 y, i32 owner, i16 n, n x i32 user ID] */
        ::blob blob = this->mysql_select<::blob>("vip_entrances");
        this->vip_entrances.clear();
        int pos{}, version{}, n{};
        blob.read_i32(version, pos);
        blob.read_i32(n, pos);
        for (int k = 0; version == -1 && k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            ::vip_entrance v{};
            short x{}, y{}, count{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i32(v.owner, pos); blob.read_i16(count, pos);
            for (int i = 0; i < std::clamp<int>(count, 0, (int)VIP_LIST_LIMIT) && !blob.broken(); ++i) { int uid{}; blob.read_i32(uid, pos); v.list.push_back(uid); }
            if (blob.broken() || !in_world(x, y)) break;
            v.pos = ::pos{(int)x, (int)y};
            this->vip_entrances.push_back(std::move(v));
        }
    }
    {
        // The Friends Entrance column stores only placement ownership. Friendships
        // come from the social table so removed friends cannot regain access on reload.
        ::blob blob = this->mysql_select<::blob>("friend_entrances");
        this->friend_entrances.clear();
        int pos{}, version{}, n{};
        blob.read_i32(version, pos); blob.read_i32(n, pos);
        std::unordered_map<int, std::vector<int>> lists;
        for (int k = 0; version == -1 && k < std::clamp(n, 0, 6000) && !blob.broken(); ++k)
        {
            short x{}, y{}; int owner{};
            blob.read_i16(x, pos); blob.read_i16(y, pos); blob.read_i32(owner, pos);
            if (blob.broken() || !in_world(x, y)) break;
            if (id_to_item(this->blocks[cord(x, y)].fg).type != type::FRIEND_ENTRANCE) continue;
            if (!lists.contains(owner)) lists[owner] = social::friends_of(owner);
            auto &list = lists[owner]; if (list.size() > FRIEND_ENTRANCE_LIMIT) list.resize(FRIEND_ENTRANCE_LIMIT);
            this->friend_entrances.push_back({ .pos = ::pos{x, y}, .owner = owner, .friends = list });
        }
        // Previously placed entrances had no record. In a locked world the world
        // owner is the only recoverable owner; never invent a visitor as their owner.
        for (int i = 0; i < (int)this->blocks.size(); ++i)
            if (id_to_item(this->blocks[i].fg).type == type::FRIEND_ENTRANCE &&
                std::ranges::find(this->friend_entrances, ::pos{i % 100, i / 100}, &::friend_entrance::pos) == this->friend_entrances.end())
            {
                if (!lists.contains(this->owner)) lists[this->owner] = social::friends_of(this->owner);
                auto list = lists[this->owner]; if (list.size() > FRIEND_ENTRANCE_LIMIT) list.resize(FRIEND_ENTRANCE_LIMIT);
                this->friend_entrances.push_back({ .pos = ::pos{i % 100, i / 100}, .owner = this->owner, .friends = std::move(list) });
            }
    }
    {
        /* World bans: i32 -1 | i32 count | [i32 uid, u32 expiry (unix)] - expired ones are dropped */
        ::blob blob = this->mysql_select<::blob>("banned_players");
        this->bans.clear();
        int pos{}, version{}, n{};
        blob.read_i32(version, pos);
        blob.read_i32(n, pos);
        const u_int now = (u_int)std::time(nullptr);
        for (int k = 0; version == -1 && k < std::clamp(n, 0, 1000) && !blob.broken(); ++k)
        {
            ::world::world_ban b{};
            blob.read_i32(b.uid, pos); blob.read_u32(b.until, pos);
            if (blob.broken()) break;
            if (b.until > now) this->bans.push_back(b);
        }
    }
}

world::world(const std::string &name) : name(name)/*DEFAULT*/
{
    if (this->exists(this->name))
    {
        this->mysql_select_all();
        /* LEGENDARYMOUNTAIN is the Legendary Quests' mountain: a random world saved under the name before is rebuilt */
        if (this->name == LEGENDARY_MOUNTAIN && std::ranges::none_of(this->blocks, [](const ::block &b) { return b.fg == GREAT_LEGENDARY_ORB; }))
            generate_legendary_mountain(*this);
        if (this->name == LEGENDARY_MOUNTAIN) claim_for_founder(*this);
        loaded_special_world(*this); // @note GROWGANOTH, BLARNEY, WOLFWORLD: rebuilt on every load; HELL keeps what was built (action/special_worlds.cpp)
    }
    else 
    {
        this->mysql_insert("name", this->name); // @note DEFAULT
        generate_world(*this);
    }
}
world::~world()
{
    this->save();
}

/*
  SAVING.

  The world used to be saved ONLY when it was dropped from memory (in the
  destructor): when a player's connection dropped by timeout or the server
  crashed, all the changes were lost. Now the bridge saves the open worlds
  every 60 seconds, and they are also saved on shutdown before the connection
  is closed.
*/
void world::save()
{
    if (this->name.empty()) return;
    ::row_update row{ "world", "name" };
    this->collect = &row;
    this->save_columns();
    this->collect = nullptr;
    row.execute(this->name);
}

std::optional<std::pair<::row_update, std::uint64_t>> world::autosave_row()
{
    if (this->name.empty()) return std::nullopt;
    ::row_update row{ "world", "name" };
    this->collect = &row;
    this->save_columns();
    this->collect = nullptr;
    const std::uint64_t fingerprint = row.fingerprint();
    if (fingerprint == this->autosave_fingerprint) return std::nullopt;
    return std::make_pair(std::move(row), fingerprint);
}

::blob world::objects_blob() const
{
    ::blob blob{};
    blob.u32(OBJECTS_V2);
    blob.u32(this->last_object_uid);
    blob.u32((u_int)this->objects.size());
    for (const ::object &object : this->objects)
        blob.push_back(object.to_blob());
    return blob;
}

/*
  Only the dropped items. A pickup or a drop changes nothing else in the world,
  and writing the whole row (6000 tiles and every column) on each one held the
  single game thread - everybody's packets - for the length of the write while
  gems were being collected. The rest of the world is saved by the autosave
  (every 60 s) and when the last player leaves.
*/
void world::save_objects()
{
    if (this->name.empty()) return;
    this->mysql_update("objects", this->objects_blob());
}

void world::save_columns()
{
    this->mysql_update("owner", this->owner);
    this->mysql_update("is_public", (int)this->is_public);
    this->mysql_update("lock_state", (int)this->lock_state);
    this->mysql_update("min_level", (int)this->minimum_entry_level);
    this->mysql_update("bpm", (int)this->bpm);
    this->mysql_update("category", (int)this->category);
    this->mysql_update("world_timer", (int)this->timer);
    this->mysql_update("xenonite", (int)this->xeno_flags | (int)(this->xeno_flags2 << 8));
    this->mysql_update("access_list", access_json(this->access));
    this->mysql_update("nuked", this->nuked);
    this->mysql_update("nuked_by", this->nuked_by);
    {
        ::blob blob;

        const int x = this->blocks.size() / 60;
        for (u_short i = 0; const ::block &block : this->blocks)
        {
            blob.push_back(block.to_blob());
            write_tile_extra(blob, *this, block, ::pos{i % x, i / x}, false);
            ++i;
        }
        this->mysql_update("blocks", blob);
    }
    this->mysql_update("objects", this->objects_blob());
    {
        ::blob blob{};
        blob.i32((int)this->displays.size());
        for (const ::display &d : this->displays)
        {
            blob.i16((short)d.pos.x); blob.i16((short)d.pos.y); blob.i32((int)d.id);
        }
        this->mysql_update("displays", blob);
    }
    {
        ::blob blob{};
        blob.i32((int)this->hubs.size());
        for (const ::hub_setting &h : this->hubs)
        {
            blob.i16((short)h.pos.x); blob.i16((short)h.pos.y); blob.u8(h.column ? 1 : 0);
        }
        this->mysql_update("hubs", blob);
    }
    {
        ::blob blob{};
        blob.i32((int)this->weathers.size());
        for (const ::weather_setting &w : this->weathers)
        {
            blob.i16((short)w.pos.x); blob.i16((short)w.pos.y); blob.i32(w.item); blob.i32(w.gravity);
            blob.u8(w.flags); blob.u32(w.color);
        }
        this->mysql_update("weathers", blob);
    }
    {
        ::blob blob{};
        blob.i32((int)this->vendings.size());
        for (const ::vending &v : this->vendings)
        {
            blob.i16((short)v.pos.x); blob.i16((short)v.pos.y); blob.i16(v.item);
            blob.i32(v.stock); blob.i32(v.price); blob.i32(v.earned); blob.i32(v.owner);
        }
        this->mysql_update("vendings", blob);
    }
    {
        auto str = [](::blob &b, const std::string &v) {
            const short len = (short)std::min<std::size_t>(v.size(), 512);
            b.i16(len);
            for (short i = 0; i < len; ++i) b.u8((u_char)v[i]);
        };
        ::blob blob{};
        blob.i32(-1); // @note format version
        blob.i32((int)this->boards.size());
        for (const ::board &b : this->boards)
        {
            blob.i16((short)b.pos.x); blob.i16((short)b.pos.y); blob.u8(b.flags);
            blob.i16((short)std::min(b.entries.size(), BOARD_LIMIT));
            for (std::size_t e = 0; e < std::min(b.entries.size(), BOARD_LIMIT); ++e)
            {
                const ::board_entry &en = b.entries[e];
                blob.i32(en.uid); str(blob, en.name); str(blob, en.text);
                blob.i16(en.item); blob.i16(en.count); blob.u32(en.time);
            }
        }
        this->mysql_update("boards", blob);
    }
    {
        ::blob blob{};
        blob.i32((int)this->magplants.size());
        for (const ::magplant &m : this->magplants)
        {
            blob.i16((short)m.pos.x); blob.i16((short)m.pos.y); blob.i16(m.item);
            blob.i32(m.amount); blob.i32(m.owner);
        }
        this->mysql_update("magplants", blob);
    }
    {
        ::blob blob{};
        blob.i32((int)this->machines.size());
        for (const ::machine &m : this->machines)
        {
            blob.i16((short)m.pos.x); blob.i16((short)m.pos.y); blob.i16(m.target);
            blob.i32(m.gems); blob.u8(m.trees ? 1 : 0); blob.i16(m.collect);
            blob.i32(m.collected); blob.i16((short)m.cursor); blob.i32(m.owner);
        }
        this->mysql_update("machines", blob);
    }
    {
        ::blob blob{};
        blob.i32(this->star_fuel); blob.i32((int)(u_int)this->star_fuel_at);
        this->mysql_update("starship", blob);
    }
    {
        const ::game_rules &r = this->game;
        ::blob blob{};
        blob.i32(1);
        const std::string name = r.name.substr(0, 40);
        blob.i16((short)name.size());
        for (char c : name) blob.u8((u_char)c);
        blob.u8(r.teams); blob.u8(r.lives); blob.i32(r.time); blob.i32(r.goal); blob.u8(r.min_team); blob.u8(r.max_team);
        blob.i32(r.pts_kill); blob.i32(r.pts_last); blob.i32(r.pts_goal); blob.i32(r.pts_flag); blob.i32(r.pts_smash); blob.i32(r.pts_die);
        blob.u8((u_char)((r.respawn_on_score ? 1 : 0) | (r.reset_on_score ? 2 : 0) | (r.owner_plays ? 4 : 0) | (r.late_joins ? 8 : 0) |
                         (r.smash_enemy ? 16 : 0) | (r.smash_own ? 32 : 0)));
        blob.u8(r.player_hits); blob.u8(r.block_hits);
        blob.i32((int)this->game_pieces.size());
        for (const ::game_piece &g : this->game_pieces) { blob.i16((short)g.pos.x); blob.i16((short)g.pos.y); blob.u8(g.team); }
        this->mysql_update("game_rules", blob);
    }
    {
        /* Training Ports: i32 count, [i16 x, i16 y, i16 fish, i16 max_lb, u8 level, i32 xp, i32 hunger, i64 fed_at, u8 state, i32 owner] */
        ::blob blob{};
        blob.i32((int)this->fish_ports.size());
        for (const ::fish_port &f : this->fish_ports)
        {
            blob.i16((short)f.pos.x); blob.i16((short)f.pos.y); blob.i16(f.fish); blob.i16(f.max_lb); blob.u8(f.level);
            blob.i32(f.xp); blob.i32(f.hunger); blob.i32((int)(f.fed_at & 0xffffffff)); blob.i32((int)(f.fed_at >> 32)); blob.u8(f.state); blob.i32(f.owner);
        }
        this->mysql_update("fish_ports", blob);
    }
    {
        ::blob blob{};
        blob.i32((int)this->providers.size());
        for (const ::tree &p : this->providers)
        {
            blob.i16((short)p.pos.x); blob.i16((short)p.pos.y); blob.u32(p.tick);
        }
        this->mysql_update("providers", blob);
    }
    {
        ::blob blob{};
        blob.i32(-3); // @note format version
        blob.i32((int)this->area_locks.size());
        for (const ::area_lock &l : this->area_locks)
        {
            blob.i16((short)l.pos.x); blob.i16((short)l.pos.y); blob.i32(l.owner);
            blob.u8((l.is_public ? 1 : 0) | (l.ignore_air ? 2 : 0) | (l.build_only ? 4 : 0) | (l.admins_limited ? 8 : 0));
            blob.i16((short)l.access.size());
            for (int uid : l.access) blob.i32(uid);
            blob.i16((short)l.tiles.size());
            for (u_short t : l.tiles) blob.i16((short)t);
        }
        this->mysql_update("area_locks", blob);
    }
    {
        auto str = [](::blob &b, const std::string &v) {
            const short len = (short)std::min<std::size_t>(v.size(), 64);
            b.i16(len);
            for (short i = 0; i < len; ++i) b.u8((u_char)v[i]);
        };
        ::blob blob{};
        blob.i32(-2); // @note format version (-2: with the Password Door's password)
        blob.i32((int)this->doors.size());
        for (const ::door &d : this->doors)
        {
            blob.i16((short)d.pos.x); blob.i16((short)d.pos.y); str(blob, d.dest); str(blob, d.id); str(blob, d.password);
        }
        this->mysql_update("doors", blob);
    }
    {
        /* The List of each VIP Entrance still standing (a door removed by /clearworld or a blast drops its record) */
        std::erase_if(this->vip_entrances, [&](const ::vip_entrance &v) {
            return !in_world((int)v.pos.x, (int)v.pos.y) || id_to_item(this->blocks[cord(v.pos.x, v.pos.y)].fg).type != type::VIP_ENTRANCE;
        });
        ::blob blob{};
        blob.i32(-1); // @note format version
        blob.i32((int)this->vip_entrances.size());
        for (const ::vip_entrance &v : this->vip_entrances)
        {
            blob.i16((short)v.pos.x); blob.i16((short)v.pos.y); blob.i32(v.owner);
            blob.i16((short)std::min(v.list.size(), VIP_LIST_LIMIT));
            for (std::size_t i = 0; i < std::min(v.list.size(), VIP_LIST_LIMIT); ++i) blob.i32(v.list[i]);
        }
        this->mysql_update("vip_entrances", blob);
    }
    {
        std::erase_if(this->friend_entrances, [&](const ::friend_entrance &v) {
            return !in_world((int)v.pos.x, (int)v.pos.y) || id_to_item(this->blocks[cord(v.pos.x, v.pos.y)].fg).type != type::FRIEND_ENTRANCE;
        });
        ::blob blob{}; blob.i32(-1); blob.i32((int)this->friend_entrances.size());
        for (const auto &v : this->friend_entrances) { blob.i16((short)v.pos.x); blob.i16((short)v.pos.y); blob.i32(v.owner); }
        this->mysql_update("friend_entrances", blob);
    }
    {
        const u_int now = (u_int)std::time(nullptr);
        std::erase_if(this->bans, [&](const ::world::world_ban &b) { return b.until <= now; });
        ::blob blob{};
        blob.i32(-1); // @note format version
        blob.i32((int)this->bans.size());
        for (const ::world::world_ban &b : this->bans) { blob.i32(b.uid); blob.u32(b.until); }
        this->mysql_update("banned_players", blob);
    }
}

std::list<world> worlds;

void send_action(ENetPeer& p, const std::string &action, const std::string &str) 
{
    const std::string &fmt_action = std::format("action|{}\n", action);
    std::vector<u_char> data(sizeof(int) + fmt_action.length() + str.length(), 0x00);
    
    data[0] = 03; // @note NET_MESSAGE_GAME_MESSAGE
    {
        const u_char *i8 = reinterpret_cast<const u_char*>(fmt_action.c_str());
        for (std::size_t i = 0ull; i < fmt_action.length(); ++i)
            data[sizeof(int) + i] = i8[i];
    }
    if (!str.empty())
    {
        const u_char *i8 = reinterpret_cast<const u_char*>(str.c_str());
        for (std::size_t i = 0ull; i < str.length(); ++i)
            data[sizeof(int) + fmt_action.length() + i] = i8[i];
    }
    
    ENetPacket *packet = enet_packet_create(data.data(), data.size(), ENET_PACKET_FLAG_RELIABLE);
    if (enet_peer_send(&p, 0, packet)) enet_packet_destroy(packet);

}

void send_data(ENetPeer &peer, const ::blob &blob)
{
    ENetPacket *packet = enet_packet_create(blob.data().data(), blob.size(), ENET_PACKET_FLAG_RELIABLE);
    if (packet == nullptr) return;
    if (packet->dataLength < sizeof(::gamePacket)) { enet_packet_destroy(packet); return; } // @note it used to leak here

    if (enet_peer_send(&peer, 0, packet)) enet_packet_destroy(packet);
}

void state_visuals(ENetPeer &peer, ::gamePacket &&gamePacket)
{
    ::peer *pPeer = static_cast<::peer*>(peer.data);

    /*
      INVISIBLE STAFF (/invis): packets that draw the PLAYER - movement and the punch
      swing (0x00), using a door (0x07), clothing/character state (0x14),
      items flying to or from them (0x13) - never reach players (staff still
      get them: they see the ghost). Packets that change the WORLD - blocks
      placed/broken, cracks, trees, drops, locks, tile particles - still go to
      everyone, so their worlds stay in sync.
    */
    const int kind = gamePacket.type & 0xff;
    const bool draws_player = kind == 0x00 || kind == 0x07 || kind == 0x14 ||
        (kind == 0x13 && (gamePacket.uid == pPeer->netid || gamePacket.netid == pPeer->netid));
    const ::blob blob = compress_state(gamePacket);

    std::vector<ENetPeer*> targets{};
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p)
    {
        /*
          A player's own movement never goes back to them (Growtopia): their
          client moves and animates the avatar itself, and the echo overwrote
          that state - a punch never reached the avatar's PUNCH action, so the
          renderer items (Ash's Blade, Fusion Blades...) never swung.
        */
        if (kind == 0x00 && &p == &peer) return;
        if (draws_player && &p != &peer && hidden_from(*pPeer, *static_cast<::peer*>(p.data))) return;
        targets.push_back(&p);
    });

    /*
      CROWDED WORLDS: movement goes unreliable. Each move reaches everyone in
      the world as a reliable packet, which every client must acknowledge; with
      150 players in a world that is ~300 acknowledged packets a second per
      player, the reliable queues back up and ENet drops connections (load test
      2026-11-08: 67 of 150 dropped in half a minute). A lost move costs
      nothing - the next one follows within half a second and ENet discards an
      older unreliable packet - so above CROWDED_WORLD players the moves are
      sent unreliable; everything else (and every move in a normal world)
      stays reliable.
    */
    constexpr std::size_t CROWDED_WORLD = 30;
    const bool unreliable = kind == 0x00 && targets.size() > CROWDED_WORLD;
    for (ENetPeer *p : targets)
    {
        if (!unreliable) { send_data(*p, blob); continue; }
        ENetPacket *packet = enet_packet_create(blob.data().data(), blob.size(), 0);
        if (packet && enet_peer_send(p, 0, packet) != 0) enet_packet_destroy(packet);
    }
}

int shown_visitors(const ::world &world)
{
    int n = 0;
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &p) {
        const ::peer *other = static_cast<::peer*>(p.data);
        if (other && !other->silent) ++n;
    });
    return n;
}

bool backup_world(::world &world, const std::string &by, const std::string &reason)
{
    world.save(); // @note the copy is taken from the saved row

    /* The world table gains columns over time: world_backup follows it before every copy */
    auto columns_of = [](const char *table) {
        std::vector<std::pair<std::string, std::string>> out{};
        const std::string query = std::format(
            "SELECT COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{}' ORDER BY ORDINAL_POSITION", table);
        if (mysql_query(db, query.c_str())) return out;
        if (MYSQL_RES *res = mysql_store_result(db))
        {
            while (MYSQL_ROW row = mysql_fetch_row(res))
                if (row[0] && row[1]) out.emplace_back(row[0], row[1]);
            mysql_free_result(res);
        }
        return out;
    };
    auto plain = [](const std::string &s) { return !s.empty() && std::ranges::all_of(s, [](u_char c) { return std::isalnum(c) || c == '_'; }); };
    auto type_ok = [](const std::string &s) { return !s.empty() && std::ranges::all_of(s, [](u_char c) { return std::isalnum(c) || c == '(' || c == ')' || c == ',' || c == ' ' || c == '_'; }); };

    const auto source = columns_of("world");
    if (source.empty()) return false;
    std::unordered_set<std::string> have{};
    for (const auto &[name, type] : columns_of("world_backup")) have.insert(name);

    std::string list{};
    for (const auto &[name, type] : source)
    {
        if (!plain(name) || !type_ok(type)) return false;
        if (!have.contains(name) &&
            mysql_query(db, std::format("ALTER TABLE world_backup ADD COLUMN `{}` {} NULL", name, type).c_str()))
            return false;
        list += std::format("{}`{}`", list.empty() ? "" : ",", name);
    }

    ::hStmt hStmt{ std::format(
        "INSERT INTO world_backup (backup_at,backup_by,backup_reason,{0}) SELECT ?,?,?,{0} FROM world WHERE name = ?", list) };
    const long long at = std::time(nullptr);
    MYSQL_BIND params[4] = { make_bind_in(at), make_bind_in(by), make_bind_in(reason), make_bind_in(world.name) };
    hStmt.bind_param(params);
    hStmt.execute();
    return mysql_stmt_affected_rows(hStmt.pStmt) == 1;
}

void tile_apply_damage(ENetEvent &event, ::gamePacket gamePacket, block &block, u_int value, int damage)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    /*
      Growtopia heals a damaged block a few seconds after the last hit (the
      item's hit_reset: Dirt 8 s, Rock 5 s...); the client draws it whole
      again. The server never forgot the old hits: a block hit a while ago
      broke "in one hit" later.
    */
    const int layer = (block.fg == 0) ? 1 : 0;
    const ::item &item = id_to_item(layer == 0 ? block.fg : block.bg);
    const u_int now = ticks(), heal = item.hit_reset > 0 ? (u_int)item.hit_reset : 8u;
    if (block.hit_at[layer] != 0 && now - block.hit_at[layer] >= heal) block.hits[layer] = 0;
    block.hit_at[layer] = now;
    ++block.hits[layer];
    gamePacket.type = (value << 24) | 0x000008; // @note 0x{}000008
    gamePacket.id = damage; // @note damage per hit (6 = a normal punch)
    gamePacket.netid = pPeer->netid;
    /*
      The punching tool (5.60 client, TILE_APPLY_DAMAGE): targetNetID is the
      hand item and flags bit 27 lets that item's own effect handler draw the
      hit. The weapons drawn by an XML renderer (Ash's Blade, Fusion Blades,
      Nix...) play their slash there and skip the default dust; an item
      without its own effect falls back to the normal cracks. 0 = the fist.
    */
    if (const int tool = (int)pPeer->clothing[clothing::HAND]; tool > 0)
    {
        gamePacket.uid = tool;
        gamePacket.state |= 0x08000000;
    }
	state_visuals(*event.peer, std::move(gamePacket));
}

u_short modify_item_inventory(ENetEvent &event, ::slot slot)
{   
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    const auto old = std::ranges::find(pPeer->slots, slot.id, &::slot::id);
    const int before = old == pPeer->slots.end() ? 0 : old->count;
    const u_short excess = pPeer->emplace(slot);
    const auto current = std::ranges::find(pPeer->slots, slot.id, &::slot::id);
    slot.count = (short)((current == pPeer->slots.end() ? 0 : current->count) - before);
    if (slot.count == 0) return excess;

    ::gamePacket gamePacket{.id = slot.id};
    if (slot.count < 0) gamePacket.type = (slot.count*-1 << 16) | 0x000d; // @noote 0x00{}000d
    else                gamePacket.type = (slot.count    << 24) | 0x000d; // @noote 0x{}00000d
    /*
      ONLY to its owner. It used to be broadcast to everyone in the world: the
      client applies this packet to its own backpack, so when someone picked up or
      spent an item everyone in the room saw a phantom change in their backpack. It
      also went to nobody when outside a world (in the menu).
    */
    send_data(*event.peer, compress_state(gamePacket));

    return excess;
}

void backpack_full(ENetEvent &event, short item_id, const std::string &note, long long gap_ms)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (!pPeer) return;
    const long long moment = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
    if (gap_ms > 0 && pPeer->full_notice_ms != 0 && moment - pPeer->full_notice_ms < gap_ms) return;
    pPeer->full_notice_ms = moment;

    const auto stack = std::ranges::find(pPeer->slots, item_id, &::slot::id);
    std::string text = (item_id > 0 && stack != pPeer->slots.end() && stack->count >= 200)
        ? std::format("`4You can't carry any more {}!`` A backpack slot holds 200.", id_to_item(item_id).raw_name)
        : std::format("`4Your backpack is full!``{}", item_id > 0 ? std::format(" No room for `w{}``.", id_to_item(item_id).raw_name) : std::string{});
    text += note.empty() ? std::string{" Make room or buy a `2Backpack Upgrade`` in the Store."} : " " + note;
    send_varlist(event.peer, { "OnTextOverlay", text });
    on::ConsoleMessage(event.peer, text);
}

void item_change_object(ENetEvent &event, ::gamePacket gamePacket) 
{
    gamePacket.type = 0x0e; // @note PACKET_ITEM_CHANGE_OBJECT

    state_visuals(*event.peer, std::move(gamePacket));
}

void merge_object(ENetEvent &event, ::slot slot, const ::pos &pos, ::world &world)
{
    auto object = std::ranges::find_if(world.objects, [&](const ::object &object) {
        return object.id == slot.id && (object.pos.by_32(true) == pos.by_32(true));
    });
    /* @todo avoid surpassing 200 and call add_object() for the remaining amount */ // @note future self reference peer::emplace()...
    object->count += slot.count;

    item_change_object(event, ::gamePacket{
        .netid = (int)0xfffffffd,
        .uid   = (int)object->uid,
        .count = static_cast<float>(object->count),
        .id    = object->id,
        .pos   = object->pos
    });
}

void remove_object(ENetEvent& event, signed uid)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    item_change_object(event, ::gamePacket{
        .netid = pPeer->netid,
        .uid   = (int)0xffffffff,
        .id    = uid
    });
}

const char *object_source = nullptr;

int add_object(ENetEvent& event, ::slot slot, const ::pos& pos, ::world &world, bool notify)
{
    /* The trail of what lands on the floor (world.object_log, /droplog) */
    const char *why = object_source ? object_source : "other";
    object_source = nullptr;
    auto note = [&](u_int uid, short count) {
        const ::peer *by = event.peer ? static_cast<const ::peer*>(event.peer->data) : nullptr;
        world.object_log.push_back({ std::time(nullptr), uid, slot.id, count, (short)std::floor(pos.x / 32), (short)std::floor(pos.y / 32), by ? by->growid : std::string{}, why });
        while (world.object_log.size() > 200) world.object_log.pop_front();
        if (slot.id != 112) std::printf("[object] %s +%d x%d uid %u at %d,%d (%s, %s)\n", world.name.c_str(), slot.id, count, uid,
            (int)std::floor(pos.x / 32), (int)std::floor(pos.y / 32), why, by ? by->growid.c_str() : "-");
    };
    if (slot.id <= 0 || slot.count <= 0 || !std::isfinite(pos.x) || !std::isfinite(pos.y) || !in_world((int)std::floor(pos.x / 32), (int)std::floor(pos.y / 32))) return 0;
    /*
      It merges with the same item on the same tile, but a stack on the ground is at
      most 200 (Growtopia). It used to merge without limit (150 + 150 = 300 in a
      single stack); now the overflowing part becomes a new stack.
    */
    auto object = std::ranges::find_if(world.objects, [&](const ::object &object) {
        return object.id == slot.id && object.count < 200 && (object.pos.by_32(true) == pos.by_32(true));
    });
    if (object != world.objects.end())
    {
        const short put = (short)std::min<int>(200 - object->count, slot.count);
        object->count += put;
        slot.count -= put;
        if (notify) item_change_object(event, ::gamePacket{
            .netid = (int)0xfffffffd,
            .uid   = (int)object->uid,
            .count = static_cast<float>(object->count),
            .id    = object->id,
            .pos   = object->pos
        });
        note(object->uid, put);
        if (slot.count <= 0) return object->uid;
    }
    ::object it = world.objects.emplace_back(::object(slot.id, std::min<short>(slot.count, 200), pos, ++world.last_object_uid)); // @note a iterator ahead of time
    note(it.uid, it.count);

    if (notify) item_change_object(event, ::gamePacket{
        .netid = (int)0xffffffff,
        .uid   = (int)it.uid,
        .count = static_cast<float>(it.count),
        .id    = it.id,
        .pos   = pos
    });
    if (slot.count > 200) { object_source = why; add_object(event, ::slot(slot.id, (short)(slot.count - 200)), pos, world, notify); } // @note the part beyond 200 is a separate stack
    return it.uid;
}

::blob client_block_blob(const ::world &world, const ::block &block, u_short index, bool staff_view)
{
    u_char flags = block.state[2];
    if (staff_view && opens_for_staff(id_to_item(block.fg))) flags |= S_PUBLIC; // @note staff walk through closed entrances
    // HAS_EXTRA describes the bytes emitted on the wire, independently of the
    // legacy saved flags. A parser must not mistake extra data for the next tile.
    flags = get_type(id_to_item(block.fg)) > 0 ? flags | 0x01 : flags & ~0x01;
    /*
      A Vending/DigiVend Machine with takings to collect lights its little
      yellow lock: the client draws it when bit 0x0200 of the tile flags is set
      (the high byte here). Bit 0x40 picks the machine's own frame - the bright
      blue screen of an empty machine, or the dark case its item is shown in
      (the next tile of its texture): on while an item is set, or a stocked
      machine looked empty behind its item.
    */
    /* A Geiger Charger draws the counter inside (its light blinking, fn 0x100c09851) only while bit 0x40 is set: on while one charges */
    if (id_to_item(block.fg).type == type::GEIGER_CHARGER)
        flags = geiger_charger_seconds(world, index) > 0 ? flags | S_TOGGLE : flags & ~S_TOGGLE;
    u_char high = block.state[3];
    if (id_to_item(block.fg).type == type::VENDING_MACHINE)
    {
        const ::pos at{index % 100, index / 100};
        const auto machine = std::ranges::find(world.vendings, at, &::vending::pos);
        const bool filled = machine != world.vendings.end() && machine->item != 0;
        flags = filled ? flags | S_TOGGLE : flags & ~S_TOGGLE;
        high = machine != world.vendings.end() && machine->earned > 0 ? high | VEND_TAKINGS : high & ~VEND_TAKINGS;
    }
    if (id_to_item(block.fg).type == type::DONATION_BOX)
    {
        const ::pos at{index % 100, index / 100};
        const auto board = std::ranges::find(world.boards, at, &::board::pos);
        flags = board != world.boards.end() && !board->entries.empty() ? flags | S_TOGGLE : flags & ~S_TOGGLE;
    }
    int parent = -1;
    for (const ::area_lock &lock : world.area_locks)
    {
        const u_short lock_index = (u_short)cord(lock.pos.x, lock.pos.y);
        if (lock_index == index) break; // @note the lock's own tile does not count as locked
        if (std::ranges::find(lock.tiles, index) != lock.tiles.end()) { parent = lock_index; break; }
    }

    ::blob blob{};
    blob.i16(block.fg);
    blob.i16(block.bg);
    if (parent < 0)
    {
        blob.u8(block.state[0]); blob.u8(block.state[1]);
        blob.u8(flags & ~0x02); blob.u8(high);
        return blob;
    }
    blob.i16((short)parent);                 // @note parent (lock) tile index
    blob.u8(flags | 0x02);                  // @note HAS_PARENT
    blob.u8(high);
    blob.i16((short)parent);                 // @note HAS_PARENT -> extra u16
    return blob;
}

void send_area_lock(ENetEvent &event, ::world &world, const ::pos &at)
{
    auto lock = std::ranges::find(world.area_locks, at, &::area_lock::pos);
    if (lock == world.area_locks.end()) return;
    const u_short self = (u_short)cord(at.x, at.y);

    ::blob tiles{};
    int count = 0;
    for (u_short index : lock->tiles)
    {
        if (index == self) continue;
        tiles.i16((short)index);
        ++count;
    }
    ::blob blob = compress_state(::gamePacket{
        .type  = 0x0f,          // @note PACKET_SEND_LOCK
        .netid = lock->owner,   // @note the lock owner's id
        .uid   = count,         // @note number of locked tiles
        .state = state::S_EXTENDED,
        .id    = world.blocks[self].fg,
        .punch = at,
        .size  = (u_int)tiles.size()
    });
    blob.push_back(tiles);

    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) { send_data(p, blob); });
}

::area_lock *area_lock_at(::world &world, int x, int y)
{
    if (!in_world(x, y)) return nullptr;
    const u_short index = (u_short)cord(x, y);
    for (::area_lock &lock : world.area_locks)
        if (std::ranges::find(lock.tiles, index) != lock.tiles.end()) return &lock;
    return nullptr;
}

::machine *auto_machine_at(::world &world, const ::pos &at)
{
    auto it = std::ranges::find(world.machines, at, &::machine::pos);
    return it != world.machines.end() ? &*it : nullptr;
}

::magplant *magplant_at(::world &world, const ::pos &at)
{
    auto it = std::ranges::find(world.magplants, at, &::magplant::pos);
    return it != world.magplants.end() ? &*it : nullptr;
}

short magplant_absorb(ENetEvent &event, ::world &world, ::slot im, const ::pos &from)
{
    for (::magplant &m : world.magplants)
    {
        if (im.count <= 0) break;
        ::block &block = world.blocks[cord(m.pos.x, m.pos.y)];
        if (id_to_item(block.fg).type != type::MAGPLANT) continue; // @note the record is left but the machine is gone
        const int capacity = magplant_capacity(block.fg);
        if (m.item != im.id || m.amount >= capacity) continue;

        const int taken = std::min<int>(im.count, capacity - m.amount);
        m.amount += taken;
        im.count -= (short)taken;

        /*
          COLLECTION ANIMATION.

          The item flies into the machine: an ITEM_EFFECT (0x13) packet, the target is
          the centre of the machine. Previously only the count was updated and the item
          vanished from the ground without ever being seen.
            netid = -1 (the target is a position, not a player), uid = source (player),
            id = duration (ms), punch = item, pos = target pixel
        */
        /*
          Mode 6 flies the item from @32/@36 (where it would have dropped) to
          @24/@28 (the machine) - verified in the official client. Mode 0 flew
          it out of the player instead.
        */
        const ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        state_visuals(*event.peer, ::gamePacket{
            .type  = 0x06000013, // @note PACKET_ITEM_EFFECT, mode 6
            .netid = -1,
            .uid   = pPeer->netid,
            .id    = 200,
            .pos   = ::pos{m.pos.x * 32.0f + 16.0f, m.pos.y * 32.0f + 16.0f},
            .speed = ::pos{from.x + 16.0f, from.y + 16.0f},
            .punch = ::pos{(int)im.id, (int)taken}
        });
        send_tile_update(event, ::gamePacket{.id = block.fg, .punch = m.pos}, block, world);
    }
    return im.count;
}

void add_drop(ENetEvent &event, ::slot im, ::pos pos, ::world &world) // @todo
{
    /*
      Natural drop (tree, broken block, provider): first goes to the Magplant that
      collects that item, the part that does not fit drops to the ground.
    */
    im.count = magplant_absorb(event, world, im, pos);
    if (im.count <= 0) { object_source = nullptr; return; }
    if (!object_source) object_source = "natural drop (block, tree or provider)";

    add_object(event, im, ::pos{
        pos.x + RandomRange(0, 16),
        pos.y + RandomRange(0, 16)
    }, world);
}

void send_tile_update(ENetEvent &event, ::gamePacket gamePacket, ::block &block, ::world &world) 
{
    gamePacket.type = 05; // @note PACKET_SEND_TILE_UPDATE_DATA
    gamePacket.state = state::S_EXTENDED;
    const ::blob head = compress_state(gamePacket);

    auto make = [&](bool staff_view) {
        ::blob blob = head;
        blob.push_back(client_block_blob(world, block, (u_short)cord(gamePacket.punch.x, gamePacket.punch.y), staff_view));
        /*
          The extra data comes from the SAME writer as serialize(): previously, when no
          record was found the type byte went out but the data did not, and the lock
          branch was missing a `break`.
        */
        if (get_type(id_to_item(block.fg)) > '\x00')
            write_tile_extra(blob, world, block, gamePacket.punch, true, staff_view);
        else
            blob.u8(0x00);
        return blob;
    };
    const ::blob blob = make(false);
    /* Staff get the entrance or door open (staff_view_for) */
    const std::optional<::blob> staff = opens_for_staff(id_to_item(block.fg)) ? std::optional<::blob>{make(true)} : std::nullopt;

    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer& p)
    {
        const ::peer *viewer = static_cast<::peer*>(p.data);
        send_data(p, staff && viewer && staff_view_for(*viewer) ? *staff : blob);
    });
}

void refresh_friend_entrances(int owner)
{
    std::optional<std::vector<int>> list;
    for (auto &world : worlds) for (auto &entrance : world.friend_entrances)
    {
        if (entrance.owner != owner) continue;
        if (!list) { list = social::friends_of(owner); if (list->size() > FRIEND_ENTRANCE_LIMIT) list->resize(FRIEND_ENTRANCE_LIMIT); }
        if (entrance.friends == *list) continue;
        entrance.friends = *list;
        if (!in_world((int)entrance.pos.x, (int)entrance.pos.y)) continue;
        auto &block = world.blocks[cord(entrance.pos.x, entrance.pos.y)];
        if (id_to_item(block.fg).type != type::FRIEND_ENTRANCE) continue;
        ENetEvent unused{}; // Broadcast targets the world, independent of the acting player's world.
        send_tile_update(unused, ::gamePacket{ .id = block.fg, .punch = entrance.pos }, block, world);
    }
}

void send_particle_effect(ENetEvent &event, const ::pos& pos, ::pos speed, int id, float offset)
{
    state_visuals(*event.peer, ::gamePacket{
        .type = 0x11, // @note PACKET_SEND_PARTICLE_EFFECT
        .netid = id, // @todo figure out if this is correct, i just assumed from firework visuals
        .id = id,
        .pos = pos,
        .speed = speed,
        .idk = offset
    });
}

int account_role(int uid) noexcept
{
    if (uid <= 0) return PLAYER;
    try
    {
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
            const ::peer *other = static_cast<::peer*>(p.data);
            if (other->user_id == uid) return other->role; // @note online: the live role (the website may have just changed it)
        }
        static std::unordered_map<int, std::pair<int, std::time_t>> known{};
        const std::time_t now = std::time(nullptr);
        if (const auto it = known.find(uid); it != known.end() && now - it->second.second < 60) return it->second.first;
        int role = PLAYER;
        if (!mysql_query(db, std::format("SELECT role FROM peer WHERE uid = {} LIMIT 1", uid).c_str()))
            if (MYSQL_RES *result = mysql_store_result(db))
            {
                if (MYSQL_ROW row = mysql_fetch_row(result); row && row[0]) role = std::clamp(std::atoi(row[0]), 0, (int)DEVELOPER);
                mysql_free_result(result);
            }
        if (known.size() > 4096) known.clear();
        known[uid] = { role, now };
        return role;
    }
    catch (...) { return PLAYER; }
}

void remove_fire(ENetEvent &event, gamePacket gamePacket, ::block &block, ::world &world)
{
    send_particle_effect(event, gamePacket.punch.by_32(), {0x00, 0x95});

    block.state[3] &= ~S_FIRE;
    send_tile_update(event, gamePacket, block, world);

    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    if (++pPeer->fires_removed % 100 == 0) 
    {
        on::ConsoleMessage(event.peer, "`oI'm so good at fighting fires, I rescused this `2Highly Combustible Box``!");
        if (modify_item_inventory(event, {3090/*Combustible Box*/, 1}) != 0)
        {
            bridge::queue_item(*pPeer, 3090, 1, "Firefighting reward");
            backpack_full(event, 3090, "It will be delivered when you make room.");
        }
    }
    pPeer->add_xp(event, 1);
}

void fireworks(ENetEvent &event, const ::pos &pos)
{
    int type  [3]{ RandomRange(0x25, 0x28), RandomRange(0x25, 0x28), RandomRange(0x25, 0x28) };
    int offset[3]{ RandomRange(260, 2200), RandomRange(260, 2200), RandomRange(260, 2200) };

    send_particle_effect(event, pos, {0xb3, type[0]}, 0xc8*0, offset[0]);
    send_particle_effect(event, pos, {0xbe, type[1]}, 0xc8*1, offset[1]);
    send_particle_effect(event, pos, {0x7c, type[2]}, 0xc8*2, offset[2]);
}

void generate_world(::world &world)
{
    if (world.name == LEGENDARY_MOUNTAIN) { generate_legendary_mountain(world); return claim_for_founder(world); } // @note the parkour world of the Legendary Quests
    if (build_special_world(world)) return; // @note HELL, GROWGANOTH, BLARNEY, WOLFWORLD
    u_short main_door = RandomRange(2, cord(0, 60) / 100 - 4);
    std::vector<::block> blocks(cord(0, 60), ::block{0, 0});
    const int x = blocks.size() / 60;
    
    for (int i = 0ull; i < blocks.size(); ++i)
    {
        ::block &block = blocks[i];
        if (i >= cord(0, 37))
        {
            block.bg = 14; // @note cave background
            if (i >= cord(0, 38) && i < cord(0, 50) /* (above) lava level */ && RandomRange(0, 38) <= 1) block.fg = 10; // rock
            else if (i > cord(0, 50) && i < cord(0, 54) /* (above) bedrock level */ && RandomRange(0, 8) < 3) block.fg = 4; // lava
            else block.fg = (i >= cord(0, 54)) ? 8 : 2;
        }
        if (i == cord(main_door, 36))
        {
            block.fg = 6;
            world.doors.emplace_back(::door("EXIT","","", ::pos(i % x, i / x))); // @todo seems a bit hardcoded.
        }
        else if (i == cord(main_door, 37)) block.fg = 8; // @note bedrock (below main door)
    }
    world.blocks = std::move(blocks);
}

bool door_mover(::world &world, const ::pos &pos)
{
    std::vector<::block> &blocks = world.blocks;
    const int height = (int)(blocks.size() / 100);

    /* The door needs its own tile and the one below it (for the bedrock), inside the world */
    if (pos.x < 0 || pos.x >= 100 || pos.y < 0 || pos.y + 1 >= height) return false;
    if (blocks[cord(pos.x, pos.y)].fg != 0 ||
        blocks[cord(pos.x, (pos.y + 1))].fg != 0) return false;

    for (std::size_t i = 0ull; i < blocks.size(); ++i)
    {
        if (blocks[i].fg == 6/*Main Door*/)
        {
            blocks[i].fg = 0; // @note remove main door
            blocks[cord(i % 100, (i / 100 + 1))].fg = 0; // @note remove bedrock below
            break;
        }
    }
    blocks[cord(pos.x, pos.y)].fg = 6;
    blocks[cord(pos.x, (pos.y + 1))].fg = 8;
    return true;
}

void blast::thermonuclear(::world &world)
{
    for (::block &block : world.blocks)
    {
        if (block.fg == 6/*main door*/ || block.fg == 8/*bedrock*/) continue;

        block.reset();
    }
}
