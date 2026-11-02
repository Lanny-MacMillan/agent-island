#!/usr/bin/env python3
"""Draws the app icon (build-resources/icon.icns) from the original island art in make_art.py.
Nothing here comes from the LimeZu pack. Needs Pillow and macOS's iconutil.

    python3 scripts/art/make_icon.py
"""
import os
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(__file__))
import make_art
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'build-resources')


def hexrgb(c):
    c = c.lstrip('#')
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def draw(size):
    """The island on a night-sky tile with rounded corners, as the OS icon grid expects."""
    grid = {k: v for k, v in make_art.island_grid().items() if k[1] <= 25}
    xs, ys = [k[0] for k in grid], [k[1] for k in grid]
    w, h = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
    img = Image.new('RGBA', (size, size))
    d = ImageDraw.Draw(img)
    top, bot = hexrgb('#171a38'), hexrgb('#34407a')
    for y in range(size):
        f = y / (size - 1)
        d.line([(0, y), (size, y)], fill=tuple(round(top[i] + (bot[i] - top[i]) * f) for i in range(3)) + (255,))
    unit = max(1, int(size * 0.8) // w)
    ox, oy = (size - w * unit) // 2, (size - h * unit) // 2 + unit
    for (x, y), c in grid.items():
        px, py = ox + (x - min(xs)) * unit, oy + (y - min(ys)) * unit
        d.rectangle([px, py, px + unit - 1, py + unit - 1], fill=hexrgb(c))
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=size * 0.225, fill=255)
    img.putalpha(mask)
    return img


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        iconset = os.path.join(tmp, 'icon.iconset')
        os.mkdir(iconset)
        master = draw(1024)
        for base in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                px = base * scale
                name = f'icon_{base}x{base}{"@2x" if scale == 2 else ""}.png'
                master.resize((px, px), Image.NEAREST if px < 1024 else Image.LANCZOS).save(os.path.join(iconset, name))
        subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', os.path.join(OUT, 'icon.icns')], check=True)
        shutil.copy(os.path.join(iconset, 'icon_512x512@2x.png'), os.path.join(OUT, 'icon.png'))
    print('wrote build-resources/icon.icns')
