#include "pch.hpp"
#include "action/startopia.hpp"
#include "action/quit_to_exit.hpp"
#include "action/join_request.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "create_blast.hpp"

/*
  THERMONUCLEAR BLAST.

  The previous version was broken in two ways:
    - NOTHING happened when the item was used (there was no code that opened
      the dialog); this answer was triggered only by a hand-crafted packet and
      created a free world without needing the item.
    - "Does the world exist" only looked at the worlds in MEMORY. When the name
      of a world that was saved but empty at that moment was given, the world
      was loaded from the database and COMPLETELY wiped - someone else's world
      was destroyed with a single packet.
  Now the item must be in the backpack, the name must be valid and the world
  must NOT exist AT ALL; the item is consumed only once the world is created.
*/
/*
  THE OTHER BLASTS.

  Only the Thermonuclear Blast used to work; every other Blast opened the name
  window and then did nothing. Each now makes a fresh world in its theme: the
  usual terrain with the theme's ground, deep ground, background and scattered
  block (Growtopia's blast worlds have hand-made extras this does not copy).
*/
namespace
{
    struct blast_theme { short id; short ground; short deep; short background; short scatter; };
    constexpr blast_theme THEMES[] = {
        { 830,   442,  1536, 14,   332  }, // Beach Blast: sand, deep sand
        { 942,   442,  332,  434,  332  }, // Desert Blast: sand, sandstone
        { 1060,  2,    2,    14,   10   }, // Harvest Moon Blast
        { 1136,  1132, 1132, 14,   1134 }, // Mars Blast: martian soil, mars rock
        { 1532,  1536, 1538, 850,  832  }, // Undersea Blast: deep sand, ocean rock, coral
        { 3562,  3564, 3564, 3556, 10   }, // Cave Blast: cave dirt, dark cave background
        { 4774,  2,    2,    14,   10   }, // Jungle Blast
        { 7380,  7374, 7374, 7378, 7374 }, // Monochrome Blast
        { 7588,  5396, 1356, 7458, 1356 }, // Treasure Blast: snow, snowy rocks
        { 8556,  8560, 8560, 8562, 8560 }, // SurgWorld Blast
        { 8738,  2,    2,    14,   10   }, // Bountiful Blast
        { 6420,  6386, 6386, 6388, 6386 }, // Imperial Starship Blast
        { 6422,  6386, 6386, 6388, 6386 }, // Stellarix Starship Blast
        { 6424,  6386, 6386, 6388, 6386 }, // Greezak Starship Blast
        { 6666,  6386, 6386, 6388, 6386 }, // HyperTech Starship Blast
        { 12048, 6386, 6386, 6388, 6386 }, // Protostar Starship Blast
        { 14896, 13150, 13150, 13152, 13150 }, // Candyland Blast
        { 15754, 2,    2,    14,   776  }, // Toxic Blast: toxic waste barrels
    };

    void apply_theme(::world &world, const blast_theme &t)
    {
        for (std::size_t i = 0; i < world.blocks.size(); ++i)
        {
            ::block &b = world.blocks[i];
            const bool deep = i >= (std::size_t)cord(0, 46);
            if (b.fg == 2) b.fg = deep ? t.deep : t.ground;      // @note dirt
            else if (b.fg == 10) b.fg = t.scatter;              // @note rocks
            if (b.bg == 14) b.bg = t.background;                // @note cave background
        }
    }
}

void create_blast(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    const int id = atoi(hPipe["id"].c_str());
    const auto theme = std::ranges::find(THEMES, (short)id, &blast_theme::id);
    if (id != 1402 && theme == std::end(THEMES)) return;

    auto slot = std::ranges::find(pPeer->slots, (short)id, &::slot::id);
    if (slot == pPeer->slots.end() || slot->count <= 0) return;

    std::string world_name = hPipe["name"];
    for (char &c : world_name) c = std::toupper((u_char)c); // @note start -> START

    if (world_name.empty() || world_name.size() > 24 ||
        !std::ranges::all_of(world_name, [](char c) { return std::isalnum((u_char)c); }))
    {
        on::ConsoleMessage(event.peer, "`4Invalid world name.`` Letters and numbers only, up to 24 characters.");
        return;
    }
    if (std::ranges::find(worlds, world_name, &::world::name) != worlds.end() || ::world::exists(world_name))
    {
        on::ConsoleMessage(event.peer, std::format("`4{}`` already exists. Pick another name.", world_name));
        return;
    }

    {
        ::world world{world_name};
        action::quit_to_exit(event, "", true);
        if (id == 1402) blast::thermonuclear(world);
        else apply_theme(world, *theme);
        if (id == 6420 || id == 6422 || id == 6424 || id == 6666 || id == 12048) starship_blast_components(world); // @note Starship Blasts: Helm, Viewscreen, Reactor
    } // @note the destructor saves the world; action::join_request loads it from there
    modify_item_inventory(event, ::slot((short)id, -1));

    action::join_request(event, "", world_name);
}
