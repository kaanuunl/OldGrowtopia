/**
 * THE GAZETTE BANNER OF EVERY EVENT - one picture per Growtopia event plus
 * the everyday one, the same in the game and on the website.
 *
 *   (in the site image, see scripts/art-kit.mjs)  node scripts/event-banners.mjs
 *
 * Output:
 *   public/brand/gazette/<key>.png      the website's gazette (src/components/gazette.tsx)
 *   public/brand/gazette-banner.png     the everyday one (older links)
 *   game-overrides/interface/large/news_banner.rttex   the everyday one in the game
 *   game-overrides/<FILES[key]>          each event's banner in the game
 *   game-overrides/hashes.txt            rewritten
 *
 * HOW THE GAME GETS THEM: a client downloads only the files items.dat names
 * (an item's texture or extraFile) whose hash differs from its copy. The
 * Starship Hull blocks name old gazette buttons as their extraFile - a block
 * never uses its extraFile, it is only a download hint, and our gazette has no
 * such buttons. We serve each event's banner under one of those names: the
 * game server writes our hashes into the items.dat it sends
 * (database/items.cpp), every client downloads all of them once, and the
 * gazette shows the one of the first event running now
 * (automate/holiday.cpp holiday_banner() - keep its table the same as FILES).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import {
  ROOT, loadSharp, seeded, linear, radial, rays, cloud, hills, sparkle, star, heart, snowflake, leaf, clover, confetti, bat,
  lantern, balloon, burst, bunting, pine, palm, egg, radiation, title, sprite, logoWithShadow, encodeRttex,
} from "./art-kit.mjs";
import { writeOverrideHashes } from "./pin-cdn-files.mjs";

const W = 985, H = 256;
const OUT = join(ROOT, "game-overrides");
const SITE = join(ROOT, "public", "brand", "gazette");

/** event key -> the gazette button name it is served under (Starship Hull block in brackets). */
export const FILES = {
  halloween: "interface/large/gazette/gazette_3columns_feature_btn01.rttex", // 6566
  winterfest: "interface/large/gazette/gazette_3columns_feature_btn02.rttex", // 6568
  patricks: "interface/large/gazette/gazette_3columns_forum_btn01.rttex", // 6570
  carnival: "interface/large/gazette/gazette_5columns_social_btn01.rttex", // 6572
  valentines: "interface/large/gazette/gazette_5columns_social_btn02.rttex", // 6574
  lunar: "interface/large/gazette/gazette_5columns_social_btn03.rttex", // 6576
  easter: "interface/large/gazette/gazette_5columns_social_btn04.rttex", // 6578
  cinco: "interface/large/gazette/gazette_5columns_social_btn05.rttex", // 6580
  summerfest: "interface/large/gazette/gazette_3columns_policy_btn01.rttex", // 6582
  harvest: "interface/large/gazette/gazette_3columns_policy_btn02.rttex", // 6584
  thanksgiving: "interface/large/gazette/gazette_3columns_policy_btn03.rttex", // 6586
  anniversary: "interface/large/gazette/gazette_3columns_community_btn01.rttex", // 6588
  paw: "interface/large/gazette/gazette_3columns_community_btn02.rttex", // 6590
  ubiweek: "interface/large/gazette/gazette_3columns_community_btn03.rttex", // 6592
  g4g: "interface/large/gazette/gazette_3columns_feature_btn03.rttex", // 6596
  pineapple: "interface/large/gazette/gazette_3columns_forum_btn03.rttex", // 6632
  geiger: "interface/large/gazette/gazette_3columns_feature_btn04.rttex", // 6652
};

const scatter = (rand, n, fn, box = [0, 0, W, H]) => {
  let out = "";
  for (let i = 0; i < n; i++) out += fn(box[0] + rand() * (box[2] - box[0]), box[1] + rand() * (box[3] - box[1]), rand, i);
  return out;
};
const sparkles = (rand, n, color = "#ffffff", box) => scatter(rand, n, (x, y, r) => sparkle(x, y, 3 + r() * 6, color, 0.55 + r() * 0.45), box);

/*
  Every theme: the sky, what is drawn behind the hills (back), the hills
  (three colours, far to near), what stands in front of them (front), the
  title (one or two lines) and a short line under it, and the game's own
  items standing on the hills.
*/
const THEMES = {
  default: {
    seed: 1, sky: [[0, "#4fc3f7"], [0.55, "#9fd6f7"], [1, "#c4b8f2"]],
    back: (r) => `<circle cx="880" cy="66" r="72" fill="#fff6a8" opacity="0.35"/>${rays(880, 66, 28, 420, "#ffffff", 0.13)}<circle cx="880" cy="66" r="44" fill="url(#sun)"/>${cloud(110, 54, 1.1)}${cloud(300, 26, 0.7, "#ffffff", 0.8)}${cloud(700, 40, 0.9)}${cloud(560, 118, 0.6, "#ffffff", 0.7)}`,
    defs: radial("sun", [[0, "#fffbd0"], [0.7, "#ffe44d"], [1, "#f5c935"]]),
    hills: ["#a497e6", "#8c72d6", "#6f49b8"],
    front: (r) => sparkles(r, 10, "#ffffff", [20, 10, 965, 160]),
    sprites: [[242, 70, 172], [1796, 850, 176], [7188, 160, 192], [1458, 760, 196]],
    centered: true,
  },
  halloween: {
    seed: 2, sky: [[0, "#0d0720"], [0.55, "#3a1450"], [1, "#c2531c"]],
    defs: radial("moon", [[0, "#fffbe0"], [0.8, "#ffe9a0"], [1, "#f2c66a"]]),
    back: (r) => `<circle cx="868" cy="62" r="70" fill="#ffd27a" opacity="0.18"/><circle cx="868" cy="62" r="42" fill="url(#moon)"/><circle cx="852" cy="52" r="7" fill="#e9c77a" opacity="0.6"/><circle cx="880" cy="74" r="5" fill="#e9c77a" opacity="0.6"/>
      ${scatter(r, 9, (x, y, q) => bat(x, y, 0.7 + q() * 0.8, "#1a0f24", 0.9), [440, 12, 960, 120])}${sparkles(r, 14, "#ffe9c0", [0, 0, W, 110])}`,
    hills: ["#3b1748", "#26102f", "#140818"],
    front: (r) => `<g fill="#0b0410"><path d="M620 236 L626 180 L612 160 M626 180 L640 158 M622 196 L606 186" stroke="#0b0410" stroke-width="6" stroke-linecap="round" fill="none"/></g>
      ${scatter(r, 6, (x, y, q) => `<ellipse cx="${x}" cy="${y}" rx="${70 + q() * 60}" ry="${8 + q() * 6}" fill="#c8ffd8" opacity="0.07"/>`, [0, 200, W, 250])}`,
    title: ["Halloween Week"], fill: "#ffe9a8", fill2: "#ff8a1c", stroke: "#2a0f00", tagline: "Dare to face GROWGANOTH!", tagStroke: "#2a0f00",
    sprites: [[1196, 448, 182], [10386, 912, 180], [1208, 374, 200], [4150, 70, 200]],
  },
  winterfest: {
    seed: 3, sky: [[0, "#0b1f4d"], [0.6, "#2a5aa8"], [1, "#9cc8f0"]],
    defs: linear("aur", [[0, "#3dffb0", 0], [0.5, "#3dffb0", 0.35], [1, "#7a5cff", 0]], false),
    back: (r) => `<path d="M0 70 Q250 10 500 60 T985 40 L985 90 Q740 60 500 100 T0 110 Z" fill="url(#aur)"/>
      ${scatter(r, 26, (x, y, q) => snowflake(x, y, 3 + q() * 7, "#ffffff", 0.5 + q() * 0.5))}${sparkles(r, 10, "#dff3ff", [0, 0, W, 140])}`,
    hills: ["#cfe2f7", "#e3effc", "#f7fbff"],
    front: (r) => `${pine(560, 230, 1.1, "#1f6b45", "#ffffff")}${pine(600, 238, 0.8, "#185a3a", "#ffffff")}${pine(950, 236, 1, "#1f6b45", "#ffffff")}${pine(30, 240, 0.9, "#185a3a", "#ffffff")}`,
    title: ["WinterFest"], fill: "#ffffff", fill2: "#bfe6ff", stroke: "#0e2a5c", tagline: "Spread some holiday cheer!", tagStroke: "#0e2a5c",
    sprites: [[1360, 448, 178], [10508, 900, 176], [3210, 380, 198]],
  },
  patricks: {
    seed: 4, sky: [[0, "#5ec8f8"], [0.6, "#a8e2fa"], [1, "#e4fbe0"]],
    back: (r) => `<g fill="none" stroke-width="12" opacity="0.75">${["#ff4d4d", "#ff9f1c", "#ffe14d", "#4cd964", "#3da5ff", "#8a5cff"].map((c, i) => `<path d="M520 230 A ${200 - i * 12} ${170 - i * 12} 0 0 1 ${920 - i * 0} 230" stroke="${c}" transform="translate(${i * 12} 0)"/>`).join("")}</g>
      ${cloud(140, 48, 1)}${cloud(880, 60, 0.8)}${scatter(r, 16, (x, y, q) => clover(x, y, 0.6 + q() * 0.6, "#3fae3a", q() * 360, 0.85), [0, 10, W, 150])}`,
    hills: ["#8be06a", "#5cc046", "#349b2f"],
    front: (r) => sparkles(r, 8, "#fff7b0", [0, 120, W, 240]),
    title: ["St. Patrick's Week"], fill: "#f2ffe0", fill2: "#9cf07a", stroke: "#0f3d14", tagline: "Kiss the Blarney Stones!", tagStroke: "#0f3d14",
    sprites: [[542, 448, 178], [528, 905, 178], [2412, 380, 198]],
  },
  carnival: {
    seed: 5, sky: [[0, "#2a145c"], [0.55, "#a8408c"], [1, "#ffb14a"]],
    back: (r) => `${bunting(0, 8, 985, 8, 34, ["#ff4d6d", "#ffd23c", "#3dd6ff", "#7cff6b", "#c77dff"], 20)}
      <g transform="translate(860 150)"><circle r="78" fill="none" stroke="#ffd9a8" stroke-width="5" opacity="0.55"/>${Array.from({ length: 12 }, (_, i) => `<line x1="0" y1="0" x2="${(Math.cos((i * Math.PI) / 6) * 78).toFixed(1)}" y2="${(Math.sin((i * Math.PI) / 6) * 78).toFixed(1)}" stroke="#ffd9a8" stroke-width="2.5" opacity="0.5"/><circle cx="${(Math.cos((i * Math.PI) / 6) * 78).toFixed(1)}" cy="${(Math.sin((i * Math.PI) / 6) * 78).toFixed(1)}" r="6" fill="${["#ff4d6d", "#ffd23c", "#3dd6ff"][i % 3]}"/>`).join("")}</g>
      ${sparkles(r, 16, "#fff2b0", [0, 40, W, 150])}`,
    hills: ["#6a2a7a", "#4a1a5e", "#2e0f40"],
    front: (r) => `<g transform="translate(70 250) scale(0.9)"><path d="M-60 0 L0 -70 L60 0 Z" fill="#ff4d6d"/><path d="M-30 0 L0 -70 L0 0 Z" fill="#ffffff"/><circle cx="0" cy="-74" r="5" fill="#ffd23c"/></g>
      ${scatter(r, 22, (x, y, q) => confetti(x, y, 5, 9, ["#ff4d6d", "#ffd23c", "#3dd6ff", "#7cff6b", "#ffffff"][Math.floor(q() * 5)], q() * 180), [0, 40, W, 220])}`,
    title: ["Carnival"], fill: "#fff3b0", fill2: "#ffc93c", stroke: "#4a0d3a", tagline: "Win prizes in CARNIVAL!", tagStroke: "#4a0d3a",
    sprites: [[338, 448, 176], [4378, 905, 180], [2288, 380, 198]],
  },
  valentines: {
    seed: 6, sky: [[0, "#ff7fb0"], [0.6, "#ffc0d8"], [1, "#ffe8f0"]],
    back: (r) => `${rays(740, 120, 30, 600, "#ffffff", 0.14)}${scatter(r, 22, (x, y, q) => heart(x, y, 0.8 + q() * 1.4, ["#ff3d7f", "#ff8fb8", "#ffffff", "#e0245e"][Math.floor(q() * 4)], 0.55 + q() * 0.4, (q() - 0.5) * 40), [0, 10, W, 170])}`,
    hills: ["#ff8fb8", "#f45a92", "#d63b76"],
    front: (r) => sparkles(r, 10, "#ffffff", [0, 20, W, 230]),
    title: ["Valentine's Week"], fill: "#ffffff", fill2: "#ffd6e6", stroke: "#7a0f3a", tagline: "Golden Booty Chests await!", tagStroke: "#7a0f3a",
    sprites: [[3402, 448, 178], [1458, 905, 178], [386, 380, 198], [366, 70, 200]],
  },
  lunar: {
    seed: 7, sky: [[0, "#4a0808"], [0.55, "#a8141c"], [1, "#e0452a"]],
    back: (r) => `${burst(560, 60, 46, "#ffd23c", 0.8)}${burst(920, 46, 34, "#ffe9a0", 0.7)}${burst(300, 36, 28, "#ff9f6b", 0.6)}
      ${cloud(140, 70, 1.1, "#ffcc4d", 0.35)}${cloud(780, 120, 0.9, "#ffcc4d", 0.3)}
      ${lantern(470, 44, 1.1)}${lantern(640, 30, 0.9)}${lantern(960, 58, 1)}${sparkles(r, 12, "#ffe9a0", [0, 0, W, 160])}`,
    hills: ["#8a1018", "#6a0a10", "#48060a"],
    front: (r) => scatter(r, 10, (x, y, q) => sparkle(x, y, 3 + q() * 4, "#ffd23c", 0.8), [0, 170, W, 250]),
    title: ["Lunar New Year"], fill: "#fff1b0", fill2: "#ffc531", stroke: "#4a0505", tagline: "Crack a lucky Fortune Cookie!", tagStroke: "#4a0505",
    sprites: [[5750, 448, 178], [1806, 905, 176], [1054, 380, 196]],
  },
  easter: {
    seed: 8, sky: [[0, "#8fdcff"], [0.6, "#d0f2ff"], [1, "#fff4d6"]],
    back: (r) => `${cloud(120, 46, 1.1)}${cloud(400, 30, 0.7)}${cloud(860, 50, 1)}${rays(985, 0, 22, 520, "#fffbe0", 0.18)}${sparkles(r, 8, "#ffffff", [0, 0, W, 140])}`,
    hills: ["#b4ec86", "#8ed866", "#68c149"],
    front: (r) => `${scatter(r, 18, (x, y, q) => `<circle cx="${x}" cy="${y}" r="${2 + q() * 2}" fill="${["#ffffff", "#ffd1f0", "#fff27a"][Math.floor(q() * 3)]}"/>`, [0, 205, W, 252])}
      ${egg(540, 228, 1.1, "#ffb0d8", "#ffffff", -12)}${egg(590, 236, 0.9, "#9fe0ff", "#5a7cff", 10)}${egg(860, 232, 1, "#fff27a", "#ff8a3d", -6)}${egg(30, 236, 1, "#c8a8ff", "#ffffff", 8)}`,
    title: ["Easter Week"], fill: "#ffffff", fill2: "#fff0a8", stroke: "#6a2a8a", tagline: "Happy egg hunting!", tagStroke: "#6a2a8a",
    sprites: [[2554, 448, 178], [2558, 905, 176], [8064, 380, 198]],
  },
  cinco: {
    seed: 9, sky: [[0, "#2fc8dc"], [0.6, "#a5f0e8"], [1, "#fff0b0"]],
    back: (r) => `${bunting(0, 6, 985, 10, 30, ["#ff3d7f", "#ffd23c", "#2fd46b", "#3da5ff", "#ff8a1c"], 26)}${bunting(0, 50, 985, 44, 26, ["#ffd23c", "#ff3d7f", "#3da5ff", "#2fd46b"], 22)}
      <circle cx="880" cy="110" r="40" fill="#ffe44d" opacity="0.9"/>${sparkles(r, 8, "#ffffff", [0, 60, W, 170])}`,
    hills: ["#f4cf7a", "#e8ad4f", "#cf8a34"],
    front: (r) => `<g fill="#3a8f3a"><rect x="560" y="176" width="14" height="60" rx="7"/><rect x="546" y="192" width="10" height="24" rx="5"/><rect x="578" y="186" width="10" height="22" rx="5"/></g>
      ${scatter(r, 16, (x, y, q) => confetti(x, y, 5, 9, ["#ff3d7f", "#ffd23c", "#2fd46b", "#3da5ff"][Math.floor(q() * 4)], q() * 180), [0, 70, W, 220])}`,
    title: ["Cinco de Mayo"], fill: "#ffffff", fill2: "#fff2a8", stroke: "#8a1a3a", tagline: "Fiesta time - bash a Pinata!", tagStroke: "#8a1a3a",
    sprites: [[720, 448, 176], [718, 905, 176], [722, 380, 198]],
  },
  summerfest: {
    seed: 10, sky: [[0, "#1fa8ff"], [0.65, "#8fdcff"], [1, "#d8f6ff"]],
    defs: radial("sun", [[0, "#fffbd0"], [0.7, "#ffe44d"], [1, "#ffb12e"]]),
    back: (r) => `${rays(900, 70, 30, 560, "#ffffff", 0.16)}<circle cx="900" cy="70" r="70" fill="#fff6a8" opacity="0.4"/><circle cx="900" cy="70" r="46" fill="url(#sun)"/>
      ${burst(520, 50, 36, "#ff4d6d", 0.85)}${burst(660, 28, 26, "#ffd23c", 0.8)}${burst(360, 36, 22, "#7cff6b", 0.7)}
      <path d="M0 190 Q120 180 240 190 T480 190 T720 190 T985 188 L985 256 L0 256 Z" fill="#1f8fe0"/><path d="M0 198 Q60 192 120 198 T240 198 T360 198 T480 198 T600 198 T720 198 T840 198 T985 198" stroke="#ffffff" stroke-width="3" fill="none" opacity="0.6"/>`,
    hills: ["#ffe9a8", "#ffde8a", "#f5c95e"], hillsLow: true,
    front: (r) => `${palm(40, 250, 1.2)}${palm(590, 252, 0.9)}${sparkles(r, 8, "#ffffff", [0, 60, W, 180])}`,
    title: ["SummerFest"], fill: "#fffbe0", fill2: "#ffd23c", stroke: "#0b3f7a", tagline: "Collect Fireworks & celebrate!", tagStroke: "#0b3f7a",
    sprites: [[834, 448, 186], [848, 905, 182], [6308, 380, 200]],
  },
  harvest: {
    seed: 11, sky: [[0, "#151a44"], [0.6, "#5e3a7a"], [1, "#f0a050"]],
    defs: radial("moon", [[0, "#fffbe8"], [0.75, "#ffe9a8"], [1, "#f5c56a"]]),
    back: (r) => `<circle cx="860" cy="84" r="96" fill="#ffd27a" opacity="0.16"/><circle cx="860" cy="84" r="58" fill="url(#moon)"/>
      ${scatter(r, 9, (x, y, q) => lantern(x, y, 0.45 + q() * 0.35, "#ff8a3d", "#ffd23c", 0.85), [430, 30, 980, 150])}${sparkles(r, 14, "#fff2c0", [0, 0, W, 120])}`,
    hills: ["#4a3470", "#33245a", "#1f1640"],
    front: (r) => scatter(r, 8, (x, y, q) => sparkle(x, y, 3 + q() * 3, "#ffd27a", 0.7), [0, 180, W, 250]),
    title: ["Harvest Festival"], fill: "#fff6d0", fill2: "#ffd37a", stroke: "#2a1240", tagline: "Mooncakes for everyone!", tagStroke: "#2a1240",
    sprites: [[1096, 448, 178], [1094, 905, 178], [1098, 380, 198], [1058, 70, 200]],
  },
  thanksgiving: {
    seed: 12, sky: [[0, "#ff8c3a"], [0.5, "#ffc061"], [1, "#ffe6a6"]],
    defs: radial("sun", [[0, "#fff6d0"], [0.7, "#ffd35a"], [1, "#ff9f2e"]]),
    back: (r) => `${rays(880, 150, 30, 700, "#fff3c4", 0.18)}<circle cx="880" cy="150" r="92" fill="#fff0b0" opacity="0.3"/><circle cx="880" cy="150" r="58" fill="url(#sun)"/>
      ${cloud(160, 50, 1, "#fff3dc", 0.75)}${cloud(620, 34, 0.8, "#fff3dc", 0.65)}
      ${scatter(r, 22, (x, y, q) => leaf(x, y, 0.8 + q() * 0.9, ["#d9381e", "#f26b1d", "#ffb31a", "#b8241a", "#e8901c"][Math.floor(q() * 5)], q() * 360, 0.95), [0, 6, W, 200])}`,
    hills: ["#e39a3b", "#c4692a", "#8f4516"],
    front: (r) => `${scatter(r, 14, (x, y, q) => leaf(x, y, 0.6 + q() * 0.4, ["#d9381e", "#ffb31a", "#b8241a"][Math.floor(q() * 3)], q() * 360, 0.9), [0, 210, W, 250])}`,
    title: ["Thanksgiving", "Week"], fill: "#fff6d6", fill2: "#ffd36b", stroke: "#5a2405", tagline: "Feathers, feasts & double gems!", tagStroke: "#5a2405",
    sprites: [[7346, 448, 182], [7464, 905, 180], [4668, 380, 200], [5096, 70, 200]],
  },
  anniversary: {
    seed: 13, sky: [[0, "#4a2fc0"], [0.6, "#9b6cf0"], [1, "#f7a8e0"]],
    back: (r) => `${burst(500, 46, 34, "#ffd23c", 0.85)}${burst(940, 40, 30, "#7cf0ff", 0.8)}${burst(680, 26, 22, "#ff7ad9", 0.75)}
      ${balloon(470, 110, 1.1, "#ff4d6d")}${balloon(960, 120, 1, "#ffd23c")}${balloon(620, 70, 0.8, "#3dd6ff")}${sparkles(r, 12, "#ffffff", [0, 0, W, 160])}`,
    hills: ["#7a5ae0", "#5a3cc0", "#3d2596"],
    front: (r) => scatter(r, 26, (x, y, q) => confetti(x, y, 5, 10, ["#ff4d6d", "#ffd23c", "#3dd6ff", "#7cff6b", "#ffffff"][Math.floor(q() * 5)], q() * 180), [0, 30, W, 240]),
    title: ["Anniversary Week"], fill: "#ffffff", fill2: "#ffe27a", stroke: "#2a0f5a", tagline: "Thanks for growing with us!", tagStroke: "#2a0f5a",
    sprites: [[4378, 448, 178], [4370, 905, 178], [338, 380, 196]],
  },
  paw: {
    seed: 14, sky: [[0, "#ffb92e"], [0.6, "#ffe08a"], [1, "#fff6d6"]],
    back: (r) => `${rays(712, 128, 34, 700, "#ffffff", 0.2)}${scatter(r, 12, (x, y, q) => star(x, y, 5 + q() * 7, "#fff8d0", 0.75, q() * 60), [0, 0, W, 170])}${scatter(r, 8, (x, y, q) => heart(x, y, 0.8 + q(), "#ff5a7a", 0.7, (q() - 0.5) * 40), [0, 10, W, 160])}`,
    hills: ["#f2be4a", "#e09a2e", "#c47a1c"],
    front: (r) => sparkles(r, 12, "#ffffff", [0, 20, W, 240]),
    title: ["Player Appreciation", "Week"], fill: "#ffffff", fill2: "#fff2c0", stroke: "#6a3a00", tagline: "This one is for you!", tagStroke: "#6a3a00",
    sprites: [[394, 448, 176], [1458, 905, 178], [242, 380, 198]],
  },
  ubiweek: {
    seed: 15, sky: [[0, "#070d33"], [0.6, "#1a3490"], [1, "#3a7ae0"]],
    back: (r) => `${scatter(r, 40, (x, y, q) => `<circle cx="${x}" cy="${y}" r="${0.8 + q() * 1.8}" fill="#ffffff" opacity="${0.4 + q() * 0.6}"/>`, [0, 0, W, 190])}
      <g fill="none" stroke="#7ab8ff" opacity="0.28" stroke-width="6"><circle cx="860" cy="90" r="64"/><circle cx="860" cy="90" r="40" stroke="#b8d8ff"/></g>${sparkles(r, 10, "#cfe6ff", [0, 0, W, 170])}`,
    hills: ["#20389a", "#172a7a", "#0e1a52"],
    front: (r) => scatter(r, 8, (x, y, q) => sparkle(x, y, 3 + q() * 3, "#9fd0ff", 0.8), [0, 180, W, 250]),
    title: ["UbiWeek"], fill: "#ffffff", fill2: "#b8d8ff", stroke: "#050a30", tagline: "Smash UbiCrates for prizes!", tagStroke: "#050a30",
    sprites: [[13160, 448, 178], [13158, 905, 178]],
  },
  g4g: {
    seed: 16, sky: [[0, "#4fd0c0"], [0.6, "#b4f0d8"], [1, "#fff6d8"]],
    back: (r) => `${rays(712, 128, 30, 700, "#ffffff", 0.16)}${cloud(120, 50, 1)}${cloud(900, 40, 0.8)}
      ${scatter(r, 10, (x, y, q) => heart(x, y, 0.8 + q(), "#ff6b8a", 0.7, (q() - 0.5) * 40), [0, 10, W, 160])}${scatter(r, 10, (x, y, q) => leaf(x, y, 0.7 + q() * 0.5, "#3fae3a", q() * 360, 0.75), [0, 10, W, 170])}`,
    hills: ["#8fe08a", "#5cc46a", "#2f9e5a"],
    front: (r) => sparkles(r, 10, "#ffffff", [0, 30, W, 240]),
    title: ["Grow4Good"], fill: "#ffffff", fill2: "#d8ffb8", stroke: "#0d4a3a", tagline: "Grow together, do good!", tagStroke: "#0d4a3a",
    sprites: [[11756, 448, 178], [10794, 905, 178], [10792, 380, 198]],
  },
  pineapple: {
    seed: 17, sky: [[0, "#22c9c0"], [0.6, "#9ff0e0"], [1, "#fff6b0"]],
    defs: radial("sun", [[0, "#fffbd0"], [0.7, "#ffe44d"], [1, "#ffb12e"]]),
    back: (r) => `${rays(900, 60, 28, 560, "#ffffff", 0.18)}<circle cx="900" cy="60" r="44" fill="url(#sun)"/>${cloud(200, 50, 1)}${cloud(620, 30, 0.7)}${sparkles(r, 10, "#ffffff", [0, 0, W, 160])}`,
    hills: ["#ffe28a", "#f7cd5a", "#e9b23a"],
    front: (r) => `${palm(30, 252, 1.25)}${palm(575, 250, 0.95)}${palm(970, 254, 1.05)}`,
    title: ["Super Pineapple", "Party"], fill: "#fffbd0", fill2: "#ffd21c", stroke: "#3a5a00", tagline: "Pineapples everywhere!", tagStroke: "#3a5a00",
    sprites: [[2734, 448, 178], [2736, 880, 178], [2758, 380, 198]],
  },
  geiger: {
    seed: 18, sky: [[0, "#041208"], [0.6, "#0f3a18"], [1, "#2f7a2a"]],
    back: (r) => `<circle cx="860" cy="90" r="110" fill="#b8ff3a" opacity="0.1"/>${radiation(860, 90, 44, "#123a10", "#d8ff4a", 0.9)}
      ${scatter(r, 40, (x, y, q) => `<circle cx="${x}" cy="${y}" r="${1 + q() * 3}" fill="#b8ff3a" opacity="${0.25 + q() * 0.6}"/>`, [0, 0, W, 220])}`,
    hills: ["#16401a", "#0e2c12", "#06180a"],
    front: (r) => `${radiation(560, 220, 14, "#0a2a05", "#d8ff4a", 0.85)}${scatter(r, 10, (x, y, q) => sparkle(x, y, 3 + q() * 4, "#d8ff4a", 0.8), [0, 170, W, 250])}`,
    title: ["Geiger Day"], fill: "#f4ffd0", fill2: "#b8ff3a", stroke: "#0a2a05", tagline: "Counters charge in 15 minutes!", tagStroke: "#0a2a05",
    sprites: [[2204, 448, 178], [2206, 905, 178], [5636, 380, 198]],
  },
};

async function banner(sharp, key) {
  const t = THEMES[key];
  const rand = seeded(t.seed * 7919);
  const base = t.hillsLow ? 214 : 186;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>${linear("sky", t.sky)}${t.defs ?? ""}</defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    ${t.back(rand)}
    ${hills(W, H, base - 30, 46, 5, t.hills[0], rand)}
    ${hills(W, H, base, 34, 6, t.hills[1], rand)}
    ${hills(W, H, base + 34, 22, 7, t.hills[2], rand)}
    ${t.front ? t.front(rand) : ""}
  </svg>`;
  const layers = [];
  const logoH = t.centered ? 214 : 178;
  const lg = await logoWithShadow(sharp, logoH, 0, 0);
  const left = t.centered ? Math.round((W - lg.width) / 2) : 22;
  const top = t.centered ? 18 : 22;
  for (const l of lg.layers) layers.push({ ...l, left: l.left + left, top: l.top + top });
  for (const [id, x, y, size = 64] of t.sprites ?? []) layers.push(...(await sprite(sharp, id, size, x, y)));

  if (t.title) {
    const cx = 712, lines = t.title;
    const fit = (s, max) => Math.min(max, Math.floor(510 / (s.length * 0.56)));
    let text = "";
    if (lines.length === 1) {
      text += title(cx, 128, lines[0], { size: fit(lines[0], 80), fill: t.fill, fill2: t.fill2, stroke: t.stroke, id: "a" });
    } else {
      const size = Math.min(fit(lines[0], 66), fit(lines[1], 66));
      text += title(cx, 90, lines[0], { size, fill: t.fill, fill2: t.fill2, stroke: t.stroke, id: "a" });
      text += title(cx, 90 + size * 0.98, lines[1], { size, fill: t.fill, fill2: t.fill2, stroke: t.stroke, id: "b" });
    }
    if (t.tagline) text += title(cx, lines.length === 1 ? 182 : 204, t.tagline, { size: lines.length === 1 ? 26 : 22, fill: "#ffffff", stroke: t.tagStroke, strokeWidth: 6, id: "c" });
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${text}</svg>`), left: 0, top: 0 });
  }
  const png = await sharp(Buffer.from(svg)).composite(layers).png().toBuffer();
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { png, rgba: data };
}

async function main() {
  const sharp = await loadSharp();
  await mkdir(SITE, { recursive: true });
  const only = process.argv[2];
  for (const key of Object.keys(THEMES)) {
    if (only && key !== only) continue;
    const { png, rgba } = await banner(sharp, key);
    await writeFile(join(SITE, `${key}.png`), await sharp(png).png({ compressionLevel: 9, palette: false }).toBuffer());
    if (key === "default") await writeFile(join(ROOT, "public", "brand", "gazette-banner.png"), png);
    const file = key === "default" ? "interface/large/news_banner.rttex" : FILES[key];
    const tex = encodeRttex(rgba, W, H, 1024, 256, deflateSync);
    await mkdir(dirname(join(OUT, file)), { recursive: true });
    await writeFile(join(OUT, file), tex);
    console.log(`${key.padEnd(13)} ${file}  ${tex.length} bytes`);
  }
  console.log(`hashes.txt: ${await writeOverrideHashes(OUT)} files`);
}

if (process.argv[1] === new URL(import.meta.url).pathname) await main();
