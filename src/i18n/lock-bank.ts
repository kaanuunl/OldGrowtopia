import type { Locale } from "@/i18n/config";

/* The World Lock Bank card (components/lock-bank-card.tsx, src/lib/lock-bank.ts). */
const en = {
  title: "World Lock Bank",
  note: "Your backpack holds at most 200 of each lock: keep the rest in the bank and take them out whenever you need them. In the game: wrench yourself > World Lock Bank.",
  backpack: "In your backpack",
  bank: "In the bank",
  room: "Room left in your backpack",
  amount: "Amount",
  deposit: "Put into the bank",
  withdraw: "Take into the backpack",
  working: "Moving...",
  invalid: "Enter a whole amount.",
  notInWallet: "You don't have that many locks in your backpack.",
  notInBank: "The bank doesn't hold that many locks.",
  full: "Your backpack can't take that many: it holds at most 200 of each lock.",
  failed: "That could not be done right now. Try again.",
  deposited: "{n} World Locks are in the bank now.",
  withdrew: "{n} World Locks are on their way into your backpack.",
};

const tr: typeof en = {
  title: "World Lock Bank",
  note: "Çantan her kilitten en fazla 200 tane taşır: fazlasını bankada tut, gerektiğinde çantana al. Oyunda: kendine anahtar > World Lock Bank.",
  backpack: "Çantanda",
  bank: "Bankada",
  room: "Çantanda kalan yer",
  amount: "Miktar",
  deposit: "Bankaya koy",
  withdraw: "Çantaya al",
  working: "Taşınıyor...",
  invalid: "Tam sayı bir miktar gir.",
  notInWallet: "Çantanda bu kadar kilit yok.",
  notInBank: "Bankada bu kadar kilit yok.",
  full: "Çantan bu kadarını alamaz: her kilitten en fazla 200 tane taşır.",
  failed: "Şu an yapılamadı. Tekrar dene.",
  deposited: "{n} World Lock artık bankada.",
  withdrew: "{n} World Lock çantana geliyor.",
};

export type LockBankLabels = typeof en;
export function lockBankLabels(locale: Locale): LockBankLabels {
  return locale === "tr" ? tr : en;
}
