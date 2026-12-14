#pragma once

/*
  MOD ITEMS - the mod lists of the Growtopia wiki (all slots).
    - DOUBLE_JUMP_ITEMS : "Mods/Double Jump" - 0x02 in the character state
    - PUNCH_DAMAGE_ITEMS: "Mods/Punch Damage" (Enhanced Digging) - blocks
                          break one hit earlier
  https://growtopia.fandom.com/wiki/Mods - 2026-09-30.

  The `added` / `removed` texts are the mod messages Growtopia writes to the
  console when you put on / take off an item:
    "<added> (`$<label>`` mod added)"

  Generated file; do not edit by hand, regenerate the list from the wiki.
*/

struct playmod_item
{
    short id;
    const char *label;
    const char *added;
    const char *removed;
};

inline constexpr playmod_item DOUBLE_JUMP_ITEMS[] = {
    { 156, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Fairy Wings
    { 350, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Heroman Cape
    { 362, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Angel Wings
    { 678, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Crimson Eagle Wings
    { 736, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Play Wings
    { 818, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Ripper Wings
    { 820, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Seil's Magic Orbs
    { 1166, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Vampire Cape
    { 1206, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Devil Wings
    { 1460, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Golden Angel Wings
    { 1550, "Double Jump: Bubble Wings", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Bubble Wings
    { 1574, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Parrot Wings
    { 1672, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Rainbow Wings
    { 1674, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Phoenix Wings
    { 1738, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Crystal Cape
    { 1780, "Legendary!", "You are piloting a legendary robot suit.", "You feel naked." }, // Legendbot-009
    { 1784, "Double Jump", "You can jump in mid-air! It's like flying, but less", "Gravity - it's the law." }, // Legendary Wings
    { 1824, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Autumn Wings
    { 1934, "Double Jump", "", "Gravity - it's the law." }, // Orbs Of Elixir
    { 1936, "Double Jump: Blazing Electro Wings", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Blazing Electro Wings
    { 1938, "Double Jump", "You can jump in mid-air It's like flying, but less", "Gravity - it's the law" }, // Diamond Wings
    { 1958, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Genuine Rings
    { 1970, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Nightmare Devil Wings
    { 2158, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Red
    { 2160, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Blue
    { 2162, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Green
    { 2164, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Purple
    { 2166, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Black
    { 2168, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Gold
    { 2254, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Red Crystal Wings
    { 2256, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Blue Crystal Wings
    { 2258, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Green Crystal Wings
    { 2260, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Purple Crystal Wings
    { 2262, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Golden Crystal Wings
    { 2264, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Aqua Crystal Wings
    { 2390, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Teeny Angel Wings
    { 2392, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Teeny Golden Wings
    { 2438, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Emerald
    { 2538, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Pink
    { 2642, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Cape of Shadows
    { 2722, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Golden Aura
    { 2778, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Pineapple
    { 3104, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Flaming Cape
    { 3112, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Inside-Out Vampire Cape
    { 3114, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Black Aura
    { 3120, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Teeny Devil Wings
    { 3134, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Wolf Spirit
    { 3144, "Double Jump!", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Cosmic Cape
    { 3442, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Riding Bumblebee
    { 3512, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Saturday Wings
    { 3858, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Super Cape - Autumn
    { 4184, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Riding Raven
    { 4412, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Pegasus
    { 4414, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Golden Pegasus
    { 4534, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Golden Razor Wings
    { 4628, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Kudo's Carriage
    { 4970, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Pink Aura
    { 4972, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Blue Aura
    { 4986, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Inside-Out Devil Wings
    { 5020, "Prismatic Aura", "Shiny rainbow fashion star growtopian!", "Aw, back to your dull self." }, // Prismatic Aura
    { 5322, "Zephyr Helm", "Ha! You have a helm fit for a king!", "You don't like to be the king?" }, // Zephyr Helm
    { 5738, "Double Jump - Rainbow Crystal Cloak", "You're somewhere over the rainbow.", "I guess dreams only come true for others, not you." }, // Rainbow Cape
    { 5754, "Double Jump: Draconic Wings", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Draconic Wings
    { 6004, "Spirit Form", "You are one with your spirit animal!", "Back to the realm of the living!" }, // Bear Spirit
    { 6144, "Aurora!", "These are some fine looking wings!", "Now why would you do that?!" }, // Aurora Wings
    { 6284, "Flame On!", "Aural Flames surround you!", "Flames extinguished!" }, // Flaming Aura
    { 6334, "Double Jump: Chimera Wings!", "You can double jump! It's like flying but not!", "Your feet are back on the ground!" }, // Danieldd's Chimera Wings
    { 6694, "Super Utility Wings!", "Nooooo, you're back to normal!", "The flying hero or the fly?" }, // Super Utility Wings
    { 6758, "Hoveration!", "This cloak is amazing!", "Back in the closet you go!" }, // Cloak of Hoveration
    { 6818, "Night", "Phew, the moonlight is back!", "Where did the moonlight go?" }, // Nightwings
    { 6842, "Caw Caw!", "Protect the crown jewels!", "Where did my wings go?" }, // Raven Wings
    { 7084, "Double Jump: Assassin's Cape", "Have faith!", "Faith no more!" }, // Ezio's Cape
    { 7104, "Double-Jump: Dark Aurora!", "Those are some evil-lookin' wings!", "Now why would you do that?!" }, // Dark Aurora Wings
    { 7150, "Double Jump", "", "" }, // Stone Gargoyle Wings
    { 7196, "Double Jump: Butterfly", "How royal!", "Commoner!" }, // Monarch Butterfly Wings
    { 7304, "Double Jump: Tiger", "Tiger uppercut!", "No more tiger powers!" }, // Tiger Spirit
    { 7350, "Double-Jump: Gobble-Gobbble!", "Gobble-Gobbble-Gobbble", "No feathers for you!" }, // Turkey Wings
    { 7414, "Double Jump: Chipmunk", "What a cheeky chipmunk you have!", "Where did he go?" }, // Chipmunk
    { 7416, "Double-Jump: Snow Leopard", "I thought I saw a puddy cat!", "Bad cat!" }, // Snow Leopard Tail
    { 7502, "Double Jump", "OVEROLL says \"rollover!\"", "Your wings rolled away!" }, // OVEROLL's Wings
    { 7582, "Double-Jump: Robotic!", "Fuelled for lift off!", "Under maintenance!" }, // Robotic MK.IV Wings
    { 7584, "Jump: Enchantment Mod", "You've been enchanted!", "The enchantment has worn off!" }, // Sprite's Robe
    { 7648, "Double Jump: Odin's Ravens", "Rise with wings of Thought and Memory!", "You are slowly going insane!" }, // Huginn and Muninn - Odin's Ravens
    { 7670, "Double-Jump: Speakers", "Feel the rhythm, feel the beat!", "Muted!" }, // Floating Speakers
    { 7676, "Double Jump: Shield", "Hot air rises!", "Don't get burninated!" }, // Dragon Warrior's Shield - Crimson
    { 7678, "Double Jump: Shield", "Hot air rises!", "Don't get burninated!" }, // Dragon Warrior's Shield - Purple
    { 7680, "Double Jump: Shield", "Hot air rises!", "Don't get burninated!" }, // Dragon Warrior's Shield - Silver
    { 7682, "Double Jump: Shield", "Hot air rises!", "Don't get burninated!" }, // Dragon Warrior's Shield - Diamond
    { 7696, "Double-Jump & Slow-Fall: Rocket", "Rocket propelled parasol!", "Where did it go?" }, // Draconic Rocket Parasol
    { 7734, "Double Jump: Legendary Dragon Knight's Wings", "Legendary dragon warrior!", "Better not get burninated!" }, // Legendary Dragon Knight's Wings
    { 7834, "Double Jump: Heart", "Glowing with love!", "Your love has gone!" }, // Stained Glass Heartwings
    { 7910, "Double-Jump: Eagle", "Let the eagle guide you!", "No more eagle powers!" }, // Eagle Spirit
    { 7914, "Double Jump", "What graceful wings you have!", "Where did my wings go?" }, // Condor Wings
    { 7916, "Double-Jump: Aim High", "Hooah!", "Back in the hangar!" }, // Airplane Wings
    { 8024, "Double-Jump: Magical Energy!", "Aural energy!", "The aura faded away!" }, // Purple Aura
    { 8026, "Double-Jump: Magical Energy!", "Aural energy!", "The aura faded away!" }, // Green Aura
    { 8194, "Double Jump", "Feel the glow!", "Dark, darkest, darker still!" }, // Glowy Cape
    { 8286, "Double Jump", "You can jump in mid-air! It's like flying, but less.", "Gravity - it's the law." }, // Da Vinci Wings
    { 8302, "Double-Jump: Steampunked", "Steam power!", "Run out of steam!" }, // Steampunk Wings
    { 8308, "Double Jump", "", "" }, // Reg4shi's Archangel Wings
    { 8362, "Double-Jump: Buzzzz!", "Buzz, buzzzz, buzz!", "Buzz off!" }, // The Fly
    { 8366, "Double-Jump + Punch Damage: Four-Arms Attack", "Wham! Bam! Pow! Bonk!", "Ah, stupid two arms!" }, // Extra Undead Arms
    { 8552, "Double Jump and Slowfall: Angel of Mercy!", "Mercy from above!", "Merciful no more!" }, // Angel of Mercy's Wings
    { 8576, "Double Jump: Batastic!", "Some seriously helpful bats!", "Bats are chillin'" }, // Nightking's Cape - Dark Red
    { 8578, "Double Jump: Batastic!", "Some seriously helpful bats!", "Bats are chillin'" }, // Nightking's Cape - Dark Purple
    { 8580, "Double Jump: Batastic!", "Some seriously helpful bats!", "Bats are chillin'" }, // Nightking's Cape - Black
    { 8582, "Double Jump: Batastic!", "Some seriously helpful bats!", "Bats are chillin'" }, // Nightking's Cape - Midnight Blue
    { 8586, "Double Jump: Robotic", "The tenacity of tentacle!", "Tentacles powered down!" }, // EzCookOven's Robotic Tentacles
    { 8588, "Double-Jump: Eternal Flame", "Soar like the Phoenix!", "Blaze extinguished!" }, // Phoenix Hair
    { 8620, "Double-Jump: Unity", "Go Muninn!", "Wings concealed!" }, // Muninn's Unity Wings
    { 8862, "Double-Jump: Valkyrie", "Valhalla awaits!", "Time to feast!" }, // Valkyrie's Wings
    { 8914, "Double-Jump: Mosquito", "Bzzzzzzzzzz!", "Buzz-off!" }, // Mosquito King's Wings
    { 9006, "Double-Jump + Punch Damage: Anubis Form", "You are one with the spirit of Anubis!", "Return from the afterlife!" }, // Spirit of Anubis
    { 9008, "Double-Jump: Cursed", "Spirits released!", "Spirits locked away..." }, // Cursed Spirit Pendant - Red
    { 9010, "Double-Jump: Cursed", "Spirits released!", "Spirits locked away..." }, // Cursed Spirit Pendant - Green
    { 9012, "Double-Jump: Cursed", "Spirits released!", "Spirits locked away..." }, // Cursed Spirit Pendant - Purple
    { 9014, "Double-Jump: Cursed", "Spirits released!", "Spirits locked away..." }, // Cursed Spirit Pendant - Blue
    { 9064, "Double Jump - Rainbow Crystal Cloak", "You're somewhere over the rainbow.", "I guess dreams only come true for others, not you." }, // Rainbow Crystal Cloak
    { 9094, "Vicious Malady Increase + Double Jump: Dark Doctor Cloak", "Hiding your contagions in your cloak.", "You'd better go fill your pockets with posies." }, // Dark Doctor's Cloak
    { 9114, "Double Jump: Nightmare", "Float away!", "Too scary!" }, // Nightmare Teeny Devil Wings
    { 9132, "Double Jump + Slow Fall: Turkey Hat", "This silly turkey has found a new home on your head.", "This takes hat hair to another level!" }, // Turkey Hat
    { 9172, "Double-Jump: WinterBot!", "Fuelled for lift off!", "Under maintenance!" }, // Armored WinterBot - Back
    { 9182, "Double jump: Frosty Wings", "Stay frosty!", "Thawed Out!" }, // Frosty Wings
    { 9184, "Double Jump: Riding Eagle Owl", "Twit-TWOOO!", "Sleepy time!" }, // Riding Eagle Owl
    { 9190, "Double Jump: Fire & Ice", "Feel the heat, feel the chill!", "At the dry cleaners!" }, // Cloak of Fire and Ice
    { 9210, "Double-Jump: Winter Radiance", "Brrr, it's cold!", "Jumping to stay warm!" }, // Winter Radiance Aura
    { 9320, "Double Jump: Cloudyleap!", "Rise to Cloud Nine!", "Your feet are back on solid ground!" }, // Cloud Nine Cape
    { 9322, "Double Jump", "Rise to the golden sunset!", "Your feet are back on solid ground!" }, // Golden Sunset Cape
    { 9344, "Speedy + Double Jump: Datemaster", "Rise on the wings of love!", "Bling!" }, // Datemaster's Heart Locket
    { 9352, "Double Jump: Pink Teeny Angel Wings", "It's like flying, but less.", "Gravity, it's the law." }, // Pink Teeny Angel Wings
    { 9394, "Double Jump: Balrog Wings", "Rise on fire and shadow!", "Return from whence you came!" }, // Balrog Wings
    { 9408, "Double Jump + Punch Pull: Gravity Pull", "The weight of the galaxy is on your shoulder!", "A weight is removed!" }, // Galaxy Aura
    { 9422, "Double Jump: Shamrock Wings", "Rocking the Wings!", "I need a wing... man!" }, // Shamrock Wings
    { 9428, "Double-Jump: Money Aura", "I'm in the money!", "I need a loan!" }, // Money Aura
    { 9446, "Double Jump: Egg Champion Cape", "Flutter through the sky with a smile!", "Please don't run away!" }, // Egg Champion Cape
    { 9610, "Double Jump: Spice Boost!", "Fire up the burners!", "Cool the jets, eat some Guac." }, // Mexican Hot Sauce Rocket Pack
    { 9656, "Double Jump: Pineapple Coronet!", "Arise! You're royally jumping", "Back down to earth" }, // Pineapple Coronet
    { 9712, "Double Jump: Crystal Power!", "The power of the crystal propels you!", "Taken the shine right off." }, // Crystal Aura
    { 9730, "Double-Jump: Phoenix Scarf!", "Phoenix Descend!", "Rise Oh Phoenix and watch over me!" }, // Phoenix Scarf
    { 9732, "Double Jump: Greg The Octopus!", "8 Arms up, up and away!", "All suckered out!" }, // Greg, The Octopus
    { 9760, "Double-Jump: Pegasus Wings!", "Take flight and hold tight!", "Woah there nelly, back to earth!" }, // Pegasus Wings
    { 10054, "Double Jump : Zodiac Wings!", "Let's jump to the stars!", "All stargazed out!" }, // Zodiac Wings
    { 10148, "Harvest Shawl : Double Jump!", "Leaf'ing you behind!", "This tree has no leaves!" }, // Harvest Shawl
    { 10168, "Double Jump: Bling Wings", "Rising like the stock market!", "Crashing like the stock market!" }, // Bling Wings
    { 10170, "Double Jump: Aqua Wings!", "Splashing towards the stars!", "There's a hole in the tank!" }, // Aqua Wings
    { 10172, "Double Jump : Neon Wings!", "Neon the way to the moon!", "Lights out!" }, // Neon Wings
    { 10178, "Double Jump: Fried Wings", "A mix of herbs and spices that's out of this world!", "All winged out!" }, // Growtopia Fried Wings
    { 10180, "Double Jump: Party Plume Wings!", "Get your plume on!", "Plumed out now!" }, // Party Plume Wings
    { 10182, "Double Jump : Musical Wings!", "A symphonic high!", "All the low notes!" }, // Musical Wings
    { 10184, "Double Jump: Dark Sunset Cape", "The sun has well and truly set!", "Dark Sun guide me skyward!" }, // Dark Sunset Cape
    { 10186, "Double Jump & Slowfall : Darkest Skull Parasol", "Skulls ignite and send me skyward!", "What skullduggery is this!" }, // Darkest Skull Parasol
    { 10188, "Double Jump: Ghoulish Wings!", "Sprouts, sprouts and away!", "No more gas!" }, // Ghoulish Wings
    { 10210, "Double Jump: Cloak of Equilibrium", "Onwards to the sun and... and moon!", "All outta balance!!" }, // Cloak of Equilibrium
    { 10332, "Double Jump : Matrix Aura", "Oh lots of fancy numbers!", "Too much weird maths!" }, // Matrix Aura
    { 10338, "Double Jump: Black Egg Champion Cape", "Flutter through the sky with a smile... only darker!", "Please don't run away!" }, // Black Egg Champion Cape
    { 10424, "Double Jump: Rift Cape!", "A rift in time, here I come!", "Gravity pulling you down again?" }, // Rift Cape
    { 10426, "Double-Jump: Mystic Snow Fox!", "Mystic tails propel me!", "A fox no more!" }, // Mystic Snow Fox
    { 10496, "Double Jump: Crown of the Cosmos", "Cosmos, I command thee!", "Cosmic Crash!" }, // Crown of the Cosmos
    { 10500, "Double Jump : Snow Aura!", "Snow is falling but you're jumping!", "It's snow joke!" }, // Snow Aura
    { 10502, "Double Jump : Neon Tree Aura!", "Light up the night!", "Outta Power!" }, // Neon Tree Aura
    { 10534, "Double Jump: Confetti Jump Pack", "Fire up the retro rockets!", "Back to the present day!" }, // Confetti Jump Pack
    { 10576, "Double Jump: Draconic Soul Aura", "The flames and your soul combine!", "Human, all too human!" }, // Draconic Soul Aura
    { 10632, "Double Jump + Slow Fall: Silk Scarf", "Float through the air with the greatest of ease!", "Back down to earth!" }, // Silk Scarf
    { 10634, "Double Jump + Slow Fall: Silk Scarf", "Float through the air with the greatest of ease!", "Back down to earth!" }, // Golden Silk Scarf
    { 10644, "Double Jump and Healing: Golden Heart Aura", "The power of heart propels you.", "Take the shine right off." }, // Golden Heart Aura
    { 10666, "Double Jump & Slowfall : Grow Air Balloon", "Inflate and I won't be late!", "Going dowwwwwwwn!" }, // Grow Air Balloon
    { 10674, "Double-Jump: Crown of Seasons", "Seasons... I choose you!", "Season finale!" }, // Crown of Seasons
    { 10684, "Double Jump : Mothman Wings", "Kinda really want to just buzz around a bulb right now!", "Grounded!" }, // Mothman Wings
    { 10754, "Double Jump + Slow Fall: Helping Hand", "Get a hand up with this helpful little friend!", "Back down to earth" }, // Helping Hand
    { 10806, "Double Jump : Volcanic Cape", "Ready to erupt!", "Pumice" }, // Volcanic Cape
    { 10892, "Double Jump : Pineapple Aura", "Majestically floating like a pineapple!", "Outta Juice!" }, // Pineapple Aura
    { 10952, "Double Jump & Punch Range: Space Badger", "Set to stun!", "Set to none!" }, // Space Badger
    { 10954, "Double Jump & Punch Range: Space Mouse", "Set to stun!", "Set to none!" }, // Space Mouse
    { 10956, "Double Jump & Punch Range: Space Dog", "Set to stun!", "Set to none!" }, // Space Dog
    { 10958, "Double Jump & Punch Range: Space Pig", "Set to stun!", "Set to none!" }, // Space Pig
    { 10960, "Double Jump & Punch Range: Space Rabbit", "Set to stun!", "Set to none!" }, // Space Rabbit
    { 11016, "Double Jump: Dark Assassin's Cape", "Have dark dark dark faith!", "Unknown." }, // Dark Assassin's Cape
    { 11048, "Double Jump + Slow Fall: Summer Glider", "Glide through the air with the greatest of ease!", "Back down to earth!" }, // Summer Glider
    { 11050, "Double Jump: Ultraviolet Aura", "Rising with the light of the aura.", "The light has faded." }, // Ultraviolet Aura
    { 11134, "Double Jump : Samille's Soul Abductor", "Jump into souls!", "Jump out of souls!" }, // Samille's Soul Abductor
    { 11142, "Double Jump + Speedy: Legendary Owl", "Dominate the night!", "Your watch is over!" }, // Legendary Owl
    { 11238, "Double Jump : Fall Wings", "Rising not falling!", "Falling not rising!" }, // Fall Wings
    { 11288, "Double Jump: Wyvern Wings", "Wyvern? Why not!", "I miss those wings!" }, // Wyvern Wings
    { 11292, "Double Jump + Slowfall", "Touch the sky!", "Hit the ground!" }, // Lightning Umbrella
    { 11294, "Double-Jump: Lucid Wings!", "Shine on you crazy diamond!", "No more dazzle!" }, // Lucid Wings
    { 11300, "Double Jump : Neon Party Cape", "Party Time!", "Excellent!" }, // Neon Party Cape
    { 11302, "Double Jump : Sacred Scarf", "The sigils grant you power!", "Sacrilege!" }, // Sacred Scarf
    { 11318, "Double Jump + Slow Fall: Possessing Scarf", "Let your spirits soar!", "You feel like yourself again!" }, // Possessing Scarf
    { 11350, "Double-Jump: Eagle Wings", "Red, white and blue!", "Now I feel blue" }, // American Eagle Wings
    { 11352, "Double-Jump: Star Aura", "Feel the force!", "Meh!" }, // Star Aura
    { 11356, "Speedy & Double Jump: Ameri-car", "Cars and stripes!", "Outta gass!!" }, // Ameri-car
    { 11378, "Black Harvest Shawl : Double Jump!", "Black Leaf'ing you behind!", "This tree has no black leaves!" }, // Black Harvest Shawl
    { 11462, "Double-Jump: Wings of Deepest Winter", "What graceful wings you have!", "Where did my wings go?" }, // Wings of Deepest Winter
    { 11478, "Double Jump: Rift Wings!", "A rift in time, here I come!", "Gravity pulling you down again?" }, // Rift Wings
    { 11480, "Double Jump: Northern Lights Aura", "A jump to the North!", "Going South?" }, // Northern Lights Aura
    { 11504, "Fairy Light Wings : Double Jump!", "To festivity and beyond!", "Back from beyond!" }, // Fairy Light Wings
    { 11506, "Double Jump & Punch Range: Mask of The Dragon", "Flames rise!", "Flames fall!" }, // Mask of The Dragon
    { 11508, "Double Jump & Punch Range : Royal Mask of The Dragon", "Royal flames rise!", "Royal flames fall!" }, // Royal Mask of The Dragon
    { 11544, "Partydactyl Wings: Double Jump", "Let's party to the skies!", "6am comes into land." }, // Partydactyl Wings
    { 11548, "Punch Range + Double Jump: Guardian Armor", "Guardians assemble.", "Going it alone." }, // Guardian Armor
    { 11552, "Punch Range + Double Jump: Royal Guardian Armor", "Guardians assemble.", "Going it alone." }, // Royal Guardian Armor
    { 11554, "Double Jump & Punch Range: Bodvar!", "Hammer time!", "Dropped the hammer!" }, // Bodvar
    { 11556, "Double Jump & Punch Range: Val!", "Hammer time!", "Dropped the hammer!" }, // Val
    { 11558, "Double Jump & Punch Range: Sam Fisher!", "Target Selected!", "Lost Target!" }, // Sam Fisher
    { 11560, "Double Jump & Punch Range: Ezio!", "Jump to adventure!", "Laying Low." }, // Ezio
    { 11588, "Double-Jump & Slow-Fall: Wings of Daidalos", "Take to the skies!", "Down to earth!" }, // Wings of Daidalos
    { 11660, "Double Jump : Shattered Wings!", "Breaking Free!!", "Broke Down!" }, // Shattered Wings
    { 11662, "Double Jump : Royal Shattered Wings!", "Breaking Free!!", "Broke Down!" }, // Royal Shattered Wings
    { 11664, "Double Jump : Heartbreak Wings!", "Break some hearts!", "You broke the wings!" }, // Heartbreak Wings
    { 11666, "Double Jump : Golden Heartbreak Wings!", "Break some hearts!", "You broke the wings!" }, // Golden Heartbreak Wings
    { 11714, "Double Jump : Shamrock Shields", "May the roads rise with you!", "Shamrock-less" }, // Shamrock Shields
    { 11724, "Double-Jump & Speedy : Cauldron of the Dagda", "Spirits released!", "Spirits locked away!" }, // Cauldron of the Dagda
    { 11766, "Double Jump: Other Winged Angel", "Rise to the top!", "Fell to the ground!" }, // Other Winged Angel
    { 11790, "Double Jump: Mechanical Dove Wings!", "Soaring, Flying!", "Diving, Falling!" }, // Mechanical Dove Wings
    { 11792, "Double Jump: Easter Kite Aura!", "Spinning Around", "Stopped Spinning!" }, // Easter Kite Aura
    { 11818, "Double Jump: Equinox Scarf!", "Season d'etre!", "Enlightened!" }, // Equinox Scarf
    { 11870, "Double Jump: Volcanic Wings", "Flame on!", "" }, // Volcanic Wings
    { 11906, "Double Jump and Light Source : Nocturnal Crown", "Striking fear into your enemies!", "Hiding in the shadows!" }, // Nocturnal Crown
    { 11908, "Double Jump and Light Source : Royal Nocturnal Crown", "Striking fear into your enemies!", "Hiding in the shadows!" }, // Royal Nocturnal Crown
    { 11988, "Double Jump & Slowfall : Pineapple Parasol", "Pop to the top!", "Popped to the floor!" }, // Pineapple Parasol
    { 11992, "Double-Jump: Pineapple Wings", "Juiced up!", "Out of Juice!" }, // Pineapple Wings
    { 12174, "Double Jump : Pearl Butterfly Wings", "Fly away!", "Knocked down!" }, // Pearl Butterfly Wings
    { 12186, "Speedy & Double Jump: Phoenix Feet", "Feets of flame!", "Slow down!" }, // Phoenix Feet
    { 12224, "Double Jump : Fire Chakram", "Flames of Fury!", "Flame off!" }, // Fire Chakram
    { 12234, "Double-Jump: Atlantean Wings", "For Atlantis!", "Washed Away!" }, // Atlantean Wings
    { 12246, "Punch Range & Double Jump: Staff of Gale", "Tornado I command thee!", "Calm again!" }, // Staff of Gale
    { 12248, "Punch Range & Double Jump : Royal Staff of Gale", "Tornado I command thee!", "Calm again!" }, // Royal Staff of Gale
    { 12304, "Double Jump + Build Range: Owls of Athena", "Power of Wisdom!", "Powered down!" }, // Owls of Athena
    { 12306, "Double-Jump : DIY Wings", "DIY at its finest!", "Wings are down!" }, // DIY Wings
    { 12350, "Double-Jump: Personal Storm Cloud", "Weather Wizard!", "Drifted Away!" }, // Personal Storm Cloud
    { 12354, "Double-Jump: Garuda Wings", "For Glory!", "Forsaken!" }, // Garuda Wings
    { 12376, "Double Jump : Harvest Blossom Wings", "In full bloom!", "Now you're doomed!" }, // Harvest Blossom Wings
    { 12380, "Double Jump: Astral Aura - Rabbit!", "Double Power!", "Back to One!" }, // Astral Aura - Rabbit
    { 12388, "Double Jump: Astral Aura - Dragon!", "Double Power!", "Back to One!" }, // Astral Aura - Dragon
    { 12390, "Double Jump: Astral Aura - Lion!", "Double Power!", "Back to One!" }, // Astral Aura - Lion
    { 12406, "Double Jump : Ghastly Wings!", "Raise the dead!", "Put them to sleep!" }, // Ghastly Wings
    { 12414, "Double Jump: Cursed Heartbreak Wings!", "Break some hearts!", "You broke the wings!" }, // Cursed Heartbreak Wings
    { 12418, "Double Jump : Shawl of Shadows", "Straight from the Shadow Realm!", "Back to the Shadow Realm!" }, // Shawl of Shadows
    { 12432, "Double Jump: Master Magic", "Got the magic in me!", "Houdini!" }, // Master Magic
    { 12434, "Double Jump & Punch Range: Royal Master Magic", "Got the magic in me!", "Houdini!" }, // Royal Master Magic
    { 12630, "Double Jump & Speedy: Kanji Scarf", "It's Kanji Time!", "It's Not Kanji Time!" }, // Kanji Scarf
    { 12632, "Double Jump & Speedy: Starfire Crown", "This crown is on fire!", "Not lit anymore!" }, // Starfire Crown
    { 12634, "Double Jump : EQ Aura!", "Raising the levels!", "Dropped the bass!" }, // EQ Aura
    { 12638, "Double Jump: Lightning Wings!", "To electricity and beyond!!", "Out of Charge!" }, // Lightning Wings
    { 12640, "Double Jump: Minokawa Wings!", "Break Free!!", "Broke Down!" }, // Minokawa Wings
    { 12646, "Double Jump & Punch Range : Altair!", "Jump to adventure!", "Laying low." }, // Altair
    { 12648, "Double Jump & Punch Range : Eivor!", "Jump to adventure!", "Laying low." }, // Eivor
    { 12650, "Double Jump & Punch Range : Bayek!", "Jump to adventure!", "Laying low." }, // Bayek
    { 12842, "Double-Jump: Sgt. Stuffins' Wings", "Fly just like a bird!", "Into thin air!" }, // Sgt. Stuffins' Wings
    { 12848, "Double Jump: Stars and Stripes Cape", "Rising!", "Falling!" }, // Stars and Stripes Cape
    { 12856, "Double-Jump: Noir American Eagle Wings", "Back in time!", "Applesauce!" }, // Noir American Eagle Wings
    { 12864, "Double Jump: Matrix Trenchcoat", "Noir Time!", "Applesauce!" }, // Matrix Trenchcoat
    { 12866, "Double Jump & Punch Range : Street Dog", "Who let the dawgs out!", "Who who who who who?" }, // Street Dog
    { 12868, "Double Jump & Punch Range : Street Rabbit", "Hop to the top!", "Toppled down!" }, // Street Rabbit
    { 12872, "Double-Jump: Red Panda Spirit", "Panda Power!", "Nobody likes you!" }, // Red Panda Spirit
    { 12874, "Double-Jump: Royal Red Panda Spirit", "Panda Power!", "Nobody likes you!" }, // Royal Red Panda Spirit
    { 12892, "Double Jump: Snow Monarch's Mantle!", "", "" }, // Snow Monarch's Mantle
    { 12996, "Double Jump : Aluminiwings!", "Shine bright like aluminum!", "Shine's out!" }, // Aluminiwings
    { 13002, "Double Jump : Sprinkle Jetpack!", "Taste the rainbow!", "Mayday mayday!" }, // Sprinkle Jetpack
    { 13022, "Double Jump + Slowfall: Scarf of Chains", "Chained to power!", "Broken Chains!" }, // Scarf of Chains
    { 13024, "Double Jump + Slowfall: Royal Scarf of Chains", "Chained to power!", "Broken Chains!" }, // Royal Scarf of Chains
    { 13062, "Double-Jump: Firework Wings", "Sound the alarm!", "Put on mute." }, // Firework Wings
    { 13068, "Double Jump & Speedy: Draconic Crown", "Flames of fury!", "Hosed away!" }, // Draconic Crown
    { 13106, "Double Jump : Wings of Glory!", "Changing Shades!", "Well that's shady!" }, // Wings of Glory
    { 13108, "Double Jump : Royal Wings of Glory!", "Changing Shades!", "Well that's shady!" }, // Royal Wings of Glory
    { 13112, "Double Jump : Dynamite Sparks", "Light it up!", "Light it down!" }, // Dynamite Sparks
    { 13140, "Double Jump : Cotton Candy Cape", "To the skies!", "To the ground!" }, // Cotton Candy Cape
    { 13162, "Speedy & Double Jump : Slopestyle Bike", "I am slow!", "I am speed!" }, // Slopestyle Bike
    { 13196, "Double Jump & Punch Range: Rabbid Buddy", "Charge!!!", "Flushed away!" }, // Rabbid Buddy
    { 13228, "Double Jump : Archangel Wings!", "Take to the skies!", "Taken to the ground!" }, // Archangel Wings
    { 13266, "Double-Jump: Scarlet Macaw Wings", "Chase the Rainbow!", "Out of colour!" }, // Scarlet Macaw Wings
    { 13268, "Double Jump : Jellyfish Trio", "Shocktacular!", "Out of energy!" }, // Jellyfish Trio
    { 13328, "Double-Jump & Speedy: Rainbow Charm", "Charmed, I'm sure!", "Not very charming!" }, // Rainbow Charm
    { 13372, "Double Jump: Easter Viking Cape!", "Bringing the thunder!!", "Out of charge!!" }, // Easter Viking Cape
    { 13396, "Punch Damage + Double Jump: World Owner Blingin' Chain!", "Out of bright!", "Out of sight!" }, // World Owner Blingin' Chain
    { 13398, "Punch Damage + Double Jump + Royal Rainbows: Royal World Owner Blingin' Chain!", "Out of bright!", "Out of sight!" }, // Royal World Owner Blingin' Chain
    { 13408, "Double Jump + Slowfall : Angelic Aura!", "Rise to the Sky!", "You've fallen from grace!" }, // Angelic Aura
    { 13412, "High Jump + Double Jump + Slowfall: Action Hero Helicopter", "Get to the Choppa!", "I'll Be Back!" }, // Action Hero Helicopter
    { 13414, "High Jump + Double Jump + Slowfall: Royal Action Hero Helicopter", "Get to the Choppa!", "I'll Be Back!" }, // Royal Action Hero Helicopter
    { 13418, "Golden Fairy Light Wings : Double Jump!", "To festive and beyond!", "Back from beyond!" }, // Golden Fairy Light Wings
    { 13424, "Punch Range + Build Range: Aztec Crown", "Leaves like the wind!", "Leaves hate the wind!" }, // Aztec Crown
    { 13432, "Aquatic Volcanic Cape: Double Jump", "Ready to erupt!", "Pumice!" }, // Aquatic Volcanic Cape
    { 13434, "Aquatic Volcanic Wings: Double Jump", "Flame on!", "Flame off!" }, // Aquatic Volcanic Wings
    { 13458, "Double Jump + Ghastly: Spirit Wings", "Onto the Astral Plane!", "Back down to earth!" }, // Spirit Wings
    { 13460, "Double Jump + Ghastly: Royal Spirit Wings", "Onto the Astral Plane!", "Back down to earth!" }, // Royal Spirit Wings
    { 13500, "Double Jump : Dragon Fruit Dragon", "Tropical Duo!", "Tropical Uno!" }, // Dragon Fruit Dragon
    { 13608, "Double Jump: Leaf Wings", "Flap those leaves!", "Good thing you didn't give up your day job!" }, // Leaf Wings
    { 13692, "Double-Jump : Wings of Dune", "Face your fears!", "Run away from your fears!" }, // Wings of Dune
    { 13714, "Double Jump & Speedy & Light Source : Hyperlight Wings", "Reach for the sky!", "Powering down!" }, // Hyperlight Wings
    { 13716, "Light Source + Double Jump + Speedy: Soundwave Helm", "You can't stop the beat!", "You stopped the beat!" }, // Soundwave Helm
    { 13718, "Light Source + Double Jump + Speedy: Royal Soundwave Helm", "You can't stop the beat!", "You stopped the beat!" }, // Royal Soundwave Helm
    { 13836, "Double Jump: Lion Dancer Cape - Red!", "Roar!!!", "Boo!!!" }, // Lion Dancer Cape - Red
    { 13838, "Double Jump: Lion Dancer Cape - Golden!", "Roar!!!", "Boo!!!" }, // Lion Dancer Cape - Golden
    { 13840, "Double Jump: Lion Dancer Cape - Green!", "Roar!!!", "Boo!!!" }, // Lion Dancer Cape - Green
    { 13892, "Double Jump & Punch Range : Basim!", "Jump to adventure!", "Laying low." }, // Basim
    { 13894, "Double Jump & Punch Range : Connor!", "Jump to adventure!", "Laying low." }, // Connor
    { 13896, "Double Jump & Punch Range : Kassandra!", "Jump to adventure!", "Laying low." }, // Kassandra
    { 13898, "Double Jump + Card Battle Health: Petals of Purity", "Health rains from above!", "Dive dive dive!" }, // Petals of Purity
    { 13900, "Double Jump + Card Battle Health: Petals of Purity", "Health rains from above!", "Dive dive dive!" }, // Royal Petals of Purity
    { 13936, "High Jump + Double Jump + Slowfall: Soaring Beast!", "Take to the skies!", "Dropped to the ground!" }, // Soaring Beast
    { 13938, "Lightsource + Double-Jump: Soulforge Wings", "Light 'em up!!", "Wings clipped!" }, // Soulforge Wings
    { 13960, "Double Jump : Soaring Set Squares", "May force be with you!", "Incorrect calculations!" }, // Soaring Set Squares
    { 13968, "Double Jump + Fireproof: Scorched Wings", "Burn Buddy Burn!", "Spooky Inferno!" }, // Scorched Wings
    { 14004, "Double Jump + Light Source: Bloodmoon Wings", "Bleeding edge!", "Lost your edge!" }, // Bloodmoon Wings
    { 14006, "Double Jump + Light Source: Royal Bloodmoon Wings", "Bleeding edge!", "Lost your edge!" }, // Royal Bloodmoon Wings
    { 14028, "Double Jump: Shadow Soul", "Into the shadows!", "Out of the shadows!" }, // Shadow Soul
    { 14052, "Double Jump + Speedy: Feathered Scarf", "Stuffed to perfection!", "Plucked away!" }, // Feathered Scarf
    { 14068, "Speedy + Double Jump: Beastformer!", "Welcome to the jungle!", "This aint fun and games!" }, // Beastformer!
    { 14070, "Speedy + Double Jump: Royal Beastformer!", "Welcome to the jungle!", "This aint fun and games!" }, // Royal Beastformer!
    { 14086, "Double Jump + Punch Damage: Infinity Aura", "This isn't even my final form!", "Transformation Sanctum!" }, // Infinity Aura
    { 14146, "Double Jump + Punch Range: Astral Crest", "Power of the stars!", "Final Eclipse!" }, // Astral Crest
    { 14148, "Double Jump + Punch Range: Royal Astral Crest", "Power of the stars!", "Final Eclipse!" }, // Royal Astral Crest
    { 14196, "Double Jump + Punch Range: Raijin's Taiko", "Thunder Thunder Thunder-Attack!", "Out of charge!" }, // Raijin's Taiko
    { 14232, "Double-Jump: Mobile Suit Wings", "Ignition!", "Mayday!" }, // Mobile Suit Wings
    { 14234, "Double-Jump: Golden Mobile Suit Wings", "Ignition!", "Mayday!" }, // Golden Mobile Suit Wings
    { 14238, "Double Jump & Slowfall : Lace Parasol", "What a wonderful feeling!", "I'm sinking in the rain!" }, // Lace Parasol
    { 14266, "Double Jump + Light Source: The Enfield!", "Soarin' Flyin'!", "There's not a star!" }, // The Enfield
    { 14288, "Double Jump + Light Source: Celestial Tendrils", "Angel's Light!", "Light's Out!" }, // Celestial Tendrils
    { 14290, "Double Jump + Light Source: Royal Celestial Tendrils", "Angel's Light!", "Light's Out!" }, // Royal Celestial Tendrils
    { 14390, "Double Jump : Fierce Wingman Wings", "Super Hero!", "Powerless!" }, // Fierce Wingman Wings
    { 14506, "Fiesta Cape: Double Jump", "", "" }, // Fiesta Cape
    { 14550, "Double-Jump : Dragon Fruit Dragon Wings", "Juiced Up!", "Out of juice!" }, // Dragon Fruit Dragon Wings
    { 14552, "Double Jump : Kiwi Jetpack!", "Juiced up!", "Out of juice!" }, // Kiwi Jetpack
    { 14566, "Double Jump : Majestic Pineapple Cape", "Your majesty!", "You peasant!" }, // Majestic Pineapple Cape
    { 14596, "Double Jump : Beach Aura", "Eatin' cake by the ocean floor!", "Burning up for you Buddy!" }, // Beach Aura
    { 14604, "Double Jump & Light Source : Ultraviolet Wings", "Light it up!", "Lights out!" }, // Ultraviolet Wings
    { 14612, "Double Jump : Crab Shell", "Crab-tastic!", "Crab-tastrophe!" }, // Crab Shell
    { 14632, "Double Jump + Night Vision : Wings of Ahool", "I am the night!", "I will have my vengeance!" }, // Wings of Ahool
    { 14694, "Speedy in Water + Double Jump : Cloak of the Manta Ray", "", "" }, // Cloak of the Manta Ray
    { 14720, "Double Jump + Speedy: CyberCycle", "Roll out!", "Rolling in the deep!" }, // CyberCycle
    { 14722, "Double Jump + Speedy: Royal CyberWings", "Roll out!", "Rolling in the deep!" }, // Royal CyberWings
    { 14800, "Double Jump : Twilight Aura!", "A new moon!", "It's an eclipse!" }, // Twilight Aura
    { 14830, "Double Jump + Build Range: Cursed Stone Chestplate", "From the stone age!", "To the modern age!" }, // Cursed Stone Chestplate
    { 14836, "Double Jump & Speedy : Galaxy Cloak", "To infinity and beyond!!", "Disappeared!" }, // Galaxy Cloak
    { 14866, "Double-Jump: Maniacal Mobile Suit Wings", "Ignition!", "Mayday!" }, // Maniacal Mobile Suit Wings
    { 14990, "Double Jump + Light Source : Augmented Wings", "Goodbye, gravity!", "I guess I'll walk then." }, // Augmented Wings
    { 14992, "Double Jump + Light Source: Royal Augmented Wings", "Goodbye, gravity!", "I guess I'll walk then." }, // Royal Augmented Wings
    { 15020, "Double Jump + Slow Fall: Holiday Lights Scarf", "It's time!!!!!", "That was Fun!!" }, // Holiday Lights Scarf
    { 15104, "Double Jump + Light Source : Wings of Virtue", "Let there be light!", "Hello darkness, my old friend!" }, // Wings of Virtue
    { 15106, "Double Jump + Light Source : Royal Wings of Virtue", "Let there be light!", "Hello darkness, my old friend!" }, // Royal Wings of Virtue
    { 15196, "Double Jump + Speedy: Rose Cape", "Ring-a-ring o' roses!", "We all fall down!" }, // Rose Cape
    { 15232, "Double Jump + Slow Fall: Colorful Silk Scarf", "Rainbows are visions!", "Only an illusion!" }, // Rainbow Silk Scarf
    { 15236, "Double Jump : Ladybug Shell", "Feet off the ground!", "Spinning around!" }, // Ladybug Shell
    { 15238, "Double Jump + Slow Fall : Phantom Queen's Girdle", "", "" }, // Phantom Queen's Girdle
    { 15280, "Double Jump + Speedy in Water + Light Source: Francis, The Ray of Light", "Mind Dash!", "I have to walk now?" }, // Francis, The Ray of Light
    { 15284, "Double Jump + Punch Range: Nix", "Psychopomping ain't easy!", "Just helping out, really!" }, // Nix
    { 15288, "Double Jump & Punch Range: Edward", "Jump to adventure!", "Laying low." }, // Edward
    { 15290, "Double Jump & Punch Range: Yasuke", "Jump to adventure!", "Laying low." }, // Yasuke
    { 15336, "Double Jump + Punch Range : Captain Bark", "Let's Fly!", "Come back here boy!" }, // Captain Bark
    { 15338, "Double Jump + Punch Range : Royal Captain Bark", "Let's Fly!", "Come back here boy!" }, // Royal Captain Bark
    { 15380, "Double Jump : Wings of Gaia", "Let there be life!", "Still growing!" }, // Wings of Gaia
    { 15392, "Double Jump: Crepe Cape", "Being something special!", "Don't belong here!" }, // Crepe Cape
    { 15416, "Double Jump + Light Source : Constellation Wings", "You're an all star!", "Not above the world so high!" }, // Constellation Wings
    { 15460, "Double Jump : Mixed Fruit Wings", "Juiced Up!", "Out of Juice!" }, // Mixed Fruit Wings
    { 15466, "Double Jump : Watermelon Fidget Spinner Wings", "Juiced Up!", "Out of Juice!" }, // Watermelon Fidget Spinner Wings
    { 15522, "Double Jump : Occean's Eternal Wake", "Servin' Waves!", "Washed away!" }, // Occean's Eternal Wake
    { 15548, "Double Jump : Dragonfly Wings", "Zipping about!!", "Landing!" }, // Dragonfly Wings
    { 15550, "Double Jump : Royal Dragonfly Wings", "Zipping about!!", "Landing!" }, // Royal Dragonfly Wings
    { 15654, "Double Jump : Starry Night Aura!", "You're a sky full of stars!", "That's a blank sky!" }, // Starry Night Aura
    { 15694, "Double Jump + Speedy : Bone Bike", "I've got a bone to pick!", "Shivers down your spine!" }, // Bone Bike
    { 15696, "Double Jump + Punch Range : Heavy Artillery", "Locked on target!", "Mayday!" }, // Heavy Artillery
    { 15702, "Double Jump + Slow Fall: Puppet Master", "Pulling your strings!", "No strings on me!" }, // Puppet Master
    { 15718, "Double Jump: Astral Aura - Black Cat!", "Double Power!", "Back to One!" }, // Astral Aura - Black Cat
    { 15726, "Double Jump + Slow Fall: Unhelpful Hand", "Deranged!", "De-arranged!" }, // Unhelpful Hand
    { 15780, "Double Jump : Firecracker Wings", "Boom, boom, boom!", "Doom, doom, doom!" }, // Firecracker Wings
    { 15782, "Speedy + Double Jump : Ridin' Sgt. Stuffins'", "I am speed!", "I am slow!" }, // Ridin' Sgt. Stuffins'
    { 15798, "Double Jump & Speedy: Blackfire Crown", "This crown is on fire!", "Not lit anymore!" }, // Blackfire Crown
    { 15800, "Double Jump & Light Source : Black Ultraviolet Wings", "Light it up!", "Lights out!" }, // Black Ultraviolet Wings
    { 15826, "Double Jump + Light Source : Wings of Infinity", "To infinity and beyond!", "To obscurity, so long!" }, // Wings of Infinity
    { 15840, "Punch Range + Double Jump: Maverick Armor", "Rise up!", "Failed your mission!" }, // Maverick Armor
    { 15842, "Punch Range + Double Jump: Royal Maverick Armor", "Bleeding for vengeance", "Just raw knuckles" }, // Royal Maverick Armor
    { 15850, "Double Jump & Speedy & Light Source : Golden Hyperlight Wings", "Reach for the sky!", "Powering down!" }, // Golden Hyperlight Wings
    { 15852, "Double Jump + Skating : Me11e's Snowshine", "The snow never bothered me anyway!", "I'm melting, I'm melting!" }, // Me11e's Snowshine
    { 15890, "Double Jump + Punch Damage: Beatmaster Aura", "Can't stop the feeling!", "Stopped the feeling!" }, // Beatmaster Aura
    { 15934, "Speedy + Double Jump : Cumulus Cloud", "Come get me!", "Grounded!" }, // Cumulus Cloud
    { 15936, "Speedy + Double Jump : Royal Cumulus Cloud", "Come get me!", "Grounded!" }, // Royal Cumulus Cloud
    { 15944, "Double Jump : Ribbon Wings", "Tied the knot!", "Gravity - it's the law." }, // Ribbon Wings
    { 15946, "Double Jump : Golden Ribbon Wings", "Tied the knot!", "We all fall down!" }, // Golden Ribbon Wings
    { 15992, "Double Jump & Punch Range : Space Cat", "Set to stun!", "Set to none!" }, // Space Cat
};

inline constexpr playmod_item PUNCH_DAMAGE_ITEMS[] = {
    { 98, "Enhanced Digging", "You can smash bricks more quickly.", "Smash time is over." }, // Pickaxe
    { 734, "Enhanced Digging", "You can smash bricks more quickly.", "Smash time is over." }, // Cybernetic Arm
    { 900, "Dragonborn", "You command a mighty (small) dragon!", "Your dragon has abandoned you." }, // Dragon Hand
    { 930, "Death To Blocks!", "You can vaporize bricks more quickly.", "Smash time is over." }, // Death Ray
    { 1378, "Dragonborn", "You command a mighty (cool) dragon!", "Your dragon has abandoned you." }, // Ice Dragon Hand
    { 1438, "Enhanced Digging", "You can smash bricks more quickly.", "Smash time is over." }, // Golden Pickaxe
    { 1484, "Black Lightning", "You shoot dark lightning!", "You are boring again." }, // Atomic Shadow Scythe
    { 1576, "Dragonborn", "You command a mighty (happenin') dragon!", "Your dragon has abandoned you." }, // Fiesta Dragon
    { 1708, "Enhanced Digging", "You can smash bricks more quickly.", "Smash time is over." }, // Explorer's Shovel
    { 1748, "Flamethrowin", "You can torch stuff at the cost of 1 Fuel Pack per shot!", "You're disarmed." }, // Flamethrower
    { 1780, "Legendary!", "You are piloting a legendary robot suit.", "You feel naked." }, // Legendbot-009
    { 1782, "Legendary!", "You should be very nice to your pet.", "You feel lonely" }, // Dragon of Legend
    { 1836, "Enhanced Digging", "You can smash bricks more quickly.", "Smash time is over." }, // Diamond Flashaxe
    { 1874, "Ring of Force", "Your punches are imbued with force!", "If you liked this mod, you should've put a ring on it." }, // Ring Of Force
    { 1956, "Chaos", "You can launch deadly chaos!", "Back to punching." }, // Chaos Cursed Wand
    { 1998, "Dragondead", "You command a mighty (expired) dragon!", "Your dragon has abandoned you." }, // Skeletal Dragon Claw
    { 2212, "Dragonborn", "You command a mighty (dark) dragon!", "Your dragon has abandoned you." }, // Black Crystal Dragon
    { 2218, "Mystical Ice", "You can spew icy blasts.", "Your icy power is revoked." }, // Mighty Snow Rod
    { 2386, "Heavenly", "You wield the fury of the heavens.", "Back to punching." }, // Heavenly Scythe
    { 2388, "Hammer Time", "It's hammer time.", "You can now touch this." }, // Heartbreaker Hammer
    { 2450, "Dragonborn With A Silver Spoon", "You command a mighty (valuable) dragon!", "Your dragon has abandoned you." }, // Diamond Dragon
    { 2572, "Flame Scythe", "You shoot burning lightning!", "Cool it, dude." }, // Flame Scythe
    { 2592, "Legendary Swordmaster", "None can stand against you!", "Maybe you should sit down." }, // Legendary Katana
    { 2754, "Demonic Force", "You may be possessed.", "Out, unclean thing!" }, // Demonic Arm
    { 2854, "Fiery Pet", "You have a pet that spits fire.", "Your pet has left you." }, // Phoenix Pacifier
    { 2910, "Flames of Ajanti", "You are armed with deadly flame magic.", "Missing. Add if you have it." }, // Emerald Staff
    { 3166, "Pet Slime", "Your pet spits corrosive slime!", "You feel empty inside." }, // Pet Slime
    { 3168, "Pet Slime", "Your pet spits corrosive slime!", "You feel empty inside." }, // Strawberry Slime
    { 3214, "Icy Axe", "Brrr!!", "You warmed up." }, // Axe Of Winter
    { 3418, "Snake Mastery", "Hssss!!", "Boo!" }, // Serpent Staff
    { 3588, "Pickin' N' Climbin", "You slice and dice! And climb!", "Back to punching." }, // Climbing Picks
    { 3686, "Too Many Locks!", "Clearly you have too many world locks.", "I guess you ran out!" }, // Toy Lock-Bot
    { 4166, "Deadly", "You wield the blade of death.", "Back to punching." }, // Death's Scythe
    { 4170, "Wheelin' n' Dealin", "I guess.. you throw it?", "Enough of that." }, // Logarithmic Wheel
    { 4590, "Dragoscarf", "This dragon's got your back!", "Your neck feels empty." }, // Zraei's Dragoscarf
    { 4956, "Diggin' It", "It's all mine!", "I can't dig it anymore." }, // Emerald Pickaxe
    { 4996, "Burning Hands", "Your hands are quite warm.", "Everything feels so much cooler!" }, // Burning Hands
    { 5424, "Winter Frost Bow", "That is one cool looking bow, man!", "You are no longer cool!" }, // Winter Frost Bow
    { 6240, "Punch Damage: Exquisite Hammer", "Hammer Time!", "Oh… someone touched this!" }, // Exquisite Hammer
    { 6260, "FEEL THE FORCE", "The force is strong!", "The Amulet is sad!" }, // Amulet of Force
    { 6312, "Phoenix Sword", "Flaming blades of fury!", "The flames subside, but it will live again!" }, // Phoenix Sword
    { 6358, "Lock 'n' Load", "Come get sum!", "Game over man, game over!" }, // Startopian Empire - Combat Rifle
    { 6368, "GREEZAK!", "Gree-ak-gree-zak!", "kaz-eerg-ka-eerg" }, // Greezak Horde - Shoulder Cannon
    { 6756, "For Honor", "Come forth my honor guard!", "I return thee to thy realm!" }, // Scepter of the Honor Guard
    { 6804, "Lock 'n' Load", "Come get sum!", "Game over man, game over!" }, // Bubble Gun
    { 6892, "Mysterious", "Colour changing sorcery!", "Back to a dull boring life!" }, // Sorcerer's Tunic of Mystery
    { 6966, "Punch Damage: Bull", "Bull smash!", "Bull needs a nap!" }, // Riding Bull
    { 7044, "Punch Damage: AXE!Punch Damage", "Nothing will stand in my way!", "The axe returns to its velvet case!" }, // Jade Crescent Axe
    { 7098, "Punch Damage: AXE!", "Nothing will stand in my way!", "The scythe returns to its velvet case!" }, // Apocalypse Scythe
    { 7216, "Punch Damage : Madness!", "Mad as a hatter!", "That's odd. You have no hat!" }, // Mad Hatter
    { 7392, "Punch Range & Damage: Fire and Wind", "One for the mages!", "Stupid puny hands!" }, // Mage's Orb
    { 7396, "Punch Damage: Snowflakes", "Frozen eyes!", "Eyes thawed out!" }, // Snowflake Eyes
    { 7568, "Drone", "Weapons free, fire at will.", "Peace initiative in effect." }, // Hovernator Drone - White
    { 7570, "Drone", "Weapons free, fire at will.", "Peace initiative in effect." }, // Hovernator Drone - Black
    { 7572, "Drone", "Weapons free, fire at will.", "Peace initiative in effect." }, // Hovernator Drone - Red
    { 7574, "Drone", "Weapons free, fire at will.", "Peace initiative in effect." }, // Hovernator Drone - Golden
    { 7586, "Punch Damage: Sonic Booom!", "Weapon unsheathed, ready for battle!", "You're busted!" }, // Sonic Buster Sword
    { 7650, "Punch Damage : Mjolnir", "The hammer of kings.", "You are no longer worthy." }, // Mjolnir
    { 7826, "Punch Damage: Heart", "For love!", "Love lost!" }, // Heartstaff
    { 7828, "Punch Damage: Golden Heart", "For true love!", "Lost true love!" }, // Golden Heartstaff
    { 7830, "Punch Damage: Heart", "For love!", "Love lost!" }, // Heartsword
    { 7832, "Punch Damage: Golden Heart", "For true love!", "Lost true love!" }, // Golden Heartsword
    { 7912, "Punch Damage: War Hammers", "The darkness has arrived!", "Back in the toolshed!" }, // War Hammers of Darkness
    { 7940, "Punch Damage: Knockout", "Sting like a fireball!", "Time to hang up the gloves." }, // Flaming Boxing Gloves
    { 7950, "Punch Damage: Tank", "Target in sight!", "Return to base!" }, // Ionic Pulse Cannon Tank
    { 8366, "Double-Jump + Punch Damage: Four-Arms Attack", "Wham! Bam! Pow! Bonk!", "Ah, stupid two arms!" }, // Extra Undead Arms
    { 8372, "Punch Damage: Giant Eye", "Whattcha looking at?", "Back to tiny eyes!" }, // Giant Eye Head
    { 8432, "Punch Range + Punch Damage: Destructor!", "Galactic Code THX1137... Destruction protocol: initiate!", "Take a break!" }, // Galactic Destructor - Green
    { 8434, "Punch Range + Punch Damage: Destructor!", "Galactic Code THX1137... Destruction protocol: initiate!", "Take a break!" }, // Galactic Destructor - Purple
    { 8436, "Punch Range + Punch Damage: Destructor!", "Galactic Code THX1137... Destruction protocol: initiate!", "Take a break!" }, // Galactic Destructor - Red
    { 8438, "Punch Range + Punch Damage: Destructor!", "Galactic Code THX1137... Destruction protocol: initiate!", "Take a break!" }, // Galactic Destructor - Blue
    { 8492, "Goin' down to wormtown!", "Wormtouched arms! Digging increased!", "Your wormy arms have wiggled away!" }, // Wormtouch
    { 8604, "Punch Damage: Dungeonist", "Prepare to be pinched!", "Aaaah, soothing!" }, // Crab Claw & Shield
    { 8814, "Punch Damage: SNAKEY SNAP!", "Hissy hair, attack!", "There, there, my pretties - calm yourselves..." }, // Slithering Serpent Hair
    { 8816, "Punch Damage: Astro Beam", "AAAAARRRGH!", "Astro tech removed." }, // Astro Shades - Red
    { 8818, "Punch Damage: Astro Beam", "AAAAARRRGH!", "Astro tech removed." }, // Astro Shades - Orange
    { 8820, "Punch Damage: Astro Beam", "AAAAARRRGH!", "Astro tech removed." }, // Astro Shades - Purple
    { 8822, "Punch Damage: Astro Beam", "AAAAARRRGH!", "Astro tech removed." }, // Astro Shades - Green
    { 8942, "Punch Damage: Crescent Blade!", "Slice is nice!", "Nice slicin' - now take a break!" }, // Dual Crescent Blade
    { 8944, "Punch Damage: Sun Smash!", "Unsheathed the sun! My eyes!", "The sun has set!" }, // Sun Blade
    { 8946, "Punch Damage: Breaker of Storms", "Watch out, storms!", "Storms broken!" }, // Storm Breaker
    { 9006, "Double-Jump + Punch Damage: Anubis Form", "You are one with the spirit of Anubis!", "Return from the afterlife!" }, // Spirit of Anubis
    { 9032, "Punch Damage: Underworld!", "Consumed by the power of the Underworld!", "The scythe returns to its domain!" }, // Scythe of the Underworld
    { 9058, "Punch Damage: Cursed!", "For honor... pah, for darkness!", "Cast away, until it calls again..." }, // Cursed Katana
    { 9082, "Punch Damage: Rocket Power", "Charged to 11!", "What? Are you crazy?" }, // Rocket-Powered Warhammer
    { 9176, "Punch Damage: Armored WinterBot - Fists", "Freezing fists!", "Your hands slowly thaw!" }, // Armored WinterBot - Fists
    { 9194, "Punch Damage: Hammer", "Frozen Hammer Time!", "Back in the tool shed!" }, // Hammer Of Winter
    { 9254, "Punch Damage: Euphoria!", "Firework explosion!", "Feeling underwhelmed..." }, // Euphoric Dragon
    { 9272, "Punch Damage: Draconic Breath", "Unleash the fire!", "Another village spared!" }, // Draconic Claw
    { 9316, "Punch Damage : Beefy Biceps!", "Whoa Momma!", "Wimpy arms!" }, // Beefy Biceps
    { 9326, "Punch Damage: Heartthrob Helm!", "Heartthob Hearts!", "Gone is the manly love!" }, // Golden Heartthrob Helm
    { 9340, "Punch Damage: Roses", "Ready for tonights date!", "Forever alone!" }, // Datemaster's Rose
    { 9342, "Punch Damage: Bling", "Bling Time!", "Boring old me!" }, // Datemaster's Bling
    { 9376, "Punch Damage: Mining Mech", "Heigh-ho, Heigh-ho, it's off to work I go!", "Heigh-ho, Heigh-ho, it's home from I go!" }, // Mining Mech
    { 9410, "Punch Damage: Purple Lightning", "Ultimate POWER!!!", "Noooooooo!" }, // Radiant Doom Staff
    { 9462, "Punch Damage: Hair Punch", "Hair Wax On!", "Hair Wax Off!" }, // Boastful Brawler Hair
    { 9464, "Punch Damage: Hair Punch", "Come out swinging!", "Bad hair day." }, // Powerful Ponytail Hair
    { 9606, "Punch Damage: Doomsday Warhammer", "Warhammer fire up!", "Time to cool down!" }, // Doomsday Warhammer
    { 9654, "Punch Damage: Pineapple Superhero!", "Pineapple Power Activate!", "Pineapple Power Deactivate!" }, // Pineapple Superhero
    { 9698, "Punch Damage: Arm Blaster", "This is Mega err Dude", "I Wily better stop now" }, // Arm Blaster
    { 9714, "Punch Damage: My Pet Sputnik!", "Signal Lost!", "Sending out a signal, is anyone there!" }, // My Pet Sputnik
    { 9716, "Punch Damage: Crystal Infused Sword!", "The power of the crystal flows through you!", "The crystal power flows out of you!" }, // Crystal Infused Sword
    { 9734, "Punch Damage: Starfish Leash", "Stars ready shine!!!", "Time to put the stars to bed!" }, // Starfish Leash
    { 9738, "Punch Damage: Staff of the Deep!", "Let the fish fly!", "Over fished and outta here!" }, // Staff of the Deep
    { 9758, "Punch Damage + Build Range: Neptune's Trident", "Neptune Rising with the waves!", "The storm has passed!" }, // Neptune's Trident
    { 10048, "Punch Damage: TSED!", "Sneak attack active!", "Caaaaaarnivorous reeeeeptileeeee!" }, // Tactical Stealth Espionage Device
    { 10050, "Punch Damage : Really Dangerous Pet Llama", "Armed to the back Llama Teeth!", "No Longer REALLY dangerous!" }, // Really Dangerous Pet Llama
    { 10064, "Punch Damage : Capuchin Leash!", "Ban'armed to the back teeth!", "Stop monkey'ing around now!" }, // Capuchin Leash
    { 10128, "Mechanical Butler : Punch Damage & Punch Range", "Tea for 2 and 2 for tea!", "Down to the tea leaves!" }, // Mechanical Butler
    { 10130, "Sun Shooter Bow : Punch Damage & Punch Range", "May the light of the sun empower you", "Burned-out!" }, // Sun Shooter Bow
    { 10166, "Punch Damage: Haunted Jack O' Lantern", "Pump up the Pumpkin Power!", "Lights out, going mouldy!" }, // Haunted Jack O' Lantern
    { 10232, "Punch Damage : Reanimated Howly Hat", "Full Moon Rising!", "Morning is broken!" }, // Reanimated Howly Hat
    { 10278, "Punch Damage & Light Source : Torch of Enlightenment", "For freedom and liberty!", "Until next time..." }, // Torch of Enlightenment
    { 10330, "Punch Damage & Punch Range: Shadow Crown", "May you have the blackest of Fridays!", "Weekend is over!" }, // Shadow Crown
    { 10388, "Punch Damage: Swordfish Sword!", "Dangerous Fish Activate!", "As dangerous as a Goldfish!" }, // Swordfish Sword
    { 10402, "Punch Damage: Christmas Tree Sword!", "Deck the halls!", "Dropped all the needles!" }, // Christmas Tree Sword
    { 10406, "Punch Damage : Staff of Deepest Winter", "Snow storm!", "Too warm for snow!" }, // Staff of Deepest Winter
    { 10494, "Punch Damage : Walktopian", "Beats up the max!", "Outta batteries" }, // Walktopian
    { 10506, "Punch Damage : Spruce Goose", "The Goose is on the loose!", "Honked out now" }, // Spruce Goose
    { 10578, "Build Range & Punch Damage : Mystic Battle Lance", "Fire burns within you!", "Extinguished!" }, // Mystic Battle Lance
    { 10618, "Speedy & Punch Damage: Pirate Ship!", "Up anchors, set the course for adventure!", "Run aground again!" }, // Perilous Pirate Ship
    { 10652, "Punch Damage: Love Charged", "Powered up with love!", "Just normal love now!" }, // Love Charged Hands
    { 10676, "Punch Damage : Shamrock Shuriken", "Rock the Shamrocks!", "All rocked out!" }, // Shamrock Shuriken
    { 10686, "Punch Damage: Shady Agent Shades!", "Here come the \"shady agents\" in black!", "There go the \"shady agents\" in black!" }, // Shady Agent Shades
    { 10694, "Punch Range & Punch Damage : Mini Minokawa", "Finally full... of suns!", "Sun for my tum tum!" }, // Mini Minokawa
    { 10714, "Punch Damage + Slowfall: Steampunk Arm", "Wind back the Clock!", "Keep on ticking!" }, // Steampunk Arm
    { 10722, "Punch Damage : Bunny Ear Magnifying Glass!", "Curiouser and Curiouser!", "Solved the case!" }, // Bunny Ear Magnifying Glass
    { 10780, "Punch Damage: Giving Growaxe", "Demonic blade.", "Unarmed." }, // Giving Growaxe
    { 10802, "Punch Damage: Sombrero Assault", "3 Hats, free hats, yay... hats!!", "That's enough hats!" }, // Sombrero Assault
    { 10888, "Punch Damage: Giant Pineapple Pizza Paddle!", "Make them know the joys of Pineapple on Pizza!", "This concludes the argument!" }, // Giant Pineapple Pizza Paddle
    { 10894, "Punch Damage: Pineapple Shoulder Cannon!", "Get Juicy!", "Really not juicy any more!" }, // Pineapple Shoulder Cannon
    { 10922, "Punch Damage: Pegasus Lance!", "Pointy flying horse stick activate!", "Nag nag nag!" }, // Pegasus Lance
    { 10994, "Punch Damage: Unknown Space Pet", "Scratch! Attack!", "Tired out!" }, // Unknown Space Pet
    { 10996, "Punch Damage: Space Rover", "Space Rover go go go!", "Space Rover no no no!" }, // Space Rover
    { 11006, "Punch Damage + Speedy: Soul Scythe", "My soul is awakened!", "I need soul food now!" }, // Soul Scythe
    { 11046, "Punch Damage: Hydro Cannon", "Hydro power!", "Time to dry off!" }, // Hydro Cannon
    { 11076, "Ambu-Lance: Punch Damage", "Mecha Medic coming trough!", "Emergency sorted!" }, // Ambu-Lance
    { 11084, "Punch Damage : Beowulf's Blade", "Dragon Flame!!", "Drag-gone!" }, // Beowulf's Blade
    { 11116, "Punch Damage + Punch Power: Crystal Crown", "Spikes and Sparkles!", "No longer shiny!" }, // Crystal Crown
    { 11118, "Punch Damage: Sonic Buster Katana", "Slashing at the speed of sound!", "I shealth my blade!" }, // Sonic Buster Katana
    { 11120, "Punch Damage : Primordial Jade Lance", "Ancient and justified!", "Jaded!" }, // Primordial Jade Lance
    { 11140, "Punch Damage: Legendary Destroyer", "Fists of fury - Activate!!", "No more punchy punchy!" }, // Legendary Destroyer
    { 11244, "Punch Damage & Punch Power: Crystal of Hoa!", "Blooming Awesome!", "Wilted!" }, // Crystal of Hoa
    { 11290, "Punch Damage: Robot Lord Cape", "I have the POWER!!", "I had the Power!" }, // Robot Lord Cape
    { 11298, "Punch Power + Punch Damage: Sakura's Revenge", "Pink and black never look back!", "No longer a ninja!" }, // Sakura's Revenge
    { 11306, "Punch Damage: Clam Cruiser", "Ahoy! A cruisin' we shall go!", "Land lubbers!" }, // Clam Cruiser
    { 11308, "Punch Damage: Royal Clam Cruiser", "Ahoy! A cruisin' we shall go!", "Land lubbers!" }, // Royal Clam Cruiser
    { 11314, "Punch Damage: Cauldron Cannon", "Fire burn and cauldron bubble!", "The charm is firm and good!" }, // Cauldron Cannon
    { 11316, "Punch Damage: Skull of Burning Horrors", "Fatal terror!", "Free to breathe again!" }, // Skull of Burning Horrors
    { 11358, "Punch Damage: Super Slapshot Stick", "Slapshot!", "Back to the bench!" }, // Super Slapshot Stick
    { 11384, "Punch Damage & Punch Range : Matrix Visor", "Wow! That's a lot of numbers", "No numbers, no nothing" }, // Matrix Visor
    { 11458, "Punch Damage: Santa's Super Sack", "Naughty or Nice?!", "List complete!" }, // Santa's Super Sack
    { 11464, "Punch Damage: Ice Dragon Scythe", "Nothing will stand in my way!", "The scythe returns to its velvet case." }, // Ice Dragon Scythe
    { 11482, "Punch Damage: Cloak of S'mores", "Burn my mallow friends!", "No more fire!" }, // Cloak of S'mores
    { 11536, "Beat Box Mask: Punch Damage", "Grab the mic!", "You dropped the beat!" }, // Beat Box Mask
    { 11562, "Punch Damage : Blood Dragon Pet", "Pulsing Power!", "Taking a Break" }, // Pet Blood Dragon
    { 11626, "Punch Damage + Punch Power: Mythic Tiger Crown", "You've got the power!", "You've lost the power!" }, // Mythic Tiger Crown
    { 11630, "Punch Damage + Punch Power: Monkey Warrior's Staff", "Rising against the elite!", "Falling to the ground!" }, // Monkey Warrior's Staff
    { 11672, "Punch Damage + Punch Range: Stained Glass Crown", "Let the light shine!", "Sun's down!" }, // Stained Glass Crown
    { 11674, "Punch Damage: Fancy Flute!", "Ya like Jazz?", "I'll take that as a no" }, // Fancy Flute
    { 11704, "Punch Damage : Alpha Wolf", "Roll in like a wrecking ball!", "Wolf needs a break!" }, // Alpha Wolf
    { 11706, "Punch Damage : Royal Alpha Wolf", "Roll in like a wrecking ball!", "Wolf needs a break!" }, // Royal Alpha Wolf
    { 11716, "Punch Damage: Mallet of Sucelles", "Mallet Time!", "Stop Mallet Time!" }, // Mallet of Sucelles
    { 11764, "Punch Damage: Edison, The Lightbulb", "Lighting up your world!", "Light's out!" }, // Edison, The Lightbulb
    { 11872, "Punch Damage: Comida Crusher", "It takes two to taco!", "I dont want to taco bout it!" }, // Comida Crusher
    { 11876, "Punch Range + Punch Damage: Serpent Shoulders", "A taste of poison paradise!", "Ssssslipped away!" }, // Serpent Shoulders
    { 11994, "Punch Range & Punch Damage : Pineapple of Locksley", "Robbing the full!", "Dropping the bow!" }, // Pineapple of Locksley
    { 12016, "Build Range & Punch Damage: Gwyn's Heirloom", "Slicing!", "Dicing!" }, // Gwyn's Heirloom
    { 12018, "Grow Effect & Punch Damage: Rok's Fists", "Growing Up!", "Growing Down!" }, // Rok's Fists
    { 12022, "Punch Damage: Mek'leth", "Blades of Fury!", "Blunt!" }, // Mek'leth
    { 12052, "Punch Range + Punch Damage: Drednok's Chestplate", "Tentacles of Doom!", "Good once more!" }, // Drednok's Chestplate
    { 12102, "Punch Damage : Zero's Arms", "In control!", "Outta control!" }, // Zero's Arms
    { 12176, "Punch Damage: Poppin' Popsicle Pickaxe", "Sweet Victory!", "Splat!" }, // Poppin' Popsicle Pickaxe
    { 12230, "Punch Damage: Ghost Pirate Scimitar", "A pirate's life for me!", "Shiver me timbers!" }, // Ghost Pirate Scimitar
    { 12232, "Punch Damage: Neon Manta Ray", "Pew Pew Pew!", "The pet swam away!" }, // Neon Manta Ray
    { 12238, "Punch Damage: Cruisin' Crab", "Cruisin' for a bruisin'!", "Left in the sand!" }, // Cruisin' Crab
    { 12284, "Punch Damage: Pet Royal Guard", "Raise up his sword!", "Put down his sword!" }, // Pet Royal Guard
    { 12286, "Punch Damage: Pet Pink Crocodile", "It's Hammer Time!", "Music hit it too hard!" }, // Pet Pink Crocodile
    { 12342, "Punch Damage: Mageblade!", "Bringing the thunder!", "Out of charge." }, // Mageblade
    { 12356, "Punch Damage: Garuda Battle Axe!", "For Glory!", "Forsaken!" }, // Garuda Battle Axe
    { 12368, "Punch Damage : Strange Eddie Axe!", "Making metal music!", "I don't like this!" }, // Strange Eddie Axe
    { 12374, "Punch Damage: Mighty Legend Gauntlets", "Spirit Punch!", "Spirit Calm!" }, // Mighty Legend Gauntlets
    { 12392, "High Jump + Punch Damage: Oldsock's Old Mate Ricky", "Pouch Power!", "Out of pouch!" }, // Oldsock's Old Mate Ricky
    { 12420, "Punch Damage: Skull Surged Veins", "Powered up with skull!", "Just dead on the inside now!" }, // Skull Surged Veins
    { 12564, "Punch Damage: Gatling Gum!", "", "" }, // Gatling Gum
    { 12628, "Punch Range & Punch Damage: Shattered Spear", "Charge!", "Recharge!" }, // Shattered Spear
    { 12658, "Punch Damage: Fist of Vengeance", "It's morbid time!", "It's resting time!" }, // Fist of Vengeance
    { 12850, "Punch Damage : Growtronic Food Replicator", "Bon Appetite!", "Bon Voyage!" }, // Growtronic Food Replicator
    { 12862, "Punch Damage: Scepter of Shadows", "Out of the Shadows!", "Back in the Shadows!" }, // Scepter of Shadows
    { 12880, "Punch Damage: Freezing Fists", "Freeze it!", "Cool it!" }, // Freezing Fists
    { 12884, "Punch Damage + Punch Power: Candle Crown", "Shine bright!", "Not Shining!" }, // Candle Crown
    { 12886, "Punch Range & Punch Damage : Icicle Lance", "Ice ice stabby!", "Back to the cooler!" }, // Icicle Lance
    { 12958, "Punch Damage + Punch Power: Infinity Crown", "Infinite Power!", "Finite Power!" }, // Infinity Crown
    { 12990, "Punch Power + Punch Damage: Disco Fever", "Feel the city breakin' and everybody shakin'!", "No longer a ninja!" }, // Disco Fever
    { 12992, "Punch Damage + Punch Range: Greased Lightning Guitar", "Four speed on the floor!", "Waiting on the door!" }, // Lightning Guitar
    { 12994, "Punch Damage : Rave Cap", "Disco Wonderland!", "Disco Horrorland!" }, // Rave Cap
    { 13050, "Punch Damage + Punch Power: Mythic Vermillion Crown", "You've got the power!", "You've lost the power!" }, // Mythic Vermillion Crown
    { 13060, "Punch Range + Punch Damage: Lunar Drum", "Sound the alarm!", "Put on mute." }, // Lunar Drum
    { 13114, "Punch Damage : Stained Glass Scepter", "Let the light shine!", "Sun's down!" }, // Stained Glass Scepter
    { 13116, "Punch Damage : Crimson Thief Mask", "No power, no love!", "That's the power of love!" }, // Crimson Thief Mask
    { 13118, "Free Hugs : Bear That Cares", "Free Hugs!", "So lonely!" }, // Bear That Cares
    { 13136, "Punch Damage : Golden Stained Glass Scepter", "Let the light shine!", "Sun's down!" }, // Golden Stained Glass Scepter
    { 13190, "Punch Range & Punch Damage : Dagger of Time", "Time to attack!", "Time to recharge!" }, // Dagger of Time
    { 13366, "Punch Damage + Punch Range: Carrot Lance", "Superior eyesight!", "I can't see clearly now!" }, // Carrot Lance
    { 13396, "Punch Damage + Double Jump: World Owner Blingin' Chain!", "Out of bright!", "Out of sight!" }, // World Owner Blingin' Chain
    { 13398, "Punch Damage + Double Jump + Royal Rainbows: Royal World Owner Blingin' Chain!", "Out of bright!", "Out of sight!" }, // Royal World Owner Blingin' Chain
    { 13410, "Punch Range + Punch Damage : Healing Beam!", "", "" }, // Healing Beam
    { 13428, "Volcanic Pauldrons: Fireproof + Punch Damage", "It's flaming time!", "Dosed off!" }, // Volcanic Pauldrons
    { 13430, "Aquatic Volcanic Pauldrons: Fireproof + Punch Damage", "Ready to erupt!", "Pumice!" }, // Aquatic Volcanic Pauldrons
    { 13484, "Punch Damage: Black Tie Baller Cane", "The Power of Money", "Back on the Streets" }, // Black Tie Baller Cane
    { 13486, "Punch Damage + Punch Range : Pineapple Bussin' Sword!", "Juiced up!", "Out of Juice!" }, // Pineapple Bussin' Sword
    { 13488, "Punch Damage + Punch Range : Kiwi Bussin' Sword!", "Juiced up!", "Out of Juice!" }, // Kiwi Bussin' Sword
    { 13490, "Punch Damage + Punch Range : Papaya Bussin' Sword!", "Juiced up!", "Out of Juice!" }, // Papaya Bussin' Sword
    { 13492, "Punch Damage + Punch Range : Watermelon Bussin' Sword!", "Juiced up!", "Out of Juice!" }, // Watermelon Bussin' Sword
    { 13494, "Punch Damage + Punch Range : Dragon Fruit Bussin' Sword!", "Juiced up!", "Out of Juice!" }, // Dragon Fruit Bussin' Sword
    { 13496, "Punch Damage : Porcupineapple Pair", "I have pineapples!", "I don't have pineapples!" }, // Porcupineapple Pair
    { 13498, "Punch Damage + Speedy: Fruit Brigade", "Juiced up!", "Out of Juice!" }, // Fruit Brigade
    { 13566, "Speedy in Water + Punch Damage: Neptune's Armor", "Waves of Glory!", "Washed Away!" }, // Neptune's Armor
    { 13580, "Punch Damage + Punch Power : Pearl Shark Crown", "We're gonna need a bigger boat!", "We're gonna need a bigger shark!" }, // Pearl Shark Crown
    { 13606, "Punch Damage: Ultra Violet Sword", "You can't handle the power!", "Time to cool down!" }, // Ultraviolet Sword
    { 13638, "Punch Damage + Punch Range: Lembuswana Trident!", "Channeling the power of the Lembuswana!", "Connection to the power of Lembuswana has been severed!" }, // Lembuswana Trident
    { 13688, "Punch Damage + Punch Range: School Bag", "School's Out!", "Time to study!" }, // School Bag
    { 13710, "Punch Damage + Punch Range: Dark Magic Katana!", "Fight fire with fire!", "Out of fuel!" }, // Dark Magic Katana
    { 13824, "Speedy + Punch Damage: Aurorasaurus Rex", "Roar Roar Roar Roar Roar!", "Ahhhhhhhhh!" }, // Aurorasaurus Rex
    { 13826, "Speedy + Punch Damage: Royal Aurorasaurus Rex", "Roar Roar Roar Roar Roar!", "Ahhhhhhhhh!" }, // Royal Aurorasaurus Rex
    { 13828, "Punch Damage : Soul Harvester's Scythe", "Become the Reaper!", "Mere mortal!" }, // Soul Harvester's Scythe
    { 13932, "Light Source + Punch Damage: Crystal Crown", "Shine bright like a diamond!", "No shine for you!" }, // Heart of Diamond Crown
    { 13970, "Punch Damage : Spooky Stained Glass Scepter", "Let the light blind!", "Moon's down!" }, // Spooky Stained Glass Scepter
    { 14018, "Punch Damage: Greatest Swordsman's Dual Wield", "Hunting Pirates!", "Hunted!" }, // Greatest Swordsman's Dual Wield
    { 14026, "Punch Damage: Ultraviolet Sword", "Stabilizing Sword!", "You can't handle the power!" }, // Black Ultraviolet Sword
    { 14046, "Punch Damage + Punch Range: Feathered Polearm", "It's stuffin' time!", "Stuffed to the brim!" }, // Feathered Polearm
    { 14050, "Punch Damage + Punch Range: Band Leader's Baton", "Go to town riding a pony!", "Stick a feather on your hat and call it macaroni!" }, // Band Leader's Baton
    { 14084, "Punch Damage + Punch Range: Growch Biceps", "You won't like me when I'm angry!", "You won't like me when I'm hungry!" }, // Growch Biceps
    { 14086, "Double Jump + Punch Damage: Infinity Aura", "This isn't even my final form!", "Transformation Sanctum!" }, // Infinity Aura
    { 14090, "Punch Damage & Punch Range : Missile Toad Pet!", "Target Acquired!", "Canopy! Canopy! Canopy!" }, // Missile Toad Pet
    { 14092, "Punch Range + Punch Damage : Snowglobe Staff", "Jingle all the way!", "Jingle bell rock-bottom!" }, // Snowglobe Staff
    { 14158, "Punch Damage + Punch Range : Crabbitz's Golden Crab Claw", "Dazzle like a diamond in the rough!", "Fish are dumb, dumb, dumb!" }, // Crabbitz's Golden Crab Claw
    { 14194, "Punch Damage + Punch Power: Mythic Azure Crown", "You've got the power!", "You've lost the power!" }, // Mythic Azure Crown
    { 14240, "Lucky in Love & Punch Range & Punch Damage : Pet Mech Robot", "Take to the skies and increased chance of Golden Heart Crystal!", "Fallen from love!" }, // Pet Mech Robot
    { 14258, "Punch Damage + Punch Range: Dual Spears of Diarmuid", "Double Power!", "Zero Power!" }, // Dual Spears of Diarmuid
    { 14292, "Punch Damage + Punch Range: Bullfrog", "Serve the light!", "In the dark!" }, // Bullfrog
    { 14298, "Punch Damage + Light Source: Jade's Dai-Jo Staff", "Jambalaya!", "Get the heck outta here!" }, // Jade's Dai-Jo Staff
    { 14302, "Punch Damage + Punch Range: Qays & Layla", "Now an immortal!", "Mortal again!" }, // Qays & Layla
    { 14306, "Punch Damage : Cpatin Laserhawk's Arm!", "Target Acquired!", "Lost Target!" }, // Captain Laserhawk's Arm
    { 14346, "Punch Range + Punch Damage : Smashin' Pot", "Buddy Smash!", "Be gone demon!" }, // Smashin' Pot
    { 14380, "Punch Damage: Fierce Wingman Blades", "Super Hero!", "Powerless!" }, // Fierce Wingman Blades
    { 14418, "Punch Damage + Punch Range: Buster Brush", "Ink Ink Buddy!", "Out Of Ink!" }, // Buster Brush
    { 14554, "Punch Range + Punch Damage : Mixed Fruit Bender", "Jack of all fruits!", "Master of none!" }, // Mixed Fruit Bender
    { 14558, "Punch Range + Punch Damage : Watermelon Chunkzooka", "Watermelon Sugar High!", "Watermelon Sugar Low!" }, // Watermelon Chunkzooka
    { 14608, "Punch Damage : Crab Claws", "The claws!", "Oh crab!" }, // Crab Claws
    { 14622, "Punch Range + Punch Damage: Arcane Armor", "Abracadabra!", "Misspelt!" }, // Arcane Armor
    { 14624, "Punch Range + Punch Damage: Royal Arcane Armor", "Abracadabra!", "Misspelt!" }, // Royal Arcane Armor
    { 14630, "Punch Damage + Punch Range: Lightning Lord's Trousers", "Unlimited power!", "Out of energy!" }, // Lightning Lord's Trousers
    { 14692, "Punch Damage: Corrupted Blade", "The virus overtakes you.", "The infection subsides." }, // Corrupted Blade
    { 14706, "Punch Damage : ChiggaLam's Hachimaki", "Wax On!", "Wax Off!" }, // ChiggaLam's Hachimaki
    { 14710, "Punch Damage : Misthios' Hugo", "Bark, bark, bark!", "Sleeping!" }, // Misthios' Hugo
    { 14764, "Punch Damage : Blade of Revolt", "Jackpot!", "Never cry!" }, // Blade of Revolt
    { 14796, "Punch Range & Punch Damage : Scarecrow's Chains!", "Get over here!", "Brutality!" }, // Scarecrow's Chains
    { 14818, "Punch Damage + Punch Range : Muscle Minigun", "Ripped Ratatata!", "Cheat Day!" }, // Muscle Minigun
    { 14820, "Punch Damage + Punch Range : Royal Muscle Minigun", "Ripped Ratatata!", "Cheat Day!" }, // Royal Muscle Minigun
    { 14832, "Build Range + Punch Damage : Incognito Hat", "You can't see me!", "Now you see me!" }, // Incognito Hat
    { 14834, "Punch Damage + Punch Range : Primal Bow", "Bullseye!", "You have failed this city!" }, // Primal Bow
    { 14838, "Build Range + Punch Damage : Reality Visor", "Around the world, around the world!", "Stranded!" }, // Reality Visor
    { 14864, "Punch Damage: Count Duckula", "Blah! Blah! Blah!!", "Smell of Garlic!" }, // Count Duckula
    { 14914, "Punch Range + Punch Damage: Mighty Eagle", "Mightier than the pen!", "Scared off!" }, // Mighty Eagle
    { 14960, "Punch Damage + Punch Range: Pet Stealth Mech Robot", "Take to the skies!", "Soar out!" }, // Pet Stealth Mech Robot
    { 14964, "Punch Damage + Punch Range: Dual Obsidian Spears", "Double Power!", "Zero Power!" }, // Dual Obsidian Spears
    { 14982, "Punch Damage + Punch Range: Moon Greatsword", "The night is long...", "...but cold and dark" }, // Moon Greatsword
    { 15022, "Punch Range + Punch Damage: Fist of Infinity", "Perfectly balanced... as all things should be!", "You could not live with your own failure!" }, // Fist of Infinity
    { 15080, "Punch Damage: Icy Daggers of Deepest Winter", "Let's see how many they can handle!", "There's always more where that came from!" }, // Icy Daggers of Deepest Winter
    { 15118, "Punch Damage + Punch Range: Party Drumsticks", "Drum to the beat!", "Just beat it!" }, // Party Drumsticks
    { 15122, "Punch Range + Punch Damage: Loki's Scepter", "Filled with Glorious Purpose!", "For all time. Always." }, // Loki's Scepter
    { 15154, "Punch Damage + Punch Power: Mythic Tortoise Charm", "You've got the power!", "You've lost the power!" }, // Mythic Tortoise Charm
    { 15182, "Punch Damage: Dragonhunter's Blade", "Rock the dragon!", "Hidden dragon!" }, // Dragonhunter's Blade
    { 15184, "Punch Range + Punch Damage: Dragonhunter's Dual Wield", "Rock the Dragon!", "Hidden Dragon!" }, // Dragonhunter's Dual Wield
    { 15190, "Punch Damage + Punch Range: Golden Sparkling Mallet", "Shining, Shimmering, Splendid!", "Can't touch this!" }, // Golden Sparkling Mallet
    { 15198, "Punch Damage + Punch Range: Sparkling Mallet", "Shining, Shimmering, Splendid!", "Can't touch this!" }, // Sparkling Mallet
    { 15234, "Punch Range + Punch Damage : Cu Chulainn's Mythical Lance", "Zero to Hero!", "Hero to Zero!" }, // Cu Chulainn's Mythical Lance
    { 15276, "Punch Damage: Ash's Blade", "BUMP!", "KO!" }, // Ash's Blade
    { 15394, "Punch Damage + Punch Range: Flying Bell", "Eggs Away!", "My precious!" }, // Flying Bell
    { 15432, "Punch Range + Punch Damage : Volcanic Cannon", "Flame on!", "Flame off!" }, // Volcanic Cannon
    { 15434, "Punch Range + Punch Damage : Aquatic Volcanic Cannon", "Flame on!", "Flame off!" }, // Aquatic Volcanic Cannon
    { 15458, "Punch Damage + Punch Range: Kiwi Khopeshes", "Juiced Up!", "Out of Juice!" }, // Kiwi Khopeshes
    { 15462, "Punch Damage + Punch Range: Papaya Gatling Gun", "Ratatata!", "Out of ammo!" }, // Papaya Gatling Gun
    { 15500, "Punch Damage + Punch Range: Great Pink Jawbreakers", "Catch thee jaws!", "No time to chomp!" }, // Great Pink Jawbreakers
    { 15504, "Punch Damage + Punch Range: Riffstorm", "Let's rock this party!", "Party's over!" }, // Riffstorm
    { 15506, "Punch Damage + Punch Range : Royal Riffstorm", "Let's rock this party!", "Party's over!" }, // Royal Riffstorm
    { 15514, "Punch Range + Punch Damage : Mechasaurus Rex", "Say hello to my little friend!", "Say goodbye to my little friend!" }, // Mechasaurus Rex
    { 15574, "Punch Range + Punch Damage: Scythed Hero Scythes", "Scythes out!", "Scythes down..." }, // Scythed Hero Scythes
    { 15614, "Punch Range + Punch Damage : NewWool's Whip of Knit", "Watch me whip!", "Watch me nae nae!" }, // NewWool's Whip of Knit
    { 15700, "Punch Range + Punch Damage: Pop Idol's Shin-kal", "Knives out!", "Fit check for my napalm era!" }, // Pop Idol's Shin-kal
    { 15724, "Punch Damage + Punch Range: Ring Lord's Mace", "Arrived precisely when needed!", "All right, then. Keep your secrets!" }, // Ring Lord's Mace
    { 15766, "Punch Damage + Punch Range: Fists of the Undercity", "Bleeding for vengeance", "Just raw knuckles" }, // Fists of the Undercity
    { 15768, "Punch Damage + Punch Range: Royal Fists of the Undercity", "Bleeding for vengeance", "Just raw knuckles" }, // Royal Fists of the Undercity
    { 15776, "Punch Damage + Punch Range: Condiment Blasters", "Ready to serve!", "Served up!" }, // Condiment Blasters
    { 15778, "Punch Range + Punch Damage : Cornucopia Cannon", "Ratatata!", "Out of juice!" }, // Cornucopia Cannon
    { 15788, "Punch Damage : Giant Turkey Leg", "Yummy!", "Too full!" }, // Giant Turkey Leg
    { 15858, "Punch Damage + Light Source: Staff of the North Star", "Let there be light!", "Who turned off the lights?" }, // Staff of the North Star
    { 15888, "Punch Damage + Punch Range: Battlegrid Discs", "Fight for the user!", "Fight against the user!" }, // Battlegrid Discs
    { 15890, "Double Jump + Punch Damage: Beatmaster Aura", "Can't stop the feeling!", "Stopped the feeling!" }, // Beatmaster Aura
    { 15910, "Punch Damage + Punch Range: Draconic Guardian", "Growtopians, I need firepower!", "Dishonor on you! Dishonor on your cow!" }, // Draconic Guardian
    { 15912, "Light Source + Punch Damage: Fists of Iron", "Powered up!", "Powered down!" }, // Fists of Iron
    { 15948, "Punch Damage + Punch Range: Angelic : Hair Longbow", "I have a dream!", "Dreams crushed!" }, // Hair Longbow
};

/** The item's record in the sorted table; nullptr if there is none. */
template<std::size_t N>
inline const playmod_item *find_playmod(const playmod_item (&table)[N], int id) noexcept
{
    const playmod_item *first = std::begin(table), *last = std::end(table);
    const playmod_item *it = std::lower_bound(first, last, id, [](const playmod_item &p, int v) { return p.id < v; });
    return (it != last && it->id == id) ? it : nullptr;
}

/** Returns the record if the item gives double jump, otherwise nullptr. */
inline const playmod_item *double_jump_item(int id) noexcept { return find_playmod(DOUBLE_JUMP_ITEMS, id); }

/** Returns the record if the item gives "Punch Damage" (Enhanced Digging), otherwise nullptr. */
inline const playmod_item *punch_damage_item(int id) noexcept { return find_playmod(PUNCH_DAMAGE_ITEMS, id); }

/*
  Other mods the server acts on (written by hand, not generated):
    - Sack O' Joy: "Cheerful Giver", you scatter your own gems as you move (movement.cpp).
    - Stone Spear: "Throwing Spear", a Punch Range mod (one tile further); its
      punch effect (53) throws the spear.
    - Fire Hose: "Fire Hose", Punch Power and Punch Range; it puts fires out
      and does no damage to blocks (gamePacket/tile_change.cpp).
    - No-Face: "Mark of Growganoth", the eyes and the mouth vanish (character
      state 0x10, SetClothing.cpp).
  Sorted by item id.
*/
constexpr short SACK_O_JOY = 240;
constexpr short RING_OF_FORCE = 1874, RING_OF_WINDS = 1876, THE_ONE_RING = 1904, RING_OF_WISDOM = 1996, RING_OF_WATER = 2970, RING_OF_SAVINGS = 3140,
                RING_OF_SHRINKING = 6028, RING_OF_NATURE = 6846, RING_OF_NIGHT = 8962, RING_OF_RANGE = 11094;
constexpr short FIRE_HOSE = 3066;
constexpr short NO_FACE = 3774;
inline constexpr playmod_item OTHER_MOD_ITEMS[] = {
    { SACK_O_JOY, "Cheerful Giver", "You suddenly feel very generous!", "Bah, humbug." }, // Sack O' Joy
    { 898, "Putt Putt Putt", "Tractors are not speedy.", "You can walk faster than that thing!" }, // Dear John Tractor (Tree Harvesting, gamePacket/movement.cpp)
    /* The Carnival's rings (wiki, Category:Rings; Ring Of Force is a Punch Damage item) - SetClothing.cpp, peer.cpp, tile_change.cpp, carnival.cpp */
    { RING_OF_WINDS, "Slow Fall", "", "" }, // Ring Of Winds: glide down holding jump
    { THE_ONE_RING, "The One Ring", "No one will take your precious!", "I guess someone took your precious." }, // The One Ring: the skin turns invisible
    { RING_OF_WISDOM, "XP Buff", "", "" }, // Ring of Wisdom: 10% chance of double XP
    { 2204, "Geiger Counting", "You are detecting radiation...", "Geiger Counter removed." }, // Geiger Counter
    { RING_OF_WATER, "Slightly Damp", "You are keeping your cool!", "It's getting hot in here!" }, // Ring Of Water: Speedy in Water, Fireproof, light blue skin
    { FIRE_HOSE, "Fire Hose", "Where does the water come from?", "Guess you finally ran out of water." }, // Fire Hose
    { NO_FACE, "Mark of Growganoth", "You've got quite a pokerface.", "Your face is back!" }, // No-Face
    { 4126, "Throwing Spear", "You got a spear, so toss it.", "Enough of that" }, // Stone Spear
    { RING_OF_SHRINKING, "Ring of Shrinking", "You feel your body shrinking.", "You grow back to your normal size." }, // Ring Of Shrinking (CHAR_FLAG2_SHRINK_ME)
    { RING_OF_NATURE, "Reduce Growtime...", "Effortless Growth...", "Aw, no more extra growth." }, // Ring of Nature: trees planted grow 2% faster
    { RING_OF_NIGHT, "Night Vision: Ring of Night", "Piercing the darkness!", "Dark, darker, darker still! Your eyes fade to black." }, // Ring of Night: a light source
    { RING_OF_RANGE, "Extended Punch and Build Range...", "Stretch Growstrong!", "Snapped!" }, // Ring of Range: +3 in your own worlds, +1 elsewhere
    /* Grow Voucher items (wiki Soulbinder / Guardian Charm, added by hand 2026-11-07) */
    { 13632, "Punch Range + Build Range: Soulbinder", "Oh oh oh it's magic!", "Oh oh oh it's tragic!" }, // Soulbinder
    { 15618, "High Jump + Punch Range : Guardian Charm", "Blessed!", "Cursed!" }, // Guardian Charm
    /* September 2025's Item Of The Season (wiki "Battalion Chestplate": Added "Hunting!", Removed "Hunted!"; Grow Pass, grow_pass.cpp) */
    { 15674, "High Jump + Speedy : Battalion Chestplate", "Hunting!", "Hunted!" }, // Battalion Chestplate
    { 15676, "High Jump + Speedy : Royal Battalion Chestplate", "Hunting!", "Hunted!" }, // Royal Battalion Chestplate
};

/** Returns the record if the item gives one of the other mods, otherwise nullptr. */
inline const playmod_item *other_mod_item(int id) noexcept { return find_playmod(OTHER_MOD_ITEMS, id); }
