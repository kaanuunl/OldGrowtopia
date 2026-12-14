/**
 * OLDGROWTOPIA DISCORD BOT.
 *
 * Runs as the `discord` service of the live stack (docker/compose.prod.yml)
 * and talks to the site over its bot API (lib/api.mjs). Without
 * DISCORD_BOT_TOKEN it only says so and idles: `vps.sh switch` waits for every
 * service to be running, so the container must never exit.
 *
 *   commands  /link /unlink /profile /world /price /online /status /events
 *             /rules /help, staff /ban /unban /mute /unmute /kick /voicemod,
 *             owner /setup
 *   members   a welcome in #welcome (English) for every newcomer, a goodbye
 *             when they leave, a thank-you for every boost; the rules are
 *             signed with the ✅ button in #server-rules (the Member role -
 *             before it a newcomer can only read)
 *   voice     the bot listens in the busiest voice channel for swearing,
 *             slurs, threats and illegal talk (lib/voice.mjs)
 *   every 60 s   the #server-status message, new news to #announcements,
 *                events starting and ending to #events
 *   every 30 s   linked members' roles, nicknames, timeouts and bans follow
 *                their game account; every change goes to #mod-log
 *   every 10 min the 📊 Server Stats channels (members, in game, boosts)
 */
import { createApi } from "./lib/api.mjs";
import { COMMANDS, STAFF_COMMANDS } from "./lib/commands.mjs";
import { ASSETS, AUTOMOD, CATEGORIES, EMOJIS, EVERYONE_PERMISSIONS, INTROS, INTRO_VERSIONS, RETIRED_ROLE_KEYS, ROLES, RULES, RULES_TR, RULES_VERSION, STICKERS, categoryOverwrites, linkChannels, overwritesFor } from "./lib/plan.mjs";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { banAction, desiredRoleKeys, eventChanges, isBanned, newsToPost, roleDiff, timeoutAction, unlinkedDiff } from "./lib/sync.mjs";
import { boostEmbed, eventEndText, eventStartEmbeds, eventsEmbed, goodbyeEmbed, helpEmbeds, messageLogEmbed, modLogLine, newsEmbeds, onlineEmbed, plain, priceEmbed, profileEmbed, rulesEmbed, staffReplyEmbeds, statusEmbeds, ticketOpenedEmbeds, welcomeEmbed, worldEmbed } from "./lib/format.mjs";
import { createVoiceModerator } from "./lib/voice.mjs";
import { loadState, saveState } from "./lib/state.mjs";
import { text } from "./lib/text.mjs";

const TOKEN = process.env.DISCORD_BOT_TOKEN ?? "";
const GUILD_ID = process.env.DISCORD_GUILD_ID ?? "";
const SECRET = process.env.BOT_API_SECRET ?? "";
const SITE_API_URL = process.env.SITE_API_URL ?? "http://site:3000";
const PUBLIC_SITE_URL = process.env.PUBLIC_SITE_URL ?? "https://oldgrowtopia.com";
const STATE_DIR = process.env.BOT_STATE_DIR ?? "/data";
/* The how-to-connect videos: the bot runs from the site image, which carries public/. */
const VIDEO_DIR = process.env.CONNECT_VIDEO_DIR ?? join(process.cwd(), "public", "videos", "connect");
const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), ".."); // @note the site image's /app: the logo, the currency and item pictures

const log = (...args) => console.log(new Date().toISOString(), "discord:", ...args);

function idle(why) {
  log(`${why}; the bot stays idle.`);
  setInterval(() => {}, 1 << 30);
}

if (!TOKEN || !GUILD_ID || !SECRET) {
  idle(!TOKEN ? "DISCORD_BOT_TOKEN is not set" : !GUILD_ID ? "DISCORD_GUILD_ID is not set" : "BOT_API_SECRET is not set");
} else {
  start().catch((err) => {
    log("could not start:", err?.message ?? err);
    idle("start failed");
  });
}

process.on("unhandledRejection", (err) => log("unhandled:", err?.message ?? err));

async function start(withContent = true) {
  const { Client, GatewayIntentBits, PermissionFlagsBits, ChannelType, REST, Routes, MessageFlags, ActivityType, ButtonStyle, ComponentType, Partials, GuildVerificationLevel, GuildExplicitContentFilter, GuildDefaultMessageNotifications, GuildMFALevel, AuditLogEvent, AutoModerationRuleEventType, AutoModerationRuleTriggerType, AutoModerationActionType, AutoModerationRuleKeywordPresetType } = await import("discord.js");
  const api = createApi({ baseUrl: SITE_API_URL, secret: SECRET });
  const state = loadState(STATE_DIR);
  const save = () => {
    try {
      saveState(STATE_DIR, state);
    } catch (err) {
      log("state not saved:", err?.message ?? err);
    }
  };

  /* Reading #support posts needs the Message Content intent (Developer Portal > Bot); without it the bot still runs, the forum isn't read */
  /* GuildVoiceStates: who is in which voice channel (voice moderation); messages are cached so a deleted or edited one can be logged */
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildVoiceStates, ...(withContent ? [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] : [])],
    partials: [Partials.GuildMember],
  });
  const bits = (names) => names.reduce((acc, n) => acc | (PermissionFlagsBits[n] ?? 0n), 0n);
  const ephemeral = { flags: MessageFlags.Ephemeral };

  /* ---------------- helpers ---------------- */

  async function guild() {
    return client.guilds.fetch(GUILD_ID);
  }

  async function channel(key) {
    const id = state.channels[key];
    if (!id) return null;
    try {
      return await client.channels.fetch(id);
    } catch {
      return null;
    }
  }

  async function modLog(entry) {
    await modSend({ content: modLogLine(entry), allowedMentions: { parse: [] } });
  }

  /** A whole message (embeds, pings) to #mod-log. */
  async function modSend(message) {
    try {
      const ch = await channel("mod_log");
      if (ch) await ch.send({ allowedMentions: { parse: [] }, ...message });
    } catch (err) {
      log("mod-log:", err?.message ?? err);
    }
  }

  const staffRoleIds = () => ROLES.filter((x) => x.staff).map((x) => state.roles[x.key]).filter(Boolean);
  const link = (txt) => linkChannels(txt, state.channels);
  const siteImage = (path) => `${PUBLIC_SITE_URL.replace(/\/+$/, "")}${path}?v=${LOOK_VERSION}`;

  /* ---------------- /setup ---------------- */

  /*
    Builds the server the way the official Growtopia server looks (lib/plan.mjs):
    the logo as the icon (and the banner when the server's boosts allow it),
    Community on (announcement, forum and stage channels need it), the roles
    in order and hoisted, every category and channel with its emoji name,
    the custom emojis and the bot's own picture. It can be run again any
    time: existing channels are renamed and moved by their key, nothing a
    person made is deleted (only the bot's own categories once left empty).
  */
  const LOOK_VERSION = 4;
  /* Bumped when the plan gets new channels or roles: the bot runs the setup by itself once after an update */
  const PLAN_VERSION = 3;
  const STAFF_KEYS = ROLES.filter((x) => x.staff).map((x) => x.key);
  const asset = (file) => readFileSync(join(APP_DIR, file));

  /*
    THE LOOK, as far as the server's boost level allows: level 1 the animated
    icon and the invite background, level 2 the banner. Applied again when
    the art changes (LOOK_VERSION) or the boost level does.
  */
  async function applyLook(g, notes = []) {
    const tier = g.premiumTier ?? 0;
    if (state.lookVersion === LOOK_VERSION && state.lookTier === tier) return notes;
    const why = "OldGrowtopia: server look";
    let icon = false;
    if (tier >= 1) icon = await g.setIcon(asset(ASSETS.iconAnimated), why).then(() => true).catch((e) => { notes.push(`animated icon: ${e?.message ?? e}`); return false; });
    if (!icon) await g.setIcon(asset(ASSETS.icon), why).catch((e) => notes.push(`icon: ${e?.message ?? e}`));
    if (tier >= 1) await g.setSplash(asset(ASSETS.splash), why).catch((e) => notes.push(`invite background: ${e?.message ?? e}`));
    else notes.push("invite background: needs Server Boost level 1");
    if (tier >= 2) await g.setBanner(asset(ASSETS.banner), why).catch((e) => notes.push(`banner: ${e?.message ?? e}`));
    else notes.push("banner: needs Server Boost level 2");
    await applyAvatar(notes);
    await setBitrates(g);
    state.lookVersion = LOOK_VERSION;
    state.lookTier = tier;
    save();
    log(`look applied (boost level ${tier})`);
    return notes;
  }

  /** The bot's own picture: Discord allows only a few changes an hour, so it is tried again every ten minutes until it takes. */
  async function applyAvatar(notes = []) {
    if (state.avatarVersion === LOOK_VERSION) return;
    await client.user.setAvatar(asset(ASSETS.avatar))
      .then(() => { state.avatarVersion = LOOK_VERSION; save(); log("bot picture updated"); })
      .catch((e) => notes.push(`bot picture (tried again in 10 minutes): ${e?.message ?? e}`));
  }

  /** Voice channels at the best sound the boost level allows (level 1: 128 kbps). */
  async function setBitrates(g) {
    const max = g.maximumBitrate ?? 96000;
    for (const ch of g.channels.cache.values())
      if (ch.type === ChannelType.GuildVoice && ch.bitrate !== max && !CATEGORIES.some((c) => c.channels.some((x) => x.kind === "stat" && state.channels[x.key] === ch.id)))
        await ch.setBitrate(max, "OldGrowtopia: the boost level's sound").catch(() => undefined);
  }

  async function setup() {
    const g = await guild();
    await g.roles.fetch();
    await g.channels.fetch();
    const r = { roles: 0, channels: 0, moved: 0, emojis: 0, notes: [] };
    const note = (what, err) => { r.notes.push(`${what}: ${err?.message ?? err}`); log("setup", what, err?.message ?? err); };

    /* The look: icon, invite background, banner, the bot's picture */
    await applyLook(g, r.notes);

    /* Roles of earlier versions: the site has no separate Admin rank (its ADMIN is the game's Moderator) */
    for (const key of RETIRED_ROLE_KEYS) {
      const old = state.roles[key] && g.roles.cache.get(state.roles[key]);
      if (old) await old.delete("OldGrowtopia /setup: the rank is Moderator now").catch((e) => note(`old role ${old.name}`, e));
      delete state.roles[key];
    }

    /* Roles, in the plan's order right under the bot's own role */
    for (const role of ROLES) {
      let made = (state.roles[role.key] && g.roles.cache.get(state.roles[role.key])) || g.roles.cache.find((x) => x.name === role.name);
      if (!made) {
        made = await g.roles.create({ name: role.name, colors: { primaryColor: role.color }, hoist: role.hoist, permissions: bits(role.permissions), mentionable: false, reason: "OldGrowtopia /setup" }).catch((e) => note(`role ${role.name}`, e));
        if (!made) continue;
        r.roles++;
      } else if (made.name !== role.name || made.color !== role.color || made.hoist !== role.hoist) {
        await made.edit({ name: role.name, colors: { primaryColor: role.color }, hoist: role.hoist, reason: "OldGrowtopia /setup" }).catch((e) => note(`role ${role.name}`, e));
      }
      /* The Member role's rights follow the plan (what signing the rules unlocks) */
      if (role.syncPermissions && made.permissions.bitfield !== bits(role.permissions))
        await made.setPermissions(bits(role.permissions), "OldGrowtopia /setup: what signing the rules unlocks").catch((e) => note(`role ${role.name} permissions`, e));
      state.roles[role.key] = made.id;
    }
    save();
    try {
      const top = g.members.me.roles.highest.position;
      await g.roles.setPositions(ROLES.map((role, i) => ({ role: state.roles[role.key], position: Math.max(1, top - 1 - i) })).filter((x) => x.role));
    } catch (e) {
      note("role order", e);
    }

    /* The bot speaks for the OldGrowtopia system account: it wears the Founder role */
    if (state.roles.founder && !g.members.me.roles.cache.has(state.roles.founder))
      await g.members.me.roles.add(state.roles.founder, "OldGrowtopia /setup: the system account").catch((e) => note("bot Founder role", e));

    const ids = { everyone: g.roles.everyone.id, roles: state.roles };
    const toDiscord = (list) => list.map((o) => ({ id: o.id, allow: bits(o.allow), deny: bits(o.deny) }));
    const find = (id) => (id && g.channels.cache.get(id)) || null;

    /* Categories first */
    for (const cat of CATEGORIES) {
      let category = find(state.channels[`cat_${cat.key}`]) ||
        g.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === cat.name.toLowerCase());
      if (!category) {
        category = await g.channels.create({ name: cat.name, type: ChannelType.GuildCategory, permissionOverwrites: toDiscord(categoryOverwrites(cat, ids)), reason: "OldGrowtopia /setup" }).catch((e) => note(`category ${cat.name}`, e));
        if (!category) continue;
        r.channels++;
      } else if (category.name !== cat.name) {
        await category.setName(cat.name).catch((e) => note(`category ${cat.name}`, e));
      }
      state.channels[`cat_${cat.key}`] = category.id;
    }
    save();

    /* Community: the rules and a staff channel must exist first */
    const place = async (ch, cat, type) => {
      const parent = state.channels[`cat_${cat.key}`];
      let made = find(state.channels[ch.key]) || g.channels.cache.find((c) => c.name === ch.name && c.type !== ChannelType.GuildCategory);
      /* A stats channel's name is its live number (statsRound): never set back to the plan's */
      const name = ch.kind === "stat" && made ? made.name : ch.name;
      const opts = { name, parent, permissionOverwrites: toDiscord(overwritesFor(ch.kind, ids)) };
      if (ch.topic && type !== ChannelType.GuildVoice && type !== ChannelType.GuildStageVoice) opts.topic = ch.topic;
      if (made && made.type !== type) {
        /* text <-> announcement converts in place; anything else gets a new channel */
        const convertible = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
        if (convertible.includes(made.type) && convertible.includes(type)) await made.setType(type).catch((e) => note(`type ${ch.name}`, e));
        else made = null;
      }
      if (!made) {
        made = await g.channels.create({ ...opts, type, reason: "OldGrowtopia /setup" }).catch((e) => note(`channel ${ch.name}`, e));
        if (!made) return null;
        r.channels++;
      } else if (made.name !== name || made.parentId !== parent || (opts.topic && made.topic !== opts.topic)) {
        await made.edit({ ...opts, reason: "OldGrowtopia /setup" }).catch((e) => note(`channel ${ch.name}`, e));
        r.moved++;
      }
      state.channels[ch.key] = made.id;
      return made;
    };
    const infoCat = CATEGORIES.find((c) => c.key === "info"), staffCat = CATEGORIES.find((c) => c.key === "staff");
    const rules = await place(infoCat.channels.find((c) => c.key === "rules"), infoCat, ChannelType.GuildText);
    const updates = await place(staffCat.channels.find((c) => c.key === "staff_chat"), staffCat, ChannelType.GuildText);
    let community = g.features.includes("COMMUNITY");
    if (!community && rules && updates) {
      await g.edit({
        features: [...g.features, "COMMUNITY"],
        verificationLevel: GuildVerificationLevel.Low,
        explicitContentFilter: GuildExplicitContentFilter.AllMembers,
        defaultMessageNotifications: GuildDefaultMessageNotifications.OnlyMentions,
        rulesChannel: rules.id,
        publicUpdatesChannel: updates.id,
        reason: "OldGrowtopia /setup: announcement, forum and stage channels",
      }).then(() => { community = true; }).catch((e) => note("Community", e));
    }
    if (community) await g.edit({ description: ASSETS.description }).catch(() => undefined);

    /*
      Security, as high as Discord allows a bot to set it:
        - verification High: a new member waits 10 minutes before talking (raids)
        - explicit media scanned for everyone, notifications only for mentions
        - 2FA required for moderation actions (needs the owner's own 2FA)
        - @everyone keeps only what a player needs: no @everyone pings, no
          nickname changes (the GrowID is the nickname), no external apps
        - AutoMod: invite and scam links, slurs and NSFW words, mention raids
          and spam are blocked and reported to #mod-log; staff are exempt
    */
    await g.edit({
      verificationLevel: GuildVerificationLevel.High,
      explicitContentFilter: GuildExplicitContentFilter.AllMembers,
      defaultMessageNotifications: GuildDefaultMessageNotifications.OnlyMentions,
      reason: "OldGrowtopia /setup: security",
    }).catch((e) => note("verification level", e));
    if (g.mfaLevel !== GuildMFALevel.Elevated)
      await g.setMFALevel(GuildMFALevel.Elevated, "OldGrowtopia /setup: 2FA for moderators").catch(() => r.notes.push("2FA requirement: turn on 2FA on your own Discord account first, then Server Settings > Safety Setup > 2FA requirement"));
    /* Everyone who was here before the rules had to be signed keeps talking: they get the Member role first */
    await grandfather(g, note);
    await g.roles.everyone.setPermissions(bits(EVERYONE_PERMISSIONS), "OldGrowtopia /setup: newcomers read until they sign the rules").catch((e) => note("@everyone permissions", e));

    /* Every channel, in the plan's order */
    const typeOf = (ch) => {
      if (ch.type === "voice") return ChannelType.GuildVoice;
      if (ch.type === "stage") return community ? ChannelType.GuildStageVoice : ChannelType.GuildVoice;
      if (ch.type === "forum") return community ? ChannelType.GuildForum : ChannelType.GuildText;
      if (ch.type === "announcement") return community ? ChannelType.GuildAnnouncement : ChannelType.GuildText;
      return ChannelType.GuildText;
    };
    for (const cat of CATEGORIES) for (const ch of cat.channels) await place(ch, cat, typeOf(ch));
    save();

    /*
      Order: categories, then the channels inside each. One channel at a time
      (PATCH /channels/:id): Discord's bulk position call answers 500 on this
      server, while the single edit works.
    */
    const position = (id, pos) => client.rest.patch(Routes.channel(id), { body: { position: pos }, reason: "OldGrowtopia /setup: order" });
    let orderFailed = 0;
    for (const [i, c] of CATEGORIES.entries()) {
      const id = state.channels[`cat_${c.key}`];
      if (id && find(id)?.position !== i) await position(id, i).catch(() => orderFailed++);
    }
    for (const cat of CATEGORIES)
      for (const [i, c] of cat.channels.entries()) {
        const id = state.channels[c.key];
        if (id) await position(id, i).catch(() => orderFailed++);
      }
    if (orderFailed) r.notes.push(`channel order: ${orderFailed} channel(s) could not be moved - drag them by hand`);

    /* The first version's categories the bot made (INFO, COMMUNITY, GAME...) go once they are empty */
    await g.channels.fetch();
    const planned = new Set(CATEGORIES.map((c) => `cat_${c.key}`));
    for (const [key, id] of Object.entries(state.channels)) {
      if (!key.startsWith("cat_") || planned.has(key)) continue;
      const old = find(id);
      if (old && !g.channels.cache.some((c) => c.parentId === id)) await old.delete("OldGrowtopia /setup: empty old category").catch((e) => note(`old category ${old.name}`, e));
      delete state.channels[key];
    }
    save();

    /* AutoMod (matched by name: made once, updated afterwards) */
    try {
      const rules = await g.autoModerationRules.fetch();
      const exempt = STAFF_KEYS.map((k) => state.roles[k]).filter(Boolean);
      const alert = state.channels.mod_log;
      for (const a of AUTOMOD) {
        const actions = [{ type: AutoModerationActionType.BlockMessage, metadata: a.blockMessage ? { customMessage: a.blockMessage } : {} }];
        if (alert) actions.push({ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: alert } });
        if (a.timeoutSeconds) actions.push({ type: AutoModerationActionType.Timeout, metadata: { durationSeconds: a.timeoutSeconds } });
        const triggerType = { keyword: AutoModerationRuleTriggerType.Keyword, preset: AutoModerationRuleTriggerType.KeywordPreset, mentions: AutoModerationRuleTriggerType.MentionSpam, spam: AutoModerationRuleTriggerType.Spam }[a.trigger];
        const triggerMetadata = a.trigger === "keyword" ? { keywordFilter: a.keywords ?? [], regexPatterns: a.regex ?? [], allowList: a.allow ?? [] }
          : a.trigger === "preset" ? { presets: [AutoModerationRuleKeywordPresetType.Profanity, AutoModerationRuleKeywordPresetType.SexualContent, AutoModerationRuleKeywordPresetType.Slurs] }
          : a.trigger === "mentions" ? { mentionTotalLimit: a.limit, mentionRaidProtectionEnabled: true }
          : undefined;
        const data = { name: a.name, eventType: AutoModerationRuleEventType.MessageSend, triggerType, triggerMetadata, actions, enabled: true, exemptRoles: exempt, reason: "OldGrowtopia /setup: AutoMod" };
        const existing = rules.find((x) => x.name === a.name) ?? (a.trigger !== "keyword" ? rules.find((x) => x.triggerType === triggerType) : null);
        /* An existing rule that can't be edited (Discord's own mention-spam rule answers 404) is replaced by ours */
        const make = () => g.autoModerationRules.create(data).catch((e) => note(`AutoMod ${a.name}`, e));
        if (existing) await existing.edit({ name: a.name, triggerMetadata, actions, enabled: true, exemptRoles: exempt }).catch(async () => {
          if (existing.name !== a.name) await existing.delete("OldGrowtopia /setup: replaced by the OldGrowtopia rule").catch(() => undefined);
          await make();
        });
        else await make();
      }
    } catch (e) {
      note("AutoMod", e);
    }

    /* Custom emojis */
    await g.emojis.fetch().catch(() => undefined);
    state.emojis ??= {};
    for (const e of EMOJIS) {
      let made = g.emojis.cache.find((x) => x.name === e.name);
      if (!made) {
        made = await g.emojis.create({ attachment: asset(e.file), name: e.name, reason: "OldGrowtopia /setup" }).catch((err) => note(`emoji ${e.name}`, err));
        if (made) r.emojis++;
      }
      if (made) state.emojis[e.name] = made.id;
    }
    save();

    /* Stickers (Server Boost level 1: 15 slots) */
    await g.stickers.fetch().catch(() => undefined);
    r.stickers = 0;
    for (const st of STICKERS) {
      if (g.stickers.cache.some((x) => x.name === st.name)) continue;
      const made = await g.stickers.create({ file: asset(st.file), name: st.name, tags: st.tags, description: st.description, reason: "OldGrowtopia /setup" }).catch((err) => note(`sticker ${st.name}`, err));
      if (made) r.stickers++;
    }

    /* The rules with the ✅ button (edited when they change; a new layout posts them again) */
    if (rules) await postRules(rules, note);
    await syncIntros(note);
    await statsRound(true);
    state.planVersion = PLAN_VERSION;
    save();
    return r;
  }

  /*
    THE RULES MESSAGE: the picture, the English rules, the Turkish ones and
    the buttons - ✅ accept (the Member role), the website and the guide.
  */
  const RULES_LAYOUT = 2;
  const rulesButtons = () => [{
    type: ComponentType.ActionRow,
    components: [
      { type: ComponentType.Button, style: ButtonStyle.Success, custom_id: "rules:accept", label: "I accept the rules / Kabul ediyorum", emoji: { name: "✅" } },
      { type: ComponentType.Button, style: ButtonStyle.Link, url: PUBLIC_SITE_URL, label: "Website", emoji: { name: "🌐" } },
      ...(state.channels.how_to_connect ? [{ type: ComponentType.Button, style: ButtonStyle.Link, url: `https://discord.com/channels/${GUILD_ID}/${state.channels.how_to_connect}`, label: "How to connect", emoji: { name: "🔌" } }] : []),
    ],
  }];
  const rulesMessage = () => ({
    embeds: [{ color: 0x6fbf3f, image: { url: siteImage(ASSETS.rules) } }, rulesEmbed(RULES, link), rulesEmbed(RULES_TR, link)],
    components: rulesButtons(),
    allowedMentions: { parse: [] },
  });
  async function postRules(rules, note) {
    let posted = false;
    if (state.rulesMessageId && state.rulesLayout === RULES_LAYOUT)
      posted = !!(await rules.messages.fetch(state.rulesMessageId).then((m) => m.edit(rulesMessage())).catch(() => null));
    if (!posted) {
      if (state.rulesMessageId) await rules.messages.delete(state.rulesMessageId).catch(() => undefined);
      state.rulesMessageId = (await rules.send(rulesMessage()).catch((e) => note("rules message", e)))?.id ?? null;
      state.rulesLayout = RULES_LAYOUT;
    }
    save();
  }

  /** Members who were here before the rules had to be signed get the Member role once (never newcomers). */
  async function grandfather(g, note = () => undefined) {
    const role = state.roles.member;
    if (!role || state.grandfathered) return;
    const members = await g.members.fetch().catch((e) => { note("members", e); return null; });
    if (!members) return;
    let n = 0;
    for (const m of members.values()) {
      if (m.user.bot || m.roles.cache.has(role)) continue;
      await m.roles.add(role, "OldGrowtopia: was here before the rules had to be signed").then(() => n++).catch(() => undefined);
    }
    state.grandfathered = Date.now();
    save();
    log(`grandfathered ${n} member(s) into the Member role`);
  }

  /** The ✅ button: the Member role, and the signature (who, when, which rules) in state.signed and #mod-log. */
  async function acceptRules(i) {
    const tr = String(i.locale ?? "").startsWith("tr");
    const role = state.roles.member;
    if (!role) return i.reply({ content: tr ? "Kurallar henüz hazır değil, biraz sonra tekrar dene." : "The rules are not ready yet - try again in a moment.", ...ephemeral });
    state.signed ??= {};
    const m = i.member?.roles?.cache ? i.member : await (await guild()).members.fetch(i.user.id).catch(() => null);
    const had = m?.roles.cache.has(role);
    const signed = state.signed[i.user.id];
    if (had && signed?.v === RULES_VERSION)
      return i.reply({ content: tr ? `✅ Kuralları zaten <t:${Math.floor(signed.at / 1000)}:f> tarihinde kabul ettin.` : `✅ You already accepted the rules on <t:${Math.floor(signed.at / 1000)}:f>.`, ...ephemeral });
    if (!had) {
      const ok = await m?.roles.add(role, `OldGrowtopia: signed the rules (v${RULES_VERSION})`).then(() => true).catch(() => false);
      if (!ok) return i.reply({ content: tr ? "Rolünü veremedim - lütfen bir yetkiliye yaz." : "I could not give you the role - please tell a staff member.", ...ephemeral });
    }
    state.signed[i.user.id] = { at: Date.now(), v: RULES_VERSION };
    save();
    await modLog({ action: `signed the rules (v${RULES_VERSION})`, growId: i.user.username, discordId: i.user.id });
    return i.reply({
      content: tr
        ? `✅ **Teşekkürler, kuralları kabul ettin!** Artık yazabilir ve sesli kanallara girebilirsin.
• Oyunu kur: ${link("<#how_to_connect>")}
• Sitede GrowID oluştur ve burada \`/link\` ile bağla: ${PUBLIC_SITE_URL}
İyi eğlenceler! 🌱`
        : `✅ **Thanks, you accepted the rules!** You can chat and join voice now.
• Set up the game: ${link("<#how_to_connect>")}
• Make a GrowID on the website and link it here with \`/link\`: ${PUBLIC_SITE_URL}
Have fun! 🌱`,
      ...ephemeral,
    });
  }

  /*
   * The intros: every message is a pair, the English card and the Turkish one
   * right under it; edited in place when the text changes. A pair with a video
   * is two messages (English card + video, Turkish card + video). Also run at
   * start, so a new guide reaches the channels without a /setup; a renamed
   * channel follows the plan, and a new layout (INTRO_VERSIONS) replaces the
   * bot's old cards there.
   */
  async function syncIntros(note = (what, e) => log(`${what}:`, e?.message ?? e)) {
    const link = (txt) => linkChannels(txt, state.channels);
    state.intros ??= {};
    state.introVersions ??= {};
    for (const cat of CATEGORIES) for (const ch of cat.channels) {
      const pairs = INTROS[ch.key];
      if (!pairs) continue;
      const target = await channel(ch.key);
      if (!target?.send) continue;
      const topic = ch.topic && "topic" in target ? { topic: ch.topic } : {};
      if (target.name !== ch.name || (topic.topic && target.topic !== topic.topic))
        await target.edit({ name: ch.name, ...topic, reason: "OldGrowtopia: channel plan" }).catch((e) => note(`rename ${ch.name}`, e));
      const version = INTRO_VERSIONS[ch.key] ?? 1;
      let ids = [].concat(state.intros[ch.key] ?? []);
      if ((state.introVersions[ch.key] ?? 1) !== version) {
        for (const id of ids.flat()) if (id) await target.messages.delete(id).catch(() => undefined);
        ids = [];
      }
      for (let k = 0; k < pairs.length; k++) {
        const pair = pairs[k];
        const card = (lang) => ({ color: 0x5ab25a, title: pair[lang].title, description: link(pair[lang].text) });
        if (pair.video) {
          const got = Array.isArray(ids[k]) ? ids[k] : [];
          for (const [j, lang] of ["en", "tr"].entries()) {
            const edited = got[j] && (await target.messages.fetch(got[j]).then((m) => m.edit({ embeds: [card(lang)] })).catch(() => null));
            if (edited) continue;
            const file = join(VIDEO_DIR, pair.video[lang]);
            const files = existsSync(file) ? [{ attachment: file, name: `OldGrowtopia-${pair.video[lang]}` }] : [];
            if (!files.length) note(`intro video ${pair.video[lang]}`, "missing");
            const msg = await target.send({ embeds: [card(lang)], files, allowedMentions: { parse: [] } }).catch((e) => note(`intro ${ch.name}`, e));
            if (msg) got[j] = msg.id;
          }
          ids[k] = got;
          continue;
        }
        const embeds = ["en", "tr"].map(card);
        const id = typeof ids[k] === "string" ? ids[k] : null;
        const edited = id && (await target.messages.fetch(id).then((m) => m.edit({ embeds })).catch(() => null));
        if (!edited) {
          const msg = await target.send({ embeds, allowedMentions: { parse: [] } }).catch((e) => note(`intro ${ch.name}`, e));
          if (msg) ids[k] = msg.id;
        }
      }
      state.intros[ch.key] = ids;
      state.introVersions[ch.key] = version;
    }
    save();
  }

  /* ---------------- the minute: status, news, events ---------------- */

  let statusBusy = false, lastStatus = null, presenceTurn = 0;
  async function statusRound() {
    if (statusBusy) return;
    statusBusy = true;
    try {
      const status = await api.status();
      lastStatus = status;
      /* The presence turns: players online, the event running now, the help command */
      const ev = status.events?.[0]?.name;
      const lines = status.serverUp ? [`${status.online} online | oldgrowtopia.com`, ...(ev ? [`🎉 ${plain(ev)}`] : []), "/help | oldgrowtopia.com"] : ["maintenance | oldgrowtopia.com"];
      presenceTurn = (presenceTurn + 1) % lines.length;
      client.user.setPresence({ activities: [{ name: lines[presenceTurn], type: ActivityType.Watching }] });
      const statusCh = await channel("server_status");
      if (statusCh) {
        const embeds = statusEmbeds(status);
        let edited = false;
        if (state.statusMessageId) {
          try {
            const msg = await statusCh.messages.fetch(state.statusMessageId);
            await msg.edit({ embeds });
            edited = true;
          } catch {
            edited = false; // @note deleted by someone: post a new one
          }
        }
        if (!edited) {
          const msg = await statusCh.send({ embeds, allowedMentions: { parse: [] } });
          state.statusMessageId = msg.id;
        }
      }
      const news = newsToPost(state, status.news);
      if (news) {
        const ch = await channel("announcements");
        if (ch) {
          const msg = await ch.send({ embeds: newsEmbeds(news, PUBLIC_SITE_URL), allowedMentions: { parse: [] } });
          if (ch.type === ChannelType.GuildAnnouncement) await msg.crosspost().catch(() => undefined); // @note followers' servers get it too
          state.lastNewsId = news.id;
        }
      }
      const events = eventChanges(state, status.events);
      const evCh = (events.started.length || events.ended.length) ? await channel("events") : null;
      if (evCh) {
        for (const e of events.started) await evCh.send({ embeds: eventStartEmbeds(e), allowedMentions: { parse: [] } });
        for (const k of events.ended) await evCh.send({ content: eventEndText(k, state.eventNames), allowedMentions: { parse: [] } });
      }
      for (const e of status.events ?? []) state.eventNames[e.key] = e.name;
      state.lastEvents = events.keys;
      save();
    } catch (err) {
      log("status round:", err?.message ?? err);
    } finally {
      statusBusy = false;
    }
  }

  /* ---------------- every 30 seconds: roles, nicknames, timeouts, bans ---------------- */

  const roleKeyById = () => Object.fromEntries(Object.entries(state.roles).map(([k, id]) => [id, k]));

  async function syncMember(g, m, linked, now = Date.now()) {
    const byId = roleKeyById();
    /* Roles */
    const current = m.roles.cache.map((r) => byId[r.id]).filter(Boolean);
    const { add, remove } = linked ? roleDiff(current, desiredRoleKeys(linked, now)) : unlinkedDiff(current);
    const addIds = add.map((k) => state.roles[k]).filter(Boolean);
    const removeIds = remove.map((k) => state.roles[k]).filter(Boolean);
    if (addIds.length) await m.roles.add(addIds, "OldGrowtopia: game account").catch((e) => log("roles add", m.id, e?.message));
    if (removeIds.length) await m.roles.remove(removeIds, "OldGrowtopia: game account").catch((e) => log("roles remove", m.id, e?.message));
    if (add.length || remove.length) await modLog({ action: `roles +${add.join(",") || "-"} -${remove.join(",") || "-"}`, growId: linked?.growId ?? "unlinked", discordId: m.id });
    if (!linked) return;
    /* Nickname: the GrowID (the owner's can't be changed) */
    if (m.id !== g.ownerId && m.manageable && m.nickname !== linked.growId)
      await m.setNickname(linked.growId, "OldGrowtopia: GrowID").catch((e) => log("nickname", m.id, e?.message));
    /* Timeout: the game mute */
    const t = timeoutAction(linked, m.communicationDisabledUntilTimestamp ?? null, !!state.timeouts[m.id], now);
    if (t?.do === "set" && m.moderatable) {
      await m.timeout(Math.max(1000, t.until - now), "OldGrowtopia: muted in the game").then(async () => {
        const fresh = !state.timeouts[m.id];
        state.timeouts[m.id] = true;
        if (fresh) await modLog({ action: "timeout", growId: linked.growId, discordId: m.id, until: t.until, reason: "muted in the game" });
      }).catch((e) => log("timeout", m.id, e?.message));
    } else if (t?.do === "clear" && m.moderatable) {
      await m.timeout(null, "OldGrowtopia: mute over").then(() => modLog({ action: "timeout lifted", growId: linked.growId, discordId: m.id })).catch((e) => log("untimeout", m.id, e?.message));
      delete state.timeouts[m.id];
    } else if (!t && !linked.muted && state.timeouts[m.id] && !(m.communicationDisabledUntilTimestamp > now)) {
      delete state.timeouts[m.id];
    }
  }

  let syncBusy = false;
  async function syncRound() {
    if (syncBusy) return;
    syncBusy = true;
    try {
      const g = await guild();
      const { members } = await api.members();
      const linked = new Map((members ?? []).map((x) => [x.discordId, x]));
      const now = Date.now();
      const guildMembers = await g.members.fetch();
      const bans = await g.bans.fetch().catch(() => null);

      /* Everyone with one of our roles or a link */
      for (const m of guildMembers.values()) {
        if (m.user.bot) continue;
        const link = linked.get(m.id) ?? null;
        const hasManaged = m.roles.cache.some((r) => Object.values(state.roles).includes(r.id));
        if (link || hasManaged) await syncMember(g, m, link, now);
      }

      /* Bans: a game ban becomes a Discord ban; only the bot's own bans are lifted */
      for (const link of linked.values()) {
        const bannedHere = !!bans?.has(link.discordId);
        const step = banAction(link, bannedHere, !!state.bans[link.discordId], now);
        if (step === "ban") {
          await g.members.ban(link.discordId, { reason: `OldGrowtopia: banned in the game (${link.growId})` }).then(async () => {
            state.bans[link.discordId] = link.growId;
            await modLog({ action: "ban", growId: link.growId, discordId: link.discordId, reason: "banned in the game", until: link.bannedUntil ? new Date(link.bannedUntil).getTime() : null });
          }).catch((e) => log("ban", link.discordId, e?.message));
        } else if (step === "unban") {
          await g.bans.remove(link.discordId, "OldGrowtopia: game ban over").then(async () => {
            delete state.bans[link.discordId];
            await modLog({ action: "unban", growId: link.growId, discordId: link.discordId, reason: "game ban over" });
          }).catch((e) => log("unban", link.discordId, e?.message));
        } else if (!isBanned(link, now) && state.bans[link.discordId] && !bannedHere) {
          delete state.bans[link.discordId]; // @note lifted by hand in Discord
        }
      }
      save();
    } catch (err) {
      log("sync round:", err?.message ?? err);
    } finally {
      syncBusy = false;
    }
  }

  /*
    THE 📊 SERVER STATS CHANNELS: locked voice channels named after live
    numbers. Discord lets a channel be renamed twice in ten minutes, so this
    runs every ten minutes and only renames what changed.
  */
  async function statsRound(force = false) {
    await applyAvatar().catch(() => undefined);
    try {
      const g = await guild();
      const humans = g.memberCount - (g.members.cache.filter((m) => m.user.bot).size || 0);
      const inGame = lastStatus?.serverUp ? lastStatus.online : (lastStatus ? 0 : null);
      const names = {
        stat_members: `👥 Members: ${humans.toLocaleString("en-US")}`,
        stat_ingame: inGame === null ? null : `🟢 In game: ${inGame}`,
        stat_boosts: `🚀 Boosts: ${g.premiumSubscriptionCount ?? 0} · Level ${g.premiumTier ?? 0}`,
      };
      for (const [key, name] of Object.entries(names)) {
        if (!name) continue;
        const ch = await channel(key);
        if (ch && (force || ch.name !== name)) await ch.setName(name, "OldGrowtopia: server stats").catch(() => undefined);
      }
    } catch (err) {
      log("stats round:", err?.message ?? err);
    }
  }

  /* ---------------- members: welcome, goodbye, boosts ---------------- */

  client.on("guildMemberAdd", async (m) => {
    if (m.guild.id !== GUILD_ID || m.user.bot) return;
    try {
      const ch = await channel("welcome");
      if (ch) await ch.send({
        content: `<@${m.id}>`,
        embeds: [welcomeEmbed({ name: m.displayName ?? m.user.username, avatarUrl: m.user.displayAvatarURL({ size: 256 }), count: m.guild.memberCount, siteUrl: PUBLIC_SITE_URL, image: siteImage(ASSETS.welcome) }, link)],
        allowedMentions: { users: [m.id] },
      });
      /* Someone who signed the current rules before, left and came back keeps the signature */
      if (state.signed?.[m.id]?.v === RULES_VERSION && state.roles.member) await m.roles.add(state.roles.member, "OldGrowtopia: signed the rules before").catch(() => undefined);
    } catch (err) {
      log("welcome:", err?.message ?? err);
    }
  });

  client.on("guildMemberRemove", async (m) => {
    if (m.guild.id !== GUILD_ID || m.user?.bot) return;
    try {
      const ch = await channel("welcome");
      if (ch) await ch.send({
        embeds: [goodbyeEmbed({ name: m.user?.username ?? "Someone", avatarUrl: m.user?.displayAvatarURL?.({ size: 128 }), count: m.guild.memberCount, image: siteImage(ASSETS.goodbye), joinedAt: m.joinedTimestamp ?? null })],
        allowedMentions: { parse: [] },
      });
    } catch (err) {
      log("goodbye:", err?.message ?? err);
    }
  });

  /* A new boost: thanks in #general-chat (or #welcome) */
  async function thankBooster(m) {
    try {
      const ch = (await channel("general_chat")) ?? (await channel("welcome"));
      const g = m.guild;
      if (ch) await ch.send({ content: `<@${m.id}>`, embeds: [boostEmbed({ id: m.id, name: m.user.username, boosts: g.premiumSubscriptionCount ?? 1, tier: g.premiumTier ?? 0 })], allowedMentions: { users: [m.id] } });
      await modLog({ action: "boosted the server", growId: m.user.username, discordId: m.id });
    } catch (err) {
      log("boost:", err?.message ?? err);
    }
  }

  /* A new boost level: the animated icon, invite background, banner and voice quality follow */
  client.on("guildUpdate", async (before, after) => {
    if (after.id !== GUILD_ID) return;
    if ((before?.premiumTier ?? 0) !== (after.premiumTier ?? 0)) {
      const notes = await applyLook(after).catch((e) => [String(e?.message ?? e)]);
      await modLog({ action: `boost level ${before?.premiumTier ?? 0} -> ${after.premiumTier}: look updated`, growId: "-", reason: notes.filter((n) => !/needs Server Boost/.test(n)).join("; ") });
      statsRound(true);
    }
  });

  /* ---------------- voice moderation ---------------- */

  const voiceMod = createVoiceModerator({ client, guildId: GUILD_ID, state, save, log, modLog: modSend, staffRoleIds, ChannelType, PermissionFlagsBits });
  client.on("voiceStateUpdate", (before, after) => {
    if ((after.guild ?? before.guild)?.id !== GUILD_ID) return;
    if (after.id === client.user.id || before.id === client.user.id) return;
    if (before.channelId !== after.channelId) voiceMod.rebalanceSoon();
  });

  /* ---------------- commands ---------------- */

  /* Three seconds between one member's commands: nobody floods the site's API through the bot */
  const lastCommand = new Map();
  async function onCommand(i) {
    const t = text(i.locale);
    const now = Date.now();
    if (now - (lastCommand.get(i.user.id) ?? 0) < 3000) return i.reply({ content: t.slow_down, ...ephemeral }).catch(() => undefined);
    lastCommand.set(i.user.id, now);
    if (lastCommand.size > 5000) lastCommand.clear();
    const name = i.commandName;
    const staff = STAFF_COMMANDS.includes(name);
    const quiet = staff || name === "link" || name === "unlink" || name === "setup" || name === "voicemod" || name === "rules" || name === "help";
    await i.deferReply(quiet ? ephemeral : {});
    try {
      if (name === "setup") {
        const g = await guild();
        if (i.user.id !== g.ownerId) return i.editReply(t.setup_owner); // @note the owner only: /setup rewrites roles, channels and the server's security
        const r = await setup();
        return i.editReply(t.setup_done(r));
      }
      if (name === "link") {
        const r = await api.link(i.options.getString("code", true).trim().toUpperCase(), i.user.id, i.user.username);
        if (!r.ok) return i.editReply(t[r.error] ?? t.invalid_code);
        await i.editReply(t.linked(r.growId));
        const g = await guild();
        const m = await g.members.fetch(i.user.id).catch(() => null);
        const link = await api.member(i.user.id).catch(() => null);
        if (m && link?.linked) await syncMember(g, m, link);
        await modLog({ action: "linked", growId: r.growId, discordId: i.user.id });
        save();
        return;
      }
      if (name === "unlink") {
        const r = await api.unlink(i.user.id);
        if (!r.ok) return i.editReply(t.not_linked);
        const g = await guild();
        const m = await g.members.fetch(i.user.id).catch(() => null);
        if (m) {
          await syncMember(g, m, null);
          if (m.id !== g.ownerId && m.manageable) await m.setNickname(null).catch(() => {});
        }
        await modLog({ action: "unlinked", growId: "-", discordId: i.user.id });
        return i.editReply(t.unlinked);
      }
      if (name === "profile") {
        let who = i.options.getString("growid");
        if (!who) {
          const me = await api.member(i.user.id);
          if (!me.linked) return i.editReply(t.not_linked);
          who = me.growId;
        }
        const p = await api.profile(who);
        return i.editReply(p.found ? { embeds: [profileEmbed(p)] } : t.not_found);
      }
      if (name === "world") {
        const w = await api.world(i.options.getString("name", true).trim().toUpperCase());
        return i.editReply(w.found ? { embeds: [worldEmbed(w)] } : t.not_found);
      }
      if (name === "price") {
        const q = i.options.getString("item", true);
        const r = await api.price(q);
        return i.editReply(r.items?.length ? { embeds: [priceEmbed(q, r.items)] } : t.not_found);
      }
      if (name === "online") {
        const r = await api.online();
        return i.editReply(r.count ? { embeds: [onlineEmbed(r)] } : t.no_players);
      }
      if (name === "status") {
        return i.editReply({ embeds: statusEmbeds(await api.status()) });
      }
      if (name === "events") {
        const st = await api.status();
        return i.editReply({ embeds: [eventsEmbed(st.events ?? [])].map((e) => ({ ...e, description: link(e.description) })) });
      }
      if (name === "help") {
        return i.editReply({ embeds: helpEmbeds(link) });
      }
      if (name === "rules") {
        const signed = state.signed?.[i.user.id];
        return i.editReply({ embeds: [rulesEmbed(RULES, link), rulesEmbed(RULES_TR, link)], components: rulesButtons(),
          content: signed ? `✅ <t:${Math.floor(signed.at / 1000)}:f>` : undefined });
      }
      if (name === "voicemod") {
        const g = await guild();
        const me = await g.members.fetch(i.user.id).catch(() => null);
        if (i.user.id !== g.ownerId && !me?.roles.cache.some((r) => staffRoleIds().includes(r.id))) return i.editReply(t.staff_only);
        const mode = i.options.getString("mode") ?? "status";
        if (mode === "on" || mode === "off") {
          state.voiceMod = mode === "on";
          save();
          if (mode === "off") await voiceMod.leave(); else voiceMod.rebalanceSoon();
          await modLog({ action: `voice moderation ${mode}`, growId: "-", by: `<@${i.user.id}>` });
        }
        const st = voiceMod.status();
        return i.editReply([
          `🎙️ Voice moderation: **${st.enabled ? "on" : "off"}**`,
          `Listening in: ${st.channelId ? `<#${st.channelId}>` : "-"} · queue ${st.queue}`,
          `Speech-to-text: ${st.loadError ? `voice libraries missing (${st.loadError})` : st.sttDown ? "⚠️ not answering" : "ok"} (${st.stt})`,
        ].join("\n"));
      }
      if (staff && name !== "voicemod") {
        const growId = i.options.getString("growid", true).trim();
        const minutes = name === "ban" || name === "mute" ? i.options.getInteger("minutes", true) : 0;
        const reason = i.options.getString("reason") ?? "";
        const r = await api.moderate({ actorDiscordId: i.user.id, action: name, growId, minutes, reason });
        await i.editReply(plain(r.message ?? (r.ok ? t.done : "")) || t.done);
        if (r.ok) await modLog({ action: name, growId, by: `<@${i.user.id}>`, reason, until: minutes > 0 ? Date.now() + minutes * 60_000 : null });
        if (r.ok) syncRound(); // @note the Discord side follows at once
        return;
      }
    } catch (err) {
      log(`/${name}:`, err?.message ?? err);
      return i.editReply(t.site_down).catch(() => {});
    }
  }

  /* ---------------- #support <-> the website's support tickets (src/lib/discord-support.ts) ---------------- */

  const postText = (m) => [m.content ?? "", ...m.attachments.map((a) => a.url)].filter(Boolean).join("\n").slice(0, 2000);
  if (withContent) {
    client.on("messageCreate", async (m) => {
      try {
        if (m.author?.bot || !m.channel?.isThread?.() || m.channel.parentId !== state.channels.support || !m.guildId) return;
        if (m.id === m.channel.id) {
          /* The post itself (a forum post's first message has the thread's id): a new ticket */
          const r = await api.supportOpen({ discordId: m.author.id, discordTag: m.author.username, threadId: m.channel.id, messageId: m.id, subject: m.channel.name, text: postText(m) || m.channel.name });
          if (r.ok) await m.channel.send({ embeds: ticketOpenedEmbeds(r.ticketId, r.linked, PUBLIC_SITE_URL), allowedMentions: { parse: [] } });
          else if (r.error === "too_many") await m.channel.send({ content: "🇬🇧 You already have 5 open tickets - please wait for an answer.\n🇹🇷 Zaten 5 açık talebin var - lütfen yanıt bekle.", allowedMentions: { parse: [] } });
          return;
        }
        const text = postText(m);
        if (text) await api.supportMessage({ discordId: m.author.id, threadId: m.channel.id, messageId: m.id, text });
      } catch (err) {
        log("support:", err?.message ?? err);
      }
    });
  }

  /* Deleted and edited messages go to #mod-log (not the bot's own, not #mod-log itself) */
  if (withContent) {
    const logged = (m) => m?.guildId === GUILD_ID && m.author && !m.author.bot && m.channelId !== state.channels.mod_log;
    client.on("messageDelete", (m) => {
      if (!logged(m)) return;
      modSend({ embeds: [messageLogEmbed({ kind: "delete", authorId: m.author.id, authorName: m.author.username, channelId: m.channelId, before: m.content, attachments: m.attachments?.map((a) => a.name) ?? [] })] });
    });
    client.on("messageUpdate", (before, after) => {
      if (!logged(after) || before?.partial || before?.content === after.content || !before?.content) return;
      modSend({ embeds: [messageLogEmbed({ kind: "edit", authorId: after.author.id, authorName: after.author.username, channelId: after.channelId, before: before.content, after: after.content })] });
    });
  }

  /*
    MODERATION MADE IN DISCORD ITSELF -> THE SITE AND THE GAME.

    A staff member who bans, unbans or times out a linked member with
    Discord's own menu: the same goes to the site and the game (the site checks
    their rank, as for /ban). The bot's own bans and timeouts (the game ->
    Discord sync) are skipped, so nothing goes round in circles. A ban or
    timeout that came from Discord is then looked after by the sync like the
    bot's own: lifted on Discord when it is lifted on the site or in the game.
  */
  async function executorOf(g, type, targetId) {
    const logs = await g.fetchAuditLogs({ type, limit: 6 }).catch(() => null);
    const entry = logs?.entries.find((e) => (e.target?.id ?? e.targetId) === targetId && Date.now() - e.createdTimestamp < 20_000);
    return entry ? { id: entry.executor?.id ?? entry.executorId, reason: entry.reason ?? "" } : null;
  }
  async function fromDiscord(action, targetId, minutes, auditType) {
    try {
      const g = await guild();
      await new Promise((r) => setTimeout(r, 1500)); // @note the audit log entry lands a moment after the event
      const who = await executorOf(g, auditType, targetId);
      if (!who?.id || who.id === client.user.id) return;
      const link = await api.member(targetId).catch(() => null);
      if (!link?.linked) return;
      const r = await api.moderate({ actorDiscordId: who.id, action, growId: link.growId, minutes, reason: `Discord: ${who.reason || "-"}`.slice(0, 200) })
        .catch((e) => ({ ok: false, message: e?.message ?? String(e) }));
      if (r.ok && action === "ban") state.bans[targetId] = true;
      if (r.ok && action === "unban") delete state.bans[targetId];
      if (r.ok && action === "mute") state.timeouts[targetId] = true;
      if (r.ok && action === "unmute") delete state.timeouts[targetId];
      save();
      await modLog({ action: `${action} in Discord ${r.ok ? "-> site + game" : "NOT synced"}`, growId: link.growId, discordId: targetId, by: `<@${who.id}>`, reason: r.ok ? who.reason : r.message });
    } catch (err) {
      log("discord moderation:", err?.message ?? err);
    }
  }
  client.on("guildBanAdd", (ban) => { if (ban.guild.id === GUILD_ID) fromDiscord("ban", ban.user.id, 0, AuditLogEvent.MemberBanAdd); });
  client.on("guildBanRemove", (ban) => { if (ban.guild.id === GUILD_ID) fromDiscord("unban", ban.user.id, 0, AuditLogEvent.MemberBanRemove); });
  client.on("guildMemberUpdate", (before, after) => {
    if (after.guild.id !== GUILD_ID) return;
    if (!before?.partial && !before?.premiumSinceTimestamp && after.premiumSinceTimestamp) thankBooster(after);
    const now = Date.now();
    const was = before?.communicationDisabledUntilTimestamp ?? 0, is = after.communicationDisabledUntilTimestamp ?? 0;
    if (is > now && is !== was) fromDiscord("mute", after.id, Math.max(1, Math.round((is - now) / 60_000)), AuditLogEvent.MemberUpdate);
    else if (was > now && !(is > now)) fromDiscord("unmute", after.id, 0, AuditLogEvent.MemberUpdate);
  });

  /* A #support post deleted on Discord: its website ticket goes too */
  client.on("threadDelete", async (thread) => {
    if (thread?.parentId !== state.channels.support) return;
    await api.supportDeleted(thread.id, "discord").catch((err) => log("support delete:", err?.message ?? err));
  });

  /* Every 15 s: staff replies written on the website go into their Discord post, pinging the member who opened it */
  let supportBusy = false;
  async function supportRound() {
    if (supportBusy) return;
    supportBusy = true;
    try {
      const { replies, deletions } = await api.supportOutbox();
      /* Tickets deleted on the website: their posts go */
      for (const threadId of deletions ?? []) {
        const thread = await client.channels.fetch(threadId).catch(() => null);
        if (thread?.parentId === state.channels.support) await thread.delete("OldGrowtopia: the ticket was deleted on the website").catch((e) => log("support thread delete", e?.message ?? e));
        await api.supportDeleted(threadId, "site").catch(() => undefined);
      }
      for (const r of replies ?? []) {
        const thread = await client.channels.fetch(r.threadId).catch(() => null);
        if (!thread?.send) {
          await api.supportDelivered(r.id, "00000").catch(() => undefined); // @note the post is gone: never retried
          continue;
        }
        if (thread.archived) await thread.setArchived(false, "OldGrowtopia: a staff reply").catch(() => undefined);
        const mention = r.discordUserId && /^\d{5,25}$/.test(r.discordUserId) ? r.discordUserId : null;
        const msg = await thread.send({ content: mention ? `<@${mention}>` : undefined, embeds: staffReplyEmbeds(r), allowedMentions: { users: mention ? [mention] : [], parse: [] } }).catch((e) => log("support reply", e?.message ?? e));
        if (msg) await api.supportDelivered(r.id, msg.id);
      }
      /* Staff kicks from the website: a linked member is kicked from the Discord server too (they can join again) */
      const { kicks } = await api.kicks().catch(() => ({ kicks: [] }));
      if (kicks?.length) {
        const g = await guild();
        for (const k of kicks) {
          const m = g ? await g.members.fetch(k.discordId).catch(() => null) : null;
          if (m?.kickable) {
            await m.kick(`OldGrowtopia: kicked by staff on the website (${k.growId})`).then(() =>
              modLog({ action: "kick", growId: k.growId, discordId: k.discordId, reason: k.reason || "kicked by staff on the website" }),
            ).catch((e) => log("kick", e?.message ?? e));
          }
          await api.kickDone(k.id).catch(() => undefined); // @note not on the server, or above the bot: nothing more to do
        }
      }
    } catch (err) {
      log("support round:", err?.message ?? err);
    } finally {
      supportBusy = false;
    }
  }

  client.on("interactionCreate", (i) => {
    if (i.guildId !== GUILD_ID) return;
    if (i.isButton() && i.customId === "rules:accept") return void acceptRules(i).catch((err) => log("rules:", err?.message ?? err));
    if (!i.isChatInputCommand()) return;
    onCommand(i).catch((err) => log("command:", err?.message ?? err));
  });

  /* discord.js 14.22+ (package.json pins ^14.27): clientReady; the old "ready" is deprecated */
  let started = false;
  const onReady = async () => {
    if (started) return;
    started = true;
    log(`logged in as ${client.user.tag}`);
    client.user.setPresence({ activities: [{ name: "oldgrowtopia.com", type: ActivityType.Playing }] });
    try {
      const rest = new REST({ version: "10" }).setToken(TOKEN);
      await rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), { body: COMMANDS });
      log(`${COMMANDS.length} commands registered`);
    } catch (err) {
      log("commands not registered:", err?.message ?? err);
    }
    /* A server set up by an earlier version gets the new channels and roles by itself (the owner ran /setup once already) */
    if (state.channels.rules && state.planVersion !== PLAN_VERSION) {
      log("plan changed: running the setup");
      await setup().then(async (r) => {
        log(`setup: ${r.roles} role(s), ${r.channels} channel(s), ${r.emojis} emoji(s), ${r.stickers ?? 0} sticker(s); notes: ${r.notes.join("; ") || "-"}`);
        await modLog({ action: `automatic setup after an update: ${r.roles} role(s), ${r.channels} channel(s), ${r.emojis} emoji(s), ${r.stickers ?? 0} sticker(s) made`, growId: "-", reason: r.notes.filter((n) => !/needs Server Boost/.test(n)).slice(0, 6).join("; ") });
      }).catch((e) => log("setup:", e?.message ?? e));
    } else if (Object.keys(state.intros ?? {}).length) {
      await syncIntros().catch((e) => log("intros:", e?.message ?? e)); // @note only after a /setup made the channels
      await applyLook(await guild()).catch((e) => log("look:", e?.message ?? e));
    }
    await statusRound();
    syncRound();
    supportRound();
    statsRound();
    voiceMod.rebalanceSoon();
    setInterval(statusRound, 60_000);
    setInterval(syncRound, 30_000); // @note bans, mutes and roles follow the site and the game within half a minute
    setInterval(supportRound, 15_000);
    setInterval(statsRound, 10 * 60_000);
    if (!withContent) log("Message Content intent is off: #support posts can't be read until it is turned on in the Developer Portal (Bot > Privileged Gateway Intents)");
  };
  client.once("clientReady", onReady);

  client.on("error", (err) => log("client:", err?.message ?? err));
  try {
    await client.login(TOKEN);
  } catch (err) {
    /* The portal's Message Content intent is off: run without reading messages rather than not at all */
    if (withContent && /disallowed intents/i.test(String(err?.message ?? err))) {
      log("Message Content intent not allowed; starting without it");
      await client.destroy().catch(() => undefined);
      return start(false);
    }
    throw err;
  }
}
