/**
 * The bot's replies in English and Turkish (the member's Discord language;
 * everything else gets English).
 */
const EN = {
  linked: (growId) => `Linked to **${growId}**. Your roles follow your game account now.`,
  invalid_code: "That code is not valid. Get a new one on the website: Settings > Discord.",
  expired: "That code has expired. Get a new one on the website: Settings > Discord.",
  discord_taken: "This Discord account is already linked to a GrowID. Use /unlink first.",
  unlinked: "Your Discord account is no longer linked.",
  not_linked: "Your Discord account is not linked. Get a code on the website (Settings > Discord) and use /link.",
  not_found: "Nothing found.",
  site_down: "The website did not answer. Try again in a minute.",
  done: "Done.",
  setup_done: (r) => `Setup finished: ${r.roles} role(s), ${r.channels} channel(s), ${r.emojis} emoji(s) and ${r.stickers ?? 0} sticker(s) made, ${r.moved} channel(s) renamed or moved.${r.notes.length ? `\nNotes:\n- ${r.notes.slice(0, 10).join("\n- ")}` : ""}`,
  setup_owner: "Only the server owner can run /setup.",
  slow_down: "Slow down - one command every 3 seconds.",
  no_players: "Nobody is online right now.",
  staff_only: "Only staff can do that.",
};

const TR = {
  linked: (growId) => `**${growId}** ile bağlandı. Rollerin artık oyun hesabını takip ediyor.`,
  invalid_code: "Bu kod geçersiz. Sitede yenisini al: Ayarlar > Discord.",
  expired: "Bu kodun süresi doldu. Sitede yenisini al: Ayarlar > Discord.",
  discord_taken: "Bu Discord hesabı zaten bir GrowID'ye bağlı. Önce /unlink kullan.",
  unlinked: "Discord hesabının bağlantısı kaldırıldı.",
  not_linked: "Discord hesabın bağlı değil. Sitede kod al (Ayarlar > Discord) ve /link kullan.",
  not_found: "Bir şey bulunamadı.",
  site_down: "Site cevap vermedi. Bir dakika sonra tekrar dene.",
  done: "Tamam.",
  setup_done: (r) => `Kurulum bitti: ${r.roles} rol, ${r.channels} kanal, ${r.emojis} emoji ve ${r.stickers ?? 0} çıkartma eklendi, ${r.moved} kanal yeniden adlandırıldı veya taşındı.${r.notes.length ? `\nNotlar:\n- ${r.notes.slice(0, 10).join("\n- ")}` : ""}`,
  setup_owner: "/setup komutunu sadece sunucu sahibi kullanabilir.",
  slow_down: "Biraz yavaş - 3 saniyede bir komut.",
  no_players: "Şu an kimse çevrimiçi değil.",
  staff_only: "Bunu sadece yetkililer yapabilir.",
};

export function text(locale) {
  return String(locale ?? "").toLowerCase().startsWith("tr") ? TR : EN;
}
