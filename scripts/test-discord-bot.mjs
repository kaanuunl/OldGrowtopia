/**
 * The Discord bot's decisions, offline (discord-bot/lib): the server /setup
 * builds, the roles a linked member gets, timeouts and bans that follow the
 * game, news and events, the embeds, the commands and the site API client.
 * No network and no discord.js login.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ASSETS, AUTOMOD, CATEGORIES, EMOJIS, EVERYONE_PERMISSIONS, INTROS, ROLES, RULES, RULES_TR, STAFF_ROLE_KEYS, allChannels, categoryOverwrites, linkChannels, overwritesFor } from "../discord-bot/lib/plan.mjs";
import { existsSync, statSync } from "node:fs";
import { MAX_TIMEOUT_MS, banAction, desiredRoleKeys, eventChanges, isMuted, newsToPost, roleDiff, timeoutAction, timeoutUntil, unlinkedDiff } from "../discord-bot/lib/sync.mjs";
import { eventEndText, eventStartEmbeds, modLogLine, newsEmbed, newsEmbeds, onlineEmbed, plain, priceEmbed, profileEmbed, statusEmbed, statusEmbeds } from "../discord-bot/lib/format.mjs";
import { COMMANDS, NAME_RULE, STAFF_COMMANDS } from "../discord-bot/lib/commands.mjs";
import { createApi } from "../discord-bot/lib/api.mjs";
import { emptyState, loadState, saveState } from "../discord-bot/lib/state.mjs";
import { text } from "../discord-bot/lib/text.mjs";
import { MEMBER_PERMISSIONS, RULES_VERSION, STICKERS } from "../discord-bot/lib/plan.mjs";
import { goodbyeEmbed, welcomeEmbed, boostEmbed, helpEmbeds, messageLogEmbed } from "../discord-bot/lib/format.mjs";
import { isHallucination, normalize, quote, scan, strike } from "../discord-bot/lib/voice-filter.mjs";
import { downsample, rms, wav } from "../discord-bot/lib/voice.mjs";

let pass = 0, fail = 0;
const check = (name, ok, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

const NOW = Date.UTC(2026, 9, 30, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

console.log("\nThe server /setup builds");
{
  const names = ROLES.map((r) => r.name);
  check("roles mirror the site and the game: Founder, Developer, Moderator, Content Creator, Super Supporter, Supporter, Player, Muted (no Admin)",
    ["Founder", "Developer", "Moderator", "Content Creator", "Super Supporter", "Supporter", "Player", "Muted"].every((n) => names.includes(n)) && !names.includes("Admin") && ROLES[0].key === "founder");
  check("role colours as on the site and in the game: Developer orange, Moderator #ebb7ff, Player white",
    ROLES.find((r) => r.key === "developer").color === 0xff9445 && ROLES.find((r) => r.key === "moderator").color === 0xebb7ff && ROLES.find((r) => r.key === "verified").color === 0xffffff);
  check("Content Creator is given by hand: the bot never manages it", ROLES.find((r) => r.key === "content_creator")?.managed === false);
  check("the member list groups staff, creators and supporters (hoisted roles)", ["founder", "developer", "moderator", "content_creator", "super_supporter", "supporter"].every((k) => ROLES.find((r) => r.key === k)?.hoist));
  check("only the three staff roles moderate", STAFF_ROLE_KEYS.join(",") === "founder,developer,moderator" &&
    ROLES.filter((r) => r.permissions.includes("ModerateMembers")).length === 3);
  check("no role is created with Administrator", ROLES.every((r) => !r.permissions.includes("Administrator")));
  const chans = allChannels().map((c) => c.name);
  check("channels like the official Growtopia server, with emoji names",
    ["📜server-rules", "🔊game-announcements", "🎉event-announcements", "📊server-status", "💬grow-chat", "🤝trade-blocks", "🧙game-advice", "🤖bot-commands", "🌍wotd-submissions", "🛡️staff-chat", "📝mod-log", "🐞bug-reports", "💡game-feedback"].every((n) => chans.includes(n)), chans.join(" "));
  check("the first version's channels keep their keys (renamed and moved, never made twice)",
    ["rules", "announcements", "events", "server_status", "general", "trade", "help", "screenshots", "bot_commands", "world_showcase", "staff_chat", "mod_log", "voice_general", "voice_gaming"].every((k) => allChannels().some((c) => c.key === k)));
  check("categories: Information ... Market & Advertisement, Bug Reports, Feedback & Suggestions, Discord Bots",
    ["Information", "Community Event", "Competitive Archives", "Discussions", "World Creation", "Content Creation", "Market & Advertisement", "Bug Reports", "Feedback & Suggestions", "Discord Bots"].every((n) => CATEGORIES.some((c) => c.name === n)));
  check("announcement, forum and stage channels are planned", ["announcement", "forum", "stage"].every((t) => allChannels().some((c) => c.type === t)));
  check("every channel has a known type and kind", allChannels().every((c) => ["text", "announcement", "forum", "stage", "voice"].includes(c.type) && ["info", "chat", "staff", "voice", "linked", "stat"].includes(c.kind)));
  check("Discord channel names: at most 100 characters, no spaces in text channels", allChannels().every((c) => c.name.length <= 100 && (["voice", "stage"].includes(c.type) || !/\s/.test(c.name))));
  check("the logo, banner and every emoji picture exist (under 256 KB for emojis)",
    [ASSETS.icon, ASSETS.banner, ASSETS.avatar].every((f) => existsSync(f)) && EMOJIS.every((e) => existsSync(e.file) && statSync(e.file).size < 256 * 1024 && /^[a-z0-9_]{2,32}$/.test(e.name)));
  const linkedOw = overwritesFor("linked", { everyone: "E", roles: { developer: "D", moderator: "M", verified: "P", muted: "X" } });
  check("market channels: everyone reads, only linked players (Player) and staff post",
    linkedOw.some((o) => o.id === "E" && o.deny.includes("SendMessages")) && linkedOw.some((o) => o.id === "P" && o.allow.includes("SendMessages")) &&
    allChannels().filter((c) => c.key.startsWith("trade")).every((c) => c.kind === "linked"));
  check("every intro is a pair: English, then Turkish", Object.values(INTROS).every((list) => list.every((p) => p.en?.title && p.en?.text && p.tr?.title && p.tr?.text)));
  check("a how-to-connect channel with iPhone, Windows and Mac guides", allChannels().some((c) => c.key === "how_to_connect") && ["iPhone", "Windows", "Mac"].every((n) => INTROS.how_to_connect.some((p) => p.en.title.includes(n) && p.tr.title.includes(n))));
  check("channel links in the texts point at planned channels", [...JSON.stringify({ INTROS, RULES, RULES_TR }).matchAll(/<#([a-z_]+)>/g)].every((m) => allChannels().some((c) => c.key === m[1])));
  check("linkChannels turns <#key> into the channel id", linkChannels("see <#rules>", { rules: "42" }) === "see <#42>");
  check("@everyone can't ping everyone, rename itself or use external apps", !["MentionEveryone", "ChangeNickname", "UseExternalApps", "SendTTSMessages", "Administrator"].some((p) => EVERYONE_PERMISSIONS.includes(p)));
  check("AutoMod: invites/scams, Turkish and preset bad words, mention raids, spam", ["keyword", "preset", "mentions", "spam"].every((t) => AUTOMOD.some((a) => a.trigger === t)) &&
    AUTOMOD.every((a) => (a.regex ?? []).length <= 10 && (a.regex ?? []).every((r) => r.length <= 260)));
  check("intros only for planned channels, and the rules mention /link", Object.keys(INTROS).every((k) => allChannels().some((c) => c.key === k)) && RULES.lines.some((l) => l.includes("/link")));
  check("channel keys are unique", new Set(allChannels().map((c) => c.key)).size === allChannels().length);
  const ids = { everyone: "E", roles: { developer: "D", admin: "A", moderator: "M", muted: "X" } };
  const info = overwritesFor("info", ids);
  check("info channels: everyone reads but can't write, staff can",
    info.some((o) => o.id === "E" && o.allow.includes("ViewChannel") && o.deny.includes("SendMessages")) && ["D", "M"].every((id) => info.some((o) => o.id === id && o.allow.includes("SendMessages"))));
  const staff = overwritesFor("staff", ids);
  check("staff channels are hidden from everyone and open to the staff roles",
    staff.some((o) => o.id === "E" && o.deny.includes("ViewChannel")) && ["D", "M"].every((id) => staff.some((o) => o.id === id && o.allow.includes("ViewChannel"))));
  check("the Muted role can't write in chat or speak in voice",
    overwritesFor("chat", ids).some((o) => o.id === "X" && o.deny.includes("SendMessages")) && overwritesFor("voice", ids).some((o) => o.id === "X" && o.deny.includes("Speak")));
  check("the Staff category is hidden, the others are not",
    categoryOverwrites(CATEGORIES.find((c) => c.key === "staff"), ids).some((o) => o.id === "E" && o.deny.includes("ViewChannel")) &&
    categoryOverwrites(CATEGORIES.find((c) => c.key === "discussions"), ids).length === 0);
  check("roles not made yet are left out of the overwrites", overwritesFor("info", { everyone: "E", roles: {} }).length === 1);
}

console.log("\nRoles follow the game account");
{
  const keys = (m) => [...desiredRoleKeys(m, NOW)].sort().join(",");
  check("a player: Verified only", keys({ role: "PLAYER", supporterTier: 0 }) === "verified");
  check("a Supporter", keys({ role: "PLAYER", supporterTier: 1 }) === "supporter,verified");
  check("a Super Supporter", keys({ role: "PLAYER", supporterTier: 2 }) === "super_supporter,verified");
  check("a moderator", keys({ role: "MODERATOR", supporterTier: 2 }) === "moderator,super_supporter,verified");
  check("the founder (the OldGrowtopia system account)", keys({ role: "FOUNDER", supporterTier: 2 }) === "founder,super_supporter,verified");
  check("the site's ADMIN rank is the game's Moderator", keys({ role: "ADMIN", supporterTier: 2 }) === "moderator,super_supporter,verified");
  check("the developer", keys({ role: "DEVELOPER", supporterTier: 2 }) === "developer,super_supporter,verified");
  check("muted in the game: the Muted role too", keys({ role: "PLAYER", supporterTier: 0, muted: true, mutedUntil: iso(NOW + DAY) }) === "muted,verified");
  check("a mute that has ended is no mute", keys({ role: "PLAYER", supporterTier: 0, muted: true, mutedUntil: iso(NOW - 1) }) === "verified");
  const d = roleDiff(["verified", "supporter", "someone_elses_role"], new Set(["verified", "super_supporter"]));
  check("the diff swaps Supporter for Super Supporter", d.add.join() === "super_supporter" && d.remove.join() === "supporter");
  check("roles the bot doesn't manage are never touched", !d.remove.includes("someone_elses_role"));
  check("roleDiff to nothing: every managed role goes", roleDiff(["verified", "moderator"], []).remove.sort().join() === "moderator,verified");
}

console.log("\nTimeouts and bans");
{
  check("a 3-day mute times out until its end", timeoutUntil({ muted: true, mutedUntil: iso(NOW + 3 * DAY) }, NOW) === NOW + 3 * DAY);
  check("a 60-day mute is capped at 28 days", timeoutUntil({ muted: true, mutedUntil: iso(NOW + 60 * DAY) }, NOW) === NOW + MAX_TIMEOUT_MS);
  check("a permanent mute is capped at 28 days", timeoutUntil({ muted: true, mutedUntil: null }, NOW) === NOW + MAX_TIMEOUT_MS && isMuted({ muted: true, mutedUntil: null }, NOW));
  check("not muted: no timeout", timeoutUntil({ muted: false }, NOW) === null);
  check("muted with no Discord timeout yet: set it", timeoutAction({ muted: true, mutedUntil: null }, null, false, NOW)?.do === "set");
  check("a capped timeout is renewed when it runs low", timeoutAction({ muted: true, mutedUntil: null }, NOW + DAY, true, NOW)?.do === "set");
  check("a timeout that already matches is left alone", timeoutAction({ muted: true, mutedUntil: iso(NOW + DAY) }, NOW + DAY, true, NOW) === null);
  check("the mute is over: the bot lifts its own timeout", timeoutAction({ muted: false }, NOW + DAY, true, NOW)?.do === "clear");
  check("a timeout a moderator gave in Discord is never lifted", timeoutAction({ muted: false }, NOW + DAY, false, NOW) === null);
  check("banned in the game: banned here", banAction({ banned: true, bannedUntil: null }, false, false, NOW) === "ban");
  check("already banned here: nothing to do", banAction({ banned: true, bannedUntil: null }, true, true, NOW) === null);
  check("the game ban is over: the bot lifts its own ban", banAction({ banned: true, bannedUntil: iso(NOW - 1) }, true, true, NOW) === "unban");
  check("a ban made by hand in Discord is never lifted", banAction({ banned: false }, true, false, NOW) === null);
}

console.log("\nNews and events");
{
  const news = { id: "2026-10-30-e", date: "2026-10-30", title: { en: "Startopia", tr: "Startopia" }, items: { en: ["A"], tr: ["B"] } };
  check("a new note is posted", newsToPost({ lastNewsId: "2026-10-25-d" }, news) === news);
  check("the same note is not posted twice", newsToPost({ lastNewsId: news.id }, news) === null);
  check("the first round posts the newest note", newsToPost(emptyState(), news) === news);
  const first = eventChanges(emptyState(), [{ key: "halloween", name: "Halloween Week" }]);
  check("the first round only remembers the running events", first.started.length === 0 && first.ended.length === 0 && first.keys.join() === "halloween");
  const next = eventChanges({ lastEvents: ["halloween"] }, [{ key: "winterfest", name: "WinterFest" }]);
  check("an event that starts and one that ends are both seen", next.started.map((e) => e.key).join() === "winterfest" && next.ended.join() === "halloween");
}

console.log("\nEmbeds and text");
{
  check("Growtopia colour codes are stripped", plain("`2Hello`` `wworld``") === "Hello world");
  const s = statusEmbed({ serverUp: true, online: 12, maintenance: { on: false }, events: [{ key: "x", name: "`2WinterFest``" }] }, new Date(NOW));
  check("status: online count and events", s.fields.some((f) => f.value === "12") && s.fields.some((f) => f.value === "WinterFest"));
  check("status: offline is red", statusEmbed({ serverUp: false }, new Date(NOW)).color === 0xe74c3c);
  const n = newsEmbeds({ id: "x", title: { en: "T", tr: "TT" }, items: { en: ["one", "two"], tr: ["bir"] } });
  check("news: the English card, then the Turkish card right under it, both linking /news",
    n.length === 2 && n[0].description === "• one\n• two" && n[0].title.includes("🇬🇧") && n[1].description === "• bir" && n[1].title.includes("🇹🇷") && n.every((e) => e.url.endsWith("/news")));
  const st = statusEmbeds({ serverUp: true, online: 3, events: [] }, new Date(NOW));
  check("status: English and Turkish cards", st.length === 2 && st[1].fields.some((f) => f.name === "Çevrimiçi oyuncu" && f.value === "3"));
  check("events: English and Turkish", eventStartEmbeds({ name: "WinterFest" }).map((e) => e.title).join("|").includes("başladı") && eventEndText("w", { w: "WinterFest" }).includes("sona erdi"));
  const long = newsEmbed({ id: "x", title: { en: "T" }, items: { en: [ "x".repeat(5000) ] } });
  check("news respects Discord's 4096 limit", long.description.length <= 4096);
  check("profile: rank and supporter", JSON.stringify(profileEmbed({ growId: "Founder", level: 125, role: "DEVELOPER", supporterTier: 2, online: true, world: "START" })).includes("Developer") &&
    JSON.stringify(profileEmbed({ growId: "a", level: 1, role: "PLAYER", supporterTier: 2 })).includes("Super Supporter"));
  check("price: no price yet is said so", priceEmbed("dirt", [{ name: "Dirt", priceWl: null }]).description.includes("no price yet"));
  check("online: a long list is cut", onlineEmbed({ count: 200, players: Array.from({ length: 200 }, (_, k) => `p${k}`) }).description.includes("+120"));
  check("mod-log line: action, mention, reason", modLogLine({ action: "ban", growId: "bad", discordId: "123", reason: "scam" }) === "**ban** <@123> (bad) - scam");
  check("Turkish replies for tr, English otherwise", text("tr").done === "Tamam." && text("en-US").done === "Done." && text(undefined).done === "Done.");
}

console.log("\nCommands");
{
  const names = COMMANDS.map((c) => c.name);
  check("every planned command", ["link", "unlink", "profile", "world", "price", "online", "status", "ban", "unban", "mute", "unmute", "kick", "setup"].every((n) => names.includes(n)));
  check("names and options are valid for Discord", COMMANDS.every((c) => NAME_RULE.test(c.name) && NAME_RULE.test(c.name_localizations.tr) &&
    (c.options ?? []).every((o) => NAME_RULE.test(o.name) && NAME_RULE.test(o.name_localizations.tr))), JSON.stringify(names));
  check("descriptions fit (100 characters)", COMMANDS.every((c) => c.description.length <= 100 && c.description_localizations.tr.length <= 100 &&
    (c.options ?? []).every((o) => o.description.length <= 100 && o.description_localizations.tr.length <= 100)));
  check("staff commands need Moderate Members", STAFF_COMMANDS.every((n) => COMMANDS.find((c) => c.name === n)?.default_member_permissions === String(1n << 40n)));
  check("/setup needs Administrator", COMMANDS.find((c) => c.name === "setup")?.default_member_permissions === "8");
  check("player commands are open to everyone", ["link", "profile", "online"].every((n) => COMMANDS.find((c) => c.name === n)?.default_member_permissions === undefined));
}

console.log("\nThe site API client");
{
  const calls = [];
  const fake = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("/api/discord/status")) return new Response(JSON.stringify({ serverUp: true, online: 3 }), { status: 200 });
    if (String(url).includes("/api/discord/profile")) return new Response(JSON.stringify({ found: false }), { status: 404 });
    if (String(url).includes("/api/discord/link")) return new Response(JSON.stringify({ ok: false, error: "invalid_code" }), { status: 200 });
    return new Response("", { status: 404 });
  };
  const api = createApi({ baseUrl: "http://site:3000/", secret: "s3cret", fetchImpl: fake });
  const st = await api.status();
  check("calls carry the shared secret", calls[0].init.headers["x-bot-secret"] === "s3cret" && calls[0].url === "http://site:3000/api/discord/status" && st.online === 3);
  const pr = await api.profile("kit sch");
  check("a 404 with JSON is an answer; query values are encoded", pr.found === false && calls[1].url.endsWith("?growId=kit+sch"));
  let threw = "";
  try { await api.members(); } catch (e) { threw = String(e.message); }
  check("a bare 404 (wrong secret) throws and says why", threw.includes("BOT_API_SECRET"));
  const linked = await api.link("ABCD2345", "42", "tag");
  check("link posts JSON and returns the site's answer", calls[3].init.method === "POST" && JSON.parse(calls[3].init.body).code === "ABCD2345" &&
    calls[3].init.headers["content-type"] === "application/json" && linked.error === "invalid_code");
}

console.log("\nState file");
{
  const dir = mkdtempSync(join(tmpdir(), "botstate-"));
  try {
    check("no file yet: an empty state", JSON.stringify(loadState(dir)) === JSON.stringify(emptyState()));
    const s = { ...emptyState(), lastNewsId: "n1", bans: { 1: "bad" } };
    saveState(dir, s);
    const back = loadState(dir);
    check("the state comes back as written", back.lastNewsId === "n1" && back.bans["1"] === "bad" && back.channels && back.timeouts);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

{
  const d = unlinkedDiff(["moderator", "verified", "supporter", "muted"]);
  check("an unlinked member loses only the link's roles (staff and Muted given by hand stay)",
    d.add.length === 0 && d.remove.sort().join(",") === "supporter,verified");
}
console.log("\nRules signing, welcome and boosts");
{
  const member = ROLES.find((r) => r.key === "member");
  check("signing the rules gives the Member role, which the link sync never takes", member && member.managed === false && member.permissions === MEMBER_PERMISSIONS);
  check("before signing a newcomer can only read (no talking, voice or commands)",
    !["SendMessages", "Connect", "Speak", "UseApplicationCommands", "AddReactions"].some((p) => EVERYONE_PERMISSIONS.includes(p)) && EVERYONE_PERMISSIONS.includes("ViewChannel"));
  check("signing unlocks talking, voice and commands", ["SendMessages", "Connect", "Speak", "UseApplicationCommands"].every((p) => MEMBER_PERMISSIONS.includes(p)));
  check("the rules tell about voice moderation and the Accept button", RULES.lines.some((l) => /Voice channels are moderated/.test(l)) && RULES_TR.lines.some((l) => /Sesli kanallar/.test(l)) && RULES.lines.some((l) => /Accept/.test(l)) && RULES_VERSION >= 2);
  check("a #welcome channel and the stats channels are planned", allChannels().some((c) => c.key === "welcome") && ["stat_members", "stat_ingame", "stat_boosts"].every((k) => allChannels().some((c) => c.key === k && c.kind === "stat")));
  const stat = overwritesFor("stat", { everyone: "E", roles: {} });
  check("nobody can join a stats channel", stat.some((o) => o.id === "E" && o.deny.includes("Connect") && o.allow.includes("ViewChannel")));
  const w = welcomeEmbed({ name: "`2Player``", count: 23, siteUrl: "https://x.test/" }, (t) => linkChannels(t, { rules: "1", how_to_connect: "2", help: "3" }));
  check("the welcome is English, numbers the member and links the rules", w.title.includes("Welcome") && !w.title.includes("`") && w.description.includes("23rd member") && w.description.includes("<#1>") && w.description.includes("https://x.test"));
  check("the goodbye says how long they stayed", /after 3 days/.test(goodbyeEmbed({ name: "x", count: 5, joinedAt: Date.now() - 3 * DAY - 1000 }).description));
  check("the boost thanks names the booster", boostEmbed({ id: "9", name: "x", boosts: 2, tier: 1 }).description.includes("<@9>"));
  check("/help lists the new commands", ["/events", "/rules", "/voicemod"].every((c) => JSON.stringify(helpEmbeds()).includes(c)));
  check("new commands are registered", ["events", "rules", "help", "voicemod"].every((n) => COMMANDS.some((c) => c.name === n)));
  check("stickers and new emojis point at files in the image", [...STICKERS.map((x) => x.file), ...EMOJIS.map((e) => e.file), ASSETS.iconAnimated, ASSETS.splash].every((f) => existsSync(join(process.cwd(), f))));
  check("every sticker is under Discord's 512 KB", STICKERS.every((x) => statSync(join(process.cwd(), x.file)).size < 512 * 1024));
  const ml = messageLogEmbed({ kind: "edit", authorId: "1", authorName: "a", channelId: "2", before: "old", after: "new" });
  check("an edited message shows before and after", ml.fields.length === 2 && ml.fields[0].value === "old");
}

console.log("\nVoice moderation");
{
  const cats = (t) => scan(t).map((h) => h.category).join(",");
  check("Turkish swearing is caught", cats("ya amk bu ne") === "swear" && cats("Siktir git lan") === "swear" && cats("orospu çocuğu") === "swear");
  check("English swearing is caught", cats("what the fuck man") === "swear" && cats("You BITCH") === "swear");
  check("harmless words are not swearing", cats("çok sıkıntı var") === "" && cats("Dickens wrote books") === "" && cats("sıkıldım") === "" && cats("götür bunu") === "" && cats("ambulance") === "");
  check("slurs and 'kill yourself' are hate", cats("go kill yourself") === "hate" && cats("kendini öldür") === "hate");
  check("drugs and weapon sales are illegal talk", cats("kokain satıyorum") === "illegal" && cats("silah satıyorum ucuz") === "illegal");
  check("doxxing and child abuse are severe", cats("senin tc kimlik numaran") === "severe" && cats("i know where you live") === "severe");
  check("real-money trading and phishing are scams", cats("dl gerçek parayla satıyorum") === "scam" && cats("şifreni ver bana") === "scam");
  check("the worst category comes first", scan("amk kendini öldür")[0].category === "hate");
  check("whisper's inventions on silence are dropped", isHallucination("Altyazı M.K.") && scan("Altyazı M.K.").length === 0 && isHallucination("Thanks for watching!") && !isHallucination("selam"));
  check("Turkish lower case: İ and I", normalize("SİKTİR") === "siktir" && cats("I'LL KILL YOU") === "threat");
  const book = new Map();
  strike(book, "u", "swear", 0); strike(book, "u", "swear", 60_000);
  check("strikes count inside ten minutes only", strike(book, "u", "swear", 120_000) === 3 && strike(book, "u", "swear", 20 * 60_000) === 1);
  check("a transcript can't ping or format", quote("@everyone **bold** <@1>") === "\\@everyone \\*\\*bold\\*\\* \\<\\@1\\>");
  const pcm = Buffer.alloc(48000 * 2);
  for (let i = 0; i < 48000; i++) pcm.writeInt16LE(Math.round(Math.sin(i / 10) * 8000), i * 2);
  const down = downsample(pcm);
  check("48 kHz -> 16 kHz keeps a third of the samples", down.length === 16000 * 2 && rms(down) > 3000 && rms(Buffer.alloc(100)) === 0);
  const w = wav(down);
  check("the WAV header says 16 kHz mono 16-bit", w.toString("ascii", 0, 4) === "RIFF" && w.readUInt32LE(24) === 16000 && w.readUInt16LE(22) === 1 && w.readUInt16LE(34) === 16 && w.readUInt32LE(40) === down.length);
}

console.log(`\nResult: ${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
