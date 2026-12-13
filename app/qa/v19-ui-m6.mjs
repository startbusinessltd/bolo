// Adaptive Learning M7-C test: the journey screens against the REAL M6 routes. Run (from app/):  node qa/v19-ui-m6.mjs [--env-file <MySQL settings file>]
// Replaces the lenient "passes even if the route answers 404" checks of qa/v19-ui-day.mjs part 5. Here every assertion needs the real route: a missing route
// (404) shows the "not available yet" card and the test FAILS, because each step checks the real answer, the database row and the words on the screen.
// REAL backend: the real server (PROGRAMS_ON=1, AGE_GATE=1, MIN_AGE=18, stub AI BOLO_TEST_LLM=stub, test clock BOLO_TEST_NOW) on MySQL with the REAL seeded
// content (25 units, p20 p30 p45, the real question bank), a throwaway database bolo_test_*, a fresh temp DATA_DIR, test numbers 90000xxxxx.
// Ports: API 8995, web (Vite) 8996. Voice: the headless phone has no microphone, so a spoken question is answered through the API (measured numbers) and the
// screen is moved on with "skip" (the server answers a repeat with the next question). Real speech, real phone and the real AI are NOT covered.
// "Fast-forward" = the days before the one under test are marked done in SQL (as qa/v19-catchup.mjs and v19-milestones.mjs do); day 1 and the final are real calls.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, call, connectAdmin, dropAll, migrate, myEnv, newDb, q, run, runner, sleep, stop, stopAll } from './_v19-lib.mjs';
import { adult, learningServer } from './_v19-seed.mjs';
import { answerAll, loadBank, markDone, shiftRows, ymd } from './_v19-m6.mjs';

const { check, skip, section, summary } = runner('v19-ui-m6');
const EDGE = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const API_PORT = 8995, WEB_PORT = 8996;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v19uim6-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);
const DEVA = /[\u0900-\u097F]/;
const TODAY = '2026-12-11';
const DAY_MS = 86400000;
const D1 = `${TODAY}T06:00:00Z`;
const LATER = '2026-12-21';                       // ten days on: a long pause (more than 8 days)
const YEST = new Date(Date.parse(D1) - 86400000);
const kids = []; let cfgFile = ''; let browser = null; let S = null; let DB = ''; let DIR = '';
const consoleErrors = [];
let rq = 0; const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${++rq}`;
const SPEECH_OK = 'I go to the market every morning with my mother [[score:95]]';
const SPEECH_LOW = 'I go to the market every morning with my mother [[score:20]]';
const PASSFAIL = /\b(pass|passed|passing|fail|failed|failing)\b/i;

// ---------------------------------------------------------------- 1. the phrase books (static): every key M6 needs has English and Hindi
function readBook(file, name) {
  const src = fs.readFileSync(path.join(APP, 'src', 'locales', file), 'utf8');
  const start = src.indexOf(`export const ${name}`);
  const next = src.indexOf('\nexport', start + 10);
  const map = new Map();
  for (const line of src.slice(start, next < 0 ? src.length : next).split(/\r?\n/)) {
    const m = /^\s*'([^']+)':\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'),?\s*(\/\/.*)?$/.exec(line);
    if (m) map.set(m[1], m[2].startsWith('"') ? JSON.parse(m[2]) : m[2].slice(1, -1).replace(/\\'/g, "'"));
  }
  return map;
}
function staticChecks() {
  section('1. phrase books: the keys the M6 server writes and the new screen lines');
  const EN = new Map([...readBook('learning.ts', 'learningEn'), ...readBook('learning-day.ts', 'learningDayEn')]);
  const HI = new Map([...readBook('learning.ts', 'learningHi'), ...readBook('learning-day.ts', 'learningDayHi')]);
  const m6 = ['missed', 'catchupA', 'catchupB', 'paused', 'resumed', 'stopped', 'switched', 'welcome', 'repair', 'merged', 'mini', 'milestone'].map((k) => `learning.adj.${k}`)
    .concat(['noteA', 'noteB', 'noteBPart', 'noteBNone', 'notePause', 'noteSwitch'].map((k) => `learning.catchup.${k}`), ['learning.switch.hardNote'],
      ['revise_unit', 'start_path', 'try_exchange', 'try_vision'].map((k) => `learning.report.next.${k}`));
  check(`all ${m6.length} keys of contract correction 11 have an English line`, m6.every((k) => EN.get(k)), m6.filter((k) => !EN.get(k)));
  check('and a Hindi line in Devanagari', m6.every((k) => DEVA.test(HI.get(k) || '')), m6.filter((k) => !DEVA.test(HI.get(k) || '')));
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join(',');
  check('same {holes} in both languages for the new lines', m6.every((k) => holes(EN.get(k)) === holes(HI.get(k))), m6.filter((k) => holes(EN.get(k)) !== holes(HI.get(k))));
  const ban = JSON.parse(fs.readFileSync(path.join(APP, 'server', 'learning', 'content', 'banned-phrases.json'), 'utf8'));
  const deny = ban.deny.map((p) => new RegExp(p, 'i')), allow = ban.allow.map((p) => new RegExp(p, 'i'));
  const hits = m6.filter((k) => [EN.get(k), HI.get(k)].some((v) => deny.some((d) => d.test(allow.reduce((s, a) => s.replace(a, ''), v)))));
  check('no fluency claim, guarantee or certificate wording in them', !hits.length, hits);
  check('no pass / fail wording and no guilt words in them', !m6.some((k) => PASSFAIL.test(EN.get(k)) || /\b(late|lazy|behind schedule|punish|penalt|shame)\b/i.test(EN.get(k))), m6.filter((k) => PASSFAIL.test(EN.get(k))));
  // the server never sends a key the phrase books lack (the adjustment keys it writes: server/learning/programs/*.js)
  const keysInServer = new Set();
  for (const f of fs.readdirSync(path.join(APP, 'server', 'learning', 'programs'))) {
    if (!f.endsWith('.js')) continue;
    for (const m of fs.readFileSync(path.join(APP, 'server', 'learning', 'programs', f), 'utf8').matchAll(/'(learning\.(?:adj|catchup|switch|report)\.[A-Za-z0-9_.]+)'/g)) keysInServer.add(m[1]);
  }
  const lost = [...keysInServer].filter((k) => !EN.has(k) && !EN.has(k.replace('learning.adj.', 'learning.dayx.adj.')) && !EN.has(k.replace('learning.adj.', 'learning.adj.').replace(/\.([a-z0-9_]+)$/i, (m, x) => `.${x.toUpperCase()}`)));
  check(`every learning.adj / catchup / switch / report key the M6 server files write has a line (${keysInServer.size} keys)`, keysInServer.size > 15 && !lost.length, lost);
}

// ---------------------------------------------------------------- servers and phones (same helpers as qa/v19-ui-day.mjs)
async function startWeb() {
  cfgFile = path.join(APP, 'node_modules', '.bolo-v19uim6-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: 'http://127.0.0.1:${API_PORT}', ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error(`vite did not start on ${WEB_PORT} (busy? wait and retry)`);
}
async function phone(seed, { w = 360, h = 780 } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.evaluateOnNewDocument((seed) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed || null);
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR|AbortError|status of 4|status of 5/.test(t)) consoleErrors.push(`console.error: ${t.slice(0, 200)}`); });
  return { ctx, page };
}
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: 'en', companionId: 'kai', name: 'Asha Verma', ageGate: true, ageBand: '18+', sessions: [{ id: 'v19-seed', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Warm-up chat', kind: 'chat', transcript: [], xp: 10 }], ...extra });
const where = (page) => page.evaluate(() => location.pathname + location.search);
const VIS = `x => !x.closest('[aria-hidden="true"]')`;
const text = (page, sel) => page.evaluate((sel, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); return e ? e.textContent.trim() : null; }, sel, VIS);
const attr = (page, sel, name) => page.evaluate((sel, name, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); return e ? e.getAttribute(name) : null; }, sel, name, VIS);
const count = (page, sel) => page.evaluate((sel, vis) => { const f = eval(vis); return [...document.querySelectorAll(sel)].filter(f).length; }, sel, VIS);
const count_ = count;
const has = async (page, sel) => (await count(page, sel)) > 0;
const mainText = async (page) => (await text(page, 'main')) || '';
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return fn(); }
const open = (page, p) => page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' });
async function tap(page, sel) {
  const ok = await page.evaluate((sel, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); if (!e || e.disabled) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, sel, VIS);
  if (!ok) throw new Error(`nothing to tap: ${sel}`);
  await sleep(250);
}
/** Waits until one of the selectors is on the screen; returns it ('' after the time). */
const known = (page, sels, ms = 30000) => waitFor(async () => { for (const x of sels) if (await has(page, x)) return x; return ''; }, ms);
async function setLook(page, { lang = 'en', dark = false } = {}) {
  await page.evaluate(async (lang, dark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ explainLang: lang, uiLang: lang === 'hi' ? 'hi' : 'en', settings: { ...st.settings, theme: dark ? 'dark' : 'light' } }); }, lang, dark);
  await sleep(500);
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
      if ((r.right > W + 1 || r.left < -1) && !inScroll) out.wide.push(`${e.tagName}.${String(e.className).slice(0, 40)} ${Math.round(r.left)}-${Math.round(r.right)}`);
      if (e.matches('button, a[href], input, textarea')) { if (r.height < 43.5) out.small.push(`${name(e)} ${Math.round(r.height)}px`); if (!name(e) && !e.getAttribute('aria-labelledby')) out.unlabeled.push(e.outerHTML.slice(0, 80)); }
    }
    out.pageWide = document.documentElement.scrollWidth > W + 1 ? document.documentElement.scrollWidth : 0;
    return out;
  });
}
const layoutOk = (l) => !l.wide.length && !l.small.length && !l.unlabeled.length && !l.pageWide;
const fit = async (page, label) => { const l = await layout(page); check(`${label}: fits 360 px, 44 px targets, labelled`, layoutOk(l), l); await page.screenshot({ path: path.join(SHOTS, `${label.replace(/\W+/g, '-')}.png`) }); };
/** Hindi + dark spot check of the screen in front of it: Devanagari text, no raw phrase-book key, fits 360 px. Returns to English light. */
async function hindiDark(page, label) {
  await setLook(page, { lang: 'hi', dark: true });
  const t = await mainText(page);
  check(`${label} (Hindi, dark): Devanagari text and no raw key on the screen`, DEVA.test(t) && !/learning\.[a-z]+\./.test(t), t.slice(0, 160));
  await fit(page, `${label} hindi dark`);
  await setLook(page, { lang: 'en', dark: false });
}

// ---------------------------------------------------------------- the real server, the real content, the accounts
const api = (u, method, url, body) => call(S, u.token, method, url, body);
const get = (u, url) => api(u, 'GET', url);
const post = (u, url, body) => api(u, 'POST', url, body ?? {});
async function realDb() {
  const db = await newDb();
  const m = migrate(db);
  if (m.code !== 0) throw new Error(`migrate failed: ${m.out.slice(-300)}`);
  const sd = run('server/learning/tools/seed-content.mjs', ['--status', 'published'], myEnv(db));
  if (sd.code !== 0) throw new Error(`seed of the real content failed: ${sd.out.slice(-500)}`);
  await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
  return db;
}
const clock = async (iso) => { await stop(S); S = await learningServer(API_PORT, DB, { BOLO_TEST_NOW: iso, DATA_DIR: DIR }); };
const newUser = () => adult(S);
const enroll = async (u, programCode) => { const r = await post(u, '/api/enrollments', { lang: 'en', programCode, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: programCode } }); if (r.status !== 200) throw new Error(`enroll ${programCode} ${r.status}`); return r.json.enrollmentId; };
const enr = async (id) => (await q(DB, 'SELECT * FROM DB.enrollments WHERE id = ?', [id]))[0];
const rows = (id) => q(DB, 'SELECT seq, day_no, kind, day_type, state, planned_on, note_key, merged_with_seq FROM DB.enrollment_days WHERE enrollment_id = ? ORDER BY seq', [id]);
const adjKeys = async (id) => (await q(DB, 'SELECT msg_key FROM DB.plan_adjustments WHERE enrollment_id = ?', [id])).map((r) => r.msg_key);
const fresh = async (prog, behind) => { const u = await newUser(); const id = await enroll(u, prog); if (behind) await shiftRows(DB, id, behind, TODAY); return { u, id }; };
const dateIn = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** One lesson day through the real API (start, every required block, complete). */
async function playDay(u, id, seq, mins = 55) {
  const st = await post(u, `/api/enrollments/${id}/days/${seq}/start`, { minutesToday: mins });
  if (st.status !== 200) throw new Error(`day start ${st.status} ${JSON.stringify(st.json).slice(0, 160)}`);
  const required = st.json.plan.requiredBlocks || ['speaking', 'roleplay'];
  for (const b of st.json.plan.blocks.filter((x) => !x.deferred && !x.skipped && (required.includes(x.key) || x.key === 'vocab'))) {
    const bs = await post(u, `/api/enrollments/${id}/days/${seq}/blocks/${b.key}/start`, { clientRequestId: rid('b') });
    if (bs.status !== 200) throw new Error(`block start ${b.key} ${bs.status}`);
    const tx = ['speaking', 'roleplay'].includes(b.key) ? { speechTurns: [{ words: 10, speechMs: 6000, pauses: 1, durationMs: 8000, restarts: 0 }] } : {};
    const bc = await post(u, `/api/enrollments/${id}/days/${seq}/blocks/${b.key}/complete`, { clientRequestId: rid('b'), metrics: { actualSec: 240, ...tx }, rubricTexts: [{ text: 'Hello, my name is Asha and I live in Pune.' }] });
    if (bc.status !== 200) throw new Error(`block complete ${b.key} ${bc.status}`);
  }
  const dc = await post(u, `/api/enrollments/${id}/days/${seq}/complete`, { clientRequestId: rid('d'), actualSec: 1500 });
  if (dc.status !== 200) throw new Error(`day complete ${dc.status} ${JSON.stringify(dc.json).slice(0, 160)}`);
  return dc.json;
}

// ---------------------------------------------------------------- driving a check on the screen
let BANK = null;
/**
 * Answers every question of the check in front of it. Choice questions are answered on the screen (right or wrong); a spoken question has no microphone
 * here, so it is answered through the API with measured numbers and the screen moves on with "skip" (the server answers the repeat with the next question).
 */
async function driveCheck(page, u, { right = true } = {}) {
  let n = 0; let spoken = 0;
  for (let step = 0; step < 90; step++) {
    if (await has(page, '[data-state=result]') || await has(page, '[data-state=error]')) return { n, spoken };
    if (await has(page, '[data-state=asking]')) {
      const code = await attr(page, '[data-state=asking]', 'data-code');
      const b = BANK.get(code);
      if (!b) throw new Error(`unknown question ${code}`);
      if (['listen_mcq', 'vocab_mcq', 'grammar_gap'].includes(b.kind)) {
        const pick = right ? b.answer : (b.answer + 1) % b.options.length;
        await tap(page, `[data-testid=opt-${pick}]`); await tap(page, '[data-testid=answer]');
      } else {
        const aid = (await q(DB, "SELECT id FROM DB.assessments WHERE mobile = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1", [u.mobile]))[0].id;
        const body = { code, ms: 4000 };
        if (b.kind === 'read_aloud') body.pron = { score: right ? 85 : 20, measured: true };
        else body.speech = { text: right ? SPEECH_OK : SPEECH_LOW, speechMs: 6000, pauses: 1, durationMs: 9000, words: 10 };
        const r = await call(S, u.token, 'POST', `/api/assessments/${aid}/answer`, body);
        if (r.status !== 200) throw new Error(`spoken answer ${r.status} ${JSON.stringify(r.json).slice(0, 120)}`);
        spoken++;
        await tap(page, '[data-testid=skip-question]');
      }
      n++;
      const t0 = Date.now();
      await waitFor(async () => (await attr(page, '[data-state=asking]', 'data-code')) !== code, 15000);
      if (process.env.M6_DEBUG) console.log(`   q${n} ${code} ${b.kind} next-after ${Date.now() - t0} ms`);
      continue;
    }
    await sleep(250);
  }
  return { n, spoken };
}
const SKILL_WORDS = /^(Strong|OK|Needs work|Not measured)$/;
/** The result card of a check: the three plain words per skill, the target line, no pass / fail anywhere. */
async function resultFacts(page) {
  return page.evaluate(() => {
    const r = document.querySelector('[data-state=result]');
    const skills = [...document.querySelectorAll('[data-testid=ms-skills] [data-skill]')].map((e) => ({ k: e.getAttribute('data-skill'), t: e.lastElementChild?.textContent?.trim() }));
    return { status: r?.getAttribute('data-status'), reached: r?.getAttribute('data-reached'), skills, text: r?.textContent || '' };
  });
}

// ---------------------------------------------------------------- main
async function main() {
  staticChecks();
  if (!EDGE) { skip('browser parts', 'no Edge or Chrome found'); return; }
  const why = await connectAdmin();
  if (why) { skip('real backend parts', `no MySQL: ${why}`); return; }

  DB = await realDb();
  S = await learningServer(API_PORT, DB, { BOLO_TEST_NOW: D1 });
  DIR = S.dir;
  check('real server started (PROGRAMS_ON=1) on the REAL seeded content, test clock 2026-12-11', !S.exited, S.log().slice(-300));
  BANK = loadBank(path.join(APP, 'server', 'learning', 'content'));
  const rel = await q(DB, "SELECT program_code, status FROM DB.content_releases WHERE status = 'published'");
  check('the real p20, p30 and p45 releases are published', ['p20', 'p30', 'p45'].every((c) => rel.some((r) => r.program_code === c)), rel);
  await startWeb();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });

  // ============================================================ 2. catch-up
  section('2. catch-up: one day behind, then the chooser (A, B, pause, switch), the stale preview, the welcome-back day');
  {
    // ---- one day behind: no choice, a kind line and a way to today's lesson
    const { u, id } = await fresh('p30', 1);
    const g = await get(u, `/api/enrollments/${id}/catchup`);
    check('API: one day behind = level 1, no options (the route exists and answers 200)', g.status === 200 && g.json.level === 1 && g.json.options.length === 0, g.json);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/catchup');
    const st = await known(p.page, ['[data-state=none]', '[data-state=ready]', '[data-state=off-route]', '[data-state=error]']);
    check('screen: one day behind shows the kind line, not the chooser, not "not available"', st === '[data-state=none]' && (await attr(p.page, '[data-state=none]', 'data-level')) === '1' && /missed one day/.test(await mainText(p.page)) && !/\b(late|lazy)\b/i.test(await mainText(p.page)), { st, t: (await mainText(p.page)).slice(0, 140) });
    const todaySeq = (await get(u, '/api/enrollments/current')).json.enrollment.todaySeq;
    await tap(p.page, '[data-testid=catchup-home]');
    check('the button goes to today\'s lesson', !!(await waitFor(async () => (await where(p.page)) === `/journey/day/${todaySeq}`, 8000)) && todaySeq > 0, await where(p.page));
    await p.ctx.close();
  }
  {
    // ---- two to three days behind, p30 (option B = absorb): the real chooser, B chosen on the screen
    const { u, id } = await fresh('p30', 3);
    const g = (await get(u, `/api/enrollments/${id}/catchup`)).json;
    check('API: 3 days behind on p30 = level 2 with options A and B', g.level === 2 && g.options.map((o) => o.id).join() === 'A,B' && typeof g.previewHash === 'string', g);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/catchup');
    const st = await known(p.page, ['[data-state=ready]', '[data-state=off-route]', '[data-state=error]']);
    check('screen: the chooser is shown from the real route (never "not available yet")', st === '[data-state=ready]' && !(await has(p.page, '[data-state=off-route]')), st);
    check('it says "you are 3 days behind. That is okay" and "nothing is lost"', /3 days behind\. That is okay/.test(await mainText(p.page)) && /Nothing is lost/.test(await mainText(p.page)), (await mainText(p.page)).slice(0, 200));
    check('options A and B are shown; pause and switch are not (only from 8 days)', (await has(p.page, '[data-testid=option-A]')) && (await has(p.page, '[data-testid=option-B]')) && !(await has(p.page, '[data-testid=option-PAUSE]')) && !(await has(p.page, '[data-testid=option-SWITCH]')));
    const A = g.options[0]; const B = g.options[1];
    const noteText = { 'learning.catchup.noteA': /every lesson stays/, 'learning.catchup.noteB': /make[s]? up|joined or moved/, 'learning.catchup.noteBPart': /of your missed days/, 'learning.catchup.noteBNone': /works like the first choice/ };
    check('each option shows the server\'s own note line (note key -> words), not a raw key', noteText[A.note]?.test((await text(p.page, '[data-testid=note-A]')) || '') && noteText[B.note]?.test((await text(p.page, '[data-testid=note-B]')) || ''), { A: A.note, B: B.note, a: await text(p.page, '[data-testid=note-A]'), b: await text(p.page, '[data-testid=note-B]') });
    check('each option shows its new end date from the server', (await text(p.page, '[data-testid=option-A]')).includes(dateIn(A.endDate)) && (await text(p.page, '[data-testid=option-B]')).includes(dateIn(B.endDate)), { A: A.endDate, B: B.endDate });
    await fit(p.page, 'catchup chooser');
    await hindiDark(p.page, 'catch-up chooser');
    check('confirm is disabled until a choice is made', await p.page.evaluate(() => document.querySelector('[data-testid=catchup-confirm]')?.disabled === true));
    // stale preview: the plan changes under the learner (the enrollment version moves) -> a kind note and fresh choices, nothing is applied
    await q(DB, 'UPDATE DB.enrollments SET version = version + 1 WHERE id = ?', [id]);
    await tap(p.page, '[data-testid=option-B]'); await tap(p.page, '[data-testid=catchup-confirm]');
    check('stale preview: 409 STALE_PREVIEW shows "your plan changed" and the choices again', !!(await waitFor(() => has(p.page, '[data-testid=catchup-stale]'), 15000)) && (await has(p.page, '[data-testid=option-B]')) && !(await rows(id)).some((r) => r.kind === 'welcome_back'), (await mainText(p.page)).slice(0, 160));
    await tap(p.page, '[data-testid=option-B]'); await tap(p.page, '[data-testid=catchup-confirm]');
    const done = await known(p.page, ['[data-testid=catchup-done]', '[data-testid=catchup-fail]', '[data-testid=catchup-stale]'], 20000);
    check('option B chosen on the screen: "All set" with the new end date', done === '[data-testid=catchup-done]', done);
    const rs = await rows(id); const e1 = await enr(id);
    const absorbed = rs.filter((r) => r.state === 'absorbed');
    check('database: the absorbed days are exactly what the preview promised, a welcome-back day is added for today', absorbed.length === B.compressed && B.compressed >= 1 && rs.some((r) => r.kind === 'welcome_back' && ymd(r.planned_on) === TODAY), { B, rs: rs.slice(0, 4) });
    check('the end date on the screen is the stored one', (await text(p.page, '[data-testid=catchup-done]')).includes(dateIn(ymd(e1.planned_end))), { end: e1.planned_end });
    check('the change is written with the key learning.adj.catchupB, and it has English words', (await adjKeys(id)).includes('learning.adj.catchupB'));
    // back to the path: today's day is the welcome-back day
    await tap(p.page, '[data-testid=catchup-go]');
    await waitFor(() => has(p.page, '[data-journey-state=active]'), 20000);
    check('journey home after the choice: active, not behind', (await attr(p.page, '[data-journey-state]', 'data-journey-state')) === 'active', await attr(p.page, '[data-journey-state]', 'data-journey-state'));
    const wb = rs.find((r) => r.kind === 'welcome_back');
    const dv = await get(u, `/api/enrollments/${id}/days/${wb.seq}`);
    check('API: the welcome-back day opens as a day (kind welcome_back, not locked)', dv.status === 200 && dv.json.kind === 'welcome_back' && !dv.json.locked, dv.json);
    await open(p.page, `/journey/day/${wb.seq}`);
    const wv = await known(p.page, [`[data-day="${wb.seq}"]`, '[data-state=error]', '[data-state=off]'], 30000);
    check('screen: the welcome-back day opens with the recap words (not an error)', wv === `[data-day="${wb.seq}"]` && /recap/i.test(await mainText(p.page)), (await mainText(p.page)).slice(0, 160));
    await p.ctx.close();
  }
  {
    // ---- p20 option A: welcome-back first, then one lesson a day from tomorrow
    const { u, id } = await fresh('p20', 2);
    const g = (await get(u, `/api/enrollments/${id}/catchup`)).json;
    const end0 = ymd((await enr(id)).planned_end);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/catchup');
    await waitFor(() => has(p.page, '[data-state=ready]'), 30000);
    await tap(p.page, '[data-testid=option-A]'); await tap(p.page, '[data-testid=catchup-confirm]');
    check('option A chosen on the screen: "All set"', !!(await waitFor(() => has(p.page, '[data-testid=catchup-done]'), 20000)));
    const rs = await rows(id); const e1 = await enr(id);
    const prog = rs.filter((r) => r.kind === 'program' && r.state === 'planned');
    check('database: welcome-back row first (today), the days follow from tomorrow, the end date is the one on the screen', rs[0].kind === 'welcome_back' && ymd(rs[0].planned_on) === TODAY && ymd(prog[0].planned_on) === '2026-12-12' && ymd(e1.planned_end) === g.options[0].endDate && ymd(e1.planned_end) > end0, { first: rs[0], end0, end: e1.planned_end, A: g.options[0] });
    check('nothing is marked missed for the days the learner chose to move', !rs.some((r) => r.state === 'missed'));
    await p.ctx.close();
  }
  {
    // ---- p20 option B = "lighter": two lessons joined
    const { u, id } = await fresh('p20', 3);
    const g = (await get(u, `/api/enrollments/${id}/catchup`)).json;
    const B = g.options.find((o) => o.id === 'B');
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/catchup');
    await waitFor(() => has(p.page, '[data-state=ready]'), 30000);
    await tap(p.page, '[data-testid=option-B]'); await tap(p.page, '[data-testid=catchup-confirm]');
    await waitFor(() => has(p.page, '[data-testid=catchup-done]'), 20000);
    const rs = await rows(id);
    check('p20 option B on the screen: lessons are merged (state merged), as many as the preview said', rs.filter((r) => r.state === 'merged').length === B.compressed && B.compressed >= 1 && B.mode === 'lighter', { B, merged: rs.filter((r) => r.state === 'merged').length });
    await p.ctx.close();
  }
  {
    // ---- 4 to 7 days behind: the 5-minute check comes with the welcome-back day; the check is taken from the day
    const { u, id } = await fresh('p30', 5);
    const g = (await get(u, `/api/enrollments/${id}/catchup`)).json;
    check('API: 5 days behind = level 3 and the 5-minute check is required', g.level === 3 && g.miniAssessmentRequired === true, g);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/catchup');
    await waitFor(() => has(p.page, '[data-state=ready]'), 30000);
    check('screen: the welcome-back and the 5-minute check are announced before the choice', (await has(p.page, '[data-testid=catchup-welcome]')) && (await has(p.page, '[data-testid=catchup-mini]')) && !(await has(p.page, '[data-testid=option-PAUSE]')));
    await tap(p.page, '[data-testid=option-A]'); await tap(p.page, '[data-testid=catchup-confirm]');
    await waitFor(() => has(p.page, '[data-testid=catchup-done]'), 20000);
    const rs = await rows(id);
    const mini = rs.find((r) => r.kind === 'mini_assessment');
    check('database: a welcome-back row and a mini_assessment row were added when the learner chose', rs[0].kind === 'welcome_back' && rs[1].kind === 'mini_assessment' && mini.state === 'planned', rs.slice(0, 3));
    check('the done screen tells about both', (await has(p.page, '[data-testid=catchup-welcome]')) && (await has(p.page, '[data-testid=catchup-mini]')));
    // the mini day: the day screen leads to the check
    await open(p.page, `/journey/day/${mini.seq}`);
    await waitFor(() => has(p.page, '[data-testid=recap-row]'), 30000);
    check('the mini-check day says "quick check" and has a start button', /5-minute check/.test(await mainText(p.page)));
    await p.page.evaluate(() => [...document.querySelectorAll('[data-testid=recap-row] button')].pop()?.click());
    await waitFor(async () => (await where(p.page)) === '/journey/milestone/mini', 8000);
    await waitFor(() => has(p.page, '[data-testid=ms-start]'), 20000);
    await tap(p.page, '[data-testid=ms-start]');
    const run1 = await known(p.page, ['[data-state=asking]', '[data-testid=ms-nomini]', '[data-state=error]'], 30000);
    check('the quick check starts from the real route POST /api/assessments (kind mini) and shows its first question', run1 === '[data-state=asking]', run1);
    const d = await driveCheck(p.page, u, { right: true });
    check('it is the short check of the rules file (3 vocabulary, 2 listening, 1 speaking = 6 questions)', d.n === 6 && d.spoken === 1, d);
    await known(p.page, ['[data-state=result]', '[data-state=error]'], 40000);
    const rf = await resultFacts(p.page);
    check('quick check done: a result with the three plain words per skill, no pass / fail', rf.status === 'scored' && rf.skills.length === 6 && rf.skills.some((x) => SKILL_WORDS.test(x.t || '')) && !PASSFAIL.test(rf.text), { rf: { ...rf, text: rf.text.slice(0, 120) }, d });
    const mrow = (await rows(id)).find((r) => r.kind === 'mini_assessment');
    check('database: the mini row is done and the assessment is scored', mrow.state === 'done' && (await q(DB, "SELECT status FROM DB.assessments WHERE mobile = ? AND kind = 'mini'", [u.mobile]))[0].status === 'scored', mrow);
    await fit(p.page, 'mini result');
    await p.ctx.close();
  }
  {
    // ---- 8 or more days behind: all four choices; pause on the screen
    const { u, id } = await fresh('p20', 9);
    const g = (await get(u, `/api/enrollments/${id}/catchup`)).json;
    check('API: 9 days behind = level 4 with A, B, PAUSE and SWITCH', g.level === 4 && g.options.map((o) => o.id).join() === 'A,B,PAUSE,SWITCH' && g.options[3].programs?.join() === 'p30,p45', g.options?.map((o) => o.id));
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/catchup');
    await waitFor(() => has(p.page, '[data-state=ready]'), 30000);
    check('screen: all four choices are there, each with its note (pause: dates stop, switch: what you finished is kept)', (await count(p.page, '[data-testid^=option-]')) === 4 && /dates stop moving/.test(await text(p.page, '[data-testid=note-PAUSE]')) && /longer path/.test(await text(p.page, '[data-testid=note-SWITCH]')));
    await tap(p.page, '[data-testid=option-PAUSE]'); await tap(p.page, '[data-testid=catchup-confirm]');
    await waitFor(async () => (await where(p.page)) === '/journey/manage', 20000);
    await waitFor(() => has(p.page, '[data-state=ready]'), 20000);
    check('pause chosen on the screen: the path is paused (database), the manage screen says so', (await enr(id)).status === 'paused' && (await attr(p.page, '[data-state=ready]', 'data-status')) === 'paused' && /Paused/i.test(await mainText(p.page)), (await enr(id)).status);
    check('the change is written with the key learning.adj.paused', (await adjKeys(id)).includes('learning.adj.paused'));
    // a check cannot be started on a paused path: the kind PAUSED line
    await open(p.page, '/journey/milestone/cp1');
    await waitFor(() => has(p.page, '[data-testid=ms-start]'), 30000);
    await tap(p.page, '[data-testid=ms-start]');
    check('409 PAUSED on starting a check shows "your path is paused. Resume it..."', !!(await waitFor(() => has(p.page, '[data-testid=ms-paused]'), 15000)) && /paused/i.test(await text(p.page, '[data-testid=ms-paused]')));
    await open(p.page, '/journey');
    await waitFor(() => has(p.page, '[data-journey-state]'), 30000);
    check('journey home: paused state with the resume button', (await attr(p.page, '[data-journey-state]', 'data-journey-state')) === 'paused');
    LONG_PAUSE = { u, id };
    await p.ctx.close();
  }
  {
    // ---- the SWITCH choice leads to the switch screen
    const { u, id } = await fresh('p20', 9);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/catchup');
    await waitFor(() => has(p.page, '[data-state=ready]'), 30000);
    await tap(p.page, '[data-testid=option-SWITCH]'); await tap(p.page, '[data-testid=catchup-confirm]');
    check('switch chosen on the screen: the learner goes to the switch screen, nothing is changed yet', !!(await waitFor(async () => (await where(p.page)) === '/journey/switch', 15000)) && (await enr(id)).status === 'active');
    await waitFor(() => has(p.page, '[data-state=ready]'), 30000);
    await p.ctx.close();
  }
  check('no console errors in the catch-up screens', !consoleErrors.length, consoleErrors.slice(0, 4));

  // ============================================================ 3. checkpoint on the screen
  section('3. checkpoint: the day, the check on the screen, the result in plain words, below target, retest later, not yet, rate limit');
  {
    // ---- before the checkpoint day is done: 409 NOT_YET, shown kindly; then the rate limit (429)
    const { u, id } = await fresh('p20', 0);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/milestone/cp1');
    await waitFor(() => has(p.page, '[data-testid=ms-start]'), 30000);
    await tap(p.page, '[data-testid=ms-start]');
    const api409 = await post(u, `/api/enrollments/${id}/milestones/cp1/start`);
    check('before day 5 is done: the API answers 409 NOT_YET and the screen says "finish more lessons"', api409.status === 409 && api409.json.error === 'NOT_YET' && !!(await waitFor(() => has(p.page, '[data-testid=ms-notyet]'), 15000)) && /Finish more lessons/.test(await text(p.page, '[data-testid=ms-notyet]')), api409.json);
    let last = 0; for (let i = 0; i < 30 && last !== 429; i++) last = (await post(u, `/api/enrollments/${id}/milestones/cp1/start`)).status;
    check('hammering the start route ends in 429 (rate limit)', last === 429, last);
    await tap(p.page, '[data-testid=ms-start]');
    check('429 on the screen: the kind "too many tries, wait a little" card, not a crash', !!(await waitFor(async () => (await attr(p.page, '[data-state=error]', 'data-problem')) === 'rate', 15000)) && /Too many tries/.test(await mainText(p.page)), (await mainText(p.page)).slice(0, 120));
    await p.ctx.close();
  }
  {
    // ---- the checkpoint day done -> milestone flow -> result words (target reached)
    const { u, id } = await fresh('p20', 0);
    await markDone(DB, id, 5, YEST);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/day/5');
    await waitFor(() => has(p.page, '[data-testid=open-milestone]'), 30000);
    check('day 5 (checkpoint day, done) offers the check', /Start the check/.test(await text(p.page, '[data-testid=open-milestone]')));
    await tap(p.page, '[data-testid=open-milestone]');
    await waitFor(async () => (await where(p.page)) === '/journey/milestone/cp1', 8000);
    await waitFor(() => has(p.page, '[data-state=intro]'), 20000);
    check('intro: "no grade", Strong / OK / Needs work', /no grade/.test(await mainText(p.page)) && /Strong, OK or Needs work/.test(await mainText(p.page)));
    await fit(p.page, 'milestone intro');
    await tap(p.page, '[data-testid=ms-start]');
    const first = await known(p.page, ['[data-state=asking]', '[data-testid=ms-notyet]', '[data-testid=ms-off]', '[data-state=error]'], 30000);
    check('the check starts on POST /api/enrollments/:id/milestones/cp1/start and shows question 1', first === '[data-state=asking]' && /18/.test(await text(p.page, '[data-testid=progress-text]')), { first, t: await text(p.page, '[data-testid=progress-text]') });
    await fit(p.page, 'milestone question');
    const d = await driveCheck(p.page, u, { right: true });
    check('18 questions were answered (5 listening, 5 vocabulary, 4 grammar, 2 read aloud, 2 speaking)', d.n === 18 && d.spoken === 4, d);
    await known(p.page, ['[data-state=result]', '[data-state=error]'], 45000);
    const rf = await resultFacts(p.page);
    const gate = (await q(DB, "SELECT status, attempts FROM DB.enrollment_gates WHERE enrollment_id = ? AND gate_key = 'cp1'", [id]))[0];
    check('result: scored, target reached, the gate is passed with 1 attempt (database)', rf.status === 'scored' && rf.reached === 'true' && gate.status === 'passed' && gate.attempts === 1, { rf: { ...rf, text: '' }, gate });
    check('result words: 6 skills, each Strong / OK / Needs work; "You reached the target for this check"', rf.skills.length === 6 && rf.skills.every((x) => SKILL_WORDS.test(x.t || '')) && /reached the target/.test(rf.text), rf);
    check('result: honest note "levels are estimates", no pass / fail, no certificate, no fluency claim', /estimates/.test(rf.text) && !PASSFAIL.test(rf.text) && !/fluen|certificate(?! and)|guarantee/i.test(rf.text.replace(/not a certificate/i, '')), rf.text.slice(0, 200));
    await fit(p.page, 'milestone result reached');
    await hindiDark(p.page, 'milestone result');
    await tap(p.page, '[data-testid=ms-back]');
    check('"Back" returns to the journey home', !!(await waitFor(async () => (await where(p.page)) === '/journey', 8000)));
    await p.ctx.close();
  }
  {
    // ---- below target: kind words, what to revise, retest time; a second try straight away is "later"
    const { u, id } = await fresh('p20', 0);
    await markDone(DB, id, 5, YEST);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/milestone/cp1');
    await waitFor(() => has(p.page, '[data-testid=ms-start]'), 30000);
    await tap(p.page, '[data-testid=ms-start]');
    await waitFor(() => has(p.page, '[data-state=asking]'), 30000);
    await driveCheck(p.page, u, { right: false });
    await known(p.page, ['[data-state=result]', '[data-state=error]'], 45000);
    const rf = await resultFacts(p.page);
    const gate = (await q(DB, "SELECT status, attempts FROM DB.enrollment_gates WHERE enrollment_id = ? AND gate_key = 'cp1'", [id]))[0];
    check('below target: scored, not reached, the gate is "below" (database)', rf.status === 'scored' && rf.reached === 'false' && gate.status === 'below', { rf: { ...rf, text: '' }, gate });
    check('kind words: "Not at the target yet. This is normal." and no pass / fail / guilt', /Not at the target yet\. This is normal/.test(rf.text) && !PASSFAIL.test(rf.text) && !/\b(bad|poor|weak student|disappoint)/i.test(rf.text), rf.text.slice(0, 260));
    check('it names the topics to revise first and the time of the next try', (await has(p.page, '[data-testid=ms-plan]')) && /Topics to revise first/.test(await text(p.page, '[data-testid=ms-plan]')) && (await has(p.page, '[data-testid=ms-retest]')), await mainText(p.page).then((t) => t.slice(0, 300)));
    check('the plan change is written with the key learning.adj.r10', (await adjKeys(id)).includes('learning.adj.r10'));
    await fit(p.page, 'milestone result below');
    await hindiDark(p.page, 'milestone result below');
    // a second try straight away: 409 RETEST_LATER with the time
    await open(p.page, '/journey/milestone/cp1');
    await waitFor(() => has(p.page, '[data-testid=ms-start]'), 30000);
    await tap(p.page, '[data-testid=ms-start]');
    const api = await post(u, `/api/enrollments/${id}/milestones/cp1/start`);
    check('a try straight after: the API answers 409 RETEST_LATER and the screen says when', api.status === 409 && api.json.error === 'RETEST_LATER' && !!(await waitFor(() => has(p.page, '[data-testid=ms-later]'), 15000)) && /You can try this check again from/.test(await text(p.page, '[data-testid=ms-later]')), api.json);
    await p.ctx.close();
  }
  // ---- the whole path: the days are fast-forwarded in SQL, the three checkpoints are real attempts, the final is taken on the screen
  const F = await newUser(); const fid = await enroll(F, 'p20');
  {
    await markDone(DB, fid, 20, YEST);
    const p = await phone(seedFor(F));
    await open(p.page, '/journey/milestone/final');
    await waitFor(() => has(p.page, '[data-testid=ms-start]'), 30000);
    await tap(p.page, '[data-testid=ms-start]');
    const api = await post(F, `/api/enrollments/${fid}/milestones/final/start`);
    check('the final before the earlier checks: 409 FINAL_NOT_READY (names the missing checks) and the screen explains', api.status === 409 && api.json.error === 'FINAL_NOT_READY' && api.json.missing.includes('gate:cp1') && !!(await waitFor(() => has(p.page, '[data-testid=ms-final]'), 15000)) && /final check opens after/.test(await text(p.page, '[data-testid=ms-final]')), api.json);
    for (const key of ['cp1', 'cp2', 'cp3']) {
      const st = await post(F, `/api/enrollments/${fid}/milestones/${key}/start`);
      await answerAll(S, F, st.json.assessmentId, st.json.items[0], BANK, 'right', SPEECH_OK);
      const sub = await post(F, `/api/enrollments/${fid}/milestones/${key}/submit`, { assessmentId: st.json.assessmentId, clientRequestId: rid('s') });
      if (sub.status !== 200) throw new Error(`${key} submit ${sub.status}`);
    }
    await open(p.page, '/journey/milestone/final');
    await waitFor(() => has(p.page, '[data-testid=ms-start]'), 30000);
    check('the final intro uses the final-check title', /Final/i.test(await mainText(p.page)));
    await tap(p.page, '[data-testid=ms-start]');
    check('the final opens on the real route and shows its first question', (await known(p.page, ['[data-state=asking]', '[data-testid=ms-final]', '[data-state=error]'], 30000)) === '[data-state=asking]');
    const d = await driveCheck(p.page, F, { right: true });
    check('34 questions of the final were answered (8 + 8 + 10 + 4 + 4)', d.n === 34 && d.spoken === 8, d);
    await known(p.page, ['[data-state=result]', '[data-state=error]'], 60000);
    const rf = await resultFacts(p.page);
    const e = await enr(fid);
    check('final result on the screen: "You reached the target of this path" and "your summary is ready"; the path is completed (database)', rf.status === 'scored' && /reached the target of this path/.test(rf.text) && (await has(p.page, '[data-testid=ms-final-done]')) && e.status === 'completed', { rf: { ...rf, text: rf.text.slice(0, 160) }, status: e.status });
    check('no retest line and no "revise and try again" after the final', !(await has(p.page, '[data-testid=ms-retest]')) && !/try again after revision/i.test(rf.text));
    await fit(p.page, 'final result');
    await tap(p.page, '[data-testid=ms-report]');
    check('"Your summary" goes to the report of THIS path (?e=id): the path is finished, so it is no longer "current"', !!(await waitFor(async () => (await where(p.page)) === `/journey/report?e=${fid}`, 8000)));
    const rep = await known(p.page, ['[data-state=ready]', '[data-state=off-route]', '[data-state=none]', '[data-state=error]', '[data-state=pending]'], 40000);
    check('the report shows (from GET /api/enrollments/:id/report), not "not available"', rep === '[data-state=ready]', rep);
    await p.ctx.close();
  }

  // ============================================================ 4. report and the completed state
  section('4. report of the finished path, the completed state on the journey home and the Home card, weekly summary');
  {
    const rp = await get(F, `/api/enrollments/${fid}/report`);
    const R = rp.json;
    check('API: the report is complete (result, final, checkpoints, topics, streak, nextSteps, summary, disclaimer)', rp.status === 200 && R.result === 'target_reached' && R.final && R.checkpoints.length === 3 && R.topics && R.streak && Array.isArray(R.nextSteps) && R.summary && R.disclaimer === 'learning.report.estimate_note', R);
    const p = await phone(seedFor(F));
    await open(p.page, `/journey/report?e=${fid}`);
    await waitFor(() => has(p.page, '[data-state=ready]'), 40000);
    check('screen: result "target reached", the numbers of the stored report (days, band)', (await attr(p.page, '[data-state=ready]', 'data-result')) === 'target_reached' && (await text(p.page, '[data-testid=report-result]')).includes('reached the target') && /20 days done/.test(await mainText(p.page)) && (!R.final.band || (await text(p.page, '[data-testid=report-band]')) === R.final.band), { band: R.final.band });
    check('report: six skills in plain words, "levels are estimates", no initial check = honest line', (await count(p.page, '[data-testid=report-skills] [data-skill]')) === 6 && (await has(p.page, '[data-testid=no-initial]')) && /not an exam result|not a certificate/.test(await text(p.page, '[data-testid=report-disclaimer]')));
    const body = await mainText(p.page);
    const ban = JSON.parse(fs.readFileSync(path.join(APP, 'server', 'learning', 'content', 'banned-phrases.json'), 'utf8'));
    const deny = ban.deny.map((x) => new RegExp(x, 'i')), allow = ban.allow.map((x) => new RegExp(x, 'ig'));
    check('report: no fluency claim, no guarantee, no pass / fail words (banned-phrase list)', !deny.some((d) => d.test(allow.reduce((t, a) => t.replace(a, ' '), body))) && !PASSFAIL.test(body), body.slice(0, 200));
    check('report summary: the written text if the AI answered, else the honest "not available" line with a try-again button', R.summary.state === 'ai' ? (await text(p.page, '[data-testid=report-summary]')).includes(R.summary.text.slice(0, 30)) : (await has(p.page, '[data-testid=report-refresh]')), R.summary);
    if (R.nextSteps.length) {
      check('report "what next": every step the server sent is a button with words (no raw key)', (await count(p.page, '[data-testid=report-next] button')) >= 1 && !/learning\.report/.test(await text(p.page, '[data-testid=report-next]')), R.nextSteps);
    } else check('report has no next steps for this result (server)', true);
    await fit(p.page, 'report');
    await hindiDark(p.page, 'report');
    if (R.summary.state !== 'ai' && (await has(p.page, '[data-testid=report-refresh]'))) {
      await tap(p.page, '[data-testid=report-refresh]');
      await sleep(1500);
      check('report: "try the written summary again" calls POST report/refresh and the page stays whole', (await has(p.page, '[data-state=ready]')) && (await has(p.page, '[data-testid=report-summary]')));
    }
    // the completed state on the journey home and on the Home card
    await open(p.page, '/journey');
    await waitFor(() => has(p.page, '[data-journey-state]'), 30000);
    const jt = await mainText(p.page);
    check('journey home: no running path and a finished one = "finished" state with the report button (not "start a path")', (await attr(p.page, '[data-journey-state]', 'data-journey-state')) === 'finished' && (await has(p.page, '[data-testid=journey-report]')) && !(await has(p.page, '[data-testid=journey-none]')), jt.slice(0, 200));
    check('finished state: a new path can be started, there is no roadmap or switch for a finished path', (await has(p.page, '[data-testid=journey-newpath]')) && !(await has(p.page, '[data-testid=journey-roadmap]')));
    await fit(p.page, 'journey finished');
    await hindiDark(p.page, 'journey finished');
    await tap(p.page, '[data-testid=journey-report]');
    check('the report button opens the report of the finished path', !!(await waitFor(async () => (await where(p.page)) === `/journey/report?e=${fid}`, 8000)) && !!(await waitFor(() => has(p.page, '[data-state=ready]'), 30000)));
    await open(p.page, '/home');
    check('Home card: "finished" state, one card', !!(await waitFor(async () => (await attr(p.page, '[data-journey-card]', 'data-journey-card')) === 'finished', 30000)) && (await count(p.page, '[data-journey-card]')) === 1, await attr(p.page, '[data-journey-card]', 'data-journey-card'));
    // the lists the app uses to find a finished path
    const cur = (await get(F, '/api/enrollments/current')).json;
    const list = await get(F, '/api/enrollments?status=completed&lang=en');
    const item = list.json.enrollments?.[0] || {};
    check('API: current has lastCompleted and enrollments?status=completed lists the path with every field the client reads', cur.enrollment === null && cur.lastCompleted?.id === fid && cur.lastCompleted.reportReady === true && ['id', 'programCode', 'lang', 'status', 'startedOn', 'plannedEnd', 'completedAt', 'daysTotal', 'learningDaysDone', 'extensionDays', 'reportReady'].every((k) => k in item) && item.id === fid, { cur, item });
    await p.ctx.close();
  }
  {
    // ---- a path that is still running has no final report: 404 NO_REPORT, a kind line; another learner's path: 404, the not-available card
    const { u, id } = await fresh('p20', 0);
    const api = await get(u, `/api/enrollments/${id}/report`);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/report');
    const st = await known(p.page, ['[data-state=none]', '[data-state=ready]', '[data-state=off-route]', '[data-state=error]'], 30000);
    check('running path: API 404 NO_REPORT, the screen says "your summary appears when you finish the final check"', api.status === 404 && api.json.error === 'NO_REPORT' && st === '[data-state=none]' && /finish the final check/.test(await mainText(p.page)), { api: api.json, st });
    const foreign = await get(u, `/api/enrollments/${fid}/report`);
    await open(p.page, `/journey/report?e=${fid}`);
    const st2 = await known(p.page, ['[data-state=off-route]', '[data-state=ready]', '[data-state=none]', '[data-state=error]'], 30000);
    check('another learner\'s path: API 404 NOT_FOUND (never 403 or the data) and the screen shows the kind "not available" card', foreign.status === 404 && foreign.json.error === 'NOT_FOUND' && st2 === '[data-state=off-route]', { foreign: foreign.status, st2 });
    await p.ctx.close();
  }
  {
    // ---- weekly summary (p30, week 1 = days 1-7)
    const { u, id } = await fresh('p30', 0);
    await markDone(DB, id, 7, YEST);
    const wk = await get(u, `/api/enrollments/${id}/report?period=w1`);
    check('API: report?period=w1 is the weekly summary of days 1 to 7', wk.status === 200 && wk.json.kind === 'weekly' && wk.json.enrollment.fromDay === 1 && wk.json.enrollment.toDay === 7 && wk.json.enrollment.daysDone === 7, wk.json);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/manage');
    await waitFor(() => has(p.page, '[data-testid=manage-progress]'), 30000);
    check('manage: a "Week 1 summary" row appears once the weekly review day is done (and none for weeks not done)', !!(await waitFor(() => has(p.page, '[data-testid=week-1]'), 20000)) && !(await has(p.page, '[data-testid=week-2]')), await mainText(p.page).then((t) => t.slice(0, 200)));
    await tap(p.page, '[data-testid=week-1]');
    const st = await known(p.page, ['[data-state=week]', '[data-state=off-route]', '[data-state=none]', '[data-state=error]'], 30000);
    check('the weekly summary opens: title, the days, from GET report?period=w1', st === '[data-state=week]' && /Week 1 summary/.test(await text(p.page, '[data-testid=week-title]')) && (await text(p.page, '[data-testid=week-days]')) === 'Days 1 to 7: 7 learning days done', { st, t: await text(p.page, '[data-testid=week-days]') });
    check('weekly summary: honest estimate note, no pass / fail', !PASSFAIL.test(await mainText(p.page)));
    await fit(p.page, 'weekly summary');
    const w2 = await get(u, `/api/enrollments/${id}/report?period=w2`);
    await open(p.page, `/journey/report?e=${id}&period=w2`);
    check('week 2 not done: API 404 NO_REPORT and the kind line on the screen', w2.status === 404 && w2.json.error === 'NO_REPORT' && !!(await known(p.page, ['[data-state=none]'], 30000)));
    await p.ctx.close();
  }

  // ============================================================ 5. pause, resume, stop on the manage screen
  section('5. manage: pause and resume the same day, stop; the long pause comes later');
  {
    const { u, id } = await fresh('p30', 0);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/manage');
    await waitFor(() => has(p.page, '[data-testid=pause]'), 30000);
    await tap(p.page, '[data-testid=pause]');
    check('pause on the screen: the database says paused, the screen says the dates move while resting', !!(await waitFor(() => has(p.page, '[data-testid=msg-paused]'), 15000)) && (await enr(id)).status === 'paused');
    await waitFor(() => has(p.page, '[data-testid=resume]'), 20000);
    await tap(p.page, '[data-testid=resume]');
    check('resume the same day on the screen: active again, no welcome-back day, the new end date is shown', !!(await waitFor(() => has(p.page, '[data-testid=msg-resumed]'), 15000)) && (await enr(id)).status === 'active' && !(await rows(id)).some((r) => r.kind === 'welcome_back') && /running again/.test(await text(p.page, '[data-testid=msg-resumed]')), (await mainText(p.page)).slice(0, 160));
    const keys = await adjKeys(id);
    check('plan-change keys paused and resumed are in the log', keys.includes('learning.adj.paused') && keys.includes('learning.adj.resumed'), keys);
    await waitFor(() => has(p.page, '[data-testid=stop]'), 20000);
    await tap(p.page, '[data-testid=stop]');
    await waitFor(() => has(p.page, '[data-testid=stop-confirm]'), 10000);
    await tap(p.page, '[data-testid=stop-confirm]');
    check('stop on the screen: the path is stopped (history kept), the screen says so and offers a new path', !!(await waitFor(() => has(p.page, '[data-testid=msg-stopped]'), 15000)) && (await enr(id)).status === 'stopped' && (await rows(id)).length >= 30 && (await adjKeys(id)).includes('learning.adj.stopped'));
    await open(p.page, '/journey');
    await waitFor(() => has(p.page, '[data-journey-state]'), 30000);
    check('after a stop the journey home offers a new path (a stopped path is not "finished")', (await attr(p.page, '[data-journey-state]', 'data-journey-state')) === 'none');
    await p.ctx.close();
  }

  // ============================================================ 6. ten days later: long pause, revision, switch
  section('6. a real lesson day, then ten days later (test clock): the long pause resumes with a welcome-back day, revision session, switch path');
  const R = await newUser(); const rid0 = await enroll(R, 'p20');
  await playDay(R, rid0, 1);
  const items0 = await q(DB, 'SELECT item_key, reps, due_ms FROM DB.revision_items WHERE mobile = ?', [R.mobile]);
  check('day 1 of the real p20 content was played through the API and created revision words for the learner', items0.length >= 5, items0.length);
  {
    // ---- an open check blocks a switch: 409 NOT_NOW, shown kindly (before the clock moves)
    const { u, id } = await fresh('p20', 0);
    await markDone(DB, id, 5, YEST);
    const stc = await post(u, `/api/enrollments/${id}/milestones/cp1/start`);
    const pv = await post(u, `/api/enrollments/${id}/switch/preview`, { toProgram: 'p30' });
    check('API: with a check open the switch preview answers 409 NOT_NOW (reason ASSESSMENT_OPEN)', stc.status === 200 && pv.status === 409 && pv.json.error === 'NOT_NOW' && pv.json.reason === 'ASSESSMENT_OPEN', pv.json);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/switch');
    await waitFor(() => has(p.page, '[data-state=ready]'), 30000);
    await tap(p.page, '[data-testid=to-p30]');
    check('screen: "You cannot change the path right now. Finish the check that is open first."', !!(await waitFor(() => has(p.page, '[data-testid=switch-notnow]'), 15000)) && /Finish the check that is open/.test(await text(p.page, '[data-testid=switch-notnow]')) && !(await has(p.page, '[data-testid=switch-preview]')));
    await p.ctx.close();
  }
  await clock(`${LATER}T06:00:00Z`);
  {
    // ---- the long pause (more than 8 days) ends with a welcome-back day and the short check
    const { u, id } = LONG_PAUSE;
    const e0 = await enr(id);
    const p = await phone(seedFor(u));
    await open(p.page, '/journey/manage');
    await waitFor(() => has(p.page, '[data-testid=resume]'), 30000);
    check('after ten days the path is still paused and offers "resume"', e0.status === 'paused' && (await attr(p.page, '[data-state=ready]', 'data-status')) === 'paused');
    await tap(p.page, '[data-testid=resume]');
    const ok = await waitFor(() => has(p.page, '[data-testid=msg-resumed]'), 15000);
    const e1 = await enr(id); const rs = await rows(id);
    check('resume on the screen: active again, welcome-back and the quick check were added (database), the screen says "Welcome back"', !!ok && e1.status === 'active' && rs.some((r) => r.kind === 'welcome_back') && rs.some((r) => r.kind === 'mini_assessment') && /Welcome back/.test(await text(p.page, '[data-testid=msg-resumed]')), { status: e1.status, kinds: rs.slice(0, 3).map((r) => r.kind) });
    check('the extension counts the real days of the pause (10)', e1.extension_days - e0.extension_days === 10, { before: e0.extension_days, after: e1.extension_days });
    check('the log has learning.adj.resumed and the learner is not behind any more', (await adjKeys(id)).includes('learning.adj.resumed') && (await get(u, `/api/enrollments/${id}/catchup`)).json.level === 0);
    await p.ctx.close();
  }
  {
    // ---- the revision session: the words due ten days after day 1
    const due = (await get(R, `/api/enrollments/${rid0}/revision/due?limit=20`)).json;
    check('API: revision/due lists the words that fell due, each with text and meaning', due.items.length >= 5 && due.items.every((i) => i.itemKey && i.text && i.meaning) && due.count >= due.items.length, due.items?.slice(0, 2));
    const before = new Map((await q(DB, 'SELECT item_key, reps, lapses FROM DB.revision_items WHERE mobile = ?', [R.mobile])).map((r) => [r.item_key, r]));
    const p = await phone(seedFor(R));
    await open(p.page, '/journey/revision');
    const st = await known(p.page, ['[data-state=ready]', '[data-state=empty]', '[data-state=off-route]', '[data-state=error]'], 30000);
    check('screen: the revision session starts from the real route with the same number of words', st === '[data-state=ready]' && new RegExp(`\\b${due.items.length}\\b`).test(await text(p.page, '[data-testid=rev-count]')), { st, t: await text(p.page, '[data-testid=rev-count]') });
    await fit(p.page, 'revision card');
    await hindiDark(p.page, 'revision');
    let first = true; let seen = 0; let wordOk = true;
    for (let k = 0; k < due.items.length; k++) {
      await waitFor(() => has(p.page, '[data-testid=rev-show]'), 15000);
      await tap(p.page, '[data-testid=rev-show]');
      const w = await text(p.page, '[data-testid=rev-word]');
      if (w !== due.items[k].text) wordOk = false;
      await tap(p.page, first ? '[data-testid=grade-1]' : '[data-testid=grade-3]'); first = false; seen++;
      await waitFor(async () => (await has(p.page, '[data-state=done]')) || (await has(p.page, '[data-testid=rev-show]')) || (await has(p.page, '[data-testid=rev-save-fail]')), 15000);
      if (await has(p.page, '[data-testid=rev-save-fail]')) break;
    }
    check('each word shows the answer the server sent (the word) after "show"', wordOk);
    await waitFor(() => has(p.page, '[data-state=done]'), 20000);
    check('the session ends with "Revision done" and the number of words', /You went through \d+ words/.test(await mainText(p.page)) && !(await has(p.page, '[data-testid=rev-save-fail]')), (await mainText(p.page)).slice(0, 120));
    const after = new Map((await q(DB, 'SELECT item_key, reps, lapses, last_ms, due_ms, ladder_step, strength FROM DB.revision_items WHERE mobile = ?', [R.mobile])).map((r) => [r.item_key, r]));
    const nowMs = Date.parse(`${LATER}T06:00:00Z`);
    check('database: every word shown was reviewed ONCE by the real route (reps + 1, last = the test clock)', due.items.every((i) => after.get(i.itemKey).reps === before.get(i.itemKey).reps + 1 && Number(after.get(i.itemKey).last_ms) === nowMs), due.items.map((i) => [before.get(i.itemKey)?.reps, after.get(i.itemKey)?.reps]).slice(0, 4));
    const lapsed = after.get(due.items[0].itemKey);
    check('the word marked "forgot" comes back soon (due within 15 minutes), the others move on by days', Number(lapsed.due_ms) - nowMs <= 15 * 60000 && due.items.slice(1).every((i) => Number(after.get(i.itemKey).due_ms) - nowMs > DAY_MS * 0.9), { lapsed: Number(lapsed.due_ms) - nowMs });
    // (an identical card to the stored review is the idempotent replay, answered with the stored state; a different one is refused)
    // what the old screen sent (a card made on the phone from a new card) is refused for a word that was seen before: the screen no longer sends one
    const seenItem = due.items[1].itemKey;
    const old = await post(R, `/api/enrollments/${rid0}/revision/review`, { itemKey: seenItem, grade: 3, card: { s: 1, d: 5, reps: 1, lapses: 0, last: nowMs - 1000, due: nowMs + DAY_MS, state: 2 }, clientRequestId: rid('o') });
    check('the server refuses a phone-made card for a word seen before (400 BAD_CARD), so the screen sends only the grade', old.status === 400 && old.json.error === 'BAD_CARD', old.json);
    check('an unknown word is 404 NO_ITEM (not "route missing")', (await post(R, `/api/enrollments/${rid0}/revision/review`, { itemKey: 'GREET.nothing.here', grade: 3 })).json.error === 'NO_ITEM');
    await p.page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Check for more/.test(b.textContent))?.click());
    const again = await known(p.page, ['[data-state=ready]', '[data-state=empty]'], 20000);
    check('"Check for more" asks again: only the forgotten word is due', again === '[data-state=ready]' && /\b1\b/.test(await text(p.page, '[data-testid=rev-count]')), { again, t: await text(p.page, '[data-testid=rev-count]') });
    await tap(p.page, '[data-testid=rev-show]'); await tap(p.page, '[data-testid=grade-4]');
    await waitFor(() => has(p.page, '[data-state=done]'), 15000);
    await p.page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Check for more/.test(b.textContent))?.click());
    check('then nothing is due: the kind "nothing to revise" card', !!(await known(p.page, ['[data-state=empty]'], 20000)) && (await has(p.page, '[data-testid=rev-empty]')));
    await p.ctx.close();
  }
  {
    // ---- switch path, nothing lost (the learner of the real day 1 goes from p20 to p30)
    const count = async (sql, params) => Number((await q(DB, sql, params))[0].n);
    const snap = async () => ({
      days: await count('SELECT COUNT(*) n FROM DB.enrollment_days WHERE enrollment_id = ?', [rid0]), blocks: await count('SELECT COUNT(*) n FROM DB.day_blocks b JOIN DB.enrollment_days d ON d.id = b.day_id WHERE d.enrollment_id = ?', [rid0]),
      mastery: await count('SELECT COUNT(*) n FROM DB.topic_mastery WHERE mobile = ?', [R.mobile]), revision: await count('SELECT COUNT(*) n FROM DB.revision_items WHERE mobile = ?', [R.mobile]),
      history: await count('SELECT COUNT(*) n FROM DB.learner_skill_history WHERE mobile = ?', [R.mobile]), done: await count("SELECT COUNT(*) n FROM DB.enrollment_days WHERE enrollment_id = ? AND state = 'done'", [rid0]),
    });
    const before = await snap();
    const p = await phone(seedFor(R));
    await open(p.page, '/journey/manage');
    await waitFor(() => has(p.page, '[data-testid=manage-switch]'), 30000);
    await tap(p.page, '[data-testid=manage-switch]');
    await waitFor(() => has(p.page, '[data-state=ready]'), 30000);
    check('switch screen: "Nothing you finished is lost", the other two paths', /Nothing you finished is lost/.test(await mainText(p.page)) && (await count_(p.page, '[data-testid^=to-]')) === 2);
    await tap(p.page, '[data-testid=to-p45]');
    const sv45 = await post(R, `/api/enrollments/${rid0}/switch/preview`, { toProgram: 'p45' });
    check('preview of the 45-day path: the server note about stage tests (hardNote) is on the screen, with the new end date', !!(await waitFor(() => has(p.page, '[data-testid=switch-preview]'), 15000)) && sv45.json.notes.includes('learning.switch.hardNote') && /stage tests/.test(await text(p.page, '[data-testid=switch-note-hardNote]')) && (await text(p.page, '[data-testid=switch-newend]')).includes(dateIn(sv45.json.newEndDate)), sv45.json.notes);
    await fit(p.page, 'switch preview');
    await hindiDark(p.page, 'switch preview');
    await tap(p.page, '[data-testid=to-p30]');
    const sv = await post(R, `/api/enrollments/${rid0}/switch/preview`, { toProgram: 'p30' });
    await waitFor(async () => (await text(p.page, '[data-testid=switch-newend]'))?.includes(dateIn(sv.json.newEndDate)), 15000);
    check('preview of the 30-day path: the new end date, "nothing lost", what is skipped because it is known (if any)', sv.status === 200 && (await text(p.page, '[data-testid=switch-newend]')).includes(dateIn(sv.json.newEndDate)) && (await has(p.page, '[data-testid=switch-note-nothingLost]')) && (sv.json.credited.length ? await has(p.page, '[data-testid=switch-credited]') : !(await has(p.page, '[data-testid=switch-credited]'))), sv.json.credited);
    await tap(p.page, '[data-testid=switch-confirm]');
    await waitFor(async () => (await where(p.page)) === '/journey/roadmap', 20000);
    const old = await enr(rid0);
    const nw = (await q(DB, "SELECT * FROM DB.enrollments WHERE mobile = ? AND status = 'active'", [R.mobile]))[0];
    const after = await snap();
    check('confirm on the screen: the old path is "switched" (kept), a new 30-day path is active', old.status === 'switched' && nw && nw.program_code === 'p30' && nw.id === (await q(DB, 'SELECT switched_to FROM DB.enrollments WHERE id = ?', [rid0]))[0].switched_to, { old: old.status, nw: nw?.program_code });
    check('nothing lost (database): the old path keeps its days, blocks and done days; mastery, revision words and skill history are all still there', JSON.stringify(after) === JSON.stringify(before), { before, after });
    check('the switch is logged (path_switches, learning.adj.switch on the new path and learning.adj.switched on the old one)', Number((await q(DB, 'SELECT COUNT(*) n FROM DB.path_switches WHERE mobile = ?', [R.mobile]))[0].n) === 1 && (await adjKeys(nw.id)).includes('learning.adj.switch') && (await adjKeys(rid0)).includes('learning.adj.switched'));
    await open(p.page, '/journey');
    await waitFor(() => has(p.page, '[data-journey-state]'), 30000);
    check('journey home now shows the new 30-day path', (await attr(p.page, '[data-journey-state]', 'data-journey-state')) === 'active' && /of 30 lessons done/.test(await mainText(p.page)), (await mainText(p.page)).slice(0, 160));
    await p.ctx.close();
  }
  check('no console errors in any screen of this test', !consoleErrors.length, consoleErrors.slice(0, 4));

  // ============================================================ 7. switch OFF
  section('7. server switch OFF: the route is really 404 and the screens say so kindly');
  {
    await stop(S);
    S = await learningServer(API_PORT, DB, { PROGRAMS_ON: '', DATA_DIR: DIR, BOLO_TEST_NOW: `${LATER}T06:00:00Z` });
    const gone = await get(R, `/api/enrollments/${rid0}/catchup`);
    check('API: with the switch off the M6 routes answer 404', gone.status === 404 && (await get(R, `/api/enrollments/${rid0}/revision/due`)).status === 404 && (await get(R, `/api/enrollments/${rid0}/report`)).status === 404, gone.status);
    const po = await phone(seedFor(R));
    for (const pth of ['/journey/catchup', '/journey/revision', '/journey/report', '/journey/switch', '/journey/manage', '/journey/milestone/cp1']) {
      await open(po.page, pth);
      check(`${pth}: a kind "not available" card (not a blank page, not a crash)`, !!(await waitFor(() => has(po.page, '[data-state=off]'), 25000)) && /not (available|switched on)/i.test(await mainText(po.page)), pth);
    }
    await fit(po.page, 'm6 off');
    await po.ctx.close();
  }
  check('no console errors at the end', !consoleErrors.length, consoleErrors.slice(0, 4));
}
let LONG_PAUSE = null;

try { await main(); } catch (e) { check('test script ran to the end', false, String(e?.stack || e).slice(0, 700)); }
finally {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* gone */ }
  await stopAll(); await dropAll();
  console.log(`\nscreenshots: ${SHOTS}`);
  summary();
}
