// FEAT-022 Part 2: FSRS spaced review for word cards and mistakes (docs/features/FEAT-022-phase3-advanced.md).
// Run: node qa/v8-srs.mjs
// 1. Unit: src/lib/srs.ts (transpiled on the fly; it has no imports): first reviews, growing intervals, lapses, the old
//    box migration, graduation, junk input.
// 2. Server: cleanUserData keeps the FSRS card of a word, a miss and a fix (and cuts bad ones); a cloud round trip on its
//    own API (port 8955) gives them back.
// 3. Phone (Vite on 8956, a harness with the store exposed): an old saved store (box cards, misses without cards) is
//    migrated on load with due times kept; a talk's corrections become fix cards; "Fix my mistakes" plays due lesson
//    items AND corrected sentences, schedules right ones for later and keeps wrong ones due; a not-due item is not shown.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import ts from 'typescript';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8955, WEB_PORT = 8956;
const API = `http://127.0.0.1:${API_PORT}`, WEB = `http://127.0.0.1:${WEB_PORT}`;
const HARNESS = path.join(APP, 'qa', '_v8-srs-harness');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v8srs-'));
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 700)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);
const DAY = 86400000;

// ---------------------------------------------------------------- 1. unit
section('unit: src/lib/srs.ts');
const out = path.join(tmp, 'srs.mjs');
fs.writeFileSync(out, ts.transpileModule(fs.readFileSync(path.join(APP, 'src/lib/srs.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText);
const S = await import(pathToFileURL(out).href);
const t0 = Date.UTC(2026, 11, 1, 6);
const c1 = S.review(null, 3, t0);
check('new card + good: due in about 3 days, state review', c1.state === 2 && Math.round((c1.due - t0) / DAY) === 3 && c1.reps === 1, c1);
const c1e = S.review(null, 4, t0);
check('new card + easy: much later than good', c1e.due - t0 > 10 * DAY, (c1e.due - t0) / DAY);
const c1a = S.review(null, 1, t0);
check('new card + again: due in 1 minute, learning, no lapse counted', c1a.state === 1 && c1a.due - t0 === 60000 && c1a.lapses === 0, c1a);
let c = c1; const gaps = [];
for (let i = 0; i < 4; i++) { const at = c.due; c = S.review(c, 3, at); gaps.push(Math.round((c.due - at) / DAY)); }
check('each right answer on time waits longer (growing intervals)', gaps.every((g, i) => i === 0 || g > gaps[i - 1]) && gaps[0] >= 8, gaps);
check('stays under the 365-day cap', gaps.every((g) => g <= 365));
const lapsed = S.review(c, 1, c.due);
check('a review card answered wrong: due in 10 minutes, stability falls, one lapse', lapsed.due - c.due === 600000 && lapsed.s < c.s && lapsed.lapses === 1 && lapsed.state === 1, lapsed);
const hard = S.review(c1, 2, c1.due), good = S.review(c1, 3, c1.due);
check('hard comes back sooner than good', hard.due < good.due, { hard: (hard.due - c1.due) / DAY, good: (good.due - c1.due) / DAY });
const same = S.review(c1, 3, t0 + 3600000);
check('reviewed again the same day: only a small step', same.s < c1.s * 2 && same.s > c1.s * 0.9, { before: c1.s, after: same.s });
// graduation of a mistake: right answers on time until stable for 21 days
let m = S.review(null, 3, t0); let rounds = 1;
while (!S.graduated(m) && rounds < 10) { m = S.review(m, 3, m.due); rounds++; }
check('a mistake answered right on time graduates in 3-5 rounds', S.graduated(m) && rounds >= 3 && rounds <= 5, { rounds, s: m.s });
check('a card that was just failed never graduates', !S.graduated(lapsed));
// the old boxes
const b0 = S.fromBox(0, t0, t0, t0);
check('old box 0 never reviewed = new card, due kept', b0.state === 0 && b0.due === t0, b0);
const b3 = S.fromBox(3, t0 + 2 * DAY, t0 - 20 * DAY, t0);
check('old box 3 = stability 7 days, review state, due kept, last guessed 7 days before due', b3.state === 2 && b3.s === 7 && b3.due === t0 + 2 * DAY && b3.last === t0 - 5 * DAY && b3.reps === 3, b3);
const b0f = S.fromBox(0, t0 + 60000, t0 - DAY, t0);
check('old box 0 after a wrong answer = learning', b0f.state === 1, b0f);
check('migrated card reviews like any card', S.review(b3, 3, b3.due).due > b3.due + 7 * DAY);
check('boxOf maps stability back to the old boxes', S.boxOf(0.5, 2) === 0 && S.boxOf(3, 2) === 2 && S.boxOf(30, 2) === 5 && S.boxOf(9, 0) === 0);
check('junk: cleanCard rejects non-cards, clamps the rest', S.cleanCard(null) === null && S.cleanCard({ s: 'x', due: 1 }) === null && S.cleanCard({ s: -5, due: 5, d: 99, state: 7 }).d === 10 && S.cleanCard({ s: -5, due: 5 }).s === 0 && S.cleanCard({ s: 1, due: 5, state: 7 }).state === 0);
check('junk grade is treated as good, a broken card as new', S.review({ s: 'bad' }, 9, t0).state === 2);
check('retrievability is 90% after s days', Math.abs(S.retrievability(10, 10) - 0.9) < 1e-9);

// ---------------------------------------------------------------- 2. server
section('server: cleanUserData keeps FSRS cards and fixes');
process.env.DATA_DIR = path.join(tmp, 'unitdata'); fs.mkdirSync(process.env.DATA_DIR);
const { cleanUserData } = await import(pathToFileURL(path.join(APP, 'server/userdata.js')).href);
const card = { s: 7.2, d: 5.1, reps: 3, lapses: 1, last: t0, due: t0 + 7 * DAY, state: 2 };
const cleaned = cleanUserData({
  vocab: [{ id: 'v1', word: 'chai', meaning: 'tea', example: '', lang: 'en', box: 3, due: card.due, added: t0 - DAY, srs: card }, { id: 'v2', word: 'old', box: 1, due: t0, added: t0, srs: { s: 'no' } }],
  course: { v: 1, chosen: true, done: {}, talks: {}, misses: [{ l: 'u01l1', i: 'hello', at: t0, c: card }, { l: 'u01l1', i: 'hello', at: t0 - 5, c: { ...card, last: t0 + 5 } }, { l: 'u01l2', i: 'bye', at: t0 }] },
  fixes: [{ id: 'f1', wrong: 'I goed', right: 'I went', note: 'past of go', at: t0, c: card, extra: 'x' }, { id: 'f2', right: '   ' }, { id: 5, right: 'x' }],
});
check('word card keeps its srs card', JSON.stringify(cleaned.vocab[0].srs) === JSON.stringify(card), cleaned.vocab[0]);
check('a broken srs card is dropped, the word kept (old box)', cleaned.vocab[1].srs === undefined && cleaned.vocab[1].box === 1);
check('misses: the copy reviewed last wins with its card; an old miss without a card stays', cleaned.course.misses.length === 2 && cleaned.course.misses.find((x) => x.i === 'hello').c.last === t0 + 5 && !cleaned.course.misses.find((x) => x.i === 'bye').c, cleaned.course.misses);
check('fixes: kept with card, unknown keys and broken fixes dropped', cleaned.fixes.length === 1 && cleaned.fixes[0].right === 'I went' && cleaned.fixes[0].c.s === 7.2 && !('extra' in cleaned.fixes[0]), cleaned.fixes);

const kids = [];
const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, NODE_ENV: '', BOLO_TEST_LLM: 'stub', AGE_GATE: '0', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' }));
const stop = () => { for (const k of kids) { try { k.kill(); } catch { /* gone */ } } };
process.on('exit', stop);
for (let i = 0; i < 80; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500) break; } catch { /* not yet */ } await sleep(300); }
const json = (r) => r.json();
const mobile = '9000082001';
const sent = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
const { token } = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: sent.devCode, ...(sent.sid ? { sid: sent.sid } : {}) }) }).then(json);
const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const put = await fetch(`${API}/api/me/data`, { method: 'PUT', headers: auth, body: JSON.stringify({ baseRev: 0, data: { vocab: [{ id: 'v1', word: 'chai', meaning: 'tea', example: '', lang: 'en', box: 3, due: card.due, added: t0, srs: card }], fixes: [{ id: 'f1', wrong: 'I goed', right: 'I went', note: '', at: t0, c: card }] } }) });
const got = await fetch(`${API}/api/me/data`, { headers: auth }).then(json);
check('cloud round trip keeps the word card and the fix with their FSRS cards', put.ok && got.data.vocab[0].srs?.s === 7.2 && got.data.fixes[0].c?.due === card.due, got.data);

// ---------------------------------------------------------------- 3. phone
section('phone: migration on load, corrections become fixes, "Fix my mistakes" with FSRS');
fs.mkdirSync(HARNESS, { recursive: true });
fs.writeFileSync(path.join(HARNESS, 'index.html'), `<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>srs harness</title></head><body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>`);
fs.writeFileSync(path.join(HARNESS, 'main.tsx'), `import '@/index.css';
import { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { useStore } from '@/lib/store';
(window as unknown as { __store: typeof useStore }).__store = useStore;
const Lesson = lazy(() => import('@/screens/Lesson'));
const LearnPath = lazy(() => import('@/screens/LearnPath'));
const q = new URLSearchParams(location.search);
function Left() { const l = useLocation(); return <div data-left={l.pathname}>left</div>; }
ReactDOM.createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={[q.get('p') || '/learn']}><div id="stage" className="relative w-full bg-bg page-bg" style={{ height: '100vh' }}><Suspense fallback={null}><Routes>
    <Route path="/learn" element={<LearnPath />} /><Route path="/learn/:lessonId" element={<Lesson />} /><Route path="*" element={<Left />} />
  </Routes></Suspense></div></MemoryRouter>);
`);
const cfgFile = path.join(APP, 'node_modules', '.bolo-v8srs-vite.config.mjs');
fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)} } } } });`);
kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) break; } catch { /* not yet */ } await sleep(500); }
let browser;
try {
  browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-sandbox'] });
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = new URL(req.url()); if (u.pathname === '/api/tts') return req.respond({ status: 200, contentType: 'text/html', body: '' }).catch(() => {}); req.continue().catch(() => {}); });
  const now = Date.now();
  // an OLD saved store: box cards without srs, misses without cards; one miss already scheduled far ahead (not due)
  const seed = { token, phone: mobile, guest: false, onboarded: true, name: 'Tester', learnLang: 'en', explainLang: 'en', xpImported: true, settings: { theme: 'light', haptics: false, speed: 1 },
    vocab: [{ id: 'a', word: 'chai', meaning: 'tea', example: '', lang: 'en', box: 3, due: now + 2 * DAY, added: now - 30 * DAY }, { id: 'b', word: 'roti', meaning: 'bread', example: '', lang: 'en', box: 0, due: now - 1000, added: now - 1000 }],
    course: { v: 1, chosen: true, done: { u01l1: { stars: 2, perfect: false, at: now - DAY, secs: 100 } }, talks: {}, misses: [
      { l: 'u01l1', i: 'hello', at: now - 5000 },
      { l: 'u01l1', i: 'thank-you', at: now - 9000, c: { s: 9, d: 5, reps: 2, lapses: 0, last: now - DAY, due: now + 8 * DAY, state: 2 } }] } };
  // the phone has no microphone: say steps become "Listen and repeat"
  await page.evaluateOnNewDocument((seed) => {
    try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); } catch { /* none */ }
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed);
  await page.goto(`${WEB}/qa/_v8-srs-harness/index.html?p=/learn`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__store, { timeout: 30000 });
  const st0 = await page.evaluate(() => { const s = window.__store.getState(); return { vocab: s.vocab, misses: s.course.misses, fixes: s.fixes }; });
  check('old box 3 card migrated on load: srs stability 7, due kept', st0.vocab[0].srs?.s === 7 && st0.vocab[0].srs.state === 2 && st0.vocab[0].due === now + 2 * DAY, st0.vocab[0]);
  check('old box 0 card migrated as new', st0.vocab[1].srs?.state === 0, st0.vocab[1]);
  check('old store has no fixes: empty list (not undefined)', Array.isArray(st0.fixes) && st0.fixes.length === 0);
  // a talk with two corrections (one repeated) is saved
  await page.evaluate(() => window.__store.getState().addSession({ id: 's1', date: Date.now(), seconds: 90, companionId: 'kai', topic: 'day', kind: 'chat', xp: 10, transcript: [
    { role: 'assistant', content: 'How was your day?' },
    { role: 'user', content: 'I goed to market', correction: { wrong: 'I goed', right: 'I went to the market', note: 'went is the past of go' } },
    { role: 'user', content: 'yesterday I goed again', correction: { wrong: 'I goed', right: 'I went to the market.', note: '' } },
    { role: 'user', content: 'she don\'t like it', correction: { wrong: 'she don\'t', right: 'She doesn\'t like it', note: 'she + doesn\'t' } }] }));
  const fx = await page.evaluate(() => window.__store.getState().fixes);
  check('two corrections become fix cards (the repeat is not added twice), first due tomorrow', fx.length === 2 && fx.every((f) => f.c && f.c.due > Date.now() + 86000000), fx);
  // make them due now (as if a day passed) and review
  await page.evaluate(() => { const s = window.__store.getState(); s.set({ fixes: s.fixes.map((f) => ({ ...f, c: { ...f.c, due: Date.now() - 1000 } })) }); });
  const btn = await page.waitForSelector('[data-act="fix-mistakes"]', { timeout: 15000 }).then((b) => b.evaluate((x) => x.getAttribute('data-misses'))).catch(() => null);
  check('the path counts only what is due: 1 lesson item + 2 corrections (the scheduled one is not counted)', btn === '3', btn);
  await page.click('[data-act="fix-mistakes"]');
  await page.waitForFunction(() => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'playing', { timeout: 20000 });
  const steps = [];
  for (let n = 0; n < 40; n++) {
    const s = await page.evaluate(() => { const el = document.querySelector('[data-step]'); return el ? { kind: el.getAttribute('data-step'), item: el.getAttribute('data-item') } : null; });
    if (!s) { if (await page.evaluate(() => document.querySelector('[data-lesson-stage]')?.getAttribute('data-lesson-stage') === 'done')) break; await sleep(200); continue; }
    const key = `${s.kind}:${s.item}`;
    if (steps.at(-1) !== key) steps.push(key);
    if (s.kind === 'pick') { await page.click(`[data-choice="${s.item}"]`).catch(() => {}); await page.waitForSelector('[data-step] [data-act="continue"]', { timeout: 5000 }).catch(() => {}); }
    if (s.kind === 'fix') {
      const shown = await page.evaluate(() => ({ wrong: !!document.querySelector('[data-fix-wrong] .line-through'), text: document.querySelector('[data-step] p[lang]')?.textContent }));
      if (!steps.includes('fixshown')) { steps.push('fixshown'); check('a fix step shows the wrong version struck through and the right one as the target', shown.wrong && /went to the market|doesn't like it/i.test(shown.text || ''), shown); }
    }
    if (s.kind === 'recap') { await page.click('[data-act="finish"]').catch(() => {}); await sleep(400); continue; }
    await page.click('[data-step] [data-act="continue"]').catch(() => {}); await sleep(250);
  }
  const real = steps.filter((x) => x !== 'fixshown');
  check('the round = the due lesson item (pick + say hello) then the 2 corrections, then recap; the scheduled item is not there', real[0] === 'pick:hello' && real[1] === 'say:hello' && real.filter((x) => x.startsWith('fix:')).length === 2 && !real.some((x) => x.includes('thank-you')) && real.at(-1).startsWith('recap'), real);
  const st1 = await page.evaluate(() => { const s = window.__store.getState(); return { misses: s.course.misses, fixes: s.fixes }; });
  const hello = st1.misses.find((x) => x.i === 'hello');
  check('the lesson item answered right is scheduled for later (FSRS), not deleted', hello?.c?.state === 2 && hello.c.due > Date.now() + 2 * DAY, hello);
  check('the item that was not due is untouched', st1.misses.find((x) => x.i === 'thank-you')?.c?.due === seed.course.misses[1].c.due);
  check('corrections that could not be checked (no microphone) wait until tomorrow, unchanged', st1.fixes.length === 2 && st1.fixes.every((f) => f.c.reps === 0 && f.c.due > Date.now() + 86000000 && f.c.due < Date.now() + 2 * DAY), st1.fixes);
  // a word card reviewed through the store uses FSRS and keeps `due` = srs.due
  const v = await page.evaluate(() => { const s = window.__store.getState(); s.reviewVocab('b', true); s.reviewVocab('a', false); return window.__store.getState().vocab; });
  check('word review: good -> due in days with box from stability; again -> due in 10 minutes and a lapse', v[1].srs.state === 2 && v[1].due === v[1].srs.due && v[1].due > Date.now() + 2 * DAY && v[0].srs.lapses === 1 && v[0].due < Date.now() + 11 * 60000 && v[0].box === 0, v);
  // graduation through the store
  const grad = await page.evaluate(() => { const s = window.__store.getState(); for (let i = 0; i < 12; i++) { const m = window.__store.getState().course.misses.find((x) => x.i === 'thank-you'); if (!m) return i; window.__store.getState().gradeMiss('u01l1', 'thank-you', 4); } return -1; });
  check('a mistake answered right enough times leaves the list (graduates)', grad > 0, grad);
  check('no page errors', errors.length === 0, errors);
} catch (e) { check('phone part ran', false, String(e?.stack || e).slice(0, 600)); }
finally {
  await browser?.close().catch(() => {});
  stop();
  try { fs.rmSync(HARNESS, { recursive: true, force: true }); fs.rmSync(cfgFile, { force: true }); } catch { /* left */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
