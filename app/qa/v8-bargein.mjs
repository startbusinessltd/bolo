// FEAT-022 Part 3 (M4): talk over Kai. Silero VAD (onnxruntime-web, WASM) in headless Edge with a fake microphone.
// Run: node qa/v8-bargein.mjs
// Starts its own API on port 8960 (fresh temp DATA_DIR, BOLO_TEST_LLM=stub, no AI / SMS keys) and the app's own Vite config
// on 8961 (so the /vad/ files come exactly the way the app serves them; live reload off). Only ports 8960-8961 are used.
// The fake microphone plays a WAV made for this run: 6 s silence, a spoken English sentence (Windows SAPI voice; a synthetic
// voice-like buzz when SAPI is missing), 10 s silence, looped by the browser. Text to speech and speech to text are answered
// inside the page (a long tone as "Kai", a fixed transcript), so no AI is needed. Harness page: qa/_v8-bargein-harness/ (removed at the end).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8960, WEB_PORT = 8961;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const HARNESS = path.join(APP, 'qa', '_v8-bargein-harness');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v8barge-'));
const SILENCE_S = 6, TAIL_S = 10;

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 700)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- the fake microphone file
function wav16(samples, rate = 16000) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return b;
}
function readWav16(buf) {
  let at = 12; let fmt = null; let data = null;
  while (at + 8 <= buf.length) { const id = buf.toString('ascii', at, at + 4); const n = buf.readUInt32LE(at + 4); if (id === 'fmt ') fmt = { ch: buf.readUInt16LE(at + 10), rate: buf.readUInt32LE(at + 12), bits: buf.readUInt16LE(at + 22) }; if (id === 'data') data = buf.subarray(at + 8, at + 8 + n); at += 8 + n + (n & 1); }
  if (!fmt || !data || fmt.bits !== 16 || fmt.ch !== 1 || fmt.rate !== 16000) return null;
  const out = new Float32Array(data.length / 2); for (let i = 0; i < out.length; i++) out[i] = data.readInt16LE(i * 2) / 32768; return out;
}
function speechSamples() {
  const p = path.join(tmp, 'sapi.wav');
  const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile('${p.replace(/'/g, "''")}', $f); $s.Speak('Hello Kai, wait, I want to tell you about my weekend trip to the mountains.'); $s.Dispose()`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', timeout: 30000 });
  const s = fs.existsSync(p) ? readWav16(fs.readFileSync(p)) : null;
  if (s && s.length > 16000) { let pk = 0; for (const v of s) pk = Math.max(pk, Math.abs(v)); const g = pk > 0 ? 0.7 / pk : 1; return { kind: 'sapi', samples: s.map((v) => v * g) }; }
  // no SAPI: a voice-like buzz (120 Hz pulses, two formants, syllable rhythm)
  const n = 16000 * 4; const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / 16000; const env = Math.max(0, Math.sin(Math.PI * 4 * t)) ** 0.5; const f0 = 120 + 20 * Math.sin(t * 3); out[i] = env * 0.3 * (Math.sin(2 * Math.PI * f0 * t) + 0.5 * Math.sin(2 * Math.PI * 700 * t) * Math.sin(2 * Math.PI * f0 * t) + 0.3 * Math.sin(2 * Math.PI * 1200 * t) * Math.sin(2 * Math.PI * f0 * t)); }
  return { kind: 'synthetic', samples: out };
}
const speech = speechSamples();
const SPEECH_S = speech.samples.length / 16000;
const LOOP_S = SILENCE_S + SPEECH_S + TAIL_S;
const MIC_WAV = path.join(tmp, 'mic.wav');
{
  const all = new Float32Array(Math.round(LOOP_S * 16000)); all.set(speech.samples, SILENCE_S * 16000);
  fs.writeFileSync(MIC_WAV, wav16(all));
}

// ---------------------------------------------------------------- harness + servers
function writeHarness() {
  fs.mkdirSync(HARNESS, { recursive: true });
  fs.writeFileSync(path.join(HARNESS, 'index.html'), `<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>barge-in harness</title></head>
<body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>`);
  fs.writeFileSync(path.join(HARNESS, 'main.tsx'), `import '@/index.css';
import { Suspense, lazy, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { outLevel, useConversation } from '@/lib/voice';
import { companionById } from '@/lib/data';
import { flush } from '@/lib/events';
const Live = lazy(() => import('@/screens/Live'));
const W = window as any;
W.__phases = []; W.__stt = []; W.__events = []; W.__out = () => outLevel.get(); W.__flush = flush;
// "Kai": a long tone (TTS_S seconds) for every piece of speech
const TTS_S = Number(new URLSearchParams(location.search).get('tts') || 18);
function tone(): ArrayBuffer {
  const rate = 16000, n = rate * TTS_S, b = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); str(36, 'data'); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.round(9000 * Math.sin(2 * Math.PI * 220 * i / rate) * (0.6 + 0.4 * Math.sin(i / 2000))), true);
  return b.buffer;
}
const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('/api/tts')) return new Response(tone(), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
  if (url.includes('/api/stt')) {
    const a = (init?.body as FormData).get('audio') as Blob; const at = performance.now();
    const rec: any = { at, size: a.size, type: a.type };
    try {
      const ac = new AudioContext(); const buf = await ac.decodeAudioData(await a.arrayBuffer()); const d = buf.getChannelData(0); const win = Math.round(buf.sampleRate / 10);
      rec.seconds = buf.duration; rec.rms = [];
      for (let i = 0; i + win <= d.length; i += win) { let s = 0; for (let k = i; k < i + win; k++) s += d[k] * d[k]; rec.rms.push(Math.sqrt(s / win)); }
      void ac.close();
    } catch (e) { rec.decodeError = String(e); }
    W.__stt.push(rec);
    return new Response(JSON.stringify({ text: 'I went to the mountains' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.includes('/api/events') && typeof init?.body === 'string') { try { W.__events.push(JSON.parse(init.body)); } catch { /* not json */ } }
  return realFetch(input, init);
};
const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getUserMedia = async (c) => { const s = await gum(c); W.__micAt = W.__micAt || performance.now(); return s; };
function Conv() {
  const c = useConversation({ companion: companionById('kai'), lang: 'en', opener: 'Hello! Tell me about your weekend. What did you do on Saturday and Sunday?' });
  useEffect(() => { W.__phases.push({ phase: c.phase, t: performance.now() }); }, [c.phase]);
  W.__c = c;
  return <div id="conv" data-phase={c.phase} data-barge={String(c.bargeIn)}>
    <button id="start" onClick={() => void c.start()}>start</button><button id="tap" onClick={() => c.interrupt()}>tap</button><button id="stop" onClick={() => c.stop()}>stop</button>
  </div>;
}
const mode = new URLSearchParams(location.search).get('mode');
ReactDOM.createRoot(document.getElementById('root')!).render(mode === 'live'
  ? <MemoryRouter initialEntries={['/live?companion=kai']}><div id="stage" className="relative w-full overflow-hidden bg-bg page-bg isolate" style={{ height: '100vh' }}><Suspense fallback={null}><Routes><Route path="/live" element={<Live />} /></Routes></Suspense></div></MemoryRouter>
  : mode === 'conv' ? <Conv /> : <div id="ready">ready</div>);
`);
}

const kids = [];
let cfgFile = '';
const portFree = (port) => new Promise((res) => { const srv = net.createServer(); srv.once('error', () => res(false)); srv.listen(port, '127.0.0.1', () => srv.close(() => res(true))); });
async function startAll() {
  for (const p of [API_PORT, WEB_PORT]) { for (let i = 0; i < 30 && !(await portFree(p)); i++) await sleep(2000); }
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, NODE_ENV: '', BOLO_TEST_LLM: 'stub', VOICE_STREAMING: '0', EVENTS_ENABLED: '1', AGE_GATE: '0', COURSE_AI: '', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', MITHI_URL: '' }, stdio: 'ignore' }));
  // the app's own vite.config.ts (it serves /vad/), live reload off, /api to this run's server
  cfgFile = path.join(APP, 'node_modules', '.bolo-v8bargein-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { loadConfigFromFile, mergeConfig } from 'vite';
const base = await loadConfigFromFile({ command: 'serve', mode: 'development' }, ${JSON.stringify(path.join(APP, 'vite.config.ts'))});
export default mergeConfig(base.config, { root: ${JSON.stringify(APP)}, server: { hmr: false, watch: null } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, env: { ...process.env, BOLO_API_TARGET: API }, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return dir; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
const json = (r) => r.json();
let nextMobile = 9000080001;
// DPDP opt-in (server/consentlog.js): the test account ticked "Help improve Bolo", so its voice_turn events are kept
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}), consents: { service: true, memory: false, analytics: true } }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}
const seedFor = (a) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, name: 'Tester', username: 'tester', gender: 'female', adult: true, xpImported: true, companionId: 'kai', learnLang: 'en', explainLang: 'en', micGranted: true, settings: { correctionStyle: 'balanced', correctionMode: 'after', speed: 1, subtitles: true, emotionAdaptive: true, haptics: true, smartReminders: true, theme: 'light' } });

// ---------------------------------------------------------------- browser
let browser;
async function phone({ seed = null, local = {}, block = () => false } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const errors = []; const requests = [];
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url(); requests.push(u);
    if (block(u)) { req.respond({ status: 404, contentType: 'text/plain', body: 'nope' }).catch(() => {}); return; }
    req.continue().catch(() => {});
  });
  await page.evaluateOnNewDocument((seed, local) => {
    try {
      if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
      for (const [k, v] of Object.entries(local)) localStorage.setItem(k, v);
    } catch { /* a frame without storage */ }
  }, seed, { 'bolo-events': 'on', ...local });   // this phone said yes to usage events (opt-in)
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
  return { ctx, page, errors, requests };
}
const open = (page, q) => page.goto(`${WEB}/qa/_v8-bargein-harness/index.html?${q}`, { waitUntil: 'domcontentloaded' });
async function waitFor(page, fn, arg, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(fn, arg).catch(() => false)) return true; await sleep(100); }
  return false;
}
const external = (reqs) => reqs.filter((u) => !u.startsWith(WEB) && !u.startsWith(API) && !u.startsWith('data:') && !u.startsWith('blob:'));
/** ms since the fake microphone opened (the WAV starts then: speech at SILENCE_S, again every LOOP_S). */
const micClock = (page) => page.evaluate(() => (window.__micAt ? performance.now() - window.__micAt : -1));

// ---------------------------------------------------------------- tests
async function unitTests() {
  section('frame logic (unit)');
  const { page, errors } = await phone();
  await open(page, 'mode=unit');
  await waitFor(page, () => !!document.getElementById('ready'));
  const r = await page.evaluate(async () => {
    const v = await import('/src/lib/vad.ts');
    // resampler: 48 kHz -> 16 kHz, also across odd chunk sizes
    const rs = v.makeResampler(48000); let n = 0; for (const len of [1000, 77, 2048, 3]) n += rs(new Float32Array(len).fill(0.5)).length;
    const rsVal = v.makeResampler(48000)(new Float32Array(300).fill(0.25));
    const same = v.makeResampler(16000)(new Float32Array(10).fill(1)).length;
    // framer: 512-sample frames, 576 values with the 64 before in front, leftovers kept for the next call
    const frames = []; const fr = v.makeFramer((x, f) => frames.push({ x: Array.from(x), f: Array.from(f) }));
    const ramp = (a, len) => Float32Array.from({ length: len }, (_, i) => a + i);
    fr(ramp(0, 700)); fr(ramp(700, 400));
    // speed check
    const fast = Array(40).fill(4); const slow = [90, 90, 90, ...Array(37).fill(25)]; const warm = [500, 500, 500, ...Array(37).fill(5)];
    // barge detector
    const feedN = (d, f, k) => { let hit = -1; for (let i = 0; i < k; i++) if (d.feed(f) && hit < 0) hit = i; return hit; };
    const d1 = v.bargeDetector(); const quiet = feedN(d1, { prob: 0.05, rms: 0.002, out: 0 }, 100);
    const d2 = v.bargeDetector(); const talk = feedN(d2, { prob: 0.95, rms: 0.08, out: 0 }, 20);
    const d3 = v.bargeDetector(); let dipHit = -1;
    [1, 1, 1, 1, 0, 1, 1, 1, 1].forEach((s, i) => { if (d3.feed({ prob: s ? 0.9 : 0.1, rms: 0.05, out: 0 }) && dipHit < 0) dipHit = i; });
    const d4 = v.bargeDetector(); let twoDip = -1;
    [1, 1, 1, 1, 0, 0, 1, 1, 1, 1].forEach((s, i) => { if (d4.feed({ prob: s ? 0.9 : 0.1, rms: 0.05, out: 0 }) && twoDip < 0) twoDip = i; });
    const d4b = v.bargeDetector(); let threeDip = -1;
    [1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1].forEach((s, i) => { if (d4b.feed({ prob: s ? 0.9 : 0.1, rms: 0.05, out: 0 }) && threeDip < 0) threeDip = i; });
    // Kai's own voice leaking back: speech-like probability, but the mic level is what the echo gives -> never a barge-in
    const d5 = v.bargeDetector(); const echoOnly = feedN(d5, { prob: 0.92, rms: 0.03, out: 0.5 }, 200);
    // ...then the learner talks loudly over it -> barge-in within ~10 frames
    const overEcho = feedN(d5, { prob: 0.95, rms: 0.3, out: 0.5 }, 20);
    // loud Kai output needs a higher probability (0.85)
    const d6 = v.bargeDetector(); feedN(d6, { prob: 0.1, rms: 0.001, out: 0.5 }, 20); const midProbLoud = feedN(d6, { prob: 0.7, rms: 0.2, out: 0.5 }, 30);
    // fallback decisions
    const nav = navigator; const keep = Object.getOwnPropertyDescriptor(Navigator.prototype, 'deviceMemory');
    const base = v.vadOffReason();
    Object.defineProperty(nav, 'deviceMemory', { value: 2, configurable: true }); const lowMem = v.vadOffReason(); delete nav.deviceMemory;
    Object.defineProperty(nav, 'hardwareConcurrency', { value: 2, configurable: true }); const fewCores = v.vadOffReason(); delete nav.hardwareConcurrency;
    localStorage.setItem('bolo-barge-in', 'off'); const sw = v.vadOffReason(); localStorage.removeItem('bolo-barge-in');
    const wasm = window.WebAssembly; window.WebAssembly = undefined; const noWasm = v.vadOffReason(); window.WebAssembly = wasm;
    return { n, rsVal: rsVal[0], rsLen: rsVal.length, same, frames: frames.length, f0: frames[0].x.slice(0, 66), f1: frames[1].x.slice(0, 66), f1last: frames[1].f[511], fast: v.tooSlow(fast), slow: v.tooSlow(slow), warm: v.tooSlow(warm), early: v.tooSlow([50, 50]),
      quiet, talk, dipHit, twoDip, threeDip, echoOnly, overEcho, midProbLoud, base, lowMem, fewCores, sw, noWasm, keep: !!keep };
  });
  check('resampler: 48 kHz -> 16 kHz keeps 1/3 of the samples across odd chunk sizes', Math.abs(r.n - Math.floor(3128 / 3)) <= 1 && r.rsLen === 100 && Math.abs(r.rsVal - 0.25) < 1e-6 && r.same === 10, r);
  const z = Array(64).fill(0);
  check('framer: 512-sample frames with the previous 64 samples in front, leftovers carried over', r.frames === 2 && JSON.stringify(r.f0.slice(0, 64)) === JSON.stringify(z) && r.f0[64] === 0 && r.f1[0] === 448 && r.f1[63] === 511 && r.f1[64] === 512 && r.f1last === 1023, { frames: r.frames, f1: r.f1.slice(0, 3), f1last: r.f1last });
  check('speed check: fast phone ok, > 20 ms per frame = too slow, warm-up frames ignored, undecided before 30 frames', r.fast === false && r.slow === true && r.warm === false && r.early === null, r);
  check('barge detector: silence never fires', r.quiet === -1, r.quiet);
  check('barge detector: clear speech fires after ~250 ms (8 frames of 32 ms)', r.talk === 7, r.talk);
  check('barge detector: dips of up to 2 frames (64 ms) between words are allowed, 3 in a row start over', r.dipHit === 8 && r.twoDip === 9 && r.threeDip === 14, { dip: r.dipHit, two: r.twoDip, three: r.threeDip });
  check('barge detector: Kai\'s own echo (speech-like, mic at echo level) never fires', r.echoOnly === -1, r.echoOnly);
  check('barge detector: the learner clearly louder than the echo fires', r.overEcho >= 0 && r.overEcho <= 10, r.overEcho);
  check('barge detector: while Kai is loud, probability 0.7 is not enough (0.8 needed)', r.midProbLoud === -1, r.midProbLoud);
  check('fallback reasons: this PC qualifies; low memory, few cores, the phone switch and no WebAssembly turn it off', r.base === '' && r.lowMem === 'memory' && r.fewCores === 'cores' && r.sw === 'switch' && r.noWasm === 'wasm', r);
  check('no page errors (unit page)', errors.length === 0, errors);
  await page.browserContext().close();
}

async function rawVad() {
  section('the detector on the fake microphone');
  const { page, errors, requests } = await phone();
  await open(page, 'mode=raw');
  await waitFor(page, () => !!document.getElementById('ready'));
  const before = requests.filter((u) => u.includes('/vad/')).length;
  const r = await page.evaluate(async (secs) => {
    const v = await import('/src/lib/vad.ts');
    const { audioCtx } = await import('/src/lib/voice.ts');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const t0 = performance.now(); const frames = []; const starts = [];
    const h = v.startVad(stream, { ctx: audioCtx(), onFrame: (p, rms) => frames.push({ t: performance.now() - t0, p, rms }), onSpeechStart: () => starts.push(performance.now() - t0) });
    const ready = await h.ready; const readyAt = performance.now() - t0;
    await new Promise((res) => setTimeout(res, secs * 1000));
    const pre = h.preroll(600); h.stop();
    const n = frames.length; await new Promise((res) => setTimeout(res, 300));
    return { ready, readyAt, frames, starts, afterStop: frames.length - n, pre: pre && { len: pre.samples.length, rate: pre.rate }, reason: v.vadOffReason() };
  }, SILENCE_S + Math.min(SPEECH_S, 4) + 1);
  const vadReqs = requests.filter((u) => u.includes('/vad/'));
  check('nothing of the detector is fetched before a call starts', before === 0, before);
  check('model + runtime load from the app itself (/vad/ on the local server)', r.ready && ['ort.wasm.bundle.min.mjs', 'ort-wasm-simd-threaded.wasm', 'silero_vad.onnx'].every((f) => vadReqs.some((u) => u.startsWith(`${WEB}/vad/${f}`))), { ready: r.ready, vadReqs });
  check('no request leaves the local servers', external(requests).length === 0, external(requests));
  console.log(`      loaded in ${Math.round(r.readyAt)} ms, ${r.frames.length} frames; speech source: ${speech.kind} (${SPEECH_S.toFixed(1)} s)`);
  const silent = r.frames.filter((f) => f.t > 300 && f.t < (SILENCE_S - 0.4) * 1000);
  const spoken = r.frames.filter((f) => f.t > SILENCE_S * 1000 && f.t < (SILENCE_S + Math.min(SPEECH_S, 4)) * 1000);
  const maxSilent = Math.max(0, ...silent.map((f) => f.p));
  const hi = spoken.filter((f) => f.p > 0.6).length;
  check('silence: no speech detected (max probability < 0.5, no speech start)', silent.length > 100 && maxSilent < 0.5 && !r.starts.some((t) => t < (SILENCE_S - 0.4) * 1000), { n: silent.length, maxSilent, starts: r.starts });
  check('speech: detected within ~1 s of the voice starting', r.starts.some((t) => t >= (SILENCE_S - 0.4) * 1000 && t <= (SILENCE_S + 1.2) * 1000) && hi > spoken.length * 0.3, { starts: r.starts, hi, n: spoken.length });
  check('frames come every 32 ms (real time) and stop after stop()', r.frames.length > (SILENCE_S + 3) * 25 && r.afterStop === 0, { n: r.frames.length, afterStop: r.afterStop });
  check('a ~0.6 s pre-roll of the microphone is kept', !!r.pre && Math.abs(r.pre.len - r.pre.rate * 0.6) < r.pre.rate * 0.05, r.pre);
  check('no page errors (raw detector)', errors.length === 0, errors);
  await page.browserContext().close();
}

async function conversation(dataDir) {
  section('talking over Kai in a conversation');
  const a = await signIn();
  const { page, errors, requests } = await phone({ seed: seedFor(a) });
  await open(page, 'mode=conv&tts=18');
  await waitFor(page, () => !!document.getElementById('conv'));
  await page.click('#start');
  const armed = await waitFor(page, () => document.getElementById('conv')?.dataset.barge === 'true' && document.getElementById('conv')?.dataset.phase === 'speaking', null, 8000);
  check('the call starts, Kai speaks, voice barge-in is on (bargeIn = true)', armed, await page.evaluate(() => document.getElementById('conv')?.dataset));
  // the fake microphone is silent for the first SILENCE_S seconds: Kai must keep talking
  await waitFor(page, (ms) => window.__micAt && performance.now() - window.__micAt > ms, (SILENCE_S - 0.5) * 1000, 15000);
  const stillTalking = await page.evaluate(() => ({ phase: document.getElementById('conv')?.dataset.phase, out: window.__out(), phases: window.__phases.map((p) => p.phase) }));
  check('silence on the microphone does not interrupt Kai', stillTalking.phase === 'speaking' && !stillTalking.phases.includes('listening'), stillTalking);
  // the learner talks over Kai
  const cut = await waitFor(page, () => document.getElementById('conv')?.dataset.phase === 'listening', null, (SPEECH_S + 3) * 1000);
  const cutInfo = await page.evaluate(() => ({ at: window.__phases.find((p) => p.phase === 'listening')?.t - window.__micAt, out: window.__out() }));
  check('speaking over Kai stops him and listening starts at once', cut && cutInfo.at > SILENCE_S * 1000 && cutInfo.at < (SILENCE_S + 1.5) * 1000, { cut, ...cutInfo });
  check('Kai\'s voice really stopped (output level 0)', cutInfo.out === 0, cutInfo.out);
  const got = await waitFor(page, () => window.__stt.length > 0, null, (SPEECH_S + 6) * 1000);
  const stt = await page.evaluate(() => window.__stt[0]);
  if (check('the learner\'s words are sent to speech-to-text when they stop talking', got && stt?.size > 2000, stt && { size: stt.size, type: stt.type, seconds: stt.seconds })) {
    const rms = stt.rms || []; const loudAt = rms.findIndex((x) => x > 0.02);
    console.log(`      recording: ${stt.seconds?.toFixed(2)} s, ${stt.type}, first voice at ${loudAt * 100} ms, rms(0-1s) ${rms.slice(0, 10).map((x) => x.toFixed(3)).join(' ')}`);
    check('the recording holds the whole sentence (pre-roll + until the end of speech)', stt.seconds >= SPEECH_S - 0.3, { seconds: stt.seconds, speech: SPEECH_S });
    check('the first words are kept: the recording starts just before the voice (quiet start, voice within 0.7 s)', loudAt >= 1 && loudAt <= 7, { loudAt, head: rms.slice(0, 10) });
  }
  // second turn: Kai answers (stub), the learner talks over him again -> voice_turn says cutBy 'voice'
  const second = await waitFor(page, () => window.__phases.filter((p) => p.phase === 'speaking').length >= 2, null, 15000);
  const t2 = await micClock(page);
  const nextSpeech = (Math.floor(t2 / 1000 / LOOP_S) + 1) * LOOP_S + SILENCE_S;
  console.log(`      Kai's 2nd line started at ${(t2 / 1000).toFixed(1)} s, next speech at ${nextSpeech.toFixed(1)} s`);
  const cut2 = second && await waitFor(page, () => window.__phases.filter((p) => p.phase === 'listening').length >= 2, null, (nextSpeech * 1000 - t2) + 3000);
  check('a second barge-in during Kai\'s reply works too', cut2, await page.evaluate(() => window.__phases.map((p) => p.phase)));
  await sleep(500);
  await page.evaluate(() => window.__flush());
  await waitFor(page, () => window.__events.length > 0, null, 5000);
  const ev = await page.evaluate(() => window.__events.flatMap((b) => b.events || []).filter((e) => e.name === 'voice_turn'));
  check('voice_turn event reports the cut came by voice (cut: true, cutBy: "voice")', ev.some((e) => e.props?.cut === true && e.props?.cutBy === 'voice'), ev);
  // the server keeps the new prop (allow-list)
  let stored = [];
  for (let i = 0; i < 30 && !stored.length; i++) {
    await sleep(300);
    const walk = (d) => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : [];
    stored = walk(path.join(dataDir, 'events')).flatMap((f) => { try { return fs.readFileSync(f, 'utf8').split('\n'); } catch { return []; } }).filter((l) => l.includes('"voice_turn"') && l.includes('"cutBy":"voice"'));
  }
  check('the server stores voice_turn with cutBy (allow-list)', stored.length > 0, 'no stored voice_turn with cutBy');
  check('no request leaves the local servers (conversation)', external(requests).length === 0, external(requests));
  await page.click('#stop');
  check('no page errors (conversation)', errors.length === 0, errors);
  await page.browserContext().close();
}

/** The detector is off (switch / broken files): Kai talks through the learner's voice, a tap still interrupts. */
async function tapOnly(label, opts) {
  section(`tap fallback: ${label}`);
  const a = await signIn();
  const { page, errors, requests } = await phone({ seed: seedFor(a), ...opts });
  await open(page, 'mode=conv&tts=18');
  await waitFor(page, () => !!document.getElementById('conv'));
  await page.click('#start');
  await waitFor(page, () => document.getElementById('conv')?.dataset.phase === 'speaking', null, 8000);
  // through the whole spoken sentence
  await waitFor(page, (ms) => window.__micAt && performance.now() - window.__micAt > ms, (SILENCE_S + Math.min(SPEECH_S, 4)) * 1000, 20000);
  const s = await page.evaluate(() => ({ phase: document.getElementById('conv')?.dataset.phase, barge: document.getElementById('conv')?.dataset.barge, phases: window.__phases.map((p) => p.phase) }));
  check(`${label}: bargeIn stays false`, s.barge === 'false', s);
  check(`${label}: talking does not interrupt Kai`, s.phase === 'speaking' && !s.phases.includes('listening'), s);
  await page.click('#tap');
  const tapped = await waitFor(page, () => document.getElementById('conv')?.dataset.phase === 'listening', null, 3000);
  check(`${label}: a tap still interrupts Kai and listening starts`, tapped && await page.evaluate(() => window.__out() === 0));
  await page.click('#stop');
  const r = { errors, requests };
  await page.browserContext().close();
  return r;
}

async function liveHint() {
  section('Live screen hint');
  const a = await signIn();
  const { page, errors } = await phone({ seed: seedFor(a) });
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await open(page, 'mode=live&tts=18');
  const orb = await waitFor(page, () => !!document.querySelector('[aria-label="Start talking"]'), null, 15000);
  if (!check('Live screen opens', orb)) { await page.browserContext().close(); return; }
  await page.click('[aria-label="Start talking"]');
  const hint = await waitFor(page, () => [...document.querySelectorAll('[data-barge-hint]')].some((e) => /Just start talking to interrupt/.test(e.textContent || '')), null, 15000);
  check('while Kai speaks, the Live screen says "Just start talking to interrupt"', hint);
  const gone = await waitFor(page, () => !document.querySelector('[data-barge-hint]'), null, (LOOP_S + 5) * 1000);
  check('the hint goes once the learner talks over Kai', gone);
  check('no page errors (Live)', errors.filter((e) => !/ERR_|Failed to load resource/.test(e)).length === 0, errors);
  await page.browserContext().close();
}

try {
  writeHarness();
  const dataDir = await startAll();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')),
    args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${MIC_WAV}`] });
  await unitTests();
  await rawVad();
  await conversation(dataDir);
  const off = await tapOnly('bolo-barge-in=off', { local: { 'bolo-barge-in': 'off' } });
  check('bolo-barge-in=off: the detector files are never fetched', !off.requests.some((u) => u.includes('/vad/')), off.requests.filter((u) => u.includes('/vad/')));
  check('no page errors (switch off)', off.errors.length === 0, off.errors);
  const broken = await tapOnly('model fails to load', { block: (u) => u.includes('/vad/silero_vad.onnx') });
  check('model fails to load: it was tried once and the call carried on', broken.requests.filter((u) => u.includes('/vad/silero_vad.onnx')).length >= 1);
  check('no page errors (load failure)', broken.errors.filter((e) => !/404|Failed to load resource/.test(e)).length === 0, broken.errors);
  await liveHint();
} catch (e) {
  failed++; console.log('FAIL  run crashed ->', e?.stack || e);
} finally {
  await browser?.close().catch(() => {});
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { fs.rmSync(HARNESS, { recursive: true, force: true }); } catch { /* ok */ }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* ok */ }
  await sleep(300);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ok */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
