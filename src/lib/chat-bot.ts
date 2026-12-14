import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { db } from "@/lib/db";
import { CHAT_MAX_LENGTH } from "@/lib/chat-config";

/**
 * GLOBAL CHAT ASSISTANT - "OldBot".
 *
 * The bot answers when a message starts with `@bot`, `@oldbot`, `!bot` or
 * `!ai` (or contains "oldbot"). A two-stage, fast reply:
 *
 *   1. LOCAL FAQ matcher - keyword scoring, instant and free. It covers
 *      the server's frequent topics (connecting, magplant, locks, guild,
 *      commands...).
 *   2. If nothing matches, Claude (if ANTHROPIC_API_KEY is defined): a short,
 *      chat-friendly answer at low "effort". If there is no key or an error
 *      occurs, the bot suggests the help commands.
 *
 * Abuse limits: 10 s per user, 2 s total wait.
 */

export const BOT_GROWID = "OldBot";
const BOT_TRIGGER = /^\s*(@oldbot|@bot|!bot|!ai)\b|oldbot/i;

type Faq = { keys: string[]; en: string; tr: string };

/* Keywords are lowercase; Turkish characters are matched in simplified form. */
const FAQ: Faq[] = [
  {
    keys: ["connect", "join", "baglan", "nasil giris", "play", "oyna", "host", "ip"],
    en: "To play: open the Connect page on the site, set up the hosts/config for your device, then log in with your GrowID. Step by step guide: /connect",
    tr: "Oynamak için sitedeki Nasıl bağlanırım (/connect) sayfasını aç, cihazına göre ayarı yap ve GrowID'nle giriş yap.",
  },
  {
    keys: ["magplant", "remote", "kumanda"],
    en: "MAGPLANT 5000: wrench it, choose an item; it collects that item when it drops from trees or broken blocks (up to 5000). Press Get Remote and hold the remote to build straight from the machine.",
    tr: "MAGPLANT 5000: anahtarla açıp bir eşya seç; ağaçtan ve kırılan bloklardan düşen o eşyayı toplar (5000'e kadar). Get Remote'a basıp kumandayı tutarak makineden blok koyabilirsin.",
  },
  {
    keys: ["small lock", "big lock", "huge lock", "area lock", "builder", "alan kilidi", "sl", "bl", "hl"],
    en: "Area locks protect the tiles around them: Small Lock 10, Big Lock 48, Huge Lock 200 tiles. Wrench the lock to give build access or make it public.",
    tr: "Alan kilitleri çevresindeki kareleri korur: Small Lock 10, Big Lock 48, Huge Lock 200 kare. Anahtarla açıp erişim verebilir ya da herkese açabilirsin.",
  },
  {
    keys: ["guild", "lonca", "klan"],
    en: "Guilds are made in game: Social Portal > Create Guild (in a world you own, 100,000 gems). Leaders invite by wrenching a player. The site shows your guild under Friends & guild.",
    tr: "Lonca oyunda kurulur: Sosyal Portal > Create Guild (sahibi olduğun dünyada, 100.000 gem). Lider oyunculara anahtarla dokunup davet eder. Site, loncanı Arkadaşlar ve lonca sayfasında gösterir.",
  },
  {
    keys: ["friend", "arkadas"],
    en: "Add friends in game: wrench a player > Add as friend. When both add each other you are friends. Your friends also show on the site (Friends & guild).",
    tr: "Oyunda arkadaş ekle: oyuncuya anahtarla dokun > Add as friend. İkiniz de ekleyince arkadaş olursunuz. Arkadaşların sitede de görünür.",
  },
  {
    keys: ["mods", "moderator", "yetkili", "admin", "staff"],
    en: "Type /mods in game to see which staff are online right now. Staff names start with @.",
    tr: "Oyunda /mods yazarak o an çevrimiçi yetkilileri görebilirsin. Yetkililerin adı @ ile başlar.",
  },
  {
    keys: ["command", "komut", "help", "yardim"],
    en: "Type /? in game for the command list: /time, /sb, /who, /me, /news, /mods, emotes like /wave and /dance.",
    tr: "Komut listesi için oyunda /? yaz: /time, /sb, /who, /me, /news, /mods ve /wave, /dance gibi hareketler.",
  },
  {
    keys: ["grow spray", "spray", "sprey", "fertilizer"],
    en: "Grow sprays speed up trees: Grow Spray Fertilizer 1 hour, Deluxe Grow Spray 24 hours, Ultra Grow Spray grows the tree instantly.",
    tr: "Büyüme spreyleri ağacı hızlandırır: Grow Spray Fertilizer 1 saat, Deluxe Grow Spray 24 saat, Ultra Grow Spray anında büyütür.",
  },
  {
    keys: ["pickaxe", "kazma"],
    en: "Wearing a Pickaxe (or Golden/Emerald Pickaxe) breaks blocks one hit faster.",
    tr: "Pickaxe (ya da Golden/Emerald Pickaxe) giyince bloklar bir vuruş daha erken kırılır.",
  },
  {
    keys: ["oldtoken", "token", "jeton", "store", "magaza"],
    en: "OldTokens are bought in the OldToken Store on the site (Panel > OldToken Store). 1 OT = 5 EUR.",
    tr: "OldToken sitedeki Jeton mağazasından alınır (Panel > Jeton mağazası). 1 OT = 5 EUR.",
  },
  {
    keys: ["price", "fiyat", "worth", "deger", "kac wl"],
    en: "Item prices in WL/DL/BGL are on the Prices page of the site (/items).",
    tr: "Eşya fiyatları (WL/DL/BGL) sitedeki Fiyatlar sayfasında (/items).",
  },
  {
    keys: ["ban", "banned", "yasak", "unban", "appeal", "itiraz"],
    en: "If you were banned, open a ticket on the Support page of the site. A ban in game also applies on the site.",
    tr: "Yasaklandıysan sitedeki Destek sayfasından talep aç. Oyundaki yasak sitede de geçerlidir.",
  },
  {
    keys: ["backpack", "inventory", "canta", "envanter"],
    en: "Your in-game backpack is visible on the site: Panel > Backpack.",
    tr: "Oyundaki çantanı sitede görebilirsin: Panel > Çanta.",
  },
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[çc]/g, "c").replace(/[ğg]/g, "g").replace(/[ıi]/g, "i")
    .replace(/[öo]/g, "o").replace(/[şs]/g, "s").replace(/[üu]/g, "u");
}

/** Local FAQ: the answer with the most keyword matches (at least one match). */
export function faqAnswer(question: string, locale: string): string | null {
  const q = ` ${normalize(question)} `;
  let best: { faq: Faq; score: number } | null = null;
  for (const faq of FAQ) {
    let score = 0;
    for (const key of faq.keys) {
      const k = normalize(key);
      // short keys (sl, bl, ip) are searched as whole words
      const hit = k.length <= 3 ? new RegExp(`\\b${k}\\b`).test(q) : q.includes(k);
      if (hit) score += k.length <= 3 ? 1 : 2;
    }
    if (score > 0 && (!best || score > best.score)) best = { faq, score };
  }
  if (!best) return null;
  return locale === "tr" ? best.faq.tr : best.faq.en;
}

/* ----------------------- Answering with Claude ------------------------ */

/** The assistant's instructions come from OLDBOT_SYSTEM_PROMPT; the default is a minimal one. */
const SYSTEM =
  process.env.OLDBOT_SYSTEM_PROMPT?.trim() ||
  "You are OldBot, a helpful assistant in a game's chat. Reply briefly in the user's language.";

let client: Anthropic | null = null;
function anthropic(): Anthropic | null {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  client ??= new Anthropic();
  return client;
}

async function claudeAnswer(question: string, history: string[]): Promise<string | null> {
  const api = anthropic();
  if (!api) return null;
  try {
    const response = await api.beta.messages.create(
      {
        model: "claude-opus-5-5",
        max_tokens: 1024,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // @note on a safety refusal the request falls back to the fallback model on the server
        output_config: { effort: "low" }, // @note chat: fast and short
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [
          {
            role: "user",
            content: `${history.length ? `Recent chat:\n${history.join("\n")}\n\n` : ""}Question: ${question}`,
          },
        ],
      },
      { timeout: 20_000 },
    );
    if (response.stop_reason === "refusal") return null;
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    return text || null;
  } catch (error) {
    if (error instanceof Anthropic.APIError) console.warn(`[oldbot] API error ${error.status}: ${error.message}`);
    else console.warn("[oldbot] request failed", error);
    return null;
  }
}

/* ------------------------------ flow ------------------------------ */

const lastByUser = new Map<string, number>();
let lastGlobal = 0;

/** The bot's account id, or null when a non-bot account holds the name (never post as a player). */
async function botUserId(): Promise<string | null> {
  const existing = await db.user.findUnique({ where: { growIdKey: BOT_GROWID.toLowerCase() }, select: { id: true, password: true } });
  if (existing) return existing.password === "!" ? existing.id : null;
  const created = await db.user.create({
    data: {
      growId: BOT_GROWID,
      growIdKey: BOT_GROWID.toLowerCase(),
      password: "!", // @note not a valid bcrypt hash: this account cannot be used to log in
      role: "PLAYER",
    },
    select: { id: true },
  });
  return created.id;
}

/** If the message is addressed to the bot, the bot writes a reply (called in the background). */
export async function maybeBotReply(message: { userId: string; growId: string; text: string; locale: string }) {
  if (message.growId.toLowerCase() === BOT_GROWID.toLowerCase()) return;
  if (!BOT_TRIGGER.test(message.text)) return;

  const now = Date.now();
  if (now - (lastByUser.get(message.userId) ?? 0) < 10_000 || now - lastGlobal < 2_000) return;
  lastByUser.set(message.userId, now);
  lastGlobal = now;

  const question = message.text.replace(BOT_TRIGGER, "").trim();
  let answer: string | null = null;

  if (!question) {
    answer = message.locale === "tr"
      ? "Merhaba! Bana @bot ile soru sorabilirsin: magplant, kilitler, lonca, bağlanma, komutlar..."
      : "Hi! Ask me with @bot: magplant, locks, guilds, how to connect, commands...";
  } else {
    answer = faqAnswer(question, message.locale);
    if (!answer) {
      const recent = await db.chatMessage.findMany({
        where: { deleted: false },
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { text: true, user: { select: { growId: true } } },
      });
      answer = await claudeAnswer(question, recent.reverse().map((m) => `${m.user.growId}: ${m.text}`));
    }
    answer ??= message.locale === "tr"
      ? "Bunu bilmiyorum. Oyunda /? ile komutlara bakabilir ya da Destek sayfasından sorabilirsin."
      : "I'm not sure about that. Try /? in game for commands, or ask on the Support page.";
  }

  const text = `@${message.growId} ${answer}`.slice(0, CHAT_MAX_LENGTH);
  const botId = await botUserId();
  if (!botId) {
    console.warn(`[oldbot] the GrowID ${BOT_GROWID} belongs to a player account; not posting`);
    return;
  }
  await db.chatMessage.create({ data: { userId: botId, text, locale: message.locale } });
}
