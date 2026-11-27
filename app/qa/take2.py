"""Turn saved Gemini screenshots into app images.
usage: python qa/take2.py <blob-suffix>=<name> ...   e.g.  2m88ck=companions/lumi
(blob-suffix = the last part of the saved file name mcp-claude-in-chrome-blob-<ts>-<suffix>.png)
"""
import glob, os, shutil, sys
from PIL import Image

SRC = 'C:/Users/Sandeep/.claude/projects/D--frontend/c670e4e9-c51a-4070-9cf8-de22e206e173/tool-results'
ORIG = 'D:/frontend/bolo-language-tutor/gemini-originals'
OUT = 'D:/frontend/bolo-language-tutor/app/public/img'
os.makedirs(ORIG, exist_ok=True)
for arg in sys.argv[1:]:
    suf, name = arg.split('=')
    hits = glob.glob(f'{SRC}/mcp-claude-in-chrome-blob-*-{suf}.png')
    if not hits:
        print('MISSING', arg); continue
    im = Image.open(hits[0]).convert('RGB')
    w, h = im.size
    # the Gemini sparkle mark sits near the bottom-right corner: keep the top-left 85%
    im = im.crop((int(w * 0.035), int(h * 0.035), int(w * 0.85), int(h * 0.85)))
    dst = f'{OUT}/{name}.jpg'; os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, 'JPEG', quality=86, optimize=True, progressive=True)
    shutil.copy(hits[0], f'{ORIG}/{name.replace("/", "_")}.png')
    print('saved', name, im.size, os.path.getsize(dst) // 1024, 'KB')
