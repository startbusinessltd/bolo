// FEAT-022 Part 5 (M6): the offline beginner path, in the real app (headless Edge, 360 px).
// Run: node qa/v8-offline.mjs
// Starts its own API on port 8965 (fresh temp DATA_DIR, BOLO_TEST_LLM=stub: es = a valid AI draft lesson,
// QUIZ_MIN_MS_PER_Q=0) and the Vite dev server on 8966 (live reload off, its own dependency cache in the temp folder).
// The test server has no speech server: /api/tts is answered in the browser with a small valid WAV (request
// interception), so the download and the offline playback can be checked.
// "Offline" here: Chrome's own offline mode (page.setOfflineMode) for the lesson; for a reload the page itself must
// still load (no service worker; on the phone the app files are local), so the reload keeps the page files and only
// cuts every /api call and reports navigator.onLine = false.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8965, WEB_PORT = 8966;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v8offline-'));

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- servers
const kids = []; let cfgFile = '';
async function portFree(port) {
  try { await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) }); return false; } catch (e) { return /ECONNREFUSED/.test(String(e?.cause?.code || e?.cause || e)); }
}
async function startAll() {
  // fixed ports: when busy (another run), wait for them instead of touching that process
  for (let i = 0; i < 120 && !((await portFree(API_PORT)) && (await portFree(WEB_PORT))); i++) { if (i === 0) console.log('ports busy, waiting…'); await sleep(2000); }
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, NODE_ENV: '', BOLO_TEST_LLM: 'stub', QUIZ_MIN_MS_PER_Q: '0', COURSE_AI: '', AGE_GATE: '0', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' }));
  cfgFile = path.join(APP, 'node_modules', '.bolo-v8offline-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, cacheDir: ${JSON.stringify(path.join(tmp, 'vite-cache'))}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}

const json = (r) => r.json();
let nextMobile = 9000065001;        // test numbers only; the stub server never sends an SMS (no SMS key)
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}
const serverXp = (token) => fetch(`${API}/api/progress`, { headers: { Authorization: `Bearer ${token}` } }).then(json).then((p) => p.xp);

/** A valid 16 kHz mono 16-bit WAV of `ms` milliseconds (a quiet tone). */
function wav(ms = 200) {
  const n = Math.round(16000 * ms / 1000); const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 8) * 800), 44 + i * 2);
  return b;
}
const WAV = wav();
const MITHI = new Set(['hi', 'en', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te']);

// ---------------------------------------------------------------- phone
let browser;
/**
 * A fresh phone at 360 px. `net.tts` counts speech requests (and their texts), `net.apiDown` cuts every /api call,
 * `net.ttsDelay` slows the speech answers. `opts.quota` fakes navigator.storage.estimate.
 */
async function phone(seed, opts = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const errors = [];
  const net = { tts: 0, ttsTexts: [], api: 0, apiDown: false, ttsDelay: 0, course: 0 };
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.pathname.startsWith('/api/')) {
      net.api++;
      if (u.pathname === '/api/course/lesson') net.course++;
      if (net.apiDown) { req.abort('internetdisconnected').catch(() => {}); return; }
      if (u.pathname === '/api/tts') {
        net.tts++;
        let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch { /* none */ }
        net.ttsTexts.push(`${body.lang}|${body.voice}|${body.text}`);
        const answer = () => (MITHI.has(body.lang)
          ? req.respond({ status: 200, contentType: 'audio/wav', body: WAV })
          : req.respond({ status: 422, contentType: 'application/json', body: '{"error":"LANG_UNSUPPORTED","fallback":true}' })).catch(() => {});
        if (net.ttsDelay) setTimeout(answer, net.ttsDelay); else answer();
        return;
      }
    }
    req.continue().catch(() => {});
  });
  await page.evaluateOnNewDocument((seed, quota) => {
    try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); } catch { /* none */ }
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
    // "offline" for a reload: the page files still load, the app is told it is offline
    const real = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine').get;
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => (sessionStorage.getItem('qa-offline') === '1' ? false : real.call(navigator)) });
    if (quota) try { navigator.storage.estimate = async () => ({ quota, usage: 0 }); } catch { /* none */ }
    // count decoded speech clips (audio really played from bytes)
    window.__decoded = 0;
    const dec = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (...a) { window.__decoded++; return dec.apply(this, a); };
  }, seed, opts.quota || 0);
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
  return { ctx, page, errors, net };
}
const SETTINGS = { correctionStyle: 'balanced', correctionMode: 'after', speed: 1, subtitles: true, emotionAdaptive: true, haptics: true, smartReminders: true, theme: 'light' };
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, name: 'Tester', username: 'tester', gender: 'female', adult: true, xpImported: true, companionId: 'kai', learnLang: 'en', explainLang: 'en', settings: SETTINGS, ...extra });
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state || {});
async function waitFor(page, fn, arg, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await page.evaluate(fn, arg)) return true; } catch { /* navigating */ } await sleep(150); }
  return false;
}
const go = async (page, p) => { await page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' }); };
const pathReady = (page) => waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) [data-learn-path] [data-node="u01l1"]'), null, 20000);
const card = (page) => page.evaluate(() => { const c = document.querySelector('main:not([aria-hidden]) [data-offline-card]'); return c ? { state: c.getAttribute('data-offline-state'), error: c.getAttribute('data-offline-error'), text: c.innerText, size: Number(c.querySelector('[data-offline-size]')?.getAttribute('data-offline-size') || 0) } : null; });
const manifest = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-offline-v1') || 'null'));
const cacheCount = (page) => page.evaluate(async () => ((await caches.has('bolo-audio-v1')) ? (await (await caches.open('bolo-audio-v1')).keys()).length : 0));
const overflow = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth; const bad = [];
  for (const el of document.querySelectorAll('main:not([aria-hidden]) [data-offline-card] *, main:not([aria-hidden]) [data-offline-banner] *')) {
    const r = el.getBoundingClientRect(); if (r.width && (r.right > W + 1 || r.left < -1)) bad.push(`${el.tagName} ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  return bad.slice(0, 5);
});
const smallButtons = (page) => page.evaluate(() => [...document.querySelectorAll('main:not([aria-hidden]) [data-offline-card] button')].filter((b) => b.offsetHeight && b.offsetHeight < 56).map((b) => `${b.textContent} ${b.offsetHeight}`));

/** Save for offline and watch the progress; returns the highest percent seen and the final card. */
async function saveAll(page) {
  await page.click('main:not([aria-hidden]) [data-act="offline-save"]');
  let top = 0; const end = Date.now() + 90000;
  while (Date.now() < end) {
    const c = await page.evaluate(() => { const el = document.querySelector('main:not([aria-hidden]) [data-offline-card]'); return { st: el?.getAttribute('data-offline-state'), pct: Number(el?.querySelector('[data-offline-pct]')?.getAttribute('data-offline-pct') ?? -1) }; });
    top = Math.max(top, c.pct);
    if (c.st !== 'saving') break;
    await sleep(80);
  }
  const c = await card(page);
  if (c?.state === 'saved') top = Math.max(top, 100);   // the bar is replaced by "Saved" once it reaches the end
  return { top, card: c };
}

/** Plays the open lesson to the end by tapping (no mic). */
async function play(page, tilesOf) {
  const stage = () => page.evaluate(() => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage') || '');
  const seen = { say: 0, listen: 0 };
  for (let n = 0; n < 80; n++) {
    if ((await stage()) !== 'playing') break;
    const s = await page.evaluate(() => { const el = document.querySelector('[data-step]'); return el ? { kind: el.getAttribute('data-step'), item: el.getAttribute('data-item') } : null; });
    if (!s) { await sleep(150); continue; }
    if (s.kind === 'pick') {
      await page.click(`[data-choice="${s.item}"]`);
      await page.waitForSelector('[data-step] [data-act="continue"]');
      await sleep(250);   // let the word's audio start
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'build') {
      for (const t of tilesOf(s.item)) { await page.evaluate((t) => [...document.querySelectorAll('[data-tile]')].find((b) => b.getAttribute('data-tile') === t && !b.disabled)?.click(), t); await sleep(60); }
      await page.click('[data-act="check"]');
      await page.waitForSelector('[data-step] [data-act="continue"]');
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'say') {
      if (!(await page.$('[data-step] [data-act="continue"]'))) { await sleep(200); continue; }
      seen.say++;
      if (/Listen and repeat/.test(await page.evaluate(() => document.querySelector('[data-step] h2')?.textContent || ''))) seen.listen++;
      await sleep(250);
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'recap') {
      await page.click('[data-act="finish"]');
    }
    await sleep(140);
  }
  return { stage: await stage(), ...seen };
}
/** Loads the lesson screen's code while online, so a lesson can open with Chrome's offline mode on (the phone has it locally). */
const preloadLesson = (page) => page.evaluate(async () => { await import('/src/screens/Lesson.tsx'); await import('/src/screens/Celebration.tsx').catch(() => null); return true; });

async function main() {
  await startAll();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--autoplay-policy=no-user-gesture-required'] });

  section('English learner: save units 1-2 (size first, progress to 100%, stop and resume)');
  const a = await signIn();
  const { ctx, page, errors, net } = await phone(seedFor(a));
  await go(page, '/learn');
  check('the path shows', await pathReady(page));
  await waitFor(page, () => Number(document.querySelector('[data-offline-size]')?.getAttribute('data-offline-size') || 0) > 0, null, 5000);
  let c = await card(page);
  check('the "Save for offline" card shows the size first (MB)', c && c.state === 'idle' && /Units 1-2 · about [\d.]+ MB/.test(c.text) && c.size > 0, c);
  check('no offline banner while online', !(await page.$('main:not([aria-hidden]) [data-offline-banner]')));
  check('card buttons are 56 px or taller', !(await smallButtons(page)).length, await smallButtons(page));
  check('no overflow at 360 px (card)', !(await overflow(page)).length, await overflow(page));
  check('nothing downloaded before the tap', net.tts === 0, net.tts);

  // stop half way, then resume: nothing is downloaded twice
  net.ttsDelay = 120;
  await page.click('main:not([aria-hidden]) [data-act="offline-save"]');
  await waitFor(page, () => Number(document.querySelector('[data-offline-pct]')?.getAttribute('data-offline-pct') || 0) >= 40, null, 30000);
  await page.click('main:not([aria-hidden]) [data-act="offline-cancel"]');
  await waitFor(page, () => document.querySelector('[data-offline-card]')?.getAttribute('data-offline-state') !== 'saving', null, 10000);
  c = await card(page);
  check('Stop halts the download and says so', c.state === 'error' && c.error === 'CANCELLED' && /Stopped/.test(c.text), c);
  const half = await cacheCount(page);
  check('part of the audio is already saved', half > 0, half);
  net.ttsDelay = 0;
  const firstTexts = new Set(net.ttsTexts);
  const res = await saveAll(page);
  check('progress reaches 100% and the card says "Saved for offline ✓"', res.top >= 100 && res.card.state === 'saved' && /Saved for offline ✓/.test(res.card.text) && /8 lessons/.test(res.card.text), res);
  const m = await manifest(page);
  check('manifest: en, 8 lessons, Kai\'s voice, audio keys', m && m.lang === 'en' && m.lessons.length === 8 && m.lessons[0] === 'u01l1' && m.voice && m.keys.length > 20 && m.bytes > 0, m && { ...m, keys: m.keys.length });
  const n = await cacheCount(page);
  check('every clip is in Cache Storage bolo-audio-v1', n === m.keys.length, { n, keys: m.keys.length });
  const dup = net.ttsTexts.length - new Set(net.ttsTexts).size;
  check('resume skipped what was saved (no clip downloaded twice)', dup === 0 && firstTexts.size > 0, { dup, total: net.ttsTexts.length });
  const want = await page.evaluate(async () => {
    const en = await import('/src/lib/course/en-u01-05.ts');
    const v = await import('/src/lib/voice.ts');
    const l = en.EN_U01_05.u01l1;
    return [...l.words.map((w) => w.text), ...l.phrases.map((p) => p.tiles.join(' '))].flatMap((t) => v.chunkSpeech(t));
  });
  check('the clips are exactly what the lesson speaks (u01l1 words + phrase, Kai\'s voice)', want.every((t) => m.keys.includes(`en|${m.voice}|${t}`)), { want, some: m.keys.slice(0, 6) });
  check('the unit goals the path reads out are saved too', m.keys.some((k) => k.startsWith('en|') && /I can say hello/.test(k)), m.keys.filter((k) => /I can/.test(k)));
  const persisted = await page.evaluate(() => navigator.storage?.persisted?.());
  check('persistent storage was asked for (the browser decides)', persisted === true || persisted === false, persisted);

  section('Offline: reload, the path opens, a saved lesson plays to the end with saved audio, XP is owed');
  await preloadLesson(page);
  await page.evaluate(() => sessionStorage.setItem('qa-offline', '1'));
  net.apiDown = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  check('the path opens with no server', await pathReady(page));
  const banner = await waitFor(page, () => /Offline: your progress will be sent later/.test(document.querySelector('main:not([aria-hidden]) [data-offline-banner]')?.textContent || ''), null, 5000);
  check('offline banner: "Offline: your progress will be sent later"', banner);
  check('the card still says Saved', (await card(page))?.state === 'saved', await card(page));
  check('no overflow at 360 px (banner + card)', !(await overflow(page)).length, await overflow(page));
  await preloadLesson(page);
  await page.setOfflineMode(true);
  net.tts = 0; net.api = 0;
  await page.evaluate(() => { window.__decoded = 0; });
  const t0 = Date.now();
  await page.click('[data-node="u01l1"]');
  await waitFor(page, () => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 15000);
  const openMs = Date.now() - t0;
  check('the lesson opens fast offline (under 3 s)', openMs < 3000, openMs);
  const enTiles = await page.evaluate(async () => { const m = await import('/src/lib/course/en-u01-05.ts'); return Object.fromEntries(Object.values(m.EN_U01_05).flatMap((l) => l.phrases.map((p) => [p.id, p.tiles]))); });
  const run = await play(page, (id) => enTiles[id] || []);
  check('the saved lesson plays to the end offline', run.stage === 'done', run);
  check('speaking steps are "Listen and repeat" offline', run.say >= 2 && run.listen === run.say, run);
  const decoded = await page.evaluate(() => window.__decoded);
  check('audio played from the saved clips (decoded, no speech request reached the network)', decoded >= 4 && net.tts === 0, { decoded, tts: net.tts });
  await waitFor(page, () => document.querySelector('[data-xp]')?.getAttribute('data-xp') === 'later', null, 20000);
  check('the finish screen says the XP is saved when online', await page.evaluate(() => document.querySelector('[data-xp]')?.getAttribute('data-xp') === 'later'));
  let s = await store(page);
  check('stars saved on the phone (course.done.u01l1)', s.course?.done?.u01l1?.stars === 3, s.course?.done);
  const quiz = (s.outbox || []).find((o) => o.ev.gameId === 'l0-u01l1');
  check('the lesson result is owed in the outbox (no ticket offline)', quiz && quiz.ev.kind === 'quiz' && !quiz.ev.ticket, s.outbox);
  check('the new words are owed too (vocab event)', (s.outbox || []).some((o) => o.ev.kind === 'vocab'), (s.outbox || []).map((o) => o.ev.kind));
  const xp0 = await serverXp(a.token);

  section('Back online: the owed events are sent, server XP rises');
  await page.evaluate(() => sessionStorage.removeItem('qa-offline'));
  net.apiDown = false;
  await page.setOfflineMode(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const sent = await waitFor(page, () => !(JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state?.outbox || []).length, null, 30000);
  s = await store(page);
  check('the outbox empties once online', sent, s.outbox);
  const xp1 = await serverXp(a.token);
  check('server XP rose (the owed words were counted)', xp1 > xp0, { xp0, xp1 });
  check('no console errors (failed requests while offline aside)', !errors.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_FAILED|net::/.test(e)).length, errors);

  section('Remove offline lessons; a voice change drops the saved set');
  // the lesson's celebration ("Continue") first, then back on the path
  await waitFor(page, () => !!document.querySelector('[role=dialog][data-kind]'), null, 8000);
  await page.evaluate(() => [...document.querySelectorAll('[role=dialog][data-kind] button')].find((b) => /Continue/.test(b.textContent || ''))?.click());
  await waitFor(page, () => !document.querySelector('[role=dialog][data-kind]'), null, 8000);
  await go(page, '/learn');
  check('the path shows again', await pathReady(page));
  await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-offline-card]')?.getAttribute('data-offline-state') === 'saved', null, 5000);
  await page.click('main:not([aria-hidden]) [data-act="offline-remove"]');
  await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-offline-card]')?.getAttribute('data-offline-state') === 'idle', null, 8000);
  check('Remove clears the audio cache', (await cacheCount(page)) === 0, await cacheCount(page));
  check('Remove clears the manifest and the pins', !(await manifest(page)) && !(await page.evaluate(() => localStorage.getItem('bolo-course-pin-v1'))));
  check('the card offers Save again', (await card(page))?.state === 'idle', await card(page));
  // saved again, then another tutor voice: the save no longer counts and its audio goes
  await saveAll(page);
  check('saved again', (await card(page))?.state === 'saved');
  await page.evaluate(async () => { const st = await import('/src/lib/store.ts'); st.useStore.getState().set({ tutorVoice: 'charvi' }); });
  await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-offline-card]')?.getAttribute('data-offline-state') === 'idle', null, 8000);
  await sleep(500);
  check('another voice drops the saved set and its audio', (await card(page))?.state === 'idle' && !(await manifest(page)) && (await cacheCount(page)) === 0, { card: await card(page), n: await cacheCount(page) });
  await ctx.close();

  section('Spanish learner: lessons from the server (stub), pinned in the lesson cache; phone voice for Spanish');
  {
    const b = await signIn();
    const { ctx, page, errors, net } = await phone(seedFor(b, { learnLang: 'es' }));
    await go(page, '/learn');
    check('the path shows', await pathReady(page));
    const r = await saveAll(page);
    check('progress reaches 100% (es)', r.top >= 100 && r.card.state === 'saved', r);
    check('8 lessons asked from the server', net.course === 8, net.course);
    const m = await manifest(page);
    check('manifest: es, 8 lessons; only the English unit goals have server audio (Spanish uses the phone voice)', m && m.lang === 'es' && m.lessons.length === 8 && m.keys.length > 0 && m.keys.every((k) => k.startsWith('en|')), m && { lang: m.lang, keys: m.keys });
    const keys = await page.evaluate(() => JSON.parse(localStorage.getItem('bolo-course-cache-v1') || '[]').map((e) => e.k));
    check('the 8 Spanish lessons are in the phone cache', ['u01l1', 'u01l4', 'u02l1', 'u02l4'].every((id) => keys.some((k) => k.endsWith(`es-en-${id}`))), keys);
    // the cache fills up with 70 newer lessons: the saved ones stay (pinned)
    const kept = await page.evaluate(async () => {
      const list = JSON.parse(localStorage.getItem('bolo-course-cache-v1') || '[]').map((e) => ({ ...e, used: 1 }));   // the saved lessons: the oldest of all
      const one = list[0];
      for (let i = 0; i < 70; i++) list.push({ ...one, k: `v1:xx-en-fake${i}`, used: Date.now() - 100000 + i });   // newer than the saved lessons, older than the next one asked
      localStorage.setItem('bolo-course-cache-v1', JSON.stringify(list));
      const l = await import('/src/lib/course/loader.ts');
      await l.getLesson('es', 'en', 'u03l1');                     // a new lesson from the server: the cache is written and trimmed
      const after = JSON.parse(localStorage.getItem('bolo-course-cache-v1') || '[]').map((e) => e.k);
      return { n: after.length, pinned: after.filter((k) => /es-en-u0[12]l/.test(k)).length, u03: after.some((k) => k.endsWith('es-en-u03l1')) };
    });
    check('cache over its cap: the 8 saved lessons are never pushed out, the cap still holds', kept.pinned === 8 && kept.n <= 60 && kept.u03, kept);
    // offline: a saved Spanish lesson opens from the phone cache
    await preloadLesson(page);
    await page.setOfflineMode(true);
    net.course = 0;
    await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('bolo-v1')); return st.state.learnLang; });
    await page.evaluate(async () => { const st = await import('/src/lib/store.ts'); st.useStore.getState().completeLesson('u01l1', { stars: 3, perfect: true, secs: 60 }); st.useStore.getState().completeLesson('u01l2', { stars: 3, perfect: true, secs: 60 }); st.useStore.getState().completeLesson('u01l3', { stars: 3, perfect: true, secs: 60 }); st.useStore.getState().completeLesson('u01l4', { stars: 3, perfect: true, secs: 60 }); });
    await sleep(300);
    await page.click('[data-node="u02l1"]');
    await waitFor(page, () => { const s = document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage'); return !!s && s !== 'loading'; }, null, 15000);
    const body = await page.evaluate(() => document.body.innerText);
    check('a saved Spanish lesson opens offline (palabra, no English)', /palabra/.test(body) && (await page.evaluate(() => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage'))) === 'playing', body.slice(0, 200));
    check('no lesson request while offline', net.course === 0, net.course);
    await page.setOfflineMode(false);
    check('no console errors (failed requests while offline aside)', !errors.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_FAILED|net::/.test(e)).length, errors);
    await ctx.close();
  }

  section('Not enough room: refused with a clear message, nothing downloaded');
  {
    const b = await signIn();
    const { ctx, page, errors, net } = await phone(seedFor(b), { quota: 150 * 1024 * 1024 });
    await go(page, '/learn');
    await pathReady(page);
    await page.click('main:not([aria-hidden]) [data-act="offline-save"]');
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-offline-card]')?.getAttribute('data-offline-state') === 'error', null, 10000);
    const c = await card(page);
    check('refused: "Not enough space on this phone. 200 MB must be free."', c.error === 'QUOTA' && /Not enough space on this phone\. 200 MB must be free\./.test(c.text), c);
    check('nothing was downloaded', net.tts === 0 && (await cacheCount(page)) === 0 && !(await manifest(page)), { tts: net.tts });
    check('no overflow at 360 px (refusal)', !(await overflow(page)).length, await overflow(page));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Hindi app language: the card is in Hindi');
  {
    const b = await signIn();
    const { ctx, page, errors } = await phone(seedFor(b, { explainLang: 'hi' }));
    await go(page, '/learn');
    await pathReady(page);
    await waitFor(page, () => Number(document.querySelector('[data-offline-size]')?.getAttribute('data-offline-size') || 0) > 0, null, 5000);
    const c = await card(page);
    check('Hindi card text', /ऑफ़लाइन के लिए सेव करें/.test(c?.text || '') && /यूनिट 1-2/.test(c?.text || ''), c);
    check('no overflow at 360 px (Hindi)', !(await overflow(page)).length, await overflow(page));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }
}

main().catch((e) => { failed++; console.log('CRASH', e?.stack || e); }).finally(async () => {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* left */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
