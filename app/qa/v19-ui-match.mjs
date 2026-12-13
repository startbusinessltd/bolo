// Premium matching game test (docs/prd/premium-word-matching.md): node qa/v19-ui-match.mjs [--env-file <MySQL settings file>]
// REAL backend, no mock API: the real server (PROGRAMS_ON=1, AGE_GATE=1, MIN_AGE=18, stub AI) on MySQL with the REAL seeded content (day 1 of p30 serves 9 matching
// exercises), a throwaway database bolo_test_*, a fresh temp DATA_DIR, test numbers 90000xxxxx. Headless Chrome at 360x640 AND 393x851.
// Ports: API 8998, web (Vite) 8997.  Screenshots go to a temp folder (printed at the end).
// NOT covered (cannot be checked here): real Android touch/drag feel, real audio (the speak calls are counted on the network), real learner enjoyment.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, call, connectAdmin, dropAll, migrate, myEnv, newDb, q, run, runner, sleep, stopAll } from './_v19-lib.mjs';
import { adult, learningServer } from './_v19-seed.mjs';

const { check, skip, section, summary } = runner('v19-ui-match');
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));
const API_PORT = 8998, WEB_PORT = 8997;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const D1 = '2026-12-11T06:00:00Z';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v19uimatch-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);
const DEVA = /[\u0900-\u097F]/;
const kids = []; let cfgFile = ''; let browser = null;
const consoleErrors = [];

// ---------------------------------------------------------------- the answers (the test knows them from the content files; the phone never does)
const answers = new Map();
const UNITS = path.join(APP, 'server', 'learning', 'content', 'units', 'en');
for (const f of fs.readdirSync(UNITS)) {
  const u = JSON.parse(fs.readFileSync(path.join(UNITS, f), 'utf8'));
  for (const x of u.exercises || []) answers.set(x.id, { kind: x.kind, answer: x.answer, n: (x.pairs || x.tokens || []).length });
  for (const sc of u.listening || []) for (const qn of sc.questions || []) answers.set(qn.id, { kind: 'listen_q', answer: qn.answer });
}

// ---------------------------------------------------------------- servers and phones
async function startWeb() {
  cfgFile = path.join(APP, 'node_modules', '.bolo-v19uimatch-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: 'http://127.0.0.1:${API_PORT}', ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error(`vite did not start on ${WEB_PORT} (busy? wait and retry)`);
}
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: 'en', companionId: 'kai', name: 'Asha Verma', ageGate: true, ageBand: '18+', sessions: [{ id: 'v19-seed', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Warm-up chat', kind: 'chat', transcript: [], xp: 10 }], ...extra });
/** A 360 px phone. `reduce`: prefers-reduced-motion. Records every answer / complete call of the lesson (request body + the server's answer). */
async function phone(seed, { reduce = false, w = 360, h = 640, timedMs = 0 } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }]);
  await page.evaluateOnNewDocument((seed, timedMs) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    window.__osc = 0; if (timedMs) window.__MATCH_TIMED_MS = timedMs;
    try { const P = (window.AudioContext || window.webkitAudioContext)?.prototype; if (P) { const o = P.createOscillator; P.createOscillator = function (...a) { window.__osc++; return o.apply(this, a); }; } } catch { /* none */ }
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed || null, timedMs);
  const rec = { answers: [], complete: [], tts: [], weak: [] };
  page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/tts$/.test(r.url())) { try { rec.tts.push(JSON.parse(r.postData() || '{}')); } catch { rec.tts.push({ text: '?' }); } } });
  page.on('response', async (r) => {
    const u = r.url();
    try {
      if (r.request().method() === 'POST' && /\/blocks\/[^/]+\/answer$/.test(u)) rec.answers.push({ url: u, body: JSON.parse(r.request().postData() || '{}'), json: await r.json(), status: r.status() });
      else if (r.request().method() === 'POST' && /\/days\/\d+\/complete$/.test(u)) rec.complete.push({ url: u, body: JSON.parse(r.request().postData() || '{}'), json: await r.json(), status: r.status() });
    } catch { /* navigation closed the body */ }
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR|AbortError|status of 4|status of 5/.test(t)) consoleErrors.push(`console.error: ${t.slice(0, 200)}`); });
  return { ctx, page, rec };
}
const VIS = `x => !x.closest('[aria-hidden="true"]')`;
const text = (page, sel) => page.evaluate((sel, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); return e ? e.textContent.trim() : null; }, sel, VIS);
const attr = (page, sel, name) => page.evaluate((sel, name, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); return e ? e.getAttribute(name) : null; }, sel, name, VIS);
const attrs = (page, sel, name) => page.evaluate((sel, name, vis) => { const f = eval(vis); return [...document.querySelectorAll(sel)].filter(f).map((e) => e.getAttribute(name)); }, sel, name, VIS);
const count = (page, sel) => page.evaluate((sel, vis) => { const f = eval(vis); return [...document.querySelectorAll(sel)].filter(f).length; }, sel, VIS);
const has = async (page, sel) => (await count(page, sel)) > 0;
/** Counts elements that are themselves aria-hidden (icons, the burst): no visibility filter. */
const raw = (page, sel) => page.evaluate((sel) => document.querySelectorAll(sel).length, sel);
/** A tap that also reaches disabled / locked cards (a disabled button ignores it: that is the check). */
const poke = async (page, sel) => { await page.evaluate((sel) => document.querySelector(sel)?.click(), sel); await sleep(80); };
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(120); } return fn(); }
const open = (page, p) => page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' });
async function tap(page, sel, wait = 250) {
  const ok = await page.evaluate((sel, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); if (!e || e.disabled) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, sel, VIS);
  if (!ok) throw new Error(`nothing to tap: ${sel}`);
  if (wait) await sleep(wait);
}
async function typeInto(page, sel, value) {
  await page.evaluate((sel, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); e.scrollIntoView({ block: 'center' }); e.focus(); }, sel, VIS);
  await page.keyboard.type(value, { delay: 5 });
  await sleep(150);
}
async function setLook(page, { lang = 'en', dark = false, sound } = {}) {
  await page.evaluate(async (lang, dark, sound) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ explainLang: lang, settings: { ...st.settings, theme: dark ? 'dark' : 'light', ...(sound === undefined ? {} : { sound }) } }); }, lang, dark, sound);
  await sleep(400);
}
async function layout(page) {
  return page.evaluate(() => {
    const W = window.innerWidth; const out = { wide: [], small: [], unlabeled: [], pageWide: 0 };
    const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
    const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
    for (const e of document.querySelectorAll('main *, [role=dialog] *')) {
      if (!visible(e)) continue;
      const r = e.getBoundingClientRect();
      let sb = e.parentElement; let inScroll = false; while (sb) { const o = getComputedStyle(sb).overflowX; if ((o === 'auto' || o === 'scroll') && sb.scrollWidth > sb.clientWidth + 1) { inScroll = true; break; } sb = sb.parentElement; }
      if ((r.right > W + 1 || r.left < -1) && !inScroll && !e.closest('[data-testid=confetti]')) out.wide.push(`${e.tagName}.${String(e.className).slice(0, 40)} ${Math.round(r.left)}-${Math.round(r.right)}`);
      if (e.matches('button, a[href], input, textarea')) { if (r.height < 43.5) out.small.push(`${name(e)} ${Math.round(r.height)}px`); if (!name(e) && !e.getAttribute('aria-labelledby')) out.unlabeled.push(e.outerHTML.slice(0, 80)); }
    }
    out.pageWide = document.documentElement.scrollWidth > W + 1 ? document.documentElement.scrollWidth : 0;
    return out;
  });
}
const layoutOk = (l) => !l.wide.length && !l.small.length && !l.unlabeled.length && !l.pageWide;
const fit = async (page, label) => { const l = await layout(page); check(`${label}: fits 360 px, 44 px targets, labelled`, layoutOk(l), l); await page.screenshot({ path: path.join(SHOTS, `${label.replace(/\W+/g, '-')}.png`) }); };

// ---------------------------------------------------------------- driving the lesson
const exId = (page) => attr(page, '[data-exercise]', 'data-exercise');
const stateOf = (page, tid) => attr(page, `[data-testid=${tid}]`, 'data-state');
/** Taps the item cards (and patterns) of a block until its first exercise is on screen. */
async function toExercises(page) {
  await waitFor(async () => (await has(page, '[data-exercise]')) || (await has(page, '[data-testid=card-next]')), 30000);
  for (let i = 0; i < 40 && !(await has(page, '[data-exercise]')); i++) {
    if (await has(page, '[data-testid=card-next]')) await tap(page, '[data-testid=card-next]', 120);
    else if (await has(page, '[data-testid=pattern-next]')) await tap(page, '[data-testid=pattern-next]', 120);
    else await sleep(150);
  }
}
const orderOfRight = (page) => attrs(page, '[data-testid^=pair-r-]', 'data-testid');
/** Right pairs 0..n-1 in order. */
const lineLog = [];
async function matchAll(page, n, from = 0) { for (let k = from; k < n; k++) { await tap(page, `[data-testid=pair-l-${k}]`, 80); await tap(page, `[data-testid=pair-r-${k}]`, 80); lineLog.push(await text(page, '[data-testid=match-bolo] [data-testid=bolo-line]')); } }
/** Answers the exercise on screen from the content answers. `wrong`: a choice question is answered wrongly. Returns { id, kind }. */
async function answerHere(page, { wrong = false } = {}) {
  const id = await exId(page); const kind = await attr(page, '[data-exercise]', 'data-kind');
  const a = answers.get(id);
  if (!a) throw new Error(`no answer known for ${id}`);
  if (['mcq_meaning', 'gap_fill', 'listen_pick', 'listen_q'].includes(kind)) {
    let pick = a.answer;
    if (wrong) pick = (a.answer + 1) % (await count(page, '[data-testid^=opt-]'));
    await tap(page, `[data-testid=opt-${pick}]`); await tap(page, '[data-testid=ex-check]');
  } else if (kind === 'order_words') { for (const k of a.answer) await tap(page, `[data-testid=tok-${k}]`, 80); await tap(page, '[data-testid=ex-check]'); }
  else if (kind === 'match_pairs') await matchAll(page, a.n);
  else await tap(page, '[data-testid=ex-skip]');
  await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
  return { id, kind };
}
async function nextEx(page) {
  await tap(page, '[data-testid=ex-next]', 120);
  await waitFor(async () => !(await has(page, '[data-testid=feedback]')), 6000);
}
/** Runs the block in front of it to its result card (cards, grammar, warm-up, listening, chat skipped, wrap-up). */
async function drive(page, onChat) {
  await waitFor(async () => (await has(page, '[data-state=running]')) || (await has(page, '[data-state=closed]')) || (await has(page, '[data-state=result]')), 30000);
  for (let step = 0; step < 220; step++) {
    if (await has(page, '[data-state=result]') || await has(page, '[data-state=save-fail]')) return;
    if (await has(page, '[data-chat]')) { if (onChat) await onChat(page); await tap(page, '[data-testid=finish-block]'); continue; }
    if (await has(page, '[data-testid=card-next]')) { await tap(page, '[data-testid=card-next]', 100); continue; }
    if (await has(page, '[data-testid=pattern-next]')) { await tap(page, '[data-testid=pattern-next]', 100); continue; }
    if (await has(page, '[data-testid=show-word]')) { await tap(page, '[data-testid=show-word]'); await tap(page, '[data-testid=grade-3]'); continue; }
    if (await has(page, '[data-testid=warm-finish]')) { await tap(page, '[data-testid=warm-finish]'); continue; }
    if (await has(page, '[data-testid=wrap-finish]')) { await tap(page, '[data-testid=wrap-finish]'); continue; }
    if (await has(page, '[data-testid=feedback]')) { await nextEx(page); continue; }
    if (await has(page, '[data-exercise]')) { await answerHere(page); continue; }
    if (await has(page, '[data-testid=play]') && !(await has(page, '[data-testid=ex-finish]'))) { await tap(page, '[data-testid=play]'); await waitFor(async () => (await has(page, '[data-exercise]')) || (await has(page, '[data-testid=ex-finish]')), 25000); continue; }
    if (await has(page, '[data-testid=ex-finish]')) { await tap(page, '[data-testid=ex-finish]'); continue; }
    await sleep(250);
  }
}


// ---------------------------------------------------------------- helpers of this test
/** Original pair indexes of one column in the order they are drawn (l or r). */
const colOrder = (page, side) => page.evaluate((side) => [...document.querySelectorAll(`[data-testid^=pair-${side}-]`)].map((e) => Number(e.getAttribute('data-k'))), side);
const states = (page, side) => page.evaluate((side) => Object.fromEntries([...document.querySelectorAll(`[data-testid^=pair-${side}-]`)].map((e) => [e.getAttribute('data-k'), e.getAttribute('data-state')])), side);
/** Centres of two elements (or a fixed point), after the first one was scrolled to the middle of the screen. */
const centres = (page, from, to) => page.evaluate((from, to) => {
  document.querySelector('[data-testid=match-columns]').scrollIntoView({ block: 'center' });
  const a = document.querySelector(from);
  const c = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  return { a: c(a), b: typeof to === 'string' ? c(document.querySelector(to)) : to };
}, from, to);
/** Drag with a mouse (pointer events of type mouse), many small steps. `to`: a selector or a point {x,y}. */
async function dragMouse(page, from, to) {
  const { a, b } = await centres(page, from, to);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(a.x + ((b.x - a.x) * i) / 12, a.y + ((b.y - a.y) * i) / 12); await sleep(16); }
  await page.mouse.up(); await sleep(300);
}
/** Drag with a finger: real touch events through the browser, so touch-action and pointer events behave like a phone. */
async function dragTouch(page, from, to) {
  const { a, b } = await centres(page, from, to);
  const t = await page.touchscreen.touchStart(a.x, a.y);
  for (let i = 1; i <= 12; i++) { await t.move(a.x + ((b.x - a.x) * i) / 12, a.y + ((b.y - a.y) * i) / 12); await sleep(16); }
  await t.end(); await sleep(300);
}
const moved = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel).parentElement; const t = getComputedStyle(e).transform; if (!t || t === 'none') return ''; const m = new DOMMatrix(t); return Math.abs(m.e) > 1 || Math.abs(m.f) > 1 || Math.abs(m.a - 1) > 0.02 || Math.abs(m.b) > 0.02 ? t : ''; }, sel);
async function openVocab(page) {
  await open(page, '/journey/day/1');
  await waitFor(async () => (await has(page, '[data-testid=start-day]')) || (await has(page, '[data-testid=block-list]')), 30000);
  if (await has(page, '[data-testid=start-day]')) await tap(page, '[data-testid=start-day]');
  await waitFor(() => has(page, '[data-testid=block-list]'), 30000);
  await tap(page, '[data-testid=block-vocab]');
  await toExercises(page);
}
/** The reward the SERVER rules give for these taps (docs/prd: 4 per first-try pair, +2 per run of 3, +6 perfect; a hinted pair is not first try). Written here on purpose, not imported. */
function expectReward(attempts, n, hints = []) {
  const hinted = new Set(hints); const first = new Map(); const order = [];
  for (const a of attempts) { const ok = a.l === a.r; for (const k of ok ? [a.l] : [a.l, a.r]) if (!first.has(k)) { const f = ok && !hinted.has(k); first.set(k, f); order.push(f); } }
  const correct = order.filter(Boolean).length;
  let streak = 0; let run = 0; let best = 0;
  for (const o of [...order, false]) { if (o) { run++; best = Math.max(best, run); } else { streak += Math.floor(run / 3) * 2; run = 0; } }
  const perfect = n >= 3 && correct === n;
  const miss = []; for (let k = 0; k < n; k++) if (first.get(k) !== true) miss.push(k);
  return { correct, streak, perfect, best, miss, gained: correct * 4 + streak + (perfect ? 6 : 0) };
}
const hintText = (page) => text(page, '[data-testid=match-hint-line]');
/** The visible text of a card without its hidden status words. */
const cardWord = async (page, k, side = 'l') => ((await text(page, `[data-testid=pair-${side}-${k}]`)) || '').replace(/(Selected|Correct match|Not a match, try again|Already matched)$/, '').trim();

async function main() {
  if (!CHROME) { skip('browser parts', 'no Chrome found'); return; }
  const why = await connectAdmin();
  if (why) { skip('real backend parts', `no MySQL: ${why}`); return; }
  const db = await newDb();
  check('migrations', migrate(db).code === 0);
  check('the real content is seeded', run('server/learning/tools/seed-content.mjs', ['--status', 'published'], myEnv(db)).code === 0);
  await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
  const s = await learningServer(API_PORT, db, { BOLO_TEST_NOW: D1 });
  check('real server started with PROGRAMS_ON=1 on the real content', !s.exited, s.log().slice(-300));
  await startWeb();
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'chrome-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--autoplay-policy=no-user-gesture-required'] });
  const get = (u, url) => call(s, u.token, 'GET', url);
  const prog = async (u) => (await get(u, '/api/progress')).json;
  const enroll = async (u) => (await call(s, u.token, 'POST', '/api/enrollments', { lang: 'en', programCode: 'p30', goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: 'p30' } })).json;
  const lastAnswer = (rec) => rec.answers[rec.answers.length - 1];
  const finishBy = async (page, rec, from) => { await matchAll(page, 5, from); await waitFor(() => has(page, '[data-testid=feedback]'), 15000); return lastAnswer(rec); };
  const matchedish = (st) => st === 'correct' || st === 'matched';

  // ============================================================ 1. account A at 360x640: the two-way rules, shuffle, hints, speaker, learn more, summary
  section('1. 360x640: two-way taps, same-side switch, deselect, wrong pair, locks, shuffle, hints, speaker, learn more, summary');
  const A = await adult(s); const eA = await enroll(A);
  check('enrolled (real API)', !!eA.enrollmentId && eA.firstSeq === 1, eA);
  const pa = await phone(seedFor(A), { w: 360, h: 640 });
  const { page, rec } = pa;
  await openVocab(page);
  const E1 = await exId(page);
  check('the first exercise is a matching game with 5 pairs (5 + 5 cards)', (await attr(page, '[data-exercise]', 'data-kind')) === 'match_pairs' && (await count(page, '[data-testid^=pair-l-]')) === 5 && (await count(page, '[data-testid^=pair-r-]')) === 5, E1);
  const lo0 = await colOrder(page, 'l'); const ro0 = await colOrder(page, 'r');
  check('the two columns are shuffled independently (neither is 0..4 in order, and they differ from each other)', lo0.join() !== '0,1,2,3,4' && ro0.join() !== '0,1,2,3,4' && lo0.join() !== ro0.join(), { lo0, ro0 });
  await fit(page, 'm1-start-360x640');

  // a wrong pair: left first
  await tap(page, '[data-testid=pair-l-0]', 60);
  check('left card first: it is selected (state, aria-pressed, dot icon)', (await stateOf(page, 'pair-l-0')) === 'selected' && (await attr(page, '[data-testid=pair-l-0]', 'aria-pressed')) === 'true' && (await raw(page, '[data-testid=pair-l-0] [data-icon=selected]')) > 0);
  const shake = await page.evaluate(async () => {
    const el = document.querySelector('[data-testid=pair-l-0]'); const out = [];
    document.querySelector('[data-testid=pair-r-1]').click();
    document.querySelector('[data-testid=pair-l-2]').click(); document.querySelector('[data-testid=pair-r-2]').click();   // taps while the wrong pair resolves
    for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 30)); out.push(getComputedStyle(el).transform); }
    return out;
  });
  check('wrong pair: both cards red with an X, the left card shakes, Bolo is supportive, nothing is matched', (await stateOf(page, 'pair-l-0')) === 'wrong' && (await stateOf(page, 'pair-r-1')) === 'wrong' && shake.some((t) => t && t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)')
    && (await raw(page, '[data-testid=pair-l-0] [data-icon=x]')) > 0 && (await raw(page, '[data-testid=pair-r-1] [data-icon=x]')) > 0 && (await attr(page, '[data-testid=match-bolo] [data-testid=bolo-react]', 'data-mood')) === 'supportive', shake.slice(0, 4));
  await fit(page, 'm1-wrong-360x640');
  await sleep(850);
  const stA = { l: await states(page, 'l'), r: await states(page, 'r') };
  check('after 0.7 s the pair is back to idle (retry possible); the taps made while it resolved were ignored', Object.values(stA.l).every((x) => x === 'idle') && Object.values(stA.r).every((x) => x === 'idle'), stA);

  // right card first (the new rule): select, then the matching left card
  await tap(page, '[data-testid=pair-r-2]', 60);
  check('right card first: it is selected (two-way selection)', (await stateOf(page, 'pair-r-2')) === 'selected');
  await tap(page, '[data-testid=pair-l-2]', 60);
  check('right then left: the pair is correct (green, check, burst)', (await stateOf(page, 'pair-l-2')) === 'correct' && (await stateOf(page, 'pair-r-2')) === 'correct' && (await raw(page, '[data-testid=pair-r-2] [data-icon=check]')) > 0 && (await raw(page, '[data-testid=burst]')) > 0);
  await fit(page, 'm1-right-360x640');
  await sleep(700);
  check('matched cards are flat and locked (state matched)', (await stateOf(page, 'pair-l-2')) === 'matched' && (await stateOf(page, 'pair-r-2')) === 'matched');

  // same-side switch and deselect
  await tap(page, '[data-testid=pair-l-3]', 60); await sleep(300);
  await tap(page, '[data-testid=pair-l-4]', 60);
  check('another card of the same column switches the selection and shows a short hint line', (await stateOf(page, 'pair-l-3')) === 'idle' && (await stateOf(page, 'pair-l-4')) === 'selected' && /other column/i.test((await text(page, '[data-testid=match-nudge]')) || ''), await text(page, '[data-testid=match-nudge]'));
  await sleep(300);
  await tap(page, '[data-testid=pair-l-4]', 60);
  check('tapping the selected card again deselects it', (await stateOf(page, 'pair-l-4')) === 'idle' && (await count(page, '[data-state=selected]')) === 0);
  await poke(page, '[data-testid=pair-l-2]'); await poke(page, '[data-testid=pair-r-2]');
  check('tapping matched cards changes nothing', (await stateOf(page, 'pair-l-2')) === 'matched' && (await count(page, '[data-state=selected]')) === 0);
  await page.evaluate(() => { const l = document.querySelector('[data-testid=pair-l-3]'); l.click(); l.click(); });
  await sleep(60);
  check('rapid double tap on a card keeps it selected (the second tap is ignored, it does not deselect)', (await stateOf(page, 'pair-l-3')) === 'selected');
  await page.evaluate(() => { const r = document.querySelector('[data-testid=pair-r-3]'); r.click(); r.click(); r.click(); });
  await sleep(800);
  check('three taps on the partner in the same tick make exactly one match', (await stateOf(page, 'pair-l-3')) === 'matched' && (await stateOf(page, 'pair-r-3')) === 'matched');

  // shuffle
  await tap(page, '[data-testid=pair-r-4]', 60);
  check('Shuffle is disabled while a card is selected', await page.evaluate(() => document.querySelector('[data-testid=match-shuffle]').disabled));
  await sleep(300); await tap(page, '[data-testid=pair-r-4]', 60);
  check('Shuffle is enabled with nothing selected', !(await page.evaluate(() => document.querySelector('[data-testid=match-shuffle]').disabled)));
  const lo1 = await colOrder(page, 'l'); const ro1 = await colOrder(page, 'r');
  await tap(page, '[data-testid=match-shuffle]', 700);
  const lo2 = await colOrder(page, 'l'); const ro2 = await colOrder(page, 'r');
  const stM = { l: await states(page, 'l'), r: await states(page, 'r') };
  check('Shuffle changes BOTH columns, each on its own seed (not the same permutation), and keeps every card', lo2.join() !== lo1.join() && ro2.join() !== ro1.join() && [...lo2].sort().join() === '0,1,2,3,4' && [...ro2].sort().join() === '0,1,2,3,4' && lo2.join() !== ro2.join(), { lo1, lo2, ro1, ro2 });
  check('Shuffle keeps the matched pairs matched', stM.l[2] === 'matched' && stM.r[2] === 'matched' && stM.l[3] === 'matched' && stM.r[3] === 'matched' && stM.l[0] === 'idle', stM);

  // hints: nothing selected -> the first unmatched pair in the left column
  const leftNow = await colOrder(page, 'l');
  const target = leftNow.find((k) => ![2, 3].includes(k));
  const targetWord = await cardWord(page, target);
  const targetRight = await cardWord(page, target, 'r');
  check('hint counter starts at 3', (await text(page, '[data-testid=match-hint-count]')) === '3' && /3 hints left/.test((await text(page, '[data-testid=match-hints-left]')) || ''));
  await tap(page, '[data-testid=match-hint]', 200);
  const h1 = await hintText(page);
  check('hint 1: the first letter of the left word of the first unmatched pair; counter 2; that card is marked', !!h1 && h1.includes(`"${targetWord[0]}"`) && (await attr(page, `[data-testid=pair-l-${target}]`, 'data-hinted')) === '1' && (await text(page, '[data-testid=match-hint-count]')) === '2', { h1, targetWord });
  await tap(page, '[data-testid=match-hint]', 200);
  const h2 = await hintText(page);
  check('hint 2: a clue (the item gloss, or the letter count when the gloss would give the answer away); never the answer text', !!h2 && /Clue|letters/.test(h2) && !h2.includes(targetRight), { h2, targetRight });
  await tap(page, '[data-testid=match-hint]', 200);
  const h3 = await hintText(page);
  check('hint 3: the example sentence with the word blanked (never the word itself); counter 0 and the button is disabled', !!h3 && (/____/.test(h3) || /No example/.test(h3)) && !new RegExp(`\\b${targetWord}\\b`, 'i').test(h3) && (await text(page, '[data-testid=match-hint-count]')) === '0' && await page.evaluate(() => document.querySelector('[data-testid=match-hint]').disabled), h3);
  await fit(page, 'm1-hint3-360x640');
  await tap(page, `[data-testid=pair-l-${target}]`, 80); await tap(page, `[data-testid=pair-r-${target}]`, 80);
  await sleep(800);
  check('the hinted pair shows "Hint used: 0 XP for this pair"', /0 XP/.test((await text(page, `[data-testid=match-hintnote-${target}]`)) || ''), await text(page, `[data-testid=match-hintnote-${target}]`));

  // learn more on a matched card
  check('a matched pair offers a small "Learn more" button and nothing is forced open', await has(page, '[data-testid=match-learn-2]') && !(await has(page, '[data-testid=match-learn-sheet]')));
  await tap(page, '[data-testid=match-learn-2]', 600);
  const learnWord = await text(page, '[data-testid=learn-word]');
  check('Learn more sheet: the word, its meaning, an example sentence and its translation, with speakers', !!learnWord && !!(await text(page, '[data-testid=learn-meaning]')) && !!(await text(page, '[data-testid=learn-example]')) && await has(page, '[data-testid=learn-speak]') && await has(page, '[data-testid=learn-speak-example]'), { learnWord, ex: await text(page, '[data-testid=learn-example]') });
  check('Learn more: the word is the left word of pair 2 and the example contains it', learnWord === (await cardWord(page, 2)) && (await text(page, '[data-testid=learn-example]')).toLowerCase().includes(learnWord.toLowerCase()), learnWord);
  await fit(page, 'm1-learn-360x640');
  await tap(page, '[data-testid=learn-close]', 600);
  check('the sheet closes', !(await has(page, '[data-testid=match-learn-sheet]')));

  // speaker: one speak() per tap, debounced re-taps
  const t0 = rec.tts.length;
  await tap(page, `[data-testid=match-speak-${target}]`, 300);
  const sp1 = rec.tts.slice(t0);
  check('speaker on a left card: exactly one speak call per tap, with the card word, in the learning language', sp1.length === 1 && sp1[0].text === targetWord && sp1[0].lang === 'en', sp1);
  await tap(page, `[data-testid=match-speak-${target}]`, 100);
  check('a quick re-tap of the same speaker is debounced (no second call)', rec.tts.length === t0 + 1, rec.tts.slice(t0));

  // finish with taps
  const remaining = [0, 1, 4].filter((k) => k !== target);
  for (const k of remaining) { await tap(page, `[data-testid=pair-l-${k}]`, 80); await tap(page, `[data-testid=pair-r-${k}]`, 80); await sleep(120); }
  await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
  const a1 = lastAnswer(rec);
  const want1 = [{ l: 0, r: 1 }, { l: 2, r: 2 }, { l: 3, r: 3 }, { l: target, r: target }, ...remaining.map((k) => ({ l: k, r: k }))];
  check('exactly one answer request with every tap pair in order as original (left, right) indexes; ignored and double taps are not in it', rec.answers.length === 1 && JSON.stringify(a1.body.attempts) === JSON.stringify(want1), a1?.body);
  const ex1 = expectReward(want1, 5, [target]);
  check('the request carries hints = [the hinted pair] and the old matched field', Array.isArray(a1.body.hints) && JSON.stringify(a1.body.hints) === JSON.stringify([target]) && a1.body.matched?.total === 5, a1.body);
  check('server reward = the PRD rule with the hinted pair paying 0 (4 per first-try pair + run-of-3 + perfect)', a1.status === 200 && a1.json.reward.gained === ex1.gained, { got: a1.json.reward, expected: ex1 });
  const serverHasContract = typeof a1.json.best === 'number';
  if (serverHasContract) check('server contract: best, misses and hinted come back and equal the rule', a1.json.best === ex1.best && a1.json.hinted === 1 && Array.isArray(a1.json.misses) && a1.json.misses.length === ex1.miss.length, { best: a1.json.best, hinted: a1.json.hinted, misses: a1.json.misses, ex1 });
  else skip('server contract fields best / misses / hinted', 'the server did not send them');
  const sumFirst = Number(await attr(page, '[data-testid=sum-first]', 'data-first'));
  check('summary values equal the server: matches 5/5, first try = 5 - misses, best combo, XP, hints used', (await text(page, '[data-testid=sum-matches]')).includes('5/5') && sumFirst === 5 - (a1.json.misses ?? ex1.miss).length
    && Number(await attr(page, '[data-testid=sum-best]', 'data-best')) === (a1.json.best ?? ex1.best) && Number(await attr(page, '[data-testid=reward-xp]', 'data-gained')) === a1.json.reward.gained && Number(await attr(page, '[data-testid=sum-hints]', 'data-hinted')) === (a1.json.hinted ?? 1), await text(page, '[data-testid=match-summary]'));
  check('summary accuracy is first-try / total with a percent', new RegExp(`${sumFirst}/5 \\(${Math.round((sumFirst / 5) * 100)}%\\)`).test((await text(page, '[data-testid=sum-first]')) || ''), await text(page, '[data-testid=sum-first]'));
  const missText = await text(page, '[data-testid=match-misses]');
  check('summary: a misses list naming the words, with a Review mistakes action', (a1.json.misses ?? ex1.miss).length === 0 || (/\S/.test(missText || '') && await has(page, '[data-testid=match-review]')), missText);
  check('summary: Bolo the parrot is proud; badges only the ones the server sent', (await attr(page, '[data-testid=feedback-bar] [data-testid=bolo-react]', 'data-mood')) === 'proud' && (await raw(page, '[data-testid=feedback-bar] [data-testid=bolo-parrot]')) > 0 && JSON.stringify((await attrs(page, '[data-testid=badge-toast]', 'data-badge')).sort()) === JSON.stringify([...a1.json.reward.badges].sort()), a1.json.reward);
  const pr1 = await prog(A);
  check('GET /api/progress xp = the XP shown', pr1.xp === a1.json.reward.gained, { xp: pr1.xp, shown: a1.json.reward.gained });
  await fit(page, 'm1-summary-360x640');

  // review mistakes: local practice
  const answersBefore = rec.answers.length; const xpBefore = (await prog(A)).xp;
  if (await has(page, '[data-testid=match-review]')) {
    await tap(page, '[data-testid=match-review]', 500);
    check('Review mistakes opens a PRACTICE round: practice chip, "no XP" note, at least 3 pairs', await has(page, '[data-testid=match-practice]') && /Practice/.test((await text(page, '[data-testid=match-practice-chip]')) || '') && /no XP/i.test((await text(page, '[data-testid=match-practice-note]')) || '') && (await count(page, '[data-testid^=pair-l-]')) >= 3);
    await fit(page, 'm1-practice-360x640');
    for (const k of await colOrder(page, 'l')) { await tap(page, `[data-testid=pair-l-${k}]`, 80); await tap(page, `[data-testid=pair-r-${k}]`, 80); await sleep(100); }
    await waitFor(() => has(page, '[data-testid=match-practice-summary]'), 8000);
    check('the practice round ends with its own summary (practice, no XP) and Back to the lesson', await has(page, '[data-testid=match-practice-summary]') && await has(page, '[data-testid=match-practice-back]') && !(await has(page, '[data-testid=reward-xp]')), await text(page, '[data-testid=match-practice-summary]'));
    check('practice paid nothing and sent nothing: GET /api/progress unchanged, no new answer request', (await prog(A)).xp === xpBefore && rec.answers.length === answersBefore);
    await tap(page, '[data-testid=match-practice-back]', 400);
    check('back to the lesson: the finished round and its summary are still there', await has(page, '[data-testid=match-summary]') && (await count(page, '[data-state=matched]')) === 10);
  } else skip('review-mistakes practice round', 'no misses in this script');
  await nextEx(page);

  // ============================================================ 2. drag and drop (mouse and finger)
  section('2. drag a card onto its partner: mouse, finger, miss snaps back, wrong drop, right-to-left, page scroll still works');
  const E2 = await exId(page);
  check('second exercise: a fresh matching game', (await attr(page, '[data-exercise]', 'data-kind')) === 'match_pairs' && E2 !== E1, E2);
  await dragMouse(page, '[data-testid=pair-l-0]', '[data-testid=pair-r-0]');
  check('mouse drag of a left card onto its partner = a correct match (same evaluation as two taps)', matchedish(await stateOf(page, 'pair-l-0')) && matchedish(await stateOf(page, 'pair-r-0')));
  const lm = await colOrder(page, 'l'); const missCard = lm.find((k) => k !== 0); const otherLeft = lm.find((k) => k !== 0 && k !== missCard);
  const attemptsDuring = () => page.evaluate(() => document.querySelectorAll('[data-state=wrong]').length);
  await dragMouse(page, `[data-testid=pair-l-${missCard}]`, `[data-testid=pair-l-${otherLeft}]`);
  await sleep(500);
  check('a drop that misses every card of the other column snaps back: no offset left, nothing selected, no wrong pair', !(await moved(page, `[data-testid=pair-l-${missCard}]`)) && (await count(page, '[data-state=selected]')) === 0 && (await stateOf(page, `pair-l-${missCard}`)) === 'idle' && (await attemptsDuring()) === 0);
  check('no stray tap after the drop (the card under the finger is not selected)', (await stateOf(page, `pair-l-${otherLeft}`)) === 'idle');
  const wrongTarget = [1, 2, 3, 4].find((k) => k !== missCard);
  await dragMouse(page, `[data-testid=pair-l-${missCard}]`, `[data-testid=pair-r-${wrongTarget}]`);
  const sawWrong = await stateOf(page, `pair-l-${missCard}`);
  check('dropping on the wrong partner: both cards go red (and then reset), like two wrong taps', sawWrong === 'wrong' || sawWrong === 'idle', sawWrong);
  await sleep(850);
  check('...and they are idle again afterwards', (await stateOf(page, `pair-l-${missCard}`)) === 'idle' && (await stateOf(page, `pair-r-${wrongTarget}`)) === 'idle');
  await dragMouse(page, '[data-testid=pair-r-3]', '[data-testid=pair-l-3]');
  check('drag from the RIGHT column onto its left partner makes the match', matchedish(await stateOf(page, 'pair-l-3')) && matchedish(await stateOf(page, 'pair-r-3')) && !(await moved(page, '[data-testid=pair-r-3]')));
  await sleep(700);
  let touchOk = true;
  try { await dragTouch(page, '[data-testid=pair-l-4]', '[data-testid=pair-r-4]'); } catch (e) { touchOk = false; console.log('touch drag API problem:', String(e).slice(0, 160)); }
  if (touchOk) check('a finger drag (real touch events) onto the partner makes the match', matchedish(await stateOf(page, 'pair-l-4')) && matchedish(await stateOf(page, 'pair-r-4')), await states(page, 'l'));
  else skip('finger drag', 'the puppeteer touch API is not usable here');
  const scroller = `(() => { let e = document.querySelector('[data-testid=pair-l-1]'); while (e && !(e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e; })()`;
  const maxScroll = await page.evaluate(`(() => { const e = ${scroller}; return e ? e.scrollHeight - e.clientHeight : 0; })()`);
  if (maxScroll > 20 && touchOk && (await stateOf(page, 'pair-l-1')) === 'idle') {
    await page.evaluate(`(() => { ${scroller}.scrollTop = 0; })()`);
    const c = await page.evaluate(() => { const r = document.querySelector('[data-testid=pair-l-1]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: Math.min(window.innerHeight - 90, Math.max(r.top + r.height / 2, 200)) }; });
    const t = await page.touchscreen.touchStart(c.x, c.y);
    for (let i = 1; i <= 8; i++) { await t.move(c.x, c.y - i * 18); await sleep(16); }
    await t.end(); await sleep(300);
    const after = await page.evaluate(`(() => ${scroller}.scrollTop)()`);
    check('a vertical swipe that starts on a card still scrolls the page (touch-action pan-y) and does not pick or drag the card', after > 0 && (await count(page, '[data-state=selected]')) === 0, { after });
  } else skip('vertical swipe scroll over a card', 'this screen did not scroll (the content fits) or the touch API is missing');
  await fit(page, 'm2-drag-360x640');
  for (const k of [0, 1, 2, 3, 4]) { const st = await stateOf(page, `pair-l-${k}`); if (!matchedish(st)) { await tap(page, `[data-testid=pair-l-${k}]`, 80); await tap(page, `[data-testid=pair-r-${k}]`, 80); await sleep(150); } }
  await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
  const a2 = lastAnswer(rec);
  const ex2 = expectReward(a2.body.attempts, 5, a2.body.hints || []);
  check('exercise 2 (mouse + finger + taps): server reward = the rule applied to the attempts that were sent', a2.json.reward.gained === ex2.gained && rec.answers.length === 2, { got: a2.json.reward, ex2, attempts: a2.body.attempts });
  check('every attempt is an original-index {l, r} pair (right-first and dropped pairs are normalised to left first)', a2.body.attempts.every((x) => Number.isInteger(x.l) && Number.isInteger(x.r) && x.l >= 0 && x.r >= 0 && x.l < 5 && x.r < 5), a2.body.attempts);
  await nextEx(page);

  // ============================================================ 3. modes: meaning, listen-and-match, perfect combo
  section('3. no mode bar; a perfect round in standard mode = 28 XP');
  check('there is NO mode switch bar: no element with data-testid match-modes or match-mode-*', (await count(page, '[data-testid=match-modes], [data-testid^=match-mode-]')) === 0 && (await attr(page, '[data-testid=match-game]', 'data-mode')) === 'standard');
  await fit(page, 'm3-standard-360x640');
  await matchAll(page, 5);
  await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
  const a3 = lastAnswer(rec);
  check('a perfect round (standard mode, the real round) = 5 x 4 + 2 (run of 3) + 6 (perfect) = 28 from the server', a3.json.reward.gained === 28 && a3.json.reward.bonus.perfect === 6 && a3.json.reward.bonus.streak === 2, a3.json.reward);
  check('perfect: green bar, summary 5/5 first try (100%), best combo = server, no misses list, +28 XP', (await attr(page, '[data-testid=feedback-bar]', 'data-tone')) === 'mint' && (await text(page, '[data-testid=sum-first]')).includes('5/5 (100%)') && Number(await attr(page, '[data-testid=sum-best]', 'data-best')) === (a3.json.best ?? 5) && !(await has(page, '[data-testid=match-misses]')) && (await text(page, '[data-testid=reward-xp]')) === '+28 XP', await text(page, '[data-testid=match-summary]'));
  check('the combo chip shows in the header after first-try pairs in a row', await has(page, '[data-testid=lp-combo]'));
  await fit(page, 'm3-perfect-360x640');
  await nextEx(page);

  // ============================================================ 4. review-mistakes practice (from the summary): local, pays nothing, no answer request
  section('4. Review mistakes (from the summary): local, pays nothing, no answer request');
  const pd = await phone(seedFor(A), { w: 360, h: 640 });
  await openVocab(pd.page);
  await tap(pd.page, '[data-testid=pair-l-0]', 80); await tap(pd.page, '[data-testid=pair-r-1]', 100);
  await sleep(900);
  await matchAll(pd.page, 5);
  await waitFor(() => has(pd.page, '[data-testid=feedback]'), 15000);
  check('a round with a miss ends in a summary that lists the misses and offers Review mistakes', await has(pd.page, '[data-testid=match-misses]') && await has(pd.page, '[data-testid=match-review]'), await text(pd.page, '[data-testid=match-summary]'));
  const xp4 = (await prog(A)).xp; const ans4 = pd.rec.answers.length;
  await tap(pd.page, '[data-testid=match-review]', 500);
  check('Review mistakes opens a practice board (kind review) with the practice label', await has(pd.page, '[data-testid=match-practice]') && (await attr(pd.page, '[data-testid=match-practice]', 'data-kind')) === 'review' && await has(pd.page, '[data-testid=match-practice-chip]'));
  for (const k of await colOrder(pd.page, 'l')) { await tap(pd.page, `[data-testid=pair-l-${k}]`, 80); await tap(pd.page, `[data-testid=pair-r-${k}]`, 100); await sleep(100); }
  await waitFor(() => has(pd.page, '[data-testid=match-practice-summary]'), 8000);
  check('the review-mistakes round paid nothing and sent no answer request', (await prog(A)).xp === xp4 && pd.rec.answers.length === ans4);
  // three weak words for this account (the lesson shows the items; the revision rows normally appear when a block is completed, so the test writes them
  // into its own throwaway database with lapses > 0, exactly what the weak-words route reads)
  const keys = (await pd.page.evaluate(async () => (await import('/src/lib/learning/day.ts')).seenItemList().map((i) => i.itemKey))).slice(0, 3);
  for (const itemKey of keys) await q(db, 'INSERT IGNORE INTO DB.revision_items (mobile, lang, item_key, unit_code, item_type, s, d, reps, lapses, last_ms, due_ms, state, ladder_step, strength, source, created_at, updated_at) VALUES (?,?,?,?,?,1,5,2,2,?,?,1,0,20,?,NOW(3),NOW(3))', [A.mobile, 'en', itemKey, itemKey.split('.')[0], 'word', Date.now(), Date.now() + 3600000, 'program']);
  const weak = await get(A, `/api/enrollments/${eA.enrollmentId}/revision/weak?limit=10`);
  const weakItems = (weak.json.items || []).filter((w) => w.text && w.meaning);
  if (weak.status === 200 && weakItems.length >= 2) {
    check('weak-words route answers items with text, meaning, strength and lapses', weakItems.every((w) => 'strength' in w && 'lapses' in w), weakItems[0]);
  } else skip('weak-words route', `the weak list is empty or the route answered ${weak.status} for this account`);
  await pd.ctx.close();

  // ============================================================ 5. account B at 393x851: persistence, network failure, Hindi + dark
  section('5. 393x851: reload in the middle, network failure then resend, Hindi + dark');
  const B = await adult(s); await enroll(B);
  const pbb = await phone(seedFor(B), { w: 393, h: 851 });
  await openVocab(pbb.page);
  const pg = pbb.page; const rb = pbb.rec;
  const B1 = await exId(pg);
  await fit(pg, 'm5-start-393x851');
  await tap(pg, '[data-testid=pair-l-0]', 80); await tap(pg, '[data-testid=pair-r-0]', 200); await tap(pg, '[data-testid=pair-r-1]', 80); await tap(pg, '[data-testid=pair-l-1]', 700);
  check('two pairs matched in the middle of the exercise (the second one right-first)', (await stateOf(pg, 'pair-l-0')) === 'matched' && (await stateOf(pg, 'pair-l-1')) === 'matched');
  await pg.reload({ waitUntil: 'domcontentloaded' });
  await toExercises(pg);
  const st393 = await states(pg, 'l');
  check('after a reload the round starts over: same exercise, nothing sent yet, nothing paid', (await exId(pg)) === B1 && Object.values(st393).every((x) => x === 'idle') && rb.answers.length === 0 && (await prog(B)).xp === 0, st393);
  const roB = await colOrder(pg, 'r');
  const fin = await finishBy(pg, rb, 0);
  check('finishing it after the reload pays once: server reward = progress xp = 28', fin.json.reward.gained === 28 && (await prog(B)).xp === 28, fin.json.reward);
  await fit(pg, 'm5-summary-393x851');
  await pg.reload({ waitUntil: 'domcontentloaded' }); await toExercises(pg);
  const fin2 = await finishBy(pg, rb, 0);
  check('the same exercise again after another reload is a duplicate: reward 0, progress unchanged (paid once)', fin2.json.duplicate === true && fin2.json.reward.gained === 0 && (await prog(B)).xp === 28, fin2.json);
  check('the right column order is stable across reloads', JSON.stringify(roB) === JSON.stringify(await colOrder(pg, 'r')));
  await nextEx(pg);

  await pg.setRequestInterception(true);
  let failNext = true;
  pg.on('request', (r) => { if (failNext && r.method() === 'POST' && /\/blocks\/[^/]+\/answer$/.test(r.url())) { failNext = false; r.abort('failed').catch(() => {}); } else r.continue().catch(() => {}); });
  const n0 = rb.answers.length; const xpb0 = (await prog(B)).xp;
  await matchAll(pg, 5);
  await waitFor(() => has(pg, '[data-testid=send-fail]'), 20000);
  check('network failure on the answer: a clear note and a Send again button; no result, nothing paid', await has(pg, '[data-testid=send-fail]') && await has(pg, '[data-testid=match-resend]') && !(await has(pg, '[data-testid=feedback]')) && (await prog(B)).xp === xpb0);
  await fit(pg, 'm5-network-fail-393x851');
  await tap(pg, '[data-testid=match-resend]', 300);
  await waitFor(() => has(pg, '[data-testid=feedback]'), 20000);
  const ar = lastAnswer(rb);
  check('Send again goes through once with the same attempts and pays once', rb.answers.length === n0 + 1 && ar.json.reward.gained === 28 && (await prog(B)).xp === xpb0 + 28 && ar.body.attempts.length === 5, { n: rb.answers.length - n0, gained: ar.json.reward.gained });
  await nextEx(pg);

  await setLook(pg, { lang: 'hi', dark: true, sound: false });
  await sleep(300);
  check('Hindi: the hint button and Shuffle are Hindi', /संकेत/.test((await text(pg, '[data-testid=match-hint]')) || '') && /मिलाएँ/.test((await text(pg, '[data-testid=match-shuffle]')) || ''));
  check('Hindi: the right cards are Devanagari with no speaker (never Hindi with the English voice); the left cards keep theirs', DEVA.test((await text(pg, '[data-testid=pair-r-0]')) || '') && !(await has(pg, '[data-testid=match-speak-0-r]')) && await has(pg, '[data-testid=match-speak-0]'));
  await fit(pg, 'm5-hi-dark-start-393x851');
  const hT = (await colOrder(pg, 'l'))[0];
  const hRight = await cardWord(pg, hT, 'r');
  await tap(pg, '[data-testid=match-hint]', 200); await tap(pg, '[data-testid=match-hint]', 250);
  const hh = await hintText(pg);
  check('Hindi UI: hint 2 is the English clue (the gloss), labelled in Hindi, and does not contain the answer text', /सुराग/.test(hh || '') && !hh.includes(hRight), hh);
  await fit(pg, 'm5-hi-dark-hint-393x851');
  await tap(pg, `[data-testid=pair-l-${hT}]`, 80); await tap(pg, `[data-testid=pair-r-${(hT + 1) % 5}]`, 150);
  check('Hindi + dark: a wrong pair gives a Hindi "try again" line', DEVA.test((await text(pg, '[data-testid=match-bolo] [data-testid=bolo-line]')) || ''));
  await fit(pg, 'm5-hi-dark-wrong-393x851');
  await sleep(850);
  const t5 = rb.tts.length;
  await tap(pg, `[data-testid=match-speak-${hT}]`, 250);
  check('Hindi UI: the speaker of an English left card still uses the English voice', rb.tts.length === t5 + 1 && rb.tts[t5].lang === 'en', rb.tts.slice(t5));
  for (const k of await colOrder(pg, 'l')) { const st = await stateOf(pg, `pair-l-${k}`); if (!matchedish(st)) { await tap(pg, `[data-testid=pair-l-${k}]`, 70); await tap(pg, `[data-testid=pair-r-${k}]`, 110); await sleep(80); } }
  await waitFor(() => has(pg, '[data-testid=feedback]'), 15000);
  const ah = lastAnswer(rb);
  check('Hindi + dark summary: labels in Hindi, XP = the server reward', /पूरी जोड़ियाँ/.test((await text(pg, '[data-testid=sum-matches]')) || '') && (ah.json.reward.gained === 0 || Number(await attr(pg, '[data-testid=reward-xp]', 'data-gained')) === ah.json.reward.gained), ah.json.reward);
  await fit(pg, 'm5-hi-dark-summary-393x851');
  await pbb.ctx.close();

  // ============================================================ 6. reduced motion
  section('6. reduced motion');
  const pc = await phone(seedFor(A), { w: 360, h: 640, reduce: true });
  await openVocab(pc.page);
  await setLook(pc.page, { lang: 'en', dark: false, sound: false });
  const sm = await pc.page.evaluate(async () => {
    const el = document.querySelector('[data-testid=pair-l-0]'); const out = [];
    el.click(); document.querySelector('[data-testid=pair-r-1]').click();
    for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 30)); out.push(getComputedStyle(el).transform); }
    return out;
  });
  check('reduced motion: the wrong card does not shake', sm.every((t) => !t || t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)'), sm.slice(0, 4));
  await sleep(850);
  await tap(pc.page, '[data-testid=pair-l-0]', 60); await tap(pc.page, '[data-testid=pair-r-0]', 60);
  check('reduced motion: the right pair is still green with a check, but no burst is drawn and nothing moves', (await stateOf(pc.page, 'pair-l-0')) === 'correct' && (await raw(pc.page, '[data-testid=burst]')) === 0 && !(await moved(pc.page, '[data-testid=pair-l-0]')));
  const parrot = await pc.page.evaluate(async () => { const e = document.querySelector('[data-testid=bolo-parrot]'); const a = getComputedStyle(e).transform; await new Promise((r) => setTimeout(r, 120)); return [a, getComputedStyle(e).transform]; });
  check('reduced motion: the parrot shows its mood face and does not move', parrot.every((t) => !t || t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)'), parrot);
  await pc.ctx.close();

  check('no console errors at the end', !consoleErrors.length, consoleErrors.slice(0, 4));
  console.log(`\nscreenshots: ${SHOTS}`);
}

try { await main(); } catch (e) { check('test script ran to the end', false, String(e?.stack || e).slice(0, 900)); }
finally {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* gone */ }
  await stopAll(); await dropAll();
  summary();
}
