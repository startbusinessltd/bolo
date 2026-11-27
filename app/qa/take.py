"""Move the newest Gemini downloads into the app as web-sized JPGs.
usage: python qa/take.py companions/kai scenes/interview ...   (oldest-first order of the names given)
"""
import glob, os, shutil, sys
from PIL import Image

DL = 'C:/Users/Sandeep/Downloads'
ORIG = 'D:/frontend/bolo-language-tutor/gemini-originals'
OUT = 'D:/frontend/bolo-language-tutor/app/public/img'
os.makedirs(ORIG, exist_ok=True)
names = sys.argv[1:]
files = sorted(glob.glob(DL + '/Gemini_Generated_Image_*.png'), key=os.path.getmtime)
if len(files) < len(names):
    print(f'WARNING: {len(files)} downloads for {len(names)} names'); names = names[:len(files)] if files else []
files = files[-len(names):] if names else []
for f, n in zip(files, names):
    im = Image.open(f).convert('RGB')
    w, h = im.size
    m = int(min(w, h) * 0.05)                       # trim the edge (removes the corner watermark)
    im = im.crop((m, m, w - m, h - m))
    size = 720 if n.startswith('companions/') else 1024
    im.thumbnail((size, size), Image.LANCZOS)
    dst = f'{OUT}/{n}.jpg'; os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, 'JPEG', quality=84, optimize=True, progressive=True)
    shutil.move(f, f'{ORIG}/{n.replace("/", "_")}.png')
    print('saved', n, im.size, os.path.getsize(dst) // 1024, 'KB')
