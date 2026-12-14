/** The gazette's fixed text on the website (English and Turkish, English for the other languages); the in-game copy is in RequestGazette.cpp. */
export function gazetteLabels(locale: string) {
  if (locale === "tr") return {
    whatsNew: "Yenilikler",
    staffOnly: "Yetkili",
    welcome: "`2OldGrowtopia``'ya hoş geldin! Hatırladığın klasik Growtopia: dünyalar kur, kilitle, tarla yap ve arkadaşlarınla takas et; parayla üstünlük yok.",
    site: "`wGrowID``'in sitede de geçerli: eşya fiyatlarına bak, markette takas yap ve dünyalarını oyuncu panelinden yönet.",
    support: "Takıldın ya da hata mı buldun? Sitede destek talebi aç, yetkililer orada yanıt verir. Nazik ol, dolandırıcılık yok: kurallar oyunda da sitede de geçerli.",
    connect: "Oyuna bağlan",
    supportButton: "Destek",
    older: "Önceki güncellemeler",
  };
  return {
    whatsNew: "What's new",
    staffOnly: "Staff",
    welcome: "Welcome to `2OldGrowtopia``! The classic Growtopia you remember - build worlds, lock them, farm and trade with friends, no pay-to-win.",
    site: "Your `wGrowID`` works on the website too: check item prices, trade on the market and manage your worlds from the player panel.",
    support: "Stuck or found a bug? Open a support ticket on the website - staff answer there. Be kind, no scamming: the rules apply in-game and on the site alike.",
    connect: "Connect to the game",
    supportButton: "Support",
    older: "Older updates",
  };
}
