/**
 * Embeds as plain JSON (discord.js sends them as they are). Discord limits:
 * title 256, description 4096, 25 fields, field value 1024 characters.
 */
export const COLORS = { brand: 0x6fbf3f, down: 0xe74c3c, maintenance: 0xf39c12, staff: 0x9b59b6, news: 0x3498db, event: 0xf1c40f };

const cut = (s, n) => {
  const t = String(s ?? "");
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

/** Growtopia colour codes (`2, ``...) never belong in Discord. */
export function plain(s) {
  return String(s ?? "").replace(/`[0-9a-zA-Z!@#$%^&*()\-+=~`]?/g, "").trim();
}

export function rankName(role) {
  switch (String(role ?? "").toUpperCase()) {
    case "FOUNDER": return "Founder";
    case "DEVELOPER": return "Developer";
    case "ADMIN": return "Moderator";
    case "MODERATOR": return "Moderator";
    default: return "Player";
  }
}

export function supporterName(tier) {
  return tier >= 2 ? "Super Supporter" : tier === 1 ? "Supporter" : "-";
}

/**
 * The live status: the English embed, then the Turkish one right under it
 * (both in the same message, so they always stay together).
 */
export function statusEmbeds(status, now = new Date()) {
  const up = !!status?.serverUp;
  const maint = !!status?.maintenance?.on;
  const events = (status?.events ?? []).map((e) => plain(e.name)).join(", ") || "-";
  const color = !up ? COLORS.down : maint ? COLORS.maintenance : COLORS.brand;
  const message = maint && status?.maintenance?.message ? cut(plain(status.maintenance.message), 1024) : null;
  const one = (lang) => {
    const tr = lang === "tr";
    return {
      title: tr ? "🇹🇷 OldGrowtopia - sunucu durumu" : "🇬🇧 OldGrowtopia - server status",
      color,
      fields: [
        { name: tr ? "Sunucu" : "Server", value: !up ? (tr ? "🔴 Kapalı" : "🔴 Offline") : maint ? (tr ? "🟠 Bakımda" : "🟠 Maintenance") : (tr ? "🟢 Açık" : "🟢 Online"), inline: true },
        { name: tr ? "Çevrimiçi oyuncu" : "Players online", value: String(status?.online ?? 0), inline: true },
        { name: tr ? "Etkinlikler" : "Events", value: cut(events, 1024), inline: false },
        ...(message ? [{ name: tr ? "Bakım" : "Maintenance", value: message, inline: false }] : []),
      ],
      footer: { text: tr ? "Her dakika güncellenir" : "Updated every minute" },
      timestamp: now.toISOString(),
    };
  };
  return [one("en"), one("tr")];
}

/** The first embed alone (kept for callers that want a single card). */
export function statusEmbed(status, now = new Date()) {
  return statusEmbeds(status, now)[0];
}

/** A news note: the English card, then the Turkish one right under it (the site's /news). */
export function newsEmbeds(news, siteUrl = "https://oldgrowtopia.com") {
  const url = `${siteUrl.replace(/\/+$/, "")}/news`;
  const footer = { text: news?.date ? `OldGrowtopia - ${news.date}` : "OldGrowtopia" };
  const card = (flag, title, items) => ({
    title: cut(`${flag} ${plain(title ?? "")}`, 256),
    url,
    color: COLORS.news,
    description: cut((items ?? []).map((l) => `• ${plain(l)}`).join("\n"), 4096),
    footer,
  });
  const out = [card("🇬🇧", news?.title?.en ?? "What's new", news?.items?.en)];
  if ((news?.items?.tr ?? []).length) out.push(card("🇹🇷", news?.title?.tr ?? news?.title?.en, news?.items?.tr));
  return out;
}

export function newsEmbed(news, siteUrl = "https://oldgrowtopia.com") {
  return newsEmbeds(news, siteUrl)[0];
}

export function eventStartEmbeds(event) {
  const name = cut(plain(event.name), 230);
  return [
    { title: `🇬🇧 🎉 ${name} has started!`, color: COLORS.event, description: "Join in the game now!" },
    { title: `🇹🇷 🎉 ${name} başladı!`, color: COLORS.event, description: "Hemen oyuna gel!" },
  ];
}

export function eventStartEmbed(event) {
  return eventStartEmbeds(event)[0];
}

export function eventEndText(key, names) {
  const name = plain(names?.[key] ?? key);
  return `🇬🇧 ⏹️ ${name} has ended.\n🇹🇷 ⏹️ ${name} sona erdi.`;
}

export function profileEmbed(p) {
  return {
    title: cut(p.growId, 256),
    color: String(p.role).toUpperCase() === "PLAYER" ? COLORS.brand : COLORS.staff,
    thumbnail: p.avatarUrl ? { url: p.avatarUrl } : undefined,
    fields: [
      { name: "Level", value: String(p.level ?? "-"), inline: true },
      { name: "Rank", value: rankName(p.role), inline: true },
      { name: "Supporter", value: supporterName(Number(p.supporterTier ?? 0)), inline: true },
      { name: "Status", value: p.online ? `🟢 Online${p.world ? ` in **${plain(p.world)}**` : ""}` : "⚫ Offline", inline: false },
      ...(p.titles ? [{ name: "Titles", value: String(p.titles), inline: true }] : []),
      ...(p.joined ? [{ name: "Joined", value: String(p.joined).slice(0, 10), inline: true }] : []),
    ],
  };
}

export function worldEmbed(w) {
  const players = (w.players ?? []).map(plain);
  return {
    title: cut(w.name, 256),
    color: COLORS.brand,
    fields: [
      { name: "Owner", value: w.owner ? plain(w.owner) : "-", inline: true },
      { name: "Locked", value: w.locked ? "🔒 Yes" : "No", inline: true },
      { name: `Players here (${players.length})`, value: cut(players.join(", ") || "-", 1024), inline: false },
    ],
  };
}

export function priceEmbed(query, items) {
  return {
    title: cut(`Prices: ${plain(query)}`, 256),
    color: COLORS.brand,
    description: items.length
      ? items.map((i) => `**${plain(i.name)}** - ${i.priceWl === null || i.priceWl === undefined ? "no price yet" : `${i.priceWl} WL`}`).join("\n")
      : "-",
    thumbnail: items[0]?.iconUrl ? { url: items[0].iconUrl } : undefined,
  };
}

export function onlineEmbed(online) {
  const names = (online.players ?? []).map(plain);
  const shown = names.slice(0, 80);
  return {
    title: `Players online: ${online.count ?? names.length}`,
    color: COLORS.brand,
    description: cut(shown.join(", ") + (names.length > shown.length ? ` … +${names.length - shown.length}` : ""), 4096) || "-",
  };
}

/** One #mod-log line. */
export function modLogLine({ action, growId, discordId, by, reason, until }) {
  const who = discordId ? `<@${discordId}> (${plain(growId)})` : plain(growId);
  const parts = [`**${action}**`, who];
  if (by) parts.push(`by ${by}`);
  if (until) parts.push(`until <t:${Math.floor(until / 1000)}:f>`);
  if (reason) parts.push(`- ${cut(plain(reason), 300)}`);
  return cut(parts.join(" "), 1900);
}

export function rulesEmbed(rules, link = (t) => t) {
  return { title: rules.title, color: COLORS.brand, description: link(rules.lines.join("\n")) };
}

/** A #support post was turned into a website ticket: English, then Turkish. */
export function ticketOpenedEmbeds(ticketId, linked, siteUrl = "https://oldgrowtopia.com") {
  const short = String(ticketId).slice(-6).toUpperCase();
  const site = `${siteUrl.replace(/\/+$/, "")}/support`;
  return [
    { color: COLORS.brand, title: `🇬🇧 🎫 Ticket #${short} opened`,
      description: `The team got your request. Answers show up right here${linked ? ` and on the website (${site})` : ""}. Add anything else as a message in this post.${linked ? "" : "\nTip: link your account with `/link` to see your tickets on the website too."}` },
    { color: COLORS.brand, title: `🇹🇷 🎫 #${short} numaralı talep açıldı`,
      description: `Talebin ekibe ulaştı. Yanıtlar tam burada görünecek${linked ? ` ve sitede de (${site})` : ""}. Eklemek istediğin her şeyi bu gönderiye mesaj olarak yaz.${linked ? "" : "\nİpucu: hesabını `/link` ile bağlarsan taleplerini sitede de görürsün."}` },
  ];
}

/** A staff reply written on the website, posted into the Discord post (the reply is in whatever language staff wrote it). */
export function staffReplyEmbeds(reply) {
  const who = plain(reply.staff ?? "Staff");
  return [{
    color: COLORS.staff,
    author: { name: cut(`💬 ${who} · OldGrowtopia team / ekibi`, 256) },
    description: cut(plain(reply.text), 4000),
    footer: { text: "Answer in this post / Yanıtlamak için bu gönderiye yaz" },
    timestamp: reply.at,
  }];
}

const site = (siteUrl) => String(siteUrl ?? "https://oldgrowtopia.com").replace(/\/+$/, "");

/**
 * #welcome: a newcomer's card (English - the server's language), with the
 * three steps: sign the rules, learn to connect, link the GrowID.
 * `link` turns <#key> into channel links.
 */
export function welcomeEmbed({ name, avatarUrl, count, siteUrl, image }, link = (t) => t) {
  return {
    color: COLORS.brand,
    title: cut(`👋 Welcome to OldGrowtopia, ${plain(name)}!`, 256),
    description: link([
      `You are our **${ordinal(count)} member**. Glad to have you here! 🌱`,
      "",
      "**1.** Read <#rules> and press **✅ I accept** - that unlocks chat and voice.",
      "**2.** Set up the game on your phone or PC: <#how_to_connect>",
      "**3.** Make a GrowID on the website and link it here with `/link`.",
      "",
      `Questions? Ask in <#help> · Website: **${site(siteUrl)}**`,
    ].join("\n")),
    thumbnail: avatarUrl ? { url: avatarUrl } : undefined,
    image: image ? { url: image } : undefined,
    footer: { text: "OldGrowtopia - the classic Growtopia, back again" },
    timestamp: new Date().toISOString(),
  };
}

export function goodbyeEmbed({ name, avatarUrl, count, image, joinedAt }) {
  const stayed = joinedAt ? ` after ${durationText(Date.now() - joinedAt)}` : "";
  return {
    color: 0x5865f2,
    description: `**${cut(plain(name), 80)}** left the server${stayed}. See you soon! 👋\nWe are **${count}** now.`,
    thumbnail: avatarUrl ? { url: avatarUrl } : undefined,
    image: image ? { url: image } : undefined,
    timestamp: new Date().toISOString(),
  };
}

export function boostEmbed({ id, name, boosts, tier }) {
  return {
    color: 0xf47fff,
    title: "🚀 Thank you for the boost!",
    description: `<@${id}> just boosted **OldGrowtopia**! 💜\nThe server has **${boosts}** boost${boosts === 1 ? "" : "s"} now (level ${tier}).\n🇹🇷 <@${id}> sunucuya boost bastı, teşekkürler!`,
    footer: { text: cut(plain(name), 100) },
    timestamp: new Date().toISOString(),
  };
}

/** /events: the events running now and what they bring (lib/game-events on the site). */
export function eventsEmbed(events) {
  return {
    color: COLORS.event,
    title: "🎉 Events running now",
    description: events?.length
      ? events.map((e) => `**${plain(e.name)}**${e.brings ? `\n${cut(plain(e.brings), 500)}` : ""}`).join("\n\n")
      : "No event is running right now. Watch <#events> - every start and end is posted there.",
  };
}

/** /help: everything the bot does, English then Turkish. */
export function helpEmbeds(link = (t) => t) {
  return [
    { color: COLORS.brand, title: "🤖 OldGrowtopia bot", description: link([
      "`/link CODE` link your GrowID (code: website > Settings > Discord) · `/unlink`",
      "`/profile [GrowID]` a player's card · `/world NAME` a world's owner and players",
      "`/price ITEM` item prices · `/online` who's playing · `/status` server status",
      "`/events` the events running now · `/rules` the rules and the Accept button",
      "",
      "**Automatic:** your roles, nickname, mutes and bans follow your game account · new players are welcomed in <#welcome> · <#server_status> updates every minute · game news goes to <#announcements>, events to <#events> · voice channels are moderated (rule 7).",
      "**Staff:** `/ban` `/unban` `/mute` `/unmute` `/kick` (game + Discord) · `/voicemod`",
    ].join("\n")) },
    { color: COLORS.brand, title: "🇹🇷 Komutlar", description: "`/link KOD` GrowID'ni bağla · `/profile` oyuncu kartı · `/world` dünya bilgisi · `/price` fiyatlar · `/online` kim oynuyor · `/status` sunucu durumu · `/events` süren etkinlikler · `/rules` kurallar" },
  ];
}

/** A deleted or edited message for #mod-log. */
export function messageLogEmbed({ kind, authorId, authorName, channelId, before, after, attachments = [] }) {
  const q = (t) => (t ? cut(String(t), 1000).replace(/```/g, "ˋˋˋ") : "*(empty)*");
  const fields = kind === "edit"
    ? [{ name: "Before", value: q(before) }, { name: "After", value: q(after) }]
    : [{ name: "Message", value: q(before) }];
  if (attachments.length) fields.push({ name: "Attachments", value: cut(attachments.join("\n"), 1000) });
  return {
    color: kind === "edit" ? 0xf1c40f : 0xe74c3c,
    author: { name: cut(`${kind === "edit" ? "✏️ Edited" : "🗑️ Deleted"} · ${plain(authorName ?? "unknown")}`, 256) },
    description: `<@${authorId}> in <#${channelId}>`,
    fields,
    timestamp: new Date().toISOString(),
  };
}

function ordinal(n) {
  const v = Number(n) || 0, t = v % 100;
  return `${v}${t >= 11 && t <= 13 ? "th" : v % 10 === 1 ? "st" : v % 10 === 2 ? "nd" : v % 10 === 3 ? "rd" : "th"}`;
}

function durationText(ms) {
  const d = Math.floor(ms / 86_400_000);
  if (d >= 365) return `${Math.floor(d / 365)} year${d >= 730 ? "s" : ""}`;
  if (d >= 30) return `${Math.floor(d / 30)} month${d >= 60 ? "s" : ""}`;
  if (d >= 1) return `${d} day${d > 1 ? "s" : ""}`;
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `${h} hour${h > 1 ? "s" : ""}` : "a few minutes";
}
