// Phase 4 unit checks, no server: the QR code maker (src/lib/growth/qr.ts, FEAT-032) and the goal track catalogue
// (src/lib/growth/tracks.ts, FEAT-031).
// Run: node qa/v8-growth-unit.mjs
// QR: every matrix is compared with the python `qrcode` package (qa/v8-qrcheck.py) when python + qrcode are installed;
// otherwise with fingerprints saved from that package (GOLDEN below). Same text + version + mask = same matrix.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail.slice(0, 400) : JSON.stringify(detail).slice(0, 400)}`); } };
const section = (s) => console.log(`\n== ${s}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v8unit-'));
const out = path.join(tmp, 'qr.mjs');
await build({ entryPoints: [path.join(APP, 'src', 'lib', 'growth', 'qr.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'silent' });
const { qrMatrix, qrPath } = await import(pathToFileURL(out).href);

const CASES = [
  ['https://bolo.bsoft.ltd/f/ABCDEFGH23', 3, 0], ['https://bolo.bsoft.ltd/f/ABCDEFGH23', 3, 5], ['https://bolo.bsoft.ltd/f/ZXCVBNMK98', 3, 7],
  ['HELLO', 1, 0], ['hello world', 1, 3], ['Bolo', 1, 6], ['1234567890', 1, 2],
  ['https://bolo.bsoft.ltd/c/STMB89PY', 3, 1], ['https://bolo.bsoft.ltd/c/STMB89PY', 3, 4], ['bolo.ltd/c/AB', 2, 1],
  ['नमस्ते दोस्त', 3, 2], ['x'.repeat(40), 3, 3], ['y'.repeat(60), 4, 6], ['z'.repeat(80), 5, 0],
  ['The quick brown fox jumps over the lazy dog. '.repeat(2), 6, 1], ['a'.repeat(120), 7, 5],
  ['b'.repeat(140), 8, 2], ['c'.repeat(170), 9, 7], ['https://bolo.example.test/f/ABCDEFGHJK?x=1', 4, 3],
];
// sha256 of the python qrcode matrix ("0"/"1" rows joined by "\n") for each case above
let GOLDEN = {}; try { GOLDEN = JSON.parse(fs.readFileSync(path.join(APP, 'qa', 'v8-qr-golden.json'), 'utf8')); } catch { /* made with --save */ }
const hash = (m) => crypto.createHash('sha256').update(m.map((r) => r.map((c) => (c ? '1' : '0')).join('')).join('\n')).digest('hex');

section('QR code maker vs the python qrcode package');
const py = spawnSync('python', ['-I', '-c', 'import qrcode'], { encoding: 'utf8' });
const live = py.status === 0;
console.log(live ? '(python qrcode found: comparing live)' : '(python qrcode not installed: comparing with saved fingerprints)');
let same = 0; const diff = [];
for (const [text, ver, mask] of CASES) {
  const mine = qrMatrix(text, { version: ver, mask });
  let ref;
  if (live) { const r = spawnSync('python', ['-I', path.join(APP, 'qa', 'v8-qrcheck.py'), text, String(ver), String(mask)], { encoding: 'utf8' }); ref = r.status === 0 ? hash(JSON.parse(r.stdout)) : `python failed: ${r.stderr}`; }
  else ref = GOLDEN[`${text}|${ver}|${mask}`];
  if (ref && hash(mine) === ref) same++; else diff.push(`${text.slice(0, 20)} v${ver} m${mask}`);
}
check(`all ${CASES.length} matrices match (versions 1-9, all 8 masks)`, same === CASES.length, diff);
if (live && process.argv.includes('--save')) {
  const g = {}; for (const [text, ver, mask] of CASES) g[`${text}|${ver}|${mask}`] = hash(JSON.parse(spawnSync('python', ['-I', path.join(APP, 'qa', 'v8-qrcheck.py'), text, String(ver), String(mask)], { encoding: 'utf8' }).stdout));
  fs.writeFileSync(path.join(APP, 'qa', 'v8-qr-golden.json'), JSON.stringify(g, null, 1) + '\n'); console.log('saved fingerprints');
}

section('QR: automatic choices');
{
  const m = qrMatrix('https://bolo.bsoft.ltd/f/ABCDEFGH23');
  check('an invite link fits version 3 (29 x 29)', m.length === 29 && m.every((r) => r.length === 29), m.length);
  const finder = (r, c) => [0, 6].every((i) => m[r + i][c] && m[r][c + i] && m[r + 6][c + i] && m[r + i][c + 6]) && m[r + 3][c + 3];
  check('three finder patterns in place', finder(0, 0) && finder(0, 22) && finder(22, 0));
  const best = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => qrMatrix('https://bolo.bsoft.ltd/f/ABCDEFGH23', { mask: k }));
  check('the chosen mask is one of the eight valid ones', best.some((b) => hash(b) === hash(m)));
  const p = qrPath('https://bolo.bsoft.ltd/f/ABCDEFGH23');
  check('qrPath adds a 4-module quiet zone (29 + 8 = 37 wide)', p.n === 37 && p.path.length > 500, { n: p.n, head: p.path.slice(0, 60) });
  let threw = false; try { qrMatrix('q'.repeat(400)); } catch { threw = true; }
  check('too long for version 9: refuses instead of drawing a broken code', threw);
}

section('goal track catalogue');
{
  const tracks = fs.readFileSync(path.join(APP, 'src', 'lib', 'growth', 'tracks.ts'), 'utf8');
  const data = fs.readFileSync(path.join(APP, 'src', 'lib', 'data.ts'), 'utf8');
  const block = (name) => { const i = data.indexOf(`export const ${name}`); return data.slice(i, data.indexOf('\n];', i)); };
  const ids = (src) => new Set([...src.matchAll(/^\s*\{ id: '([\w-]+)'/gm)].map((m) => m[1]));
  const companions = ids(block('COMPANIONS')), scenarios = ids(block('SCENARIOS'));
  const steps = [...tracks.matchAll(/\{ id: '([\w-]+)', kind: '(talk|scenario|mock)'(?:, companion: '([\w-]+)')?(?:, scenario: '([\w-]+)')?/g)].map((m) => ({ id: m[1], kind: m[2], companion: m[3], scenario: m[4] }));
  check(`19 steps across the three tracks (7 + 7 + 5)`, steps.length === 19, steps.length);
  check('step ids are unique', new Set(steps.map((s) => s.id)).size === steps.length);
  check('every talk step uses a real companion', steps.filter((s) => s.kind === 'talk').every((s) => companions.has(s.companion)), steps.filter((s) => s.kind === 'talk' && !companions.has(s.companion)));
  check('every role-play step uses a real scenario', steps.filter((s) => s.kind === 'scenario').every((s) => scenarios.has(s.scenario)), steps.filter((s) => s.kind === 'scenario' && !scenarios.has(s.scenario)));
  check('exactly one mock step (the IELTS track ends with it)', steps.filter((s) => s.kind === 'mock').length === 1 && steps[steps.length - 1].kind === 'mock');
  const titles = [...tracks.matchAll(/title: \{ en: '((?:[^'\\]|\\.)*)', hi: '((?:[^'\\]|\\.)*)' \}/g)];
  check('every title has English and Hindi (Devanagari)', titles.length >= 22 && titles.every((t) => t[1] && /[ऀ-ॿ]/.test(t[2])), titles.length);
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ok */ }
console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
