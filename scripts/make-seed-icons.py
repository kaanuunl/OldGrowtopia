"""
Draws every seed's inventory icon the way the game does, into public/items/id/<seedId>.png (32 x 32).

    python3 scripts/make-seed-icons.py <assets-folder>

A seed is game/seed.rttex: row 0 holds 16 base shapes, row 1 16 overlay patterns (16 x 16 cells). The
seed's base is tinted with its seedColor, the overlay with its seedOverlayColor (items.dat, 0xBBGGRRAA;
dumped by scripts/seed-colors.mjs into scripts/seed-colors.json). Shown at 2x like the item icons.
"""
import importlib.util
import json
import os
import sys

from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("nav", os.path.join(ROOT, "scripts", "extract-nav-icons.py"))
nav = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nav)


def rgba(v: int):
    return ((v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255, 255)


def tinted(cell: Image.Image, colour) -> Image.Image:
    """The white/grey cell multiplied by the colour (alpha kept)."""
    solid = Image.new("RGBA", cell.size, colour)
    out = ImageChops.multiply(cell, solid)
    out.putalpha(cell.getchannel("A"))
    return out


def main():
    atlas = nav.decode(os.path.join(sys.argv[1], "game", "seed.rttex")).convert("RGBA")
    seeds = json.load(open(os.path.join(ROOT, "scripts", "seed-colors.json")))
    out_dir = os.path.join(ROOT, "public", "items", "id")
    made = 0
    for sid, (base, overlay, colour, overlay_colour) in seeds.items():
        b = atlas.crop((base * 16, 0, base * 16 + 16, 16))
        o = atlas.crop((overlay * 16, 16, overlay * 16 + 16, 32))
        icon = tinted(b, rgba(colour))
        layer = tinted(o, rgba(overlay_colour))
        # The pattern only shows on the seed itself
        layer.putalpha(ImageChops.multiply(layer.getchannel("A"), b.getchannel("A")))
        icon.alpha_composite(layer)
        icon.resize((32, 32), Image.NEAREST).save(os.path.join(out_dir, f"{sid}.png"), optimize=True)
        made += 1
    print(f"{made} seed icons")


if __name__ == "__main__":
    main()
