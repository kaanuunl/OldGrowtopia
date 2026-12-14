/**
 * THE DISCORD SERVER /setup BUILDS.
 *
 * Plain data, no discord.js: the bot turns the permission names into
 * PermissionFlagsBits. /setup only adds what is missing (matched by name) and
 * never deletes anything.
 */

/**
 * What signing the rules unlocks (the Member role): everything a player
 * does. Before it a newcomer can only read - the ✅ button in #server-rules
 * gives the role (bot.mjs, state.signed keeps who signed and when).
 */
export const MEMBER_PERMISSIONS = [
  "ViewChannel", "SendMessages", "SendMessagesInThreads", "CreatePublicThreads", "EmbedLinks", "AttachFiles",
  "AddReactions", "UseExternalEmojis", "UseExternalStickers", "ReadMessageHistory", "UseApplicationCommands",
  "Connect", "Speak", "Stream", "UseVAD", "RequestToSpeak", "CreateInstantInvite", "SendVoiceMessages",
];

/**
 * Roles, highest first - THE SAME RANKS AND COLOURS AS THE SITE AND THE GAME
 * (game/roles.ts ROLE_STYLE): Founder black (the OldGrowtopia system account -
 * the bot wears it too; Discord treats colour 0 as "none", so #010101),
 * Developer orange #ff9445, Moderator purple #ebb7ff (the
 * site's ADMIN rank, shown as "Moderator"), Player white; Super Supporter and
 * Supporter as on the panel. Hoisted roles get their own group in the member
 * list. `managed` roles follow the linked game account (lib/sync.mjs); the
 * others (Content Creator) are given by hand and the bot never takes them.
 */
export const ROLES = [
  { key: "founder", name: "Founder", color: 0x010101, hoist: true, staff: true, managed: true,
    permissions: ["ModerateMembers", "KickMembers", "BanMembers", "ManageMessages", "ManageNicknames", "MuteMembers", "MoveMembers", "ManageThreads", "ManageChannels", "ManageRoles", "ManageGuildExpressions", "ViewAuditLog"] },
  { key: "developer", name: "Developer", color: 0xff9445, hoist: true, staff: true, managed: true,
    permissions: ["ModerateMembers", "KickMembers", "BanMembers", "ManageMessages", "ManageNicknames", "MuteMembers", "MoveMembers", "ManageThreads"] },
  { key: "moderator", name: "Moderator", color: 0xebb7ff, hoist: true, staff: true, managed: true,
    permissions: ["ModerateMembers", "KickMembers", "ManageMessages", "MuteMembers", "MoveMembers", "ManageThreads"] },
  { key: "content_creator", name: "Content Creator", color: 0xe91e63, hoist: true, staff: false, managed: false, permissions: [] },
  { key: "super_supporter", name: "Super Supporter", color: 0xf5c542, hoist: true, staff: false, managed: true, permissions: [] },
  { key: "supporter", name: "Supporter", color: 0x6fbf3f, hoist: true, staff: false, managed: true, permissions: [] },
  { key: "verified", name: "Player", color: 0xffffff, hoist: false, staff: false, managed: true, permissions: [] },
  /* Signed the rules (the ✅ button in #server-rules): talking, voice and commands need it (MEMBER_PERMISSIONS) */
  { key: "member", name: "Member", color: 0, hoist: false, staff: false, managed: false, permissions: MEMBER_PERMISSIONS, syncPermissions: true },
  { key: "muted", name: "Muted", color: 0x4f545c, hoist: false, staff: false, managed: true, permissions: [] },
];

/** Roles of earlier versions the bot made and now removes (the site has no separate Admin rank). */
export const RETIRED_ROLE_KEYS = ["admin"];

export const STAFF_ROLE_KEYS = ROLES.filter((r) => r.staff).map((r) => r.key);

/*
  Channel kinds (who may write):
    info   read-only for @everyone, staff may write
    chat   everyone talks (the Muted role can't)
    staff  hidden from @everyone, staff only
    linked everyone reads, only linked players (the Player role) and staff write:
           the market, so a scammer needs a game account to post
    voice  a voice or stage channel (the Muted role can't speak)
    stat   a locked voice channel whose name is a live number (members,
           players in the game, boosts); nobody joins it, the bot renames it
  Channel types: text, announcement, forum, stage, voice. Announcement,
  forum and stage channels need a Community server; /setup turns Community on
  and falls back to plain text channels if Discord refuses.

  The layout follows the official Growtopia server. Keys stay the same across
  versions: an existing channel is renamed and moved, never made twice.
*/
export const CATEGORIES = [
  { key: "stats", name: "📊 Server Stats", channels: [
    { key: "stat_members", name: "👥 Members: -", kind: "stat", type: "voice" },
    { key: "stat_ingame", name: "🟢 In game: -", kind: "stat", type: "voice" },
    { key: "stat_boosts", name: "🚀 Boosts: -", kind: "stat", type: "voice" },
  ] },
  { key: "info", name: "Information", channels: [
    { key: "rules", name: "📜server-rules", kind: "info", type: "text", topic: "Read these and press ✅ Accept to unlock the server. / Kuralları oku ve sunucuyu açmak için ✅ Kabul ediyorum'a bas." },
    { key: "welcome", name: "👋welcome", kind: "info", type: "text", topic: "Who joins, who leaves, who boosts. Welcome to OldGrowtopia!" },
    { key: "how_to_connect", name: "🔌how-to-connect-server", kind: "info", type: "text", topic: "How to connect to the OldGrowtopia server on iPhone, Android, Mac and Windows, with videos / Sunucuya nasıl bağlanırım? Videolu anlatım" },
    { key: "announcements", name: "🔊game-announcements", kind: "info", type: "announcement", topic: "Every OldGrowtopia update - the same notes as the in-game gazette (/news)." },
    { key: "discord_announcements", name: "📢discord-announcements", kind: "info", type: "announcement", topic: "News about this Discord server." },
    { key: "maintenance", name: "🛠️server-maintenance", kind: "info", type: "announcement", topic: "Planned maintenance and downtime." },
    { key: "changelogs", name: "⚒️changelogs-fixes", kind: "info", type: "forum", topic: "Every fix, one post each." },
    { key: "faq", name: "❓faq-forum", kind: "chat", type: "forum", topic: "Questions and answers. Search before you ask!" },
    { key: "new_items", name: "🤩new-items-update", kind: "info", type: "text", topic: "New items in the game." },
    { key: "server_status", name: "📊server-status", kind: "info", type: "text", topic: "Live: players online, maintenance, running events." },
    { key: "daily_quests", name: "📅daily-quests", kind: "info", type: "announcement", topic: "Today's quests." },
  ] },
  { key: "support", name: "Support", channels: [
    { key: "support", name: "🎫support", kind: "chat", type: "forum",
      topic: "Need help from the team? Open a post: one post = one ticket. The team answers here or on the website (Support), and you see the answer in your post. / Ekipten yardım mı lazım? Bir gönderi aç: her gönderi bir destek talebi. Ekip burada ya da sitede (Destek) yanıtlar, yanıtı gönderinde görürsün." },
  ] },
  { key: "community_event", name: "Community Event", channels: [
    { key: "events", name: "🎉event-announcements", kind: "info", type: "text", topic: "Growtopia events as they start and end." },
    { key: "giveaways", name: "🎉giveaways", kind: "info", type: "text", topic: "Giveaways from the team." },
    { key: "weekly_submissions", name: "🎖️weekly-submissions", kind: "chat", type: "text", topic: "This week's community challenge." },
    { key: "art_showcase", name: "🎨art-showcase", kind: "chat", type: "forum", topic: "Your Growtopia art." },
    { key: "fashion_hall", name: "👗fashion-hall", kind: "chat", type: "forum", topic: "Show off your outfit." },
    { key: "game_zone", name: "🎮game-zone", kind: "chat", type: "forum", topic: "Games and parkours made by players." },
    { key: "grow_stage", name: "The Grow Stage", kind: "voice", type: "stage" },
  ] },
  { key: "competitive", name: "Competitive Archives", channels: [
    { key: "daily_challenges", name: "🗓️daily-challenges", kind: "info", type: "announcement", topic: "The daily challenge." },
    { key: "leaderboards", name: "⚔️clash-leaderboards", kind: "info", type: "announcement", topic: "Who is on top." },
    { key: "tournament_archives", name: "tournament-archives", kind: "info", type: "forum", topic: "Past tournaments." },
    { key: "title_winners", name: "title-winners", kind: "info", type: "forum", topic: "Everyone who won a title." },
  ] },
  { key: "discussions", name: "Discussions", channels: [
    { key: "general_chat", name: "💬general-chat", kind: "chat", type: "text", topic: "General chat - talk about anything. / Genel sohbet - her şeyden konuş." },
    { key: "general", name: "💬grow-chat", kind: "chat", type: "text", topic: "Talk about OldGrowtopia." },
    { key: "off_topic", name: "☕off-topic", kind: "chat", type: "text", topic: "Anything else." },
    { key: "help", name: "🧙game-advice", kind: "chat", type: "text", topic: "Ask the community and the staff." },
  ] },
  { key: "world_creation", name: "World Creation", channels: [
    { key: "world_showcase", name: "🌍wotd-submissions", kind: "chat", type: "text", topic: "World of the Day: submit your world." },
    { key: "builder_forums", name: "🌆builder-forums", kind: "chat", type: "forum", topic: "Building tips and projects." },
  ] },
  { key: "content", name: "Content Creation", channels: [
    { key: "votw_submissions", name: "🎥votw-submissions", kind: "chat", type: "text", topic: "Video of the Week: submit your video." },
    { key: "votw_nominations", name: "🏆votw-nominations", kind: "info", type: "text", topic: "This week's nominations." },
    { key: "screenshots", name: "🙋content-showcase", kind: "chat", type: "text", topic: "Screenshots, clips and more." },
    { key: "cc_showcase", name: "🤩content-creator-showcase", kind: "info", type: "text", topic: "Our content creators' latest work." },
  ] },
  { key: "official_cc", name: "Official Content Creators", channels: [
    { key: "cc_application", name: "📑official-cc-application", kind: "info", type: "text", topic: "How to become an official content creator." },
  ] },
  { key: "market", name: "Market & Advertisement", channels: [
    { key: "market_rules", name: "📋market-rules", kind: "info", type: "text", topic: "Trade safely. Scams get you banned in the game and here." },
    { key: "guild_ads", name: "📣guild-advertising", kind: "linked", type: "text" },
    { key: "bfg_ads", name: "⛏️bfg-advertising", kind: "linked", type: "text" },
    { key: "hospital_ads", name: "🏥hospital-advertising", kind: "linked", type: "text" },
    { key: "trade", name: "🤝trade-blocks", kind: "linked", type: "text" },
    { key: "trade_halloween", name: "👻trade-halloween", kind: "linked", type: "text" },
    { key: "trade_seeds", name: "🌲trade-seeds", kind: "linked", type: "text" },
    { key: "trade_clothes", name: "👕trade-clothes", kind: "linked", type: "text" },
    { key: "trade_consumable", name: "🍰trade-consumable", kind: "linked", type: "text" },
    { key: "trade_packs", name: "🤠trade-packs", kind: "linked", type: "text" },
    { key: "trade_quest", name: "🤡trade-quest", kind: "linked", type: "text" },
    { key: "trade_worlds", name: "🤑trade-worlds", kind: "linked", type: "text" },
    { key: "trade_services", name: "💰trade-services", kind: "linked", type: "text" },
  ] },
  { key: "bugs", name: "Bug Reports", channels: [
    { key: "bug_reports", name: "🐞bug-reports", kind: "chat", type: "forum", topic: "One post per bug: what happened, where, and how to see it again." },
  ] },
  { key: "feedback", name: "Feedback & Suggestions", channels: [
    { key: "game_feedback", name: "💡game-feedback", kind: "chat", type: "text" },
    { key: "discord_feedback", name: "💡discord-feedback", kind: "chat", type: "text" },
    { key: "suggestion_box", name: "🗳️suggestion-box", kind: "chat", type: "forum", topic: "One post per idea. Vote with reactions." },
  ] },
  { key: "bots", name: "Discord Bots", channels: [
    { key: "bot_commands", name: "🤖bot-commands", kind: "chat", type: "text", topic: "/link, /profile, /world, /price, /online, /status, /events, /rules, /help" },
    { key: "connect_help", name: "🆘connection-help", kind: "chat", type: "forum", topic: "Can't connect? One post per problem: your device, what you tried, a screenshot. / Bağlanamıyor musun? Cihazını ve denediklerini yaz." },
  ] },
  { key: "staff", name: "Staff", staff: true, channels: [
    { key: "staff_chat", name: "🛡️staff-chat", kind: "staff", type: "text" },
    { key: "mod_log", name: "📝mod-log", kind: "staff", type: "text", topic: "Every ban, mute, kick and role change the bot makes." },
  ] },
  { key: "voice", name: "Voice", channels: [
    { key: "voice_general", name: "🔊General", kind: "voice", type: "voice" },
    { key: "voice_gaming", name: "🎮Gaming", kind: "voice", type: "voice" },
    { key: "voice_trade", name: "🤝Trading", kind: "voice", type: "voice" },
    { key: "voice_chill", name: "☕Chill", kind: "voice", type: "voice" },
  ] },
];

/** The server's custom emojis: name -> image in the site image (/app/public). */
export const EMOJIS = [
  { name: "ogt", file: "public/brand/emoji/ogt.png" },
  { name: "oldtoken", file: "public/brand/oldtoken-v2-128.png" },
  { name: "wl", file: "public/currency/world-lock.png" },
  { name: "dl", file: "public/currency/diamond-lock.png" },
  { name: "bgl", file: "public/currency/blue-gem-lock.png" },
  { name: "gems", file: "public/currency/gems-purple.png" },
  { name: "dirt", file: "public/items/dirt.png" },
  { name: "phoenix", file: "public/items/phoenix-crown.png" },
  { name: "wings", file: "public/items/angel-wings.png" },
  { name: "dragon", file: "public/items/pet-blood-dragon.png" },
  { name: "dice", file: "public/items/dice-block.png" },
  { name: "cosmos", file: "public/items/crown-of-the-cosmos.png" },
  /* More slots with Server Boost level 1 (100): the game's best-known items, pixel-sharp (scripts/discord-art.mjs) */
  { name: "growtoken", file: "public/brand/emoji/1486.png" },
  { name: "heartcrystal", file: "public/brand/emoji/1458.png" },
  { name: "legendwings", file: "public/brand/emoji/1784.png" },
  { name: "goldwings", file: "public/brand/emoji/1460.png" },
  { name: "phoenixwings", file: "public/brand/emoji/1674.png" },
  { name: "dragonhand", file: "public/brand/emoji/900.png" },
  { name: "flashaxe", file: "public/brand/emoji/1836.png" },
  { name: "goldpick", file: "public/brand/emoji/1438.png" },
  { name: "vending", file: "public/brand/emoji/2978.png" },
  { name: "fireworks", file: "public/brand/emoji/1680.png" },
  { name: "pinata", file: "public/brand/emoji/718.png" },
  { name: "lava", file: "public/brand/emoji/4.png" },
  { name: "magplant", file: "public/brand/emoji/5640.png" },
  { name: "motorcycle", file: "public/brand/emoji/1950.png" },
  { name: "crystalcape", file: "public/brand/emoji/1738.png" },
  { name: "focusedeyes", file: "public/brand/emoji/1204.png" },
];

/** Stickers (Server Boost level 1 has 15 slots): 320 x 320 PNGs from scripts/discord-art.mjs; `tags` is the related emoji. */
export const STICKERS = [
  { name: "OldGrowtopia", tags: "🌱", description: "The OldGrowtopia logo", file: "public/brand/stickers/logo.png" },
  { name: "World Lock", tags: "🔒", description: "A World Lock", file: "public/brand/stickers/242.png" },
  { name: "Diamond Lock", tags: "💎", description: "A Diamond Lock", file: "public/brand/stickers/1796.png" },
  { name: "Blue Gem Lock", tags: "💙", description: "A Blue Gem Lock", file: "public/brand/stickers/7188.png" },
  { name: "Legendary Wings", tags: "🪽", description: "Legendary Wings", file: "public/brand/stickers/1784.png" },
  { name: "Golden Heart", tags: "💛", description: "A Golden Heart Crystal", file: "public/brand/stickers/1458.png" },
  { name: "Gems", tags: "💰", description: "Gems", file: "public/brand/stickers/112.png" },
  { name: "GG", tags: "🎉", description: "Good game!", file: "public/brand/stickers/gg.png" },
];

/** The server's and the bot's pictures (scripts/discord-art.mjs): the animated icon and the invite background need Server Boost level 1, the banner level 2. */
export const ASSETS = {
  icon: "public/brand/discord-icon.png",
  iconAnimated: "public/brand/discord-icon.gif",
  banner: "public/brand/discord-banner.png",
  splash: "public/brand/discord-splash.png",
  avatar: "public/brand/discord-icon.png",
  welcome: "/brand/discord-welcome.png",
  goodbye: "/brand/discord-goodbye.png",
  rules: "/brand/discord-rules.png",
  description: "OldGrowtopia - the classic Growtopia, back again. Play at oldgrowtopia.com",
};

/** Every channel with its category key. */
export function allChannels() {
  return CATEGORIES.flatMap((c) => c.channels.map((ch) => ({ ...ch, category: c.key })));
}

/**
 * Permission overwrites for a channel (names, not bits).
 * `ids` = { everyone, roles: { key: id } }; roles not made yet are left out.
 */
export function overwritesFor(kind, ids) {
  const out = [];
  const staff = STAFF_ROLE_KEYS.map((k) => ids.roles?.[k]).filter(Boolean);
  const muted = ids.roles?.muted;
  if (kind === "info") {
    out.push({ id: ids.everyone, allow: ["ViewChannel", "ReadMessageHistory", "AddReactions"], deny: ["SendMessages", "SendMessagesInThreads", "CreatePublicThreads"] });
    for (const id of staff) out.push({ id, allow: ["SendMessages"], deny: [] });
  } else if (kind === "staff") {
    out.push({ id: ids.everyone, allow: [], deny: ["ViewChannel"] });
    for (const id of staff) out.push({ id, allow: ["ViewChannel", "SendMessages", "ReadMessageHistory"], deny: [] });
  } else if (kind === "linked") {
    out.push({ id: ids.everyone, allow: ["ViewChannel", "ReadMessageHistory"], deny: ["SendMessages", "SendMessagesInThreads", "CreatePublicThreads"] });
    if (ids.roles?.verified) out.push({ id: ids.roles.verified, allow: ["SendMessages", "SendMessagesInThreads"], deny: [] });
    for (const id of staff) out.push({ id, allow: ["SendMessages", "SendMessagesInThreads"], deny: [] });
    if (muted) out.push({ id: muted, allow: [], deny: ["SendMessages", "SendMessagesInThreads", "AddReactions", "CreatePublicThreads"] });
  } else if (kind === "chat") {
    if (muted) out.push({ id: muted, allow: [], deny: ["SendMessages", "SendMessagesInThreads", "AddReactions", "CreatePublicThreads"] });
  } else if (kind === "voice") {
    if (muted) out.push({ id: muted, allow: [], deny: ["Speak", "Stream"] });
  } else if (kind === "stat") {
    out.push({ id: ids.everyone, allow: ["ViewChannel"], deny: ["Connect"] });
  }
  return out;
}

/** The category's own overwrites (the STAFF category is hidden as a whole). */
export function categoryOverwrites(category, ids) {
  return category.staff ? overwritesFor("staff", ids) : [];
}

/** The rules: the English message, then the same in Turkish right under it. */
export const RULES = {
  title: "📜 OldGrowtopia - server rules",
  lines: [
    "🤝 **1. Be kind.** No harassment, hate or threats.",
    "🚫 **2. No scamming** - in the game or here. Trade at your own risk and only in the market channels.",
    "🛡️ **3. No cheats, hacks or exploits,** and no selling accounts or items for real money.",
    "📵 **4. No spam, advertising or NSFW content.** Advertise guilds and worlds only in their channels.",
    "⚖️ **5. Staff decisions are final.** A ban or mute in the game applies here too, and the other way round.",
    "🔗 **6. Link your account:** get a code on the website (Settings > Discord) and type `/link CODE`. Only linked players can post in the market.",
    "🎙️ **7. Voice channels are moderated.** The bot listens in voice channels to catch swearing, hate and illegal talk; nothing is recorded or kept, only lines that break these rules are reported to staff. Swearing or slurs in voice can get you a timeout.",
    "✍️ **8. Press ✅ Accept below** to agree to these rules. That unlocks chatting, voice and the bot's commands.",
    "",
    "🌱 How to play: <#how_to_connect> · Website: **https://oldgrowtopia.com**",
  ],
};
export const RULES_TR = {
  title: "📜 OldGrowtopia - sunucu kuralları",
  lines: [
    "🤝 **1. Saygılı ol.** Taciz, nefret söylemi ve tehdit yasak.",
    "🚫 **2. Dolandırıcılık yasak** - oyunda da burada da. Ticaret senin sorumluluğunda ve sadece pazar kanallarında.",
    "🛡️ **3. Hile, hack ve açık kullanmak yasak;** hesap veya item'i gerçek parayla satmak da yasak.",
    "📵 **4. Spam, reklam ve +18 içerik yasak.** Guild ve dünya reklamlarını sadece kendi kanallarında yap.",
    "⚖️ **5. Yetkililerin kararı kesindir.** Oyunda yediğin ban veya susturma burada da geçerli, burada yediğin de oyunda.",
    "🔗 **6. Hesabını bağla:** sitede Ayarlar > Discord'dan kodunu al ve `/link KOD` yaz. Pazar kanallarına sadece hesabını bağlayanlar yazabilir.",
    "🎙️ **7. Sesli kanallar denetlenir.** Bot küfür, nefret söylemi ve yasa dışı konuşmaları yakalamak için sesli kanalları dinler; hiçbir şey kaydedilmez, sadece kural ihlali olan cümleler yetkililere bildirilir. Seste küfür veya hakaret susturma sebebidir.",
    "✍️ **8. Aşağıdaki ✅ Kabul ediyorum** düğmesine basarak bu kuralları kabul et. Yazmak, sesli kanallar ve bot komutları ancak böyle açılır.",
    "",
    "🌱 Nasıl oynanır: <#how_to_connect> · Site: **https://oldgrowtopia.com**",
  ],
};

/*
  Bump a channel's number when its cards are added, removed or reordered: the
  bot then deletes its old cards there and posts the new ones in order
  (editing in place cannot add the videos or change the order).
*/
export const INTRO_VERSIONS = { how_to_connect: 3, bot_commands: 2 };

/*
  Messages the bot leaves once in some channels: every one is a pair, the
  English embed and the Turkish one right under it. `<#key>` becomes a link to
  that channel. A pair with `video` is posted as two messages, each card with
  its own video (public/videos/connect) - both in one message would pass
  Discord's 10 MB upload limit.
*/
export const INTROS = {
  how_to_connect: [
    {
      en: { title: "🔌 How to connect to OldGrowtopia",
        text: "OldGrowtopia uses the normal Growtopia app - you only point it at our server.\n\n**1.** Create a GrowID on **https://oldgrowtopia.com** (Register).\n**2.** Follow the steps for your device below (full guide with downloads: **https://oldgrowtopia.com/connect**).\n**3.** Open Growtopia and log in with the same GrowID and password.\n\nStuck? Ask in <#connect_help>." },
      tr: { title: "🔌 OldGrowtopia'ya nasıl bağlanırım?",
        text: "OldGrowtopia normal Growtopia uygulamasıyla oynanır - sadece uygulamayı bizim sunucumuza yönlendirirsin.\n\n**1.** **https://oldgrowtopia.com** adresinde GrowID oluştur (Kayıt ol).\n**2.** Aşağıdan cihazının adımlarını uygula (indirmelerle tam rehber: **https://oldgrowtopia.com/connect**).\n**3.** Growtopia'yı aç ve aynı GrowID ve şifreyle giriş yap.\n\nTakıldın mı? <#connect_help> kanalına yaz." },
    },
    {
      en: { title: "⬇️ Download the game",
        text: "On PC, Mac and iPhone use the normal, current Growtopia app from the official links published on **growtopiagame.com**:\n• **Windows:** https://growtopiagame.com/Growtopia-Installer.exe\n• **Mac:** https://growtopiagame.com/Growtopia-mac.dmg\n• **iPhone / iPad:** https://apps.apple.com/app/id590495115\n• **Android:** the **OldGrowtopia app** from **https://oldgrowtopia.com/connect** (see the Android guide below)." },
      tr: { title: "⬇️ Oyunu indir",
        text: "PC, Mac ve iPhone'da **growtopiagame.com**'da yayınlanan resmi linklerden normal, güncel Growtopia uygulamasını kullan:\n• **Windows:** https://growtopiagame.com/Growtopia-Installer.exe\n• **Mac:** https://growtopiagame.com/Growtopia-mac.dmg\n• **iPhone / iPad:** https://apps.apple.com/app/id590495115\n• **Android:** **https://oldgrowtopia.com/connect** sayfasındaki **OldGrowtopia uygulaması** (aşağıdaki Android rehberine bak)." },
    },
    {
      video: { en: "iphone-en.mp4", tr: "iphone-tr.mp4" },
      en: { title: "📱 iPhone / iPad (Surge)",
        text: "**1. Install the certificate:** open **https://oldgrowtopia.com/connect** in Safari and download the certificate. Settings → General → VPN & Device Management → install the OldGrowtopia profile. Then Settings → General → About → Certificate Trust Settings → turn on full trust for it.\n**2. Connect with Surge:** install **Surge 5** from the App Store, import the OldGrowtopia profile from the connect page and start it (allow the VPN).\n**3.** Close Growtopia completely, open it again and log in. Keep Surge on while you play." },
      tr: { title: "📱 iPhone / iPad (Surge)",
        text: "**1. Sertifikayı kur:** **https://oldgrowtopia.com/connect** adresini Safari'de aç ve sertifikayı indir. Ayarlar → Genel → VPN ve Aygıt Yönetimi → OldGrowtopia profilini yükle. Sonra Ayarlar → Genel → Hakkında → Sertifika Güven Ayarları → tam güveni aç.\n**2. Surge ile bağlan:** App Store'dan **Surge 5**'i kur, bağlantı sayfasından OldGrowtopia profilini aktar ve başlat (VPN iznini ver).\n**3.** Growtopia'yı tamamen kapatıp yeniden aç ve giriş yap. Oynarken Surge açık kalsın." },
    },
    {
      video: { en: "android-en.mp4", tr: "android-tr.mp4" },
      en: { title: "🤖 Android (OldGrowtopia app)",
        text: "Android's Growtopia only trusts the phone's built-in certificates, so the certificate + Hosts Go method cannot work without root. Use the **OldGrowtopia app** instead - no certificate, Hosts Go or VPN:\n**0.** First **uninstall the Growtopia app** and any older OldGrowtopia app (long-press → Uninstall), or the new one will not install. Your official account is not deleted.\n**1.** Open **https://oldgrowtopia.com/connect** in Chrome and tap **Download OldGrowtopia.apk** (if Chrome warns: **Download anyway**).\n**2.** Tap **Open**. If Android asks about unknown apps: **Settings → Allow from this source → back**, then **Install** (Play Protect: **Install anyway**).\n**3.** Open **OldGrowtopia**, tap **Play Online** and log in. Turn Hosts Go off if you used it." },
      tr: { title: "🤖 Android (OldGrowtopia uygulaması)",
        text: "Android'deki Growtopia sadece telefonun kendi sertifikalarına güveniyor; bu yüzden sertifika + Hosts Go yolu root'suz çalışmaz. Bunun yerine **OldGrowtopia uygulamasını** kullan - sertifika, Hosts Go veya VPN gerekmez:\n**0.** Önce telefondaki **Growtopia uygulamasını** ve eski OldGrowtopia uygulamasını sil (uzun bas → Kaldır); yoksa yeni uygulama yüklenmez. Resmi hesabın silinmez.\n**1.** **https://oldgrowtopia.com/connect** adresini Chrome'da aç ve **OldGrowtopia.apk indir**'e dokun (Chrome uyarırsa: **Yine de indir**).\n**2.** **Aç**'a dokun. Android bilinmeyen uygulamaları sorarsa: **Ayarlar → Bu kaynaktan izin ver → geri**, sonra **Yükle** (Play Protect: **Yine de yükle**).\n**3.** **OldGrowtopia**'yı aç, **Play Online**'a dokun ve giriş yap. Hosts Go kullandıysan kapat." },
    },
    {
      video: { en: "windows-en.mp4", tr: "windows-tr.mp4" },
      en: { title: "🖥️ Windows",
        text: "**Easy way:** download **OldGrowtopia.bat** from **https://oldgrowtopia.com/connect**, double-click it and allow administrator access (if Windows warns you: More info → Run anyway). It installs the certificate, sets the hosts lines and clears the DNS cache. When it says done, open Growtopia and log in.\n**Manual way:** the same page shows the certificate, the hosts lines and the commands step by step." },
      tr: { title: "🖥️ Windows",
        text: "**Kolay yol:** **https://oldgrowtopia.com/connect** adresinden **OldGrowtopia.bat** dosyasını indir, çift tıkla ve yönetici iznine Evet de (Windows uyarırsa: Ek bilgi → Yine de çalıştır). Dosya sertifikayı kurar, hosts satırlarını ekler ve DNS önbelleğini temizler. \"Kurulum tamam\" yazınca Growtopia'yı aç ve giriş yap.\n**Elle kurulum:** aynı sayfada sertifika, hosts satırları ve komutlar adım adım var." },
    },
    {
      video: { en: "mac-en.mp4", tr: "mac-tr.mp4" },
      en: { title: "🍎 Mac",
        text: "Close Growtopia. Download **OldGrowtopia-Mac.command** from **https://oldgrowtopia.com/connect**, open Terminal and run:\n`bash ~/Downloads/OldGrowtopia-Mac.command fix`\nEnter your Mac password (it stays invisible while typing), then once more in the window that opens. It installs the OldGrowtopia certificate and the Growtopia hosts entries and prints a check. When it says **Setup complete**, open Growtopia and log in." },
      tr: { title: "🍎 Mac",
        text: "Growtopia'yı kapat. **https://oldgrowtopia.com/connect** adresinden **OldGrowtopia-Mac.command** dosyasını indir, Terminal'i aç ve şunu çalıştır:\n`bash ~/Downloads/OldGrowtopia-Mac.command fix`\nMac şifreni gir (yazarken görünmez), sonra açılan pencerede bir kez daha gir. OldGrowtopia sertifikasını ve Growtopia hosts kayıtlarını kurar, kontrol raporunu yazar. **Kurulum tamam** yazınca Growtopia'yı aç ve giriş yap." },
    },
    {
      en: { title: "🛠️ Not working?",
        text: "• Is the server up? Check <#server_status>.\n• Growtopia must be fully closed while you set things up.\n• On iPhone the certificate needs **full trust**, not just installed.\n• On Android use the **OldGrowtopia app** from the connect page (no certificate or Hosts Go); turn off other VPNs and Private DNS.\n• Wrong password or ban messages show in the game's login window.\n• Still stuck? Post your device, what you tried and a screenshot in <#connect_help>." },
      tr: { title: "🛠️ Olmadı mı?",
        text: "• Sunucu açık mı? <#server_status> kanalına bak.\n• Kurulum sırasında Growtopia tamamen kapalı olmalı.\n• iPhone'da sertifikanın sadece yüklü değil **tam güvenli** olması gerekir.\n• Android'de bağlantı sayfasındaki **OldGrowtopia uygulamasını** kullan (sertifika ve Hosts Go gerekmez); başka VPN veya Özel DNS açıksa kapat.\n• Yanlış şifre veya ban mesajları oyunun giriş penceresinde görünür.\n• Hâlâ olmuyorsa cihazını, denediklerini ve bir ekran görüntüsünü <#connect_help> kanalına yaz." },
    },
  ],
  discord_announcements: [{
    en: { title: "📢 Welcome to the OldGrowtopia Discord!", text: "News about this server goes here. Game updates are in <#announcements>, events in <#events>, the live server status in <#server_status> and how to play in <#how_to_connect>." },
    tr: { title: "📢 OldGrowtopia Discord'una hoş geldin!", text: "Bu sunucuyla ilgili haberler burada. Oyun güncellemeleri <#announcements>, etkinlikler <#events>, canlı sunucu durumu <#server_status>, nasıl oynanacağı <#how_to_connect> kanalında." },
  }],
  maintenance: [{
    en: { title: "🛠️ Maintenance", text: "Planned maintenance and downtime are announced here. When the game is down, <#server_status> shows it too." },
    tr: { title: "🛠️ Bakım", text: "Planlı bakım ve kesintiler burada duyurulur. Oyun kapalıyken <#server_status> kanalında da görünür." },
  }],
  market_rules: [{
    en: { title: "📋 Market rules", text: "• Only linked players can post (type `/link CODE` - the code is on the website: Settings > Discord).\n• Post in the channel that fits what you sell.\n• Prices in World Locks, Diamond Locks or Blue Gem Locks.\n• Trade only in the game's trade window - never drop first.\n• Scams get you banned in the game and here. No real-money trading." },
    tr: { title: "📋 Pazar kuralları", text: "• Sadece hesabını bağlayanlar yazabilir (`/link KOD` yaz - kod sitede: Ayarlar > Discord).\n• Sattığın şeye uygun kanala yaz.\n• Fiyatlar World Lock, Diamond Lock veya Blue Gem Lock ile.\n• Ticareti sadece oyundaki takas penceresinden yap - asla önce sen bırakma.\n• Dolandırıcılık oyunda da burada da ban sebebi. Gerçek parayla ticaret yasak." },
  }],
  cc_application: [{
    en: { title: "📑 Official Content Creators", text: "Make OldGrowtopia videos or streams? Post your channel and your best video in <#cc_showcase> and a staff member will get back to you about the **Content Creator** role." },
    tr: { title: "📑 Resmî İçerik Üreticileri", text: "OldGrowtopia videosu veya yayını mı yapıyorsun? Kanalını ve en iyi videonu <#cc_showcase> kanalına paylaş, bir yetkili **Content Creator** rolü için sana dönecek." },
  }],
  bot_commands: [{
    en: { title: "🤖 Bot commands", text: "`/link CODE` link your game account (code: website > Settings > Discord)\n`/profile GrowID` a player's card\n`/world NAME` who owns a world and who is in it\n`/price ITEM` item prices\n`/online` who's playing\n`/status` the server's status\n`/events` the events running now\n`/rules` the rules (and the Accept button)\n`/help` everything the bot does" },
    tr: { title: "🤖 Bot komutları", text: "`/link KOD` oyun hesabını bağla (kod: site > Ayarlar > Discord)\n`/profile GrowID` bir oyuncunun kartı\n`/world İSİM` dünyanın sahibi ve içindekiler\n`/price ITEM` item fiyatları\n`/online` kim oynuyor\n`/status` sunucunun durumu\n`/events` şu an süren etkinlikler\n`/rules` kurallar (ve Kabul düğmesi)\n`/help` botun yaptığı her şey" },
  }],
};

/** `<#key>` -> `<#channel id>` (unknown keys become plain text). */
export function linkChannels(text, channels) {
  return String(text ?? "").replace(/<#([a-z_]+)>/g, (all, key) => (channels?.[key] ? `<#${channels[key]}>` : `#${key.replace(/_/g, "-")}`));
}

/**
 * What @everyone may do on the whole server: only what a player needs. No
 * @everyone/@here pings, no nickname changes (the GrowID is the nickname), no
 * private threads, text-to-speech or external apps. Channels narrow it down
 * further (read-only info, linked-only market, hidden staff).
 */
export const EVERYONE_PERMISSIONS = ["ViewChannel", "ReadMessageHistory", "CreateInstantInvite"];


/** The rules' version: a new number after the rules change in a way members must agree to again. */
export const RULES_VERSION = 2;

/**
 * AutoMod rules (Discord's own filter, before a message is even posted).
 * Every rule blocks the message and reports it to #mod-log; staff are exempt.
 * Regex is Rust syntax (no look-ahead), at most 10 patterns of 260 characters.
 */
export const AUTOMOD = [
  { name: "OldGrowtopia: invites and scams", trigger: "keyword",
    keywords: ["*free nitro*", "*nitro gift*", "*steam gift*", "*free robux*", "*free wls*", "*free dls*", "*free bgl*", "*free bgls*",
      "*gt hack*", "*growtopia hack*", "*autofarm*", "*auto farm*", "*cheat engine*", "*account for sale*", "*selling account*", "*hesap satılık*", "*bedava wl*", "*bedava dl*"],
    regex: ["discord(?:\\.gg|(?:app)?\\.com/invite)/[A-Za-z0-9-]+", "d[i1l]s[ck]o?r[dt][- ._]?n[i1]tr[o0]", "st[e3]am[ck]omm?un[il1]t[yi]\\.[a-z]{2,}"],
    blockMessage: "Invites, scams and cheats are not allowed here. / Davet linkleri, dolandırıcılık ve hile burada yasak.", timeoutSeconds: 300 },
  { name: "OldGrowtopia: swearing (TR)", trigger: "keyword",
    keywords: ["amk", "aq", "amına*", "amina*", "orospu*", "siktir*", "sikerim", "piç", "yarrak*", "ananı*", "anani*"],
    blockMessage: "Please keep it friendly. / Lütfen saygılı ol." },
  { name: "OldGrowtopia: bad words", trigger: "preset", blockMessage: "Please keep it friendly. / Lütfen saygılı ol." },
  { name: "OldGrowtopia: mention raid", trigger: "mentions", limit: 5, timeoutSeconds: 600,
    blockMessage: "Too many mentions. / Çok fazla etiket." },
  { name: "OldGrowtopia: spam", trigger: "spam" },
];
