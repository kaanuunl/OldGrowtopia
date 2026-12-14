#pragma once

/* Generated from the Growtopia wiki: "Blarney Stone", Template:GrowganothRegular, Template:GrowganothGuaranteed, "WOLFWORLD Rewards". */

struct event_prize { short id; short count; };
struct rarity_prize { short rarity; short id; }; // @note given for a sacrifice of at least this rarity
struct swap_prize { short from; short to; };  // @note sacrificed one for one

inline constexpr event_prize BLARNEY_PRIZES[] = {
    { 4526, 5 }, // Bamboo
    { 13334, 1 }, // Blingin' Board
    { 10670, 1 }, // Bow of the Rainbow
    { 13338, 1 }, // Brogue Shoes
    { 1514, 5 }, // Celtic Block
    { 13352, 5 }, // Celtic Background
    { 13348, 1 }, // Celtic Wheel
    { 14270, 5 }, // Chain Quilt Background
    { 10704, 1 }, // Clover Fan
    { 2406, 1 }, // Corncob Pipe
    { 13332, 1 }, // Corned Beef Drum Shotgun
    { 14258, 1 }, // Dual Spears of Diarmuid
    { 7982, 1 }, // Faerie Lanterns
    { 7998, 1 }, // Fairy
    { 10680, 1 }, // Finias' Red Javelin
    { 7992, 1 }, // Four-Leaf Clover Checkpoint
    { 5734, 1 }, // Giant's Causeway Block
    { 9424, 1 }, // Giant Falling Shamrock
    { 260, 1 }, // Golden Block
    { 540, 1 }, // Green Beer
    { 176, 1 }, // Green Block
    { 1544, 1 }, // Green Bowtie
    { 2464, 1 }, // Green Glasses
    { 1546, 1 }, // Green Pageboy
    { 564, 1 }, // Green Wallpaper
    { 7984, 3 }, // Heather Bush
    { 10678, 1 }, // Hooves of Cernunnos
    { 9416, 1 }, // Irish Top Hat
    { 11712, 1 }, // Irish Wolfhound
    { 7994, 1 }, // Kelpie
    { 2404, 1 }, // Kilt
    { 4528, 1 }, // Ladybug Leaf
    { 528, 1 }, // Lucky Clover
    { 2400, 1 }, // Lucky Horseshoe
    { 4520, 1 }, // Lucky Portal
    { 5740, 1 }, // Magical Rainbow Fishing Rod
    { 13330, 1 }, // Midas Touch
    { 7980, 1 }, // Minilith Stone
    { 7988, 1 }, // Moss-Covered Stone
    { 11710, 1 }, // Mr. Grownopoly's Suitcase
    { 3428, 1 }, // Potato
    { 3426, 1 }, // Potato Couch
    { 13328, 1 }, // Rainbow Charm
    { 11722, 1 }, // Rainbow Cloud Rider
    { 4532, 1 }, // Shamrock Hair Pin
    { 2414, 1 }, // Shamrock Sign
    { 10676, 1 }, // Shamrock Shuriken
    { 2416, 1 }, // Slimy Green Hair
    { 14266, 1 }, // The Enfield
    { 14274, 1 }, // The Enfield's Tail
    { 11742, 1 }, // Ye Olde Tavern
};

inline constexpr rarity_prize GROWGANOTH_REGULAR[] = {
    { 1, 1208 }, // Candy Corn
    { 5, 11348 }, // Angry Block
    { 5, 1992 }, // Hanging Thread
    { 5, 5256 }, // Pumpkin Candy
    { 10, 1222 }, // Creepstone Platform
    { 10, 11342 }, // Halloween Lantern
    { 10, 1198 }, // Pumpkin Block
    { 10, 12786 }, // Vined Grandfather Clock
    { 15, 1982 }, // Creepy Wallpaper
    { 15, 1200 }, // Jack O' Block
    { 20, 4160 }, // Rickety Wallpaper
    { 20, 1220 }, // Sigil Of K'Tesh
    { 20, 10198 }, // Twisted Roof
    { 25, 5240 }, // Hanging Bats
    { 25, 1202 }, // Lit Jack O' Block
    { 30, 1238 }, // Cobweb
    { 30, 5238 }, // Looming Shadows
    { 30, 4162 }, // Rickety Window
    { 30, 10316 }, // Spooky Window
    { 30, 10196 }, // Twisted Windows
    { 30, 7116 }, // Vapor Vent
    { 35, 9044 }, // Demon Cow Cube
    { 35, 1168 }, // Slick Black Hair
    { 40, 3116 }, // Hellgate
    { 40, 4164 }, // Rickety Door
    { 40, 1172 }, // Vamp Vest
    { 40, 12788 }, // Vined Statue of Enlightenment
    { 45, 1230 }, // Frankenhair
    { 50, 1192 }, // Creepy Hair
    { 50, 11340 }, // Emo Hair
    { 50, 1194 }, // Haunted House
    { 50, 10202 }, // Twisted Mansion Door
    { 55, 1226 }, // Evil Eye
    { 55, 7108 }, // Knife Head
    { 60, 12784 }, // Crystal Ball Buddy
    { 60, 1196 }, // Jack O' Lantern
    { 65, 1236 }, // Boney Block
    { 65, 9046 }, // Eldritch Flame Wall Torch
    { 70, 1980 }, // Claw Glove
    { 70, 1972 }, // Edvoid's Mistake
    { 70, 7110 }, // Evil Grin
    { 70, 1182 }, // Hockey Mask
    { 70, 1994 }, // Muerto Mask
    { 70, 1184 }, // Mummy Mask
    { 70, 1186 }, // Skull Mask
    { 70, 1188 }, // Wolfman Mask
    { 70, 11330 }, // Zombie Hand Chair
    { 73, 10204 }, // Creepy Baby Suit
    { 73, 5222 }, // Demon Clown Mask
    { 73, 3102 }, // Eldritch Flame
    { 73, 4154 }, // Jack o' Lantern Mask
    { 73, 5232 }, // Fish Monster Mask
    { 73, 5224 }, // Neon Voodoo Mask - Pure White
    { 75, 1988 }, // Doppelganger Potion
    { 80, 4158 }, // Buzzsaw
    { 80, 7128 }, // Creepy Baby Head Mask
    { 80, 12790 }, // Obake Lantern
    { 80, 1170 }, // Vampire Fangs
    { 85, 1984 }, // Haunted Mausoleum
    { 90, 1216 }, // Cultist Hood
    { 90, 1218 }, // Cultist Robe
    { 90, 5248 }, // Headsman's Hood
    { 90, 7114 }, // Nightmare Vampiress Dress
    { 90, 10322 }, // Spooky Rags
    { 90, 7112 }, // Vampiress Dress
    { 97, 3106 }, // Ghost Costume
    { 97, 14000 }, // Stone Demon Statue
    { 100, 7130 }, // Growmoji Ghost
    { 100, 14870 }, // Vampire Bed
    { 101, 3110 }, // Cape Tatters
};

inline constexpr swap_prize GROWGANOTH_GUARANTEED[] = {
    { 1950, 4152 }, // Growley Motorcycle -> Apocalypse Steed
    { 2722, 3114 }, // Golden Aura -> Black Aura
    { 910, 1250 }, // Reanimator Remote -> Bride Of Reanimator Remote
    { 11046, 11314 }, // Hydro Cannon -> Cauldron Cannon
    { 94, 3108 }, // Sword -> Chainsaw Hand
    { 604, 3108 }, // Golden Sword -> Chainsaw Hand
    { 2636, 3108 }, // Rapier -> Chainsaw Hand
    { 2908, 3108 }, // Carrot Sword -> Chainsaw Hand
    { 274, 1956 }, // Freeze Wand -> Chaos Cursed Wand
    { 276, 1956 }, // Fire Wand -> Chaos Cursed Wand
    { 6300, 7102 }, // Dancemaster's Crown -> Conquest's Helm
    { 10506, 14864 }, // Spruce Goose -> Count Duckula
    { 10730, 11332 }, // Halfling House -> Corrupted Castle
    { 10734, 11336 }, // Halfling House Door -> Corrupted Castle Door
    { 10732, 11334 }, // Halfling House Roof -> Corrupted Castle Roof
    { 6176, 9042 }, // Gibbet -> Creepy Caged Doll
    { 3040, 3100 }, // Goldenrod -> Cursed Fishing Rod
    { 11666, 12414 }, // Golden Heartbreak Wings -> Cursed Heartbreak Wings
    { 6144, 7104 }, // Aurora Wings -> Dark Aurora Wings
    { 7998, 9048 }, // Fairy -> Dark Fairy Pendant
    { 1162, 3126 }, // Forcefield -> Dark Magic Barrier
    { 9322, 10184 }, // Golden Sunset Cape -> Dark Sunset Cape
    { 7696, 10186 }, // Draconic Rocket Parasol -> Darkest Skull Parasol
    { 1474, 1990 }, // Eggs Benedict -> Deadly Spider
    { 1506, 1968 }, // Medical Scarf -> Death's Scarf
    { 2386, 4166 }, // Heavenly Scythe -> Death's Scythe
    { 9364, 10206 }, // Dwarven Mining Helm -> Demogorgon Mask
    { 10576, 11322 }, // Draconic Soul Aura -> Demonic Soul Aura
    { 4960, 5208 }, // Megalodon -> Demon Megalodon
    { 6196, 9056 }, // Guild Night Stallion -> Demon Night Stallion
    { 4326, 7122 }, // Plague Doctor Mask -> Demon Plague Doctor Mask
    { 2860, 4172 }, // Cow Skull -> Demonic Skull
    { 2268, 4172 }, // Crystal Skull -> Demonic Skull
    { 1114, 4156 }, // Dragon Tail -> Devil Tail
    { 362, 1234 }, // Angel Wings -> Devil Wing Fragment
    { 11574, 12772 }, // Digital Pet Block -> Digital Monster Block
    { 4334, 5250 }, // Spare Body Part -> Doll Head Part
    { 1408, 5254 }, // Party Pants -> Doll Legs Part
    { 4338, 5252 }, // Limb Connector -> Doll Torso Part
    { 3288, 4138 }, // Steampunk Corset -> Doompunk Corset
    { 3296, 4146 }, // Steampunk Leggings -> Doompunk Leggings
    { 3290, 4140 }, // Steampunk Skirt -> Doompunk Skirt
    { 3292, 4142 }, // Steampunk Top Hat -> Doompunk Top Hat
    { 3298, 4148 }, // Steampunk Trenchcoat -> Doompunk Trenchcoat
    { 3294, 4144 }, // Steampunk Waistcoat -> Doompunk Waistcoat
    { 900, 2000 }, // Dragon Hand -> Dragon Bone
    { 7754, 2000 }, // Emergency Dragon Claw -> Dragon Bone
    { 7136, 2000 }, // Ethereal Rainbow Dragon -> Dragon Bone
    { 1576, 2000 }, // Fiesta Dragon -> Dragon Bone
    { 7752, 2000 }, // Gourmet Dragon Claw -> Dragon Bone
    { 1378, 2000 }, // Ice Dragon Hand -> Dragon Bone
    { 7758, 2000 }, // Prehistoric Dragon Claw -> Dragon Bone
    { 7760, 2000 }, // Star Dragon Claw -> Dragon Bone
    { 7748, 2000 }, // Super-Dragon Mask -> Dragon Bone
    { 1746, 1960 }, // Fuel Pack -> Ecto Pack
    { 5018, 5210 }, // Riding Chicken -> El Pollo Diablo
    { 1252, 1948 }, // Magnifying Glass -> Electro Magnifying Glass
    { 1190, 1214 }, // Black Cat Leash -> Familiar Leash
    { 2868, 7100 }, // White Fury -> Famine's Steed
    { 12900, 13974 }, // Welcome To Growtopia Sign -> Gates Motel Sign
    { 11638, 12780 }, // Dumplings Hat -> Ghost Dumplings Hat
    { 11534, 12416 }, // Growby -> Growmlin
    { 13784, 13988 }, // Roughed-up Anime Hair -> Handsome Vampire Hair
    { 1830, 1966 }, // Harvester -> Harvester Of Sorrows
    { 920, 1962 }, // Chemical B -> Haunted Chemical
    { 914, 1962 }, // Chemical G -> Haunted Chemical
    { 918, 1962 }, // Chemical P -> Haunted Chemical
    { 916, 1962 }, // Chemical R -> Haunted Chemical
    { 924, 1962 }, // Chemical Y -> Haunted Chemical
    { 922, 1962 }, // Mysterious Chemical -> Haunted Chemical
    { 2206, 1962 }, // Radioactive Chemical -> Haunted Chemical
    { 4444, 1962 }, // Synthetic Chemical -> Haunted Chemical
    { 2038, 1962 }, // Unearthly Chemical -> Haunted Chemical
    { 3556, 4186 }, // Dark Cave Background -> Haunted Darkness
    { 762, 4190 }, // Password Door -> Haunted Door
    { 3818, 10192 }, // Portrait -> Haunted Portrait
    { 3556, 4188 }, // Dark Cave Background -> Haunted Window
    { 366, 4136 }, // Heartbow -> Heatbow
    { 9262, 10212 }, // Raver Hair -> Infested Hair
    { 1294, 5236 }, // Hospital Door -> Iron Maiden
    { 1242, 5216 }, // Scrub Cap -> Killer Doctor's Cap
    { 1244, 5218 }, // Scrub Mask -> Killer Doctor's Face Mask
    { 1248, 5220 }, // Scrub Pants -> Killer Doctor's Pants
    { 1246, 5214 }, // Scrub Top -> Killer Doctor's Smock
    { 7028, 12396 }, // Blue Kimono -> Kuchisake Kimono
    { 7030, 12396 }, // Orange Kimono -> Kuchisake Kimono
    { 7026, 12396 }, // Pink Kimono -> Kuchisake Kimono
    { 3016, 4248 }, // Fishing Fly -> Lesser Otherworldly Bait
    { 5528, 4248 }, // Mega-Pellet Bait -> Lesser Otherworldly Bait
    { 3018, 4248 }, // Shrimp Lure -> Lesser Otherworldly Bait
    { 5526, 4248 }, // Uranium Glowing Lure -> Lesser Otherworldly Bait
    { 242, 1212 }, // World Lock -> Lock of Black Fur
    { 2972, 4182 }, // Spikey Anime Hair -> Malevolent Hair
    { 14234, 14866 }, // Golden Mobile Suit Wings -> Maniacal Mobile Suit Wings
    { 3014, 4246 }, // Salmon Eggs -> Minor Otherworldly Bait
    { 3012, 4246 }, // Shiny Flashy Thing -> Minor Otherworldly Bait
    { 2914, 4246 }, // Wiggly Worm -> Minor Otherworldly Bait
    { 1460, 1970 }, // Golden Angel Wings -> Nightmare Devil Wings
    { 2392, 9114 }, // Teeny Golden Wings -> Nightmare Teeny Devil Wings
    { 3218, 3098 }, // Candy Cane Bait -> Otherworldly Bait
    { 3020, 3098 }, // Whizmo Gizmo -> Otherworldly Bait
    { 3792, 5244 }, // Glowstick -> Plastic Ghost
    { 10634, 11318 }, // Golden Silk Scarf -> Possessing Scarf
    { 1198, 5256 }, // Pumpkin Block -> Pumpkin Candy
    { 8468, 10232 }, // Howly Hat -> Reanimated Howly Hat
    { 2984, 3118 }, // Riding War Wolf -> Riding Demon Dog
    { 11238, 13968 }, // Fall Wings -> Scorched Wings
    { 4360, 10194 }, // Sales Shades -> Shady Sales Shades
    { 10148, 12418 }, // Harvest Shawl -> Shawl of Shadows
    { 412, 4192 }, // Sheet Music: Blank -> Sheet Music: Spooky
    { 5012, 1178 }, // Flaming Horsie -> Skeletal Horsie
    { 1018, 1178 }, // Tiny Appaloosa -> Skeletal Horsie
    { 592, 1178 }, // Tiny Horsie -> Skeletal Horsie
    { 10406, 11316 }, // Staff of Deepest Winter -> Skull of Burning Horrors
    { 10652, 12420 }, // Love Charged Hands -> Skull Surged Veins
    { 882, 1232 }, // Butterfly Leash -> Sonar Bracelet
    { 1934, 3124 }, // Orbs Of Elixir -> Soul Orb
    { 10626, 11312 }, // Rose Rifle -> Spider Sniper
    { 6160, 9040 }, // Royal Canopy Bed -> Spooky Bed
    { 3794, 10190 }, // Display Shelf -> Spooky Display Shelf
    { 13136, 13970 }, // Golden Stained Glass Scepter -> Spooky Stained Glass Scepter
    { 8018, 9034 }, // S.P.I.D.E.R. Legs -> Tarantula Legs
    { 2390, 3122 }, // Teeny Angel Wings -> Teeny Wing Fragment
    { 5246, 9050 }, // Totally Harmless Doll -> Totally Harmless Doll Head
    { 5246, 9054 }, // Totally Harmless Doll -> Totally Harmless Doll Pants
    { 5246, 9052 }, // Totally Harmless Doll -> Totally Harmless Doll Shirt
    { 6798, 7126 }, // Growmoji Face Mask -> Tragicomic Mask
    { 9722, 10200 }, // Space Dirt Background -> Twisted Wood Planks
    { 9724, 10200 }, // Space Junk Background -> Twisted Wood Planks
    { 9388, 10234 }, // Dwarven Wall -> Twisted Wooden Block
    { 4732, 7124 }, // Red Brimmed Hat -> Vampire Hunter Hat
    { 10804, 11320 }, // Waay Chivo Mask -> Waay Chivo Skull
    { 932, 1210 }, // Weather Machine - Sunny -> Weather Machine - Spooky
    { 8836, 1210 }, // Weather Machine - Stargazing -> Weather Machine - Spooky
};

/* Most common first */
inline constexpr event_prize WOLF_PRIZES[] = {
    { 124, 1 }, // Red Coat
    { 1188, 1 }, // Wolfman Mask
    { 4346, 1 }, // Fuzzy Pants
    { 8544, 1 }, // Vile Vial - Lupus
    { 2996, 3 }, // Wolf Totem
    { 4342, 5 }, // Massive Fang
    { 3136, 5 }, // Wolfy Block
    { 10082, 1 }, // Tousled Hair
    { 12486, 1 }, // Snow Goggles
    { 13696, 1 }, // Hot Dog Hat
    { 13754, 1 }, // Jujutsu Hair
    { 13760, 1 }, // Jujutsu Shirt
    { 13756, 1 }, // Jujutsu Pants
    { 13758, 1 }, // Jujutsu Scarf
    { 13762, 1 }, // Jujutsu Shoes
    { 13690, 1 }, // Weather Machine - Black Hole
    { 4352, 1 }, // Wolf Gate
};
