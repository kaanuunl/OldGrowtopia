"""
Cuts the game's name-tag font (interface/font_century_gothic_big.rtfont) into a glyph sheet for the site.

    python3 scripts/extract-game-font.py <assets-folder>

The assets folder is a Growtopia client's assets (the Android work copy:
OldGrowtopia-dosyalari/calisma/android-apk/work/apk/assets). An .rtfont is RTPACK (zlib) around
RTFONT: a 152-byte header, 32-byte character records (sheet x/y, size, offset, advance) for
firstChar..lastChar, 8-byte colour states, then the RTTXTR sheet. Output: public/fonts/gt-name.png
(printable ASCII only - GrowIDs are letters and digits) and src/lib/game-font.json (the metrics
src/components/game-name.tsx draws with).
"""
import json
import os
import struct
import sys
import tempfile
import zlib
import importlib.util

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("nav", os.path.join(ROOT, "scripts", "extract-nav-icons.py"))
nav = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nav)


def main():
    raw = open(os.path.join(sys.argv[1], "interface", "font_century_gothic_big.rtfont"), "rb").read()
    d = zlib.decompress(raw[32:]) if raw[:6] == b"RTPACK" else raw
    assert d[:6] == b"RTFONT"
    _spacing, line_h, _ls, _sx, _sy, first, last, blank, _states, _kern = struct.unpack_from("<10h", d, 8)
    start = d.find(b"RTTXTR")
    with tempfile.NamedTemporaryFile(suffix=".rttex", delete=False) as f:
        f.write(d[start:])
    sheet = nav.decode(f.name)
    os.unlink(f.name)

    glyphs, x = {}, 1
    tiles = []
    for c in range(33, 127):
        o = 152 + (c - first) * 32
        bx, by, w, h, ox, oy = struct.unpack_from("<6h", d, o)
        adv = struct.unpack_from("<h", d, o + 28)[0]
        if w <= 0 or h <= 0:
            continue
        tiles.append((c, sheet.crop((bx, by, bx + w, by + h)), w, h, ox, oy, adv))
    height = max(t[3] for t in tiles) + 2
    out = Image.new("RGBA", (sum(t[2] + 2 for t in tiles) + 1, height), (0, 0, 0, 0))
    for c, img, w, h, ox, oy, adv in tiles:
        out.paste(img, (x, 1))
        glyphs[chr(c)] = [x, 1, w, h, ox, oy, adv]
        x += w + 2
    out.save(os.path.join(ROOT, "public", "fonts", "gt-name.png"), optimize=True)
    meta = {"lineHeight": line_h, "space": blank, "width": out.width, "height": out.height, "glyphs": glyphs}
    json.dump(meta, open(os.path.join(ROOT, "src", "lib", "game-font.json"), "w"), separators=(",", ":"))
    print(f"{len(glyphs)} glyphs, sheet {out.width}x{out.height}, line height {line_h}")


if __name__ == "__main__":
    main()
