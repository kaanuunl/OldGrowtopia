import type { Locale } from "@/i18n/config";

/* Economy census (/panel/admin/census) - every staff member. */
const en = {
  title: "Economy census",
  note: "Live from the game database: every backpack and every item dropped in a world. Refreshes every 15 seconds; online players' backpacks are at most a few seconds behind. Placed blocks are not counted.",
  updated: "Counted at {time}",
  unavailable: "The game database could not be read. The numbers come back when it answers.",
  gemsHeld: "Gems held by players",
  gemsOnFloors: "Gems dropped in worlds",
  gemsTotal: "Gems in total",
  accounts: "Accounts",
  online: "Online now",
  worlds: "Worlds",
  lockedWorlds: "Locked worlds",
  loadedWorlds: "Worlds loaded now",
  busyWorlds: "Worlds with players now",
  locks: "Locks",
  locksValue: "All locks as World Locks",
  items: "Items",
  itemKinds: "{n} different items",
  search: "Search an item or an ID",
  colItem: "Item",
  colBackpacks: "In backpacks",
  colFloors: "Dropped",
  colTotal: "Total",
  colHolders: "Players",
  none: "No item matches.",
  more: "Showing {shown} of {total}. Search to narrow it down.",
  sortBy: "Sort by",
  serverDown: "The game server is offline: online counts are from its last heartbeat.",
};

const tr: typeof en = {
  title: "Ekonomi sayımı",
  note: "Oyun veritabanından canlı: tüm sırt çantaları ve world'lerde yere atılmış tüm eşyalar. 15 saniyede bir yenilenir; çevrimiçi oyuncuların çantaları en fazla birkaç saniye geriden gelir. Yerleştirilmiş bloklar sayılmaz.",
  updated: "Sayım zamanı: {time}",
  unavailable: "Oyun veritabanı okunamadı. Yanıt verdiğinde sayılar geri gelir.",
  gemsHeld: "Oyuncuların gem'leri",
  gemsOnFloors: "World'lerde yerdeki gem'ler",
  gemsTotal: "Toplam gem",
  accounts: "Hesap",
  online: "Şu an çevrimiçi",
  worlds: "World",
  lockedWorlds: "Kilitli world",
  loadedWorlds: "Şu an yüklü world",
  busyWorlds: "Şu an oyuncu olan world",
  locks: "Kilitler",
  locksValue: "Tüm kilitler World Lock olarak",
  items: "Eşyalar",
  itemKinds: "{n} farklı eşya",
  search: "Eşya adı veya ID ara",
  colItem: "Eşya",
  colBackpacks: "Çantalarda",
  colFloors: "Yerde",
  colTotal: "Toplam",
  colHolders: "Oyuncu",
  none: "Eşleşen eşya yok.",
  more: "{total} eşyanın {shown} tanesi gösteriliyor. Daraltmak için ara.",
  sortBy: "Sırala",
  serverDown: "Oyun sunucusu kapalı: çevrimiçi sayıları son sinyalinden.",
};

export type CensusLabels = typeof en;
export function censusLabels(locale: Locale): CensusLabels {
  return locale === "tr" ? tr : en;
}
