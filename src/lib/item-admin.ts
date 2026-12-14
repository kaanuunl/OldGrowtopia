/** Shared by the OldPricer item editor (components/item-editor) and its actions (lib/item-admin-actions). */

/** The catalogue's categories (items.dat import), in the price list's order. */
export const ITEM_CATEGORIES = [
  "Block", "Background", "Seed", "Hat", "Face", "Clothing", "Hand", "Back", "Feet", "Wings", "Weapon", "Pet", "Machine", "Lock",
] as const;

export const MAX_IMAGE_BYTES = 256 * 1024;

/** The picture's type from its first bytes (never from the file name): PNG, GIF, WebP, JPEG; null otherwise (SVG etc.). */
export function imageMimeOf(data: Uint8Array): string | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => data[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  return null;
}

/** "Golden Pickaxe" -> "golden-pickaxe" (the item page's address). */
export function slugFor(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
