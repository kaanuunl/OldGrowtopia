"""
Cuts every item's icon (seeds excepted) out of the game's texture sheets.

    python3 scripts/extract-item-icons.py <texture-folder>

The texture folder is a Growtopia client's assets/game (the Android work copy:
OldGrowtopia-dosyalari/calisma/android-apk/work/apk/assets/game). Cells come from
prisma/items.generated.json (textureFile / textureX / textureY, 32-pixel tiles).
Output: public/items/id/<itemId>.png, 32 x 32 (the site enlarges it pixelated).

A tiling block's inventory icon is not its first cell: the block standing alone is (+4, +1) in a
smart-edge set (Dirt: grass on top, rounded on every side), the last of four in horizontal,
vertical and clinging sets (+3), and (+7, +1) in an outer-edge set (Lava); scripts/item-storage.json
(scripts/item-storage.mjs) says which set an item has. A small sprite (clothes sit in a corner of
their cell) is cut out and enlarged by a whole factor to fill the icon.
OldPricer, the market and OldDice's item cases show them (src/components/item-icon.tsx).
"""
import json
import os
import sys
import importlib.util

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("nav", os.path.join(ROOT, "scripts", "extract-nav-icons.py"))
nav = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nav)


# items.dat storageType -> the cell of the block standing alone, from the first cell
ALONE = {2: (4, 1), 3: (3, 0), 4: (3, 0), 5: (7, 1), 7: (3, 0), 8: (3, 0), 9: (3, 0), 10: (3, 0)}


def fit(cell):
    """A small sprite cut out and enlarged by a whole factor, centred in 32 x 32."""
    box = cell.getbbox()
    if not box:
        return cell
    art = cell.crop(box)
    k = max(1, 32 // max(art.width, art.height))
    if k > 1:
        art = art.resize((art.width * k, art.height * k), Image.NEAREST)
    out = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    out.paste(art, ((32 - art.width) // 2, (32 - art.height) // 2))
    return out


def main():
    src = sys.argv[1]
    storage = {}
    for kind, ids in json.load(open(os.path.join(ROOT, "scripts", "item-storage.json"))).items():
        for i in ids:
            storage[i] = int(kind)
    out = os.path.join(ROOT, "public", "items", "id")
    os.makedirs(out, exist_ok=True)
    items = json.load(open(os.path.join(ROOT, "prisma", "items.generated.json")))
    sheets, done, skipped = {}, 0, 0
    for it in items:
        if it["name"].lower().endswith(" seed"):
            continue
        tf, x, y = it.get("textureFile"), it.get("textureX"), it.get("textureY")
        if not tf or x is None or y is None:
            skipped += 1
            continue
        dx, dy = ALONE.get(storage.get(it["itemId"], 1), (0, 0))
        x, y = x + dx, y + dy
        if tf not in sheets:
            try:
                sheets[tf] = nav.decode(os.path.join(src, tf))
            except Exception:
                sheets[tf] = None
        sheet = sheets[tf]
        if sheet is None or (x + 1) * 32 > sheet.width or (y + 1) * 32 > sheet.height:
            skipped += 1
            continue
        cell = sheet.crop((x * 32, y * 32, x * 32 + 32, y * 32 + 32))
        if not cell.getbbox():
            skipped += 1
            continue
        fit(cell).save(os.path.join(out, f"{it['itemId']}.png"), optimize=True)
        done += 1
    print(f"{done} icons, {skipped} skipped")


if __name__ == "__main__":
    main()
