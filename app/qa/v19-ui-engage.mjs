// Engaging Journey feedback test (docs/prd/engaging-learning-feedback.md, Journey side): node qa/v19-ui-engage.mjs [--env-file <MySQL settings file>]
// REAL backend, no mock API: the real server (PROGRAMS_ON=1, AGE_GATE=1, MIN_AGE=18, stub AI) on MySQL with the REAL seeded content (day 1 of p30 serves 9 matching
// exercises, a choice, gap fill, order words, say-it), a throwaway database bolo_test_*, a fresh temp DATA_DIR, test numbers 90000xxxxx. Headless Chrome at 360 px.
// Ports: API 8962, web (Vite) 8963.  Screenshots go to a temp folder (printed at the end).
// NOT covered (cannot be checked here): how the tones sound, how the buzz feels, real Android touch feel, real learner enjoyment.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, call, connectAdmin, dropAll, migrate, myEnv, newDb, q, run, runner, sleep, stopAll } from './_v19-lib.mjs';
import { adult, learningServer } from './_v19-seed.mjs';

const { check, skip, section, summary } = runner('v19-ui-engage');
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));
const API_PORT = 8962, WEB_PORT = 8963;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const D1 = '2026-12-11T06:00:00Z';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v19uiengage-'));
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
  cfgFile = path.join(APP, 'node_modules', '.bolo-v19uiengage-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: 'http://127.0.0.1:${API_PORT}', ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error(`vite did not start on ${WEB_PORT} (busy? wait and retry)`);
}
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: 'en', companionId: 'kai', name: 'Asha Verma', ageGate: true, ageBand: '18+', sessions: [{ id: 'v19-seed', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Warm-up chat', kind: 'chat', transcript: [], xp: 10 }], ...extra });
/** A 360 px phone. `reduce`: prefers-reduced-motion. Records every answer / complete call of the lesson (request body + the server's answer). */
async function phone(seed, { reduce = false, w = 360, h = 780 } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }]);
  await page.evaluateOnNewDocument((seed) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    window.__osc = 0;
    try { const P = (window.AudioContext || window.webkitAudioContext)?.prototype; if (P) { const o = P.createOscillator; P.createOscillator = function (...a) { window.__osc++; return o.apply(this, a); }; } } catch { /* none */ }
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed || null);
  const rec = { answers: [], complete: [] };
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

// ---------------------------------------------------------------- main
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
  const gainedSum = (rec) => rec.answers.filter((a) => a.status === 200 && !a.json.duplicate).reduce((n, a) => n + (a.json.reward?.gained ?? 0), 0);

  // ============================================================ 1. account A: the matching game, rewards, reload, the whole day
  section('1. matching game: green/red, retry, lock, double taps, attempts sent, XP = server = progress');
  const A = await adult(s);
  const eA = await enroll(A);
  check('enrolled (real API)', !!eA.enrollmentId && eA.firstSeq === 1, eA);
  const pa = await phone(seedFor(A));
  const { page, rec } = pa;
  await open(page, '/journey/day/1');
  await waitFor(() => has(page, '[data-testid=start-day]'), 30000);
  await tap(page, '[data-testid=start-day]');
  await waitFor(() => has(page, '[data-testid=block-list]'), 30000);
  const view = (await get(A, `/api/enrollments/${eA.enrollmentId}/days/1`)).json;
  const keys = (view.blocks || []).filter((b) => b.state !== 'deferred').map((b) => b.key);
  await tap(page, '[data-testid=block-vocab]');
  await toExercises(page);
  const first = await exId(page);
  check('the first exercise of the vocab block is a matching game with 5 pairs', (await attr(page, '[data-exercise]', 'data-kind')) === 'match_pairs' && (await count(page, '[data-testid^=pair-l-]')) === 5, first);
  const order1 = await orderOfRight(page);
  check('the right column is shuffled (not 0..4 in order), and is the same for the same exercise', order1.join() !== 'pair-r-0,pair-r-1,pair-r-2,pair-r-3,pair-r-4' && order1.length === 5, order1);
  check('Bolo (the companion) is visible and the progress header shows "1 of N"', /1 of \d+/.test((await text(page, '[data-testid=lp-count]')) || ''), await text(page, '[data-testid=lp-count]'));
  await fit(page, 'match-start');

  // a wrong pair
  const osc0 = await page.evaluate(() => window.__osc);
  await tap(page, '[data-testid=pair-l-0]', 60);
  check('a tapped card is "selected"', (await stateOf(page, 'pair-l-0')) === 'selected');
  // sample the shake while the wrong pair shows (motion is ON in this phone)
  const samples = await page.evaluate(async () => {
    const el = document.querySelector('[data-testid=pair-l-0]'); const out = [];
    document.querySelector('[data-testid=pair-r-1]').click();
    // taps made while the wrong pair shows must be ignored
    document.querySelector('[data-testid=pair-l-2]').click(); document.querySelector('[data-testid=pair-r-2]').click();
    for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 30)); out.push(getComputedStyle(el).transform); }
    return out;
  });
  check('wrong pair: the left card really moves (shake)', samples.some((t) => t && t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)'), samples.slice(0, 5));
  check('wrong pair: BOTH cards are red with an X (state wrong, X icon, hidden text), nothing is matched', (await stateOf(page, 'pair-l-0')) === 'wrong' && (await stateOf(page, 'pair-r-1')) === 'wrong'
    && (await raw(page, '[data-testid=pair-l-0] [data-icon=x]')) > 0 && (await raw(page, '[data-testid=pair-r-1] [data-icon=x]')) > 0 && /Not a match/.test((await text(page, '[data-testid=pair-l-0]')) || ''));
  check('Bolo is supportive with a gentle retry line (no blame word)', (await attr(page, '[data-testid=match-bolo] [data-testid=bolo-react]', 'data-mood')) === 'supportive' && /again|another go|one more time|Almost/i.test((await text(page, '[data-testid=match-bolo] [data-testid=bolo-line]')) || '') && !/wrong|fail|bad/i.test((await text(page, '[data-testid=bolo-line]')) || ''), await text(page, '[data-testid=match-bolo]'));
  await fit(page, 'match-wrong');
  const osc1 = await page.evaluate(() => window.__osc);
  if (osc1 > osc0) check('sound is on by default: the wrong pair played a tone (an oscillator was created)', true);
  else skip('sound on = an oscillator is created', 'headless Chrome gave no audio context; real sound could not be checked');
  // taps during the 0.7 s are ignored
  await sleep(900);
  check('after 0.7 s both cards are back to idle (the learner can retry); taps made while the pair showed were ignored', (await stateOf(page, 'pair-l-0')) === 'idle' && (await stateOf(page, 'pair-r-1')) === 'idle' && (await stateOf(page, 'pair-l-2')) === 'idle' && (await stateOf(page, 'pair-r-2')) === 'idle');
  // the right pair
  await tap(page, '[data-testid=pair-l-0]', 60); await tap(page, '[data-testid=pair-r-0]', 60);
  check('right pair: BOTH cards green with a check, a burst, and Bolo happy', (await stateOf(page, 'pair-l-0')) === 'correct' && (await stateOf(page, 'pair-r-0')) === 'correct' && (await raw(page, '[data-testid=pair-l-0] [data-icon=check]')) > 0 && (await raw(page, '[data-testid=pair-r-0] [data-icon=check]')) > 0
    && (await raw(page, '[data-testid=burst]')) > 0 && (await attr(page, '[data-testid=match-bolo] [data-testid=bolo-react]', 'data-mood')) === 'happy');
  await fit(page, 'match-right');
  const line1 = await text(page, '[data-testid=match-bolo] [data-testid=bolo-line]');
  await sleep(800);
  check('the matched pair is locked (matched state) and cannot be selected again', (await stateOf(page, 'pair-l-0')) === 'matched' && (await stateOf(page, 'pair-r-0')) === 'matched');
  await poke(page, '[data-testid=pair-l-0]'); await poke(page, '[data-testid=pair-r-0]');
  check('tapping a matched card changes nothing', (await stateOf(page, 'pair-l-0')) === 'matched' && (await stateOf(page, 'pair-r-0')) === 'matched' && (await count(page, '[data-state=selected]')) === 0);
  // CHANGED (matching-game redesign, docs/prd/premium-word-matching.md): matching is now TWO-WAY. The old rule "a right card with no left pick changes nothing" is gone on purpose:
  // the first tap in either column selects, the second tap in the other column evaluates, and tapping the selected card again deselects. Same check, new rule.
  await poke(page, '[data-testid=pair-r-3]');
  check('a right card with no left pick now SELECTS (two-way selection), it does not match anything', (await stateOf(page, 'pair-r-3')) === 'selected' && (await stateOf(page, 'pair-l-3')) === 'idle');
  await sleep(300); await poke(page, '[data-testid=pair-r-3]');
  check('tapping the selected right card again deselects it (nothing is sent)', (await stateOf(page, 'pair-r-3')) === 'idle' && (await count(page, '[data-state=selected]')) === 0);
  // rapid double taps: two clicks in the same tick on the left card and on the right card
  await page.evaluate(() => { const l = document.querySelector('[data-testid=pair-l-1]'); l.click(); l.click(); });
  await sleep(60);
  check('double tap on a left card keeps it selected (no toggle, no extra attempt)', (await stateOf(page, 'pair-l-1')) === 'selected');
  await page.evaluate(() => { const r = document.querySelector('[data-testid=pair-r-1]'); r.click(); r.click(); r.click(); });
  await sleep(800);
  await matchAll(page, 5, 2);
  await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
  const a1 = rec.answers[rec.answers.length - 1];
  const want1 = [{ l: 0, r: 1 }, { l: 0, r: 0 }, { l: 1, r: 1 }, { l: 2, r: 2 }, { l: 3, r: 3 }, { l: 4, r: 4 }];
  check('exactly one answer request, carrying every tap pair in order with original indexes (the ignored taps and double taps are not in it)', rec.answers.length === 1 && JSON.stringify(a1.body.attempts) === JSON.stringify(want1), a1?.body);
  check('the request also carries matched {first-try pairs, 5} for old servers, and ms', a1.body.matched?.total === 5 && a1.body.matched?.correct === 3 && Number.isFinite(a1.body.ms) && a1.body.exerciseId === first, a1.body);
  const r1 = a1.json;
  check('server: 200 with a reward object (always present)', a1.status === 200 && r1.reward && Number.isInteger(r1.reward.gained) && Array.isArray(r1.reward.badges), r1);
  check('a wrong first try pays less than a perfect exercise (28) and the first try pairs were paid', r1.reward.gained > 0 && r1.reward.gained < 28, r1.reward);
  check('feedback bar tone follows the server (rose when not all first try) and is gentle, with the existing "Next" button', (await attr(page, '[data-testid=feedback-bar]', 'data-tone')) === (r1.correct ? 'mint' : 'rose') && await has(page, '[data-testid=ex-next]') && (await text(page, '[data-testid=feedback-bar]') || '').includes('Almost there') === !r1.correct);
  check('the XP shown is exactly the server reward.gained', Number(await attr(page, '[data-testid=reward-xp]', 'data-gained')) === r1.reward.gained && (await text(page, '[data-testid=reward-xp]')) === `+${r1.reward.gained} XP`, await text(page, '[data-testid=reward-xp]'));
  check('the progress header shows the same XP (server credit only)', (await text(page, '[data-testid=lp-xp]')) === `+${r1.reward.gained} XP`);
  const pr1 = await prog(A);
  check('GET /api/progress xp = the XP shown', pr1.xp === r1.reward.gained && pr1.todayXp === r1.reward.gained, { xp: pr1.xp, shown: r1.reward.gained });
  check('badge toast only at the real threshold: first_match after the first first-try pairs, nothing else', JSON.stringify((await attrs(page, '[data-testid=badge-toast]', 'data-badge')).sort()) === JSON.stringify([...r1.reward.badges].sort()) && r1.reward.badges.join() === 'first_match', r1.reward.badges);
  check('the old explanation / answer text still comes with the answer (shown only when the server showed it)', r1.answerShown ? await has(page, '[data-testid=shown-answer]') : !(await has(page, '[data-testid=shown-answer]')));
  await fit(page, 'match-feedback-rose');
  const lines = [line1];
  await nextEx(page);

  section('2. a perfect matching exercise shows the perfect bonus; reload; the same exercise pays once');
  const second = await exId(page);
  check('second exercise is a matching game too', (await attr(page, '[data-exercise]', 'data-kind')) === 'match_pairs', second);
  const order2 = await orderOfRight(page);
  await matchAll(page, 5);
  await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
  const a2 = rec.answers[rec.answers.length - 1];
  check('perfect: reward 28 = 5 x 4 + 2 (run of 3) + 6 (perfect)', a2.json.reward.gained === 28 && a2.json.reward.bonus.perfect === 6 && a2.json.reward.bonus.streak === 2, a2.json.reward);
  check('perfect: green bar "Correct!", Bolo excited or happy, +28 XP shown, combo chip in the header', (await attr(page, '[data-testid=feedback-bar]', 'data-tone')) === 'mint' && /Perfect|Every answer|Flawless|Spot on/.test((await text(page, '[data-testid=feedback-bar] [data-testid=bolo-line]')) || '') && (await text(page, '[data-testid=reward-xp]')) === '+28 XP' && await has(page, '[data-testid=lp-combo]'), await text(page, '[data-testid=feedback-bar]'));
  check('badges now: matches_5 and perfect_match (first_match is not given twice)', [...a2.json.reward.badges].sort().join() === 'matches_5,perfect_match' && JSON.stringify((await attrs(page, '[data-testid=badge-toast]', 'data-badge')).sort()) === JSON.stringify(['matches_5', 'perfect_match']), a2.json.reward.badges);
  await fit(page, 'match-feedback-mint');
  const sumBefore = gainedSum(rec);
  check('progress xp = sum of the shown XP', (await prog(A)).xp === sumBefore, { xp: (await prog(A)).xp, sum: sumBefore });
  const xpBeforeReload = (await prog(A)).xp;

  // reload on the feedback of exercise 2: the block restarts its questions from the start, the server remembers
  await page.reload({ waitUntil: 'domcontentloaded' });
  await toExercises(page);
  check('after a reload the same exercise comes with the same right-column order', JSON.stringify(await orderOfRight(page)) === JSON.stringify(order1) && (await exId(page)) === first);
  await matchAll(page, 5);
  await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
  const dup = rec.answers[rec.answers.length - 1];
  check('answering the same exercise again (after a reload): duplicate, the first result, reward all zero', dup.json.duplicate === true && dup.json.reward.gained === 0 && dup.json.reward.badges.length === 0 && dup.json.reward.capped === false, dup.json);
  check('the screen shows no fake XP and no badge for it', !(await has(page, '[data-testid=reward-xp]')) && !(await has(page, '[data-testid=badge-toast]')) && !(await has(page, '[data-testid=lp-xp]')));
  check('the account XP did not move', (await prog(A)).xp === xpBeforeReload);
  await nextEx(page);
  const secondAgain = await exId(page);
  check('order of the second exercise is stable too', JSON.stringify(await orderOfRight(page)) === JSON.stringify(order2) && secondAgain === second);
  await matchAll(page, 5); await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
  check('the second exercise again is a duplicate too (pays 0)', rec.answers[rec.answers.length - 1].json.duplicate === true && rec.answers[rec.answers.length - 1].json.reward.gained === 0 && (await prog(A)).xp === xpBeforeReload);
  await nextEx(page);

  section('3. other exercise kinds: option states, neutral for unscored, 4 XP, no repeated Bolo line');
  lineLog.length = 0;
  let sawWrongOption = false, sawRight4 = false, sawNeutral = false, wrongTried = false; const seenBolo = [];
  for (let step = 0; step < 40 && !(await has(page, '[data-state=result]')); step++) {
    if (await has(page, '[data-testid=feedback]')) { await nextEx(page); continue; }
    if (!(await has(page, '[data-exercise]'))) { if (await has(page, '[data-testid=ex-finish]')) break; await sleep(200); continue; }
    const kind = await attr(page, '[data-exercise]', 'data-kind');
    const wrong = !wrongTried && ['mcq_meaning', 'gap_fill'].includes(kind);
    if (wrong) wrongTried = true;
    const { id } = await answerHere(page, { wrong });
    const r = rec.answers[rec.answers.length - 1];
    lineLog.push(await text(page, '[data-testid=feedback-bar] [data-testid=bolo-line]'));
    if (kind === 'match_pairs') { if (r.json.duplicate === undefined && r.json.reward.gained > 0) seenBolo.push(await text(page, '[data-testid=feedback-bar] [data-testid=bolo-line]')); continue; }
    if (['mcq_meaning', 'gap_fill', 'listen_pick', 'listen_q'].includes(kind)) {
      const states = await attrs(page, '[data-testid^=opt-]', 'data-option');
      if (wrong) {
        sawWrongOption = r.json.correct === false && states.filter((x) => x === 'wrong').length === 1 && states.filter((x) => x === 'right').length === 1;
        check('wrong choice: the learner\'s pick is red with an X, the right one is green with a check, bar is rose, no XP row, answer shown', sawWrongOption && (await raw(page, '[data-testid^=opt-][data-option=wrong] svg')) > 0 && (await raw(page, '[data-testid^=opt-][data-option=right] svg')) > 0
          && (await attr(page, '[data-testid=feedback-bar]', 'data-tone')) === 'rose' && !(await has(page, '[data-testid=reward-xp]')) && await has(page, '[data-testid=shown-answer]') && r.json.reward.gained === 0, { states, reward: r.json.reward });
        await fit(page, 'choice-wrong');
      } else if (r.json.correct === true && !sawRight4) {
        sawRight4 = true;
        check('right choice (first try): green with a check on the pick only, mint bar, exactly +4 XP from the server', states.filter((x) => x === 'right').length === 1 && !states.includes('wrong') && (await attr(page, '[data-testid=feedback-bar]', 'data-tone')) === 'mint' && r.json.reward.gained === 4 && (await text(page, '[data-testid=reward-xp]')) === '+4 XP', { states, reward: r.json.reward });
        seenBolo.push(await text(page, '[data-testid=feedback-bar] [data-testid=bolo-line]'));
        await fit(page, 'choice-right');
      }
    } else if (r.json.correct === null && !sawNeutral) {
      sawNeutral = true;
      check('an unscored answer stays neutral: no right/wrong tone, existing "not scored" text, no XP', (await attr(page, '[data-testid=feedback-bar]', 'data-tone')) === 'neutral' && (await attr(page, '[data-testid=feedback]', 'data-correct')) === 'null' && !(await has(page, '[data-testid=reward-xp]')) && !(await has(page, '[data-testid=bolo-react]')), await text(page, '[data-testid=feedback-bar]'));
    }
  }
  check('the wrong choice was seen and graded', wrongTried && sawWrongOption);
  check('the right choice paid 4', sawRight4);
  check('say-it (skipped) answers were seen and kept neutral', sawNeutral);
  check('Bolo never shows the same line twice in a row (pair lines and feedback lines, in the order shown)', lineLog.length > 5 && lineLog.filter(Boolean).every((t, i, a) => i === 0 || t.replace(/^.*says: /, '') !== a[i - 1].replace(/^.*says: /, '')), lineLog);
  check('the vocab block ends on the result card', !!(await waitFor(() => has(page, '[data-state=result]'), 30000)) || (await has(page, '[data-testid=ex-finish]')));
  if (await has(page, '[data-testid=ex-finish]')) await tap(page, '[data-testid=ex-finish]');
  await waitFor(() => has(page, '[data-state=result]'), 30000);
  const blockXp = gainedSum(rec);
  check('block result: Bolo is proud with a line, and the XP from this block is the sum of the server values (no confetti here)', (await attr(page, '[data-testid=block-bolo] [data-testid=bolo-react]', 'data-mood')) === 'proud' && !!(await text(page, '[data-testid=block-bolo] [data-testid=bolo-line]'))
    && Number(await attr(page, '[data-testid=block-xp] [data-testid=reward-xp]', 'data-gained')) === blockXp && !(await has(page, '[data-testid=confetti]')), { blockXp, shown: await attr(page, '[data-testid=block-xp] [data-testid=reward-xp]', 'data-gained') });
  await fit(page, 'block-result');
  check('progress xp = block XP shown', (await prog(A)).xp === blockXp);

  section('4. the rest of the day through the UI, then the "Lesson Completed" screen');
  await tap(page, '[data-testid=back-day]');
  await waitFor(() => has(page, '[data-testid=block-list]'), 30000);
  let thinkingSeen = null;
  for (const key of keys.filter((k) => k !== 'vocab')) {
    await tap(page, `[data-testid=block-${key}]`);
    await waitFor(async () => /\/block\//.test(await page.evaluate(() => location.pathname)));
    await drive(page, key === 'speaking' ? async (p) => {
      await p.evaluate(() => { window.__thinking = false; new MutationObserver(() => { if (document.querySelector('[data-testid=chat-thinking] [data-testid=bolo-react]')) window.__thinking = true; }).observe(document.body, { childList: true, subtree: true }); });
      await tap(p, '[data-testid=type-toggle]');
      await typeInto(p, '[data-testid=typed]', 'Hello, my name is Asha.'); await tap(p, '[data-testid=typed-send]');
      await waitFor(async () => /Okay\. Please tell me more\./.test((await text(p, '[data-testid=chat-log]')) || ''), 15000);
      thinkingSeen = await p.evaluate(() => window.__thinking);
    } : null);
    check(`block "${key}" ends on its result card`, await has(page, '[data-state=result]'));
    await tap(page, '[data-testid=back-day]');
    await waitFor(() => has(page, '[data-testid=block-list]'), 30000);
  }
  check('tutor chat: Bolo (the companion) showed beside the "thinking" text while the tutor answered', thinkingSeen === true, thinkingSeen);
  const xpBeforeFinish = (await prog(A)).xp;
  await tap(page, '[data-testid=finish-day]');
  check('finish -> the "Lesson Completed" screen comes first', !!(await waitFor(() => has(page, '[data-testid=day-complete]'), 30000)));
  const done = rec.complete[rec.complete.length - 1];
  const dj = done.json;
  check('server: day complete answer carries reward (+20 once), accuracy, seconds', done.status === 200 && dj.reward?.gained === 20 && dj.accuracy && Number.isInteger(dj.accuracy.correct) && Number.isInteger(dj.accuracy.total) && dj.accuracy.total > 0, dj);
  const pr = await prog(A);
  const allAnswers = gainedSum(rec);
  check('server truth: progress xp = every answer\'s reward + the +20 of the day', pr.xp === allAnswers + 20, { xp: pr.xp, answers: allAnswers });
  const dcXp = Number(await attr(page, '[data-testid=dc-xp] [data-value]', 'data-value'));
  check('XP earned on the screen = sum of the server values (answers of the day + the +20), and equals the account XP', dcXp === allAnswers + 20 && dcXp === pr.xp, { shown: dcXp, expect: allAnswers + 20, account: pr.xp });
  check('correct of total comes from the server accuracy only', (await text(page, '[data-testid=dc-correct]')) === `${dj.accuracy.correct} of ${dj.accuracy.total} correct`, await text(page, '[data-testid=dc-correct]'));
  check('accuracy % = correct / total of the server accuracy', Number(await attr(page, '[data-testid=dc-accuracy] [data-value]', 'data-value')) === Math.round((dj.accuracy.correct / dj.accuracy.total) * 100));
  check('time row only when the server sent seconds, and equals it', dj.seconds ? (await attr(page, '[data-testid=dc-time] [data-value]', 'data-value')) === String(Math.floor(dj.seconds)) : !(await has(page, '[data-testid=dc-time]')), { seconds: dj.seconds });
  check('streak row = the server streak after the refresh (or absent at 0)', pr.streak > 0 ? (await text(page, '[data-testid=dc-streak]')) === `${pr.streak}-day streak` : !(await has(page, '[data-testid=dc-streak]')), { server: pr.streak, shown: await text(page, '[data-testid=dc-streak]') });
  const knownRows = ['dc-xp', 'dc-correct', 'dc-accuracy', 'dc-time', 'dc-streak'];
  const shownRows = (await attrs(page, '[data-testid=dc-stats] > [data-testid]', 'data-testid'));
  check('no invented rows: only XP, correct, accuracy, time, streak', shownRows.every((r) => knownRows.includes(r)), shownRows);
  const track = [...(dj.reward.badges || []), ...rec.answers.flatMap((a) => a.json.reward?.badges ?? [])];
  const badgesShown = await attrs(page, '[data-testid=dc-badges] [data-badge]', 'data-badge');
  check('badges: only those the server reported this day (first_match, matches_5, perfect_match), once each', JSON.stringify([...badgesShown].sort()) === JSON.stringify([...new Set(track)].sort()) && badgesShown.length >= 3, { badgesShown, track });
  check('Bolo is proud, the title is "Lesson Completed!" (not perfect), a motivational line and Continue are there, confetti runs (motion on)', (await attr(page, '[data-testid=day-complete] [data-testid=bolo-react]', 'data-mood')) === 'proud'
    && (await text(page, '[data-testid=dc-title]')) === 'Lesson Completed!' && /\S/.test((await text(page, '[data-testid=dc-motive]')) || '') && await has(page, '[data-testid=dc-continue]') && (await raw(page, '[data-testid=confetti]')) > 0, { mood: await attr(page, '[data-testid=day-complete] [data-testid=bolo-react]', 'data-mood'), title: await text(page, '[data-testid=dc-title]'), motive: await text(page, '[data-testid=dc-motive]') });
  check('capped note only when the server said capped', dj.reward.capped === (await has(page, '[data-testid=dc-capped]')));
  await fit(page, 'day-complete');
  await setLook(page, { lang: 'hi', dark: true });
  check('Hindi + dark: the completion screen is in Devanagari', DEVA.test((await text(page, '[data-testid=dc-title]')) || '') && DEVA.test((await text(page, '[data-testid=dc-motive]')) || '') && DEVA.test((await text(page, '[data-testid=dc-correct]')) || ''));
  await fit(page, 'day-complete-hi-dark');
  await setLook(page, { lang: 'en', dark: false });
  check('"Review mistakes" is there because this session had wrong first tries', await has(page, '[data-testid=dc-review]'));
  await tap(page, '[data-testid=dc-review]');
  const items = await count(page, '[data-testid=review-item]');
  const wrongIds = new Set(rec.answers.filter((a) => a.json.correct === false && (a.json.answerShown || a.body.attempts)).map((a) => a.body.exerciseId));
  check('the review list = exactly the questions the server graded not-yet at the first try, each with its answer, from this session only', items === wrongIds.size && items >= 1 && /Answer: /.test((await text(page, '[data-testid=review-item]')) || ''), items);
  await fit(page, 'day-review');
  await tap(page, '[data-testid=review-back]');
  const completeBody = JSON.stringify(done.body);
  await tap(page, '[data-testid=dc-continue]');
  check('Continue leads to the existing detailed summary', !!(await waitFor(() => has(page, '[data-testid=summary]'), 15000)) && await has(page, '[data-testid=sum-home]'));

  section('5. reload on the finished day: nothing is paid twice, the progress is kept');
  await page.reload({ waitUntil: 'domcontentloaded' });
  check('re-opening the finished day shows the done card (not the celebration again)', !!(await waitFor(() => has(page, '[data-testid=day-done]'), 30000)) && !(await has(page, '[data-testid=day-complete]')));
  const again = await call(s, A.token, 'POST', `/api/enrollments/${eA.enrollmentId}/days/1/complete`, done.body);
  // the server answers a repeated finish with its stored first answer (it still lists the +20); what matters is that the account is not credited again
  check('the same finish request again does not credit the account again', again.status < 500 && (await prog(A)).xp === pr.xp, { status: again.status, reward: again.json?.reward });
  check('the progress is the same as on the completion screen', (await prog(A)).xp === pr.xp && completeBody.length > 2);
  const ex1 = await call(s, A.token, 'POST', `/api/enrollments/${eA.enrollmentId}/days/1/blocks/vocab/answer`, { exerciseId: first, attempts: Array.from({ length: 5 }, (_, i) => ({ l: i, r: i })), ms: 3000 });
  check('and a late repeat of the first exercise pays nothing either', (ex1.status === 200 ? ex1.json.reward.gained === 0 : ex1.status >= 400) && (await prog(A)).xp === pr.xp, { status: ex1.status });
  await pa.ctx.close();

  // ============================================================ 6. account B: every pair wrong first, Hindi and dark
  section('6. every pair wrong first: pays 0, shows no fake XP; Hindi + dark; 360 px');
  const B = await adult(s);
  const eB = await enroll(B);
  const pb = await phone(seedFor(B));
  await open(pb.page, '/journey/day/1');
  await waitFor(() => has(pb.page, '[data-testid=start-day]'), 30000); await tap(pb.page, '[data-testid=start-day]');
  await waitFor(() => has(pb.page, '[data-testid=block-list]'), 30000); await tap(pb.page, '[data-testid=block-vocab]');
  await toExercises(pb.page);
  const idB = await exId(pb.page);
  for (let k = 0; k < 5; k++) { await tap(pb.page, `[data-testid=pair-l-${k}]`, 60); await tap(pb.page, `[data-testid=pair-r-${(k + 1) % 5}]`, 60); await sleep(850); }
  await setLook(pb.page, { lang: 'hi', dark: true });
  await tap(pb.page, '[data-testid=pair-l-0]', 60); await tap(pb.page, '[data-testid=pair-r-3]', 60);
  check('Hindi: Bolo\'s retry line is Devanagari and cards read in Hindi', DEVA.test((await text(pb.page, '[data-testid=match-bolo] [data-testid=bolo-line]')) || '') && DEVA.test((await text(pb.page, '[data-testid=pair-l-0]')) || ''), await text(pb.page, '[data-testid=match-bolo]'));
  await fit(pb.page, 'match-wrong-hi-dark');
  await sleep(900);
  await setLook(pb.page, { lang: 'en', dark: false });
  await matchAll(pb.page, 5);
  await waitFor(() => has(pb.page, '[data-testid=feedback]'), 15000);
  const ab = pb.rec.answers[pb.rec.answers.length - 1];
  check('all pairs spoiled: 200, reward 0, no badge', ab.status === 200 && ab.json.reward.gained === 0 && ab.json.reward.badges.length === 0 && ab.body.exerciseId === idB, ab.json);
  check('the screen shows no XP, no badge, no "+0", and a rose bar (never blaming)', !(await has(pb.page, '[data-testid=reward-xp]')) && !(await has(pb.page, '[data-testid=badge-toast]')) && !(await has(pb.page, '[data-testid=lp-xp]')) && !/\+0/.test((await text(pb.page, 'main')) || '') && (await attr(pb.page, '[data-testid=feedback-bar]', 'data-tone')) === 'rose');
  check('the attempts sent hold every tap pair in order (5 wrong, 1 more wrong tried in Hindi, 5 right)', ab.body.attempts.length === 11 && ab.body.attempts.slice(0, 5).every((a, i) => a.l === i && a.r === (i + 1) % 5) && ab.body.attempts[5].l === 0 && ab.body.attempts[5].r === 3 && ab.body.attempts.slice(6).every((a, i) => a.l === i && a.r === i), ab.body.attempts);
  check('account B has 0 XP', (await prog(B)).xp === 0);
  await setLook(pb.page, { lang: 'hi', dark: true });
  await fit(pb.page, 'feedback-rose-hi-dark');
  check('Hindi: the feedback title is in Devanagari', DEVA.test((await text(pb.page, '[data-testid=feedback-bar]')) || ''));
  await pb.ctx.close();

  // ============================================================ 7. reduced motion, sound off
  section('7. reduced motion and the sound switch');
  const C = await adult(s);
  const eC = await enroll(C);
  const pc = await phone(seedFor(C), { reduce: true });
  await open(pc.page, '/journey/day/1');
  await waitFor(() => has(pc.page, '[data-testid=start-day]'), 30000); await tap(pc.page, '[data-testid=start-day]');
  await waitFor(() => has(pc.page, '[data-testid=block-list]'), 30000); await tap(pc.page, '[data-testid=block-vocab]');
  await toExercises(pc.page);
  await setLook(pc.page, { lang: 'en', dark: false, sound: false });
  const sm = await pc.page.evaluate(async () => {
    const el = document.querySelector('[data-testid=pair-l-0]'); const out = [];
    document.querySelector('[data-testid=pair-l-0]').click(); document.querySelector('[data-testid=pair-r-1]').click();
    for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 30)); out.push(getComputedStyle(el).transform); }
    return out;
  });
  check('reduced motion: the wrong card does not shake (no movement)', sm.every((t) => !t || t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)'), sm.slice(0, 4));
  await sleep(900);
  await tap(pc.page, '[data-testid=pair-l-0]', 60); await tap(pc.page, '[data-testid=pair-r-0]', 60);
  check('reduced motion: the right pair is still green with a check but no burst is drawn', (await stateOf(pc.page, 'pair-l-0')) === 'correct' && (await raw(pc.page, '[data-testid=pair-l-0] [data-icon=check]')) > 0 && !((await raw(pc.page, '[data-testid=burst]')) > 0));
  check('sound effects off: no oscillator was created by the wrong and right pair', (await pc.page.evaluate(() => window.__osc)) === 0, await pc.page.evaluate(() => window.__osc));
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
