"""
Cuts the side menu's item icons out of the game's texture sheets.

    python3 scripts/extract-nav-icons.py <texture-folder>

The side menu (src/components/side-nav.tsx) shows a Growtopia item next to each
page: a Door for "How to connect", a Wrench for Settings, a Dice Block for
OldDice. The texture folder is a Growtopia client's assets/game folder (the
Android client's work copy has one: OldGrowtopia-dosyalari/calisma/android-apk/
work/apk/assets/game). Coordinates are the items.dat values (textureFile /
textureX / textureY in 32-pixel tiles), as in prisma/items.generated.json.

Output: public/nav/<name>.png - empty margins cut off, centred on a square and
enlarged by a whole factor to at least 64 pixels (no smoothing), the same as
scripts/extract-currency-icons.mjs does for the currencies. Needs Pillow.
"""
import math
import os
import struct
import sys
import zlib

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TILE = 32
MIN_OUT = 64

# name, item id, sheet, column, row
ICONS = [
    ("overview", 658, "tiles_page1.rttex", 22, 8),      # Bulletin Board
    ("worlds", 242, "tiles_page1.rttex", 0, 12),        # World Lock
    ("inventory", 448, "player_back.rttex", 7, 0),      # Backpack
    ("social", 11138, "tiles_page15.rttex", 5, 25),     # Friends Entrance
    ("listings", 1430, "tiles_page2.rttex", 28, 17),    # Shop Sign
    ("activity", 1482, "tiles_page2.rttex", 27, 22),    # Wall Clock
    ("quests", 1790, "tiles_page3.rttex", 1, 5),        # Legendary Wizard
    ("billing", 1486, "tiles_page2.rttex", 28, 22),     # Growtoken
    ("settings", 32, "tiles_page1.rttex", 31, 1),       # Wrench
    ("prices", 6016, "tiles_page11.rttex", 0, 0),       # GrowScan 9000 (OldPricer)
    ("market", 2978, "tiles_page4.rttex", 10, 9),       # Vending Machine
    ("games", 456, "tiles_page1.rttex", 11, 5),         # Dice Block
    ("connect", 12, "tiles_page1.rttex", 14, 1),        # Door
    ("news", 2480, "tiles_page3.rttex", 11, 15),        # Megaphone
    ("faq", 20, "tiles_page1.rttex", 21, 0),            # Sign
    # Staff rows
    ("security", 1436, "tiles_page2.rttex", 28, 20),    # Security Camera (suspicious activity)
    ("critical", 1432, "tiles_page2.rttex", 28, 18),    # Exclamation Sign (critical actions)
    ("payments", 1008, "tiles_page2.rttex", 16, 5),     # ATM Machine (payment approvals)
    ("logs", 1752, "tiles_page3.rttex", 7, 0),          # Guestbook (logs)
    ("backups", 8878, "tiles_page14.rttex", 24, 1),     # Safe Vault (backups)
    ("visits", 13816, "tiles_page16.rttex", 27, 10),    # Trade-Scan (visits)
    # The floating buttons at the bottom right
    ("support", 3898, "tiles_page6.rttex", 8, 11),      # Telephone (live support)
    ("chat", 11230, "tiles_page15.rttex", 9, 24),       # Locke's Megaphone (public chat)
    # The site's general icons (src/components/icon.tsx draws these instead of line icons)
    ("i-search", 6016, "tiles_page11.rttex", 0, 0),  # GrowScan 9000
    ("i-upload", 1006, "tiles_page2.rttex", 24, 17),  # Blue Mailbox
    ("i-trash", 6068, "tiles_page10.rttex", 15, 15),  # Dumpster
    ("i-info", 20, "tiles_page1.rttex", 21, 0),  # Sign
    ("i-warning", 28, "tiles_page1.rttex", 23, 0),  # Danger Sign
    ("i-question", 120, "tiles_page1.rttex", 21, 1),  # Mystery Block
    ("i-clock", 1482, "tiles_page2.rttex", 27, 22),  # Wall Clock
    ("i-player", 1420, "tiles_page2.rttex", 24, 18),  # Mannequin
    ("i-users", 11138, "tiles_page15.rttex", 5, 25),  # Friends Entrance
    ("i-chat", 11230, "tiles_page15.rttex", 9, 24),  # Locke's Megaphone
    ("i-headset", 3898, "tiles_page6.rttex", 8, 11),  # Telephone
    ("i-mail", 656, "tiles_page1.rttex", 20, 8),  # Mailbox
    ("i-star", 11538, "tiles_page15.rttex", 16, 18),  # Royal Wishing Star
    ("i-shield", 7682, "player_cosmetics1.rttex", 16, 1),  # Dragon Warrior's Shield - Diamond
    ("i-crown", 4820, "player_hairhair2.rttex", 0, 7),  # Phoenix Crown
    ("i-token", 1486, "tiles_page2.rttex", 28, 22),  # Growtoken
    ("i-pack", 1390, "tiles_page2.rttex", 24, 16),  # Holiday Gift Box
    ("i-tag", 1430, "tiles_page2.rttex", 28, 17),  # Shop Sign
    ("i-chart", 6016, "tiles_page11.rttex", 0, 0),  # GrowScan 9000
    ("i-trend", 6016, "tiles_page11.rttex", 0, 0),  # GrowScan 9000
    ("i-world", 3802, "tiles_page6.rttex", 10, 9),  # Globe
    ("i-globe", 3802, "tiles_page6.rttex", 10, 9),  # Globe
    ("i-lock", 202, "tiles_page1.rttex", 0, 9),  # Small Lock
    ("i-unlock", 1424, "tiles_page2.rttex", 27, 18),  # World Key
    ("i-door", 12, "tiles_page1.rttex", 14, 1),  # Door
    ("i-key", 1424, "tiles_page2.rttex", 27, 18),  # World Key
    ("i-seed", 228, "tiles_page1.rttex", 6, 2),  # Grow Spray Fertilizer
    ("i-wrench", 32, "tiles_page1.rttex", 31, 1),  # Wrench
    ("i-sign", 20, "tiles_page1.rttex", 21, 0),  # Sign
    ("i-gear", 3258, "tiles_page5.rttex", 6, 0),  # Steam Gear
    ("i-footprints", 13816, "tiles_page16.rttex", 27, 10),  # Trade-Scan
    ("i-target", 4922, "tiles_page8.rttex", 0, 9),  # Target
    ("i-sun", 932, "tiles_page2.rttex", 29, 2),  # Weather Machine - Sunny
    ("i-moon", 934, "tiles_page2.rttex", 29, 1),  # Weather Machine - Night
    ("i-rain", 984, "tiles_page2.rttex", 29, 4),  # Weather Machine - Rainy City
    ("i-snow", 1364, "tiles_page2.rttex", 29, 6),  # Weather Machine - Snowy
    ("i-sunset", 3252, "tiles_page5.rttex", 0, 3),  # Weather Machine - Snowy Night
    ("i-mobile", 2208, "tiles_page3.rttex", 15, 6),  # Phone Booth
    ("i-desktop", 10568, "tiles_page15.rttex", 20, 9),  # Retro Computer
    ("i-robot", 2950, "tiles_page4.rttex", 0, 11),  # Robotic Lock
    ("i-rocket", 1750, "tiles_page3.rttex", 0, 3),  # Weather Machine - Warp Speed
    ("i-bolt", 7202, "gd_page2.rttex", 6, 15),  # Storm Cloud
    ("i-balloon", 338, "tiles_page1.rttex", 12, 3),  # Das Red Balloon
    ("i-wave", 12900, "gd_page3.rttex", 27, 22),  # Welcome To Growtopia Sign
    ("i-image", 3528, "tiles_page5.rttex", 15, 11),  # Painting Easel
    ("i-file", 2918, "tiles_page4.rttex", 15, 5),  # Cryptic Scroll
    ("i-book", 550, "tiles_page1.rttex", 27, 5),  # Bookcase
    # The top bar
    ("cart", 5306, "tiles_page9.rttex", 2, 13),         # Black Friday Cart - Bronze
    ("bell", 9126, "tiles_page14.rttex", 22, 10),       # Dinner Bell (notifications)
    # OldDice: the "no animations" switch
    ("instant", 1750, "tiles_page3.rttex", 0, 3),       # Weather Machine - Warp Speed
]


def decode(path):
    """RTTEX -> RGBA image, top row first (RTPACK = zlib around RTTXTR; pixels stored bottom row first)."""
    buf = open(path, "rb").read()
    if buf[:6] == b"RTPACK":
        buf = zlib.decompress(buf[32:])
    if buf[:6] != b"RTTXTR":
        raise ValueError(f"{path}: not an RTTXTR texture")
    height, width, fmt = struct.unpack_from("<iii", buf, 8)
    channels = 4 if buf[28] else 3
    if fmt != 5121 or buf[29]:
        raise ValueError(f"{path}: unsupported texture format {fmt}")
    size = width * height * channels
    data = buf[124:124 + size]
    if len(data) != size:
        raise ValueError(f"{path}: truncated pixel data")
    img = Image.frombytes("RGBA" if channels == 4 else "RGB", (width, height), data).convert("RGBA")
    return img.transpose(Image.FLIP_TOP_BOTTOM)


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, ".cache", "growtopia", "game")
    out = os.path.join(ROOT, "public", "nav")
    os.makedirs(out, exist_ok=True)
    sheets = {}
    for name, item, sheet, x, y in ICONS:
        if sheet not in sheets:
            sheets[sheet] = decode(os.path.join(src, sheet))
        tile = sheets[sheet].crop((x * TILE, y * TILE, (x + 1) * TILE, (y + 1) * TILE))
        box = tile.getbbox()
        if not box:
            raise ValueError(f"{name}: the tile is empty")
        art = tile.crop(box)
        side = max(art.width, art.height)
        square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        square.paste(art, ((side - art.width) // 2, (side - art.height) // 2))
        scale = math.ceil(MIN_OUT / side)
        square.resize((side * scale, side * scale), Image.NEAREST).save(os.path.join(out, f"{name}.png"), optimize=True)
        print(f"{name}.png <- item {item} {sheet} ({x}, {y}), {art.width}x{art.height} px, x{scale}")


if __name__ == "__main__":
    main()
