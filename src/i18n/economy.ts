export function economyLabels(locale: string) {
  if (locale === "tr") return {
    rate: "1 OldToken = 1 € = 1 BGL = 100 DL = 10.000 WL = 20.000.000 gem",
    topup: "En az 5 OldToken (5 €) yükleyebilirsin. Oyun içi alışverişler 0,01 OldToken’dan başlar; 0,20 gibi küsuratlı tutarlar kabul edilir.",
    custom: "Tutarını kendin seç", amount: "Harcanacak OldToken", currency: "Alacağın para birimi",
    destination: "WL, DL ve BGL paketleri site market cüzdanına WL olarak eklenir. Gemler oyunda bir dünyaya girdiğinde teslim edilir.",
    invalid: "0,01 adımlarla bir tutar gir. İşlem başına en çok 100 OT değerinde WL veya 5 OT değerinde gem alınabilir.",
    pending: "Gem siparişin alındı; teslimat sıraya eklendi. Oyunda bir dünyaya girdiğinde hesabına işlenir.",
    rules: "Sabit oran uygulanır. OldToken paketleri en az 5 OT, bonus 0 ve EUR fiyatı token miktarına eşit olmalıdır. Oyun parası fiyatları iki ondalığa kadar girilebilir ve yukarıdaki oranla eşleşmelidir.",
  };
  return {
    rate: "1 OldToken = €1 = 1 BGL = 100 DL = 10,000 WL = 20,000,000 gems",
    topup: "Minimum top-up: 5 OldToken (€5). In-game purchases start at 0.01 OldToken; fractional amounts such as 0.20 are accepted.",
    custom: "Choose your amount", amount: "OldToken to spend", currency: "Currency to receive",
    destination: "WL, DL and BGL packs credit your website market wallet in WL. Gems are delivered when you enter a world in the game.",
    invalid: "Use increments of 0.01. Each purchase is limited to 100 OT of WL or 5 OT of gems.",
    pending: "Gem order received and queued for delivery. Enter a world in the game to receive it.",
    rules: "Fixed rates apply. Top-up packs must contain at least 5 OT, with zero bonus and the same EUR price as token count. In-game currency prices accept up to two decimals and must match the rate above.",
  };
}
