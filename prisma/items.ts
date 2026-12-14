/**
 * OldGrowtopia item catalogue: the hand-priced items.
 *
 * Every item here is a real Growtopia item, and each has a real game sprite
 * ("<Name> Sprites.png") on the Growtopia Wiki. `name` matches the wiki name
 * exactly; scripts/fetch-sprites.mjs downloads the sprite by that name.
 *
 * priceWl : approximate market value (World Lock)
 * rarity  : Growtopia rarity value (0 = no rarity)
 * volatility : daily volatility, used to generate price history
 */
export type ItemSeed = {
  slug: string;
  name: string;
  category: string;
  rarity: number;
  priceWl: number;
  volatility: number;
  color: string;
  glyph: string;
  description: string;
};

export const ITEMS: ItemSeed[] = [
  /* ------------------------------------------------------------- LOCK */
  { slug: "world-lock", name: "World Lock", category: "Lock", rarity: 0, priceWl: 1, volatility: 0.002, color: "#4ea1ff", glyph: "WL", description: "The game's basic currency. Locks a whole world and protects its ownership." },
  { slug: "small-lock", name: "Small Lock", category: "Lock", rarity: 0, priceWl: 1, volatility: 0.005, color: "#7d90a3", glyph: "SL", description: "Protects a small part of a world. A new player's first lock." },
  { slug: "big-lock", name: "Big Lock", category: "Lock", rarity: 0, priceWl: 3, volatility: 0.012, color: "#8fa3b8", glyph: "BIG", description: "Protects medium-sized areas. A 48-block protection area." },
  { slug: "huge-lock", name: "Huge Lock", category: "Lock", rarity: 0, priceWl: 6, volatility: 0.014, color: "#a3b7cc", glyph: "HUG", description: "Locks large areas in one go. The pick for big builds." },
  { slug: "builders-lock", name: "Builders Lock", category: "Lock", rarity: 0, priceWl: 9, volatility: 0.02, color: "#f5a623", glyph: "BUI", description: "Lets chosen players build and keeps everyone else out." },
  { slug: "guild-lock", name: "Guild Lock", category: "Lock", rarity: 120, priceWl: 45, volatility: 0.025, color: "#c084fc", glyph: "GLD", description: "A special lock for guild worlds. Gives guild members shared access." },
  { slug: "ecto-lock", name: "Ecto-Lock", category: "Lock", rarity: 180, priceWl: 380, volatility: 0.03, color: "#4ade80", glyph: "ECT", description: "A ghostly lock from the Halloween event. Limited supply." },
  { slug: "emerald-lock", name: "Emerald Lock", category: "Lock", rarity: 240, priceWl: 1250, volatility: 0.026, color: "#10b981", glyph: "EML", description: "Emerald lock. One of the rare locks collectors chase." },
  { slug: "blood-dragon-lock", name: "Blood Dragon Lock", category: "Lock", rarity: 300, priceWl: 2600, volatility: 0.028, color: "#dc2626", glyph: "BDL", description: "Blood dragon lock. A must for dragon-themed worlds." },

  /* ------------------------------------------------------------ WINGS */
  { slug: "fairy-wings", name: "Fairy Wings", category: "Wings", rarity: 20, priceWl: 12, volatility: 0.035, color: "#f9a8d4", glyph: "FW", description: "Fairy wings. Cheap and cute, a new player's first wings." },
  { slug: "aqua-wings", name: "Aqua Wings", category: "Wings", rarity: 35, priceWl: 22, volatility: 0.035, color: "#38bdf8", glyph: "AQ", description: "Water-themed wings. Popular in sea worlds." },
  { slug: "angel-wings", name: "Angel Wings", category: "Wings", rarity: 61, priceWl: 30, volatility: 0.035, color: "#e8eef5", glyph: "AW", description: "The classic double-jump wings. One of the most traded items." },
  { slug: "neon-wings", name: "Neon Wings", category: "Wings", rarity: 80, priceWl: 65, volatility: 0.04, color: "#22d3ee", glyph: "NW", description: "Neon wings that glow in the dark. A favourite of rave worlds." },
  { slug: "crimson-eagle-wings", name: "Crimson Eagle Wings", category: "Wings", rarity: 110, priceWl: 115, volatility: 0.032, color: "#ef4444", glyph: "CEW", description: "Crimson eagle wings. They stand out with their wide wingspan." },
  { slug: "bling-wings", name: "Bling Wings", category: "Wings", rarity: 130, priceWl: 145, volatility: 0.035, color: "#fbbf24", glyph: "BW", description: "Golden, glittering wings. The fastest way to show off your wealth." },
  { slug: "ghoulish-wings", name: "Ghoulish Wings", category: "Wings", rarity: 160, priceWl: 185, volatility: 0.045, color: "#a3e635", glyph: "GW", description: "Halloween wings. Their price can double during the season." },
  { slug: "flamingo-wings", name: "Flamingo Wings", category: "Wings", rarity: 170, priceWl: 210, volatility: 0.038, color: "#fb7185", glyph: "FLW", description: "Flamingo wings. A beloved reward of summer events." },
  { slug: "zodiac-wings", name: "Zodiac Wings", category: "Wings", rarity: 220, priceWl: 390, volatility: 0.03, color: "#818cf8", glyph: "ZW", description: "Zodiac-themed wings. Handed out during New Year events." },
  { slug: "dark-aurora-wings", name: "Dark Aurora Wings", category: "Wings", rarity: 260, priceWl: 540, volatility: 0.03, color: "#7c3aed", glyph: "DAW", description: "Dark wings that recall the northern lights. Animated and rare." },
  { slug: "phoenix-wings", name: "Phoenix Wings", category: "Wings", rarity: 300, priceWl: 780, volatility: 0.028, color: "#f97316", glyph: "PW", description: "Phoenix wings. The most sought-after piece of the Phoenix set." },
  { slug: "valkyries-wings", name: "Valkyrie's Wings", category: "Wings", rarity: 330, priceWl: 980, volatility: 0.026, color: "#e2e8f0", glyph: "VW", description: "Valkyrie wings. The peak of the Norse mythology set." },
  { slug: "mosquito-kings-wings", name: "Mosquito King's Wings", category: "Wings", rarity: 380, priceWl: 1650, volatility: 0.03, color: "#84cc16", glyph: "MKW", description: "The Mosquito King's wings. Made in very limited numbers." },

  /* ----------------------------------------------------------- WEAPON */
  { slug: "burnished-sword", name: "Burnished Sword", category: "Weapon", rarity: 45, priceWl: 45, volatility: 0.035, color: "#cbd5e1", glyph: "BS", description: "A polished sword. The starter weapon of PvP worlds." },
  { slug: "shamrock-shuriken", name: "Shamrock Shuriken", category: "Weapon", rarity: 70, priceWl: 60, volatility: 0.045, color: "#22c55e", glyph: "SS", description: "Shamrock shuriken. A St. Patrick's event classic." },
  { slug: "sun-shooter-bow", name: "Sun Shooter Bow", category: "Weapon", rarity: 120, priceWl: 135, volatility: 0.034, color: "#fcd34d", glyph: "SB", description: "A bow that shoots sun arrows. A summer event reward." },
  { slug: "bow-of-the-rainbow", name: "Bow of the Rainbow", category: "Weapon", rarity: 175, priceWl: 265, volatility: 0.03, color: "#a78bfa", glyph: "BR", description: "Rainbow bow. Known for its colourful trail effect." },
  { slug: "eldritch-crossbow", name: "Eldritch Crossbow", category: "Weapon", rarity: 230, priceWl: 430, volatility: 0.03, color: "#6366f1", glyph: "EC", description: "An ancient crossbow. Part of the dark-themed sets." },
  { slug: "staff-of-the-deep", name: "Staff of the Deep", category: "Weapon", rarity: 270, priceWl: 620, volatility: 0.028, color: "#0ea5e9", glyph: "SD", description: "Staff of the deep. Gives a special effect underwater." },
  { slug: "neptunes-trident", name: "Neptune's Trident", category: "Weapon", rarity: 310, priceWl: 880, volatility: 0.027, color: "#06b6d4", glyph: "NT", description: "Neptune's trident. The strongest piece of the sea set." },
  { slug: "phoenix-sword", name: "Phoenix Sword", category: "Weapon", rarity: 350, priceWl: 1150, volatility: 0.026, color: "#ea580c", glyph: "PS", description: "Phoenix sword. Leaves a trail of flame on every hit." },
  { slug: "hands-of-the-void", name: "Hands of the Void", category: "Weapon", rarity: 420, priceWl: 2300, volatility: 0.025, color: "#4c1d95", glyph: "HV", description: "Hands of the void. One of the most expensive legendary hand items." },

  /* -------------------------------------------------------------- FACE */
  { slug: "growmoji-cool-shades-mask", name: "Growmoji Cool Shades Mask", category: "Face", rarity: 30, priceWl: 25, volatility: 0.04, color: "#fde047", glyph: "GCS", description: "Growmoji shades mask. Comes from the chat event." },
  { slug: "troll-mask", name: "Troll Mask", category: "Face", rarity: 40, priceWl: 38, volatility: 0.04, color: "#a3a3a3", glyph: "TM", description: "Troll mask. A must for pranksters." },
  { slug: "cow-mask", name: "Cow Mask", category: "Face", rarity: 50, priceWl: 42, volatility: 0.038, color: "#f5f5f4", glyph: "CM", description: "Cow mask. A farm-world classic." },
  { slug: "owl-mask", name: "Owl Mask", category: "Face", rarity: 90, priceWl: 75, volatility: 0.035, color: "#b45309", glyph: "OM", description: "Owl mask. Used in night-themed sets." },
  { slug: "cyber-punk-mask", name: "Cyber Punk Mask", category: "Face", rarity: 150, priceWl: 160, volatility: 0.034, color: "#f472b6", glyph: "CPM", description: "Cyberpunk mask. The face of neon worlds." },
  { slug: "gem-mask", name: "Gem Mask", category: "Face", rarity: 240, priceWl: 330, volatility: 0.03, color: "#22d3ee", glyph: "GM", description: "Gem mask. Sparkles in the light." },
  { slug: "moon-watcher-mask", name: "Moon Watcher Mask", category: "Face", rarity: 280, priceWl: 490, volatility: 0.03, color: "#94a3b8", glyph: "MWM", description: "Moon watcher mask. A Mooncake event reward." },

  /* -------------------------------------------------------------- HAT */
  { slug: "turtle-hat", name: "Turtle Hat", category: "Hat", rarity: 25, priceWl: 18, volatility: 0.04, color: "#16a34a", glyph: "TH", description: "Turtle hat. A cute, cheap accessory." },
  { slug: "raccoon-hat", name: "Raccoon Hat", category: "Hat", rarity: 65, priceWl: 55, volatility: 0.036, color: "#78716c", glyph: "RH", description: "Raccoon hat. Part of the forest-themed sets." },
  { slug: "howly-hat", name: "Howly Hat", category: "Hat", rarity: 105, priceWl: 95, volatility: 0.035, color: "#64748b", glyph: "HH", description: "Howling wolf hat. Popular on full-moon nights." },
  { slug: "golden-leprechaun-hat", name: "Golden Leprechaun Hat", category: "Hat", rarity: 200, priceWl: 250, volatility: 0.04, color: "#eab308", glyph: "GLH", description: "Golden leprechaun hat. A rare piece of the St. Patrick's set." },
  { slug: "mooncake-hat", name: "Mooncake Hat", category: "Hat", rarity: 220, priceWl: 310, volatility: 0.035, color: "#fb923c", glyph: "MH", description: "Mooncake hat. From the autumn event." },
  { slug: "phoenix-hair", name: "Phoenix Hair", category: "Hat", rarity: 320, priceWl: 920, volatility: 0.027, color: "#f97316", glyph: "PH", description: "Phoenix hair. Completes the Phoenix set." },
  { slug: "phoenix-crown", name: "Phoenix Crown", category: "Hat", rarity: 360, priceWl: 1450, volatility: 0.026, color: "#fbbf24", glyph: "PC", description: "Phoenix crown. The most splendid piece of the set." },
  { slug: "crown-of-the-cosmos", name: "Crown of the Cosmos", category: "Hat", rarity: 450, priceWl: 3400, volatility: 0.024, color: "#8b5cf6", glyph: "COC", description: "Crown of the cosmos. One of the rarest head items on the server." },

  /* --------------------------------------------------------------- PET */
  { slug: "cuddly-fox", name: "Cuddly Fox", category: "Pet", rarity: 85, priceWl: 80, volatility: 0.036, color: "#fb923c", glyph: "CF", description: "A cute fox. Ideal as a first pet that follows you around." },
  { slug: "unicorn", name: "Unicorn", category: "Pet", rarity: 190, priceWl: 270, volatility: 0.032, color: "#f0abfc", glyph: "UNI", description: "Unicorn. Leaves a rainbow trail as it walks." },
  { slug: "mighty-tiger", name: "Mighty Tiger", category: "Pet", rarity: 250, priceWl: 520, volatility: 0.03, color: "#f59e0b", glyph: "MT", description: "Mighty tiger. The New Year event's mount reward." },
  { slug: "riding-bull", name: "Riding Bull", category: "Pet", rarity: 275, priceWl: 720, volatility: 0.029, color: "#b91c1c", glyph: "RB", description: "A rideable bull. Gives a speed bonus." },
  { slug: "riding-gorilla", name: "Riding Gorilla", category: "Pet", rarity: 295, priceWl: 930, volatility: 0.028, color: "#57534e", glyph: "RG", description: "A rideable gorilla. A strong, showy mount." },
  { slug: "greg-the-octopus", name: "Greg, The Octopus", category: "Pet", rarity: 340, priceWl: 1350, volatility: 0.028, color: "#c026d3", glyph: "GRG", description: "Greg the octopus. Has a special animation underwater." },
  { slug: "chaos-dragon", name: "Chaos Dragon", category: "Pet", rarity: 400, priceWl: 2700, volatility: 0.026, color: "#7f1d1d", glyph: "CD", description: "Chaos dragon. The strongest mount of the dragon set." },
  { slug: "pet-blood-dragon", name: "Pet Blood Dragon", category: "Pet", rarity: 430, priceWl: 3500, volatility: 0.025, color: "#dc2626", glyph: "PBD", description: "Blood dragon. Only a handful exist on the server." },
  { slug: "riding-phoenix", name: "Riding Phoenix", category: "Pet", rarity: 470, priceWl: 4400, volatility: 0.024, color: "#ea580c", glyph: "RP", description: "A rideable phoenix. Flight and flame effects in one." },
  { slug: "morty-the-diamond-elephant", name: "Morty the Diamond Elephant", category: "Pet", rarity: 520, priceWl: 6800, volatility: 0.022, color: "#67e8f9", glyph: "MDE", description: "Morty the diamond elephant. The top of the collection, the rarest pet." },

  /* ----------------------------------------------------------- MACHINE */
  { slug: "weather-machine-sunny", name: "Weather Machine - Sunny", category: "Machine", rarity: 95, priceWl: 90, volatility: 0.03, color: "#facc15", glyph: "WMS", description: "Makes the world's weather sunny. The most basic weather machine." },
  { slug: "weather-machine-night", name: "Weather Machine - Night", category: "Machine", rarity: 130, priceWl: 155, volatility: 0.03, color: "#334155", glyph: "WMN", description: "Turns the world to night. A must for neon worlds." },
  { slug: "weather-machine-snowy", name: "Weather Machine - Snowy", category: "Machine", rarity: 155, priceWl: 205, volatility: 0.032, color: "#e0f2fe", glyph: "WMW", description: "Makes it snow. Its price rises during winter events." },
  { slug: "karaoke-machine", name: "Karaoke Machine", category: "Machine", rarity: 185, priceWl: 265, volatility: 0.03, color: "#ec4899", glyph: "KM", description: "Karaoke machine. The centre of party worlds." },
  { slug: "slot-machine", name: "Slot Machine", category: "Machine", rarity: 210, priceWl: 350, volatility: 0.034, color: "#f43f5e", glyph: "SM", description: "Slot machine. The cornerstone of casino worlds." },
  { slug: "science-station", name: "Science Station", category: "Machine", rarity: 245, priceWl: 490, volatility: 0.03, color: "#14b8a6", glyph: "SCI", description: "Science station. Used in crafting chains." },
  { slug: "dna-processor", name: "DNA Processor", category: "Machine", rarity: 290, priceWl: 720, volatility: 0.028, color: "#a855f7", glyph: "DNA", description: "DNA processor. Plays a key role in making pets." },
  { slug: "mining-mech", name: "Mining Mech", category: "Machine", rarity: 370, priceWl: 1550, volatility: 0.026, color: "#f59e0b", glyph: "MM", description: "Mining mech. Greatly increases block-breaking speed." },
  { slug: "infinity-weather-machine", name: "Infinity Weather Machine", category: "Machine", rarity: 500, priceWl: 5600, volatility: 0.022, color: "#8b5cf6", glyph: "IWM", description: "Infinity weather machine. Contains every weather." },

  /* ------------------------------------------------------------- BLOCK */
  { slug: "dirt", name: "Dirt", category: "Block", rarity: 1, priceWl: 1, volatility: 0.008, color: "#78350f", glyph: "DT", description: "The block where everything starts. Easy to dig, plenty of seeds." },
  { slug: "grass", name: "Grass", category: "Block", rarity: 2, priceWl: 1, volatility: 0.01, color: "#4d7c0f", glyph: "GR", description: "Grass block. The default cover of a world's surface." },
  { slug: "sand", name: "Sand", category: "Block", rarity: 5, priceWl: 1, volatility: 0.012, color: "#fde68a", glyph: "SN", description: "Sand block. The basis of desert and beach worlds." },
  { slug: "lava", name: "Lava", category: "Block", rarity: 4, priceWl: 1, volatility: 0.015, color: "#ea580c", glyph: "LV", description: "Burns you the moment you touch it. A trap-world classic." },
  { slug: "bedrock", name: "Bedrock", category: "Block", rarity: 3, priceWl: 2, volatility: 0.012, color: "#475569", glyph: "BR", description: "A solid block that takes very long to break." },
  { slug: "ice", name: "Ice", category: "Block", rarity: 8, priceWl: 2, volatility: 0.018, color: "#bae6fd", glyph: "IC", description: "Ice block. You slide along on top of it." },
  { slug: "bricks", name: "Bricks", category: "Block", rarity: 6, priceWl: 2, volatility: 0.014, color: "#b91c1c", glyph: "BK", description: "Brick block. A must for build worlds." },
  { slug: "chandelier", name: "Chandelier", category: "Block", rarity: 18, priceWl: 3, volatility: 0.025, color: "#fbbf24", glyph: "CH", description: "Chandelier. Farmable, used as decoration in fancy worlds." },
  { slug: "crystal-block", name: "Crystal Block", category: "Block", rarity: 35, priceWl: 5, volatility: 0.025, color: "#67e8f9", glyph: "CB", description: "Crystal block. A transparent surface that refracts light." },
  { slug: "shining-block", name: "Shining Block", category: "Block", rarity: 75, priceWl: 14, volatility: 0.03, color: "#fef08a", glyph: "SHB", description: "Shining block. Gives off its own light, ideal for lighting." },
];
