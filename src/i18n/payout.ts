export function payoutCalculatorLabels(locale: string) {
  if (locale === "tr") return {
    quote: "Çekim hesabı",
    gross: "Bakiyenden düşülecek",
    fee: "Çekim kesintisi",
    net: "Eline geçecek net tutar",
    equivalent: "OldToken karşılığı",
    balance: "Kullanılabilir bakiyen",
    remaining: "Çekim sonrası bakiyen",
    minimum: "Çekim için en az {min} OT ve tam sayı gir.",
    insufficient: "Bu tutar kullanılabilir bakiyeni aşıyor. Çekim için tutarı azalt.",
    empty: "Kesintiyi ve net tutarı görmek için çekmek istediğin OldToken miktarını gir.",
  };
  return {
    quote: "Withdrawal calculation",
    gross: "Deducted from your balance",
    fee: "Withdrawal fee",
    net: "Net amount you receive",
    equivalent: "OldToken equivalent",
    balance: "Available balance",
    remaining: "Balance after withdrawal",
    minimum: "Enter a whole number of at least {min} OT to withdraw.",
    insufficient: "This amount exceeds your available balance. Enter a smaller withdrawal amount.",
    empty: "Enter the OldToken amount to see the fee and net payment.",
  };
}
