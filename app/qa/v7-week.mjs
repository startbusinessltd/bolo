// FEAT-021 M8: the "This week" card, "Fix my mistakes" and "Perfect run", in the real app (headless Edge, 360 px).
// Run: node qa/v7-week.mjs
// Starts its own API on port 8892 (fresh temp DATA_DIR, BOLO_TEST_LLM=stub, QUIZ_MIN_MS_PER_Q=0) and the Vite dev
// server on 8893 (live reload off, its own dependency cache in the temp folder). Both are stopped at the end.
// The phone has no microphone (getUserMedia removed), so lessons are finished by tapping only.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8892, WEB_PORT = 8893;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v7week-'));
const DAY = 86400000;
const SKEL = JSON.parse(fs.readFileSync(path.join(APP, 'src', 'lib', 'course', 'skeleton.json'), 'utf8'));

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- servers
let api = null, web = null, cfgFile = '';
function startAll() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  api = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, NODE_ENV: '', BOLO_TEST_LLM: 'stub', QUIZ_MIN_MS_PER_Q: '0', COURSE_AI: '', AGE_GATE: '0', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' });
  cfgFile = path.join(APP, 'node_modules', '.bolo-v7week-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, cacheDir: ${JSON.stringify(path.join(tmp, 'vite-cache'))}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  web = spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, env: { ...process.env, VITE_BEGINNER_PATH: '' }, stdio: 'ignore' });
}
async function waitUp() {
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}

const json = (r) => r.json();
let nextMobile = 9000000901;        // test numbers only; the stub server never sends an SMS (no SMS key)
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}

// ---------------------------------------------------------------- phone
let browser;
async function phone(seed) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const errors = [];
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.pathname === '/api/tts') { req.respond({ status: 200, contentType: 'text/html', body: '' }).catch(() => {}); return; }
    req.continue().catch(() => {});
  });
  await page.evaluateOnNewDocument((seed) => {
    try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); } catch { /* none */ }
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed);
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
  return { ctx, page, errors };
}
const SETTINGS = { correctionStyle: 'balanced', correctionMode: 'after', speed: 1, subtitles: true, emotionAdaptive: true, haptics: true, smartReminders: true, theme: 'light' };
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, name: 'Tester', username: 'tester', gender: 'female', adult: true, xpImported: true, companionId: 'kai', learnLang: 'en', explainLang: 'en', settings: SETTINGS, ...extra });
const doneAt = (stars, perfect = false, ago = 60000) => ({ stars, perfect, at: Date.now() - ago, secs: 120 });
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state || {});
const where = (page) => page.evaluate(() => location.pathname);
async function waitFor(page, fn, arg, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await page.evaluate(fn, arg)) return true; } catch { /* navigating */ } await sleep(150); }
  return false;
}
const waitPath = (page, p, ms = 15000) => waitFor(page, (p) => location.pathname === p, p, ms);
const go = async (page, p) => { await page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' }); };
const pathReady = (page) => waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) [data-learn-path] [data-node="u01l1"]'), null, 20000);
const homeReady = (page) => waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) [data-course-card]'), null, 20000);
const nodeState = (page, id) => page.evaluate((id) => document.querySelector(`main:not([aria-hidden]) [data-node="${id}"]`)?.getAttribute('data-state') || '', id);
const overflow = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth; const bad = [];
  if (document.documentElement.scrollWidth > W + 1) bad.push(`page ${document.documentElement.scrollWidth}`);
  for (const el of document.querySelectorAll('main:not([aria-hidden]) *, nav *')) {
    if (el.closest('[aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > W + 1 || r.left < -1)) bad.push(`${el.tagName}.${String(el.className).slice(0, 40)} ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  return bad.slice(0, 5);
});
/** Home has side-scrolling rows of its own: there only the week card (and the page width) is checked. */
const cardOverflow = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth; const bad = [];
  if (document.documentElement.scrollWidth > W + 1) bad.push(`page ${document.documentElement.scrollWidth}`);
  const card = document.querySelector('main:not([aria-hidden]) [data-week-card]');
  for (const el of card ? [card, ...card.querySelectorAll('*')] : []) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > W + 1 || r.left < -1)) bad.push(`${el.tagName}.${String(el.className).slice(0, 40)} ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  return bad.slice(0, 5);
});
const smallTargets = (page) => page.evaluate(() => [...document.querySelectorAll('main:not([aria-hidden]) button')].filter((b) => {
  const r = b.getBoundingClientRect(); return r.width && r.height && (r.height < 44 || r.width < 44);
}).map((b) => `${(b.getAttribute('aria-label') || b.textContent || '').slice(0, 24)} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`));
/** The week card's numbers as shown (data attributes + visible text). */
const weekShown = (page) => page.evaluate(() => {
  const c = document.querySelector('main:not([aria-hidden]) [data-week-card]');
  if (!c) return null;
  const n = (k) => Number(c.getAttribute(`data-week-${k}`));
  const tile = (k) => Number(c.querySelector(`[data-week-stat="${k}"] .tabular-nums`)?.textContent ?? NaN);
  return { lessons: n('lessons'), words: n('words'), minutes: n('minutes'), zero: c.getAttribute('data-week-zero') === '1', tiles: { lessons: tile('lessons'), words: tile('words'), minutes: tile('minutes') }, text: c.innerText, label: c.getAttribute('aria-label') };
});
/** An independent recount of the week from the stored data (last 7 days up to now). */
function recount(s, now = Date.now()) {
  const inWeek = (t) => typeof t === 'number' && t > now - 7 * DAY && t <= now;
  const done = Object.values(s.course?.done || {}).filter((d) => inWeek(d.at));
  const secs = done.reduce((a, d) => a + d.secs, 0) + (s.sessions || []).filter((x) => inWeek(x.date)).reduce((a, x) => a + Math.max(0, x.seconds || 0), 0);
  return { lessons: done.length, words: (s.vocab || []).filter((v) => inWeek(v.added)).length, minutes: Math.floor(secs / 60) };
}
const stage = (page) => page.evaluate(() => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') || '');

/** Plays the open lesson to the end by tapping. `wrongFirst` = item ids answered wrong once on purpose. Returns the steps seen. */
async function play(page, tilesOf, wrongFirst = []) {
  const wrongDone = new Set(); const steps = []; const recap = [];
  // the bottom nav slides away when a lesson opens: wait, so no tap lands on it
  await waitFor(page, () => !document.querySelector('nav[aria-label="Main"]'), null, 5000);
  await sleep(300);
  for (let n = 0; n < 90; n++) {
    if ((await stage(page)) !== 'playing') {
      if (process.env.DEBUG_WEEK) console.log('DEBUG', await page.evaluate(() => ({ path: location.pathname, mains: [...document.querySelectorAll('main')].map((m) => `${m.getAttribute('aria-hidden')}:${m.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage')}`), dlg: document.querySelector('[role=dialog]')?.getAttribute('aria-label') })));
      break;
    }
    const s = await page.evaluate(() => { const el = document.querySelector('main:not([aria-hidden]) [data-step]'); return el ? { kind: el.getAttribute('data-step'), item: el.getAttribute('data-item') } : null; });
    if (!s) { await sleep(150); continue; }
    if (s.kind === 'pick') {
      steps.push(`pick:${s.item}`);
      const wrong = wrongFirst.includes(s.item) && !wrongDone.has(s.item);
      const target = wrong ? await page.evaluate((id) => [...document.querySelectorAll('[data-choice]')].find((b) => b.getAttribute('data-choice') !== id)?.getAttribute('data-choice'), s.item) : s.item;
      if (wrong) wrongDone.add(s.item);
      await page.click(`[data-choice="${target}"]`);
      await page.waitForSelector('[data-step] [data-act="continue"]');
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'build') {
      steps.push(`build:${s.item}`);
      const tiles = tilesOf(s.item) || [];
      const wrong = wrongFirst.includes(s.item) && !wrongDone.has(s.item);
      if (wrong) wrongDone.add(s.item);
      for (const t of wrong ? [...tiles].reverse() : tiles) { await page.evaluate((t) => [...document.querySelectorAll('[data-tile]')].find((b) => b.getAttribute('data-tile') === t && !b.disabled)?.click(), t); await sleep(60); }
      await page.click('[data-act="check"]');
      await page.waitForSelector('[data-step] [data-act="continue"]');
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'say') {
      if (!(await page.$('[data-step] [data-act="continue"]'))) { await sleep(200); continue; }
      steps.push(`say:${s.item}`);
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'recap') {
      steps.push('recap');
      recap.push(...(await page.evaluate(() => [...document.querySelectorAll('[data-recap]')].map((b) => b.getAttribute('data-recap')))));
      await page.click('[data-act="finish"]');
    }
    await sleep(140);
  }
  return { end: await stage(page), steps, recap };
}
/** From a finished lesson back to /learn (closing the celebration first when it shows). */
async function backToPath(page, celebration = true) {
  if (celebration && await waitFor(page, () => !!document.querySelector('[role=dialog][data-kind]'), null, 15000)) {
    await page.evaluate(() => [...document.querySelectorAll('[role=dialog][data-kind] button')].find((b) => /Continue|आगे/.test(b.textContent || ''))?.click());
    await waitFor(page, () => !document.querySelector('[role=dialog][data-kind]'), null, 5000);
  }
  await page.click('main:not([aria-hidden]) [data-act="done"]');
  const ok = await waitPath(page, '/learn');
  await pathReady(page);
  await sleep(300);
  return ok;
}
let TILES = {};
const tilesOf = (id) => TILES[id];

async function main() {
  startAll();
  await waitUp();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--autoplay-policy=no-user-gesture-required'] });

  section('Zero state: a new beginner with nothing done this week (light, English)');
  {
    const a = await signIn();
    // only OLD data: a lesson and a word card from 10 days ago must not be counted
    const course = { v: 1, chosen: true, done: { u05l1: doneAt(2, false, 10 * DAY) }, talks: {}, misses: [] };
    const vocab = [{ id: 'old-1', word: 'old word', meaning: '', example: '', lang: 'en', box: 0, due: Date.now(), added: Date.now() - 10 * DAY }];
    const { ctx, page, errors } = await phone(seedFor(a, { course, vocab }));
    await go(page, '/home');
    await homeReady(page);
    const h = await weekShown(page);
    check('Home: the week card shows under the course card', !!h && await page.evaluate(() => { const c = document.querySelector('main:not([aria-hidden]) [data-course-card]'), w = document.querySelector('main:not([aria-hidden]) [data-week-card]'); return !!c && !!w && c.getBoundingClientRect().bottom <= w.getBoundingClientRect().top; }), h);
    check('Home: honest zero state (0 lessons, 0 words, 0 min; old data not counted)', h && h.zero && h.lessons === 0 && h.words === 0 && h.minutes === 0, h);
    check('Home: says "No lessons yet this week — start one today"', h && /No lessons yet this week — start one today/.test(h.text), h?.text);
    check('Home: no number tiles when everything is zero', await page.evaluate(() => !document.querySelector('main:not([aria-hidden]) [data-week-stat]')));
    check('no overflow at 360 px (Home, zero, week card)', !(await cardOverflow(page)).length, await cardOverflow(page));
    await go(page, '/learn');
    await pathReady(page);
    const p = await weekShown(page);
    check('/learn: the week card is at the top', !!p && await page.evaluate(() => document.querySelector('main:not([aria-hidden]) [data-learn-path]')?.firstElementChild?.hasAttribute('data-week-card')), p);
    check('/learn: zero state there too', p && p.zero && p.lessons === 0, p);
    check('/learn: no "Fix my mistakes" without misses', await page.evaluate(() => !document.querySelector('[data-act="fix-mistakes"]')));
    // the mistakes lesson opened by hand with nothing to fix: a calm empty screen
    await go(page, '/learn/review-mistakes');
    await waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) [data-lesson-stage]') && document.querySelector('main:not([aria-hidden]) [data-lesson-stage]').getAttribute('data-lesson-stage') !== 'loading', null, 15000);
    check('/learn/review-mistakes with no misses says "Nothing to fix right now"', (await stage(page)) === 'empty' && /Nothing to fix right now/.test(await page.evaluate(() => document.querySelector('main:not([aria-hidden])')?.innerText || '')), await stage(page));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Finish 2 lessons (one deliberate miss): the week numbers match a recount');
  let main;
  {
    const a = await signIn();
    const sessions = [{ id: 's-1', date: Date.now() - 3600000, seconds: 300, companionId: 'kai', topic: 'Talk', kind: 'chat', transcript: [], xp: 0 }];
    main = { a, ...(await phone(seedFor(a, { course: { v: 1, chosen: true, done: {}, talks: {}, misses: [] }, sessions }))) };
    const { page, errors } = main;
    await go(page, '/learn');
    await pathReady(page);
    TILES = await page.evaluate(async () => { const m = await import('/src/lib/course/en-u01-05.ts'); return Object.fromEntries(Object.values(m.EN_U01_05).flatMap((l) => l.phrases.map((p) => [p.id, p.tiles]))); });
    await page.click('main:not([aria-hidden]) [data-node="u01l1"]');
    await waitPath(page, '/learn/u01l1');
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 20000);
    const r1 = await play(page, tilesOf, ['hello']);
    check('lesson 1 (u01l1) finished with one miss', r1.end === 'done', r1);
    check('back on the path', await backToPath(page));
    await page.click('main:not([aria-hidden]) [data-node="u01l2"]');
    await waitPath(page, '/learn/u01l2');
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 20000);
    const r2 = await play(page, tilesOf);
    check('lesson 2 (u01l2) finished perfectly', r2.end === 'done', r2);
    check('back on the path again', await backToPath(page));
    const s = await store(page);
    const want = recount(s);
    const shown = await weekShown(page);
    check('recount: 2 lessons this week', want.lessons === 2, want);
    check('/learn week card = the recount (lessons, words, minutes)', shown && shown.lessons === want.lessons && shown.words === want.words && shown.minutes === want.minutes, { shown, want });
    check('the visible numbers are the same as the recount', shown && shown.tiles.lessons === want.lessons && shown.tiles.words === want.words && shown.tiles.minutes === want.minutes, shown?.tiles);
    check('words = the 6 new word cards; minutes include the 5 min talk', want.words === 6 && want.minutes >= 5, want);
    check('not the zero state any more', shown && !shown.zero && !/No lessons yet/.test(shown.text), shown);
    check('parent-readable sentence for screen readers', shown && shown.label === `This week. This week: ${want.lessons} lessons, ${want.words} new words, ${want.minutes} minutes of practice.`, shown?.label);
    await go(page, '/home');
    await homeReady(page);
    const hs = await weekShown(page);
    check('Home week card shows the same numbers', hs && hs.lessons === want.lessons && hs.words === want.words && hs.minutes === want.minutes, { hs, want });
    check('no overflow at 360 px (Home, with numbers, week card)', !(await cardOverflow(page)).length, await cardOverflow(page));
    check('no console errors', !errors.length, errors);
  }

  section('"Fix my mistakes": appears after the miss, has only the missed item, clears it, then hides');
  {
    const { page, errors } = main;
    await go(page, '/learn');
    await pathReady(page);
    const s0 = await store(page);
    check('the store holds exactly one miss (u01l1 / hello)', s0.course.misses.length === 1 && s0.course.misses[0].l === 'u01l1' && s0.course.misses[0].i === 'hello', s0.course.misses);
    const btn = await page.evaluate(() => { const b = document.querySelector('main:not([aria-hidden]) [data-act="fix-mistakes"]'); return b ? { misses: b.getAttribute('data-misses'), text: b.innerText, h: b.getBoundingClientRect().height } : null; });
    check('"Fix my mistakes" shows on the path (1 to practise)', btn && btn.misses === '1' && /Fix my mistakes/.test(btn.text) && /1 to practise again/.test(btn.text), btn);
    check('it is a big tap target (56 px or more)', btn && btn.h >= 56, btn);
    check('no overflow / small targets on the path', !(await overflow(page)).length && !(await smallTargets(page)).length, [await overflow(page), await smallTargets(page)]);
    const xpBefore = s0.xp;
    await page.click('main:not([aria-hidden]) [data-act="fix-mistakes"]');
    check('opens /learn/review-mistakes', await waitPath(page, '/learn/review-mistakes'));
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 20000);
    check('the header says "My mistakes"', await page.evaluate(() => /My mistakes/.test(document.querySelector('[data-review-pill]')?.textContent || '')));
    const r = await play(page, tilesOf);
    check('the mistakes lesson has only the missed item (pick + say hello, recap)', JSON.stringify(r.steps) === JSON.stringify(['pick:hello', 'say:hello', 'recap']), r.steps);
    check('its recap lists only "hello"', JSON.stringify(r.recap) === JSON.stringify(['hello']), r.recap);
    const done = await page.evaluate(() => { const d = document.querySelector('main:not([aria-hidden]) [data-review-fixed]'); return d ? { fixed: d.getAttribute('data-review-fixed'), total: d.getAttribute('data-review-total'), left: d.getAttribute('data-review-left'), text: d.innerText } : null; });
    check('finish screen: "You fixed 1 of 1!" and "All fixed"', done && done.fixed === '1' && done.total === '1' && done.left === '0' && /You fixed 1 of 1!/.test(done.text) && /All fixed/.test(done.text), done);
    const s1 = await store(page);
    // FEAT-022: a right answer no longer deletes the item: its FSRS card is scheduled for later (it leaves once well learned)
    check('the miss is scheduled for later (FSRS), nothing due now', s1.course.misses.length === 1 && s1.course.misses[0].c?.state === 2 && s1.course.misses[0].c.due > Date.now() + 86000000, s1.course.misses);
    check('no stars or lesson record for the mistakes lesson; old stars unchanged', !s1.course.done['review-mistakes'] && s1.course.done.u01l1.stars === 2, s1.course.done);
    check('no hearts, no XP taken or given', s1.xp === xpBefore, { before: xpBefore, after: s1.xp });
    check('no overflow at 360 px (mistakes finish)', !(await overflow(page)).length, await overflow(page));
    check('back on the path', await backToPath(page, false));
    check('"Fix my mistakes" is gone when there is nothing left', await page.evaluate(() => !document.querySelector('[data-act="fix-mistakes"]')));
    check('no console errors', !errors.length, errors);
    await main.ctx.close();
  }

  section('"Fix my mistakes" from 2 lessons: a wrong answer stays, a right one clears, an unknown item is dropped');
  {
    const a = await signIn();
    const now = Date.now();
    const course = { v: 1, chosen: true, done: { u01l1: doneAt(2), u01l2: doneAt(2) }, talks: {}, misses: [
      { l: 'u01l2', i: 'thank-you', at: now - 1000 }, { l: 'u01l1', i: 'p-hello-my-friend', at: now - 2000 }, { l: 'u01l1', i: 'no-such-item', at: now - 3000 },
    ] };
    const { ctx, page, errors } = await phone(seedFor(a, { course, settings: { ...SETTINGS, theme: 'dark' } }));
    await go(page, '/learn');
    await pathReady(page);
    check('dark theme on', await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark'));
    check('the button counts 3 noted misses', await page.evaluate(() => document.querySelector('main:not([aria-hidden]) [data-act="fix-mistakes"]')?.getAttribute('data-misses') === '3'));
    check('no overflow at 360 px (path, dark, with the button)', !(await overflow(page)).length, await overflow(page));
    await page.click('main:not([aria-hidden]) [data-act="fix-mistakes"]');
    await waitPath(page, '/learn/review-mistakes');
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 20000);
    check('no overflow at 360 px (mistakes lesson, dark)', !(await overflow(page)).length, await overflow(page));
    const r = await play(page, tilesOf, ['thank-you']);
    const items = new Set(r.steps.filter((x) => x !== 'recap').map((x) => x.split(':')[1]));
    check('only the two real missed items are practised (newest first)', [...items].join(',') === 'thank-you,p-hello-my-friend' && r.steps[0] === 'pick:thank-you' && r.steps.includes('build:p-hello-my-friend'), r.steps);
    check('the wrong picture came back once more (no hearts)', r.steps.filter((x) => x === 'pick:thank-you').length === 2, r.steps);
    check('recap: the missed word and phrase', JSON.stringify(r.recap) === JSON.stringify(['thank-you', 'p-hello-my-friend']), r.recap);
    const done = await page.evaluate(() => { const d = document.querySelector('main:not([aria-hidden]) [data-review-fixed]'); return d ? { fixed: d.getAttribute('data-review-fixed'), total: d.getAttribute('data-review-total'), left: d.getAttribute('data-review-left'), text: d.innerText } : null; });
    check('"You fixed 1 of 2!" and 1 still to practise', done && done.fixed === '1' && done.total === '2' && done.left === '1' && /You fixed 1 of 2!/.test(done.text) && /1 still to practise/.test(done.text), done);
    const s = await store(page);
    const dueNow = s.course.misses.filter((m) => !m.c || m.c.due <= Date.now() + 15 * 60000);
    check('store: thank-you is due again soon, the right phrase is scheduled later, the unknown item dropped (FEAT-022)', s.course.misses.length === 2 && dueNow.length === 1 && dueNow[0].i === 'thank-you' && s.course.misses.find((m) => m.i === 'p-hello-my-friend')?.c?.due > Date.now() + 86000000, s.course.misses);
    check('back on the path', await backToPath(page, false));
    check('the button now says 1 to practise', await page.evaluate(() => document.querySelector('main:not([aria-hidden]) [data-act="fix-mistakes"]')?.getAttribute('data-misses') === '1'));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('"Perfect run": replay to 3 stars gives the gold ring; a lower replay never lowers the stars');
  {
    const a = await signIn();
    const course = { v: 1, chosen: true, done: { u01l1: doneAt(2) }, talks: {}, misses: [] };
    const { ctx, page, errors } = await phone(seedFor(a, { course }));
    await go(page, '/learn');
    await pathReady(page);
    check('u01l1 done with 2 stars shows the small "play again" arrow', (await nodeState(page, 'u01l1')) === 'done' && await page.evaluate(() => !!document.querySelector('main:not([aria-hidden]) [data-node="u01l1"]')?.closest('.flex-col')?.querySelector('[data-replay="1"]') && /Play again for 3 stars/.test(document.querySelector('main:not([aria-hidden]) [data-node="u01l1"]')?.getAttribute('aria-label') || '')));
    await page.click('main:not([aria-hidden]) [data-node="u01l1"]');
    check('a done lesson opens again', await waitPath(page, '/learn/u01l1'));
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 20000);
    const r1 = await play(page, tilesOf);
    const st1 = await page.evaluate(() => Number(document.querySelector('main:not([aria-hidden]) [data-stars]')?.getAttribute('data-stars')));
    check('perfect replay: 3 stars, "Perfect run!"', r1.end === 'done' && st1 === 3 && /Perfect run!/.test(await page.evaluate(() => document.querySelector('main:not([aria-hidden])')?.innerText || '')), st1);
    check('back on the path', await backToPath(page));
    const ring = await page.evaluate(() => { const b = document.querySelector('main:not([aria-hidden]) [data-node="u01l1"]'); return { state: b?.getAttribute('data-state'), stars: b?.getAttribute('data-stars'), shadow: b ? getComputedStyle(b).boxShadow : '' }; });
    check('the gold ring shows (state "perfect", 3 stars)', ring.state === 'perfect' && ring.stars === '3' && /255, 184, 77/.test(ring.shadow), ring);
    check('no "play again" arrow on a perfect lesson', await page.evaluate(() => !document.querySelector('main:not([aria-hidden]) [data-node="u01l1"]')?.closest('.flex-col')?.querySelector('[data-replay]')));
    // a worse replay: 3 misses = 1 star this time
    await page.click('main:not([aria-hidden]) [data-node="u01l1"]');
    await waitPath(page, '/learn/u01l1');
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 20000);
    const r2 = await play(page, tilesOf, ['hello', 'good-morning', 'good-night']);
    const st2 = await page.evaluate(() => ({ stars: Number(document.querySelector('main:not([aria-hidden]) [data-stars]')?.getAttribute('data-stars')), best: document.querySelector('main:not([aria-hidden]) [data-best]')?.textContent || '' }));
    check('the lower run shows its own stars (1) and says the best is still 3', r2.end === 'done' && st2.stars === 1 && /Your best is still 3 of 3 stars/.test(st2.best), st2);
    const s = await store(page);
    check('store: u01l1 keeps 3 stars and perfect', s.course.done.u01l1.stars === 3 && s.course.done.u01l1.perfect === true, s.course.done.u01l1);
    check('back on the path', await backToPath(page));
    check('the gold ring stays', (await nodeState(page, 'u01l1')) === 'perfect');
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Hindi + dark: week card and "Fix my mistakes" in Hindi; one round takes at most 8 items');
  {
    const a = await signIn();
    const ids = SKEL.units.slice(0, 2).flatMap((u) => u.lessons.flatMap((l) => l.concepts.map((c) => ({ l: l.id, i: c.id }))));
    const misses = ids.slice(0, 10).map((m, k) => ({ ...m, at: Date.now() - k * 1000 }));
    const course = { v: 1, chosen: true, done: { u01l1: doneAt(3, true), u01l2: doneAt(1) }, talks: {}, misses };
    const vocab = [{ id: 'w-1', word: 'hello', meaning: '', example: '', lang: 'en', box: 0, due: Date.now(), added: Date.now() - 3600000 }];
    const { ctx, page, errors } = await phone(seedFor(a, { explainLang: 'hi', course, vocab, settings: { ...SETTINGS, theme: 'dark' } }));
    await go(page, '/learn');
    await pathReady(page);
    const w = await weekShown(page);
    const want = recount(await store(page));
    check('week card in Hindi ("इस हफ़्ते", "पाठ", "नए शब्द")', w && /इस हफ़्ते/.test(w.text) && /पाठ/.test(w.text) && /नया शब्द|नए शब्द/.test(w.text), w?.text);
    check('Hindi card numbers = the recount (2 lessons, 1 word, 4 min)', w && w.lessons === want.lessons && w.words === want.words && w.minutes === want.minutes && want.lessons === 2 && want.words === 1 && want.minutes === 4, { w, want });
    const b = await page.evaluate(() => { const x = document.querySelector('main:not([aria-hidden]) [data-act="fix-mistakes"]'); return x ? { n: x.getAttribute('data-misses'), text: x.innerText } : null; });
    check('"मेरी गलतियाँ ठीक करें" with 8 to practise (10 noted, 8 per round)', b && b.n === '8' && /मेरी गलतियाँ ठीक करें/.test(b.text) && /8 का फिर से अभ्यास/.test(b.text), b);
    check('no overflow at 360 px (path, Hindi, dark)', !(await overflow(page)).length, await overflow(page));
    check('tap targets 44 px or more (Hindi, dark)', !(await smallTargets(page)).length, await smallTargets(page));
    await page.click('main:not([aria-hidden]) [data-act="fix-mistakes"]');
    await waitPath(page, '/learn/review-mistakes');
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 20000);
    check('mistakes lesson header in Hindi', await page.evaluate(() => /मेरी गलतियाँ/.test(document.querySelector('[data-review-pill]')?.textContent || '')));
    const r = await play(page, tilesOf);
    const picks = r.steps.filter((x) => x.startsWith('pick:')).map((x) => x.slice(5));
    check('one round = the 8 newest misses, nothing else', JSON.stringify(picks) === JSON.stringify(misses.slice(0, 8).map((m) => m.i)), picks);
    const s = await store(page);
    const waiting = s.course.misses.filter((m) => !m.c || m.c.due <= Date.now());
    check('the 8 are scheduled for later (FEAT-022), the 2 older ones are still due', s.course.misses.length === 10 && waiting.length === 2 && waiting.every((m) => misses.slice(8).some((x) => x.i === m.i)), s.course.misses);
    check('finish screen in Hindi', /आपने 8 में से 8 ठीक कीं!/.test(await page.evaluate(() => document.querySelector('main:not([aria-hidden])')?.innerText || '')));
    check('no overflow at 360 px (mistakes finish, Hindi)', !(await overflow(page)).length, await overflow(page));
    await go(page, '/home');
    await homeReady(page);
    const hw = await weekShown(page);
    check('Home week card in Hindi with the same numbers', hw && /इस हफ़्ते/.test(hw.text) && hw.lessons === want.lessons && hw.words === want.words, hw);
    check('no overflow at 360 px (Home, Hindi, dark, week card)', !(await cardOverflow(page)).length, await cardOverflow(page));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Hindi zero state (light)');
  {
    const a = await signIn();
    const { ctx, page, errors } = await phone(seedFor(a, { explainLang: 'hi', course: { v: 1, chosen: true, done: {}, talks: {}, misses: [] } }));
    await go(page, '/home');
    await homeReady(page);
    const h = await weekShown(page);
    check('"इस हफ़्ते अभी कोई पाठ नहीं — आज एक शुरू करें"', h && h.zero && /इस हफ़्ते अभी कोई पाठ नहीं — आज एक शुरू करें/.test(h.text), h?.text);
    check('no overflow at 360 px (Home zero, Hindi, week card)', !(await cardOverflow(page)).length, await cardOverflow(page));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }
}

main().catch((e) => { failed++; console.log('CRASH', e?.stack || e); }).finally(async () => {
  try { await browser?.close(); } catch { /* closed */ }
  try { web?.kill(); } catch { /* gone */ }
  try { api?.kill(); } catch { /* gone */ }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* left */ }
  await sleep(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
