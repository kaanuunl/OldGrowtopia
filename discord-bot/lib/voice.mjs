/**
 * VOICE MODERATION: the bot sits in the busiest voice channel and listens for
 * swearing, slurs, threats and illegal talk (lib/voice-filter.mjs).
 *
 *   - A Discord bot can be in one voice channel of a server at a time: it
 *     joins the one with the most people and moves only when that one empties.
 *   - Each member's speech is cut at a pause (or 15 s), decoded (Opus -> 16 kHz
 *     mono) and sent to the speech-to-text service on the VPS (docker/whisper.Dockerfile,
 *     VOICE_STT_URL). Audio is never stored or sent outside the VPS (unless
 *     VOICE_STT_KEY points it at an OpenAI-compatible service on purpose); only
 *     lines that break a rule are kept, in #mod-log.
 *   - Members are told: the rules say it (rule 7, accepted with the button),
 *     the voice channel's chat gets a notice when the bot joins, and the bot
 *     shows in the channel.
 *   - Staff are never punished by it; Discord's timeout is the only action.
 *
 * Needs @discordjs/voice (with @snazzah/davey for Discord's end-to-end voice
 * encryption) and opusscript; the GuildVoiceStates intent.
 */
import { scan, strike, quote, worst } from "./voice-filter.mjs";

/** What each category does: a warning in the channel, a timeout after `limit` strikes in 10 minutes, a staff ping. */
export const ACTIONS = {
  swear: { warn: true, limit: 3, timeoutMin: 5, ping: false, color: 0xf39c12, label: "Swearing" },
  hate: { warn: true, limit: 2, timeoutMin: 15, ping: false, color: 0xe74c3c, label: "Slur / hate" },
  threat: { warn: false, limit: 0, timeoutMin: 0, ping: false, color: 0xe67e22, label: "Threat" },
  illegal: { warn: false, limit: 0, timeoutMin: 0, ping: false, color: 0x8e44ad, label: "Illegal talk" },
  scam: { warn: false, limit: 0, timeoutMin: 0, ping: false, color: 0x3498db, label: "Scam / real-money trading" },
  severe: { warn: false, limit: 0, timeoutMin: 0, ping: true, color: 0x992d22, label: "SEVERE (child abuse / doxxing)" },
};

const RATE = 48000, OUT_RATE = 16000;
const MIN_MS = 700, MAX_MS = 15000, SILENCE_MS = 900;

/** 48 kHz mono s16 PCM -> 16 kHz (average of every three samples: a cheap low-pass) */
export function downsample(pcm48) {
  const n = Math.floor(pcm48.length / 6);
  const out = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const a = pcm48.readInt16LE(i * 6), b = pcm48.readInt16LE(i * 6 + 2), c = pcm48.readInt16LE(i * 6 + 4);
    out.writeInt16LE(Math.round((a + b + c) / 3), i * 2);
  }
  return out;
}

/** Loudness (RMS of s16 samples): near-silent clips are not worth transcribing. */
export function rms(pcm) {
  let sum = 0;
  const n = pcm.length >> 1;
  for (let i = 0; i < n; i++) { const s = pcm.readInt16LE(i * 2); sum += s * s; }
  return n ? Math.sqrt(sum / n) : 0;
}

export function wav(pcm16k) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm16k.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(OUT_RATE, 24); h.writeUInt32LE(OUT_RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm16k.length, 40);
  return Buffer.concat([h, pcm16k]);
}

/** Speech-to-text: whisper.cpp's /inference, or an OpenAI-compatible /audio/transcriptions with a key. */
export function createStt({ url, key = "", model = "whisper-large-v3", fetchImpl = globalThis.fetch, timeoutMs = 45_000 }) {
  return async function transcribe(wavBuffer) {
    const form = new FormData();
    form.append("file", new Blob([wavBuffer], { type: "audio/wav" }), "speech.wav");
    form.append("response_format", "json");
    form.append("temperature", "0");
    if (key) form.append("model", model);
    const target = key ? url : `${url.replace(/\/+$/, "")}/inference`;
    const res = await fetchImpl(target, { method: "POST", body: form, headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`speech-to-text answered ${res.status}`);
    const data = await res.json();
    return String(data?.text ?? "").trim();
  };
}

export function createVoiceModerator({ client, guildId, state, save, log, modLog, staffRoleIds, ChannelType, PermissionFlagsBits }) {
  const url = process.env.VOICE_STT_URL ?? "http://whisper:8080";
  const transcribe = createStt({ url, key: process.env.VOICE_STT_KEY ?? "", model: process.env.VOICE_STT_MODEL ?? "whisper-large-v3" });
  let voice = null, OpusScript = null, loadError = null;
  let current = null; // { channelId, connection }
  const strikes = new Map();
  const lastWarn = new Map();
  const queue = [];
  let working = false, dropped = 0, sttDownSince = 0;

  const enabled = () => state.voiceMod !== false && process.env.VOICE_MOD !== "off";

  async function load() {
    if (voice || loadError) return !!voice;
    try {
      voice = await import("@discordjs/voice");
      OpusScript = (await import("opusscript")).default;
      return true;
    } catch (err) {
      loadError = err;
      log("voice moderation off: the voice libraries did not load:", err?.message ?? err);
      return false;
    }
  }

  const humans = (ch) => ch.members.filter((m) => !m.user.bot).size;
  const isStaff = (m) => m.roles.cache.some((r) => staffRoleIds().includes(r.id));

  /*
    A channel the bot listens in: a voice or stage channel players can join. Never
    the AFK channel, never a locked one (@everyone denied Connect or View on the
    channel itself: the 📊 stats channels, staff rooms) - the bot is an
    administrator, so its own rights would let it in anywhere.
  */
  function listenable(g, ch) {
    if (!ch || (ch.type !== ChannelType.GuildVoice && ch.type !== ChannelType.GuildStageVoice)) return false;
    if (ch.id === g.afkChannelId) return false;
    const everyone = ch.permissionOverwrites?.cache.get(g.roles.everyone.id);
    if (everyone?.deny.has(PermissionFlagsBits.Connect) || everyone?.deny.has(PermissionFlagsBits.ViewChannel)) return false;
    const perms = g.members.me ? ch.permissionsFor(g.members.me) : null;
    return !!perms?.has(PermissionFlagsBits.ViewChannel) && perms.has(PermissionFlagsBits.Connect);
  }

  /** The listenable voice channel with the most people. */
  function busiest(g) {
    let best = null;
    for (const ch of g.channels.cache.values()) {
      if (!listenable(g, ch)) continue;
      const n = humans(ch);
      if (n > 0 && (!best || n > best.n)) best = { ch, n };
    }
    return best?.ch ?? null;
  }

  let timer = null;
  function rebalanceSoon() {
    clearTimeout(timer);
    timer = setTimeout(() => rebalance().catch((e) => log("voice:", e?.message ?? e)), 2500);
  }

  async function leave() {
    if (!current) return;
    try { current.connection.destroy(); } catch { /* gone already */ }
    current = null;
  }

  async function rebalance() {
    const g = await client.guilds.fetch(guildId);
    if (!enabled() || !(await load())) return leave();
    const here = current ? g.channels.cache.get(current.channelId) : null;
    if (here && listenable(g, here) && humans(here) > 0) return; // @note stay with the people already being listened to
    const target = busiest(g);
    if (!target) return leave();
    if (current?.channelId === target.id) return;
    await leave();
    await join(g, target);
  }

  async function join(g, ch) {
    const connection = voice.joinVoiceChannel({ channelId: ch.id, guildId: g.id, adapterCreator: g.voiceAdapterCreator, selfDeaf: false, selfMute: true });
    current = { channelId: ch.id, connection };
    try {
      await voice.entersState(connection, voice.VoiceConnectionStatus.Ready, 20_000);
    } catch (err) {
      log("voice: could not join", ch.name, err?.message ?? err);
      await leave();
      return;
    }
    connection.on(voice.VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([voice.entersState(connection, voice.VoiceConnectionStatus.Signalling, 5000), voice.entersState(connection, voice.VoiceConnectionStatus.Connecting, 5000)]);
      } catch {
        if (current?.connection === connection) current = null;
        try { connection.destroy(); } catch { /* gone */ }
        rebalanceSoon();
      }
    });
    if (ch.type === ChannelType.GuildStageVoice) await g.members.me.voice.setSuppressed(true).catch(() => undefined); // @note listening only
    connection.receiver.speaking.on("start", (userId) => listen(connection, ch, userId));
    log(`voice: listening in ${ch.name}`);
    /* The notice in the channel's own chat (at most every 6 hours per channel) */
    state.voiceNotices ??= {};
    if (Date.now() - (state.voiceNotices[ch.id] ?? 0) > 6 * 3600_000 && ch.send) {
      await ch.send({ content: "🎙️ **Voice moderation is on.** The OldGrowtopia bot listens in voice channels to catch swearing, hate and illegal talk (server rule 7). Nothing is recorded or kept - only lines that break the rules are reported to staff.\n🇹🇷 **Sesli moderasyon açık.** Bot küfür, nefret söylemi ve yasa dışı konuşmaları yakalamak için sesli kanalları dinler (kural 7). Hiçbir şey kaydedilmez; sadece kural ihlali olan cümleler yetkililere bildirilir.", allowedMentions: { parse: [] } }).catch(() => undefined);
      state.voiceNotices[ch.id] = Date.now();
      save();
    }
  }

  function listen(connection, ch, userId) {
    if (connection.receiver.subscriptions.has(userId)) return;
    const member = ch.guild.members.cache.get(userId);
    if (!member || member.user.bot) return;
    const stream = connection.receiver.subscribe(userId, { end: { behavior: voice.EndBehaviorType.AfterSilence, duration: SILENCE_MS } });
    const decoder = new OpusScript(RATE, 1, OpusScript.Application.VOIP);
    const chunks = [];
    let bytes = 0;
    const started = Date.now();
    stream.on("data", (packet) => {
      try {
        const pcm = Buffer.from(decoder.decode(packet));
        chunks.push(pcm);
        bytes += pcm.length;
        if (bytes >= (RATE * 2 * MAX_MS) / 1000) stream.destroy(); // @note long speech: cut it here, the next words start a new clip
      } catch { /* a broken packet */ }
    });
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      try { decoder.delete(); } catch { /* freed */ }
      const ms = (bytes / 2 / RATE) * 1000;
      if (ms < MIN_MS) return;
      const pcm = downsample(Buffer.concat(chunks));
      if (rms(pcm) < 180) return; // @note breathing, keyboard
      enqueue({ userId, channelId: ch.id, wav: wav(pcm), at: started });
    };
    stream.once("end", done);
    stream.once("close", () => { if (!stream.readableEnded) done(); });
    stream.on("error", () => undefined);
  }

  function enqueue(job) {
    if (queue.length >= 30) { queue.shift(); dropped++; } // @note the newest speech matters most
    queue.push(job);
    if (!working) work();
  }

  async function work() {
    working = true;
    while (queue.length) {
      const job = queue.shift();
      try {
        const text = await transcribe(job.wav);
        if (sttDownSince) { log("voice: speech-to-text is back"); sttDownSince = 0; }
        if (text) await judge(job, text);
      } catch (err) {
        if (!sttDownSince) { sttDownSince = Date.now(); log("voice: speech-to-text failed:", err?.message ?? err); }
        queue.length = 0; // @note do not pile up while the service is down
      }
    }
    if (dropped) { log(`voice: ${dropped} clip(s) skipped (busy)`); dropped = 0; }
    working = false;
  }

  async function judge(job, text) {
    const hits = scan(text);
    const category = worst(hits);
    if (!category) return;
    const a = ACTIONS[category];
    const g = await client.guilds.fetch(guildId);
    const member = await g.members.fetch(job.userId).catch(() => null);
    const ch = g.channels.cache.get(job.channelId);
    const staff = member ? isStaff(member) : false;
    const count = strike(strikes, job.userId, category);
    let action = "logged";
    if (!staff && member && a.limit && count >= a.limit && member.moderatable) {
      await member.timeout(a.timeoutMin * 60_000, `OldGrowtopia voice moderation: ${a.label} (${count}x in 10 min)`)
        .then(() => { action = `timed out ${a.timeoutMin} min`; })
        .catch((e) => { action = `timeout failed: ${e?.message ?? e}`; });
    } else if (!staff && a.warn && ch?.send && Date.now() - (lastWarn.get(job.userId) ?? 0) > 120_000) {
      lastWarn.set(job.userId, Date.now());
      await ch.send({ content: `⚠️ <@${job.userId}> please keep voice chat clean (${a.label.toLowerCase()}). ${a.limit ? `${a.limit} times in 10 minutes = ${a.timeoutMin}-minute timeout.` : ""}\n🇹🇷 Lütfen sesli sohbette düzgün konuş. ${a.limit ? `10 dakikada ${a.limit} kez = ${a.timeoutMin} dakika susturma.` : ""}`, allowedMentions: { users: [job.userId] } }).catch(() => undefined);
      action = "warned";
    }
    const pings = a.ping ? staffRoleIds() : [];
    await modLog({
      content: pings.length ? pings.map((id) => `<@&${id}>`).join(" ") : undefined,
      allowedMentions: { roles: pings },
      embeds: [{
        color: a.color,
        author: { name: `🎙️ Voice: ${a.label}` },
        description: `> ${quote(text)}`,
        fields: [
          { name: "Who", value: member ? `<@${job.userId}> (${quote(member.user.username, 40)})${staff ? " · staff" : ""}` : `<@${job.userId}>`, inline: true },
          { name: "Where", value: ch ? `<#${ch.id}>` : "-", inline: true },
          { name: "Matched", value: hits.map((h) => `${h.category}: ${quote(h.match, 40)}`).join("\n").slice(0, 1000), inline: false },
          { name: "Action", value: `${action} · strike ${count} in 10 min`, inline: false },
        ],
        footer: { text: "Speech-to-text can mishear - check before acting. No audio is kept." },
        timestamp: new Date(job.at).toISOString(),
      }],
    });
  }

  return {
    rebalanceSoon,
    leave,
    /** For /voicemod status. */
    status: () => ({ enabled: enabled(), channelId: current?.channelId ?? null, queue: queue.length, sttDown: !!sttDownSince, loadError: loadError?.message ?? null, stt: url }),
  };
}
