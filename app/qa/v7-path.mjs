// FEAT-021 M6: the "Start from zero" path, its entry points and routes, in the real app (headless Edge, 360 px).
// Run: node qa/v7-path.mjs
// Starts its own API on port 8882 (fresh temp DATA_DIR, BOLO_TEST_LLM=stub, QUIZ_MIN_MS_PER_Q=0) and the Vite dev
// server on 8883 (live reload off, its own dependency cache in the temp folder). At the end Vite is started again on
// 8883 with VITE_BEGINNER_PATH=0 to check that the switch hides everything.
// The phone has no microphone (getUserMedia removed), so a lesson is finished by tapping only.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8882, WEB_PORT = 8883;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v7path-'));

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- servers
let api = null, web = null, cfgFile = '';
async function startApi() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  api = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, NODE_ENV: '', BOLO_TEST_LLM: 'stub', QUIZ_MIN_MS_PER_Q: '0', COURSE_AI: '', AGE_GATE: '0', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' });
}
async function startWeb(flag) {
  cfgFile = path.join(APP, 'node_modules', '.bolo-v7path-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, cacheDir: ${JSON.stringify(path.join(tmp, 'vite-cache'))}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  web = spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, env: { ...process.env, VITE_BEGINNER_PATH: flag }, stdio: 'ignore' });
}
async function waitUp() {
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
async function stopWeb() {
  if (!web) return;
  const k = web; web = null;
  await new Promise((done) => { k.once('exit', done); try { k.kill(); } catch { done(); } setTimeout(done, 5000); });
  for (let i = 0; i < 40; i++) { try { await fetch(WEB); } catch { return; } await sleep(250); }
}

const json = (r) => r.json();
let nextMobile = 9000000101;        // test numbers only; the stub server never sends an SMS (no SMS key)
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}

// ---------------------------------------------------------------- phone
let browser;
/** A fresh phone at 360 px (reduced motion unless `motion`). */
async function phone(seed, { motion = false } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const errors = [];
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: motion ? 'no-preference' : 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    // text to speech: an empty answer, so the device voice is tried (nothing to hear in a headless browser)
    if (u.pathname === '/api/tts') { req.respond({ status: 200, contentType: 'text/html', body: '' }).catch(() => {}); return; }
    req.continue().catch(() => {});
  });
  // a signed-in test user has no recorded consent, so the consent sheet opens over the screen: answer "later", as a person would
  await page.evaluateOnNewDocument(() => { setInterval(() => { document.querySelector('[data-testid="consent-sheet-later"]')?.click(); }, 150); });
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
const doneAt = (stars, perfect = false) => ({ stars, perfect, at: Date.now() - 60000, secs: 120 });
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state || {});
const where = (page) => page.evaluate(() => location.pathname);
async function waitFor(page, fn, arg, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await page.evaluate(fn, arg)) return true; } catch { /* navigating */ } await sleep(150); }
  return false;
}
const waitPath = (page, p, ms = 15000) => waitFor(page, (p) => location.pathname === p, p, ms);
const go = async (page, p) => { await page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' }); };
const nodeState = (page, id) => page.evaluate((id) => document.querySelector(`[data-node="${id}"]`)?.getAttribute('data-state') || '', id);
const navCount = (page) => page.evaluate(() => document.querySelectorAll('nav[aria-label="Main"]').length);
/** Elements wider than the 360 px screen (decorations marked aria-hidden are left out). */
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
/** Visible tap targets in the current screen smaller than 44 px. */
const smallTargets = (page, sel = 'main:not([aria-hidden]) button') => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => {
  const r = b.getBoundingClientRect(); return r.width && r.height && (r.height < 44 || r.width < 44);
}).map((b) => `${(b.getAttribute('aria-label') || b.textContent || '').slice(0, 24)} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`), sel);
const visibleText = (page) => page.evaluate(() => document.querySelector('main:not([aria-hidden])')?.innerText || '');
const pathReady = (page) => waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) [data-learn-path] [data-node="u01l1"]'), null, 20000);

/** Plays the open lesson to the end by tapping (no mic). `wrongFirst` = item ids answered wrong once on purpose. */
async function play(page, tilesOf, wrongFirst = []) {
  const wrongDone = new Set();
  const stage = () => page.evaluate(() => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage') || '');
  for (let n = 0; n < 80; n++) {
    if ((await stage()) !== 'playing') break;
    const s = await page.evaluate(() => { const el = document.querySelector('[data-step]'); return el ? { kind: el.getAttribute('data-step'), item: el.getAttribute('data-item') } : null; });
    if (!s) { await sleep(150); continue; }
    if (s.kind === 'pick') {
      const wrong = wrongFirst.includes(s.item) && !wrongDone.has(s.item);
      const target = wrong ? await page.evaluate((id) => [...document.querySelectorAll('[data-choice]')].find((b) => b.getAttribute('data-choice') !== id)?.getAttribute('data-choice'), s.item) : s.item;
      if (wrong) wrongDone.add(s.item);
      await page.click(`[data-choice="${target}"]`);
      await page.waitForSelector('[data-step] [data-act="continue"]');
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'build') {
      for (const t of tilesOf(s.item)) { await page.evaluate((t) => [...document.querySelectorAll('[data-tile]')].find((b) => b.getAttribute('data-tile') === t && !b.disabled)?.click(), t); await sleep(60); }
      await page.click('[data-act="check"]');
      await page.waitForSelector('[data-step] [data-act="continue"]');
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'say') {
      if (!(await page.$('[data-step] [data-act="continue"]'))) { await sleep(200); continue; }
      await page.click('[data-step] [data-act="continue"]');
    } else if (s.kind === 'recap') {
      await page.click('[data-act="finish"]');
    }
    await sleep(140);
  }
  return stage();
}

async function main() {
  await startApi();
  await startWeb('');
  await waitUp();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--autoplay-policy=no-user-gesture-required'] });

  section('New learner in setup: level check -> "I\'m completely new"');
  {
    const a = await signIn();
    const { ctx, page, errors } = await phone(seedFor(a, { onboarded: false, onboardAt: '/assessment', name: '', username: '' }));
    await go(page, '/assessment');
    const btn = await waitFor(page, () => !!document.querySelector('[data-act="beginner"]'), null, 20000);
    check('the level check offers "I\'m completely new"', btn && /I’m completely new/.test(await page.evaluate(() => document.querySelector('[data-act="beginner"]')?.textContent || '')));
    const h = await page.evaluate(() => document.querySelector('[data-act="beginner"]')?.getBoundingClientRect().height || 0);
    check('the "I\'m new" button is 56 px or taller', h >= 56, h);
    check('no overflow at 360 px (level check, light)', !(await overflow(page)).length, await overflow(page));
    await page.click('[data-act="beginner"]');
    await waitFor(page, () => location.pathname !== '/assessment', null, 8000);
    const s = await store(page);
    check('chooseBeginner saved (course.chosen = true)', s.course?.chosen === true, s.course);
    check('no level was stored (dna stays empty)', !s.dna, s.dna);
    check('during setup it goes on to the next setup step (/account)', (await where(page)) === '/account', await where(page));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('Learner after setup: "I\'m completely new" -> the path; first lesson is current');
  let mainPhone;
  {
    const a = await signIn();
    mainPhone = { a, ...(await phone(seedFor(a), { motion: true })) };
    const { page, errors } = mainPhone;
    await go(page, '/assessment');
    await waitFor(page, () => !!document.querySelector('[data-act="beginner"]'), null, 20000);
    await page.click('[data-act="beginner"]');
    check('goes straight to /learn', await waitPath(page, '/learn'), await where(page));
    check('the path shows', await pathReady(page));
    const counts = await page.evaluate(() => ({ units: document.querySelectorAll('[data-unit]').length, nodes: document.querySelectorAll('[data-node]').length, talks: document.querySelectorAll('[data-talk]').length }));
    check('10 units, 40 lessons, 10 talks with Kai', counts.units === 10 && counts.nodes === 40 && counts.talks === 10, counts);
    check('u01l1 is current', (await nodeState(page, 'u01l1')) === 'current', await nodeState(page, 'u01l1'));
    check('u01l2 and u02l1 are locked', (await nodeState(page, 'u01l2')) === 'locked' && (await nodeState(page, 'u02l1')) === 'locked');
    check('the u01 talk is locked', await page.evaluate(() => document.querySelector('[data-talk="u01"]')?.getAttribute('data-state') === 'locked'));
    check('Kai\'s orb sits on the current lesson', await page.evaluate(() => { const k = document.querySelector('[data-kai-orb]'); return !!k && !!k.parentElement?.querySelector('[data-node="u01l1"]') && document.querySelectorAll('[data-kai-orb]').length === 1; }));
    check('the current lesson pulses (motion allowed)', await page.evaluate(() => !!document.querySelector('[data-pulse]')));
    check('unit 1 goal (can-do line) is shown', /I can say hello, thank you and goodbye/.test(await visibleText(page)));
    check('the header shows XP and the daily-goal ring', await page.evaluate(() => !!document.querySelector('main:not([aria-hidden]) header [aria-label$="XP"]') && !!document.querySelector('main:not([aria-hidden]) [role=img][aria-label^="progress"]')));
    check('the bottom nav stays on the path', (await navCount(page)) === 1);
    // Kai says the goal (an empty speech answer: the device voice is tried; nothing may break)
    await page.click('[data-kai-orb]'); await sleep(600);
    check('tapping Kai\'s orb works without errors', !errors.length, errors);
    // a locked lesson does not open
    await page.click('[data-node="u01l2"]');
    const toast = await waitFor(page, () => /Finish the lesson before this one/.test(document.querySelector('[data-path-toast]')?.textContent || ''), null, 3000);
    await sleep(400);
    check('a locked lesson does not open', (await where(page)) === '/learn', await where(page));
    check('...and says why in a short line', toast);
    await page.click('[data-talk="u01"]');
    check('a locked talk says "finish the 4 lessons"', await waitFor(page, () => /Finish the 4 lessons/.test(document.querySelector('[data-path-toast]')?.textContent || ''), null, 3000));
    check('...and does not open', (await where(page)) === '/learn');
    check('no overflow at 360 px (path, light)', !(await overflow(page)).length, await overflow(page));
    check('every tap target on the path is 44 px or more', !(await smallTargets(page)).length, await smallTargets(page));
  }

  section('Finish u01l1 by tapping -> back on the path with stars; next lesson is current');
  {
    const { a, page, errors } = mainPhone;
    await page.click('[data-node="u01l1"]');
    check('the current lesson opens /learn/u01l1', await waitPath(page, '/learn/u01l1'));
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', null, 20000);
    check('a lesson has no bottom nav', await waitFor(page, () => !document.querySelector('nav[aria-label="Main"]'), null, 3000));
    const tiles = await page.evaluate(async () => { const m = await import('/src/lib/course/en-u01-05.ts'); return Object.fromEntries(m.EN_U01_05.u01l1.phrases.map((p) => [p.id, p.tiles])); });
    const end = await play(page, (id) => tiles[id] || [], ['hello']);
    check('lesson finished by tapping', end === 'done', end);
    const cel = await waitFor(page, () => !!document.querySelector('[role=dialog][data-kind="lesson"]'), null, 15000);
    check('the celebration is the new "lesson" kind', cel);
    check('it shows the stars (2 of 3) and the praise', await page.evaluate(() => { const d = document.querySelector('[role=dialog][data-kind="lesson"]'); return d?.querySelector('[data-celebration-stars]')?.getAttribute('data-celebration-stars') === '2' && /Lesson done!/.test(d.textContent || ''); }));
    await page.evaluate(() => [...document.querySelectorAll('[role=dialog][data-kind] button')].find((b) => /Continue/.test(b.textContent || ''))?.click());
    await waitFor(page, () => !document.querySelector('[role=dialog][data-kind]'), null, 5000);
    await page.click('[data-act="done"]');
    check('Continue goes back to /learn', await waitPath(page, '/learn'));
    await pathReady(page);
    await waitFor(page, () => document.querySelector('main:not([aria-hidden]) [data-node="u01l1"]')?.getAttribute('data-state') === 'done', null, 5000);
    const n1 = await page.evaluate(() => { const b = document.querySelector('main:not([aria-hidden]) [data-node="u01l1"]'); return { state: b?.getAttribute('data-state'), stars: b?.getAttribute('data-stars'), row: b?.closest('.flex-col')?.querySelector('[role=img][aria-label="2 of 3 stars"]') ? 1 : 0 }; });
    check('u01l1 is done with 2 stars shown under it', n1.state === 'done' && n1.stars === '2' && n1.row === 1, n1);
    check('u01l2 is now current', (await nodeState(page, 'u01l2')) === 'current', await nodeState(page, 'u01l2'));
    check('the header counts the stars (2)', await page.evaluate(() => document.querySelector('main:not([aria-hidden]) [data-total-stars]')?.getAttribute('data-total-stars') === '2'));
    await sleep(800);
    const xp = await page.evaluate(() => document.querySelector('main:not([aria-hidden]) header [aria-label$="XP"]')?.getAttribute('aria-label'));
    const sx = (await store(page)).xp;
    check('the header XP is the store XP, and the lesson earned some', xp === `${sx} XP` && sx >= 12, { xp, store: sx });
    check('the bottom nav is back on the path', (await navCount(page)) === 1);
    check('no console errors (lesson + path)', !errors.length, errors);
  }

  section('Home: "Continue your course" card, and tab switching keeps one bottom nav');
  {
    const { page, errors } = mainPhone;
    await page.evaluate(() => [...document.querySelectorAll('nav[aria-label="Main"] button')].find((b) => /Home/.test(b.textContent || ''))?.click());
    check('Home opens from the nav', await waitPath(page, '/home'));
    check('the course card shows', await waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) [data-course-card]'), null, 8000));
    const card = await page.evaluate(() => document.querySelector('main:not([aria-hidden]) [data-course-card]')?.innerText || '');
    check('card: current unit, lesson and stars so far', /Unit 1/i.test(card) && /Continue your course/.test(card) && /Lesson 2 of 4 · Thank you/.test(card) && /2 stars so far/.test(card), card);
    // the nav element must be the very same node across tab switches (no remount, no flicker)
    await page.evaluate(() => { window.__nav = document.querySelector('nav[aria-label="Main"]'); });
    const sameNav = () => page.evaluate(() => document.querySelectorAll('nav[aria-label="Main"]').length === 1 && document.querySelector('nav[aria-label="Main"]') === window.__nav);
    let navOk = true;
    for (const tab of ['Explore', 'Games', 'Profile', 'Home']) {
      await page.evaluate((tab) => [...document.querySelectorAll('nav[aria-label="Main"] button')].find((b) => b.textContent?.trim() === tab)?.click(), tab);
      await sleep(120);
      if (!(await sameNav())) navOk = false;
      await sleep(250);
      if (!(await sameNav())) navOk = false;
    }
    check('switching tabs keeps the same bottom nav element (no flicker)', navOk);
    await waitPath(page, '/home');
    await waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) [data-course-card]'), null, 8000);
    await page.click('main:not([aria-hidden]) [data-course-card]');
    check('the card opens /learn', await waitPath(page, '/learn'));
    await sleep(150);
    check('Home -> path keeps the same bottom nav element', await sameNav());
    await pathReady(page);
    check('no console errors', !errors.length, errors);
    await mainPhone.ctx.close();
  }

  section('Seeded progress: perfect ring, unit done -> talk opens; reduced motion; dark');
  {
    const a = await signIn();
    const course = { v: 1, chosen: true, done: { u01l1: doneAt(3, true), u01l2: doneAt(1), u01l3: doneAt(2), u01l4: doneAt(3) }, talks: {}, misses: [] };
    const { ctx, page, errors } = await phone(seedFor(a, { course, settings: { ...SETTINGS, theme: 'dark' } }));
    await go(page, '/learn');
    await pathReady(page);
    check('dark theme on', await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark'));
    check('a perfect run shows the gold ring (state "perfect", 3 stars)', (await nodeState(page, 'u01l1')) === 'perfect' && await page.evaluate(() => document.querySelector('[data-node="u01l1"]')?.getAttribute('data-stars') === '3' && /255, 184, 77|#FFB84D/i.test(getComputedStyle(document.querySelector('[data-node="u01l1"]')).boxShadow)));
    check('other done lessons keep their stars (1 and 2)', await page.evaluate(() => document.querySelector('[data-node="u01l2"]')?.getAttribute('data-stars') === '1' && document.querySelector('[data-node="u01l3"]')?.getAttribute('data-stars') === '2'));
    check('u02l1 is current after unit 1', (await nodeState(page, 'u02l1')) === 'current');
    check('Kai moved to unit 2', await page.evaluate(() => !!document.querySelector('[data-unit="u02"] [data-kai-orb]')));
    check('reduced motion: no pulsing ring', await page.evaluate(() => !document.querySelector('[data-pulse]')));
    check('the u01 talk with Kai is open', await page.evaluate(() => document.querySelector('[data-talk="u01"]')?.getAttribute('data-state') === 'open'));
    check('no overflow at 360 px (path, dark)', !(await overflow(page)).length, await overflow(page));
    check('tap targets 44 px or more (dark)', !(await smallTargets(page)).length, await smallTargets(page));
    // a done lesson opens again (replay)
    await page.click('main:not([aria-hidden]) [data-node="u01l2"]');
    check('a done lesson opens again', await waitPath(page, '/learn/u01l2'));
    await page.goBack(); await waitPath(page, '/learn'); await pathReady(page); await sleep(500);
    await page.click('main:not([aria-hidden]) [data-talk="u01"]');
    check('the talk opens /learn/talk/u01', await waitPath(page, '/learn/talk/u01'));
    await sleep(1200);
    check('the unit talk has no bottom nav', (await navCount(page)) === 0);
    check('the unit talk screen renders (no crash screen)', !/Something went wrong/i.test(await page.evaluate(() => document.body.innerText)));
    check('no page errors', !errors.filter((e) => e.startsWith('pageerror')).length, errors);
    await ctx.close();
  }

  section('Hindi: level check button, path and Home card in Hindi (light)');
  {
    const a = await signIn();
    const course = { v: 1, chosen: true, done: { u01l1: doneAt(3) }, talks: {}, misses: [] };
    const { ctx, page, errors } = await phone(seedFor(a, { explainLang: 'hi', course }));
    await go(page, '/learn');
    await pathReady(page);
    const t = await visibleText(page);
    check('path in Hindi (title, unit, goal)', /शून्य से शुरू/.test(t) && /यूनिट 1/.test(t) && /लक्ष्य/.test(t), t.slice(0, 300));
    check('node labels in Hindi', await page.evaluate(() => /पाठ 2/.test(document.querySelector('[data-node="u01l2"]')?.getAttribute('aria-label') || '')));
    await page.click('[data-node="u01l3"]');
    check('locked line in Hindi', await waitFor(page, () => /पहले इससे पहले वाला पाठ पूरा करें/.test(document.querySelector('[data-path-toast]')?.textContent || ''), null, 3000));
    check('no overflow at 360 px (path, Hindi)', !(await overflow(page)).length, await overflow(page));
    await go(page, '/home');
    await waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) [data-course-card]'), null, 15000);
    const card = await page.evaluate(() => document.querySelector('main:not([aria-hidden]) [data-course-card]')?.innerText || '');
    check('Home card in Hindi', /अपना कोर्स जारी रखें/.test(card) && /यूनिट 1/i.test(card) && /अब तक 3 सितारे/.test(card), card);
    const cw = await page.evaluate(() => { const r = document.querySelector('main:not([aria-hidden]) [data-course-card]').getBoundingClientRect(); return { l: r.left, r: r.right, h: r.height }; });
    check('Home card fits 360 px and is a big target', cw.l >= 0 && cw.r <= 360 && cw.h >= 56, cw);
    await go(page, '/assessment');
    await waitFor(page, () => !!document.querySelector('[data-act="beginner"]'), null, 15000);
    check('"मैं बिल्कुल नया हूँ" on the level check', /मैं बिल्कुल नया हूँ/.test(await page.evaluate(() => document.querySelector('[data-act="beginner"]')?.textContent || '')));
    check('no overflow at 360 px (level check, Hindi)', !(await overflow(page)).length, await overflow(page));
    check('no console errors', !errors.length, errors);
    await ctx.close();
  }

  section('A learner who never chose the path: no Home card');
  {
    const a = await signIn();
    const { ctx, page } = await phone(seedFor(a));
    await go(page, '/home');
    await waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) h1'), null, 15000);
    await sleep(500);
    check('no course card without the choice or progress', await page.evaluate(() => !document.querySelector('[data-course-card]')));
    await ctx.close();
  }

  section('Switch off (VITE_BEGINNER_PATH=0): everything hidden');
  {
    await browser.close(); browser = null;
    await stopWeb();
    await startWeb('0');
    await waitUp();
    browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge2-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
    const a = await signIn();
    const course = { v: 1, chosen: true, done: { u01l1: doneAt(2) }, talks: {}, misses: [] };
    const { ctx, page, errors } = await phone(seedFor(a, { course }));
    await go(page, '/assessment');
    await waitFor(page, () => /Start level check/.test(document.body.innerText), null, 20000);
    check('no "I\'m completely new" button', await page.evaluate(() => !document.querySelector('[data-act="beginner"]') && !/completely new/.test(document.body.innerText)));
    await go(page, '/home');
    await waitFor(page, () => !!document.querySelector('main:not([aria-hidden]) h1'), null, 15000);
    await sleep(500);
    check('no Home course card (even with progress)', await page.evaluate(() => !document.querySelector('[data-course-card]')));
    for (const p of ['/learn', '/learn/u01l1', '/learn/talk/u01']) {
      await go(page, p);
      await waitFor(page, (p) => location.pathname !== p, p, 8000);
      await sleep(300);
      const now = await where(page);
      check(`${p} is not a route (sent away to ${now})`, now !== p && await page.evaluate(() => !document.querySelector('[data-learn-path], [data-lesson-stage]')), now);
    }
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
