import type { Locale } from "@/i18n/config";

/* The home page's own words (src/app/(home)/page.tsx); the older ones live in the dictionaries' `home`. */
const en = {
  showcaseTitle: "The items everyone is hunting",
  showcaseBody: "Wings, legendary hands, locks and rare drops - farm them, trade them, show them off.",
  sceneAlt: "OldGrowtopia",
  heroKicker: "Free to play · iPhone, Android, Windows and Mac",
  ctaPlay: "Play free now",
  ctaHow: "How to connect",
  eventLive: "Live now",
  eventCta: "Read the gazette",
  noEventTitle: "What's new in the gazette",
  noEventBody: "Every update and every event, the same notes as the in-game gazette.",
  statsTitle: "A real server, real numbers",
  statsBody: "Counted live from the game and the website - nothing estimated.",
  devicesTitle: "Plays on the devices you have",
  devicesBody: "The normal Growtopia app, pointed at our server. The guide walks you through it with videos.",
  communityTitle: "Join the community",
  communityBody: "Trade, find a guild, enter giveaways and talk to the team on our Discord. Your Discord roles follow your game account.",
  discordCta: "Join our Discord",
  marketCta: "See item prices",
  scrollHint: "Dig in",
  finalTitle: "Your world is waiting",
  finalBody: "Make a GrowID in a minute, lock your first world tonight.",
};

const tr: typeof en = {
  showcaseTitle: "Herkesin peşinde olduğu eşyalar",
  showcaseBody: "Kanatlar, efsanevi eller, kilitler ve nadir drop'lar - farm'la, takas et, herkese göster.",
  sceneAlt: "OldGrowtopia",
  heroKicker: "Ücretsiz · iPhone, Android, Windows ve Mac",
  ctaPlay: "Hemen ücretsiz oyna",
  ctaHow: "Nasıl bağlanırım",
  eventLive: "Şu an",
  eventCta: "Gazeteyi oku",
  noEventTitle: "Gazetede neler var",
  noEventBody: "Her güncelleme ve her etkinlik - oyundaki gazeteyle aynı notlar.",
  statsTitle: "Gerçek sunucu, gerçek sayılar",
  statsBody: "Oyundan ve siteden canlı sayılır - hiçbir sayı tahmin değil.",
  devicesTitle: "Elindeki cihazda oynanır",
  devicesBody: "Normal Growtopia uygulaması, bizim sunucumuza yönlendirilmiş. Rehber videolarla adım adım anlatır.",
  communityTitle: "Topluluğa katıl",
  communityBody: "Discord'umuzda takas yap, guild bul, çekilişlere katıl ve ekiple konuş. Discord rollerin oyun hesabını takip eder.",
  discordCta: "Discord'a katıl",
  marketCta: "Eşya fiyatlarına bak",
  scrollHint: "Aşağı kaz",
  finalTitle: "Dünyan seni bekliyor",
  finalBody: "Bir dakikada GrowID oluştur, ilk dünyanı bu akşam kilitle.",
};

export function homeExtraLabels(locale: Locale) {
  return locale === "tr" ? tr : en;
}
