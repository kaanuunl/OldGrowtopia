#include "pch.hpp"
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <unordered_map>

#include "items.hpp"

std::vector<::item> items;

const ::item &id_to_item(u_short id) noexcept // @note std::out_of_range is handled
{
    if (id >= items.size()) return items[0]; // @note we can't return a contructor so this is gonna be our dummy value
    
    return items[id];
}


std::vector<u_char> im_data(sizeof(::gamePacket)/*inital packet*/, 0x00);
u_int items_dat_hash{};

template<typename T>
void shift_pos(const std::vector<u_char> &data, u_int &pos, T &value) noexcept // @note std::out_of_range is handled
{
    u_char *i8 = reinterpret_cast<u_char*>(&value);

    if (pos + sizeof(T) >= data.size()) puts("this items.dat is unsupported");
    for (std::size_t i = 0ull; i < sizeof(T); ++i) 
    {
        i8[i] = data[pos + i];
    }
    pos += sizeof(T);
}

/* have not tested modifying string values··· */
template<typename T>
void data_modify(std::vector<u_char> &data, const u_int &pos, const T &value) noexcept // @note std::out_of_range is handled
{
    const u_char *i8 = reinterpret_cast<const u_char*>(&value);

    if (pos + sizeof(T) >= data.size()) return; // @todo for custom items we would need resize data (im_data)
    for (std::size_t i = 0ull; i < sizeof(T); ++i) 
    {
        data[pos + i] = i8[i];
    }
}

/*
  Files we serve ourselves on the CDN (game-overrides/): the OldGrowtopia title,
  start screen style and gazette banner (scripts/brand-textures.mjs), and pinned
  copies of files every client downloads (scripts/pin-cdn-files.mjs). hashes.txt
  holds "<path>|<hash>" per file. An item whose texture ("game/" + name) or
  extraFile names one of them gets that hash in the items.dat we send: at login
  the client compares both with its cached copy and downloads ours once - a
  mismatch would make it download the file again at every login.
*/
static std::unordered_map<std::string, u_int> override_hashes()
{
    std::unordered_map<std::string, u_int> out{};
    const char *env = std::getenv("GAME_OVERRIDES_DIR");
    for (const std::string dir : { std::string{ env ? env : "" }, std::string{ "game-overrides" }, std::string{ "../game-overrides" } })
    {
        if (dir.empty()) continue;
        std::ifstream file(dir + "/hashes.txt");
        if (!file.is_open()) continue;
        for (std::string line; std::getline(file, line); )
        {
            const std::size_t bar = line.rfind('|');
            if (bar == std::string::npos || bar == 0) continue;
            const u_int hash = (u_int)std::strtoul(line.c_str() + bar + 1, nullptr, 10);
            if (hash != 0) out[line.substr(0, bar)] = hash;
        }
        break;
    }
    return out;
}

void decode_items()
{
    const auto overrides = override_hashes();
    int replaced = 0;
    const u_int size = std::filesystem::file_size("items.dat");
    im_data = compress_state(::gamePacket{ .type = 0x10,/*PACKET_SEND_ITEM_DATABASE_DATA*/ .state = state::S_EXTENDED, .size = size }).data();
    
    u_int pos = im_data.size(); // @note sizeof(::gamePacket)
    const u_int header = pos;
    im_data.resize(pos + size); // @note resize to fit binary data
    
    std::ifstream("items.dat", std::ios::binary)
        .read((char*)&im_data[pos], size); // @note the binary data···

    u_short version{};
    shift_pos(im_data, pos, version);
    u_int count{};
    shift_pos(im_data, pos, count);

    const std::string_view token{"PBG892FXX982ABC*"};
    for (u_int i = 0; i < count; ++i)
    {
        ::item item;
        
        shift_pos(im_data, pos, item.id); pos += 2; // @note downside im.id to 2 bit (short)
        /*
          The official client sends a wrench request only for items whose first
          flag byte has 0x02 (verified in the client). The Roulette Wheel and the
          Slot Machine ship without it, so their "Is open to public" setting could
          never be opened; the items.dat we send marks them wrenchable.
        */
        if ((item.id == 758 || item.id == 756) && pos < im_data.size()) im_data[pos] |= 0x02; // @note Roulette Wheel, Slot Machine
        /*
          Flag 0x400 hides an item from the client's own item lists (/find's
          window). The Heroman Cape (old Growtopia) carries it, so staff could
          not find it there; the items.dat we send clears it for that cape alone.
          (Bedrock, the Main Door, Data Bedrock, the Fist and the Wrench are
          left out of that list by the client itself - a fixed id list in fn
          0x100b219af - so /find's first window shows them as buttons.)
        */
        if (item.id == 350 && pos + 1 < im_data.size()) im_data[pos + 1] &= (u_char)~0x04; // @note Heroman Cape: 0x404 -> 0x004
        shift_pos(im_data, pos, item.property);

        shift_pos(im_data, pos, item.cat);
        /* World Key: only a trade moves it (no drop, vending, display, magplant or site listing) - trade.cpp lets it through */
        if (item.id == 1424) item.cat |= CAT_UNTRADEABLE;

        shift_pos(im_data, pos, item.type);
        pos += sizeof(u_char);

        short len = *(reinterpret_cast<short*>(&im_data[pos]));
        pos += sizeof(short);
        item.raw_name.resize(len);
        for (short i = 0; i < len; ++i) 
            item.raw_name[i] = im_data[pos] ^ token[(i + item.id) % token.length()], 
            ++pos;

        /* Texture: the client downloads "game/" + name when its copy's hash differs from the one here. */
        {
            const short tlen = *(reinterpret_cast<short*>(&im_data[pos]));
            pos += sizeof(short);
            const std::string texture(reinterpret_cast<char*>(&im_data[pos]), tlen > 0 ? tlen : 0);
            pos += tlen;
            if (const auto it = overrides.find("game/" + texture); !texture.empty() && it != overrides.end())
            {
                data_modify(im_data, pos, it->second); // @note our pinned copy on the CDN (game-overrides/)
                ++replaced;
            }
        }
        pos += sizeof(int);
        pos += sizeof(u_char);

        shift_pos(im_data, pos, item.ingredient);
        pos += sizeof(u_char);
        pos += sizeof(u_char);
        pos += sizeof(u_char);
        pos += sizeof(u_char);

        shift_pos(im_data, pos, item.collision);
        shift_pos(im_data, pos, item.hits);
        if (item.hits != 0) item.hits /= 6; // @note unknown reason behind why break hit is muliplied by 6 then having to divide by 6

        shift_pos(im_data, pos, item.hit_reset);

        if (item.type == type::CLOTHING) 
        {
            u_char cloth_type{};
            shift_pos(im_data, pos, item.cloth_type);
        }
        else pos += 1; // @note assign nothing
        if (item.type == type::AURA) item.cloth_type = clothing::ANCES;
        shift_pos(im_data, pos, item.rarity);

        pos += sizeof(u_char);
        {
            len = *reinterpret_cast<short*>(&im_data[pos]);
            pos += sizeof(short);
            std::string audio_directory{};
            audio_directory.assign(reinterpret_cast<char*>(&im_data[pos]), len);
            pos += len;
            /*
              CLIENT FILES WE REPLACE THAT NO ITEM NAMES.

              A client downloads a file an item names as its extraFile (when the
              hash differs from its cached copy) and the download wins over the
              app's own copy - Ubisoft ships its UI updates this way. For a file
              no item names, an item whose extraFile is only a download hint that
              another item names too, and of the same length, carries ours:

                interface/flags/rt.rttex      the staff flag (country_state): today's
                                              white Ubisoft swirl on a black disc, the
                                              client has an old dark square
                                              - Manor House Sandstone (game/player_feet10.rttex,
                                              Diamond Manor House 10472 names it too)
                GameData/UI/Windows/Console/Console.rcss
                                              the old Growtopia chat look
                                              - Purple Scarf (the Grow Pass shop banner,
                                              Red Hair 44 names it too)
                interface/handle_big.rttex    the old flat inventory tab with its arrows
                                              - Winterfest Calendar 2017 (a sound ten
                                              other items name too)
                GameData/UI/WorldUI/RightMenuPanel.rml
                                              the gems in place of the store button and
                                              the chat docked, newest line at the bottom,
                                              clear of the menu on every device
                                              - Silver-framed Sunglasses (a wrench title
                                              texture, Old Rocker Hair 11228 names it too)
            */
            static constexpr std::pair<short, std::string_view> CARRIERS[] = {
                { 7846, "interface/flags/rt.rttex" },
                { 11296, "GameData/UI/Windows/Console/Console.rcss" },
                { 5318, "interface/handle_big.rttex" },
                { 11206, "GameData/UI/WorldUI/RightMenuPanel.rml" },
            };
            for (const auto &[carrier, file] : CARRIERS)
                if (item.id == carrier && len == (short)file.size() && overrides.contains(std::string{ file }))
                {
                    std::copy(file.begin(), file.end(), reinterpret_cast<char*>(&im_data[pos - len]));
                    audio_directory = file;
                }

            if (audio_directory.ends_with(".mp3"))
                data_modify(im_data, pos, 0); // @todo make it only for IOS
            else if (const auto it = overrides.find(audio_directory); it != overrides.end())
            {
                data_modify(im_data, pos, it->second); // @note our file on the CDN (game-overrides/)
                ++replaced;
            }
        }
        pos += sizeof(int);

        pos += sizeof(std::array<u_char, 4ull>);

        pos += *(reinterpret_cast<short*>(&im_data[pos]));
        pos += sizeof(short);

        pos += *(reinterpret_cast<short*>(&im_data[pos]));
        pos += sizeof(short);

        pos += *(reinterpret_cast<short*>(&im_data[pos]));
        pos += sizeof(short);

        pos += *(reinterpret_cast<short*>(&im_data[pos]));
        pos += sizeof(short);

        pos += sizeof(std::array<u_char, 16ull>);

        shift_pos(im_data, pos, item.tick);

        pos += sizeof(short);
        pos += sizeof(short);

        pos += *(reinterpret_cast<short*>(&im_data[pos]));
        pos += sizeof(short);

        pos += *(reinterpret_cast<short*>(&im_data[pos]));
        pos += sizeof(short);

        pos += *(reinterpret_cast<short*>(&im_data[pos]));
        pos += sizeof(short);

        pos += sizeof(std::array<u_char, 80ull>);

        if (version >= 0x0b) // @date February 2019
        {
            pos += *(reinterpret_cast<short*>(&im_data[pos]));
            pos += sizeof(short);
        }
        if (version >= 0x0c) // @date October 2020
        {
            pos += sizeof(int);
            pos += sizeof(std::array<u_char, 9ull>);
        }
        if (version >= 0x0d) pos += sizeof(int); // @date May 2021
        if (version >= 0x0e) pos += sizeof(int); // @date October 2021
        if (version >= 0x0f)
        {
            pos += sizeof(std::array<u_char, 25ull>);
            pos += *(reinterpret_cast<short*>(&im_data[pos]));
            pos += sizeof(short);
        }
        if (version >= 0x10)
        {
            const short xml = *(reinterpret_cast<short*>(&im_data[pos])); // @note the ItemRenderer file, e.g. "AshsBlade.xml"
            item.renderer = xml > 0;
            pos += xml;
            pos += sizeof(short);
        }
        if (version >= 0x11) pos += sizeof(int); // @date April 2024
        if (version >= 0x12) pos += sizeof(int); // @date December 2024
        if (version >= 0x13) pos += sizeof(std::array<u_char, 9ull>);
        if (version >= 0x15) pos += sizeof(short); // @date September 2025
        if (version >= 0x16)
        {
            len = *reinterpret_cast<short*>(&im_data[pos]);
            pos += sizeof(short);
            item.info.assign(reinterpret_cast<char*>(&im_data[pos]), len);
            pos += len;
        }
        if (version >= 0x17) 
        {
            shift_pos(im_data, pos, item.splice[0]);
            shift_pos(im_data, pos, item.splice[1]);
        }
        if (version >= 0x18) pos += sizeof(u_char); // @date December 2025
        if (version >= 0x19)
        {
            len = *reinterpret_cast<short*>(&im_data[pos]);
            pos += sizeof(short);
            if (len > (sizeof(short) + sizeof(int))) // @note {size} 0x00 0x00 0x00 0x00
            {
                // @todo add the string for the player punch FX
                pos += len;
            }
            pos += sizeof(int); // @note default: 0x00 0x00 0x00 0x00
        }
        if (version == 0x1a) pos += sizeof(std::byte); // May 2026
        
        items.emplace_back(item);
    }

    /*
      The client hashes its cached items.dat (Proton HashString over the whole
      file) and downloads ours again whenever the hash we advertise differs.
      Advertise the hash of exactly the bytes we send - after the edits above -
      so each client downloads it once, not at every login.
    */
    u_int acc = 0x55555555u;
    for (std::size_t i = header; i < im_data.size(); ++i) acc = ((acc << 5) | (acc >> 27)) + im_data[i];
    items_dat_hash = acc;
    printf("items.dat parsed successfully! (hash %u; %d item fields point to the %zu files we serve)\n", items_dat_hash, replaced, overrides.size());
}
