/** The World Lock wallet is the backpack: at most 200 of each lock. Turkish and English; other languages read English. */
export function walletFull(locale: string) {
  return locale === "tr"
    ? "Çantan dolu: bir kilitten en fazla 200 taşınabilir (en çok 200 BGL + 200 DL + 200 WL)."
    : "Your backpack is full: at most 200 of each lock (200 BGL + 200 DL + 200 WL).";
}
