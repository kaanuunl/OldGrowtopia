/**
 * Slash commands (registered for the guild). English names with Turkish
 * localizations; ASCII names only (Discord rejects the whole set when one
 * name is invalid).
 *
 * Staff commands need Moderate Members by default (the staff roles have it,
 * plan.mjs); the site checks the staff rank again on every call. /setup needs
 * Administrator.
 */
const STRING = 3, INTEGER = 4;
const MODERATE_MEMBERS = String(1n << 40n);
const ADMINISTRATOR = String(1n << 3n);

const opt = (type, name, tr, description, trDescription, required = true, extra = {}) => ({
  type, name, description, required,
  name_localizations: { tr },
  description_localizations: { tr: trDescription },
  ...extra,
});

const growId = (required = true) => opt(STRING, "growid", "growid", "GrowID", "GrowID", required, { max_length: 18 });
const minutes = () => opt(INTEGER, "minutes", "dakika", "Minutes (0 = permanent)", "Dakika (0 = süresiz)", true, { min_value: 0, max_value: 525600 });
const reason = (required = true) => opt(STRING, "reason", "sebep", "Reason", "Sebep", required, { max_length: 200 });

const cmd = (name, tr, description, trDescription, options = [], extra = {}) => ({
  name, description, options,
  name_localizations: { tr },
  description_localizations: { tr: trDescription },
  ...extra,
});

export const COMMANDS = [
  cmd("link", "bagla", "Link your Discord to your GrowID (code from the website: Settings > Discord)", "Discord'unu GrowID'ne bağla (kod sitede: Ayarlar > Discord)",
    [opt(STRING, "code", "kod", "The link code from the website", "Sitedeki bağlantı kodu", true, { min_length: 6, max_length: 12 })]),
  cmd("unlink", "baglantiyi-kes", "Unlink your Discord from your GrowID", "Discord'unun GrowID bağlantısını kaldır"),
  cmd("profile", "profil", "A player's profile", "Bir oyuncunun profili", [growId(false)]),
  cmd("world", "dunya", "Who is in a world and who owns it", "Bir dünyada kimler var, sahibi kim",
    [opt(STRING, "name", "isim", "World name", "Dünya adı", true, { max_length: 24 })]),
  cmd("price", "fiyat", "An item's price", "Bir itemin fiyatı", [opt(STRING, "item", "item", "Item name", "Item adı", true, { max_length: 60 })]),
  cmd("online", "cevrimici", "Players online now", "Şu an çevrimiçi oyuncular"),
  cmd("status", "durum", "Server status", "Sunucu durumu"),
  cmd("events", "etkinlikler", "The events running now and what they bring", "Şu an süren etkinlikler ve getirdikleri"),
  cmd("rules", "kurallar", "The server rules (and the Accept button)", "Sunucu kuralları (ve Kabul düğmesi)"),
  cmd("help", "yardim", "Everything the bot does", "Botun yaptığı her şey"),
  cmd("voicemod", "ses-denetimi", "Voice moderation: status, on or off (staff)", "Sesli moderasyon: durum, aç veya kapat (yetkili)",
    [opt(STRING, "mode", "mod", "status, on or off", "durum, aç veya kapat", false, { choices: [
      { name: "status", value: "status", name_localizations: { tr: "durum" } },
      { name: "on", value: "on", name_localizations: { tr: "ac" } },
      { name: "off", value: "off", name_localizations: { tr: "kapat" } },
    ] })], { default_member_permissions: MODERATE_MEMBERS }),
  cmd("ban", "yasakla", "Ban a player in the game (and here)", "Oyuncuyu oyundan (ve buradan) yasakla", [growId(), minutes(), reason()],
    { default_member_permissions: MODERATE_MEMBERS }),
  cmd("unban", "yasak-kaldir", "Lift a player's ban", "Oyuncunun yasağını kaldır", [growId()], { default_member_permissions: MODERATE_MEMBERS }),
  cmd("mute", "sustur", "Mute a player in the game (and here)", "Oyuncuyu oyunda (ve burada) sustur", [growId(), minutes(), reason()],
    { default_member_permissions: MODERATE_MEMBERS }),
  cmd("unmute", "susturma-kaldir", "Lift a player's mute", "Oyuncunun susturmasını kaldır", [growId()], { default_member_permissions: MODERATE_MEMBERS }),
  cmd("kick", "at", "Kick a player from the game", "Oyuncuyu oyundan at", [growId(), reason()], { default_member_permissions: MODERATE_MEMBERS }),
  cmd("setup", "kurulum", "Build this server's roles and channels (only what is missing)", "Sunucunun rollerini ve kanallarını kur (sadece eksikleri)", [],
    { default_member_permissions: ADMINISTRATOR }),
];

export const STAFF_COMMANDS = ["ban", "unban", "mute", "unmute", "kick"];

/** Discord's name rule for commands and options (lowercase, ASCII here). */
export const NAME_RULE = /^[a-z0-9_-]{1,32}$/;
