/**
 * Growtopia's events as the game server knows them (server/include/automate/events.hpp).
 * The order is the storage order of server_control.events / events_live: append only.
 * `dates` is the calendar; "staff" events have no fixed date and run only when opened.
 * `brings` is what the game turns on while it runs (server/include/automate/event_goods.hpp,
 * automate/world_events.cpp, resources/store.txt "event:<key>" packs, the event worlds).
 */
export const GAME_EVENTS = [
  { key: "halloween", name: "Halloween Week", dates: "October 24 - November 3", brings: "GROWGANOTH opens; Halloween Gift Boxes drop from broken blocks. Store: Gift of Growganoth (10)." },
  { key: "winterfest", name: "WinterFest", dates: "December 14 - January 4", brings: "GROWCH opens. Winter Gifts drop from broken blocks. Store: Winter Gifts, Snow Husky." },
  { key: "patricks", name: "St. Patrick's Week", dates: "March 14 - 21", brings: "The BLARNEY worlds open; Cloverleafs and Lucky Clovers drop from broken blocks. Store: St. Patrick's Pack." },
  { key: "carnival", name: "Carnival", dates: "one Friday - Sunday a month", brings: "The CARNIVAL worlds open." },
  { key: "valentines", name: "Valentine's Week", dates: "February 13 - 20", brings: "Golden Booty Chests drop from broken blocks. Store: Valentine's Goodies (5 Golden Booty Chests + a Valentine's Card)." },
  { key: "lunar", name: "Lunar New Year", dates: "a week from the Lunar New Year", brings: "Fortune Cookies (now and then a Lucky one) drop from broken blocks. Store: Lunar Chest." },
  { key: "easter", name: "Easter Week", dates: "Thursday - Wednesday around Easter", brings: "Easter eggs drop from broken blocks. Store: Golden Egg Carton." },
  { key: "cinco", name: "Cinco de Mayo Week", dates: "May 1 - 7", brings: "Fuzzy Pinata Blocks drop from broken blocks; more Pinata Bashes. Store: Pinata Whistle." },
  { key: "summerfest", name: "SummerFest", dates: "July 10 - 17", brings: "Fireworks drop from broken blocks; Summer Surprises drop SummerFest items. Store: Beach Blast Bingo." },
  { key: "harvest", name: "Harvest Festival", dates: "a week around the Mid-Autumn Festival", brings: "Mooncakes drop from harvested trees; Ancestor Ghosts appear. Store: Harvest Pack." },
  { key: "thanksgiving", name: "Thanksgiving Week", dates: "around the fourth Thursday of November", brings: "Organic Turkey Feathers drop from broken blocks; more Turkey Rushes; Friday - Sunday blocks drop twice the gems. Store: Thanksgiving Bells, Turkey Hunting Pack, Black Friday Black Box." },
  { key: "anniversary", name: "Anniversary Week", dates: "staff", brings: "Party Poppers drop from broken blocks; Anniversary Parties pop up in busy worlds. Store: Mega Party Pack (5 Party-In-A-Boxes, each one starts a party)." },
  { key: "paw", name: "Player Appreciation Week", dates: "staff", brings: "A gift at the first login of each day (2,500 Gems and a goodie). Store: Player Appreciation Week Bingo!" },
  { key: "ubiweek", name: "UbiWeek", dates: "staff", brings: "UbiCrates drop from broken blocks (smash one for Ubisoft items). Store: UbiCrate." },
  { key: "g4g", name: "Grow4Good", dates: "staff", brings: "The Grow4Good theme; Grow4Good Gift Hampers drop from broken blocks." },
  { key: "pineapple", name: "Super Pineapple Party", dates: "staff", brings: "Pineapples drop from broken blocks and harvested trees (now and then a Super Pineapple); Lucky Drops are pineapples. Store: Super Pineapple Party Crate." },
  { key: "geiger", name: "Geiger Day", dates: "the 5th of every month", brings: "Geiger Counters charge in 15 minutes." },
] as const;

export type GameEventKey = (typeof GAME_EVENTS)[number]["key"];

/** 0 = the calendar decides, 1 = open, 2 = closed (one digit per event). */
export type EventMode = 0 | 1 | 2;

/**
 * The line the game shows at login and in the gazette while an event runs
 * (GREETINGS in server/include/automate/events.cpp), with the game's colour
 * codes; same order as GAME_EVENTS.
 */
export const EVENT_GREETINGS: readonly string[] = [
  "`4Halloween Week is here!`` Climb to the Maw in `wGROWGANOTH`` - if you dare.",
  "`2Happy WinterFest!`` Spread some holiday cheer.",
  "`2Happy St. Patrick's Week!`` Kiss the Blarney Stones in `wBLARNEY``.",
  "`5The Carnival is in town!`` Win prizes at `wCARNIVAL``.",
  "`4Happy Valentine's Week!``",
  "`4Happy Lunar New Year!``",
  "`5Easter Week is here!`` Happy egg hunting!",
  "`2Cinco de Mayo Week!`` Fiesta time!",
  "`3Party down, it's `4SummerFest!`` Collect Fireworks and celebrate!``",
  "`6The Harvest Festival is here!`` Mooncakes for everyone!",
  "`5Happy Thanksgiving Week!``",
  "`9It's Anniversary Week!`` Thanks for growing with us!",
  "`9Player Appreciation Week!`` This one is for you!",
  "`5UbiWeek is on!`` Special items all week.",
  "It's `2Grow4Good!`` Complete tasks, earn rewards and contribute to a great cause!",
  "`6Super Pineapple Party!`` Pineapples everywhere!",
  "`2It's Geiger Day!`` Geiger Counters charge in 15 minutes - go hunt for radiation!",
];

/** The events running now, from server_control.events_live ("1001...": one digit per event). */
export function liveEvents(live: string) {
  return GAME_EVENTS.map((e, i) => ({ ...e, greeting: EVENT_GREETINGS[i] ?? "" })).filter((_, i) => live[i] === "1");
}

/**
 * The gazette banner of an event (the everyday one without): the same
 * pictures as the game's gazette, made by scripts/event-banners.mjs.
 */
export function gazetteBanner(key?: string | null): string {
  return key && GAME_EVENTS.some((e) => e.key === key) ? `/brand/gazette/${key}.png` : "/brand/gazette/default.png";
}
