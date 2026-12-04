// Bolo v8 QA (Phase 2): smaller voice audio. /api/tts answers MP3 when the app asks (Accept: audio/mpeg), WAV otherwise.
//   node qa/v8-tts-mp3.mjs
// Starts a stub speech server on 8901 (a real 24 kHz 16-bit WAV of a changing tone, NOT a real voice) and the Bolo API on
// 8902 with a temp DATA_DIR, then: default answer is still WAV; MP3 when asked, ~10x smaller; the MP3 is cached (memory,
// disk, after a restart); odd WAV from the speech server falls back to WAV; headless Edge decodes the MP3 to the same length
// as the WAV; the app code asks for MP3 and test-decodes the first one; no AI/SMS keys.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const MITHI_PORT = 8901, API_PORT = 8902, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---- stub speech server: 24 kHz mono 16-bit WAV, length follows the text; "odd" in the text = 8-bit WAV (cannot be encoded)
function wavOf(seconds, bits = 16) {
  const rate = 24000, n = Math.round(rate * seconds), bps = bits / 8;
  const b = Buffer.alloc(44 + n * bps);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * bps, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * bps, 28); b.writeUInt16LE(bps, 32); b.writeUInt16LE(bits, 34); b.write('data', 36); b.writeUInt32LE(n * bps, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.sin(2 * Math.PI * (180 + 60 * Math.sin(i / 4000)) * i / rate) * (0.3 + 0.2 * Math.sin(i / 1500));
    if (bits === 16) b.writeInt16LE(Math.round(v * 20000), 44 + i * 2); else b.writeUInt8(128 + Math.round(v * 100), 44 + i);
  }
  return b;
}
let synthCalls = 0;
const mithi = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    if (req.url !== '/speak') { res.writeHead(404); return res.end(); }          // /api/info 404 = "not up": no warm-up during the test
    let text = ''; try { text = JSON.parse(raw).text || ''; } catch { /* */ }
    synthCalls++;
    res.writeHead(200, { 'Content-Type': 'audio/wav' }); res.end(wavOf(Math.max(0.6, text.length * 0.06), /odd/.test(text) ? 8 : 16));
  });
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-mp3-'));
const DATA = path.join(tmp, 'data'); fs.mkdirSync(DATA);
let child = null;
async function startApi() {
  child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: String(API_PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'),
    NODE_ENV: '', AUTH_REQUIRED: 'false', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', MITHI_URL: `http://127.0.0.1:${MITHI_PORT}`, MITHI_KEY: '', MITHI_FALLBACK_URL: '', OPS_WEBHOOK_URL: '', MOD_WEBHOOK_URL: '' } });
  let err = ''; child.stderr.on('data', (d) => { err += d; if (process.env.QA_DEBUG) process.stderr.write(d); }); child.stdout.on('data', () => {});
  for (let i = 0; i < 100; i++) { try { await fetch(`${API}/api/health`); return; } catch { await sleep(150); } }
  throw new Error('API did not start: ' + err.slice(0, 400));
}
async function stopApi() { if (!child) return; child.kill(); await new Promise((r) => child.once('exit', r)); child = null; }
async function token() {
  const s = await (await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000058001' }) })).json();
  const v = await (await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000058001', code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) })).json();
  return v.token || '';
}
let TOKEN = '';
async function tts(text, accept) {
  const t = performance.now();
  const r = await fetch(`${API}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}), ...(accept ? { Accept: accept } : {}) }, body: JSON.stringify({ text, lang: 'en', voice: 'anirban' }) });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, type: r.headers.get('content-type'), how: (r.headers.get('x-tts') || '').split(';')[0], vary: r.headers.get('vary'), buf, ms: performance.now() - t };
}
const isMp3 = (b) => b.length > 64 && ((b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0));
const ASK = 'audio/mpeg, audio/wav;q=0.5';

try {
  await new Promise((r) => mithi.listen(MITHI_PORT, '127.0.0.1', r));
  await startApi();
  TOKEN = await token();
  const LINE = 'Hello there, how was your day at work today?';

  section('server: WAV by default, MP3 when asked');
  const w = await tts(LINE);
  check('no Accept header: audio/wav exactly as before (old apps)', w.status === 200 && w.type === 'audio/wav' && w.buf.toString('ascii', 0, 4) === 'RIFF', { s: w.status, t: w.type });
  check('Vary: Accept is set (no proxy mixes the two)', /accept/i.test(w.vary || ''), w.vary);
  const m = await tts(LINE, ASK);
  check('Accept: audio/mpeg -> audio/mpeg with MP3 bytes', m.status === 200 && m.type === 'audio/mpeg' && isMp3(m.buf), { s: m.status, t: m.type, head: m.buf.subarray(0, 4).toString('hex') });
  const ratio = w.buf.length / Math.max(1, m.buf.length);
  check(`MP3 is at least 6x smaller than the WAV (${w.buf.length} -> ${m.buf.length} bytes, ${ratio.toFixed(1)}x)`, ratio >= 6, ratio);
  const secs = (w.buf.length - 44) / 48000;
  check(`MP3 is about 5 KB per second of speech (${(m.buf.length / secs / 1024).toFixed(1)} KB/s)`, m.buf.length / secs <= 7 * 1024, m.buf.length / secs);
  check('the WAV made for the first request was reused for the MP3 (one synth)', synthCalls === 1, synthCalls);
  const accept2 = await tts(LINE, 'audio/wav');
  check('Accept: audio/wav -> WAV', accept2.type === 'audio/wav');

  section('server: the MP3 is cached');
  const m2 = await tts(LINE, ASK);
  check('second MP3 request comes from memory, same bytes', m2.how === 'memory' && m2.buf.equals(m.buf), m2.how);
  await sleep(400);
  const files = fs.readdirSync(path.join(DATA, 'tts-cache'));
  check('the MP3 is on disk next to the WAV', files.some((f) => f.endsWith('.mp3')) && files.some((f) => f.endsWith('.wav')), files);
  await stopApi(); await startApi(); TOKEN = await token();
  const m3 = await tts(LINE, ASK);
  check('after a restart the MP3 comes from disk, no new synth', m3.how === 'disk' && m3.buf.equals(m.buf) && synthCalls === 1, { how: m3.how, synthCalls });
  // many at once: one synth, one encode, all get MP3
  const many = await Promise.all(Array.from({ length: 6 }, () => tts('Six learners ask for the same line at once.', ASK)));
  check('6 parallel requests for a new line: all MP3, one synth', many.every((x) => x.status === 200 && x.type === 'audio/mpeg') && synthCalls === 2, { types: many.map((x) => x.type), synthCalls });

  section('server: fallback to WAV');
  const odd = await tts('An odd clip the encoder cannot read.', ASK);
  check('a WAV the encoder cannot read (8-bit) is sent as WAV, not an error', odd.status === 200 && odd.type === 'audio/wav' && odd.buf.toString('ascii', 0, 4) === 'RIFF', { s: odd.status, t: odd.type });
  const bad = await tts('', ASK);
  check('empty text still 400', bad.status === 400);

  section('server: health counters');
  const h = await (await fetch(`${API}/api/health`)).json();
  check('public /api/health does not expose the encoder counters', !('ttsMp3' in h));

  section('browser: Edge decodes the MP3 to the same length');
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--autoplay-policy=no-user-gesture-required', '--no-first-run'] });
  try {
    const page = await browser.newPage();
    await page.goto('about:blank');
    const dec = await page.evaluate(async (mp3, wav) => {
      const ac = new AudioContext();
      const a = await ac.decodeAudioData(Uint8Array.from(atob(mp3), (c) => c.charCodeAt(0)).buffer);
      const b = await ac.decodeAudioData(Uint8Array.from(atob(wav), (c) => c.charCodeAt(0)).buffer);
      let peak = 0; const d = a.getChannelData(0); for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
      return { mp3: a.duration, wav: b.duration, peak, canPlay: new Audio().canPlayType('audio/mpeg') };
    }, m.buf.toString('base64'), w.buf.toString('base64'));
    check(`Edge decodes the MP3 (${dec.mp3.toFixed(2)} s vs WAV ${dec.wav.toFixed(2)} s, within 0.15 s)`, Math.abs(dec.mp3 - dec.wav) <= 0.15, dec);
    check('the decoded MP3 has real sound (not silence)', dec.peak > 0.2, dec.peak);
    check('Edge says it can play audio/mpeg', !!dec.canPlay, dec.canPlay);
  } finally { await browser.close(); }

  section('app code');
  const voice = fs.readFileSync(path.join(APP, 'src', 'lib', 'voice.ts'), 'utf8');
  check('the app asks for MP3 with a WAV fallback in the Accept header', /Accept: 'audio\/mpeg, audio\/wav;q=0\.5'/.test(voice));
  check('the app test-decodes the first MP3 and falls back to WAV for good if it fails', /mp3State = \(await mp3Decodes\(buf\)\) \? 'ok' : 'bad'/.test(voice) && /if \(mp3State === 'bad'\) return await get\(false\)/.test(voice));
} catch (e) {
  check('suite ran to the end', false, String(e?.stack || e).slice(0, 600));
} finally {
  await stopApi().catch(() => {});
  mithi.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
