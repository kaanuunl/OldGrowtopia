/** Hints under the staff overview's server, attention and tools rows (English and Turkish, English for the other languages). */
export function staffSectionLabels(locale: string) {
  if (locale === "tr") return {
    serverHint: "Durum, çevrimiçi oyuncular, dünyalar ve son sinyal",
    attentionHint: "Ödemeler, şüpheli olaylar, otomatik banlar ve destek talepleri",
    toolsHint: "Güvenlik, kritik işlemler, ödemeler ve destek",
  };
  return {
    serverHint: "State, players online, worlds and the last heartbeat",
    attentionHint: "Payments, suspicious events, auto-bans and support tickets",
    toolsHint: "Security, critical operations, payments and support",
  };
}
