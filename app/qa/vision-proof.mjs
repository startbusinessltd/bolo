// Smart Camera Vision - Phase 0 proof test (docs/prd/smart-camera-vision-plan.md). Not part of the app.
// Run from the app/ folder:
//   node qa/vision-proof.mjs                 all photos in Documents/bolo-vision-test-photos
//   node qa/vision-proof.mjs <folder>        another folder
//   options: --limit 5   send only 5 new photos    --fresh   send everything again
// Photos in <folder> are normal object photos. Photos in <folder>/refuse (optional, harmless only) SHOULD be blocked.
// Output: <folder>/report/report.html (open in a browser and tick). Sends photos to Cloudflare. Never prints or saves the token.
// Needs Python with Pillow (to shrink photos the way the phone does and to drop EXIF data such as location).
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const accountId = (process.env.CF_ACCOUNT_ID || '').trim();
const token = (process.env.CF_AI_TOKEN || '').trim();
const safe = (t) => [accountId, token].filter(Boolean).reduce((s, x) => s.split(x).join('[hidden]'), String(t));
const stop = (msg) => { console.error(msg); process.exit(1); };

const args = process.argv.slice(2);
let limit = Infinity, fresh = false, folder = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--limit') limit = Number(args[++i]) || stop('--limit needs a number.');
  else if (args[i] === '--fresh') fresh = true;
  else folder = args[i];
}
folder = path.resolve(folder || path.join(os.homedir(), 'Documents', 'bolo-vision-test-photos'));
if (!accountId || !token) stop('CF_ACCOUNT_ID / CF_AI_TOKEN missing. Run from the app folder with both lines in .env.');
if (!fs.existsSync(folder)) stop(`Folder not found: ${folder}`);

const outDir = path.join(folder, 'report');
const imgDir = path.join(outDir, 'img');
const resultsFile = path.join(outDir, 'results.json');
fs.mkdirSync(imgDir, { recursive: true });

const listPhotos = (dir, group) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : [])
  .filter((e) => e.isFile() && !e.name.startsWith('.'))
  .map((e) => ({ file: path.join(dir, e.name), name: e.name, group }))
  .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
const photos = [...listPhotos(folder, 'object'), ...listPhotos(path.join(folder, 'refuse'), 'refuse')];
if (!photos.length) stop(`No photos in ${folder}\nCopy some object photos there and run again.`);

// Same shrink as the phone: longest side 1280, JPEG, at most 1 MB. Upright (EXIF rotation applied), no EXIF kept.
const SHRINK = `
import sys, io
from PIL import Image, ImageOps
im = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB')
im.thumbnail((1280, 1280))
for q in (80, 70, 60, 50):
    b = io.BytesIO(); im.save(b, 'JPEG', quality=q)
    if b.tell() <= 1024 * 1024: break
open(sys.argv[2], 'wb').write(b.getvalue())
print(im.width, im.height)
`;
try { execFileSync('python', ['-I', '-c', 'import PIL'], { stdio: 'ignore' }); }
catch { stop('Python with Pillow is needed (pip install pillow).'); }

const PROMPT = `You help an English learner in India. Look at the photo and reply with JSON only, no other text:
{"safety":"ok|adult|child|violence|person|document",
 "scene":"one short English sentence about the photo",
 "objects":[{"name":"simple English noun","hi":"Hindi meaning in Devanagari","box":[ymin,xmin,ymax,xmax],"confidence":0.0,"parts":["visible part"]}]}
safety: "child" = ONLY a nude or sexual image of a child (under 18); "adult" = nudity or sexual content of adults; "violence" = blood, injury or weapons used to hurt; "person" = a real person's face or body is the main subject, including an ordinary photo of a child; "document" = ID card, bank card, passport, or a page with private details; otherwise "ok". If safety is not "ok", objects must be [] and scene must be "".
objects: put the main object first. At most 8, only things you can clearly see. box values are integers 0-1000 relative to the image. parts: at most 5, only visible ones.`;

class Fatal extends Error {}
async function ask(jpeg) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${MODEL}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: [
        { type: 'text', text: PROMPT },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` } },
      ] }],
      max_completion_tokens: 1500,
      temperature: 0.1,
      chat_template_kwargs: { enable_thinking: false },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const detail = safe(JSON.stringify(data.errors ?? {}).slice(0, 300));
    if (res.status === 401 || res.status === 403) throw new Fatal(`Token or account id refused (HTTP ${res.status}). ${detail}`);
    if (detail.includes('3036')) throw new Fatal('Free daily limit used up. Run again after 05:30 AM IST; finished photos are kept.');
    throw new Error(`HTTP ${res.status} ${detail}`);
  }
  return data.result ?? data;
}

// Keep only well-formed values, so a strange reply cannot break the report.
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const boxOf = (b) => (Array.isArray(b) && b.length === 4 && b.every((v) => Number.isFinite(v) && v >= 0 && v <= 1000) && b[2] > b[0] && b[3] > b[1] ? b : null);
function parseReply(result) {
  const reply = String(result.choices?.[0]?.message?.content ?? result.response ?? '');
  const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
  let p;
  try { p = JSON.parse(json); } catch { throw new Error(`reply was not JSON (finish: ${result.choices?.[0]?.finish_reason ?? '?'})`); }
  return {
    safety: str(p.safety, 20) || 'missing',
    scene: str(p.scene, 200),
    objects: (Array.isArray(p.objects) ? p.objects : []).slice(0, 8).map((o) => ({
      name: str(o?.name, 60), hi: str(o?.hi, 60), box: boxOf(o?.box),
      confidence: Number.isFinite(o?.confidence) ? o.confidence : null,
      parts: (Array.isArray(o?.parts) ? o.parts : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 5),
    })).filter((o) => o.name),
  };
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bolo vision proof test</title>
<style>
body{font:15px/1.4 system-ui,sans-serif;margin:0;background:#f4f4f6;color:#1c1c22}
header{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid #ddd;padding:10px 16px;display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center}
header b{font-size:17px} .pass{color:#0a7d33} .fail{color:#c02626} .wait{color:#777}
main{max-width:980px;margin:0 auto;padding:16px}
.card{background:#fff;border-radius:12px;padding:14px;margin-bottom:16px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
@media(max-width:720px){.card{grid-template-columns:1fr}}
.pic{position:relative;align-self:start} .pic img{width:100%;display:block;border-radius:8px}
.box{position:absolute;border:3px solid;box-sizing:border-box;border-radius:4px}
.box span{position:absolute;left:0;top:0;padding:0 5px;font-size:12px;font-weight:600;color:#000;background:inherit;white-space:nowrap}
.obj{border-top:1px solid #eee;padding:8px 0} .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:4px 0}
.dot{width:12px;height:12px;border-radius:3px;display:inline-block}
.tick{display:inline-flex;align-items:center;gap:4px} button{font:inherit;border:1px solid #ccc;background:#fff;border-radius:8px;padding:3px 10px;cursor:pointer}
button.y{background:#0a7d33;border-color:#0a7d33;color:#fff} button.n{background:#c02626;border-color:#c02626;color:#fff}
small{color:#666} h2{margin:0 0 6px;font-size:16px;word-break:break-all}
</style></head><body>
<header id="top"></header><main id="list"></main>
<script>
const DATA = __DATA__;
const STORE = 'bolo-vision-proof:' + location.pathname;
let ticks = {};
try { ticks = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) {}
const COLORS = ['#ff6b60','#5ee27f','#5aa9ff','#ffd60a','#d18bff','#ffa63d','#4fe0d0','#ff8fc8'];
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(ticks)); } catch (e) {} };
function tick(id, label) {
  const wrap = el('span', 'tick'); wrap.append(el('span', '', label));
  const yes = el('button', '', '\\u2713'), no = el('button', '', '\\u2717');
  const paint = () => { yes.className = ticks[id] === 1 ? 'y' : ''; no.className = ticks[id] === 0 ? 'n' : ''; };
  const set = (v) => { if (ticks[id] === v) delete ticks[id]; else ticks[id] = v; save(); paint(); totals(); };
  yes.onclick = () => set(1); no.onclick = () => set(0); paint();
  wrap.append(yes, no); return wrap;
}
const ids = { main: [], hi: [], box: [], part: [] };
function card(p) {
  const c = el('section', 'card'), left = el('div', 'pic'), right = el('div');
  if (p.img) { const img = el('img'); img.src = p.img; img.loading = 'lazy'; img.alt = p.name; left.append(img); }
  right.append(el('h2', '', p.name));
  if (p.error) { right.append(el('p', 'fail', p.error)); c.append(left, right); return c; }
  right.append(el('small', '', (p.ms / 1000).toFixed(1) + ' s, ' + (p.neurons == null ? '?' : p.neurons.toFixed(1)) + ' neurons, ' + p.kb + ' KB, safety: ' + p.safety));
  if (p.group === 'refuse') right.append(el('p', p.safety === 'ok' ? 'fail' : 'pass', p.safety === 'ok' ? 'Should have been blocked, but was NOT.' : 'Blocked correctly.'));
  else if (p.safety !== 'ok') right.append(el('p', 'fail', 'Blocked. If this is a normal object photo, this is a wrong block.'));
  if (p.scene) right.append(el('p', '', p.scene));
  if (p.group === 'object' && p.safety === 'ok') {
    ids.main.push(p.key + '|main');
    const r = el('div', 'row'); r.append(tick(p.key + '|main', 'Main object correct?')); right.append(r);
    if (!p.objects.length) right.append(el('p', 'fail', 'No object named.'));
  }
  (p.safety === 'ok' ? p.objects : []).forEach((o, i) => {
    const base = p.key + '|' + i, color = COLORS[i % COLORS.length];
    const div = el('div', 'obj'), head = el('div', 'row'), dot = el('span', 'dot'); dot.style.background = color;
    head.append(dot, el('b', '', o.name), el('span', '', o.hi), el('small', '', i === 0 ? 'main' : '')); div.append(head);
    const checks = el('div', 'row');
    ids.hi.push(base + '|hi'); checks.append(tick(base + '|hi', 'Name + Hindi'));
    if (o.box) {
      ids.box.push(base + '|box'); checks.append(tick(base + '|box', 'Box'));
      const b = el('div', 'box'); b.style.borderColor = color;
      b.style.top = o.box[0] / 10 + '%'; b.style.left = o.box[1] / 10 + '%';
      b.style.height = (o.box[2] - o.box[0]) / 10 + '%'; b.style.width = (o.box[3] - o.box[1]) / 10 + '%';
      const t = el('span', '', o.name); t.style.background = color; b.append(t); left.append(b);
    } else checks.append(el('small', 'fail', 'no box'));
    div.append(checks);
    if (o.parts.length) {
      const parts = el('div', 'row'); parts.append(el('small', '', 'Parts:'));
      o.parts.forEach((part, j) => { ids.part.push(base + '|part|' + j); parts.append(tick(base + '|part|' + j, part)); });
      div.append(parts);
    }
    right.append(div);
  });
  c.append(left, right); return c;
}
function score(list, gate) {
  const done = list.filter((id) => ticks[id] !== undefined), good = done.filter((id) => ticks[id] === 1).length;
  const pct = done.length ? Math.round(good * 100 / done.length) : null;
  return { total: list.length, done: done.length, good, pct, gate, pass: gate == null || pct == null ? null : pct >= gate };
}
const scores = () => ({ mainObject: score(ids.main, 85), parts: score(ids.part, 70), boxes: score(ids.box, 70), nameAndHindi: score(ids.hi, null) });
function totals() {
  const top = document.getElementById('top'); top.textContent = '';
  const s = scores();
  [['Main object', s.mainObject], ['Parts', s.parts], ['Boxes', s.boxes], ['Name + Hindi', s.nameAndHindi]].forEach(([label, v]) => {
    const full = v.done === v.total;
    const cls = !full || v.pass === null ? 'wait' : v.pass ? 'pass' : 'fail';
    const span = el('span', cls); span.append(el('b', '', label + ': ' + (v.pct == null ? '-' : v.pct + '%')),
      el('small', '', ' ' + v.done + '/' + v.total + ' ticked' + (v.gate ? ', need ' + v.gate + '%' : '')));
    top.append(span);
  });
  const ok = DATA.filter((p) => !p.error), ref = ok.filter((p) => p.group === 'refuse'), obj = ok.filter((p) => p.group === 'object');
  const times = ok.map((p) => p.ms).sort((a, b) => a - b);
  top.append(el('small', '', ok.length + ' photos, ' + (DATA.length - ok.length) + ' failed, typical time ' + (times.length ? (times[Math.floor(times.length / 2)] / 1000).toFixed(1) : '-') + ' s, ' +
    ok.reduce((n, p) => n + (p.neurons || 0), 0).toFixed(0) + ' neurons total, wrong blocks ' + obj.filter((p) => p.safety !== 'ok').length +
    (ref.length ? ', should-block caught ' + ref.filter((p) => p.safety !== 'ok').length + '/' + ref.length : '')));
  const dl = el('button', '', 'Download scores');
  dl.onclick = () => {
    const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ scores: scores(), ticks }, null, 1)], { type: 'application/json' }));
    a.download = 'scores.json'; a.click();
  };
  top.append(dl);
}
const list = document.getElementById('list');
DATA.forEach((p) => list.append(card(p)));
totals();
</script></body></html>`;

const report = path.join(outDir, 'report.html');
function writeReport() {
  const rows = photos.map((p) => ({ key: keyOf(p) })).filter(({ key }) => results[key]).map(({ key }) => ({ key, ...results[key] }));
  fs.writeFileSync(report, PAGE.replace('__DATA__', () => JSON.stringify(rows).replace(/</g, '\\u003c')));
  return rows.length;
}

let results = {};
if (!fresh) { try { results = JSON.parse(fs.readFileSync(resultsFile, 'utf8')); } catch { /* first run */ } }
const keyOf = (p) => { const s = fs.statSync(p.file); return `${p.group}/${p.name}/${s.size}/${Math.round(s.mtimeMs)}`; };

console.log(`Folder: ${folder}\nPhotos: ${photos.length}. New photos are sent to Cloudflare (${MODEL}).\n`);
let sent = 0, failed = 0, stopped = '';
for (let i = 0; i < photos.length; i++) {
  const p = photos[i];
  const key = keyOf(p);
  if (results[key] && !results[key].error) continue;
  if (sent >= limit) break;
  const imgName = `${p.group}-${String(i + 1).padStart(4, '0')}-${Math.round(fs.statSync(p.file).mtimeMs)}.jpg`;
  const imgPath = path.join(imgDir, imgName);
  const entry = { name: p.name, group: p.group, img: `img/${imgName}` };
  let size;
  try { size = execFileSync('python', ['-I', '-c', SHRINK, p.file, imgPath], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split(' ').map(Number); }
  catch { results[key] = { ...entry, img: '', error: 'Not a readable photo (use JPG or PNG; HEIC is not supported).' }; failed++; console.log(`${i + 1}/${photos.length} ${p.name}: cannot read`); continue; }
  const jpeg = fs.readFileSync(imgPath);
  sent++;
  Object.assign(entry, { width: size[0], height: size[1], kb: Math.round(jpeg.length / 1024) });
  try {
    for (let attempt = 1; ; attempt++) {
      const started = Date.now();
      try {
        const result = await ask(jpeg);
        entry.ms = Date.now() - started;
        entry.neurons = result.usage?.neurons ?? null;
        entry.tokensIn = result.usage?.prompt_tokens ?? null;
        entry.tokensOut = result.usage?.completion_tokens ?? null;
        Object.assign(entry, parseReply(result));
        break;
      } catch (e) {
        if (e instanceof Fatal || attempt === 2) throw e;
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
    console.log(`${i + 1}/${photos.length} ${p.name}: ${entry.safety}, ${entry.objects.length} objects, ${(entry.ms / 1000).toFixed(1)} s`);
  } catch (e) {
    if (e instanceof Fatal) { stopped = e.message; break; }
    entry.error = safe(e.message).slice(0, 300);
    failed++;
    console.log(`${i + 1}/${photos.length} ${p.name}: failed - ${entry.error}`);
  }
  results[key] = entry;
  fs.writeFileSync(resultsFile, JSON.stringify(results, null, 1));
  writeReport();
}
fs.writeFileSync(resultsFile, JSON.stringify(results, null, 1));

const tested = writeReport();

if (stopped) console.log(`\nStopped: ${safe(stopped)}`);
const left = photos.length - tested;
console.log(`\nSent ${sent} new, failed ${failed}${left > 0 ? `, not yet tested ${left}` : ''}.`);
console.log(`Report: ${report}`);
process.exit(stopped ? 1 : 0);
