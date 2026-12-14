#pragma once

/*
  CHEMICAL COMBINER RECIPES (Growtopia wiki "Guide:Combining").

  Generated from the wiki: every {{RecipeCombine}} of the item pages, the
  Cybot upgrades and the rows of Guide:Combining that no item page has, plus
  the recipes the wiki writes out by hand (the Jelly Blocks need Water on a
  Laboratory, the S'mores Block a Campfire on an E-Z Cook Oven, the
  Abominable Snowman 7 Icy Igloos around a Laboratory or Microwave; "any
  Fashion Purse", "any Cat As A Hat"...). Item ids are this server's
  items.dat. The amounts must be exact; when several items share the same
  three stacks, one of them is made at random.
*/

enum combine_where : u_char { ANY_COMBINER, LAB_ONLY, MICROWAVE_ONLY, VEHICLE_ONLY, LAB_OR_MICROWAVE, OVEN_ONLY };
enum combine_needs : u_char { NEEDS_WATER = 1, NEEDS_CAMPFIRE = 2, NEEDS_IGLOOS = 4 };

struct combine_recipe
{
    short in[3];
    u_char count[3];
    short out;
    u_char yield;
    u_char where; // @note combine_where
    u_char needs; // @note combine_needs bits
};

inline constexpr combine_recipe COMBINE_RECIPES[] = {
    { { 2, 4, 722 }, { 1, 1, 12 }, 10826, 1, 0, 0 }, // Lava Pinata <- 1 Dirt + 1 Lava + 12 Pinata Whistle
    { { 4, 376, 1052 }, { 1, 20, 1 }, 1630, 1, 0, 0 }, // Lava Cube <- 1 Lava + 20 Super Crate Box + 1 Transmog Crystal
    { { 4, 1052, 1378 }, { 20, 1, 1 }, 900, 1, 0, 0 }, // Dragon Hand <- 20 Lava + 1 Transmog Crystal + 1 Ice Dragon Hand
    { { 4, 4380, 7764 }, { 200, 1, 1 }, 7772, 1, 0, 0 }, // Water Egg <- 200 Lava + 1 Head Bangin' Steel Wolf + 1 Stone Egg
    { { 4, 5960, 7764 }, { 200, 1, 1 }, 8048, 1, 0, 0 }, // Easter Egg <- 200 Lava + 1 Bunny Toy + 1 Stone Egg
    { { 4, 6078, 7764 }, { 200, 1, 1 }, 7768, 1, 0, 0 }, // Ghost Egg <- 200 Lava + 1 Boss Goo + 1 Stone Egg
    { { 4, 7140, 7764 }, { 200, 1, 1 }, 7776, 1, 0, 0 }, // Void Egg <- 200 Lava + 1 Wriggling Tentacle + 1 Stone Egg
    { { 20, 2856, 3542 }, { 1, 5, 1 }, 12204, 1, 0, 0 }, // Buddy's Sign <- 1 Sign + 5 Sun Block + 1 Hero Portrait - Buddy
    { { 24, 482, 484 }, { 1, 1, 1 }, 12526, 1, 0, 0 }, // Big Old Diagonal Up Arrow <- 1 Pointy Sign + 1 Big Old Sideways Arrow + 1 Big Old Up Arrow
    { { 24, 482, 486 }, { 1, 1, 1 }, 12528, 1, 0, 0 }, // Big Old Diagonal Down Arrow <- 1 Pointy Sign + 1 Big Old Sideways Arrow + 1 Big Old Down Arrow
    { { 31, 72, 2916 }, { 1, 1, 1 }, 2918, 1, 1, 0 }, // Cryptic Scroll <- 1 Dungeon Door Seed + 1 Afro + 1 Shifting Scroll
    { { 31, 72, 2916 }, { 1, 1, 1 }, 2920, 1, 1, 0 }, // Really Cryptic Scroll <- 1 Dungeon Door Seed + 1 Afro + 1 Shifting Scroll
    { { 31, 72, 2916 }, { 1, 1, 1 }, 2922, 1, 1, 0 }, // Exceedingly Cryptic Scroll <- 1 Dungeon Door Seed + 1 Afro + 1 Shifting Scroll
    { { 31, 72, 2916 }, { 1, 1, 1 }, 2924, 1, 1, 0 }, // Needlessly Cryptic Scroll <- 1 Dungeon Door Seed + 1 Afro + 1 Shifting Scroll
    { { 42, 162, 1052 }, { 1, 20, 1 }, 1030, 1, 0, 0 }, // Cowboy Boots <- 1 Boots + 20 Death Spikes + 1 Transmog Crystal
    { { 44, 5070, 8224 }, { 10, 1, 20 }, 8192, 1, 0, 0 }, // Buddy's Block Head <- 10 Red Hair + 1 Crystallized Reality + 20 Growmoji Smile Block
    { { 54, 1610, 4444 }, { 20, 20, 10 }, 8974, 1, 0, 0 }, // Colored Round Glasses <- 20 Window + 20 Red Glass Block + 10 Synthetic Chemical
    { { 54, 3258, 4444 }, { 20, 10, 10 }, 8972, 1, 0, 0 }, // Steampunk Goggles <- 20 Window + 10 Steam Gear + 10 Synthetic Chemical
    { { 60, 138, 410 }, { 1, 10, 1 }, 5666, 1, 0, 0 }, // Laser Grid <- 1 Portcullis + 10 Cyclopean Visor + 1 Checkpoint
    { { 68, 1628, 2076 }, { 2, 1, 1 }, 12488, 1, 0, 0 }, // Blue Star Shirt <- 2 Brown Hair + 1 Derpy Star Block + 1 Super Shirt - Blue
    { { 72, 1052, 1252 }, { 20, 1, 1 }, 1254, 1, 0, 0 }, // Retro Magnifying Glass <- 20 Afro + 1 Transmog Crystal + 1 Magnifying Glass
    { { 94, 262, 2266 }, { 200, 10, 1 }, 12300, 1, 0, 0 }, // Arm Blades <- 200 Sword + 10 Crystal Block + 1 Crystal Glaive
    { { 100, 3248, 4180 }, { 10, 1, 1 }, 4170, 1, 0, 0 }, // Logarithmic Wheel <- 10 Wood Block + 1 Grip Tape + 1 Spiked Collar
    { { 132, 1052, 1760 }, { 20, 1, 1 }, 1180, 1, 0, 0 }, // Spiritual Resonator <- 20 Brainwave Capacitor + 1 Transmog Crystal + 1 Spiritfire Mask
    { { 162, 1052, 3260 }, { 1, 1, 20 }, 3772, 1, 0, 0 }, // Steam Spikes <- 1 Death Spikes + 1 Transmog Crystal + 20 Steam Tubes
    { { 162, 242, 5670 }, { 100, 2, 1 }, 5798, 1, 0, 0 }, // SpikeBot - Level 2 <- 100 Death Spikes + 2 World Lock + 1 SpikeBot - Level 1
    { { 162, 242, 5798 }, { 100, 4, 1 }, 5800, 1, 0, 0 }, // SpikeBot - Level 3 <- 100 Death Spikes + 4 World Lock + 1 SpikeBot - Level 2
    { { 162, 242, 5800 }, { 100, 8, 1 }, 5802, 1, 0, 0 }, // SpikeBot - Level 4 <- 100 Death Spikes + 8 World Lock + 1 SpikeBot - Level 3
    { { 162, 2720, 3102 }, { 100, 1, 10 }, 10052, 1, 0, 0 }, // Eldritch Crossbow <- 100 Death Spikes + 1 Electric Bow + 10 Eldritch Flame
    { { 164, 2410, 15326 }, { 1, 1, 10 }, 13320, 1, 0, 0 }, // Banshee's Hair <- 1 Grey Block + 1 Emerald Shard + 10 Blarney Coin
    { { 166, 2410, 15326 }, { 1, 1, 10 }, 15238, 1, 0, 0 }, // Phantom Queen's Girdle <- 1 Black Block + 1 Emerald Shard + 10 Blarney Coin
    { { 166, 1030, 1052 }, { 20, 1, 1 }, 42, 1, 0, 0 }, // Boots <- 20 Black Block + 1 Cowboy Boots + 1 Transmog Crystal
    { { 168, 2410, 15326 }, { 1, 1, 10 }, 11718, 1, 0, 0 }, // Harp of Aibell <- 1 White Block + 1 Emerald Shard + 10 Blarney Coin
    { { 168, 1044, 1052 }, { 20, 1, 1 }, 866, 1, 0, 0 }, // Cow <- 20 White Block + 1 Buffalo + 1 Transmog Crystal
    { { 168, 1052, 1216 }, { 20, 1, 1 }, 1764, 1, 0, 0 }, // Dominatus Moderateus <- 20 White Block + 1 Transmog Crystal + 1 Cultist Hood
    { { 170, 2410, 15326 }, { 1, 1, 10 }, 11724, 1, 0, 0 }, // Cauldron of the Dagda <- 1 Red Block + 1 Emerald Shard + 10 Blarney Coin
    { { 170, 1052, 1380 }, { 20, 1, 1 }, 234, 1, 0, 0 }, // Santa Hat <- 20 Red Block + 1 Transmog Crystal + 1 Elf Hat
    { { 172, 2410, 15326 }, { 1, 1, 10 }, 11720, 1, 0, 0 }, // Eye of Balor <- 1 Orange Block + 1 Emerald Shard + 10 Blarney Coin
    { { 172, 1052, 1318 }, { 20, 1, 1 }, 1316, 1, 0, 0 }, // Happy Sun Shirt <- 20 Orange Block + 1 Transmog Crystal + 1 Blue Sun Shirt
    { { 172, 1052, 2910 }, { 20, 1, 1 }, 2866, 1, 0, 0 }, // Wizard's Staff <- 20 Orange Block + 1 Transmog Crystal + 1 Emerald Staff
    { { 172, 1052, 5444 }, { 20, 1, 1 }, 5442, 1, 0, 0 }, // Parka Hood - Orange <- 20 Orange Block + 1 Transmog Crystal + 1 Parka Hood - Blue
    { { 172, 1052, 5446 }, { 20, 1, 1 }, 2006, 1, 0, 0 }, // Puffy Orange Jacket <- 20 Orange Block + 1 Transmog Crystal + 1 Puffy Blue Jacket
    { { 174, 2410, 15326 }, { 1, 1, 10 }, 11716, 1, 0, 0 }, // Mallet of Sucelles <- 1 Yellow Block + 1 Emerald Shard + 10 Blarney Coin
    { { 176, 2410, 15326 }, { 1, 1, 10 }, 13324, 1, 0, 0 }, // Werewolf Hood of Ossory <- 1 Green Block + 1 Emerald Shard + 10 Blarney Coin
    { { 176, 234, 1052 }, { 20, 1, 1 }, 1380, 1, 0, 0 }, // Elf Hat <- 20 Green Block + 1 Santa Hat + 1 Transmog Crystal
    { { 180, 2410, 15326 }, { 1, 1, 10 }, 13322, 1, 0, 0 }, // The Oillipheist <- 1 Blue Block + 1 Emerald Shard + 10 Blarney Coin
    { { 180, 1052, 1316 }, { 20, 1, 1 }, 1318, 1, 0, 0 }, // Blue Sun Shirt <- 20 Blue Block + 1 Transmog Crystal + 1 Happy Sun Shirt
    { { 180, 1052, 2006 }, { 20, 1, 1 }, 5446, 1, 0, 0 }, // Puffy Blue Jacket <- 20 Blue Block + 1 Transmog Crystal + 1 Puffy Orange Jacket
    { { 180, 1052, 5442 }, { 20, 1, 1 }, 5444, 1, 0, 0 }, // Parka Hood - Blue <- 20 Blue Block + 1 Transmog Crystal + 1 Parka Hood - Orange
    { { 182, 1052, 1764 }, { 20, 1, 1 }, 1216, 1, 0, 0 }, // Cultist Hood <- 20 Purple Block + 1 Transmog Crystal + 1 Dominatus Moderateus
    { { 182, 1052, 2956 }, { 20, 1, 1 }, 1218, 1, 0, 0 }, // Cultist Robe <- 20 Purple Block + 1 Transmog Crystal + 1 Growch Cultist Robe
    { { 184, 2410, 15326 }, { 1, 1, 10 }, 13326, 1, 0, 0 }, // Shamrock Staff <- 1 Brown Block + 1 Emerald Shard + 10 Blarney Coin
    { { 184, 866, 1052 }, { 20, 1, 1 }, 1044, 1, 0, 0 }, // Buffalo <- 20 Brown Block + 1 Cow + 1 Transmog Crystal
    { { 184, 1018, 1052 }, { 20, 1, 1 }, 592, 1, 0, 0 }, // Tiny Horsie <- 20 Brown Block + 1 Tiny Appaloosa + 1 Transmog Crystal
    { { 186, 1128, 1634 }, { 1, 1, 1 }, 12152, 1, 0, 0 }, // Janeway's Coffee <- 1 Steel Block + 1 Rocket Thruster + 1 Coffee
    { { 186, 260, 6238 }, { 5, 5, 10 }, 6240, 1, 0, 0 }, // Exquisite Hammer <- 5 Steel Block + 5 Golden Block + 10 Anomalizing Pristine Hammer
    { { 186, 260, 6240 }, { 5, 5, 1 }, 6238, 10, 0, 0 }, // Anomalizing Pristine Hammer <- 5 Steel Block + 5 Golden Block + 1 Exquisite Hammer
    { { 186, 260, 6244 }, { 5, 5, 10 }, 6246, 1, 0, 0 }, // Exquisite Scythe <- 5 Steel Block + 5 Golden Block + 10 Anomalizing Pristine Scythe
    { { 186, 260, 6246 }, { 5, 5, 1 }, 6244, 10, 0, 0 }, // Anomalizing Pristine Scythe <- 5 Steel Block + 5 Golden Block + 1 Exquisite Scythe
    { { 186, 260, 6250 }, { 5, 5, 10 }, 6252, 1, 0, 0 }, // Exquisite Bone Saw <- 5 Steel Block + 5 Golden Block + 10 Anomalizing Pristine Bone Saw
    { { 186, 260, 6252 }, { 5, 5, 1 }, 6250, 10, 0, 0 }, // Anomalizing Pristine Bone Saw <- 5 Steel Block + 5 Golden Block + 1 Exquisite Bone Saw
    { { 186, 260, 6256 }, { 5, 5, 10 }, 6258, 1, 0, 0 }, // Exquisite Anomarod <- 5 Steel Block + 5 Golden Block + 10 Pristine Anomarod
    { { 186, 260, 6258 }, { 5, 5, 1 }, 6256, 10, 0, 0 }, // Pristine Anomarod <- 5 Steel Block + 5 Golden Block + 1 Exquisite Anomarod
    { { 186, 260, 6828 }, { 5, 5, 10 }, 6830, 1, 0, 0 }, // Exquisite Trowel <- 5 Steel Block + 5 Golden Block + 10 Anomalizing Pristine Trowel
    { { 186, 260, 6830 }, { 5, 5, 1 }, 6828, 10, 0, 0 }, // Anomalizing Pristine Trowel <- 5 Steel Block + 5 Golden Block + 1 Exquisite Trowel
    { { 186, 260, 6834 }, { 5, 5, 10 }, 6836, 1, 0, 0 }, // Exquisite Cultivator <- 5 Steel Block + 5 Golden Block + 10 Anomalizing Pristine Cultivator
    { { 186, 260, 6836 }, { 5, 5, 1 }, 6834, 10, 0, 0 }, // Anomalizing Pristine Cultivator <- 5 Steel Block + 5 Golden Block + 1 Exquisite Cultivator
    { { 186, 260, 6940 }, { 5, 10, 10 }, 6942, 1, 0, 0 }, // Exquisite Scanner <- 5 Steel Block + 10 Golden Block + 10 Anomalizing Pristine Scanner
    { { 186, 260, 6942 }, { 5, 10, 1 }, 6940, 10, 0, 0 }, // Anomalizing Pristine Scanner <- 5 Steel Block + 10 Golden Block + 1 Exquisite Scanner
    { { 186, 260, 7308 }, { 5, 10, 10 }, 7310, 1, 0, 0 }, // Exquisite Rolling Pin <- 5 Steel Block + 10 Golden Block + 10 Anomalizing Pristine Rolling Pin
    { { 186, 260, 7310 }, { 5, 10, 1 }, 7308, 10, 0, 0 }, // Anomalizing Pristine Rolling Pin <- 5 Steel Block + 10 Golden Block + 1 Exquisite Rolling Pin
    { { 186, 888, 894 }, { 7, 20, 2 }, 6242, 1, 0, 0 }, // Anomalizing Reliable Scythe <- 7 Steel Block + 20 Red Wood Wall + 2 Pitchfork
    { { 186, 888, 904 }, { 7, 20, 2 }, 6938, 1, 0, 0 }, // Anomalizing Reliable Scanner <- 7 Steel Block + 20 Red Wood Wall + 2 Ze Goggles
    { { 186, 888, 1708 }, { 7, 20, 2 }, 6826, 1, 0, 0 }, // Anomalizing Reliable Trowel <- 7 Steel Block + 20 Red Wood Wall + 2 Explorer's Shovel
    { { 186, 888, 3932 }, { 7, 20, 2 }, 6236, 1, 0, 0 }, // Anomalizing Reliable Hammer <- 7 Steel Block + 20 Red Wood Wall + 2 Rock Hammer
    { { 186, 888, 3934 }, { 7, 20, 2 }, 6832, 1, 0, 0 }, // Anomalizing Reliable Cultivator <- 7 Steel Block + 20 Red Wood Wall + 2 Rock Chisel
    { { 186, 888, 1260 }, { 20, 40, 2 }, 6248, 1, 0, 0 }, // Anomalizing Reliable Bone Saw <- 20 Steel Block + 40 Red Wood Wall + 2 Surgical Scalpel
    { { 186, 888, 2912 }, { 20, 40, 2 }, 6254, 1, 0, 0 }, // Reliable Anomarod <- 20 Steel Block + 40 Red Wood Wall + 2 Fishing Rod
    { { 186, 6250, 6978 }, { 100, 2, 20 }, 6930, 1, 0, 0 }, // Anomalizing Elegant Bone Saw <- 100 Steel Block + 2 Anomalizing Pristine Bone Saw + 20 Operating Theater Lamp
    { { 186, 6828, 6972 }, { 100, 2, 20 }, 6934, 1, 0, 0 }, // Anomalizing Elegant Trowel <- 100 Steel Block + 2 Anomalizing Pristine Trowel + 20 Toffee Block
    { { 186, 6834, 6960 }, { 100, 2, 2 }, 6936, 1, 0, 0 }, // Anomalizing Elegant Cultivator <- 100 Steel Block + 2 Anomalizing Pristine Cultivator + 2 Carrot Block
    { { 186, 6940, 6976 }, { 100, 2, 2 }, 6944, 1, 0, 0 }, // Anomalizing Elegant Scanner <- 100 Steel Block + 2 Anomalizing Pristine Scanner + 2 Electrical Power Cube
    { { 186, 1800, 9314 }, { 200, 1, 1 }, 9316, 1, 0, 0 }, // Beefy Biceps <- 200 Steel Block + 1 Muscle Suit + 1 Charmer Smile
    { { 186, 12058, 12322 }, { 200, 10, 200 }, 12148, 1, 0, 0 }, // Vehicle Replicator <- 200 Steel Block + 10 Protostar Captain's Seat + 200 U.S.S. Protostar Bulkhead
    { { 196, 954, 956 }, { 6, 2, 2 }, 958, 1, 0, 0 }, // Blueberry Muffin <- 6 Blueberry + 2 Sugar Cane + 2 Dough
    { { 196, 1052, 5384 }, { 20, 1, 1 }, 5388, 1, 1, 1 }, // Blueberry Jelly Block <- 20 Blueberry + 1 Transmog Crystal + 1 Cherry Jelly Block
    { { 218, 3062, 11286 }, { 50, 200, 5 }, 11252, 1, 0, 0 }, // Firewood Cradle <- 50 Wooden Chair + 200 Pocket Lighter + 5 Unity Mooncake
    { { 228, 8740, 8756 }, { 1, 1, 1 }, 8676, 1, 0, 0 }, // Bountiful Bamboo Platform <- 1 Grow Spray Fertilizer + 1 Bountiful Flowering Lattice Root Cutting + 1 Bountiful Bamboo Background Root Cutting
    { { 228, 8740, 8756 }, { 1, 1, 1 }, 8677, 1, 0, 0 }, // Bountiful Bamboo Platform Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Flowering Lattice Root Cutting + 1 Bountiful Bamboo Background Root Cutting
    { { 228, 8740, 8764 }, { 1, 1, 1 }, 8628, 1, 0, 0 }, // Bountiful Climbing Hydrangea Lattice <- 1 Grow Spray Fertilizer + 1 Bountiful Flowering Lattice Root Cutting + 1 Bountiful White Doll's Eyes Root Cutting
    { { 228, 8740, 8764 }, { 1, 1, 1 }, 8629, 1, 0, 0 }, // Bountiful Climbing Hydrangea Lattice Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Flowering Lattice Root Cutting + 1 Bountiful White Doll's Eyes Root Cutting
    { { 228, 8742, 8750 }, { 1, 1, 1 }, 8658, 1, 0, 0 }, // Bountiful Jungle Temple Door <- 1 Grow Spray Fertilizer + 1 Bountiful Climbing Hydrangea Lattice Root Cutting + 1 Bountiful Jungle Temple Background Root Cutting
    { { 228, 8742, 8750 }, { 1, 1, 1 }, 8659, 1, 0, 0 }, // Bountiful Jungle Temple Door Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Climbing Hydrangea Lattice Root Cutting + 1 Bountiful Jungle Temple Background Root Cutting
    { { 228, 8742, 8758 }, { 1, 1, 1 }, 8634, 1, 0, 0 }, // Bountiful Flowering Garland <- 1 Grow Spray Fertilizer + 1 Bountiful Climbing Hydrangea Lattice Root Cutting + 1 Bountiful Bamboo Platform Root Cutting
    { { 228, 8742, 8758 }, { 1, 1, 1 }, 8635, 1, 0, 0 }, // Bountiful Flowering Garland Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Climbing Hydrangea Lattice Root Cutting + 1 Bountiful Bamboo Platform Root Cutting
    { { 228, 8744, 8760 }, { 1, 1, 1 }, 8640, 1, 0, 0 }, // Bountiful Lattice Fence <- 1 Grow Spray Fertilizer + 1 Bountiful Flowering Garland Root Cutting + 1 Bountiful Bamboo Ladder Root Cutting
    { { 228, 8744, 8760 }, { 1, 1, 1 }, 8641, 1, 0, 0 }, // Bountiful Lattice Fence Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Flowering Garland Root Cutting + 1 Bountiful Bamboo Ladder Root Cutting
    { { 228, 8744, 8768 }, { 1, 1, 1 }, 8712, 1, 0, 0 }, // Bountiful Growtopian-Eating Looming Plant <- 1 Grow Spray Fertilizer + 1 Bountiful Flowering Garland Root Cutting + 1 Bountiful Corpse Flower Root Cutting
    { { 228, 8744, 8768 }, { 1, 1, 1 }, 8713, 1, 0, 0 }, // Bountiful Growtopian-Eating Looming Plant Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Flowering Garland Root Cutting + 1 Bountiful Corpse Flower Root Cutting
    { { 228, 8748, 8756 }, { 1, 1, 1 }, 8652, 1, 0, 0 }, // Bountiful Jungle Temple Background <- 1 Grow Spray Fertilizer + 1 Bountiful Jungle Temple Root Cutting + 1 Bountiful Bamboo Background Root Cutting
    { { 228, 8748, 8756 }, { 1, 1, 1 }, 8653, 1, 0, 0 }, // Bountiful Jungle Temple Background Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Jungle Temple Root Cutting + 1 Bountiful Bamboo Background Root Cutting
    { { 228, 8748, 8764 }, { 1, 1, 1 }, 8700, 1, 0, 0 }, // Bountiful Monkshood <- 1 Grow Spray Fertilizer + 1 Bountiful Jungle Temple Root Cutting + 1 Bountiful White Doll's Eyes Root Cutting
    { { 228, 8748, 8764 }, { 1, 1, 1 }, 8701, 1, 0, 0 }, // Bountiful Monkshood Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Jungle Temple Root Cutting + 1 Bountiful White Doll's Eyes Root Cutting
    { { 228, 8750, 8758 }, { 1, 1, 1 }, 8682, 1, 0, 0 }, // Bountiful Bamboo Ladder <- 1 Grow Spray Fertilizer + 1 Bountiful Jungle Temple Background Root Cutting + 1 Bountiful Bamboo Platform Root Cutting
    { { 228, 8750, 8758 }, { 1, 1, 1 }, 8683, 1, 0, 0 }, // Bountiful Bamboo Ladder Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Jungle Temple Background Root Cutting + 1 Bountiful Bamboo Platform Root Cutting
    { { 228, 8752, 8766 }, { 1, 1, 1 }, 8664, 1, 0, 0 }, // Bountiful Jungle Temple Pillar <- 1 Grow Spray Fertilizer + 1 Bountiful Jungle Temple Door Root Cutting + 1 Bountiful Monkshood Root Cutting
    { { 228, 8752, 8766 }, { 1, 1, 1 }, 8665, 1, 0, 0 }, // Bountiful Jungle Temple Pillar Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Jungle Temple Door Root Cutting + 1 Bountiful Monkshood Root Cutting
    { { 228, 8756, 8760 }, { 1, 1, 1 }, 8688, 1, 0, 0 }, // Bountiful Bamboo Spikes <- 1 Grow Spray Fertilizer + 1 Bountiful Bamboo Background Root Cutting + 1 Bountiful Bamboo Ladder Root Cutting
    { { 228, 8756, 8760 }, { 1, 1, 1 }, 8689, 1, 0, 0 }, // Bountiful Bamboo Spikes Seed <- 1 Grow Spray Fertilizer + 1 Bountiful Bamboo Background Root Cutting + 1 Bountiful Bamboo Ladder Root Cutting
    { { 228, 8764, 8766 }, { 1, 1, 1 }, 8706, 1, 0, 0 }, // Bountiful Corpse Flower <- 1 Grow Spray Fertilizer + 1 Bountiful White Doll's Eyes Root Cutting + 1 Bountiful Monkshood Root Cutting
    { { 228, 8764, 8766 }, { 1, 1, 1 }, 8707, 1, 0, 0 }, // Bountiful Corpse Flower Seed <- 1 Grow Spray Fertilizer + 1 Bountiful White Doll's Eyes Root Cutting + 1 Bountiful Monkshood Root Cutting
    { { 242, 740, 1906 }, { 1, 5, 1 }, 13802, 1, 0, 0 }, // World Lock Neon Sign <- 1 World Lock + 5 Neon Lights + 1 Carnival Sign
    { { 242, 902, 5668 }, { 1, 20, 1 }, 5792, 1, 0, 0 }, // ShockBot - Level 2 <- 1 World Lock + 20 Shockinator + 1 ShockBot - Level 1
    { { 242, 902, 5792 }, { 1, 20, 1 }, 5794, 1, 0, 0 }, // ShockBot - Level 3 <- 1 World Lock + 20 Shockinator + 1 ShockBot - Level 2
    { { 242, 286, 6146 }, { 2, 100, 1 }, 6148, 1, 0, 0 }, // SearBot - Level 2 <- 2 World Lock + 100 Fireplace + 1 SearBot - Level 1
    { { 242, 594, 5708 }, { 2, 20, 1 }, 5780, 1, 0, 0 }, // ShooterBot - Level 2 <- 2 World Lock + 20 Elvish Longbow + 1 ShooterBot - Level 1
    { { 242, 902, 5794 }, { 2, 20, 1 }, 5796, 1, 0, 0 }, // ShockBot - Level 4 <- 2 World Lock + 20 Shockinator + 1 ShockBot - Level 3
    { { 242, 5024, 5710 }, { 2, 100, 1 }, 5786, 1, 0, 0 }, // FlameBot - Level 2 <- 2 World Lock + 100 Fire Essence + 1 FlameBot - Level 1
    { { 242, 286, 6148 }, { 4, 100, 1 }, 6150, 1, 0, 0 }, // SearBot - Level 3 <- 4 World Lock + 100 Fireplace + 1 SearBot - Level 2
    { { 242, 594, 5780 }, { 4, 20, 1 }, 5782, 1, 0, 0 }, // ShooterBot - Level 3 <- 4 World Lock + 20 Elvish Longbow + 1 ShooterBot - Level 2
    { { 242, 5024, 5786 }, { 4, 100, 1 }, 5788, 1, 0, 0 }, // FlameBot - Level 3 <- 4 World Lock + 100 Fire Essence + 1 FlameBot - Level 2
    { { 242, 286, 6150 }, { 8, 100, 1 }, 6152, 1, 0, 0 }, // SearBot - Level 4 <- 8 World Lock + 100 Fireplace + 1 SearBot - Level 3
    { { 242, 594, 5782 }, { 8, 20, 1 }, 5784, 1, 0, 0 }, // ShooterBot - Level 4 <- 8 World Lock + 20 Elvish Longbow + 1 ShooterBot - Level 3
    { { 242, 5024, 5788 }, { 8, 100, 1 }, 5790, 1, 0, 0 }, // FlameBot - Level 4 <- 8 World Lock + 100 Fire Essence + 1 FlameBot - Level 3
    { { 254, 1052, 1796 }, { 20, 1, 1 }, 2950, 1, 0, 0 }, // Robotic Lock <- 20 Robot Wants Dubstep + 1 Transmog Crystal + 1 Diamond Lock
    { { 260, 460, 9308 }, { 1, 1, 5 }, 9328, 1, 0, 0 }, // Lovely Dinner Light <- 1 Golden Block + 1 Table Lamp + 5 Lovewillow's Lace
    { { 260, 1052, 1178 }, { 20, 1, 1 }, 1978, 1, 0, 0 }, // Avenie Golden Horse <- 20 Golden Block + 1 Transmog Crystal + 1 Skeletal Horsie
    { { 260, 2708, 3818 }, { 100, 2, 1 }, 11196, 1, 0, 0 }, // Posh Portrait <- 100 Golden Block + 2 Jade Block + 1 Portrait
    { { 260, 6238, 6960 }, { 100, 2, 2 }, 6926, 1, 0, 0 }, // Anomalizing Elegant Hammer <- 100 Golden Block + 2 Anomalizing Pristine Hammer + 2 Carrot Block
    { { 260, 6244, 6962 }, { 100, 2, 2 }, 6928, 1, 0, 0 }, // Anomalizing Elegant Scythe <- 100 Golden Block + 2 Anomalizing Pristine Scythe + 2 Bloccoli Mini-Tree
    { { 260, 6256, 6994 }, { 100, 2, 10 }, 6932, 1, 0, 0 }, // Elegant Anomarod <- 100 Golden Block + 2 Pristine Anomarod + 10 Naval Mine
    { { 260, 7012, 7308 }, { 100, 10, 2 }, 7312, 1, 0, 0 }, // Anomalizing Elegant Rolling Pin <- 100 Golden Block + 10 Encapsulated Galaxy + 2 Anomalizing Pristine Rolling Pin
    { { 262, 1052, 2950 }, { 20, 1, 1 }, 1796, 1, 0, 0 }, // Diamond Lock <- 20 Crystal Block + 1 Transmog Crystal + 1 Robotic Lock
    { { 282, 592, 1052 }, { 20, 1, 1 }, 1018, 1, 0, 0 }, // Tiny Appaloosa <- 20 Polka Dot Block + 1 Tiny Horsie + 1 Transmog Crystal
    { { 282, 6964, 11696 }, { 50, 1, 50 }, 11688, 1, 0, 0 }, // Strawbeanie <- 50 Polka Dot Block + 1 Strawberry Block + 50 Cotton Candy Clouds
    { { 284, 868, 4526 }, { 10, 1, 1 }, 11642, 1, 0, 0 }, // Bamboo Boba Block <- 10 Checker Wallpaper + 1 Milk + 1 Bamboo
    { { 324, 2734, 8520 }, { 5, 5, 1 }, 11002, 1, 0, 0 }, // Super Pineapple Time Warp Device <- 5 High Tech Block + 5 Pineapple + 1 Dangerous Pineapple
    { { 334, 1052, 3494 }, { 20, 1, 1 }, 3528, 1, 0, 0 }, // Painting Easel <- 20 Art Wall + 1 Transmog Crystal + 1 Paintbrush
    { { 336, 540, 5352 }, { 50, 5, 25 }, 11744, 5, 0, 0 }, // Ye Olde Tavern Roof <- 50 Stone Wall + 5 Green Beer + 25 Gingerbread Roof
    { { 338, 442, 3542 }, { 5, 1, 1 }, 13038, 1, 0, 0 }, // Buddy Balloons <- 5 Das Red Balloon + 1 Sand + 1 Hero Portrait - Buddy
    { { 340, 5030, 5058 }, { 200, 5, 4 }, 5074, 1, 0, 0 }, // Crystallized Brilliance <- 200 Chandelier + 5 Wind Essence + 4 Typhoon Gate
    { { 342, 954, 956 }, { 1, 4, 4 }, 1036, 1, 0, 0 }, // Layer Cake Dress <- 1 Lovely Pink Dress + 4 Sugar Cane + 4 Dough
    { { 362, 386, 1458 }, { 1, 200, 1 }, 1460, 1, 0, 0 }, // Golden Angel Wings <- 1 Angel Wings + 200 Candy Heart + 1 Golden Heart Crystal
    { { 364, 386, 1458 }, { 1, 200, 1 }, 1462, 1, 0, 0 }, // Golden Diaper <- 1 Diaper + 200 Candy Heart + 1 Golden Heart Crystal
    { { 366, 386, 1458 }, { 1, 200, 1 }, 1464, 1, 0, 0 }, // Golden Heartbow <- 1 Heartbow + 200 Candy Heart + 1 Golden Heart Crystal
    { { 382, 1052, 1254 }, { 20, 1, 1 }, 1252, 1, 0, 0 }, // Magnifying Glass <- 20 Time-Space Rupture + 1 Transmog Crystal + 1 Retro Magnifying Glass
    { { 386, 1052, 10640 }, { 10, 1, 1 }, 11702, 1, 0, 0 }, // Heart Antennae Hat <- 10 Candy Heart + 1 Transmog Crystal + 1 Heart Antennae Headband
    { { 386, 1052, 11702 }, { 10, 1, 1 }, 10640, 1, 0, 0 }, // Heart Antennae Headband <- 10 Candy Heart + 1 Transmog Crystal + 1 Heart Antennae Hat
    { { 386, 5662, 11696 }, { 10, 10, 1 }, 11694, 5, 0, 0 }, // Tunnel of Love <- 10 Candy Heart + 10 Valentine's Dust + 1 Cotton Candy Clouds
    { { 386, 390, 7386 }, { 200, 50, 1 }, 10648, 1, 0, 0 }, // Pink Teddy Suit <- 200 Candy Heart + 50 Heartstone Block + 1 Ultra Winter Freezer Teddy Suit
    { { 386, 390, 7388 }, { 200, 50, 1 }, 10650, 1, 0, 0 }, // Pink Teddy Mask <- 200 Candy Heart + 50 Heartstone Block + 1 Winter Freezer Teddy Mask
    { { 386, 496, 1458 }, { 200, 1, 1 }, 1822, 1, 0, 0 }, // Golden Air Robinsons <- 200 Candy Heart + 1 Air Robinsons + 1 Golden Heart Crystal
    { { 386, 1458, 1470 }, { 200, 1, 1 }, 1466, 1, 0, 0 }, // Golden Diamond Necklace <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Ruby Necklace
    { { 386, 1458, 2384 }, { 200, 1, 1 }, 2394, 1, 0, 0 }, // Golden Love Bug <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Love Bug
    { { 386, 1458, 2388 }, { 200, 1, 1 }, 2386, 1, 0, 0 }, // Heavenly Scythe <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Heartbreaker Hammer
    { { 386, 1458, 2390 }, { 200, 1, 1 }, 2392, 1, 0, 0 }, // Teeny Golden Wings <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Teeny Angel Wings
    { { 386, 1458, 4412 }, { 200, 1, 1 }, 4414, 1, 0, 0 }, // Golden Pegasus <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Pegasus
    { { 386, 1458, 4416 }, { 200, 1, 1 }, 4420, 1, 0, 0 }, // Golden Heart Glasses <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Heart Glasses
    { { 386, 1458, 5644 }, { 200, 1, 1 }, 5646, 1, 0, 0 }, // Golden Heart Shirt <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Heart Shirt
    { { 386, 1458, 5648 }, { 200, 1, 1 }, 5650, 1, 0, 0 }, // Golden Talaria <- 200 Candy Heart + 1 Golden Heart Crystal + 1 USMom's Talaria
    { { 386, 1458, 7826 }, { 200, 1, 1 }, 7828, 1, 0, 0 }, // Golden Heartstaff <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Heartstaff
    { { 386, 1458, 7830 }, { 200, 1, 1 }, 7832, 1, 0, 0 }, // Golden Heartsword <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Heartsword
    { { 386, 1458, 8486 }, { 200, 1, 1 }, 10644, 1, 0, 0 }, // Golden Heart Aura <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Loving Halo
    { { 386, 1458, 9320 }, { 200, 1, 1 }, 9322, 1, 0, 0 }, // Golden Sunset Cape <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Cloud Nine Cape
    { { 386, 1458, 9324 }, { 200, 1, 1 }, 9326, 1, 0, 0 }, // Golden Heartthrob Helm <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Heartthrob Helm
    { { 386, 1458, 10632 }, { 200, 1, 1 }, 10634, 1, 0, 0 }, // Golden Silk Scarf <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Silk Scarf
    { { 386, 1458, 11664 }, { 200, 1, 1 }, 11666, 1, 0, 0 }, // Golden Heartbreak Wings <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Heartbreak Wings
    { { 386, 1458, 13114 }, { 200, 1, 1 }, 13136, 1, 0, 0 }, // Golden Stained Glass Scepter <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Stained Glass Scepter
    { { 386, 1458, 14232 }, { 200, 1, 1 }, 14234, 1, 0, 0 }, // Golden Mobile Suit Wings <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Mobile Suit Wings
    { { 386, 1458, 15198 }, { 200, 1, 1 }, 15190, 1, 0, 0 }, // Golden Sparkling Mallet <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Sparkling Mallet
    { { 386, 1458, 15944 }, { 200, 1, 1 }, 15946, 1, 0, 0 }, // Golden Ribbon Wings <- 200 Candy Heart + 1 Golden Heart Crystal + 1 Ribbon Wings
    { { 428, 1052, 3804 }, { 20, 1, 1 }, 3806, 1, 0, 0 }, // Challenge Start Flag <- 20 Race Start Flag + 1 Transmog Crystal + 1 Challenge Timer
    { { 430, 1052, 3804 }, { 20, 1, 1 }, 3808, 1, 0, 0 }, // Challenge End Flag <- 20 Race End Flag + 1 Transmog Crystal + 1 Challenge Timer
    { { 432, 1052, 1758 }, { 20, 1, 1 }, 1740, 1, 0, 0 }, // StarBoard <- 20 Blue Star Wallpaper + 1 Transmog Crystal + 1 Growboard
    { { 440, 898, 1356 }, { 200, 1, 200 }, 10504, 1, 0, 0 }, // Zamgrowni <- 200 Ice + 1 Dear John Tractor + 200 Snowy Rocks
    { { 440, 3184, 5420 }, { 200, 100, 1 }, 9174, 1, 0, 0 }, // Armored WinterBot - Feet <- 200 Ice + 100 Shield Fragment + 1 Snowshoes
    { { 442, 834, 836 }, { 10, 100, 5 }, 11038, 1, 0, 0 }, // Summer Artifact Chest <- 10 Sand + 100 Fireworks + 5 Summer Surprise
    { { 444, 842, 1368 }, { 1, 1, 10 }, 11512, 1, 0, 0 }, // Dancing Snow Globe <- 1 Fishbowl + 1 Hula Bobblehead + 10 Snowball
    { { 450, 1052, 1140 }, { 1, 1, 20 }, 1148, 1, 0, 0 }, // Astronaut Helmet <- 1 Space Helmet + 1 Transmog Crystal + 20 Astronaut Pack
    { { 452, 7624, 7780 }, { 10, 200, 1 }, 7728, 1, 0, 0 }, // Dragon Knight's Chestplate <- 10 Plate Mail + 200 Rune Stone + 1 Dragon Soul
    { { 460, 7624, 7702 }, { 1, 20, 10 }, 7742, 1, 0, 0 }, // Dragon Lamp <- 1 Table Lamp + 20 Rune Stone + 10 Dragon Glass
    { { 496, 2130, 4964 }, { 5, 2, 5 }, 8830, 1, 0, 0 }, // Black Shoes <- 5 Air Robinsons + 2 Heroic Boots - Black + 5 Black Espadrille
    { { 500, 502, 10760 }, { 10, 10, 50 }, 10740, 1, 0, 0 }, // Sheep Onesie <- 10 Pastel Pants + 10 Pastel Suit + 50 Easter Egg - Wooly
    { { 504, 506, 10760 }, { 10, 10, 50 }, 10738, 1, 0, 0 }, // Sheep Hood <- 10 Bunny Mask + 10 Bunny Ears + 50 Easter Egg - Wooly
    { { 506, 2550, 11806 }, { 1, 1, 1 }, 13378, 1, 0, 0 }, // Bunny Onesie <- 1 Bunny Ears + 1 Easter Egg - Wavey + 1 Salmon Suit
    { { 506, 868, 8064 }, { 5, 10, 1 }, 11804, 1, 0, 0 }, // Bunny Boba Block <- 5 Bunny Ears + 10 Milk + 1 Easter Egg - Growtopia
    { { 506, 5742, 13100 }, { 5, 20, 6 }, 13080, 1, 0, 0 }, // Zodiac Rabbit Ears <- 5 Bunny Ears + 20 Paper Dividing Wall + 6 Jade Pillar
    { { 510, 2856, 7808 }, { 200, 50, 150 }, 9742, 1, 0, 0 }, // Flamingo Wings <- 200 Pastel Pink Block + 50 Sun Block + 150 Heartcastle Stone
    { { 512, 10762, 13340 }, { 200, 1, 25 }, 13366, 1, 0, 0 }, // Carrot Lance <- 200 Pastel Orange Block + 1 Easter Egg - Golden + 25 Cliffs of Moher
    { { 528, 540, 2964 }, { 1, 10, 5 }, 10682, 1, 0, 0 }, // Green Fountain <- 1 Lucky Clover + 10 Green Beer + 5 Fountain
    { { 528, 532, 534 }, { 5, 1, 1 }, 10750, 1, 0, 0 }, // Golden Leprechaun Hat <- 5 Lucky Clover + 1 Leprechaun Hat + 1 Green Pants
    { { 528, 536, 538 }, { 5, 1, 1 }, 10752, 1, 0, 0 }, // Golden Leprechaun Suit <- 5 Lucky Clover + 1 Leprechaun Suit + 1 Leprechaun Shoes
    { { 528, 3422, 3424 }, { 10, 1, 2 }, 3418, 1, 0, 0 }, // Serpent Staff <- 10 Lucky Clover + 1 Cobra Statuette + 2 Yellow Diamond
    { { 528, 2410, 9182 }, { 15, 10, 1 }, 9422, 1, 0, 0 }, // Shamrock Wings <- 15 Lucky Clover + 10 Emerald Shard + 1 Frosty Wings
    { { 528, 538, 7634 }, { 20, 100, 1 }, 11714, 1, 0, 0 }, // Shamrock Shields <- 20 Lucky Clover + 100 Leprechaun Shoes + 1 Round Shield
    { { 600, 1360, 3722 }, { 1, 20, 1 }, 14102, 1, 0, 0 }, // Ghost of WinterFest Present Robe <- 1 Wizard's Robe + 20 Winter Gift + 1 Ghost-In-A-Jar
    { { 602, 740, 4402 }, { 10, 100, 1 }, 13764, 1, 0, 0 }, // Kitty Headphones <- 10 GrowBeats Headphones + 100 Neon Lights + 1 Pink Cat As A Hat
    { { 602, 740, 4404 }, { 10, 100, 1 }, 13764, 1, 0, 0 }, // Kitty Headphones <- 10 GrowBeats Headphones + 100 Neon Lights + 1 Blue Cat As A Hat
    { { 602, 740, 4406 }, { 10, 100, 1 }, 13764, 1, 0, 0 }, // Kitty Headphones <- 10 GrowBeats Headphones + 100 Neon Lights + 1 Grey Cat As A Hat
    { { 602, 740, 4408 }, { 10, 100, 1 }, 13764, 1, 0, 0 }, // Kitty Headphones <- 10 GrowBeats Headphones + 100 Neon Lights + 1 Orange Cat As A Hat
    { { 664, 712, 956 }, { 1, 1, 4 }, 960, 1, 0, 0 }, // Habanero Cheese Bread <- 1 Swiss Cheese Block + 1 Habanero Pepper + 4 Dough
    { { 664, 866, 950 }, { 1, 1, 2 }, 968, 1, 0, 0 }, // Cheeseburger <- 1 Swiss Cheese Block + 1 Cow + 2 Bread
    { { 664, 880, 3468 }, { 1, 2, 3 }, 3600, 1, 0, 0 }, // Fish Taco <- 1 Swiss Cheese Block + 2 Wheat + 3 Fish Chunk
    { { 664, 956, 962 }, { 1, 3, 1 }, 964, 1, 0, 0 }, // Pizza <- 1 Swiss Cheese Block + 3 Dough + 1 Tomato
    { { 676, 954, 956 }, { 2, 2, 3 }, 966, 1, 0, 0 }, // Apple Pie <- 2 Apple + 2 Sugar Cane + 3 Dough
    { { 676, 1052, 5386 }, { 25, 1, 4 }, 7440, 2, 1, 1 }, // White Grape Jelly Block <- 25 Apple + 1 Transmog Crystal + 4 Lime Jelly Block
    { { 688, 1052, 1978 }, { 20, 1, 1 }, 1178, 1, 0, 0 }, // Skeletal Horsie <- 20 Skeleton + 1 Transmog Crystal + 1 Avenie Golden Horse
    { { 710, 1578, 1586 }, { 1, 200, 1 }, 4662, 1, 0, 0 }, // Riding Fiesta Burrito <- 1 Fiesta Sombrero + 200 Party Cactus + 1 Pet Burrito
    { { 710, 1578, 6038 }, { 1, 200, 1 }, 6040, 1, 0, 0 }, // Riding Fiesta Axolotl <- 1 Fiesta Sombrero + 200 Party Cactus + 1 Riding Axolotl
    { { 728, 4394, 6180 }, { 1, 1, 1 }, 11776, 2, 0, 0 }, // Bouncy Castle Block <- 1 Clouds + 1 Green & Yellow Awning + 1 Castle Stone
    { { 728, 1056, 10140 }, { 100, 5, 1 }, 10148, 1, 0, 0 }, // Harvest Shawl <- 100 Clouds + 5 Songpyeon + 1 Balance Mooncake Hat
    { { 740, 2206, 14686 }, { 100, 10, 10 }, 15130, 1, 0, 0 }, // Glow Sticks <- 100 Neon Lights + 10 Radioactive Chemical + 10 Hospital Sign
    { { 786, 4174, 4192 }, { 1, 1, 10 }, 5242, 1, 0, 0 }, // Death Metal Radio <- 1 Military Radio + 1 Death Metal Block + 10 Sheet Music: Spooky
    { { 788, 7624, 7780 }, { 10, 200, 1 }, 7732, 1, 0, 0 }, // Dragon Knight's Sabatons <- 10 Zombie-Stompin' Boots + 200 Rune Stone + 1 Dragon Soul
    { { 816, 1052, 1180 }, { 20, 1, 1 }, 1760, 1, 0, 0 }, // Spiritfire Mask <- 20 Flaming Skull Mask + 1 Transmog Crystal + 1 Spiritual Resonator
    { { 822, 880, 3472 }, { 1, 2, 2 }, 4410, 1, 0, 0 }, // Gruel <- 1 Water Bucket + 2 Wheat + 2 Rice
    { { 822, 830, 848 }, { 5, 1, 5 }, 13622, 3, 0, 0 }, // Bouncy Wall <- 5 Water Bucket + 1 Beach Blast + 5 Beach Umbrella
    { { 822, 830, 6324 }, { 5, 1, 5 }, 13624, 3, 0, 0 }, // Bouncy Turret <- 5 Water Bucket + 1 Beach Blast + 5 Deck Chair
    { { 822, 4574, 8400 }, { 10, 3, 1 }, 8408, 1, 0, 0 }, // Festering Fish Guts Taco <- 10 Water Bucket + 3 Disgusting Mess + 1 Festering Urchin & Poop Pie
    { { 822, 4574, 8402 }, { 10, 3, 1 }, 8414, 1, 0, 0 }, // Blood Filled Crepes <- 10 Water Bucket + 3 Disgusting Mess + 1 Putrid Gas Filled Blood Maggot Crepes
    { { 822, 4574, 8404 }, { 10, 3, 1 }, 8410, 1, 0, 0 }, // Alien Brains Strudel <- 10 Water Bucket + 3 Disgusting Mess + 1 Alien Bloodied Brains Strudel
    { { 822, 4574, 8406 }, { 10, 3, 1 }, 8412, 1, 0, 0 }, // Maggot-Slathered Fish & Sticks <- 10 Water Bucket + 3 Disgusting Mess + 1 Rotting Fish Guts Club Sandwich
    { { 822, 874, 10762 }, { 50, 50, 1 }, 11786, 1, 0, 0 }, // Soft-boiled Scepter <- 50 Water Bucket + 50 Egg + 1 Easter Egg - Golden
    { { 826, 9656, 10318 }, { 1, 1, 1 }, 11216, 1, 0, 0 }, // Indonesian Headdress <- 1 Emerald Block + 1 Pineapple Coronet + 1 Turkey Feather
    { { 826, 1706, 3426 }, { 2, 10, 2 }, 9432, 1, 0, 0 }, // King Cobra Chair <- 2 Emerald Block + 10 Lazy Cobra + 2 Potato Couch
    { { 826, 1052, 2866 }, { 20, 1, 1 }, 2910, 1, 0, 0 }, // Emerald Staff <- 20 Emerald Block + 1 Transmog Crystal + 1 Wizard's Staff
    { { 846, 874, 3472 }, { 1, 3, 10 }, 3816, 1, 0, 0 }, // Tamago Sushi <- 1 Seaweed + 3 Egg + 10 Rice
    { { 846, 3468, 3472 }, { 1, 3, 10 }, 3474, 1, 0, 0 }, // Maki Roll <- 1 Seaweed + 3 Fish Chunk + 10 Rice
    { { 868, 874, 956 }, { 1, 1, 4 }, 950, 1, 0, 0 }, // Bread <- 1 Milk + 1 Egg + 4 Dough
    { { 874, 880, 954 }, { 1, 4, 1 }, 956, 1, 0, 0 }, // Dough <- 1 Egg + 4 Wheat + 1 Sugar Cane
    { { 874, 2554, 4558 }, { 6, 1, 10 }, 13368, 1, 0, 0 }, // Wholly Egg Grenades <- 6 Egg + 1 Easter Egg - Rainbow + 10 Cardboard Egg
    { { 874, 3408, 8064 }, { 10, 1, 5 }, 11802, 1, 0, 0 }, // Easter Egg Arch <- 10 Egg + 1 Pink Marble Arch + 5 Easter Egg - Growtopia
    { { 880, 3428, 3468 }, { 3, 1, 2 }, 3546, 1, 0, 0 }, // Fish And Chips <- 3 Wheat + 1 Potato + 2 Fish Chunk
    { { 898, 4538, 5018 }, { 2, 1, 1 }, 5022, 1, 0, 0 }, // Chicken Plow <- 2 Dear John Tractor + 1 Bridle Design + 1 Riding Chicken
    { { 900, 1052, 1368 }, { 1, 1, 20 }, 1378, 1, 0, 0 }, // Ice Dragon Hand <- 1 Dragon Hand + 1 Transmog Crystal + 20 Snowball
    { { 900, 3422, 6332 }, { 2, 1, 1 }, 6334, 1, 0, 0 }, // Danieldd's Chimera Wings <- 2 Dragon Hand + 1 Cobra Statuette + 1 Flaming Feathers
    { { 910, 4336, 4338 }, { 1, 1, 200 }, 4332, 1, 0, 0 }, // Living Dead Remote <- 1 Reanimator Remote + 1 Spare Body + 200 Limb Connector
    { { 914, 916, 924 }, { 1, 5, 2 }, 770, 1, 0, 0 }, // Combover <- 1 Chemical G + 5 Chemical R + 2 Chemical Y
    { { 914, 920, 924 }, { 5, 2, 4 }, 926, 5, 0, 0 }, // Steel Table <- 5 Chemical G + 2 Chemical B + 4 Chemical Y
    { { 914, 918, 924 }, { 6, 4, 3 }, 1114, 1, 0, 0 }, // Dragon Tail <- 6 Chemical G + 4 Chemical P + 3 Chemical Y
    { { 914, 916, 918 }, { 10, 5, 1 }, 902, 3, 0, 0 }, // Shockinator <- 10 Chemical G + 5 Chemical R + 1 Chemical P
    { { 914, 920, 922 }, { 10, 2, 1 }, 1746, 5, 0, 0 }, // Fuel Pack <- 10 Chemical G + 2 Chemical B + 1 Mysterious Chemical
    { { 914, 922, 4444 }, { 10, 10, 10 }, 4582, 1, 0, 0 }, // Food Grinder <- 10 Chemical G + 10 Mysterious Chemical + 10 Synthetic Chemical
    { { 914, 918, 920 }, { 15, 2, 4 }, 978, 4, 0, 0 }, // Slime <- 15 Chemical G + 2 Chemical P + 4 Chemical B
    { { 914, 916, 922 }, { 20, 10, 1 }, 1162, 1, 0, 0 }, // Forcefield <- 20 Chemical G + 10 Chemical R + 1 Mysterious Chemical
    { { 914, 918, 922 }, { 20, 15, 10 }, 1542, 1, 0, 0 }, // Battle Trout <- 20 Chemical G + 15 Chemical P + 10 Mysterious Chemical
    { { 914, 916, 920 }, { 30, 4, 1 }, 906, 1, 0, 0 }, // Shocking Hair <- 30 Chemical G + 4 Chemical R + 1 Chemical B
    { { 914, 1962, 4444 }, { 200, 200, 20 }, 4514, 1, 0, 0 }, // Haunted Synthoid <- 200 Chemical G + 200 Haunted Chemical + 20 Synthetic Chemical
    { { 916, 918, 922 }, { 1, 1, 1 }, 1866, 10, 0, 0 }, // Block Glue <- 1 Chemical R + 1 Chemical P + 1 Mysterious Chemical
    { { 916, 918, 920 }, { 2, 3, 4 }, 904, 1, 0, 0 }, // Ze Goggles <- 2 Chemical R + 3 Chemical P + 4 Chemical B
    { { 916, 920, 922 }, { 3, 4, 5 }, 2236, 1, 0, 0 }, // Holiday Cheer Bomb <- 3 Chemical R + 4 Chemical B + 5 Mysterious Chemical
    { { 916, 922, 924 }, { 8, 1, 4 }, 2588, 1, 0, 0 }, // Sassy Boots <- 8 Chemical R + 1 Mysterious Chemical + 4 Chemical Y
    { { 916, 924, 4444 }, { 9, 5, 1 }, 4552, 1, 0, 0 }, // Synthetic Oculum <- 9 Chemical R + 5 Chemical Y + 1 Synthetic Chemical
    { { 916, 918, 924 }, { 10, 3, 3 }, 772, 1, 0, 0 }, // Lab Coat <- 10 Chemical R + 3 Chemical P + 3 Chemical Y
    { { 916, 920, 2206 }, { 10, 2, 10 }, 5522, 1, 0, 0 }, // Hand Drill <- 10 Chemical R + 2 Chemical B + 10 Radioactive Chemical
    { { 916, 920, 924 }, { 10, 12, 4 }, 1384, 1, 0, 0 }, // Glowing Nose <- 10 Chemical R + 12 Chemical B + 4 Chemical Y
    { { 916, 924, 2206 }, { 10, 2, 10 }, 5524, 1, 0, 0 }, // Nuclear Detonator <- 10 Chemical R + 2 Chemical Y + 10 Radioactive Chemical
    { { 916, 2206, 4444 }, { 200, 200, 20 }, 4510, 1, 0, 0 }, // Radioactive Synthoid <- 200 Chemical R + 200 Radioactive Chemical + 20 Synthetic Chemical
    { { 918, 922, 924 }, { 3, 1, 4 }, 1310, 1, 0, 0 }, // Thingamajig <- 3 Chemical P + 1 Mysterious Chemical + 4 Chemical Y
    { { 918, 920, 924 }, { 5, 10, 20 }, 922, 1, 0, 0 }, // Mysterious Chemical <- 5 Chemical P + 10 Chemical B + 20 Chemical Y
    { { 918, 920, 922 }, { 200, 200, 200 }, 910, 1, 0, 0 }, // Reanimator Remote <- 200 Chemical P + 200 Chemical B + 200 Mysterious Chemical
    { { 918, 922, 4444 }, { 200, 200, 20 }, 4512, 1, 0, 0 }, // Mysterious Synthoid <- 200 Chemical P + 200 Mysterious Chemical + 20 Synthetic Chemical
    { { 920, 922, 924 }, { 3, 3, 3 }, 908, 1, 0, 0 }, // Enhanced Intellect <- 3 Chemical B + 3 Mysterious Chemical + 3 Chemical Y
    { { 922, 1962, 2206 }, { 1, 50, 5 }, 6084, 1, 0, 0 }, // Containment Field Power Node <- 1 Mysterious Chemical + 50 Haunted Chemical + 5 Radioactive Chemical
    { { 922, 4658, 4752 }, { 1, 20, 1 }, 4754, 1, 0, 0 }, // Super Exploding Pineapple <- 1 Mysterious Chemical + 20 Uranium Block + 1 Super Pineapple
    { { 922, 4444, 6342 }, { 5, 5, 1 }, 6786, 1, 0, 0 }, // Plaid Skirt <- 5 Mysterious Chemical + 5 Synthetic Chemical + 1 Startopian Empire - Uniform Mini-Skirt
    { { 922, 2038, 4444 }, { 10, 10, 10 }, 4516, 1, 0, 0 }, // Untrade-a-Box <- 10 Mysterious Chemical + 10 Unearthly Chemical + 10 Synthetic Chemical
    { { 922, 5944, 5946 }, { 50, 20, 5 }, 5938, 1, 0, 0 }, // Guild Potion - Gems <- 50 Mysterious Chemical + 20 Guild Potion: White Mixer + 5 Guild Potion: Black Mixer
    { { 922, 2206, 4444 }, { 200, 200, 20 }, 4996, 1, 0, 0 }, // Burning Hands <- 200 Mysterious Chemical + 200 Radioactive Chemical + 20 Synthetic Chemical
    { { 924, 2038, 4444 }, { 200, 200, 20 }, 4508, 1, 0, 0 }, // Unearthly Synthoid <- 200 Chemical Y + 200 Unearthly Chemical + 20 Synthetic Chemical
    { { 954, 1358, 5374 }, { 25, 10, 10 }, 5376, 5, 2, 0 }, // Chocolate Sprinkles Block <- 25 Sugar Cane + 10 Candy Cane Block + 10 Chocolate Swirl Block
    { { 962, 1052, 5388 }, { 25, 1, 4 }, 7442, 2, 1, 1 }, // Cranberry Jelly Block <- 25 Tomato + 1 Transmog Crystal + 4 Blueberry Jelly Block
    { { 970, 3722, 3870 }, { 50, 75, 1 }, 5086, 1, 0, 0 }, // Ancient Altar <- 50 Silver Idol + 75 Ghost-In-A-Jar + 1 Ancestor Mooncake
    { { 1004, 1005, 1048 }, { 200, 200, 200 }, 1014, 1, 0, 0 }, // Tumbleweed Attractor <- 200 Hedge + 200 Hedge Seed + 200 Campfire
    { { 1052, 1110, 1206 }, { 1, 20, 1 }, 4986, 1, 0, 0 }, // Inside-Out Devil Wings <- 1 Transmog Crystal + 20 Innie Block + 1 Devil Wings
    { { 1052, 1112, 4986 }, { 1, 20, 1 }, 1206, 1, 0, 0 }, // Devil Wings <- 1 Transmog Crystal + 20 Outie Block + 1 Inside-Out Devil Wings
    { { 1052, 1140, 1148 }, { 1, 20, 1 }, 450, 1, 0, 0 }, // Space Helmet <- 1 Transmog Crystal + 20 Astronaut Pack + 1 Astronaut Helmet
    { { 1052, 1218, 1368 }, { 1, 1, 20 }, 2956, 1, 0, 0 }, // Growch Cultist Robe <- 1 Transmog Crystal + 1 Cultist Robe + 20 Snowball
    { { 1052, 1384, 2222 }, { 1, 20, 1 }, 2224, 1, 0, 0 }, // Magic Reindeer Bell <- 1 Transmog Crystal + 20 Glowing Nose + 1 Reindeer Bell
    { { 1052, 1386, 2224 }, { 1, 20, 1 }, 2222, 1, 0, 0 }, // Reindeer Bell <- 1 Transmog Crystal + 20 Buckskin Hood + 1 Magic Reindeer Bell
    { { 1052, 1410, 5500 }, { 1, 1, 1 }, 5502, 1, 0, 0 }, // Ultra Party Light Wave Vest <- 1 Transmog Crystal + 1 Party Vest + 1 Party Light Wave Vest
    { { 1052, 1418, 5508 }, { 1, 1, 1 }, 5510, 1, 0, 0 }, // Ultra Party Glow Shades <- 1 Transmog Crystal + 1 Party Glasses + 1 Party Style Shades
    { { 1052, 1418, 5510 }, { 1, 1, 1 }, 5508, 1, 0, 0 }, // Party Style Shades <- 1 Transmog Crystal + 1 Party Glasses + 1 Ultra Party Glow Shades
    { { 1052, 1618, 4824 }, { 1, 20, 1 }, 4822, 1, 0, 0 }, // Surfboard <- 1 Transmog Crystal + 20 Game Block + 1 Surfboard - Flame
    { { 1052, 1618, 4826 }, { 1, 20, 1 }, 4822, 1, 0, 0 }, // Surfboard <- 1 Transmog Crystal + 20 Game Block + 1 Surfboard - Wave
    { { 1052, 1618, 4828 }, { 1, 20, 1 }, 4822, 1, 0, 0 }, // Surfboard <- 1 Transmog Crystal + 20 Game Block + 1 Surfboard - Electric Green
    { { 1052, 1676, 4822 }, { 1, 20, 1 }, 4826, 1, 0, 0 }, // Surfboard - Wave <- 1 Transmog Crystal + 20 Squirt Gun + 1 Surfboard
    { { 1052, 1678, 4822 }, { 1, 20, 1 }, 4828, 1, 0, 0 }, // Surfboard - Electric Green <- 1 Transmog Crystal + 20 Sandcastle + 1 Surfboard
    { { 1052, 1740, 1748 }, { 1, 1, 20 }, 1758, 1, 0, 0 }, // Growboard <- 1 Transmog Crystal + 1 StarBoard + 20 Flamethrower
    { { 1052, 2684, 2702 }, { 1, 20, 1 }, 2696, 1, 0, 0 }, // Purse Dog <- 1 Transmog Crystal + 20 Fashion Purse - Blue + 1 MickeyMay Leash
    { { 1052, 2686, 2702 }, { 1, 20, 1 }, 2696, 1, 0, 0 }, // Purse Dog <- 1 Transmog Crystal + 20 Fashion Purse - Red + 1 MickeyMay Leash
    { { 1052, 2688, 2702 }, { 1, 20, 1 }, 2696, 1, 0, 0 }, // Purse Dog <- 1 Transmog Crystal + 20 Fashion Purse - Pink + 1 MickeyMay Leash
    { { 1052, 2690, 2702 }, { 1, 20, 1 }, 2696, 1, 0, 0 }, // Purse Dog <- 1 Transmog Crystal + 20 Fashion Purse - Green + 1 MickeyMay Leash
    { { 1052, 2692, 2702 }, { 1, 20, 1 }, 2696, 1, 0, 0 }, // Purse Dog <- 1 Transmog Crystal + 20 Fashion Purse - Purple + 1 MickeyMay Leash
    { { 1052, 2694, 2702 }, { 1, 20, 1 }, 2696, 1, 0, 0 }, // Purse Dog <- 1 Transmog Crystal + 20 Fashion Purse - Yellow + 1 MickeyMay Leash
    { { 1052, 2856, 4822 }, { 1, 20, 1 }, 4824, 1, 0, 0 }, // Surfboard - Flame <- 1 Transmog Crystal + 20 Sun Block + 1 Surfboard
    { { 1052, 3234, 7402 }, { 1, 10, 1 }, 7396, 1, 0, 0 }, // Snowflake Eyes <- 1 Transmog Crystal + 10 Snowflake Block + 1 Snowflake Eyes with Rugged Winter Beard
    { { 1052, 3234, 7404 }, { 1, 10, 1 }, 7396, 1, 0, 0 }, // Snowflake Eyes <- 1 Transmog Crystal + 10 Snowflake Block + 1 Snowflake Eyes with Ice Queen Winter Makeup
    { { 1052, 4372, 5514 }, { 1, 1, 1 }, 5516, 1, 0, 0 }, // Ultra Party Glow Scarf <- 1 Transmog Crystal + 1 Party Bunting + 1 Party Style Scarf
    { { 1052, 4666, 5384 }, { 1, 20, 1 }, 5392, 1, 1, 1 }, // Lemon Jelly Block <- 1 Transmog Crystal + 20 Lemon + 1 Cherry Jelly Block
    { { 1052, 4982, 5386 }, { 1, 20, 1 }, 5390, 1, 1, 1 }, // Orange Jelly Block <- 1 Transmog Crystal + 20 Orange + 1 Lime Jelly Block
    { { 1052, 5764, 11646 }, { 1, 1, 1 }, 15166, 1, 0, 0 }, // Monkey Face Mask <- 1 Transmog Crystal + 1 Lunar Spice Spray + 1 Monkey Mask
    { { 1052, 7396, 7398 }, { 1, 1, 1 }, 7402, 1, 0, 0 }, // Snowflake Eyes with Rugged Winter Beard <- 1 Transmog Crystal + 1 Snowflake Eyes + 1 Rugged Winter Beard
    { { 1052, 7396, 7400 }, { 1, 1, 1 }, 7404, 1, 0, 0 }, // Snowflake Eyes with Ice Queen Winter Makeup <- 1 Transmog Crystal + 1 Snowflake Eyes + 1 Ice Queen Winter Makeup
    { { 1052, 10094, 11732 }, { 1, 1, 10 }, 12282, 1, 0, 0 }, // German Shepherd <- 1 Transmog Crystal + 1 Puppy Dog Eyes + 10 Shepard's Pie Block
    { { 1052, 10320, 12842 }, { 1, 2, 1 }, 15782, 1, 0, 0 }, // Ridin' Sgt. Stuffins' <- 1 Transmog Crystal + 2 Organic Turkey Feather + 1 Sgt. Stuffins' Wings
    { { 1052, 10320, 15782 }, { 1, 2, 1 }, 12842, 1, 0, 0 }, // Sgt. Stuffins' Wings <- 1 Transmog Crystal + 2 Organic Turkey Feather + 1 Ridin' Sgt. Stuffins'
    { { 1052, 15180, 15182 }, { 1, 1, 1 }, 15184, 1, 0, 0 }, // Dragonhunter's Dual Wield <- 1 Transmog Crystal + 1 Dragonhunter's Shield + 1 Dragonhunter's Blade
    { { 1056, 1058, 1098 }, { 1, 3, 3 }, 1832, 1, 0, 0 }, // Sunflower Checkpoint <- 1 Songpyeon + 3 Harmony Mooncake + 3 Prosperity Mooncake
    { { 1056, 1096, 3870 }, { 1, 10, 2 }, 3894, 1, 0, 0 }, // Harvest Robinsons <- 1 Songpyeon + 10 Longevity Mooncake + 2 Ancestor Mooncake
    { { 1056, 1096, 11286 }, { 1, 200, 5 }, 11274, 1, 0, 0 }, // Sleepy Bear Hood <- 1 Songpyeon + 200 Longevity Mooncake + 5 Unity Mooncake
    { { 1056, 1098, 7058 }, { 1, 2, 2 }, 10144, 1, 0, 0 }, // Moon Watcher Mask <- 1 Songpyeon + 2 Prosperity Mooncake + 2 Purity Mooncake
    { { 1056, 1828, 7058 }, { 1, 5, 5 }, 7038, 1, 0, 0 }, // Panda Mask <- 1 Songpyeon + 5 Balance Mooncake + 5 Purity Mooncake
    { { 1056, 1828, 7058 }, { 1, 5, 5 }, 7040, 1, 0, 0 }, // Panda Suit <- 1 Songpyeon + 5 Balance Mooncake + 5 Purity Mooncake
    { { 1056, 1058, 7058 }, { 2, 2, 15 }, 10160, 1, 0, 0 }, // Owl Mask <- 2 Songpyeon + 2 Harmony Mooncake + 15 Purity Mooncake
    { { 1056, 1058, 1828 }, { 2, 3, 2 }, 1806, 1, 0, 0 }, // Chinese Dragon Head <- 2 Songpyeon + 3 Harmony Mooncake + 2 Balance Mooncake
    { { 1056, 1058, 1096 }, { 2, 4, 4 }, 1068, 1, 0, 0 }, // Hand Scythe <- 2 Songpyeon + 4 Harmony Mooncake + 4 Longevity Mooncake
    { { 1056, 1094, 7058 }, { 2, 150, 4 }, 8914, 1, 0, 0 }, // Mosquito King's Wings <- 2 Songpyeon + 150 Peace Mooncake + 4 Purity Mooncake
    { { 1056, 1096, 7058 }, { 2, 2, 15 }, 10162, 1, 0, 0 }, // Owl Suit <- 2 Songpyeon + 2 Longevity Mooncake + 15 Purity Mooncake
    { { 1056, 1094, 1828 }, { 4, 8, 12 }, 1830, 1, 0, 0 }, // Harvester <- 4 Songpyeon + 8 Peace Mooncake + 12 Balance Mooncake
    { { 1056, 1094, 3870 }, { 5, 20, 4 }, 5200, 1, 0, 0 }, // Harvest Scarf <- 5 Songpyeon + 20 Peace Mooncake + 4 Ancestor Mooncake
    { { 1056, 1096, 1098 }, { 5, 20, 20 }, 1062, 1, 0, 0 }, // Ultra Grow Spray <- 5 Songpyeon + 20 Longevity Mooncake + 20 Prosperity Mooncake
    { { 1056, 1828, 10140 }, { 5, 25, 1 }, 10130, 1, 0, 0 }, // Sun Shooter Bow <- 5 Songpyeon + 25 Balance Mooncake + 1 Balance Mooncake Hat
    { { 1056, 1058, 1094 }, { 10, 10, 10 }, 1060, 1, 0, 0 }, // Harvest Moon Blast <- 10 Songpyeon + 10 Harmony Mooncake + 10 Peace Mooncake
    { { 1056, 1058, 3870 }, { 10, 20, 2 }, 5112, 1, 0, 0 }, // Weather Machine - Autumn <- 10 Songpyeon + 20 Harmony Mooncake + 2 Ancestor Mooncake
    { { 1056, 1098, 3870 }, { 10, 150, 70 }, 8924, 1, 0, 0 }, // Harvest Moon Charm <- 10 Songpyeon + 150 Prosperity Mooncake + 70 Ancestor Mooncake
    { { 1056, 3870, 7058 }, { 10, 20, 20 }, 7044, 1, 0, 0 }, // Jade Crescent Axe <- 10 Songpyeon + 20 Ancestor Mooncake + 20 Purity Mooncake
    { { 1056, 3870, 13850 }, { 15, 10, 200 }, 15608, 1, 0, 0 }, // Links' Mugunghwa <- 15 Songpyeon + 10 Ancestor Mooncake + 200 Floating Lotus Flower
    { { 1056, 10134, 10138 }, { 15, 1, 1 }, 10244, 1, 0, 0 }, // Frosting <- 15 Songpyeon + 1 Peace Mooncake Hat + 1 Prosperity Mooncake Hat
    { { 1056, 1094, 1098 }, { 20, 20, 20 }, 1836, 1, 0, 0 }, // Diamond Flashaxe <- 20 Songpyeon + 20 Peace Mooncake + 20 Prosperity Mooncake
    { { 1056, 1096, 1828 }, { 20, 20, 20 }, 1804, 1, 0, 0 }, // Zeus' Lightning Bolt <- 20 Songpyeon + 20 Longevity Mooncake + 20 Balance Mooncake
    { { 1056, 1828, 3870 }, { 20, 20, 20 }, 3886, 1, 0, 0 }, // Lil' Sheepers <- 20 Songpyeon + 20 Balance Mooncake + 20 Ancestor Mooncake
    { { 1056, 10140, 11286 }, { 20, 2, 75 }, 11238, 1, 0, 0 }, // Fall Wings <- 20 Songpyeon + 2 Balance Mooncake Hat + 75 Unity Mooncake
    { { 1056, 1098, 1828 }, { 40, 200, 50 }, 1824, 1, 0, 0 }, // Autumn Wings <- 40 Songpyeon + 200 Prosperity Mooncake + 50 Balance Mooncake
    { { 1058, 1094, 1098 }, { 2, 2, 2 }, 1066, 3, 0, 0 }, // Sky Lantern <- 2 Harmony Mooncake + 2 Peace Mooncake + 2 Prosperity Mooncake
    { { 1058, 1096, 1098 }, { 2, 2, 2 }, 1834, 3, 0, 0 }, // Moon Block <- 2 Harmony Mooncake + 2 Longevity Mooncake + 2 Prosperity Mooncake
    { { 1058, 1096, 3870 }, { 2, 2, 1 }, 3884, 1, 0, 0 }, // Sunflower Hair Pin <- 2 Harmony Mooncake + 2 Longevity Mooncake + 1 Ancestor Mooncake
    { { 1058, 1094, 3870 }, { 3, 3, 1 }, 3872, 1, 0, 0 }, // Blue Hanbok Top <- 3 Harmony Mooncake + 3 Peace Mooncake + 1 Ancestor Mooncake
    { { 1058, 1094, 3870 }, { 3, 3, 1 }, 3874, 1, 0, 0 }, // Orange Hanbok Top <- 3 Harmony Mooncake + 3 Peace Mooncake + 1 Ancestor Mooncake
    { { 1058, 1094, 3870 }, { 3, 3, 1 }, 3876, 1, 0, 0 }, // Blue Hanbok Pants <- 3 Harmony Mooncake + 3 Peace Mooncake + 1 Ancestor Mooncake
    { { 1058, 1094, 3870 }, { 3, 3, 1 }, 3878, 1, 0, 0 }, // Orange Hanbok Pants <- 3 Harmony Mooncake + 3 Peace Mooncake + 1 Ancestor Mooncake
    { { 1058, 1094, 3870 }, { 3, 3, 1 }, 3880, 1, 0, 0 }, // Green Hanbok Skirt <- 3 Harmony Mooncake + 3 Peace Mooncake + 1 Ancestor Mooncake
    { { 1058, 1094, 3870 }, { 3, 3, 1 }, 3882, 1, 0, 0 }, // Yellow Hanbok Skirt <- 3 Harmony Mooncake + 3 Peace Mooncake + 1 Ancestor Mooncake
    { { 1058, 1094, 1828 }, { 4, 4, 1 }, 1812, 1, 0, 0 }, // Ssireum Shorts - Red <- 4 Harmony Mooncake + 4 Peace Mooncake + 1 Balance Mooncake
    { { 1058, 1094, 1828 }, { 4, 4, 1 }, 1814, 1, 0, 0 }, // Ssireum Shorts - Blue <- 4 Harmony Mooncake + 4 Peace Mooncake + 1 Balance Mooncake
    { { 1058, 1094, 1828 }, { 4, 4, 1 }, 1816, 1, 0, 0 }, // Ssireum Shorts - Yellow <- 4 Harmony Mooncake + 4 Peace Mooncake + 1 Balance Mooncake
    { { 1058, 1094, 1828 }, { 4, 4, 1 }, 1818, 1, 0, 0 }, // Ssireum Shorts - Purple <- 4 Harmony Mooncake + 4 Peace Mooncake + 1 Balance Mooncake
    { { 1058, 1094, 1828 }, { 4, 4, 1 }, 1820, 1, 0, 0 }, // Ssireum Shorts - Grey <- 4 Harmony Mooncake + 4 Peace Mooncake + 1 Balance Mooncake
    { { 1058, 1098, 3870 }, { 4, 4, 1 }, 3888, 1, 0, 0 }, // Sheep <- 4 Harmony Mooncake + 4 Prosperity Mooncake + 1 Ancestor Mooncake
    { { 1058, 1094, 1096 }, { 5, 5, 5 }, 1064, 1, 0, 0 }, // Scarecrow <- 5 Harmony Mooncake + 5 Peace Mooncake + 5 Longevity Mooncake
    { { 1058, 1098, 1828 }, { 5, 5, 2 }, 1810, 1, 0, 0 }, // Chinese Dragon Tail <- 5 Harmony Mooncake + 5 Prosperity Mooncake + 2 Balance Mooncake
    { { 1058, 1828, 7058 }, { 5, 5, 1 }, 10152, 1, 0, 0 }, // Mystic Record Player <- 5 Harmony Mooncake + 5 Balance Mooncake + 1 Purity Mooncake
    { { 1058, 1096, 1828 }, { 7, 7, 2 }, 1826, 1, 0, 0 }, // Autumn Bomb <- 7 Harmony Mooncake + 7 Longevity Mooncake + 2 Balance Mooncake
    { { 1058, 1094, 7058 }, { 10, 10, 4 }, 8918, 1, 0, 0 }, // Ladakh Shirt <- 10 Harmony Mooncake + 10 Peace Mooncake + 4 Purity Mooncake
    { { 1058, 1096, 7058 }, { 10, 10, 4 }, 8920, 1, 0, 0 }, // Ladakh Pants <- 10 Harmony Mooncake + 10 Longevity Mooncake + 4 Purity Mooncake
    { { 1058, 1098, 7058 }, { 10, 10, 3 }, 7026, 1, 0, 0 }, // Pink Kimono <- 10 Harmony Mooncake + 10 Prosperity Mooncake + 3 Purity Mooncake
    { { 1058, 1098, 7058 }, { 10, 10, 3 }, 7028, 1, 0, 0 }, // Blue Kimono <- 10 Harmony Mooncake + 10 Prosperity Mooncake + 3 Purity Mooncake
    { { 1058, 1098, 7058 }, { 10, 10, 3 }, 7030, 1, 0, 0 }, // Orange Kimono <- 10 Harmony Mooncake + 10 Prosperity Mooncake + 3 Purity Mooncake
    { { 1058, 1828, 3870 }, { 10, 2, 1 }, 5198, 1, 0, 0 }, // Zen Garden <- 10 Harmony Mooncake + 2 Balance Mooncake + 1 Ancestor Mooncake
    { { 1058, 3870, 7058 }, { 10, 10, 1 }, 10154, 1, 0, 0 }, // Lotus Lamp <- 10 Harmony Mooncake + 10 Ancestor Mooncake + 1 Purity Mooncake
    { { 1058, 1098, 11286 }, { 50, 50, 2 }, 11260, 1, 0, 0 }, // Feminine Sunflower Shirt <- 50 Harmony Mooncake + 50 Prosperity Mooncake + 2 Unity Mooncake
    { { 1058, 3870, 11286 }, { 50, 20, 2 }, 11272, 1, 0, 0 }, // Sleepy Bear Suit <- 50 Harmony Mooncake + 20 Ancestor Mooncake + 2 Unity Mooncake
    { { 1060, 1828, 10140 }, { 1, 5, 1 }, 13832, 1, 0, 0 }, // Balance Mooncake Pet <- 1 Harvest Moon Blast + 5 Balance Mooncake + 1 Balance Mooncake Hat
    { { 1066, 7060, 10140 }, { 50, 1, 1 }, 13834, 1, 0, 0 }, // Koi Lantern Kite <- 50 Sky Lantern + 1 Koi Fish Leash + 1 Balance Mooncake Hat
    { { 1094, 1098, 1828 }, { 1, 1, 1 }, 1054, 3, 0, 0 }, // Chinese Lantern <- 1 Peace Mooncake + 1 Prosperity Mooncake + 1 Balance Mooncake
    { { 1094, 1096, 1828 }, { 2, 2, 1 }, 1808, 1, 0, 0 }, // Chinese Dragon Body <- 2 Peace Mooncake + 2 Longevity Mooncake + 1 Balance Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1070, 1, 0, 0 }, // Yellow Hanbok Top <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1072, 1, 0, 0 }, // Purple Hanbok Top <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1074, 1, 0, 0 }, // Green Hanbok Top <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1076, 1, 0, 0 }, // Pink Hanbok Skirt <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1078, 1, 0, 0 }, // Blue Hanbok Skirt <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1080, 1, 0, 0 }, // Orange Hanbok Skirt <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1082, 1, 0, 0 }, // Yellow Hanbok Pants <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1084, 1, 0, 0 }, // Purple Hanbok Pants <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1086, 1, 0, 0 }, // Green Hanbok Pants <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1088, 1, 0, 0 }, // Festival Hair Bun <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1090, 1, 0, 0 }, // Gat <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 1098 }, { 3, 3, 3 }, 1092, 1, 0, 0 }, // Moon Mask <- 3 Peace Mooncake + 3 Longevity Mooncake + 3 Prosperity Mooncake
    { { 1094, 1096, 3870 }, { 4, 4, 1 }, 5102, 3, 0, 0 }, // Leaves <- 4 Peace Mooncake + 4 Longevity Mooncake + 1 Ancestor Mooncake
    { { 1094, 1098, 3870 }, { 4, 6, 1 }, 5098, 3, 0, 0 }, // Dragon Scales <- 4 Peace Mooncake + 6 Prosperity Mooncake + 1 Ancestor Mooncake
    { { 1094, 1828, 3870 }, { 6, 1, 1 }, 3868, 1, 0, 0 }, // Harvest Horn <- 6 Peace Mooncake + 1 Balance Mooncake + 1 Ancestor Mooncake
    { { 1094, 1096, 7058 }, { 10, 10, 3 }, 7032, 1, 0, 0 }, // Ornamental Hair Fan & Chopsticks <- 10 Peace Mooncake + 10 Longevity Mooncake + 3 Purity Mooncake
    { { 1094, 1096, 11286 }, { 10, 10, 1 }, 11266, 1, 0, 0 }, // Sunflower Ladder <- 10 Peace Mooncake + 10 Longevity Mooncake + 1 Unity Mooncake
    { { 1094, 1828, 7058 }, { 10, 12, 3 }, 7024, 1, 0, 0 }, // Geta <- 10 Peace Mooncake + 12 Balance Mooncake + 3 Purity Mooncake
    { { 1094, 1098, 11286 }, { 50, 50, 2 }, 11258, 1, 0, 0 }, // Masculine Sunflower Shirt <- 50 Peace Mooncake + 50 Prosperity Mooncake + 2 Unity Mooncake
    { { 1094, 3870, 7058 }, { 150, 35, 50 }, 8912, 1, 0, 0 }, // Scarecrow Pet <- 150 Peace Mooncake + 35 Ancestor Mooncake + 50 Purity Mooncake
    { { 1096, 1098, 3870 }, { 3, 10, 1 }, 5118, 1, 0, 0 }, // Scarecrow Mask <- 3 Longevity Mooncake + 10 Prosperity Mooncake + 1 Ancestor Mooncake
    { { 1096, 1098, 1828 }, { 4, 4, 6 }, 1056, 1, 0, 0 }, // Songpyeon <- 4 Longevity Mooncake + 4 Prosperity Mooncake + 6 Balance Mooncake
    { { 1096, 1828, 3870 }, { 5, 1, 1 }, 3896, 1, 0, 0 }, // Silkworm Soul <- 5 Longevity Mooncake + 1 Balance Mooncake + 1 Ancestor Mooncake
    { { 1096, 1098, 7058 }, { 10, 10, 3 }, 7036, 1, 0, 0 }, // Geisha Makeup <- 10 Longevity Mooncake + 10 Prosperity Mooncake + 3 Purity Mooncake
    { { 1096, 3870, 7058 }, { 10, 2, 3 }, 10142, 1, 0, 0 }, // Mooncake Shoes <- 10 Longevity Mooncake + 2 Ancestor Mooncake + 3 Purity Mooncake
    { { 1098, 1828, 7058 }, { 5, 4, 5 }, 8916, 1, 0, 0 }, // Ladakh Mask <- 5 Prosperity Mooncake + 4 Balance Mooncake + 5 Purity Mooncake
    { { 1098, 1828, 3870 }, { 7, 1, 1 }, 3914, 1, 0, 0 }, // Sheep Shears <- 7 Prosperity Mooncake + 1 Balance Mooncake + 1 Ancestor Mooncake
    { { 1098, 10240, 11286 }, { 10, 1, 10 }, 11242, 1, 0, 0 }, // Harvest Hood-ini <- 10 Prosperity Mooncake + 1 Fluff + 10 Unity Mooncake
    { { 1122, 1384, 5488 }, { 1, 1, 1 }, 10418, 1, 0, 0 }, // Growch's Nose <- 1 Clown Nose + 1 Glowing Nose + 1 Rayman's Nose
    { { 1154, 10956, 11426 }, { 200, 2, 10 }, 12866, 1, 0, 0 }, // Street Dog <- 200 Space Connector + 2 Space Dog + 10 Greetings Earthlings Sign
    { { 1154, 10960, 11426 }, { 200, 2, 10 }, 12868, 1, 0, 0 }, // Street Rabbit <- 200 Space Connector + 2 Space Rabbit + 10 Greetings Earthlings Sign
    { { 1178, 4170, 4174 }, { 2, 2, 1 }, 4168, 1, 0, 0 }, // Demon Chariot <- 2 Skeletal Horsie + 2 Logarithmic Wheel + 1 Death Metal Block
    { { 1306, 4784, 9290 }, { 100, 50, 5 }, 10598, 1, 0, 0 }, // Terracotta Growtopian <- 100 Terracotta Pot + 50 Statue Block + 5 Red Coin Wallpaper
    { { 1308, 2790, 3086 }, { 200, 200, 1 }, 11208, 1, 0, 0 }, // Green Leaf Crown <- 200 Climbing Vine + 200 Leaf Block + 1 Dried Leaf Crown
    { { 1310, 1354, 8284 }, { 1, 1, 1 }, 1789, 1, 0, 0 }, // Dary Seed <- 1 Thingamajig + 1 Kerjigger + 1 Thingamabob
    { { 1310, 12060, 12146 }, { 200, 10, 200 }, 12042, 1, 3, 0 }, // The Runaway <- 200 Thingamajig + 10 Protostar Officer's Seat + 200 Battery Block
    { { 1352, 1396, 1492 }, { 1, 1, 1 }, 1787, 1, 0, 0 }, // Legen Seed <- 1 Whatchamacallit + 1 Doohickey + 1 Doodad
    { { 1354, 1492, 3764 }, { 1, 1, 10 }, 3694, 1, 0, 0 }, // Weather Machine - Heatwave <- 1 Kerjigger + 1 Doodad + 10 Atomic Fireball
    { { 1368, 1396, 15624 }, { 10, 1, 1 }, 15622, 1, 0, 0 }, // Snow Machine <- 10 Snowball + 1 Doohickey + 1 Stone Chimney
    { { 1412, 3792, 5504 }, { 1, 1, 1 }, 5506, 1, 0, 0 }, // Ultra Party Glow Top Hat <- 1 Party Hat + 1 Glowstick + 1 Party Style Top Hat
    { { 1422, 1452, 6286 }, { 20, 5, 2 }, 6288, 1, 0, 0 }, // Storage Box Xtreme - Level 2 <- 20 Display Box + 5 Donation Box + 2 Storage Box Xtreme - Level 1
    { { 1422, 1452, 6288 }, { 20, 5, 2 }, 6290, 1, 0, 0 }, // Storage Box Xtreme - Level 3 <- 20 Display Box + 5 Donation Box + 2 Storage Box Xtreme - Level 2
    { { 1458, 7826, 7830 }, { 1, 1, 1 }, 7834, 1, 0, 0 }, // Stained Glass Heartwings <- 1 Golden Heart Crystal + 1 Heartstaff + 1 Heartsword
    { { 1458, 9340, 9342 }, { 1, 1, 1 }, 9344, 1, 0, 0 }, // Datemaster's Heart Locket <- 1 Golden Heart Crystal + 1 Datemaster's Rose + 1 Datemaster's Bling
    { { 1472, 10318, 10320 }, { 200, 50, 5 }, 12850, 1, 0, 0 }, // Growtronic Food Replicator <- 200 Microwave + 50 Turkey Feather + 5 Organic Turkey Feather
    { { 1480, 1514, 6668 }, { 50, 10, 5 }, 10700, 1, 0, 0 }, // Green Curtains <- 50 Window Curtains + 10 Celtic Block + 5 Field Grass
    { { 1506, 4406, 8794 }, { 1, 1, 1 }, 9318, 1, 0, 0 }, // Snuggly Kitty Scarf <- 1 Medical Scarf + 1 Grey Cat As A Hat + 1 Mutated Virus
    { { 1604, 7624, 7702 }, { 10, 20, 10 }, 7738, 1, 0, 0 }, // Dragon Throne <- 10 Theater Seat + 20 Rune Stone + 10 Dragon Glass
    { { 1710, 1712, 1714 }, { 1, 1, 1 }, 4644, 1, 0, 0 }, // Saxamaphone <- 1 Keytar + 1 Bass Guitar + 1 Tambourine
    { { 1730, 3304, 3306 }, { 2, 1, 4 }, 3300, 1, 0, 0 }, // Party Blaster <- 2 Mega Rock Speaker + 1 80's Tape Deck + 4 D Battery
    { { 1730, 2290, 3302 }, { 3, 10, 5 }, 5518, 1, 0, 0 }, // Megawatt Bass Speaker <- 3 Mega Rock Speaker + 10 Party Tunes + 5 Tempered Party Tunes
    { { 1736, 7624, 7780 }, { 10, 200, 1 }, 7726, 1, 0, 0 }, // Dragon Knight's Helm <- 10 Knight Helmet + 200 Rune Stone + 1 Dragon Soul
    { { 1828, 3870, 11286 }, { 1, 2, 1 }, 11268, 1, 0, 0 }, // Whoopie Pie Block <- 1 Balance Mooncake + 2 Ancestor Mooncake + 1 Unity Mooncake
    { { 1828, 3870, 7058 }, { 1, 4, 3 }, 8922, 1, 0, 0 }, // Ladakh Shoes <- 1 Balance Mooncake + 4 Ancestor Mooncake + 3 Purity Mooncake
    { { 1828, 7058, 11286 }, { 1, 1, 1 }, 11270, 1, 0, 0 }, // Sunflower Pinwheel <- 1 Balance Mooncake + 1 Purity Mooncake + 1 Unity Mooncake
    { { 1828, 10146, 11286 }, { 1, 5, 1 }, 11246, 1, 0, 0 }, // Poppin' Corn Hat <- 1 Balance Mooncake + 5 Harmony Mooncake Hat + 1 Unity Mooncake
    { { 1828, 3870, 7058 }, { 5, 10, 5 }, 7042, 1, 0, 0 }, // Master Sensei's White Eyebrows <- 5 Balance Mooncake + 10 Ancestor Mooncake + 5 Purity Mooncake
    { { 1828, 10140, 11286 }, { 50, 2, 75 }, 11250, 1, 0, 0 }, // Harvest Jade Hat <- 50 Balance Mooncake + 2 Balance Mooncake Hat + 75 Unity Mooncake
    { { 1914, 11696, 14900 }, { 1, 1, 1 }, 15964, 1, 0, 0 }, // Rainbow Platform <- 1 Carnival Platform + 1 Cotton Candy Clouds + 1 Colorful Cake Slice
    { { 1962, 2038, 2206 }, { 200, 200, 200 }, 2072, 1, 0, 0 }, // Xenonite Crystal <- 200 Haunted Chemical + 200 Unearthly Chemical + 200 Radioactive Chemical
    { { 1962, 5944, 5946 }, { 200, 10, 3 }, 5934, 1, 0, 0 }, // Guild Potion - Geiger <- 200 Haunted Chemical + 10 Guild Potion: White Mixer + 3 Guild Potion: Black Mixer
    { { 1970, 3312, 3314 }, { 4, 8, 2 }, 8286, 1, 0, 0 }, // Da Vinci Wings <- 4 Nightmare Devil Wings + 8 Steampunk Gearbox + 2 Stretched Canvas
    { { 2010, 2160, 8202 }, { 200, 20, 100 }, 8194, 1, 0, 0 }, // Glowy Cape <- 200 Glowy Block + 20 Super Cape - Blue + 100 Digital Dirt
    { { 2038, 5944, 5946 }, { 1, 15, 5 }, 5936, 1, 0, 0 }, // Guild Potion - Grow <- 1 Unearthly Chemical + 15 Guild Potion: White Mixer + 5 Guild Potion: Black Mixer
    { { 2038, 2206, 4444 }, { 10, 10, 10 }, 4742, 1, 0, 0 }, // Tomb Robber <- 10 Unearthly Chemical + 10 Radioactive Chemical + 10 Synthetic Chemical
    { { 2038, 2484, 4388 }, { 200, 1, 50 }, 7144, 1, 0, 0 }, // Magic Carpet <- 200 Unearthly Chemical + 1 Onisim's Genie + 50 Green Bunting
    { { 2206, 5944, 5946 }, { 150, 10, 10 }, 5940, 1, 0, 0 }, // Guild Potion - Big Fish <- 150 Radioactive Chemical + 10 Guild Potion: White Mixer + 10 Guild Potion: Black Mixer
    { { 2272, 5026, 5056 }, { 30, 5, 4 }, 5076, 1, 0, 0 }, // Crystallized Nature <- 30 Crystal Tree + 5 Water Essence + 4 Tidal Gate
    { { 2274, 5024, 5030 }, { 1, 5, 20 }, 5058, 1, 0, 0 }, // Typhoon Gate <- 1 Crystal Gate + 5 Fire Essence + 20 Wind Essence
    { { 2274, 5024, 5028 }, { 1, 20, 5 }, 5054, 1, 0, 0 }, // Inferno Gate <- 1 Crystal Gate + 20 Fire Essence + 5 Earth Essence
    { { 2274, 5026, 5028 }, { 1, 5, 20 }, 5060, 1, 0, 0 }, // Verdant Gate <- 1 Crystal Gate + 5 Water Essence + 20 Earth Essence
    { { 2274, 5026, 5030 }, { 1, 20, 5 }, 5056, 1, 0, 0 }, // Tidal Gate <- 1 Crystal Gate + 20 Water Essence + 5 Wind Essence
    { { 2274, 5028, 5030 }, { 1, 20, 5 }, 7184, 1, 0, 0 }, // Atomic Gate <- 1 Crystal Gate + 20 Earth Essence + 5 Wind Essence
    { { 2290, 3302, 5490 }, { 10, 5, 1 }, 5492, 1, 0, 0 }, // Ultra Equalizer Tee <- 10 Party Tunes + 5 Tempered Party Tunes + 1 Equalizer Tee
    { { 2410, 3246, 3248 }, { 100, 1, 2 }, 4956, 1, 0, 0 }, // Emerald Pickaxe <- 100 Emerald Shard + 1 Steel Axe Handle + 2 Grip Tape
    { { 2412, 4878, 7988 }, { 1, 10, 5 }, 10696, 1, 0, 0 }, // Shamrock Bouncing Buddy <- 1 Cloverleaf + 10 Bouncy Balloon + 5 Moss-Covered Stone
    { { 2492, 5024, 5030 }, { 1, 5, 20 }, 5052, 1, 0, 0 }, // Wind Asteroid <- 1 Asteroid + 5 Fire Essence + 20 Wind Essence
    { { 2492, 5024, 5028 }, { 1, 20, 5 }, 5046, 1, 0, 0 }, // Fire Asteroid <- 1 Asteroid + 20 Fire Essence + 5 Earth Essence
    { { 2492, 5026, 5028 }, { 1, 5, 20 }, 5050, 1, 0, 0 }, // Earth Asteroid <- 1 Asteroid + 5 Water Essence + 20 Earth Essence
    { { 2492, 5026, 5030 }, { 1, 20, 5 }, 5048, 1, 0, 0 }, // Water Asteroid <- 1 Asteroid + 20 Water Essence + 5 Wind Essence
    { { 2544, 2546, 2548 }, { 1, 1, 1 }, 2496, 10, 0, 0 }, // Pastel Pink Wallpaper <- 1 Easter Egg - Striped + 1 Easter Egg - Polka Dots + 1 Easter Egg - Jagged
    { { 2544, 2546, 2550 }, { 1, 1, 1 }, 2498, 10, 0, 0 }, // Pastel Orange Wallpaper <- 1 Easter Egg - Striped + 1 Easter Egg - Polka Dots + 1 Easter Egg - Wavey
    { { 2544, 2546, 2552 }, { 1, 1, 1 }, 2500, 10, 0, 0 }, // Pastel Yellow Wallpaper <- 1 Easter Egg - Striped + 1 Easter Egg - Polka Dots + 1 Easter Egg - Checkered
    { { 2544, 2546, 2554 }, { 1, 1, 1 }, 3446, 1, 0, 0 }, // Weather Machine - Spring <- 1 Easter Egg - Striped + 1 Easter Egg - Polka Dots + 1 Easter Egg - Rainbow
    { { 2544, 2548, 2550 }, { 1, 1, 1 }, 2502, 10, 0, 0 }, // Pastel Green Wallpaper <- 1 Easter Egg - Striped + 1 Easter Egg - Jagged + 1 Easter Egg - Wavey
    { { 2544, 2548, 2552 }, { 1, 1, 1 }, 2504, 10, 0, 0 }, // Pastel Aqua Wallpaper <- 1 Easter Egg - Striped + 1 Easter Egg - Jagged + 1 Easter Egg - Checkered
    { { 2544, 2548, 2554 }, { 1, 1, 1 }, 2562, 1, 0, 0 }, // Egghead <- 1 Easter Egg - Striped + 1 Easter Egg - Jagged + 1 Easter Egg - Rainbow
    { { 2544, 2550, 2552 }, { 1, 1, 1 }, 2506, 10, 0, 0 }, // Pastel Blue Wallpaper <- 1 Easter Egg - Striped + 1 Easter Egg - Wavey + 1 Easter Egg - Checkered
    { { 2544, 2550, 2554 }, { 1, 1, 1 }, 4554, 1, 0, 0 }, // Cranial Lagomorph <- 1 Easter Egg - Striped + 1 Easter Egg - Wavey + 1 Easter Egg - Rainbow
    { { 2544, 2552, 2554 }, { 1, 1, 1 }, 3476, 1, 0, 0 }, // Spring Bouquet <- 1 Easter Egg - Striped + 1 Easter Egg - Checkered + 1 Easter Egg - Rainbow
    { { 2546, 2548, 2550 }, { 1, 1, 1 }, 2508, 10, 0, 0 }, // Pastel Purple Wallpaper <- 1 Easter Egg - Polka Dots + 1 Easter Egg - Jagged + 1 Easter Egg - Wavey
    { { 2546, 2548, 2552 }, { 1, 1, 1 }, 2516, 1, 0, 0 }, // Bouncy Bunny <- 1 Easter Egg - Polka Dots + 1 Easter Egg - Jagged + 1 Easter Egg - Checkered
    { { 2546, 2548, 2554 }, { 1, 1, 1 }, 2512, 1, 0, 0 }, // Marshmallow Basket <- 1 Easter Egg - Polka Dots + 1 Easter Egg - Jagged + 1 Easter Egg - Rainbow
    { { 2546, 2550, 2552 }, { 1, 1, 1 }, 2514, 10, 0, 0 }, // Happy Flower Grass <- 1 Easter Egg - Polka Dots + 1 Easter Egg - Wavey + 1 Easter Egg - Checkered
    { { 2546, 2550, 2554 }, { 1, 1, 1 }, 4556, 1, 0, 0 }, // Bunny Slippers <- 1 Easter Egg - Polka Dots + 1 Easter Egg - Wavey + 1 Easter Egg - Rainbow
    { { 2546, 2552, 2554 }, { 10, 10, 10 }, 3462, 1, 0, 0 }, // Brainflower <- 10 Easter Egg - Polka Dots + 10 Easter Egg - Checkered + 10 Easter Egg - Rainbow
    { { 2546, 8068, 9460 }, { 10, 10, 10 }, 9448, 1, 0, 0 }, // Egg Ammo Belt <- 10 Easter Egg - Polka Dots + 10 Easter Egg - Pineapple + 10 Easter Egg - Dark
    { { 2548, 2550, 2552 }, { 1, 1, 1 }, 2564, 10, 0, 0 }, // Chocolate Block <- 1 Easter Egg - Jagged + 1 Easter Egg - Wavey + 1 Easter Egg - Checkered
    { { 2548, 2550, 9460 }, { 1, 1, 5 }, 2556, 1, 0, 0 }, // Cursed Jet Engine <- 1 Easter Egg - Jagged + 1 Easter Egg - Wavey + 5 Easter Egg - Dark
    { { 2548, 2552, 2554 }, { 10, 10, 10 }, 4608, 1, 0, 0 }, // Mini Mallard <- 10 Easter Egg - Jagged + 10 Easter Egg - Checkered + 10 Easter Egg - Rainbow
    { { 2548, 2554, 9460 }, { 10, 1, 10 }, 9444, 1, 0, 0 }, // Nest Hat <- 10 Easter Egg - Jagged + 1 Easter Egg - Rainbow + 10 Easter Egg - Dark
    { { 2550, 8064, 9460 }, { 1, 1, 1 }, 9440, 1, 0, 0 }, // Basket Chair <- 1 Easter Egg - Wavey + 1 Easter Egg - Growtopia + 1 Easter Egg - Dark
    { { 2550, 2552, 2554 }, { 10, 10, 10 }, 2494, 1, 0, 0 }, // Baby Bunny <- 10 Easter Egg - Wavey + 10 Easter Egg - Checkered + 10 Easter Egg - Rainbow
    { { 2554, 2856, 4476 }, { 1, 10, 1 }, 11792, 1, 0, 0 }, // Easter Kite Aura <- 1 Easter Egg - Rainbow + 10 Sun Block + 1 Rainbow Kite
    { { 2554, 4558, 10762 }, { 1, 20, 1 }, 14344, 1, 0, 0 }, // Parade Float <- 1 Easter Egg - Rainbow + 20 Cardboard Egg + 1 Easter Egg - Golden
    { { 2554, 9460, 10762 }, { 1, 10, 1 }, 10722, 1, 0, 0 }, // Bunny Ear Magnifying Glass <- 1 Easter Egg - Rainbow + 10 Easter Egg - Dark + 1 Easter Egg - Golden
    { { 2554, 10760, 10762 }, { 1, 1, 1 }, 15392, 1, 0, 0 }, // Crepe Cape <- 1 Easter Egg - Rainbow + 1 Easter Egg - Wooly + 1 Easter Egg - Golden
    { { 2564, 4624, 5348 }, { 10, 5, 10 }, 5382, 5, 5, 2 }, // S'mores Block <- 10 Chocolate Block + 5 Marshmallow + 10 Gingerbread Block
    { { 2572, 3244, 7780 }, { 1, 1, 50 }, 11464, 1, 0, 0 }, // Ice Dragon Scythe <- 1 Flame Scythe + 1 Icy Axe Blade + 50 Dragon Soul
    { { 2572, 11044, 12352 }, { 10, 1, 10 }, 15518, 1, 0, 0 }, // Lantern's ChronoReaper <- 10 Flame Scythe + 1 Ultra White Fragment + 10 Ultra Purple Fragment
    { { 2734, 4752, 8520 }, { 100, 3, 3 }, 10924, 1, 0, 0 }, // Pineapple Guzzler <- 100 Pineapple + 3 Super Pineapple + 3 Dangerous Pineapple
    { { 2874, 3086, 3138 }, { 1, 1, 1 }, 4626, 1, 0, 0 }, // TXMom's Crown <- 1 Oceanic Crown + 1 Dried Leaf Crown + 1 Challenge Crown
    { { 2934, 5278, 8260 }, { 20, 5, 10 }, 8190, 1, 0, 0 }, // Holy Jeans <- 20 Acid-Washed Skinny Jeans + 5 Celestial Halo + 10 Manhole Cover
    { { 3040, 10318, 10320 }, { 1, 50, 5 }, 10262, 1, 0, 0 }, // Thanksgiving Dinner Fishing Rod <- 1 Goldenrod + 50 Turkey Feather + 5 Organic Turkey Feather
    { { 3188, 3190, 3192 }, { 1, 1, 1 }, 3160, 1, 0, 0 }, // Sword And Shield <- 1 Sword Pommel + 1 Sword Blade + 1 Warrior's Shield
    { { 3188, 3190, 3198 }, { 2, 2, 1 }, 3162, 1, 0, 0 }, // Twin Swords <- 2 Sword Pommel + 2 Sword Blade + 1 Gift of the Unicorn
    { { 3190, 4762, 6078 }, { 2, 30, 100 }, 12242, 1, 0, 0 }, // bllade's Celestius <- 2 Sword Blade + 30 Amethyst Block + 100 Boss Goo
    { { 3232, 5368, 5396 }, { 20, 100, 50 }, 7410, 1, 4, 4 }, // Abominable Snowman Mask <- 20 Winter Wind + 100 Small Icicles + 50 Snow Block
    { { 3234, 5368, 5396 }, { 25, 100, 50 }, 7408, 1, 4, 4 }, // Abominable Snowman Suit <- 25 Snowflake Block + 100 Small Icicles + 50 Snow Block
    { { 3244, 3246, 3248 }, { 2, 1, 1 }, 3214, 1, 0, 0 }, // Axe Of Winter <- 2 Icy Axe Blade + 1 Steel Axe Handle + 1 Grip Tape
    { { 3244, 3248, 5440 }, { 2, 1, 2 }, 5418, 1, 0, 0 }, // Ice Skates of Winter <- 2 Icy Axe Blade + 1 Grip Tape + 2 Mountain Boots
    { { 3244, 5420, 7430 }, { 2, 10, 4 }, 7432, 1, 0, 0 }, // Snow Husky Sledge <- 2 Icy Axe Blade + 10 Snowshoes + 4 Snow Husky
    { { 3246, 3248, 5284 }, { 2, 1, 1 }, 5276, 1, 0, 0 }, // Celestial Lance <- 2 Steel Axe Handle + 1 Grip Tape + 1 Celestial Blade
    { { 3246, 3248, 3614 }, { 2, 2, 2 }, 3588, 1, 0, 0 }, // Climbing Picks <- 2 Steel Axe Handle + 2 Grip Tape + 2 Pick Blade
    { { 3248, 3300, 11236 }, { 1, 1, 1 }, 11118, 1, 0, 0 }, // Sonic Buster Katana <- 1 Grip Tape + 1 Party Blaster + 1 Magic Infused Blade
    { { 3248, 3614, 9404 }, { 1, 2, 1 }, 9376, 1, 0, 0 }, // Mining Mech <- 1 Grip Tape + 2 Pick Blade + 1 Magic Armor Plate
    { { 3248, 7686, 11658 }, { 1, 200, 2 }, 11630, 1, 0, 0 }, // Monkey Warrior's Staff <- 1 Grip Tape + 200 Chinese Temple Pillar + 2 Lucky Golden Crest
    { { 3314, 5744, 8770 }, { 1, 100, 20 }, 9304, 1, 0, 0 }, // Brutal Hand Fans <- 1 Stretched Canvas + 100 Decorative Paper Wall + 20 Bountiful Growtopian-Eating Looming Plant Root Cutting
    { { 3394, 10318, 10320 }, { 2, 200, 10 }, 11350, 1, 0, 0 }, // American Eagle Wings <- 2 Country Flag + 200 Turkey Feather + 10 Organic Turkey Feather
    { { 3482, 3824, 5224 }, { 10, 20, 1 }, 5230, 1, 0, 0 }, // Neon Voodoo Mask - Plasma Green <- 10 Paint Bucket - Green + 20 Green Hair Dye + 1 Neon Voodoo Mask - Pure White
    { { 3486, 3826, 5224 }, { 10, 20, 1 }, 5226, 1, 0, 0 }, // Neon Voodoo Mask - Electric Blue <- 10 Paint Bucket - Blue + 20 Blue Hair Dye + 1 Neon Voodoo Mask - Pure White
    { { 3488, 3822, 5224 }, { 10, 20, 1 }, 5228, 1, 0, 0 }, // Neon Voodoo Mask - Shocking Pink <- 10 Paint Bucket - Purple + 20 Red Hair Dye + 1 Neon Voodoo Mask - Pure White
    { { 3492, 3830, 5226 }, { 10, 20, 1 }, 5224, 1, 0, 0 }, // Neon Voodoo Mask - Pure White <- 10 Paint Bucket - Varnish + 20 Shampoo + 1 Neon Voodoo Mask - Electric Blue
    { { 3492, 3830, 5228 }, { 10, 20, 1 }, 5224, 1, 0, 0 }, // Neon Voodoo Mask - Pure White <- 10 Paint Bucket - Varnish + 20 Shampoo + 1 Neon Voodoo Mask - Shocking Pink
    { { 3492, 3830, 5230 }, { 10, 20, 1 }, 5224, 1, 0, 0 }, // Neon Voodoo Mask - Pure White <- 10 Paint Bucket - Varnish + 20 Shampoo + 1 Neon Voodoo Mask - Plasma Green
    { { 3524, 10784, 12510 }, { 1, 1, 1 }, 12508, 1, 0, 0 }, // Donut Hair <- 1 Scroll Bulletin + 1 Donut Donation Box + 1 Long Braided Hair
    { { 3598, 4498, 4672 }, { 25, 1, 5 }, 10820, 1, 0, 0 }, // Taco Truck Oven <- 25 Festive Banner + 1 Commercial Oven + 5 Avocado
    { { 3628, 3688, 3692 }, { 1, 4, 1 }, 3630, 1, 0, 0 }, // Silkworm Saddle <- 1 Silkworm Leash + 4 Burnt Leather + 1 Iron Buckle
    { { 3732, 12146, 12150 }, { 200, 200, 10 }, 12050, 1, 3, 0 }, // Class D Loader <- 200 Warning Block + 200 Battery Block + 10 Tars Lamora Drill
    { { 3798, 7322, 8850 }, { 1, 25, 25 }, 11138, 1, 0, 0 }, // Friends Entrance <- 1 VIP Entrance + 25 Nobleman's House Door + 25 Blue and Black Tuxedo
    { { 3838, 5024, 5054 }, { 200, 5, 4 }, 5072, 1, 0, 0 }, // Crystallized Wealth <- 200 Sorcerer Stone + 5 Fire Essence + 4 Inferno Gate
    { { 3888, 10760, 10762 }, { 10, 200, 1 }, 10724, 1, 0, 0 }, // Lil Growpeep's Baaaa Blaster <- 10 Sheep + 200 Easter Egg - Wooly + 1 Easter Egg - Golden
    { { 3946, 5028, 5060 }, { 100, 5, 4 }, 5070, 1, 0, 0 }, // Crystallized Reality <- 100 Ancient Plant Seed + 5 Earth Essence + 4 Verdant Gate
    { { 4126, 7624, 7780 }, { 50, 200, 10 }, 7736, 1, 0, 0 }, // Dragon Knight's Spear <- 50 Stone Spear + 200 Rune Stone + 10 Dragon Soul
    { { 4168, 4538, 5210 }, { 1, 1, 1 }, 5212, 1, 0, 0 }, // Doom Plow <- 1 Demon Chariot + 1 Bridle Design + 1 El Pollo Diablo
    { { 4180, 4338, 5014 }, { 1, 20, 20 }, 5012, 1, 0, 0 }, // Flaming Horsie <- 1 Spiked Collar + 20 Limb Connector + 20 Flaming Horse Chunk
    { { 4412, 4444, 4544 }, { 1, 20, 1 }, 4536, 1, 0, 0 }, // Cosmic Sky Horse <- 1 Pegasus + 20 Synthetic Chemical + 1 Cosmic Bridle
    { { 4444, 5944, 5946 }, { 30, 15, 10 }, 5942, 1, 0, 0 }, // Guild Potion - Blocks <- 30 Synthetic Chemical + 15 Guild Potion: White Mixer + 10 Guild Potion: Black Mixer
    { { 5010, 7624, 7780 }, { 10, 200, 1 }, 7730, 1, 0, 0 }, // Dragon Knight's Greaves <- 10 Plate Greaves + 200 Rune Stone + 1 Dragon Soul
    { { 5024, 5046, 5052 }, { 5, 2, 2 }, 5062, 1, 0, 0 }, // Ancient Hinge <- 5 Fire Essence + 2 Fire Asteroid + 2 Wind Asteroid
    { { 5026, 5046, 5048 }, { 5, 2, 2 }, 5064, 1, 0, 0 }, // Ancient Pin <- 5 Water Essence + 2 Fire Asteroid + 2 Water Asteroid
    { { 5028, 5048, 5050 }, { 5, 2, 2 }, 5066, 1, 0, 0 }, // Ancient Bracket <- 5 Earth Essence + 2 Water Asteroid + 2 Earth Asteroid
    { { 5028, 7162, 7184 }, { 5, 200, 4 }, 7186, 1, 0, 0 }, // Crystallized Time <- 5 Earth Essence + 200 Hour Glass + 4 Atomic Gate
    { { 5030, 5050, 5052 }, { 5, 2, 2 }, 5068, 1, 0, 0 }, // Ancient Lens <- 5 Wind Essence + 2 Earth Asteroid + 2 Wind Asteroid
    { { 5062, 5068, 5074 }, { 2, 5, 1 }, 5078, 1, 0, 0 }, // Ancestral Totem of Wisdom <- 2 Ancient Hinge + 5 Ancient Lens + 1 Crystallized Brilliance
    { { 5062, 5064, 5072 }, { 5, 2, 1 }, 5084, 1, 0, 0 }, // Ancestral Lens of Riches <- 5 Ancient Hinge + 2 Ancient Pin + 1 Crystallized Wealth
    { { 5064, 5066, 5070 }, { 5, 2, 1 }, 5080, 1, 0, 0 }, // Ancestral Tesseract of Dimensions <- 5 Ancient Pin + 2 Ancient Bracket + 1 Crystallized Reality
    { { 5064, 5068, 7186 }, { 5, 2, 1 }, 7166, 1, 0, 0 }, // Ancestral Orb of Time <- 5 Ancient Pin + 2 Ancient Lens + 1 Crystallized Time
    { { 5066, 5068, 5076 }, { 5, 2, 1 }, 5082, 1, 0, 0 }, // Ancestral Seed of Life <- 5 Ancient Bracket + 2 Ancient Lens + 1 Crystallized Nature
    { { 5250, 5252, 5254 }, { 2, 2, 2 }, 5246, 1, 0, 0 }, // Totally Harmless Doll <- 2 Doll Head Part + 2 Doll Torso Part + 2 Doll Legs Part
    { { 5348, 5384, 9706 }, { 100, 50, 1 }, 10522, 1, 0, 0 }, // Gingerbread Man Mask <- 100 Gingerbread Block + 50 Cherry Jelly Block + 1 Space Opera Mask
    { { 5468, 7624, 7702 }, { 1, 20, 10 }, 7740, 1, 0, 0 }, // Dragon Mirror <- 1 Bathroom Mirror + 20 Rune Stone + 10 Dragon Glass
    { { 5658, 10742, 10762 }, { 100, 50, 1 }, 11790, 1, 0, 0 }, // Mechanical Dove Wings <- 100 Love Birds + 50 Easter Spring + 1 Easter Egg - Golden
    { { 5742, 5764, 13092 }, { 1, 1, 1 }, 14210, 1, 0, 0 }, // Ta Couch <- 1 Paper Dividing Wall + 1 Lunar Spice Spray + 1 Terracotta Couch
    { { 5772, 5808, 6370 }, { 1, 1, 1 }, 6798, 1, 0, 0 }, // Growmoji Face Mask <- 1 Growmoji Grow + 1 Growmoji Punch + 1 LordStar Environment Mask
    { { 6078, 11236, 15626 }, { 50, 1, 1 }, 15594, 1, 0, 0 }, // chat's Moeru Blade <- 50 Boss Goo + 1 Magic Infused Blade + 1 Gilded Shawl
    { { 6110, 9682, 10988 }, { 1, 200, 50 }, 10888, 1, 0, 0 }, // Giant Pineapple Pizza Paddle <- 1 Pineapple Spear + 200 Pineapple Root Cutting + 50 Pineapple Pizza Slice
    { { 6114, 6116, 6118 }, { 2, 4, 10 }, 6112, 1, 0, 0 }, // Pine-ch Buggy <- 2 Pineapple Engine Part + 4 Pineapple Wheel + 10 Pineapple Plating
    { { 6964, 6978, 6994 }, { 100, 100, 100 }, 6950, 1, 0, 0 }, // Heart of Gaia <- 100 Strawberry Block + 100 Operating Theater Lamp + 100 Naval Mine
    { { 6968, 6984, 7018 }, { 75, 75, 75 }, 6954, 1, 0, 0 }, // Techno-Organic Engine <- 75 Saffron Crocus Flower + 75 Slip 'n' Slide Slime Floor + 75 Starship Turbo Fan
    { { 6970, 6988, 7006 }, { 5, 5, 10 }, 7008, 1, 0, 0 }, // Star Tool Nanoforge <- 5 Bio-Waste + 5 Primordial Ooze + 10 Space Rock
    { { 6970, 6986, 7006 }, { 50, 50, 50 }, 6948, 1, 0, 0 }, // Unstable Tesseract <- 50 Bio-Waste + 50 Aquamarine Stone + 50 Space Rock
    { { 6976, 6988, 7010 }, { 50, 100, 15 }, 6946, 1, 0, 0 }, // Gaia's Beacon <- 50 Electrical Power Cube + 100 Primordial Ooze + 15 Starship Packing Crate
    { { 6978, 7158, 7160 }, { 3, 20, 3 }, 7152, 1, 0, 0 }, // Plasma Hair <- 3 Operating Theater Lamp + 20 Oil Slick + 3 HyperTech Multi-Jet Energy Pulser
    { { 6980, 6998, 7016 }, { 100, 100, 100 }, 6952, 1, 0, 0 }, // Tesseract Manipulator <- 100 Tiled Staircase + 100 Mint + 100 Energy Capsule
    { { 6986, 7154, 7156 }, { 5, 5, 20 }, 7150, 1, 0, 0 }, // Stone Gargoyle Wings <- 5 Aquamarine Stone + 5 Tiled Hospital Wall + 20 Fallen Pillar
    { { 7362, 7364, 7366 }, { 200, 200, 200 }, 10248, 1, 0, 0 }, // Riding RV <- 200 Colonization Wagon Base + 200 Colonization Wagon Canopy + 200 Wagon Wheel
    { { 7764, 9248, 9258 }, { 1, 20, 1 }, 9300, 1, 0, 0 }, // Euphoric Dragon Egg <- 1 Stone Egg + 20 Rave Stage + 1 Raver Hoodie
    { { 8064, 8066, 9460 }, { 1, 1, 1 }, 9458, 1, 0, 0 }, // Egg Wreath <- 1 Easter Egg - Growtopia + 1 Easter Egg - Ghost + 1 Easter Egg - Dark
    { { 8064, 10760, 10762 }, { 1, 1, 1 }, 10728, 1, 0, 0 }, // Home Made Butter Lamb <- 1 Easter Egg - Growtopia + 1 Easter Egg - Wooly + 1 Easter Egg - Golden
    { { 8066, 8068, 10762 }, { 5, 5, 1 }, 10726, 1, 0, 0 }, // Bloom Aura <- 5 Easter Egg - Ghost + 5 Easter Egg - Pineapple + 1 Easter Egg - Golden
    { { 8740, 8742, 8746 }, { 5, 4, 2 }, 8724, 1, 0, 0 }, // Lattice Dress <- 5 Bountiful Flowering Lattice Root Cutting + 4 Bountiful Climbing Hydrangea Lattice Root Cutting + 2 Bountiful Lattice Fence Root Cutting
    { { 8740, 8758, 8762 }, { 5, 4, 2 }, 8720, 1, 0, 0 }, // Bamboo Pipe <- 5 Bountiful Flowering Lattice Root Cutting + 4 Bountiful Bamboo Platform Root Cutting + 2 Bountiful Bamboo Spikes Root Cutting
    { { 8742, 8756, 8760 }, { 30, 30, 25 }, 8856, 1, 0, 0 }, // Samurai's Waraji <- 30 Bountiful Climbing Hydrangea Lattice Root Cutting + 30 Bountiful Bamboo Background Root Cutting + 25 Bountiful Bamboo Ladder Root Cutting
    { { 8744, 8756, 8766 }, { 3, 5, 4 }, 8722, 1, 0, 0 }, // Flower Headband <- 3 Bountiful Flowering Garland Root Cutting + 5 Bountiful Bamboo Background Root Cutting + 4 Bountiful Monkshood Root Cutting
    { { 8746, 8760, 8762 }, { 2, 3, 2 }, 8732, 1, 0, 0 }, // Bamboo Sword <- 2 Bountiful Lattice Fence Root Cutting + 3 Bountiful Bamboo Ladder Root Cutting + 2 Bountiful Bamboo Spikes Root Cutting
    { { 8746, 8754, 8758 }, { 20, 20, 30 }, 8858, 1, 0, 0 }, // Samurai's Suneate & Leggings <- 20 Bountiful Lattice Fence Root Cutting + 20 Bountiful Jungle Temple Pillar Root Cutting + 30 Bountiful Bamboo Platform Root Cutting
    { { 8746, 8762, 8770 }, { 20, 20, 20 }, 8854, 1, 0, 0 }, // Samurai's Kabuto <- 20 Bountiful Lattice Fence Root Cutting + 20 Bountiful Bamboo Spikes Root Cutting + 20 Bountiful Growtopian-Eating Looming Plant Root Cutting
    { { 8748, 8754, 8768 }, { 5, 2, 3 }, 8734, 1, 0, 0 }, // Temple Robes <- 5 Bountiful Jungle Temple Root Cutting + 2 Bountiful Jungle Temple Pillar Root Cutting + 3 Bountiful Corpse Flower Root Cutting
    { { 8748, 8754, 8770 }, { 5, 2, 2 }, 8726, 1, 0, 0 }, // Serpent Headdress <- 5 Bountiful Jungle Temple Root Cutting + 2 Bountiful Jungle Temple Pillar Root Cutting + 2 Bountiful Growtopian-Eating Looming Plant Root Cutting
    { { 8750, 8764, 8768 }, { 4, 5, 3 }, 8718, 1, 0, 0 }, // Porcelain Doll's Head <- 4 Bountiful Jungle Temple Background Root Cutting + 5 Bountiful White Doll's Eyes Root Cutting + 3 Bountiful Corpse Flower Root Cutting
    { { 8750, 8766, 8770 }, { 4, 4, 2 }, 8728, 1, 0, 0 }, // Monk's Hood <- 4 Bountiful Jungle Temple Background Root Cutting + 4 Bountiful Monkshood Root Cutting + 2 Bountiful Growtopian-Eating Looming Plant Root Cutting
    { { 8752, 8758, 8760 }, { 3, 4, 3 }, 8730, 1, 0, 0 }, // Bamboo Armor <- 3 Bountiful Jungle Temple Door Root Cutting + 4 Bountiful Bamboo Platform Root Cutting + 3 Bountiful Bamboo Ladder Root Cutting
    { { 8752, 8762, 8770 }, { 3, 2, 2 }, 8736, 1, 0, 0 }, // Obsidian Axe <- 3 Bountiful Jungle Temple Door Root Cutting + 2 Bountiful Bamboo Spikes Root Cutting + 2 Bountiful Growtopian-Eating Looming Plant Root Cutting
    { { 8752, 8754, 8760 }, { 25, 20, 25 }, 8852, 1, 0, 0 }, // Samurai's Do Armor <- 25 Bountiful Jungle Temple Door Root Cutting + 20 Bountiful Jungle Temple Pillar Root Cutting + 25 Bountiful Bamboo Ladder Root Cutting
    { { 9632, 9684, 9686 }, { 1, 200, 200 }, 11998, 1, 0, 0 }, // Pineapple Pyramid Shirt <- 1 Chichen-Itza Shirt + 200 Super Pineapple Root Cutting + 200 Dangerous Pineapple Root Cutting
    { { 9634, 9682, 9684 }, { 1, 200, 200 }, 11996, 1, 0, 0 }, // Pineapple Pyramid Hat <- 1 Chichen-Itza Hat + 200 Pineapple Root Cutting + 200 Super Pineapple Root Cutting
    { { 9682, 9684, 9686 }, { 70, 1, 1 }, 9680, 1, 0, 0 }, // Pineapple Gift Box <- 70 Pineapple Root Cutting + 1 Super Pineapple Root Cutting + 1 Dangerous Pineapple Root Cutting
    { { 10134, 10150, 10156 }, { 1, 1, 10 }, 12616, 1, 0, 0 }, // Jade Warrior Pants <- 1 Peace Mooncake Hat + 1 Purity Mooncake Hat + 10 Jade Brick Background
    { { 10136, 10138, 10164 }, { 1, 1, 1 }, 10240, 1, 0, 0 }, // Fluff <- 1 Longevity Mooncake Hat + 1 Prosperity Mooncake Hat + 1 Ancestor Mooncake Hat
    { { 10136, 10146, 10150 }, { 1, 1, 1 }, 10242, 1, 0, 0 }, // Brim <- 1 Longevity Mooncake Hat + 1 Harmony Mooncake Hat + 1 Purity Mooncake Hat
    { { 10136, 10156, 10164 }, { 1, 10, 1 }, 12614, 1, 0, 0 }, // Jade Warrior Armor <- 1 Longevity Mooncake Hat + 10 Jade Brick Background + 1 Ancestor Mooncake Hat
    { { 10138, 10150, 10156 }, { 1, 1, 10 }, 12618, 1, 0, 0 }, // Jade Warrior Boots <- 1 Prosperity Mooncake Hat + 1 Purity Mooncake Hat + 10 Jade Brick Background
    { { 10146, 10156, 10164 }, { 1, 10, 1 }, 12612, 1, 0, 0 }, // Jade Warrior Pauldrons <- 1 Harmony Mooncake Hat + 10 Jade Brick Background + 1 Ancestor Mooncake Hat
    { { 10240, 10242, 10244 }, { 1, 1, 1 }, 10140, 1, 0, 0 }, // Balance Mooncake Hat <- 1 Fluff + 1 Brim + 1 Frosting
    { { 10242, 11286, 13890 }, { 10, 20, 30 }, 14800, 1, 0, 0 }, // Twilight Aura <- 10 Brim + 20 Unity Mooncake + 30 Courage Mooncake
    { { 10322, 10324, 10326 }, { 1, 1, 1 }, 10328, 1, 0, 0 }, // Dark King's Offering <- 1 Spooky Rags + 1 Spooky Box + 1 Spooky Gift
    { { 10454, 11516, 11520 }, { 4, 10, 10 }, 11456, 1, 0, 0 }, // Diamond Dog Sledge <- 4 Diamond Dog + 10 Santa's Chair + 10 Frozen Fountain
    { { 10762, 11804, 13150 }, { 1, 20, 20 }, 13370, 1, 0, 0 }, // Big Fluffin' Giga-Ears <- 1 Easter Egg - Golden + 20 Bunny Boba Block + 20 Cotton Candy Swirl
    { { 10764, 10766, 10768 }, { 1, 20, 50 }, 10762, 1, 0, 0 }, // Easter Egg - Golden <- 1 Golden Egg Shard - Top + 20 Golden Egg Shard - Middle + 50 Golden Egg Shard - Bottom
    { { 11040, 11042, 11044 }, { 30, 30, 1 }, 11050, 1, 0, 0 }, // Ultraviolet Aura <- 30 Ultra Red Phoenix Fragment + 30 Ultra Blue Neptune Fragment + 1 Ultra White Fragment
    { { 11040, 11042, 12352 }, { 30, 30, 1 }, 12190, 1, 0, 0 }, // Ultraviolet Charm <- 30 Ultra Red Phoenix Fragment + 30 Ultra Blue Neptune Fragment + 1 Ultra Purple Fragment
    { { 11040, 11044, 12352 }, { 120, 1, 1 }, 13606, 1, 0, 0 }, // Ultraviolet Sword <- 120 Ultra Red Phoenix Fragment + 1 Ultra White Fragment + 1 Ultra Purple Fragment
    { { 11042, 11044, 12352 }, { 120, 1, 1 }, 14604, 1, 0, 0 }, // Ultraviolet Wings <- 120 Ultra Blue Neptune Fragment + 1 Ultra White Fragment + 1 Ultra Purple Fragment
};
