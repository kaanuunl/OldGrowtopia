"""
Makes the 3-, 14- and 30-Day Subscription pictures of the website store in the game's subscription button look.

    python3 scripts/make-sub-buttons.py <assets-folder>

On the frame and orange sparkle band of the game's "1 Day Subscription" button (store_buttons29.rttex 0|0)
the picture area is redrawn like the game's own: purple rays, confetti of gems, the subscription token's
day coin large in the middle with a white halo, and the title and line in the client's Century Gothic Bold.
The text helpers and rays are scripts/make-lock-buttons.py's. The line says what the server gives every
subscriber (dialog_return/premium.cpp: 9,600 Gems and 1 World Lock a day).
Output: public/store/sub_3d.png, sub_14d.png, sub_30d.png (src/lib/premium.ts `art`).
"""
import importlib.util
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, "scripts", f"{name}.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


nav = load("extract-nav-icons")
locks = load("make-lock-buttons")

ART = (6, 7, 248, 120)
SUBS = [
    ("sub_3d", 6856, "3 Day Subscription"),
    ("sub_14d", 6858, "14 Day Subscription"),
    ("sub_30d", 8186, "30 Day Subscription"),
]
LINE = "9,600 Gems & 1 WL Daily + More"
CONFETTI = [(255, 80, 170), (80, 220, 255), (255, 220, 60), (120, 230, 90), (255, 150, 50), (190, 120, 255), (255, 255, 255)]


def confetti(img: Image.Image, seed: int, keep_out):
    """Little gem triangles scattered over the rays, as on the game's subscription buttons."""
    rnd = random.Random(seed)
    d = ImageDraw.Draw(img)
    w, h = img.size
    for _ in range(46):
        x, y = rnd.randint(4, w - 4), rnd.randint(30, h - 4)
        if keep_out[0] < x < keep_out[2] and keep_out[1] < y < keep_out[3]:
            continue
        s = rnd.randint(3, 5)
        c = CONFETTI[rnd.randrange(len(CONFETTI))]
        if rnd.random() < 0.5:
            pts = [(x, y - s), (x + s, y + s), (x - s, y + s)]
        else:
            pts = [(x - s, y - s), (x + s, y - s), (x, y + s)]
        d.polygon(pts, fill=c + (255,), outline=(40, 10, 70, 255))


def main():
    src = os.path.join(sys.argv[1], "interface", "large", "store_buttons", "store_buttons29.rttex")
    template = nav.decode(src).convert("RGBA").crop((0, 0, 256, 160))  # @note 1 Day Subscription
    x0, y0, x1, y1 = ART
    size = (x1 - x0, y1 - y0)
    out_dir = os.path.join(ROOT, "public", "store")
    for i, (name, item, title) in enumerate(SUBS):
        card = template.copy()
        art = locks.rays(size, (size[0] // 2, 78), (90, 26, 158), (122, 47, 208), (230, 200, 255))
        cx, top, side = size[0] // 2, 48, 62
        confetti(art, 7 + i, (cx - 44, top - 6, cx + 44, top + side + 6))
        coin = Image.open(os.path.join(ROOT, "public", "items", "id", f"{item}.png")).convert("RGBA").resize((side, side), Image.NEAREST)
        sx = (size[0] - side) // 2
        alpha = Image.new("L", size, 0)
        alpha.paste(coin.getchannel("A"), (sx, top))
        art.paste(Image.new("RGBA", size, (0, 0, 0, 130)), (3, 5), alpha.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(3)))
        art.paste(Image.new("RGBA", size, (255, 255, 255, 255)), (0, 0), alpha.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(2)))
        art.alpha_composite(coin, (sx, top))
        for x, y, r in ((44, 60, 6), (198, 54, 8), (206, 98, 5), (36, 100, 4), (166, 36, 4)):
            locks.sparkle(art, x, y, r)
        card.paste(art, (x0, y0))
        y = locks.draw_text(card, title, 0.72, y0, 2, size[0] - 10)
        locks.draw_text(card, LINE, 0.5, y - 2, 2, size[0] - 16)
        card.save(os.path.join(out_dir, f"{name}.png"), optimize=True)
        print(name)


if __name__ == "__main__":
    main()
