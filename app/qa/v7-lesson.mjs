// FEAT-021 M5: the beginner lesson player (/learn/:lessonId), in headless Edge.
// Run: node qa/v7-lesson.mjs
// Starts its own API on port 8888 (fresh temp DATA_DIR, BOLO_TEST_LLM=stub: es = a valid AI draft, fr = junk;
// QUIZ_MIN_MS_PER_Q=0 so a fast test run still earns its XP) and the Vite dev server on 8889 (live reload off).
// The route /learn/:lessonId is added to App.tsx by milestone M6, so this test mounts the Lesson screen through a tiny
// harness page it writes for the run (qa/_v7-lesson-harness/, removed at the end): a MemoryRouter with that one route,
// the #stage element Sheet portals into, and the Celebration overlay. Nothing of it ships.
// The phone has no microphone (getUserMedia removed), so every say step must become "Listen and repeat".
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8888, WEB_PORT = 8889;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const HARNESS = path.join(APP, 'qa', '_v7-lesson-harness');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v7lesson-'));

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- harness + servers
function writeHarness() {
  fs.mkdirSync(HARNESS, { recursive: true });
  fs.writeFileSync(path.join(HARNESS, 'index.html'), `<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" /><title>lesson harness</title>
<script>try{var t=(JSON.parse(localStorage.getItem('bolo-v1')||'{}').state||{}).settings;document.documentElement.setAttribute('data-theme',t&&t.theme==='dark'?'dark':'light');}catch(e){}</script>
</head><body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>`);
  fs.writeFileSync(path.join(HARNESS, 'main.tsx'), `import '@/index.css';
import { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
const Lesson = lazy(() => import('@/screens/Lesson'));
const Celebration = lazy(() => import('@/screens/Celebration'));
const q = new URLSearchParams(location.search);
function Left() { const l = useLocation(); return <div data-left={l.pathname}>left to {l.pathname}</div>; }
ReactDOM.createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={['/learn/' + (q.get('l') || 'u01l1')]}>
    <div id="stage" className="relative w-full overflow-hidden bg-bg page-bg isolate" style={{ height: '100vh' }}>
      <Suspense fallback={null}>
        <Routes><Route path="/learn/:lessonId" element={<Lesson />} /><Route path="*" element={<Left />} /></Routes>
        <Celebration />
      </Suspense>
    </div>
  </MemoryRouter>);
`);
}

const kids = [];
let cfgFile = '';
async function startAll() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, NODE_ENV: '', BOLO_TEST_LLM: 'stub', QUIZ_MIN_MS_PER_Q: '0', COURSE_AI: '', AGE_GATE: '0', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' }));
  cfgFile = path.join(APP, 'node_modules', '.bolo-v7lesson-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
const json = (r) => r.json();
let nextMobile = 9876511001;
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}
const serverXp = (token) => fetch(`${API}/api/progress`, { headers: { Authorization: `Bearer ${token}` } }).then(json).then((p) => p.xp);

// ---------------------------------------------------------------- phone
let browser;
/** A fresh phone at 360 px. `fake(path, method)` may answer a request instead of the server ({status, body, raw, abort}). */
async function phone(seed, fake = () => null, { mic = false, on = browser } = {}) {
  const ctx = await on.createBrowserContext();
  const page = await ctx.newPage();
  const errors = [];
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    // text to speech: an empty answer, so the device voice is tried (nothing to hear in a headless browser)
    const f = u.pathname === '/api/tts' ? { status: 200, raw: '' } : u.pathname.startsWith('/api/') ? fake(u.pathname, req.method()) : null;
    if (!f) { req.continue().catch(() => {}); return; }
    if (f.abort) { req.abort('failed').catch(() => {}); return; }
    req.respond({ status: f.status || 200, contentType: f.raw !== undefined ? 'text/html' : 'application/json', body: f.raw !== undefined ? f.raw : JSON.stringify(f.body ?? {}) }).catch(() => {});
  });
  await page.evaluateOnNewDocument((seed, mic) => {
    // no microphone on this phone (unless `mic`): say steps must turn into "Listen and repeat"
    if (!mic) try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); } catch { /* none */ }
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed, mic);
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
  return { ctx, page, errors };
}
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, name: 'Tester', username: 'tester', gender: 'female', adult: true, xpImported: true, companionId: 'kai', learnLang: 'en', explainLang: 'en', settings: { correctionStyle: 'balanced', correctionMode: 'after', speed: 1, subtitles: true, emotionAdaptive: true, haptics: true, smartReminders: true, theme: 'light' }, ...extra });
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state || {});
const stage = (page) => page.evaluate(() => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage') || '');
async function waitFor(page, fn, arg, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(fn, arg)) return true; await sleep(150); }
  return false;
}
async function open(page, lessonId) {
  await page.goto(`${WEB}/qa/_v7-lesson-harness/index.html?l=${lessonId}`, { waitUntil: 'domcontentloaded' });
  await waitFor(page, () => { const s = document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage'); return !!s && s !== 'loading'; });
}
/** Elements wider than the 360 px screen, or text cut at the right edge. */
const overflow = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth; const bad = [];
  if (document.documentElement.scrollWidth > W + 1) bad.push(`page ${document.documentElement.scrollWidth}`);
  for (const el of document.querySelectorAll('#stage *')) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > W + 1 || r.left < -1) && getComputedStyle(el).position !== 'fixed') bad.push(`${el.tagName}.${String(el.className).slice(0, 40)} ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  return bad.slice(0, 5);
});
/** Tap targets under 56 px (height) among the lesson's own buttons. */
const smallTargets = (page) => page.evaluate(() => [...document.querySelectorAll('[data-step] button, [data-act]')].filter((b) => b.offsetHeight && b.offsetHeight < 56 && !b.closest('[role=dialog]')).map((b) => `${b.textContent?.slice(0, 20)} ${b.offsetHeight}`));   // layout size: a button mid-animation is scaled

/**
 * Plays the lesson to the end by tapping. `tilesOf(phraseId)` = the right tiles. `wrongFirst` = item ids whose first
 * picture/sentence try is answered wrong on purpose. Returns what was seen on the way.
 */
async function play(page, { tilesOf, wrongFirst = [], each }) {
  const seen = { steps: [], wrongDone: new Set(), listenSteps: 0, say: 0, praise: [], overflow: [], small: [], fontTooSmall: [], doubleTap: null };
  for (let n = 0; n < 80; n++) {
    if ((await stage(page)) !== 'playing') break;
    const s = await page.evaluate(() => { const el = document.querySelector('[data-step]'); return el ? { kind: el.getAttribute('data-step'), item: el.getAttribute('data-item') } : null; });
    if (!s) { await sleep(150); continue; }
    if (each) await each(s);
    const cont = await page.$('[data-step] [data-act="continue"]');
    if (s.kind === 'pick') {
      seen.steps.push(`pick:${s.item}`);
      seen.overflow.push(...(await overflow(page))); seen.small.push(...(await smallTargets(page)));
      const fs = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-step] h2')).fontSize));
      if (fs < 20) seen.fontTooSmall.push(`${s.kind} ${fs}`);
      const wrong = wrongFirst.includes(s.item) && !seen.wrongDone.has(s.item);
      const target = wrong
        ? await page.evaluate((id) => [...document.querySelectorAll('[data-choice]')].find((b) => b.getAttribute('data-choice') !== id)?.getAttribute('data-choice'), s.item)
        : s.item;
      if (wrong) seen.wrongDone.add(s.item);
      await page.click(`[data-choice="${target}"]`);
      await page.waitForSelector('[data-step] [data-act="continue"]');
      seen.praise.push(await page.evaluate(() => document.querySelector('[data-step] [role=status]')?.textContent || ''));
      if (!seen.doubleTap) {
        // double tap on Continue: only one step forward
        const before = seen.steps.length;
        await page.evaluate(() => { const b = document.querySelector('[data-step] [data-act="continue"]'); b.click(); b.click(); });
        await sleep(250);
        const now = await page.evaluate(() => { const el = document.querySelector('[data-step]'); return `${el?.getAttribute('data-step')}:${el?.getAttribute('data-item')}`; });
        seen.doubleTap = { before, now, want: `say:${s.item}` };
        continue;
      }
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'build') {
      seen.steps.push(`build:${s.item}`);
      seen.overflow.push(...(await overflow(page))); seen.small.push(...(await smallTargets(page)));
      const wrong = wrongFirst.includes(s.item) && !seen.wrongDone.has(s.item);
      const tiles = tilesOf(s.item);
      const order = wrong ? [...tiles].reverse() : tiles;
      if (wrong) seen.wrongDone.add(s.item);
      for (const t of order) {
        await page.evaluate((t) => [...document.querySelectorAll('[data-tile]')].find((b) => b.getAttribute('data-tile') === t && !b.disabled)?.click(), t);
        await sleep(60);
      }
      await page.click('[data-act="check"]');
      await page.waitForSelector('[data-step] [data-act="continue"]');
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'say') {
      seen.steps.push(`say:${s.item}`); seen.say++;
      seen.overflow.push(...(await overflow(page)));
      const t = await page.evaluate(() => document.querySelector('[data-step] h2')?.textContent || '');
      if (/Listen and repeat|सुनें और दोहराएँ/.test(t) && cont) seen.listenSteps++;
      if (!cont) { await sleep(200); continue; }
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'recap') {
      seen.steps.push('recap');
      seen.overflow.push(...(await overflow(page)));
      // double tap on Finish: saved once
      await page.evaluate(() => { const b = document.querySelector('[data-act="finish"]'); b.click(); b.click(); });
    }
    await sleep(120);
  }
  return seen;
}

const enTiles = {};
async function main() {
  writeHarness();
  await startAll();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--autoplay-policy=no-user-gesture-required'] });

  section('English u01l1, light, 360 px: finished by tapping (no microphone)');
  {
    const a = await signIn();
    const { ctx, page, errors } = await phone(seedFor(a));
    await open(page, 'u01l1');
    check('lesson loads (built-in English)', (await stage(page)) === 'playing', await stage(page));
    Object.assign(enTiles, await page.evaluate(async () => { const m = await import('/src/lib/course/en-u01-05.ts'); return Object.fromEntries(m.EN_U01_05.u01l1.phrases.map((p) => [p.id, p.tiles])); }));
    check('progress bar + close button are there', await page.evaluate(() => !!document.querySelector('[role=progressbar]') && !!document.querySelector('button[aria-label="Close the lesson"]')));
    check('Kai guides the step', await page.evaluate(() => !!document.querySelector('[data-step] img[src*="kai"]')));
    const emoji = await page.evaluate(() => [...document.querySelectorAll('[data-choice] [role=img]')].map((e) => parseFloat(getComputedStyle(e).fontSize)));
    check('4 picture choices, emoji at 64 px or more', emoji.length === 4 && emoji.every((n) => n >= 64), emoji);
    const alts = await page.evaluate(() => [...document.querySelectorAll('[data-choice]')].map((b) => b.getAttribute('aria-label')));
    check('every picture has a screen-reader label (its meaning)', alts.every((x) => x && x.length > 1), alts);
    const seen = await play(page, { tilesOf: (id) => enTiles[id], wrongFirst: ['hello'] });
    check('double tap on Continue moves one step only', seen.doubleTap && seen.doubleTap.now === seen.doubleTap.want, seen.doubleTap);
    check('steps follow the contract (pick+say per word, build+say per phrase, recap)', ['pick:hello', 'say:hello', 'pick:good-morning', 'say:good-morning', 'pick:good-night', 'say:good-night', 'build:p-hello-my-friend', 'say:p-hello-my-friend'].every((s, i) => seen.steps[i] === s), seen.steps);
    check('the missed picture came back later in the lesson', seen.steps.filter((s) => s === 'pick:hello').length === 2 && seen.steps.lastIndexOf('pick:hello') > seen.steps.indexOf('say:p-hello-my-friend'), seen.steps);
    check('at least 2 speaking steps, all "Listen and repeat" without a mic', seen.say >= 2 && seen.listenSteps === seen.say, seen);
    check('Kai praises a right answer ("Shabash!" etc.)', seen.praise.some((p) => /Shabash|Great job|Well done|You got it|Super/.test(p)), seen.praise);
    check('no overflow at 360 px (light)', !seen.overflow.length, seen.overflow);
    check('tap targets are 56 px or more', !seen.small.length, seen.small);
    check('step instruction text is 20 px or more', !seen.fontTooSmall.length, seen.fontTooSmall);
    check('finish screen shows', (await stage(page)) === 'done', await stage(page));
    const stars = await page.evaluate(() => Number(document.querySelector('[data-stars]')?.getAttribute('data-stars')));
    check('stars shown: 2 (one miss)', stars === 2, stars);
    await waitFor(page, () => document.querySelector('[data-xp]')?.getAttribute('data-xp') !== 'saving', null, 15000);
    const xpText = await page.evaluate(() => document.querySelector('[data-xp]')?.textContent || '');
    check('XP earned through the game ticket (+12 XP: 3 of 4 right first time)', /\+12 XP/.test(xpText), xpText);
    check('server XP is 12', (await serverXp(a.token)) === 12, await serverXp(a.token));
    const cel = await waitFor(page, () => !!document.querySelector('[role=dialog][aria-label^="Lesson complete"]'), null, 8000);
    check('celebration shows with stars and the words', cel && await page.evaluate(() => /★★☆/.test(document.querySelector('[role=dialog]')?.textContent || '') && /good morning/.test(document.querySelector('[role=dialog]')?.textContent || '')));
    const s = await store(page);
    const d = s.course?.done?.u01l1;
    check('course.done.u01l1 saved (2 stars, not perfect, time > 0)', d && d.stars === 2 && d.perfect === false && d.secs > 0, d);
    check('the miss is noted once (u01l1 / hello)', s.course?.misses?.filter((m) => m.l === 'u01l1' && m.i === 'hello').length === 1, s.course?.misses);
    check('markActive ran (active today, streak >= 1)', s.streak >= 1 && !!s.lastActiveDay, { streak: s.streak, last: s.lastActiveDay });
    const words = (s.vocab || []).map((v) => v.word);
    check('word cards gained the 3 words', ['hello', 'good morning', 'good night'].every((w) => words.includes(w)), words);
    check('words saved once each (double tap on Finish)', words.filter((w) => w === 'hello').length === 1, words);
    check('no XP event left in the outbox', !(s.outbox || []).length, s.outbox);
    // leaving the finish screen
    await page.evaluate(() => document.querySelector('[role=dialog] button:last-of-type')?.click());
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('English u01l2 in dark at 360 px, Hindi explanations; close asks first');
  {
    const a = await signIn();
    const { ctx, page, errors } = await phone(seedFor(a, { explainLang: 'hi', settings: { ...seedFor(a).settings, theme: 'dark' } }));
    await open(page, 'u01l2');
    check('dark theme on', await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark'));
    const t = await page.evaluate(() => document.querySelector('[data-step] h2')?.textContent || '');
    check('instruction is in Hindi', /तस्वीर/.test(t), t);
    const alt = await page.evaluate(() => document.querySelector('[data-choice="thank-you"]')?.getAttribute('aria-label'));
    check('picture label is the Hindi meaning', /धन्यवाद/.test(alt || ''), alt);
    check('no overflow at 360 px (dark, pick)', !(await overflow(page)).length, await overflow(page));
    await page.click('[data-choice="thank-you"]'); await page.waitForSelector('[data-act="continue"]'); await page.click('[data-act="continue"]'); await sleep(200);
    check('no overflow at 360 px (dark, listen and repeat)', !(await overflow(page)).length, await overflow(page));
    await page.click('button[aria-label="पाठ बंद करें"]');
    const sheet = await waitFor(page, () => !!document.querySelector('[role=dialog] [data-act="leave"]'), null, 4000);
    check('close (X) asks "Leave this lesson?" first', sheet);
    await page.click('[role=dialog] [data-act="leave"]');
    const left = await waitFor(page, () => document.querySelector('[data-left]')?.getAttribute('data-left') === '/learn', null, 4000);
    check('Leave goes to /learn', left);
    const s = await store(page);
    check('a left lesson saves nothing', !s.course?.done?.u01l2, s.course?.done);
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Spanish learner: plays the AI draft lesson; offline XP goes to the outbox');
  {
    const a = await signIn();
    const fake = (p) => (p === '/api/progress/event' ? { abort: true } : null);
    const { ctx, page, errors } = await phone(seedFor(a, { learnLang: 'es' }), fake);
    await open(page, 'u01l1');
    check('Spanish lesson loads', (await stage(page)) === 'playing', await stage(page));
    const body = await page.evaluate(() => document.body.innerText);
    check('the target word is Spanish (stub "palabra 1"), never English', /palabra 1/.test(body) && !/\bhello\b/i.test(body), body.slice(0, 200));
    check('the AI draft badge shows', /Written by AI/.test(body));
    const cache = await page.evaluate(() => JSON.parse(localStorage.getItem('bolo-course-cache-v1') || '[]'));
    check('the lesson is kept in the phone cache', cache.length === 1 && /es-en-u01l1/.test(cache[0].k), cache.map((e) => e.k));
    const seen = await play(page, { tilesOf: (id) => (id === 'p-hello-my-friend' ? ['palabra1', 'palabra2'] : []) });
    check('Spanish lesson finished', (await stage(page)) === 'done' && seen.steps.includes('recap'), seen.steps);
    const stars = await page.evaluate(() => Number(document.querySelector('[data-stars]')?.getAttribute('data-stars')));
    check('3 stars for a perfect run', stars === 3, stars);
    await waitFor(page, () => document.querySelector('[data-xp]')?.getAttribute('data-xp') === 'later', null, 20000);
    const xpText = await page.evaluate(() => document.querySelector('[data-xp]')?.textContent || '');
    check('offline: says the XP is saved later', /saved when you are online/.test(xpText), xpText);
    const s = await store(page);
    check('the XP event waits in the outbox (l0-u01l1, with a ticket)', (s.outbox || []).some((o) => o.ev.gameId === 'l0-u01l1' && o.ev.kind === 'quiz' && o.ev.total === 4 && o.ev.correct === 4 && !!o.ev.ticket), s.outbox);
    check('course.done.u01l1 perfect', s.course?.done?.u01l1?.stars === 3 && s.course.done.u01l1.perfect === true, s.course?.done);
    check('the Spanish words went into the word cards', (s.vocab || []).some((v) => v.word === 'palabra 1' && v.lang === 'es'), (s.vocab || []).map((v) => v.word));
    // a second open uses the phone cache (no server call)
    let calls = 0;
    page.on('request', (req) => { if (req.url().includes('/api/course/lesson')) calls++; });
    await page.goto(`${WEB}/qa/_v7-lesson-harness/index.html?l=u01l1`, { waitUntil: 'domcontentloaded' });
    await waitFor(page, () => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing');
    check('a second open comes from the phone cache', calls === 0, calls);
    check('no console errors (the aborted XP call aside)', !errors.filter((e) => !/Failed to load resource|ERR_FAILED/.test(e)).length, errors);
    await ctx.close();
  }

  section('French learner: the AI lesson is junk -> honest failed screen, no English');
  {
    const a = await signIn();
    const { ctx, page, errors } = await phone(seedFor(a, { learnLang: 'fr' }));
    await open(page, 'u01l1');
    check('failed screen', (await stage(page)) === 'failed', await stage(page));
    const body = await page.evaluate(() => document.body.innerText);
    check('says "Your French lesson did not load"', /Your French lesson did not load/.test(body), body.slice(0, 300));
    check('no English target text anywhere', !/\bhello\b|good morning|good night|my friend/i.test(body), body);
    check('Try again and Back are offered', await page.evaluate(() => !!document.querySelector('[data-act="retry"]') && !!document.querySelector('[data-act="back"]')));
    check('no overflow at 360 px (failed)', !(await overflow(page)).length, await overflow(page));
    await page.click('[data-act="retry"]');
    await waitFor(page, () => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'failed', null, 30000);
    check('Try again asks again and stays honest', (await stage(page)) === 'failed');
    check('nothing cached for French', await page.evaluate(() => !(localStorage.getItem('bolo-course-cache-v1') || '').includes('fr-')));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('An older server (404 on /api/course/lesson) -> "Needs a server update"');
  {
    const a = await signIn();
    const fake = (p) => (p === '/api/course/lesson' ? { status: 404, raw: 'Cannot POST /api/course/lesson' } : null);
    const { ctx, page, errors } = await phone(seedFor(a, { learnLang: 'es', settings: { ...seedFor(a).settings, theme: 'dark' } }), fake);
    await open(page, 'u02l1');
    check('old-server screen', (await stage(page)) === 'old', await stage(page));
    const body = await page.evaluate(() => document.body.innerText);
    check('says it needs a server update', /Needs a server update/.test(body), body.slice(0, 200));
    check('no English target text', !/\bname\b|What is your name/i.test(body.replace(/Needs a server update[\s\S]*/, '')), body);
    check('no overflow at 360 px (dark, old server)', !(await overflow(page)).length, await overflow(page));
    check('no console errors (the 404 itself aside)', !errors.filter((e) => !/Failed to load resource.*404|status of 404/.test(e)).length, errors);
    // English still works on an old server
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('bolo-v1')); s.state.learnLang = 'en'; localStorage.setItem('bolo-v1', JSON.stringify(s)); });
    await page.goto(`${WEB}/qa/_v7-lesson-harness/index.html?l=u02l1`, { waitUntil: 'domcontentloaded' });
    await waitFor(page, () => { const s = document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage'); return !!s && s !== 'loading'; });
    check('English lessons still play on an old server', (await stage(page)) === 'playing', await stage(page));
    await ctx.close();
  }

  section('Speaking is scored with a microphone (Edge fake mic, faked speech-to-text)');
  {
    const micBrowser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-mic-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
    try {
      const a = await signIn();
      let heard = 'Hallo';
      const fake = (p) => (p === '/api/health' ? { body: { ok: true, llm: false, stt: true, mithi: false } } : p === '/api/stt' ? { body: { text: heard } } : null);
      const { ctx, page, errors } = await phone(seedFor(a), fake, { mic: true, on: micBrowser });
      await open(page, 'u01l1');
      const sayOnce = async () => {
        await page.click('[data-step] button[aria-label="Tap the mic and say it"], [data-step] button[aria-label="Try again"]');
        await waitFor(page, () => !!document.querySelector('[data-step] button[aria-label="Tap when done"]'), null, 8000);
        await sleep(1500);
        await page.click('[data-step] button[aria-label="Tap when done"]');
        await waitFor(page, () => !document.querySelector('[data-step] button[aria-label="Tap when done"], [data-step] button[aria-label="Checking…"]'), null, 15000);
        await sleep(150);
      };
      await page.click('[data-choice="hello"]'); await page.waitForSelector('[data-act="continue"]'); await page.click('[data-act="continue"]'); await sleep(250);
      const t = await page.evaluate(() => document.querySelector('[data-step] h2')?.textContent || '');
      check('the say step is scored (not "Listen and repeat") with a mic and speech-to-text', /Now you say it/.test(t), t);
      heard = 'Hallo.';
      await sayOnce();
      const pass = await page.evaluate(() => document.querySelector('[data-step] [role=status]')?.textContent || '');
      check('"Hallo." passes for "hello" (lenient)', !!(await page.$('[data-step] [data-act="continue"]')) && /Shabash|Great job|Well done|You got it|Super/.test(pass), pass);
      await page.click('[data-act="continue"]'); await sleep(250);
      await page.click('[data-choice="good-morning"]'); await page.waitForSelector('[data-act="continue"]'); await page.click('[data-act="continue"]'); await sleep(250);
      heard = 'banana';
      await sayOnce();
      const one = await page.evaluate(() => document.querySelector('[data-step]')?.innerText || '');
      check('a wrong try says what was heard and how many tries are left', /We heard “banana”/.test(one) && /Tries left: 2/.test(one) && !(one.includes('Good try')), one.slice(0, 300));
      await sayOnce(); await sayOnce();
      const three = await page.evaluate(() => document.querySelector('[data-step]')?.innerText || '');
      check('after 3 tries: "Good try!" and the lesson moves on', /Good try!/.test(three) && !!(await page.$('[data-step] [data-act="continue"]')), three.slice(0, 300));
      await page.click('[data-act="continue"]'); await sleep(250);
      const s = await store(page);
      check('the given-up word is noted as a miss', (s.course?.misses || []).some((m) => m.l === 'u01l1' && m.i === 'good-morning'), s.course?.misses);
      // "I can't speak now" turns the rest of the lesson into listen-and-repeat
      await page.click('[data-choice="good-night"]'); await page.waitForSelector('[data-act="continue"]'); await page.click('[data-act="continue"]'); await sleep(250);
      await page.evaluate(() => [...document.querySelectorAll('[data-step] button')].find((b) => /can’t speak now/.test(b.textContent || ''))?.click());
      await sleep(250);
      const t2 = await page.evaluate(() => document.querySelector('[data-step] h2')?.textContent || '');
      check('"I cannot speak now" switches to "Listen and repeat"', /Listen and repeat/.test(t2), t2);
      check('no console errors', !errors.length, errors);
      await ctx.close();
    } finally { await micBrowser.close().catch(() => {}); }
  }

  section('Pure rules: lenient speech match, stars, steps');
  {
    const a = await signIn();
    const { ctx, page } = await phone(seedFor(a));
    await open(page, 'u01l1');
    const r = await page.evaluate(async () => {
      const m = await import('/src/screens/parts/LessonSteps.tsx');
      const l = await import('/src/lib/course/loader.ts');
      const en = await import('/src/lib/course/en-u01-05.ts');
      const sk = l.lessonOf('u01l1');
      const steps = m.buildSteps(sk.skel, en.EN_U01_05.u01l1).map((s) => s.kind);
      const choices = m.choicesFor(sk.skel, sk.unit, 'hello').map((c) => c.id);
      const again = m.choicesFor(sk.skel, sk.unit, 'hello').map((c) => c.id);
      return {
        hello1: m.wordPasses('hello', undefined, 'Hallo.'), hello2: m.wordPasses('hello', undefined, 'yellow'), helloFar: m.wordPasses('hello', undefined, 'goodbye'),
        long: m.wordPasses('good morning', undefined, 'good mornin'), long3: m.wordPasses('vegetables', undefined, 'vegetabs'),
        inLine: m.wordPasses('hello', undefined, 'I said hello there'), roman: m.wordPasses('नमस्ते', 'namaste', 'Namaste!'), empty: m.wordPasses('hello', undefined, ''),
        phrase: m.phrasePasses({ id: 'p', tiles: ['Thank you', 'very', 'much'], distractors: [], meaning: {} }, 'thank you very'),
        phraseNo: m.phrasePasses({ id: 'p', tiles: ['Thank you', 'very', 'much'], distractors: [], meaning: {} }, 'much'),
        stars: [m.starsFor(0), m.starsFor(1), m.starsFor(2), m.starsFor(3)],
        steps, choices, same: JSON.stringify(choices) === JSON.stringify(again),
        bank: m.bankFor('u01l1', en.EN_U01_05.u01l1.phrases[0]),
        es: l.explainFor('hi', 'hi'), ex2: l.explainFor('es', 'xx'),
        ta: await l.getLesson('en', 'ta', 'u01l1'),
      };
    });
    const w0 = r.ta.fill?.words?.[0];
    check('English + Tamil explanations: the reviewed English text is kept, only the Tamil meaning is taken from the server', r.ta.status === 'ok' && w0.text === 'hello' && /பொருள்/.test(w0.meaning.ta || '') && r.ta.meaningLang === 'ta' && r.ta.fill.phrases[0].tiles.join(' ') === 'Hello my friend', { status: r.ta.status, w0, ml: r.ta.meaningLang });
    check('word within 1 edit (<=5 letters) passes: hello ~ "Hallo."', r.hello1);
    check('word 2 edits away (<=5 letters) fails: hello vs yellow', !r.hello2 && !r.helloFar, r);
    check('longer word within 2 edits passes', r.long && r.long3, r);
    check('the word inside a longer answer passes', r.inLine);
    check('romanised answer accepted for a non-Latin word', r.roman);
    check('nothing heard fails', !r.empty);
    check('phrase: scoreSpeech >= 50 passes, less fails', r.phrase && !r.phraseNo, r);
    check('stars: 0 misses = 3, 1-2 = 2, 3+ = 1', JSON.stringify(r.stars) === '[3,2,2,1]', r.stars);
    check('steps: 3 x (pick, say) + build, say + recap', JSON.stringify(r.steps) === JSON.stringify(['pick', 'say', 'pick', 'say', 'pick', 'say', 'build', 'say', 'recap']), r.steps);
    check('4 picture choices, the word among them, same order every time', r.choices.length === 4 && r.choices.includes('hello') && new Set(r.choices).size === 4 && r.same, r.choices);
    check('tile bank holds tiles + distractor, not already in order', r.bank.length === 3 && r.bank.slice(0, 2).join('|') !== 'Hello|my friend', r.bank);
    check('explain language falls back to English when it equals the target or is unknown', r.es === 'en' && r.ex2 === 'en', r);
    await ctx.close();
  }
}

main().catch((e) => { failed++; console.log('CRASH', e?.stack || e); }).finally(async () => {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { fs.rmSync(HARNESS, { recursive: true, force: true }); } catch { /* left */ }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* left */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
