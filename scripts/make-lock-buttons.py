"""
Makes the market's World Lock / Diamond Lock / Blue Gem Lock pictures in the game's current store button look.

    python3 scripts/make-lock-buttons.py <assets-folder>

The game's store has no Diamond Lock or Blue Gem Lock button, so all three are drawn the same way on the
frame and green sparkle band of a current store button (the Royal Grow Pass, store_buttons37.rttex 4|2):
the picture area is redrawn with rays in the lock's colours, a glow, the lock sprite large with a white
halo and sparkles, and the title in the client's Century Gothic Bold (public/fonts/gt-name.png,
src/lib/game-font.json) with the store's black outline and shadow. The assets folder is a Growtopia
client's assets (the Android work copy: OldGrowtopia-dosyalari/calisma/android-apk/work/apk/assets).
Output: public/store/lock-wl.png, lock-dl.png, lock-bgl.png (components/exchange-shop.tsx).
"""
import importlib.util
import json
import math
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("nav", os.path.join(ROOT, "scripts", "extract-nav-icons.py"))
nav = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nav)

W, H = 256, 160
ART = (6, 7, 248, 120)  # @note the picture area inside the Royal Grow Pass frame (x0, y0, x1, y1), the band below
LOCKS = [
    # name, item, title, ray colours (dark, light), glow
    ("lock-wl", 242, "World Lock", ((235, 150, 20), (255, 205, 60)), (255, 248, 190)),
    ("lock-dl", 1796, "Diamond Lock", ((40, 170, 230), (120, 220, 255)), (235, 252, 255)),
    ("lock-bgl", 7188, "Blue Gem Lock", ((20, 70, 200), (60, 130, 245)), (175, 215, 255)),
]

FONT = json.load(open(os.path.join(ROOT, "src", "lib", "game-font.json")))
ATLAS = Image.open(os.path.join(ROOT, "public", "fonts", "gt-name.png")).convert("RGBA")


def text_mask(text: str, scale: float) -> Image.Image:
    """The text's alpha mask in the game font, `scale` x its 36-unit em."""
    glyphs = FONT["glyphs"]
    width = sum(glyphs[c][6] if c in glyphs else FONT["space"] for c in text) + 8
    mask = Image.new("L", (width, FONT["lineHeight"] + 8), 0)
    x = 4
    for c in text:
        if c not in glyphs:
            x += FONT["space"]
            continue
        gx, gy, w, h, ox, oy, adv = glyphs[c]
        glyph = ATLAS.crop((gx, gy, gx + w, gy + h)).getchannel("A")
        mask.paste(ImageChops.lighter(mask.crop((x + ox, 4 + oy, x + ox + w, 4 + oy + h)), glyph), (x + ox, 4 + oy))
        x += adv
    mask = mask.crop(mask.getbbox())
    return mask.resize((max(1, round(mask.width * scale)), max(1, round(mask.height * scale))), Image.LANCZOS)


def draw_text(canvas: Image.Image, text: str, scale: float, top: int, outline: int, max_width: int) -> int:
    """White text with the store's black outline and drop shadow, centred; returns the bottom y."""
    mask = text_mask(text, scale)
    if mask.width > max_width:
        mask = mask.resize((max_width, round(mask.height * max_width / mask.width)), Image.LANCZOS)
    pad = outline + 3
    big = Image.new("L", (mask.width + pad * 2, mask.height + pad * 2), 0)
    big.paste(mask, (pad, pad))
    ring = big.filter(ImageFilter.MaxFilter(outline * 2 + 1))
    x = (W - big.width) // 2
    canvas.paste(Image.new("RGBA", big.size, (0, 0, 0, 160)), (x + outline, top + outline + 1), ring)
    canvas.paste(Image.new("RGBA", big.size, (0, 0, 0, 255)), (x, top), ring)
    canvas.paste(Image.new("RGBA", big.size, (255, 255, 255, 255)), (x, top), big)
    return top + big.height


def rays(size, centre, dark, light, glow) -> Image.Image:
    """Store-style sunburst: alternating rays around `centre`, a soft glow in the middle."""
    w, h = size
    img = Image.new("RGBA", size, dark + (255,))
    d = ImageDraw.Draw(img)
    cx, cy = centre
    n = 18
    r = max(w, h) * 2
    for i in range(0, n * 2, 2):
        a0, a1 = 2 * math.pi * i / (n * 2), 2 * math.pi * (i + 1) / (n * 2)
        d.polygon([(cx, cy), (cx + r * math.cos(a0), cy + r * math.sin(a0)), (cx + r * math.cos(a1), cy + r * math.sin(a1))], fill=light + (255,))
    halo = Image.new("L", size, 0)
    ImageDraw.Draw(halo).ellipse((cx - 70, cy - 55, cx + 70, cy + 55), fill=210)
    halo = halo.filter(ImageFilter.GaussianBlur(26))
    img.paste(Image.new("RGBA", size, glow + (255,)), (0, 0), halo)
    # Darker edges, like the store's vignette
    edge = Image.new("L", size, 0)
    ImageDraw.Draw(edge).rectangle((0, 0, w - 1, h - 1), outline=120, width=10)
    img.paste(Image.new("RGBA", size, (0, 0, 0, 255)), (0, 0), edge.filter(ImageFilter.GaussianBlur(8)))
    return img


def sparkle(canvas: Image.Image, x: int, y: int, r: int):
    """A four-point star, like the store's sparkles."""
    d = ImageDraw.Draw(canvas)
    d.polygon([(x, y - r), (x + r // 4, y - r // 4), (x + r, y), (x + r // 4, y + r // 4), (x, y + r), (x - r // 4, y + r // 4), (x - r, y), (x - r // 4, y - r // 4)], fill=(255, 255, 255, 235))


def main():
    src = os.path.join(sys.argv[1], "interface", "large", "store_buttons", "store_buttons37.rttex")
    template = nav.decode(src).convert("RGBA").crop((4 * 256, 2 * 160, 5 * 256, 3 * 160))  # @note Royal Grow Pass
    x0, y0, x1, y1 = ART
    size = (x1 - x0, y1 - y0)
    out_dir = os.path.join(ROOT, "public", "store")
    os.makedirs(out_dir, exist_ok=True)
    for name, item, title, (dark, light), glow in LOCKS:
        card = template.copy()
        art = rays(size, (size[0] // 2, 72), dark, light, glow)
        # The lock large, with a white halo and a drop shadow
        sprite = Image.open(os.path.join(ROOT, "public", "items", "id", f"{item}.png")).convert("RGBA").resize((84, 84), Image.NEAREST)
        sx, sy = (size[0] - 84) // 2, 32
        alpha = Image.new("L", size, 0)
        alpha.paste(sprite.getchannel("A"), (sx, sy))
        shadow = alpha.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(3))
        art.paste(Image.new("RGBA", size, (0, 0, 0, 120)), (3, 5), shadow)
        halo = alpha.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(2))
        art.paste(Image.new("RGBA", size, (255, 255, 255, 255)), (0, 0), halo)
        art.alpha_composite(sprite, (sx, sy))
        for x, y, r in ((40, 52, 7), (200, 44, 9), (214, 92, 6), (32, 96, 5), (172, 104, 4), (70, 30, 4)):
            sparkle(art, x, y, r)
        card.paste(art, (x0, y0))
        draw_text(card, title, 0.98, y0, 3, size[0] - 12)
        card.save(os.path.join(out_dir, f"{name}.png"), optimize=True)
        print(name)


if __name__ == "__main__":
    main()
