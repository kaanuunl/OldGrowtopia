"""
Cuts the language menu's flags out of the game's own flag textures (interface/flags/<cc>.rttex).

    python3 scripts/extract-flags.py <assets-folder>

The assets folder is a Growtopia client's assets (the Android work copy:
OldGrowtopia-dosyalari/calisma/android-apk/work/apk/assets). Output: public/flags/<cc>.png,
empty margins cut off and enlarged x2 without smoothing (src/components/flag.tsx shows them).
"""
import importlib.util
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("nav", os.path.join(ROOT, "scripts", "extract-nav-icons.py"))
nav = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nav)
from PIL import Image  # noqa: E402

# The site's languages -> the country whose flag stands for them
FLAGS = ["gb", "tr", "id", "es", "br", "fr", "de", "ru", "sa", "cn", "jp"]


def main():
    src = os.path.join(sys.argv[1], "interface", "flags")
    out = os.path.join(ROOT, "public", "flags")
    os.makedirs(out, exist_ok=True)
    for cc in FLAGS:
        img = nav.decode(os.path.join(src, f"{cc}.rttex"))
        box = img.getbbox()
        art = img.crop(box) if box else img
        art.resize((art.width * 2, art.height * 2), Image.NEAREST).save(os.path.join(out, f"{cc}.png"), optimize=True)
        print(f"{cc}.png {art.width}x{art.height}")


if __name__ == "__main__":
    main()
