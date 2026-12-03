"""Builds the two contact sheets from the growth screenshots:  python qa/admin-growth-sheets.py <folder that holds individual/>
Admin-Growth-Desktop.png and Admin-Growth-Mobile.png, numbered captions, a title bar."""
import os
import re
import sys
from PIL import Image, ImageDraw, ImageFont

root = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'shots')
ind = os.path.join(root, 'individual')


def font(size, bold=False):
    for f in (r'C:\Windows\Fonts\segoeuib.ttf' if bold else r'C:\Windows\Fonts\segoeui.ttf', r'C:\Windows\Fonts\arial.ttf'):
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


def sheet(device, cols, thumb_w, out):
    files = [f for f in os.listdir(ind) if f.endswith('.png') and f'_{device}_' in f]
    def key(f):
        m = re.match(r'(\d+)-(.*)_' + device + r'_(light|dark)\.png', f)
        return (0 if m.group(3) == 'light' else 1, int(m.group(1)), m.group(2))
    files.sort(key=key)
    pad, cap_h, title_h = 24, 46, 90
    items = []
    for f in files:
        im = Image.open(os.path.join(ind, f)).convert('RGB')
        scale = thumb_w / im.width
        items.append((f, im.resize((thumb_w, max(1, int(im.height * scale))), Image.LANCZOS)))
    rows = [items[i:i + cols] for i in range(0, len(items), cols)]
    heights = [max(t.height for _, t in r) + cap_h + pad for r in rows]
    W = cols * (thumb_w + pad) + pad
    H = title_h + sum(heights) + pad
    canvas = Image.new('RGB', (W, H), (236, 242, 255))
    d = ImageDraw.Draw(canvas)
    d.rectangle([0, 0, W, title_h], fill=(52, 104, 245))
    d.text((pad, 18), f'Bolo admin: app growth chart  -  {device} ({len(items)} screenshots)', font=font(42, True), fill='white')
    y = title_h + pad
    n = 0
    for r, hh in zip(rows, heights):
        for c, (f, t) in enumerate(r):
            n += 1
            x = pad + c * (thumb_w + pad)
            m = re.match(r'(\d+)-(.*)_' + device + r'_(light|dark)\.png', f)
            d.text((x, y), f'{n}. {m.group(2).replace("-", " ")} ({m.group(3)})', font=font(22 if device == 'desktop' else 17, True), fill=(14, 26, 60))
            canvas.paste(t, (x, y + cap_h - 8))
            d.rectangle([x - 1, y + cap_h - 9, x + t.width, y + cap_h - 8 + t.height], outline=(150, 170, 220))
        y += hh
    canvas.save(os.path.join(root, out), optimize=True)
    print(out, canvas.size, len(items))


sheet('desktop', 3, 620, 'Admin-Growth-Desktop.png')
sheet('mobile', 5, 380, 'Admin-Growth-Mobile.png')
