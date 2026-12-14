#!/usr/bin/env python3
"""
The game's clothing renderers (GameData/ItemRenderers/*.xml in the client),
reduced to what the website's head portrait draws (src/lib/avatar.ts).

An item with a renderer is not drawn from its own texture cell (that cell is
only the inventory icon: Phoenix Mantle's is a whole grey character); the
renderer names the sprites the game draws instead, per layer. Only the plain
sprites of the head area are kept: back items, the chest's back and front,
the back of the hair and hat, the hair, the hat, the face item and the shirt.
Particles, transforms and state-only groups are left out; a sprite with a
looping animation that plays by itself keeps its frames and timing.

  python3 scripts/gen-item-renderers.py <client Resources dir> <items.dat> > src/lib/data/item-renderers.json

The items.dat parser is the same as server/include/database/items.cpp.
"""
import json, os, sys, struct
import xml.etree.ElementTree as ET

KEY = b"PBG892FXX982ABC*"

def item_xml_names(path):
    d = open(path, 'rb').read(); p = 0
    def u(fmt):
        nonlocal p; v = struct.unpack_from('<' + fmt, d, p); p += struct.calcsize('<' + fmt); return v[0]
    def s():
        nonlocal p; n = u('h'); v = d[p:p + n]; p += n; return v
    ver = u('h'); cnt = u('i'); out = {}
    for _ in range(cnt):
        iid = u('i'); u('h'); typ = u('B'); u('B')
        n = u('h'); p += n
        s(); u('i'); u('B'); u('i'); u('B'); u('B')
        u('B'); u('B'); u('B'); u('B'); u('i'); cloth = u('B'); u('h')
        u('B'); s(); u('i'); p += 4
        for _ in range(4): s()
        p += 16; u('i'); p += 4
        s(); s(); s(); p += 80
        if ver >= 0x0b: s()
        if ver >= 0x0c: u('i'); p += 9
        if ver >= 0x0d: p += 4
        if ver >= 0x0e: p += 4
        if ver >= 0x0f: p += 25; s()
        xml = s().decode('latin1') if ver >= 0x10 else ''
        if ver >= 0x11: p += 4
        if ver >= 0x12: u('i')
        if ver >= 0x13: p += 9
        if ver >= 0x15: p += 2
        if ver >= 0x16: s()
        if ver >= 0x17: p += 4
        if ver >= 0x18: p += 1
        if ver >= 0x19:
            n = u('h')
            if n > 6: p += n
            p += 4
        if ver == 0x1a: p += 1
        if typ == 20 and xml: out[iid] = (xml, cloth)
    return out

# Render rule -> portrait layer
LAYERS = {
    'RenderBackpack': 'back',
    'RenderChestBackItem': 'chestBack',
    'RenderBackHair': 'backHair',
    'RenderBackHat': 'backHat',
    'RenderShirt': 'shirt',
    'RenderChestItem': 'chest',
    'RenderFaceItem': 'face',
    'RenderHair': 'hair',
    'RenderHat': 'hat',
}
# A group drawn only in one state is kept when that state is the resting one
RESTING = ('.No', '.False', 'Facing.Right', '.Idle', '.Default')

def pair(v, default=(0, 0)):
    if not v: return default
    a = [float(x) for x in v.replace(' ', '').split(',')[:2]]
    return (a[0], a[1] if len(a) > 1 else 0)

def parse(path):
    root = ET.parse(path).getroot()
    sprites = {}
    for sp in root.iter('Sprite'):
        name, fname = sp.get('name'), sp.get('fileName') or sp.get('fname')
        if not name or not fname: continue
        fx, fy = pair(sp.get('frame'))
        size = (sp.get('textureSize') or '32').replace(' ', '').split(',')  # "64" or "64,32"
        w = int(float(size[0])); h = int(float(size[1])) if len(size) > 1 else w
        sprites[name] = {'file': fname, 'w': w, 'h': h, 'fx': int(fx), 'fy': int(fy)}
    # Looping animations that play by themselves (a mantle's flames): drawn frame by frame
    anims = {}
    for an in root.iter('SpriteAnimation'):
        if (an.get('autoPlay') or '').lower() != 'true' or (an.get('isLoop') or 'true').lower() != 'true': continue
        frames = [[int(v) for v in pair(f.text)] for f in an.findall('Frame') if f.text]
        try: ms = int(float(an.get('animTime') or 1000))
        except ValueError: continue  # @note timed by a variable (e.g. the punch speed): not a resting animation
        if len(frames) > 1 and an.get('sprite'): anims[an.get('sprite')] = {'frames': frames, 'ms': ms}
    rules = root.find('RenderRules')
    parts = []
    if rules is None: return parts
    def walk(el, layer):
        for c in el:
            if c.tag == 'StopIf': return
            if c.tag == 'Group':
                st = c.get('onState') or ''
                if not st or st.endswith(RESTING): walk(c, layer)
                continue
            if c.tag != 'SpriteRender' or c.get('onState') or c.get('onAction'): continue
            sp = sprites.get(c.get('name') or '')
            if not sp: continue
            ox, oy = pair(c.get('offset'))
            part = {'layer': layer, **sp, 'align': c.get('alignment') or '', 'ox': ox, 'oy': oy, 'flip': (c.get('flip') or '').lower() == 'true'}
            if c.get('name') in anims: part['anim'] = anims[c.get('name')]
            parts.append(part)
    for el in rules:
        layer = LAYERS.get(el.tag)
        if layer: walk(el, layer)
    return parts

def main():
    res, items = sys.argv[1], sys.argv[2]
    folder = os.path.join(res, 'GameData', 'ItemRenderers')
    out = {}
    for iid, (xml, cloth) in sorted(item_xml_names(items).items()):
        path = os.path.join(folder, xml)
        if not os.path.exists(path): continue
        try: parts = parse(path)
        except ET.ParseError: continue
        out[str(iid)] = parts  # @note an empty list still means: never draw the item's own cell (it is only the icon)
    json.dump(out, sys.stdout, separators=(',', ':'))

if __name__ == '__main__':
    main()
