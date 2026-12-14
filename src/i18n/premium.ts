import type { Locale } from "@/i18n/config";

/* Growtopia memberships bought with OldToken (/panel/premium). */
const en = {
  title: "Growtopia Store",
  groups: { pass: "Passes", gems: "Gems", vip: "VIP subscriptions" },
  gems: "Gems",
  wl: "World Locks (to your wallet)",
  days: "{n} days",
  levelRewards: "with every level reward at once",
  lead: "Growtopia's passes, gem packs and subscriptions, paid with OldToken. A token is delivered to your backpack in the game; use it on yourself to start its perks.",
  balance: "Your OldToken",
  buy: "Buy for {n} OT",
  buying: "Buying...",
  get: "You get",
  perks: "Perks",
  bought: "{name} bought - it reaches you in the game within seconds.",
  unknown: "That membership is not sold.",
  priceChanged: "The price changed. Reload the page.",
  noGrowId: "Link your GrowID first.",
  howTo: "In the game: open your backpack, drag the token onto your character.",
  subscription: {
    get: "1 × 1-Year Subscription Token and 33 Growtokens",
    /** {period}: "a year" or "3 days"... (each subscription its own length) */
    period: { year: "a year", days: "{n} days" },
    perks: ["9,600 Gems and 1 World Lock every day for {period}", "A chance of doubling any XP you earn", "Shorter grow time on every seed you plant", "The subscriber skin colours", "Super Supporter broadcast prices (/sb 20 Gems a player, /bc 6,000)"],
  },
  royal: {
    get: "1 × Royal Grow Pass Token",
    perks: ["300 Grow Pass points and 4,000 Gems for each day of the month already gone", "5,500 Gems every day for a month", "Every Daily Bonus, whatever your Awesomeness", "Shorter grow time and a small chance of bonus XP", "The Royal skin colours and Supporter broadcast prices"],
  },
};

const tr: typeof en = {
  title: "Growtopia Mağazası",
  groups: { pass: "Pass'ler", gems: "Gemler", vip: "VIP abonelikler" },
  gems: "Gem",
  wl: "World Lock (cüzdanına)",
  days: "{n} gün",
  levelRewards: "bütün seviye ödülleri tek seferde",
  lead: "Growtopia'nın pass'leri, gem paketleri ve abonelikleri, OldToken ile. Token oyundaki çantana gelir; ayrıcalıklarını başlatmak için kendi üstünde kullan.",
  balance: "OldToken bakiyen",
  buy: "{n} OT'ye satın al",
  buying: "Satın alınıyor...",
  get: "Alacakların",
  perks: "Ayrıcalıklar",
  bought: "{name} satın alındı - birkaç saniye içinde oyunda sana ulaşır.",
  unknown: "Bu üyelik satılmıyor.",
  priceChanged: "Fiyat değişti. Sayfayı yenile.",
  noGrowId: "Önce GrowID'ni bağla.",
  howTo: "Oyunda: çantanı aç, tokeni karakterinin üstüne sürükle.",
  subscription: {
    get: "1 × 1-Year Subscription Token ve 33 Growtoken",
    period: { year: "Bir yıl", days: "{n} gün" },
    perks: ["{period} boyunca her gün 9.600 Gem ve 1 World Lock", "Kazandığın XP'nin iki katına çıkma şansı", "Ektiğin her tohumda daha kısa büyüme süresi", "Abonelere özel cilt renkleri", "Super Supporter yayın fiyatları (/sb oyuncu başı 20 Gem, /bc 6.000)"],
  },
  royal: {
    get: "1 × Royal Grow Pass Token",
    perks: ["300 Grow Pass puanı ve ayın geçen her günü için 4.000 Gem", "Bir ay boyunca her gün 5.500 Gem", "Awesomeness ne olursa olsun bütün Günlük Bonuslar", "Daha kısa büyüme süresi ve küçük bir ek XP şansı", "Royal cilt renkleri ve Supporter yayın fiyatları"],
  },
};

export type PremiumLabels = typeof en;
export function premiumLabels(locale: Locale): PremiumLabels {
  return locale === "tr" ? tr : en;
}
