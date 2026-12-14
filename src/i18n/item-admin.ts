import type { Locale } from "@/i18n/config";

/* OldPricer item editing (staff): the editor on an item page and the "Add item" page. */
const en = {
  editTitle: "Edit item",
  editNote: "Staff only. What you change here stays: the catalogue update no longer overwrites this item.",
  addTitle: "Add an item",
  addNote: "Staff only. The new item starts without a price; set it under Price governance on its page.",
  addButton: "Add item",
  name: "Name",
  category: "Category",
  rarity: "Rarity (0-999)",
  description: "Description",
  gameId: "Game item ID (optional)",
  picture: "Picture",
  keep: "Keep the current picture",
  fromGame: "The game sprite of an item ID",
  upload: "Upload a picture (PNG, GIF, WebP or JPEG, up to 256 KB)",
  spriteId: "Item ID",
  save: "Save",
  create: "Add the item",
  saving: "Saving...",
  saved: "Item saved.",
  noPermission: "Only staff can edit items.",
  notFound: "That item no longer exists.",
  invalid: "Check the fields: a name of 1-60 characters, a category, a rarity of 0-999 and a description of up to 500 characters.",
  imageBad: "That file is not a PNG, GIF, WebP or JPEG picture.",
  imageBig: "The picture is larger than 256 KB.",
  gameIdBad: "The item ID must be a number from 0 to 65535.",
  gameIdTaken: "Another item already has that game item ID.",
};

const tr: typeof en = {
  editTitle: "Eşyayı düzenle",
  editNote: "Yalnızca yetkililer. Burada değiştirdiğin kalıcıdır: katalog güncellemesi bu eşyanın üzerine artık yazmaz.",
  addTitle: "Eşya ekle",
  addNote: "Yalnızca yetkililer. Yeni eşya fiyatsız başlar; fiyatını kendi sayfasındaki Fiyat yönetimi bölümünden belirle.",
  addButton: "Eşya ekle",
  name: "Ad",
  category: "Kategori",
  rarity: "Nadirlik (0-999)",
  description: "Açıklama",
  gameId: "Oyundaki eşya ID'si (isteğe bağlı)",
  picture: "Görsel",
  keep: "Mevcut görseli koru",
  fromGame: "Bir eşya ID'sinin oyundaki görseli",
  upload: "Görsel yükle (PNG, GIF, WebP veya JPEG, en fazla 256 KB)",
  spriteId: "Eşya ID",
  save: "Kaydet",
  create: "Eşyayı ekle",
  saving: "Kaydediliyor...",
  saved: "Eşya kaydedildi.",
  noPermission: "Eşyaları yalnızca yetkililer düzenleyebilir.",
  notFound: "Bu eşya artık yok.",
  invalid: "Alanları kontrol et: 1-60 karakter ad, bir kategori, 0-999 nadirlik ve en fazla 500 karakter açıklama.",
  imageBad: "Bu dosya PNG, GIF, WebP veya JPEG görseli değil.",
  imageBig: "Görsel 256 KB'tan büyük.",
  gameIdBad: "Eşya ID'si 0 ile 65535 arasında bir sayı olmalı.",
  gameIdTaken: "Bu oyun eşya ID'si başka bir eşyada kayıtlı.",
};

export type ItemAdminLabels = typeof en;
export function itemAdminLabels(locale: Locale): ItemAdminLabels {
  return locale === "tr" ? tr : en;
}
