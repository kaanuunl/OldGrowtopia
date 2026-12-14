/** Labels of the crypto pickers (top-up, withdrawal, the founder's list). Turkish and English; other languages read English. */
export function cryptoLabels(locale: string) {
  if (locale === "tr") return {
    coin: "Kripto",
    network: "Ağ",
    address: "Cüzdan adresin",
    addressBad: "Bu adres seçtiğin ağa ait görünmüyor.",
    addressOk: "Adres biçimi bu ağa uygun.",
    sendTo: "Bu adrese gönder",
    copy: "Kopyala",
    copied: "Kopyalandı",
    none: "Şu an açık bir yöntem yok.",
    wrongNetwork: "Yalnızca seçtiğin ağda gönder; başka ağdan gelen ödeme kaybolur.",
    methodsTitle: "Kripto yöntemleri",
    colDeposit: "Yatırma",
    colWithdraw: "Çekme",
    colAddress: "Senin adresin (yatırma)",
    save: "Kaydet",
  };
  return {
    coin: "Crypto",
    network: "Network",
    address: "Your wallet address",
    addressBad: "This address doesn't look like it belongs to the chosen network.",
    addressOk: "The address format fits this network.",
    sendTo: "Send to this address",
    copy: "Copy",
    copied: "Copied",
    none: "No method is open right now.",
    wrongNetwork: "Send only on the chosen network; a payment from another network is lost.",
    methodsTitle: "Crypto methods",
    colDeposit: "Top-up",
    colWithdraw: "Withdraw",
    colAddress: "Your address (top-up)",
    save: "Save",
  };
}
export type CryptoLabels = ReturnType<typeof cryptoLabels>;
