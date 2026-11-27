import re

# ---------- tokens ----------
p = 'src/index.css'; s = open(p, encoding='utf-8').read()
i = s.index(":root, :root[data-theme='dark']"); j = s.index("* { -webkit-tap-highlight-color")
s = s[:i] + """:root, :root[data-theme='dark'] {
  --bg: 10 10 13; --surface: 19 19 24; --surface2: 28 28 35; --line: 255 255 255;
  --ink: 246 246 248; --muted: 162 162 176; --dim: 112 112 128;
  /* single brand accent "Iris" (token names kept: cyan = accent, violet = accent light) */
  --cyan: 139 116 255; --violet: 184 164 255; --mint: 52 211 153; --amber: 255 181 71; --rose: 255 92 122;
  --line-a: 0.08; --card-a: 1; color-scheme: dark;
}
:root[data-theme='light'] {
  --bg: 246 246 249; --surface: 255 255 255; --surface2: 237 237 243; --line: 17 17 26;
  --ink: 17 17 24; --muted: 90 90 108; --dim: 128 128 146;
  --cyan: 98 72 232; --violet: 132 104 245; --mint: 13 148 100; --amber: 180 110 8; --rose: 210 50 85;
  --line-a: 0.09; --card-a: 1; color-scheme: light;
}
""" + s[j:]
i = s.index("@layer components {"); j = s.index("@media (prefers-reduced-motion")
s = s[:i] + """@layer components {
  .glass { background: rgb(var(--surface)); border: 1px solid rgb(var(--line) / var(--line-a)); }
  .hairline { border: 1px solid rgb(var(--line) / var(--line-a)); }
  .grad-text { color: rgb(var(--cyan)); }
  .accent { color: rgb(var(--cyan)); }
  .grad-btn { background: linear-gradient(135deg, #6a4df5, #8b74ff 55%, #a48dff); color: #fff; }
  .eyebrow { font-family: Inter, sans-serif; font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: rgb(var(--muted)); }
}
""" + s[j:]
open(p, 'w', encoding='utf-8').write(s)

p = 'tailwind.config.js'; s = open(p, encoding='utf-8').read()
s = s.replace("cyan: v('cyan'),", "cyan: v('cyan'), accent: v('cyan'),")
s = s.replace("glow: '0 0 32px rgb(var(--cyan) / 0.35)', glowv: '0 0 40px rgb(var(--violet) / 0.35)'", "glow: '0 10px 30px rgb(var(--cyan) / 0.28)', glowv: '0 10px 30px rgb(var(--violet) / 0.25)'")
s = s.replace("display: ['\"Space Grotesk\"', 'Inter'", "display: ['\"Plus Jakarta Sans\"', 'Inter'")
open(p, 'w', encoding='utf-8').write(s)

p = 'index.html'; s = open(p, encoding='utf-8').read()
s = s.replace('family=Space+Grotesk:wght@400;500;600;700', 'family=Plus+Jakarta+Sans:wght@500;600;700;800').replace('#080D1B', '#0A0A0D')
open(p, 'w', encoding='utf-8').write(s)

# ---------- ui kit ----------
p = 'src/components/ui.tsx'; s = open(p, encoding='utf-8').read()
i = s.index("/** Decorative animated background")
s = s[:i] + open('qa/kit_extra.tsx', encoding='utf-8').read()
rep = [
    ("primary: 'grad-btn shadow-glow font-semibold', ghost: 'hairline bg-ink/5 text-ink', soft: 'bg-cyan/15 text-cyan hairline'", "primary: 'grad-btn shadow-glow font-bold', ghost: 'border border-ink/25 bg-transparent text-ink font-semibold', soft: 'bg-cyan/15 text-cyan font-semibold'"),
    ("min-h-[56px] rounded-xl2 px-5 flex items-center justify-center gap-2 font-display text-[16px]", "min-h-[56px] rounded-full px-6 flex items-center justify-center gap-2 font-display text-[16px]"),
    ("'bg-cyan/15 text-cyan border border-cyan/60 shadow-[0_0_18px_rgb(var(--cyan)/0.22)]' : 'bg-ink/5 text-ink/85 hairline'", "'bg-ink text-bg border border-ink font-semibold' : 'bg-transparent text-ink/85 border border-ink/15'"),
    ("className={`glass rounded-xl3 p-4 ${glow ? 'border-cyan/50 shadow-glow' : ''}", "className={`glass rounded-xl3 p-4 ${glow ? '!border-cyan/60' : ''}"),
    ("style={{ filter: `drop-shadow(0 0 6px ${color})` }} />", "/>"),
    ('className="absolute top-0 w-10 h-1 rounded-full bg-cyan shadow-glow" />', 'className="absolute top-0 w-8 h-[3px] rounded-full bg-cyan" />'),
    ("bg-surface border-t border-cyan/30 px-5", "bg-surface border-t border-ink/10 px-5"),
]
for a, b in rep:
    print(s.count(a), a[:50]); s = s.replace(a, b)
open(p, 'w', encoding='utf-8').write(s)

# ---------- data: one accent, image paths ----------
p = 'src/lib/data.ts'; s = open(p, encoding='utf-8').read()
s = re.sub(r"hue: \['#[0-9A-Fa-f]{6}', '#[0-9A-Fa-f]{6}'\]", "hue: ['#8B74FF', '#B8A4FF']", s)
s = re.sub(r"hue: \['#[0-9A-Fa-f]{6}', '#[0-9A-Fa-f]{6}', '#[0-9A-Fa-f]{6}'\]", "hue: ['#8B74FF', '#B8A4FF', '#16161C']", s)
s = s.replace("  hue: [string, string];    // orb gradient colours (hex)", "  hue: [string, string];    // legacy; the app uses one accent now\n  image: string;            // portrait, /img/companions/<id>.jpg")
for cid in ['kai', 'ada', 'kaka', 'lumi', 'veer']:
    s = s.replace("{ id: '%s', name:" % cid, "{ id: '%s', image: '/img/companions/%s.jpg', name:" % (cid, cid))
s = s.replace("missions: string[]; goal: string; pro?: boolean;", "missions: string[]; goal: string; pro?: boolean; image: string;")
for sid in ['interview', 'airport', 'doctor', 'salary', 'cafe', 'hotel', 'client', 'date']:
    s = s.replace("{ id: '%s', title:" % sid, "{ id: '%s', image: '/img/scenes/%s.jpg', title:" % (sid, sid))
s = s.replace("blurb: string; hue: [string, string]; }", "blurb: string; hue: [string, string]; image: string; }")
for gid in ['wordchain', 'twenty', 'twister', 'debate']:
    s = s.replace("{ id: '%s', title:" % gid, "{ id: '%s', image: '/img/games/%s.jpg', title:" % (gid, gid))
s = s.replace("opening: string; hue: [string, string, string]; }", "opening: string; hue: [string, string, string]; image: string; }")
for e in ['e1', 'e2', 'e3', 'e4', 'e5']:
    s = s.replace("{ id: '%s', season:" % e, "{ id: '%s', image: '/img/story/%s.jpg', season:" % (e, e))
s += """
/** Hero photos used across screens (files live in /public/img/hero). Missing files fall back gracefully. */
export const HERO = {
  welcome1: '/img/hero/welcome1.jpg', welcome2: '/img/hero/welcome2.jpg', welcome3: '/img/hero/welcome3.jpg',
  assess: '/img/hero/assess.jpg', mic: '/img/hero/mic.jpg', vocab: '/img/hero/vocab.jpg', story: '/img/hero/story.jpg',
  progress: '/img/hero/progress.jpg', membership: '/img/hero/membership.jpg', explore: '/img/hero/explore.jpg',
} as const;
"""
open(p, 'w', encoding='utf-8').write(s)
print('done')
