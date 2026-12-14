"""
Cuts the in-game store's button pictures for the OldToken packs sold on the site.

    python3 scripts/extract-store-art.py <assets-folder>

The assets folder is a Growtopia client's assets (the Android work copy:
OldGrowtopia-dosyalari/calisma/android-apk/work/apk/assets). Store buttons are 256 x 160 cells in
interface/large/store_buttons/store_buttons*.rttex, at the column/row the store page names
(server/include/action/store.cpp). Output: public/store/<product id>.png (src/lib/premium.ts).
"""
import os
import sys
import importlib.util

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("nav", os.path.join(ROOT, "scripts", "extract-nav-icons.py"))
nav = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nav)

W, H = 256, 160
ART = [
    ("royal_pass", "store_buttons37", 4, 2),
    ("dungeon_pass", "store_buttons42", 1, 5),
    ("scrolls_pack", "store_buttons42", 2, 1),
    ("road_to_glory", "store_buttons30", 0, 0),
    ("gems_abundance", "store_buttons37", 2, 1),
    ("gems_bounty", "store_buttons34", 0, 6),
    ("gems_rain", "store_buttons", 1, 5),
    ("gems_fountain", "store_buttons2", 0, 2),
    ("gems_chest", "store_buttons", 0, 5),
    ("365d", "store_buttons28", 0, 2),
]


def main():
    src = os.path.join(sys.argv[1], "interface", "large", "store_buttons")
    out = os.path.join(ROOT, "public", "store")
    os.makedirs(out, exist_ok=True)
    sheets = {}
    for pid, sheet, x, y in ART:
        if sheet not in sheets:
            sheets[sheet] = nav.decode(os.path.join(src, f"{sheet}.rttex"))
        sheets[sheet].crop((x * W, y * H, (x + 1) * W, (y + 1) * H)).save(os.path.join(out, f"{pid}.png"), optimize=True)
        print(pid)


if __name__ == "__main__":
    main()
