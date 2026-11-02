#!/usr/bin/env python3
"""Draws the original pixel art in docs/images: the logo, the island in the README banner, and the
store-style images (itch.io cover, social preview, key art). Nothing here comes from the LimeZu pack.

    python3 scripts/art/make_art.py

The SVGs need only the standard library. The PNGs need Pillow (pip install pillow) and are skipped
without it. Edit the sprites below (one character per pixel, see PAL) and run it again.
"""
import os
import random
import re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
IMAGES = os.path.join(ROOT, 'docs', 'images')

PAL = {
    # island, palm, water
    'a': '#2f9e44', 'b': '#3f8fd2', 'c': '#3f9a48', 'd': '#58c96b', 'e': '#62c25a',
    'f': '#6f4a28', 'g': '#7a4f2a', 'h': '#8fd0f2', 'i': '#9a6a3c',
    # desk, computer, keyboard
    'D': '#b98550', 'E': '#9a6a3c', 'F': '#6f4a28',
    'k': '#2b2d42', 'K': '#3b3f58', 'n': '#0f1b3d',
    'L': '#7cc4ee', 'G': '#58c96b', 'Y': '#ffd166', 'O': '#e4572e', 'W': '#ffffff',
    'x': '#c9ced9', 'y': '#8e97ad',
    # mug and steam
    'm': '#f4efe6', 'M': '#6f4a28', 's': '#dfe6ff',
    # person and chair
    'H': '#4a3426', 'S': '#f1c9a0', 'R': '#e4572e', 'r': '#c0392b', 'P': '#3b3f58', 'Q': '#2b2d42',
    'C': '#4a5fa8', 'u': '#6f86c9',
    # bookshelf and books
    'B': '#c0392b', 'N': '#ffd166', 'V': '#58c96b', 'U': '#7cc4ee', 'T': '#9b5de5', 'Z': '#f1f1f1',
    # plant
    'p': '#c8643c', 'q': '#a94f2e', 'l': '#2f9e44', 'j': '#58c96b',
}

# The island, palm and water: 44 wide, rows 1 to 31 (the first row is y=1).
BASE = {
    2: "......aaaaaa",
    3: ".....aaaaddda",
    4: "...adddaaaaaaaa",
    5: "..adddaaaaadddaa",
    6: "..aaaa......aaaa",
    7: "..dd..........dd",
    **{y: "........gg" for y in (8, 9, 10, 11, 13, 14, 15, 17, 18, 19)},
    12: "........gf", 16: "........gf",
    20: "...ccccccccccccccccccccccccccccccccccccccc",
    21: "...eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeefee",
    22: "....iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiifii",
    23: ".....fiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii",
    24: "......ffiiiiiiiiiiiiiiiiiiiiiifffiiiii",
    25: "..........iiffiiiiiiiiiiiifffiiiiii",
    26: "bbbbbbbbbbbbbiiffiiiiiiiiifffiiibbbbbbbbbbbb",
    27: "bbhhhbbbbbbhhhbbbbbbbbhhhbbbbbbhhhbbbbbhhhbb",
    28: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    29: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    30: "bbbbbbhhhbbbbbbbhhhbbbbbbbbhhhbbbbbbhhhbbbbb",
    31: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
}

# Sprites: (x, y, rows). The ground is the grass at y=20, so things stand with their feet on y=19.
SPRITES = [
    # bookshelf, 5 wide
    (11, 10, ["FFFFF", "FBNVF", "FBNVF", "FEEEF", "FVZTF", "FVZTF", "FEEEF", "FUBNF", "FUBNF", "FFFFF"]),
    # desk: top, front edge, shadow, legs
    (17, 15, ["DDDDDDDDDDDDDD", "EEEEEEEEEEEEEE", "FFFFFFFFFFFFFF", "FF..........FF", "FF..........FF"]),
    # monitor: bezel, screen with code, neck and foot
    (18, 6, ["kkkkkkkkkkk", "knnnnnnnnnk", "knLLLLnnnnk", "knnGGGGGnnk", "knnYYnnOOnk", "knLLLLLnnnk", "knnGGnWnnnk", "kkkkkkkkkkk"]),
    (21, 14, ["KKKKK"]),
    # keyboard and mouse lie on the desk top
    (19, 15, ["xyxyxyx"]),
    (27, 15, ["xx"]),
    # mug with steam
    (29, 13, ["MM", "mm"]),
    (29, 12, ["s."]),
    (30, 11, ["s"]),
    # chair
    (37, 11, ["uC", "uC", "uC", "uC", "uC", "uC"]),
    (33, 17, ["CCCCCC"]),
    (36, 18, ["Q"]),
    (34, 19, ["Q.Q.Q"]),
    # person, seated and facing the screen
    (33, 8, ["HHHH", "SQSH", "SSSH", ".SS."]),
    (33, 12, ["RRRR", "RRRR", "rRRR", "rRRR"]),
    (31, 14, ["SS"]),
    (31, 16, ["PPPPPP", "PP", "PP", "QQ"]),
    # plant
    (39, 13, [".j.", "jlj", "ljl", ".l.", ".l."]),
    (39, 18, ["ppp", "qqq"]),
    # the "needs you" bubble above the person
    (33, 2, [".WWW.", "WWOWW", "WWOWW", "WWWWW", "WWOWW", ".WWW."]),
]


def island_grid():
    grid = {}
    for y, row in BASE.items():
        for x, ch in enumerate(row):
            if ch != '.':
                grid[(x, y)] = PAL[ch]
    for x0, y0, rows in SPRITES:
        for dy, row in enumerate(rows):
            for dx, ch in enumerate(row):
                if ch != '.':
                    grid[(x0 + dx, y0 + dy)] = PAL[ch]
    return grid


def rects(grid):
    """Merges runs of one colour along a row, so the SVG stays small."""
    out = []
    for y in sorted({y for _, y in grid}):
        xs = sorted(x for x, yy in grid if yy == y)
        start = prev = xs[0]
        for x in xs[1:] + [None]:
            if x is not None and x == prev + 1 and grid[(x, y)] == grid[(start, y)]:
                prev = x
                continue
            out.append((start, y, prev - start + 1, grid[(start, y)]))
            if x is not None:
                start = prev = x
    return out


def rect_tags(grid):
    return ''.join(f'<rect x="{x}" y="{y}" width="{w}" height="1" fill="{c}"/>\n' for x, y, w, c in rects(grid))


def write_logo(grid):
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 1 44 31" width="352" height="248" '
        'shape-rendering="crispEdges" role="img" aria-label="Pixel-art island with a palm tree, a bookshelf, '
        'a desk with a computer, a worker in a chair, and a plant">\n' + rect_tags(grid) + '</svg>\n'
    )
    open(os.path.join(IMAGES, 'logo.svg'), 'w').write(svg)


def patch_banner(grid):
    """Swaps the island group in the README banner; the sky, water and title are left as they are."""
    path = os.path.join(IMAGES, 'banner.svg')
    s = open(path).read()
    head = re.search(r'<g transform="translate\(740 150\) scale\(7\.5\)">\n', s)
    end = s.index('</g>', head.end())
    s = s[:head.end()] + rect_tags(grid) + s[end:]
    # The worker carries its own "!" bubble now, so the separate one in the corner goes.
    s = re.sub(r'<rect x="992" y="186"[^>]*/>\n<rect x="1008"[^>]*/>\n<rect x="1008"[^>]*/>\n', '', s)
    open(path, 'w').write(s)


# ---------------------------------------------------------------- PNGs (Pillow)

def title_rects():
    """The AGENT / ISLAND lettering, read back out of the banner."""
    s = open(os.path.join(IMAGES, 'banner.svg')).read()
    s = s[: s.index('<g transform')]  # everything before the island group
    keep = {'#ffffff', '#3f8fd2', '#ffd166', '#c0392b'}
    out = []
    for m in re.finditer(r'<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="(#[0-9a-fA-F]+)"', s):
        x, y, w, h = (float(v) for v in m.groups()[:4])
        if m.group(5).lower() in keep and y < 300:
            out.append((x, y, w, h, m.group(5)))
    return out


def make_pngs(grid):
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError:
        print('Pillow not installed: skipped the PNGs')
        return

    def hexrgb(c):
        c = c.lstrip('#')
        return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))

    def sky(w, h, seed):
        img = Image.new('RGB', (w, h))
        d = ImageDraw.Draw(img)
        top, bot = hexrgb('#171a38'), hexrgb('#34407a')
        for y in range(h):
            f = y / max(1, h - 1)
            d.line([(0, y), (w, y)], fill=tuple(round(top[i] + (bot[i] - top[i]) * f) for i in range(3)))
        rnd = random.Random(seed)
        step = 3 * max(1, w // 640)
        for _ in range(w * h // 9000):
            x, y = rnd.randrange(w) // step * step, rnd.randrange(int(h * 0.65)) // step * step
            a = rnd.choice([90, 140, 220])
            d.rectangle([x, y, x + step - 1, y + step - 1], fill=tuple(round(c + (255 - c) * a / 255) for c in img.getpixel((x, y))))
        return img

    def water(img, top, unit):
        d = ImageDraw.Draw(img)
        d.rectangle([0, top, img.width, img.height], fill=hexrgb('#2f78bd'))
        for row, off in ((1, 0), (3, 4)):
            for x in range(off * unit, img.width, 11 * unit):
                d.rectangle([x, top + row * unit, x + 3 * unit - 1, top + row * unit + unit - 1], fill=hexrgb('#7cc4ee'))

    def island(scale):
        """The island above its own water strip, as a transparent image."""
        cells = {k: v for k, v in grid.items() if k[1] <= 25}
        xs, ys = [k[0] for k in cells], [k[1] for k in cells]
        im = Image.new('RGBA', ((max(xs) + 1) * scale, (max(ys) - min(ys) + 1) * scale))
        d = ImageDraw.Draw(im)
        for (x, y), c in cells.items():
            d.rectangle([x * scale, (y - min(ys)) * scale, (x + 1) * scale - 1, (y - min(ys) + 1) * scale - 1], fill=hexrgb(c))
        return im

    def title(k):
        rs = title_rects()
        x0, y0 = min(r[0] for r in rs), min(r[1] for r in rs)
        x1, y1 = max(r[0] + r[2] for r in rs), max(r[1] + r[3] for r in rs)
        im = Image.new('RGBA', (round((x1 - x0) * k), round((y1 - y0) * k)))
        d = ImageDraw.Draw(im)
        for x, y, w, h, c in rs:
            d.rectangle([round((x - x0) * k), round((y - y0) * k), round((x + w - x0) * k) - 1, round((y + h - y0) * k) - 1], fill=hexrgb(c))
        return im

    def font(size, bold=False):
        for p in ('/System/Library/Fonts/Supplemental/Arial%s.ttf' % (' Bold' if bold else ''), '/Library/Fonts/Arial.ttf'):
            if os.path.exists(p):
                return ImageFont.truetype(p, size)
        return ImageFont.load_default()

    def compose(name, w, h, island_scale, title_k, layout, tagline):
        img = sky(w, h, seed=7).convert('RGBA')
        isl, ttl = island(island_scale), title(title_k)
        wy = layout['water']
        water(img, wy, island_scale // 2 or 1)
        # the island sits with its dirt bottom a little below the waterline
        img.alpha_composite(isl, (layout['island_x'], wy - isl.height + island_scale * 2))
        img.alpha_composite(ttl, (layout['title_x'], layout['title_y']))
        d = ImageDraw.Draw(img)
        d.text((layout['title_x'], layout['title_y'] + ttl.height + layout['gap']), tagline, font=font(layout['tag_size'], True), fill=hexrgb('#dfe6ff'))
        if layout.get('sub'):
            d.text((layout['title_x'], layout['title_y'] + ttl.height + layout['gap'] + layout['tag_size'] + 10), layout['sub'], font=font(layout['tag_size'] * 2 // 3), fill=hexrgb('#9aa6d4'))
        img.convert('RGB').save(os.path.join(IMAGES, name), optimize=True)
        print(name, img.size)

    tag = 'A pixel worker for every AI agent you run.'
    sub = 'See who is busy, who is done, and who needs you.'
    # itch.io cover, 630x500: title on top, the island below
    compose('cover.png', 630, 500, 8, 1, dict(water=436, island_x=(630 - 44 * 8) // 2, title_x=(630 - 356) // 2, title_y=26, gap=14, tag_size=17), tag)
    # GitHub social preview, 1280x640
    compose('social.png', 1280, 640, 10, 2, dict(water=520, island_x=1280 - 44 * 10 - 40, title_x=64, title_y=88, gap=30, tag_size=30, sub=sub), tag)
    # key art, 1920x1080
    compose('key-art.png', 1920, 1080, 15, 3, dict(water=900, island_x=1920 - 44 * 15 - 70, title_x=110, title_y=210, gap=50, tag_size=48, sub=sub), tag)


if __name__ == '__main__':
    g = island_grid()
    write_logo(g)
    patch_banner(g)
    make_pngs(g)
    print('wrote logo.svg and banner.svg')
