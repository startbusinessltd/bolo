// FEAT-021 M7: the unit-end talk with Kai (/learn/talk/:unitId), in headless Edge.
// Run: node qa/v7-unittalk.mjs
// Starts its own API on port 8884 (fresh temp DATA_DIR, BOLO_TEST_LLM=stub) and the Vite dev server on 8885 (live reload off).
// The route is added to App.tsx by another milestone, so the screen is mounted through a harness page written for the run
// (qa/_v7-unittalk-harness/, removed at the end): a MemoryRouter with that one route and the #stage element Sheet portals into.
// The phone's speech synthesis is replaced by a recorder (text, lang, rate), and /api/tts answers empty, so every line Kai
// says goes to the "device voice" and its rate can be checked. Later the API is restarted without the stub (no AI keys:
// every tutor answer is the degraded stand-in) and then stopped, to see the honest "Kai cannot talk" states.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8884, WEB_PORT = 8885;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const HARNESS = path.join(APP, 'qa', '_v7-unittalk-harness');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v7talk-'));

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- harness + servers
function writeHarness() {
  fs.mkdirSync(HARNESS, { recursive: true });
  fs.writeFileSync(path.join(HARNESS, 'index.html'), `<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" /><title>unit talk harness</title>
<script>try{var t=(JSON.parse(localStorage.getItem('bolo-v1')||'{}').state||{}).settings;document.documentElement.setAttribute('data-theme',t&&t.theme==='dark'?'dark':'light');}catch(e){}</script>
</head><body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>`);
  fs.writeFileSync(path.join(HARNESS, 'main.tsx'), `import '@/index.css';
import { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { speak } from '@/lib/voice';
(window as unknown as { __speak: typeof speak }).__speak = speak;
const UnitTalk = lazy(() => import('@/screens/UnitTalk'));
const q = new URLSearchParams(location.search);
function Left() { const l = useLocation(); return <div data-left={l.pathname}>left to {l.pathname}</div>; }
ReactDOM.createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={['/learn/talk/' + (q.get('u') || 'u01')]}>
    <div id="stage" className="relative w-full overflow-hidden bg-bg page-bg isolate" style={{ height: '100vh' }}>
      <Suspense fallback={null}>
        <Routes><Route path="/learn/talk/:unitId" element={<UnitTalk />} /><Route path="*" element={<Left />} /></Routes>
      </Suspense>
    </div>
  </MemoryRouter>);
`);
}

let api = null; let web = null; let cfgFile = '';
const dataDir = path.join(tmp, 'data');
function startApi(stub) {
  api = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dataDir, NODE_ENV: '', BOLO_TEST_LLM: stub ? 'stub' : '', COURSE_AI: '', AGE_GATE: '0', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' });
}
async function stopApi() {
  if (!api) return;
  const p = api; api = null;
  await new Promise((done) => { p.once('exit', done); try { p.kill(); } catch { done(); } setTimeout(done, 5000); });
  for (let i = 0; i < 40; i++) { try { await fetch(`${API}/api/health`); await sleep(250); } catch { return; } }
}
async function waitApi() { for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500) return; } catch { /* not yet */ } await sleep(500); } throw new Error('API did not start'); }
async function startAll() {
  fs.mkdirSync(dataDir);
  startApi(true);
  cfgFile = path.join(APP, 'node_modules', '.bolo-v7talk-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  web = spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' });
  await waitApi();
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('vite did not start');
}
const json = (r) => r.json();
let nextMobile = 9876522001;
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}

// ---------------------------------------------------------------- phone
let browser;
/**
 * A fresh phone at 360 px. `fake(path, method)` may answer a request instead of the server ({status, body, raw, abort}).
 * mic: false = no microphone at all · 'denied' = getUserMedia refuses · true = Edge's fake microphone (needs `on`).
 */
async function phone(seed, fake = () => null, { mic = false, on = browser } = {}) {
  const ctx = await on.createBrowserContext();
  const page = await ctx.newPage();
  const errors = []; const chats = [];
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.pathname === '/api/chat') { try { chats.push(JSON.parse(req.postData() || '{}')); } catch { chats.push({}); } }
    const f = u.pathname === '/api/tts' ? { status: 200, raw: '' } : u.pathname.startsWith('/api/') ? fake(u.pathname, req.method()) : null;
    if (!f) { req.continue().catch(() => {}); return; }
    if (f.abort) { req.abort('failed').catch(() => {}); return; }
    req.respond({ status: f.status || 200, contentType: f.raw !== undefined ? 'text/html' : 'application/json', body: f.raw !== undefined ? f.raw : JSON.stringify(f.body ?? {}) }).catch(() => {});
  });
  await page.evaluateOnNewDocument((seed, mic) => {
    if (mic === false) try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); } catch { /* none */ }
    if (mic === 'denied') try { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) }, configurable: true }); } catch { /* none */ }
    // the device voice records what it was asked to say (text, lang, rate) and "speaks" at once
    window.__spoken = [];
    class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.rate = 1; this.voice = null; } }
    window.SpeechSynthesisUtterance = FakeUtterance;
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      speak(u) { window.__spoken.push({ text: u.text, lang: u.lang, rate: u.rate }); setTimeout(() => u.onstart && u.onstart(), 5); setTimeout(() => u.onend && u.onend(), 40); },
      cancel() {}, getVoices() { return []; },
    } });
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed, mic);
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource|ERR_FAILED|status of 5\d\d|status of 4\d\d/.test(t)) return;   // the faked failures themselves
    errors.push(`console: ${t.slice(0, 200)}`);
  });
  return { ctx, page, errors, chats };
}
const SETTINGS = { correctionStyle: 'balanced', correctionMode: 'after', speed: 1.1, subtitles: true, emotionAdaptive: true, haptics: true, smartReminders: true, theme: 'light' };
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, name: 'Tester', username: 'tester', gender: 'female', adult: true, xpImported: true, companionId: 'kai', learnLang: 'en', explainLang: 'en', settings: SETTINGS, ...extra });
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state || {});
const stage = (page) => page.evaluate(() => document.querySelector('[data-talk-stage]')?.getAttribute('data-talk-stage') || '');
async function waitFor(page, fn, arg, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(fn, arg)) return true; await sleep(120); }
  return false;
}
async function open(page, unitId = 'u01') {
  await page.goto(`${WEB}/qa/_v7-unittalk-harness/index.html?u=${unitId}`, { waitUntil: 'domcontentloaded' });
  await waitFor(page, () => { const s = document.querySelector('[data-talk-stage]')?.getAttribute('data-talk-stage'); return !!s && s !== 'loading'; }, null, 30000);
}
const kaiCount = (page) => page.evaluate(() => document.querySelectorAll('[data-msg="assistant"]').length);
const waitKai = (page, n) => waitFor(page, (n) => document.querySelectorAll('[data-msg="assistant"]').length >= n && !document.querySelector('[data-thinking]'), n);
const overflow = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth; const bad = [];
  if (document.documentElement.scrollWidth > W + 1) bad.push(`page ${document.documentElement.scrollWidth}`);
  for (const el of document.querySelectorAll('#stage *')) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > W + 1 || r.left < -1) && getComputedStyle(el).position !== 'fixed') bad.push(`${el.tagName}.${String(el.className).slice(0, 40)} ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  return bad.slice(0, 5);
});
const smallTargets = (page) => page.evaluate(() => [...document.querySelectorAll('#stage button')].filter((b) => { const h = b.offsetHeight; return h && h < 56 && !b.closest('[role=dialog]'); }).map((b) => `${(b.getAttribute('aria-label') || b.textContent || '').slice(0, 24)} ${b.offsetHeight}`));   // layout size: a button mid-animation is scaled, the real size is not
const spoken = (page) => page.evaluate(() => window.__spoken);
const tapOption = (page, i = 0) => page.evaluate((i) => { const b = document.querySelectorAll('[data-act="option"]')[i]; if (!b || b.disabled) return ''; const t = b.getAttribute('data-option'); b.click(); return t; }, i);

async function main() {
  writeHarness();
  await startAll();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--autoplay-policy=no-user-gesture-required'] });

  section('English learner, English explanations, light, 360 px, no microphone: the whole talk by tapping');
  {
    const a = await signIn();
    const { ctx, page, errors, chats } = await phone(seedFor(a));
    await open(page, 'u01');
    check('intro shows with Start', (await stage(page)) === 'intro' && !!(await page.$('[data-act="start"]')), await stage(page));
    check('no overflow at 360 px (intro)', !(await overflow(page)).length, await overflow(page));
    await page.click('[data-act="start"]');
    check('Kai opens the talk (stub)', await waitKai(page, 1), await kaiCount(page));
    const body = chats[0] || {};
    check('request has mode:"beginner"', body.mode === 'beginner', body.mode);
    const fill = await page.evaluate(async () => { const m = await import('/src/lib/course/en-u01-05.ts'); return ['u01l1', 'u01l2', 'u01l3', 'u01l4'].flatMap((id) => (m.EN_U01_05[id]?.words || []).map((w) => w.text)); });
    check('request context names unit u01 and its words', typeof body.context === 'string' && body.context.includes('u01') && fill.length > 3 && fill.every((w) => body.context.includes(w)), { ctx: body.context?.slice(0, 300), fill });
    check('context is at most 1500 characters', (body.context || '').length <= 1500, (body.context || '').length);
    check('profile carries the explain language (en)', body.profile?.explainLang === 'en' && body.profile?.learnLang === 'en', body.profile);
    check('companion is Kai', body.companion?.name === 'Kai', body.companion);
    await sleep(200);
    const sp = await spoken(page);
    const kaiLines = sp.filter((x) => /Okay\.|What would you like/.test(x.text));
    check('Kai\'s reply is spoken at rate 0.8 (speed setting is 1.1)', kaiLines.length >= 1 && kaiLines.every((x) => x.rate === 0.8), sp);
    check('no mic button without a microphone; 3 tap replies shown', !(await page.$('[data-act="mic"]')) && (await page.$$('[data-act="option"]')).length === 3);
    const opts = await page.evaluate(() => [...document.querySelectorAll('[data-act="option"]')].map((b) => b.getAttribute('data-option')));
    check('tap replies are the unit\'s own phrases/words', opts.every((o) => fill.includes(o) || body.context.includes(o)), opts);
    check('no overflow at 360 px (talk)', !(await overflow(page)).length, await overflow(page));
    check('tap targets are 56 px or more', !(await smallTargets(page)).length, await smallTargets(page));
    const tapped = [];
    for (let t = 1; t <= 5; t++) {
      const o = await tapOption(page, t % 3);
      tapped.push(o);
      await waitKai(page, t + 1);
    }
    check('5 learner turns sent', chats.length === 6 && tapped.every(Boolean), { chats: chats.length, tapped });
    const lastBody = chats[chats.length - 1] || {};
    check('history is sent each turn (hidden opener + 5 Kai + 5 learner = 11)', Array.isArray(lastBody.messages) && lastBody.messages.length === 11 && lastBody.messages[lastBody.messages.length - 1].content === tapped[4], lastBody.messages?.length);
    check('every request is beginner mode with context', chats.every((c) => c.mode === 'beginner' && c.context === body.context));
    const tapSpoken = (await spoken(page)).filter((x) => tapped.includes(x.text));
    check('a tapped reply is spoken in the target language at 0.8', tapSpoken.length > 0 && tapSpoken.every((x) => x.rate === 0.8 && /^en/.test(x.lang)), tapSpoken);
    check('finish card after 5 turns, no more reply buttons', (await stage(page)) === 'done' && !!(await page.$('[data-finish-card]')) && !(await page.$('[data-act="option"]')), await stage(page));
    check('no overflow at 360 px (finish card)', !(await overflow(page)).length, await overflow(page));
    check('Finish is 56 px or more', !(await smallTargets(page)).length, await smallTargets(page));
    // existing callers that pass no rate still get the speed setting
    await page.evaluate(() => window.__speak('Default speed check.', { lang: 'en' }));
    await sleep(150);
    const def = (await spoken(page)).find((x) => x.text === 'Default speed check.');
    check('speak() without rate keeps the old rate (settings.speed = 1.1)', def && Math.abs(def.rate - 1.1) < 1e-9, def);
    // double tap on Finish: saved once, back to /learn
    await page.evaluate(() => { const b = document.querySelector('[data-act="finish"]'); b.click(); b.click(); });
    check('back to /learn', await waitFor(page, () => document.querySelector('[data-left]')?.getAttribute('data-left') === '/learn'));
    const s = await store(page);
    check('markUnitTalk saved course.talks.u01', typeof s.course?.talks?.u01 === 'number' && s.course.talks.u01 > Date.now() - 600000, s.course);
    check('markActive ran (streak >= 1)', s.streak >= 1, s.streak);
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Hindi explanations, dark, 360 px; leaving mid-talk asks first and saves nothing');
  {
    const a = await signIn();
    const { ctx, page, errors, chats } = await phone(seedFor(a, { explainLang: 'hi', settings: { ...SETTINGS, theme: 'dark' } }));
    await open(page, 'u01');
    check('dark theme on', await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark'));
    check('intro is in Hindi', await page.evaluate(() => /Kai से बात करें/.test(document.body.textContent) && /बात शुरू करें/.test(document.querySelector('[data-act="start"]')?.textContent || '')));
    await page.click('[data-act="start"]');
    check('Kai opens the talk', await waitKai(page, 1));
    check('profile carries explainLang hi', chats[0]?.profile?.explainLang === 'hi' && chats[0]?.mode === 'beginner', chats[0]?.profile);
    check('context carries Hindi meanings', /[\u0900-\u097F]/.test(chats[0]?.context || ''), chats[0]?.context?.slice(0, 200));
    const meanings = await page.evaluate(() => [...document.querySelectorAll('[data-act="option"] span:nth-child(2)')].map((e) => e.textContent));
    check('tap replies show Hindi meanings', meanings.length === 3 && meanings.every((m) => /[\u0900-\u097F]/.test(m)), meanings);
    const opts = await page.evaluate(() => [...document.querySelectorAll('[data-act="option"]')].map((b) => b.getAttribute('data-option')));
    check('the replies themselves are English (the target), not Hindi', opts.every((o) => !/[\u0900-\u097F]/.test(o)), opts);
    await sleep(150);
    const kaiLine = (await spoken(page)).find((x) => /Okay\./.test(x.text));
    check('Kai speaks in the explain language voice (hi) at 0.8', kaiLine && /^hi/.test(kaiLine.lang) && kaiLine.rate === 0.8, kaiLine);
    check('no overflow at 360 px (dark, talk)', !(await overflow(page)).length, await overflow(page));
    check('tap targets 56 px or more (dark)', !(await smallTargets(page)).length, await smallTargets(page));
    await tapOption(page, 0); await waitKai(page, 2);
    await page.click('button[aria-label="बातचीत बंद करें"]');
    check('leaving mid-talk asks first', await waitFor(page, () => /बातचीत छोड़ें/.test(document.querySelector('[role=dialog]')?.textContent || ''), null, 5000));
    await page.click('[data-act="leave"]');
    check('left to /learn', await waitFor(page, () => document.querySelector('[data-left]')?.getAttribute('data-left') === '/learn'));
    const s = await store(page);
    check('a talk left early is not saved', !s.course?.talks?.u01, s.course?.talks);
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Microphone refused: falls back to tap replies with a note');
  {
    const a = await signIn();
    const fake = (p) => (p === '/api/health' ? { body: { ok: true, llm: true, stt: true, mithi: false } } : null);
    const { ctx, page, errors } = await phone(seedFor(a), fake, { mic: 'denied' });
    await open(page, 'u01');
    await page.click('[data-act="start"]');
    await waitKai(page, 1);
    check('mic and "I can\'t speak now" are offered', !!(await page.$('[data-act="mic"]')) && !!(await page.$('[data-act="cant-speak"]')));
    check('mic row fits at 360 px and is 56 px', !(await overflow(page)).length && !(await smallTargets(page)).length, [await overflow(page), await smallTargets(page)]);
    await page.click('[data-act="mic"]');
    check('a refused mic shows the note and hides the mic', await waitFor(page, () => /microphone is off/i.test(document.querySelector('[data-note]')?.textContent || '') && !document.querySelector('[data-act="mic"]'), null, 5000));
    check('tap replies still work after that', !!(await tapOption(page, 0)) && await waitKai(page, 2));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Speaking with Edge\'s fake microphone (speech-to-text faked), then "I can\'t speak now"');
  {
    const micBrowser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-mic-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
    try {
      const a = await signIn();
      let sttCalls = 0;
      const fake = (p) => (p === '/api/health' ? { body: { ok: true, llm: true, stt: true, mithi: false } } : p === '/api/stt' ? (sttCalls++, { body: { text: 'Hello my friend' } }) : null);
      const { ctx, page, errors, chats } = await phone(seedFor(a), fake, { mic: true, on: micBrowser });
      await open(page, 'u01');
      await page.click('[data-act="start"]');
      await waitKai(page, 1);
      await page.click('[data-act="mic"]');
      const listening = await waitFor(page, () => /Tap when done|Checking/.test(document.querySelector('[data-act="mic"]')?.textContent || '') || document.querySelectorAll('[data-msg="user"]').length > 0, null, 8000);
      check('mic starts listening', listening);
      // the fake device beeps; end the turn by tapping again if it is still listening
      await sleep(2500);
      await page.evaluate(() => { const b = document.querySelector('[data-act="mic"]'); if (b && /Tap when done/.test(b.textContent)) b.click(); });
      const heard = await waitFor(page, () => [...document.querySelectorAll('[data-msg="user"]')].some((e) => e.textContent === 'Hello my friend'), null, 15000);
      check('what was heard becomes the learner\'s turn', heard, await page.evaluate(() => document.body.textContent.slice(0, 300)));
      await waitKai(page, 2);
      check('speech-to-text was asked and its text was sent to Kai', sttCalls >= 1 && chats.some((c) => c.messages?.at(-1)?.content === 'Hello my friend' && c.mode === 'beginner'), { sttCalls, n: chats.length });
      await page.click('[data-act="cant-speak"]');
      check('"I can\'t speak now" hides the mic and keeps tap replies', !(await page.$('[data-act="mic"]')) && (await page.$$('[data-act="option"]')).length === 3 && !!(await page.$('[data-act="use-voice"]')));
      check('tap reply works after that', !!(await tapOption(page, 1)) && await waitKai(page, 3));
      check('no console errors (mic)', !errors.length, errors);
      await ctx.close();
    } finally { await micBrowser.close().catch(() => {}); }
  }

  section('Honest failures (faked): daily limit, too many, old server, a failed turn then Try again');
  {
    const a = await signIn();
    let mode = 'limit';
    const fake = (p) => (p !== '/api/chat' ? null : mode === 'limit' ? { status: 429, body: { error: 'DAILY_LIMIT' } } : mode === 'busy' ? { status: 429, body: { error: 'RATE_LIMITED' } } : mode === 'down' ? { status: 502, body: { error: 'X' } } : mode === 'net' ? { abort: true } : null);
    const { ctx, page, errors } = await phone(seedFor(a), fake);
    await open(page, 'u01'); await page.click('[data-act="start"]');
    check('daily limit: honest message, no Try again, Finish the unit offered', await waitFor(page, () => document.querySelector('[data-down]')?.getAttribute('data-down') === 'limit') && !(await page.$('[data-act="retry"]')) && !!(await page.$('[data-act="skip"]')));
    check('says the unit still counts', await page.evaluate(() => /still counts as complete/.test(document.querySelector('[data-still-done]')?.textContent || '')));
    check('no overflow at 360 px (down)', !(await overflow(page)).length, await overflow(page));
    check('buttons 56 px (down)', !(await smallTargets(page)).length, await smallTargets(page));
    mode = 'busy';
    await page.reload({ waitUntil: 'domcontentloaded' }); await waitFor(page, () => !!document.querySelector('[data-act="start"]'));
    await page.click('[data-act="start"]');
    check('too many messages: "short break" with Try again', await waitFor(page, () => document.querySelector('[data-down]')?.getAttribute('data-down') === 'busy') && !!(await page.$('[data-act="retry"]')));
    mode = 'ok';
    await page.click('[data-act="retry"]');
    check('Try again starts the talk', await waitKai(page, 1) && (await stage(page)) === 'talk');
    await tapOption(page, 0); await waitKai(page, 2);
    mode = 'down';
    const sent = await tapOption(page, 0);
    check('a failed turn stops honestly (Kai cannot talk)', await waitFor(page, () => document.querySelector('[data-down]')?.getAttribute('data-down') === 'unavailable'), await stage(page));
    mode = 'ok';
    await page.click('[data-act="retry"]');
    check('Try again resends the same turn and the talk goes on', await waitKai(page, 3) && await page.evaluate((t) => [...document.querySelectorAll('[data-msg="user"]')].at(-1)?.textContent === t, sent));
    mode = 'net';
    await tapOption(page, 0);
    check('no answer at all: "could not be reached"', await waitFor(page, () => ['unreachable', 'offline'].includes(document.querySelector('[data-down]')?.getAttribute('data-down'))), await page.evaluate(() => document.querySelector('[data-down]')?.getAttribute('data-down')));
    check('no console errors (faked failures)', !errors.length, errors);
    await ctx.close();

    const b = await signIn();
    const old = await phone(seedFor(b), (p) => (p === '/api/course/lesson' ? { status: 404, raw: 'Cannot POST /api/course/lesson' } : null));
    await open(old.page, 'u01');
    check('older server: "Needs a server update" before the talk starts', (await stage(old.page)) === 'down' && await old.page.evaluate(() => document.querySelector('[data-down]')?.getAttribute('data-down') === 'old') && !(await old.page.$('[data-act="retry"]')), await stage(old.page));
    check('no chat request sent to an older server', !old.chats.length, old.chats.length);
    await old.page.click('[data-act="skip"]');
    check('older server: the unit still completes', await waitFor(old.page, () => document.querySelector('[data-left]')?.getAttribute('data-left') === '/learn') && typeof (await store(old.page)).course?.talks?.u01 === 'number');
    check('no console errors (old server)', !old.errors.length, old.errors);
    await old.ctx.close();

    const c = await signIn();
    const miss = await phone(seedFor(c));
    await open(miss.page, 'u99');
    check('unknown unit: "not found" with Back', (await stage(miss.page)) === 'missing' && !!(await miss.page.$('[data-act="back"]')));
    await miss.ctx.close();
  }

  section('AI really down: API without the stub (no AI keys), then API stopped');
  {
    await stopApi(); startApi(false); await waitApi();
    const a = await signIn();
    const { ctx, page, errors, chats } = await phone(seedFor(a, { explainLang: 'hi' }));
    await open(page, 'u02');
    await page.click('[data-act="start"]');
    check('degraded answer: honest "Kai cannot talk right now" (Hindi)', await waitFor(page, () => document.querySelector('[data-down]')?.getAttribute('data-down') === 'unavailable' && /Kai अभी बात नहीं कर सकता/.test(document.body.textContent)), await page.evaluate(() => document.body.textContent.slice(0, 200)));
    check('the request was still beginner mode with the u02 context', chats[0]?.mode === 'beginner' && /u02/.test(chats[0]?.context || ''), chats[0]?.context?.slice(0, 80));
    check('no Kai line was made up', (await kaiCount(page)) === 0);
    await page.click('[data-act="skip"]');
    check('the unit still completes (markUnitTalk u02)', await waitFor(page, () => document.querySelector('[data-left]')?.getAttribute('data-left') === '/learn') && typeof (await store(page)).course?.talks?.u02 === 'number', (await store(page)).course?.talks);
    check('no console errors (AI down)', !errors.length, errors);
    await ctx.close();

    await stopApi();
    const dead = await phone(seedFor(a));
    await open(dead.page, 'u03');
    check('API stopped: intro still opens (old-server check does not guess "old")', (await stage(dead.page)) === 'intro', await stage(dead.page));
    await dead.page.click('[data-act="start"]');
    const kind = await waitFor(dead.page, () => !!document.querySelector('[data-down]')) && await dead.page.evaluate(() => document.querySelector('[data-down]')?.getAttribute('data-down'));
    check('API stopped: an honest failure state', ['unavailable', 'unreachable', 'offline'].includes(kind), kind);
    await dead.page.click('[data-act="skip"]');
    check('API stopped: the unit still completes (u03)', await waitFor(dead.page, () => document.querySelector('[data-left]')?.getAttribute('data-left') === '/learn') && typeof (await store(dead.page)).course?.talks?.u03 === 'number');
    await dead.ctx.close();
  }
}

main().catch((e) => { failed++; console.log('CRASH', e?.stack || e); }).finally(async () => {
  try { await browser?.close(); } catch { /* gone */ }
  try { api?.kill(); } catch { /* gone */ }
  try { web?.kill(); } catch { /* gone */ }
  try { fs.rmSync(HARNESS, { recursive: true, force: true }); } catch { /* left */ }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* left */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
