"""Bolo launcher icon + splash generator.  Run from the app folder:  python android-assets/make-icons.py
Mark: a violet (#8b74ff -> #6a4df5) rounded speech bubble with a voice waveform, on near-black #0b0b10."""
import os
from PIL import Image, ImageDraw

BG = (11, 11, 16, 255)
TOP, BOT = (0x8b, 0x74, 0xff), (0x6a, 0x4d, 0xf5)
HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, '..', 'android', 'app', 'src', 'main', 'res')
SS = 4  # supersampling


def mark(size):
    """The bubble mark filling a size x size transparent square (tail included)."""
    S = size * SS
    mask = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(mask)
    body_h = int(S * 0.80)
    d.rounded_rectangle([0, 0, S - 1, body_h], radius=int(S * 0.27), fill=255)
    # tail, bottom-left
    d.polygon([(int(S * 0.17), body_h - int(S * 0.06)), (int(S * 0.16), S - 1), (int(S * 0.46), body_h - int(S * 0.02))], fill=255)
    grad = Image.new('RGBA', (1, S))
    for y in range(S):
        t = y / (S - 1)
        grad.putpixel((0, y), tuple(round(TOP[i] + (BOT[i] - TOP[i]) * t) for i in range(3)) + (255,))
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    img.paste(grad.resize((S, S)), (0, 0), mask)
    # waveform: five rounded bars in the background colour
    d = ImageDraw.Draw(img)
    heights = [0.16, 0.34, 0.50, 0.28, 0.14]
    bw, gap = S * 0.075, S * 0.062
    total = len(heights) * bw + (len(heights) - 1) * gap
    x, cy = (S - total) / 2, body_h / 2
    for h in heights:
        hh = S * h
        d.rounded_rectangle([x, cy - hh / 2, x + bw, cy + hh / 2], radius=bw / 2, fill=BG)
        x += bw + gap
    return img.resize((size, size), Image.LANCZOS)


def on_canvas(w, h, mark_px, bg=BG, dy=0.0):
    c = Image.new('RGBA', (w, h), bg)
    m = mark(mark_px)
    c.alpha_composite(m, ((w - mark_px) // 2, (h - mark_px) // 2 + int(mark_px * dy)))
    return c


def masked(img, radius_frac):
    S = img.size[0] * SS
    m = Image.new('L', (S, S), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * radius_frac), fill=255)
    out = img.copy()
    out.putalpha(m.resize(img.size, Image.LANCZOS))
    return out


def save(img, *parts):
    p = os.path.join(RES, *parts)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    img.save(p, optimize=True)


# 1024 master (full-bleed square, e.g. for a store listing). dy nudges the bubble down so body+tail look centred.
master = on_canvas(1024, 1024, 560, dy=0.04)
master.convert('RGB').save(os.path.join(HERE, 'icon-1024.png'), optimize=True)

dens = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
fg_master = on_canvas(1024, 1024, 430, bg=(0, 0, 0, 0), dy=0.04)   # mark inside the adaptive safe zone (66/108)
for d, k in dens.items():
    legacy = int(48 * k)
    small = master.resize((legacy, legacy), Image.LANCZOS)
    save(masked(small, 0.22), f'mipmap-{d}', 'ic_launcher.png')
    save(masked(small, 0.5), f'mipmap-{d}', 'ic_launcher_round.png')
    a = int(108 * k)
    save(fg_master.resize((a, a), Image.LANCZOS), f'mipmap-{d}', 'ic_launcher_foreground.png')

# Android 12+ splash icon (288dp canvas, content inside the middle two thirds)
save(on_canvas(864, 864, 330, bg=(0, 0, 0, 0), dy=0.04), 'drawable-nodpi', 'splash_icon.png')

# Full-screen splash bitmaps (older Android, and the window behind the web view while it loads)
sizes = {'mdpi': (320, 480), 'hdpi': (480, 800), 'xhdpi': (720, 1280), 'xxhdpi': (960, 1600), 'xxxhdpi': (1280, 1920)}
for d, (w, h) in sizes.items():
    save(on_canvas(w, h, int(w * 0.30), dy=0.04).convert('RGB'), f'drawable-port-{d}', 'splash.png')
    save(on_canvas(h, w, int(w * 0.30), dy=0.04).convert('RGB'), f'drawable-land-{d}', 'splash.png')
save(on_canvas(480, 320, 96, dy=0.04).convert('RGB'), 'drawable', 'splash.png')
print('icons + splash written')
