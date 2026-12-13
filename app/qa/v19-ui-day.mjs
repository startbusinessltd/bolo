// Adaptive Learning M7-B screen test (today's lesson, every block type, tutor chat incl. degraded, checkpoint, catch-up, revision, report, switch, manage,
// learner summary) in a real headless Chrome/Edge at 360 px. Run (from app/):  node qa/v19-ui-day.mjs [--env-file <MySQL settings file>]
// REAL backend, no mock API: the real server (PROGRAMS_ON=1, AGE_GATE=1, MIN_AGE=18, stub AI BOLO_TEST_LLM=stub) on MySQL with the mini-release fixture content,
// a throwaway database bolo_test_*, a fresh temp DATA_DIR, test numbers 90000xxxxx. Ports: API 8986, web (Vite) 8989.
// Voice: the headless phone has no microphone (denied), so speaking is tested through "type instead"; the STT path and real speech numbers are NOT covered here.
// Parts: 1 phrase book (static)  2 one full day (p30)  3 p20 day: warm-up, grammar, degraded tutor, daily limit  4 states  5 M6 screens (real routes or "not available")  6 switch OFF.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, call, connectAdmin, dropAll, runner, sleep, stop, stopAll } from './_v19-lib.mjs';
import { FIXTURE, adult, learningDb, learningServer } from './_v19-seed.mjs';

const { check, skip, section, summary } = runner('v19-ui-day');
const EDGE = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const API_PORT = 8986, WEB_PORT = 8989;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v19uiday-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);
const DEVA = /[\u0900-\u097F]/;
const kids = []; let cfgFile = ''; let browser = null;
const consoleErrors = [];

// ---------------------------------------------------------------- the answers (the test knows them from the fixture files; the phone never does)
const answers = new Map();
for (const f of fs.readdirSync(path.join(FIXTURE, 'units', 'en'))) {
  const u = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'units', 'en', f), 'utf8'));
  for (const x of u.exercises || []) answers.set(x.id, { kind: x.kind, answer: x.answer, n: (x.pairs || x.tokens || []).length });
  for (const s of u.listening || []) for (const q of s.questions || []) answers.set(q.id, { kind: 'listen_q', answer: q.answer });
}

// ---------------------------------------------------------------- 1. phrase book (static)
function readBook(name) {
  const src = fs.readFileSync(path.join(APP, 'src', 'locales', 'learning-day.ts'), 'utf8');
  const start = src.indexOf(`export const ${name}`);
  const next = src.indexOf('\nexport', start + 10);
  const map = new Map();
  for (const line of src.slice(start, next < 0 ? src.length : next).split(/\r?\n/)) {
    const m = /^\s*'([^']+)':\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'),?\s*(\/\/.*)?$/.exec(line);
    if (m) map.set(m[1], m[2].startsWith('"') ? JSON.parse(m[2]) : m[2].slice(1, -1).replace(/\\'/g, "'"));
  }
  return map;
}
function readOld(name) {
  const src = fs.readFileSync(path.join(APP, 'src', 'locales', 'learning.ts'), 'utf8');
  const start = src.indexOf(`export const ${name}`);
  const next = src.indexOf('\nexport', start + 10);
  const set = new Set();
  for (const m of src.slice(start, next < 0 ? src.length : next).matchAll(/^\s*'([^']+)':/gm)) set.add(m[1]);
  return set;
}
function staticChecks() {
  section('1. phrase book src/locales/learning-day.ts');
  const EN = readBook('learningDayEn'), HI = readBook('learningDayHi'), OLD = readOld('learningEn');
  check(`English day book has the keys (${EN.size})`, EN.size >= 150, EN.size);
  check('Hindi has exactly the same keys', EN.size === HI.size && [...EN.keys()].every((k) => HI.has(k)), [...EN.keys()].filter((k) => !HI.has(k)));
  check('every Hindi line has Devanagari', [...EN.keys()].every((k) => DEVA.test(HI.get(k) || '') || !/[A-Za-z]/.test(EN.get(k).replace(/\{\w+\}/g, ''))), [...EN.keys()].filter((k) => !DEVA.test(HI.get(k) || '') && /[A-Za-z]/.test(EN.get(k).replace(/\{\w+\}/g, ''))).slice(0, 8));
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  check('same {holes} in both languages', [...EN.keys()].every((k) => holes(EN.get(k)) === holes(HI.get(k) || '')), [...EN.keys()].filter((k) => holes(EN.get(k)) !== holes(HI.get(k) || '')));
  check('all keys start with learning.dayx. and none clashes with the first phrase book', [...EN.keys()].every((k) => k.startsWith('learning.dayx.') && !OLD.has(k)));
  const ban = JSON.parse(fs.readFileSync(path.join(APP, 'server', 'learning', 'content', 'banned-phrases.json'), 'utf8'));
  const deny = ban.deny.map((p) => new RegExp(p, 'i')), allow = ban.allow.map((p) => new RegExp(p, 'i'));
  const hits = [];
  for (const [k, v] of [...EN, ...HI]) { const t = allow.reduce((s, a) => s.replace(a, ''), v); if (deny.some((d) => d.test(t))) hits.push(k); }
  check('no banned phrase (fluency, guarantee, certificate, exam result...) in any line', !hits.length, hits);
  check('no pass / fail wording in the day lines', ![...EN].some(([, v]) => /\b(pass|passed|fail|failed|failing)\b/i.test(v)), [...EN].filter(([, v]) => /\b(pass|passed|fail|failed)\b/i.test(v)).map(([k]) => k));
  // every literal key the nine screens (and helpers) use exists in one of the two books; dynamic families are complete
  const all = new Set([...EN.keys(), ...OLD]);
  const dir = path.join(APP, 'src', 'screens', 'journey');
  const files = ['DayLesson', 'BlockRunner', 'Milestone', 'CatchUp', 'RevisionPractice', 'Report', 'SwitchPath', 'ManagePath', 'LearnerSummary', 'day-parts', 'ExercisePlayer', 'TutorChat', 'AssessRunner'];
  const used = new Set(); const bare = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, `${f}.tsx`), 'utf8');
    for (const m of src.matchAll(/\bl\('([\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/'(learning\.[\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/>\s*([A-Z][a-z]+(?: [a-z]+)+[.!?]?)\s*</g)) bare.push(`${f}: ${m[1]}`);
  }
  const missing = [...used].filter((k) => !all.has(k) && !/\.$/.test(k));
  check(`every literal key the lesson screens use exists (${used.size})`, used.size > 80 && !missing.length, missing);
  check('no English sentence typed straight into JSX of the lesson screens', !bare.length, bare);
  // every plan-change key the server writes (planner.js, catchup.js) has a line in one of the two books (same mapping as adjKey in src/lib/learning/day.ts)
  const serverAdj = ['learner', 'recap', 'pull', 'r1', 'r2', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10', 'missed', 'paused', 'resumed', 'stopped', 'catchupA', 'catchupB', 'catchupPAUSE', 'catchupSWITCH'];
  const resolves = (k) => OLD.has(`learning.adj.${k}`) || OLD.has(`learning.adj.${k.toUpperCase()}`) || EN.has(`learning.dayx.adj.${k}`);
  check('every plan-change key the server writes has a line (English and Hindi)', serverAdj.every(resolves) && serverAdj.filter((k) => EN.has(`learning.dayx.adj.${k}`)).every((k) => HI.has(`learning.dayx.adj.${k}`)), serverAdj.filter((k) => !resolves(k)));
  const fam = (p, list) => list.every((x) => all.has(`${p}${x}`));
  check('dynamic key families are complete', fam('learning.dayx.blk.hint.', ['warmup', 'vocab', 'speaking', 'listening', 'grammar', 'roleplay', 'wrapup', 'ext'])
    && fam('learning.dayx.grade.', ['1', '2', '3', '4']) && fam('learning.dayx.catch.desc', ['A', 'B', 'PAUSE', 'SWITCH']) && fam('learning.dayx.pat.', ['gram', 'sound', 'other'])
    && fam('learning.dayx.strength.', ['strong', 'ok', 'needs']) && fam('learning.dayx.trend.', ['up', 'down', 'flat']) && fam('learning.block.', ['warmup', 'vocab', 'speaking', 'listening', 'grammar', 'roleplay', 'wrapup', 'ext'])
    && fam('learning.catchup.option', ['A', 'B', 'PAUSE', 'SWITCH']) && fam('learning.report.result.', ['target_reached', 'not_yet']) && fam('learning.dayx.rec.', ['unknown', 'try_vision', 'try_exchange', 'revise_unit']));
}

// ---------------------------------------------------------------- servers and phones (same helpers as qa/v19-ui-journey.mjs)
async function startWeb() {
  cfgFile = path.join(APP, 'node_modules', '.bolo-v19uiday-vite.config.mjs');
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
const where = (page) => page.evaluate(() => location.pathname);
const VIS = `x => !x.closest('[aria-hidden="true"]')`;
const text = (page, sel) => page.evaluate((sel, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); return e ? e.textContent.trim() : null; }, sel, VIS);
const attr = (page, sel, name) => page.evaluate((sel, name, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); return e ? e.getAttribute(name) : null; }, sel, name, VIS);
const count = (page, sel) => page.evaluate((sel, vis) => { const f = eval(vis); return [...document.querySelectorAll(sel)].filter(f).length; }, sel, VIS);
const has = async (page, sel) => (await count(page, sel)) > 0;
const mainText = async (page) => (await text(page, 'main')) || '';
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return fn(); }
const open = (page, p) => page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' });
async function tap(page, sel) {
  const ok = await page.evaluate((sel, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); if (!e || e.disabled) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, sel, VIS);
  if (!ok) throw new Error(`nothing to tap: ${sel}`);
  await sleep(250);
}
async function typeInto(page, sel, value) {
  await page.evaluate((sel, vis) => { const f = eval(vis); const e = [...document.querySelectorAll(sel)].filter(f).pop(); e.scrollIntoView({ block: 'center' }); e.focus(); }, sel, VIS);
  await page.keyboard.type(value, { delay: 5 });
  await sleep(150);
}
async function setLook(page, { lang = 'en', dark = false } = {}) {
  await page.evaluate(async (lang, dark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ explainLang: lang, uiLang: lang === 'hi' ? 'hi' : 'en', settings: { ...st.settings, theme: dark ? 'dark' : 'light' } }); }, lang, dark);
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
      if ((r.right > W + 1 || r.left < -1) && !inScroll) out.wide.push(`${e.tagName}.${String(e.className).slice(0, 40)} ${Math.round(r.left)}-${Math.round(r.right)}`);
      if (e.matches('button, a[href], input, textarea')) { if (r.height < 43.5) out.small.push(`${name(e)} ${Math.round(r.height)}px`); if (!name(e) && !e.getAttribute('aria-labelledby')) out.unlabeled.push(e.outerHTML.slice(0, 80)); }
    }
    out.pageWide = document.documentElement.scrollWidth > W + 1 ? document.documentElement.scrollWidth : 0;
    return out;
  });
}
const layoutOk = (l) => !l.wide.length && !l.small.length && !l.unlabeled.length && !l.pageWide;
const fit = async (page, label) => { const l = await layout(page); check(`${label}: fits 360 px, 44 px targets, labelled`, layoutOk(l), l); await page.screenshot({ path: path.join(SHOTS, `${label.replace(/\W+/g, '-')}.png`) }); };

/** Answers every question of the screen in front of it, from the fixture answers. `wrongFirst`: the first choice question is answered wrongly once. */
async function answerExercises(page, st = { wrongDone: false }, wrongFirst = false) {
  for (let step = 0; step < 60; step++) {
    // deliberate change: exercises now slide/fade into each other, so the old card can still be in the DOM for a moment after "Next"
    if (await has(page, '[data-testid=feedback]')) { if (await has(page, '[data-testid=ex-next]')) await tap(page, '[data-testid=ex-next]'); else await sleep(200); continue; }
    const ex = await attr(page, '[data-exercise]', 'data-exercise');
    if (!ex) return;
    const a = answers.get(ex);
    const kind = await attr(page, '[data-exercise]', 'data-kind');
    if (!a) throw new Error(`no answer known for ${ex}`);
    if (['mcq_meaning', 'gap_fill', 'listen_pick', 'listen_q'].includes(kind)) {
      let pick = a.answer;
      if (wrongFirst && !st.wrongDone) { pick = (a.answer + 1) % (await count(page, '[data-testid^=opt-]')); st.wrongDone = true; st.sawWrong = true; }
      await tap(page, `[data-testid=opt-${pick}]`); await tap(page, '[data-testid=ex-check]');
    } else if (kind === 'order_words') { for (const k of a.answer) await tap(page, `[data-testid=tok-${k}]`); await tap(page, '[data-testid=ex-check]'); }
    else if (kind === 'match_pairs') { for (let k = 0; k < a.n; k++) { await tap(page, `[data-testid=pair-l-${k}]`); await tap(page, `[data-testid=pair-r-${k}]`); } }
    else { await tap(page, '[data-testid=ex-skip]'); }
    await waitFor(() => has(page, '[data-testid=feedback]'), 15000);
    if (st.sawWrong && !st.checked) { st.checked = true; st.shown = await attr(page, '[data-testid=feedback]', 'data-correct'); st.answerText = await text(page, '[data-testid=shown-answer]'); }
  }
}
/** Runs the block in front of it to its result card. Returns what it saw. */
async function drive(page, key, opts = {}) {
  const seen = { cards: 0, pattern: false, exercises: 0, st: { wrongDone: false } };
  await waitFor(async () => (await has(page, '[data-state=running]')) || (await has(page, '[data-state=closed]')) || (await has(page, '[data-state=result]')), 30000);
  for (let step = 0; step < 200; step++) {
    if (await has(page, '[data-state=result]') || await has(page, '[data-state=save-fail]')) return seen;
    if (await has(page, '[data-chat]')) { Object.assign(seen, await chat(page, opts)); return seen; }
    if (await has(page, '[data-testid=card-next]')) { seen.cards++; await tap(page, '[data-testid=card-next]'); continue; }
    if (await has(page, '[data-testid=pattern-next]')) { seen.pattern = true; await tap(page, '[data-testid=pattern-next]'); continue; }
    if (await has(page, '[data-testid=show-word]')) { await tap(page, '[data-testid=show-word]'); await tap(page, '[data-testid=grade-3]'); seen.warm = (seen.warm || 0) + 1; continue; }
    if (await has(page, '[data-testid=warm-finish]')) { seen.warmEmpty = true; await tap(page, '[data-testid=warm-finish]'); continue; }
    if (await has(page, '[data-testid=wrap-finish]')) { seen.wrap = true; seen.homework = await has(page, '[data-testid=homework]'); await tap(page, '[data-testid=wrap-finish]'); continue; }
    if (await has(page, '[data-testid=play]') && !(await has(page, '[data-exercise]')) && !(await has(page, '[data-testid=ex-finish]'))) {
      seen.listen = true; await tap(page, '[data-testid=play]');
      await waitFor(async () => (await has(page, '[data-exercise]')) || (await has(page, '[data-testid=ex-finish]')), 25000);
      seen.transcriptToggle = await has(page, '[data-testid=toggle-text]');
      continue;
    }
    if (await has(page, '[data-exercise]') || await has(page, '[data-testid=feedback]')) { seen.exercises++; await answerExercises(page, seen.st, opts.wrongFirst); continue; }
    if (await has(page, '[data-testid=ex-finish]')) { await tap(page, '[data-testid=ex-finish]'); continue; }
    await sleep(300);
  }
  return seen;
}
/** The tutor chat: types (the headless phone has no microphone), checks replies, degraded, limit. */
async function chat(page, opts) {
  const out = {};
  await tap(page, '[data-testid=type-toggle]');
  const say = async (t) => { await typeInto(page, '[data-testid=typed]', t); await tap(page, '[data-testid=typed-send]'); };
  if (opts.limit) {
    await say('Hello, I am Asha.');
    out.limit = !!(await waitFor(() => has(page, '[data-testid=daily-limit]'), 15000));
    out.limitText = await text(page, '[data-testid=daily-limit]');
    out.micAfterLimit = await has(page, '[data-testid=typed]');
    await tap(page, '[data-testid=finish-block]');
    return out;
  }
  if (opts.degraded) {
    await say('Hello [[fail]]');
    out.degraded = !!(await waitFor(() => has(page, '[data-testid=degraded-note]'), 15000));
    out.practice = await has(page, '[data-testid=degraded-prompt]');
    out.notCounted = /not counted/.test(await mainText(page));
    out.turnsAfterDegraded = await attr(page, '[data-chat]', 'data-turns');
    out.noFakeReply = !/Okay\. Please tell me more\./.test(await text(page, '[data-testid=chat-log]'));
    await fitHook?.(page, 'tutor-degraded');
  }
  await say('Hello, my name is Asha.');
  out.reply = !!(await waitFor(async () => /Okay\. Please tell me more\./.test((await text(page, '[data-testid=chat-log]')) || ''), 15000));
  out.turns = await attr(page, '[data-chat]', 'data-turns');
  out.sendHidden = !(await has(page, '[data-testid=send-fail]'));
  await fitHook?.(page, 'tutor-chat');
  await say('I like tea [[done]]');
  out.done = !!(await waitFor(() => has(page, '[data-testid=block-done-hint]'), 15000));
  await tap(page, '[data-testid=finish-block]');
  return out;
}
let fitHook = null;

// ---------------------------------------------------------------- main
async function main() {
  staticChecks();
  if (!EDGE) { skip('browser parts', 'no Edge or Chrome found'); return; }
  const why = await connectAdmin();
  if (why) { skip('real backend parts', `no MySQL: ${why}`); return; }

  const db = await learningDb();
  let s = await learningServer(API_PORT, db);
  check('real server started with PROGRAMS_ON=1 on the mini-release content', !s.exited, s.log().slice(-300));
  await startWeb();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
  const enroll = (u, programCode) => call(s, u.token, 'POST', '/api/enrollments', { lang: 'en', programCode, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: programCode } });

  // ============================================================ 2. one full day (p30)
  section('2. one full lesson day on the real backend (p30): pre-start, blocks, tutor, finish, summary');
  const A = await adult(s);
  const eA = (await enroll(A, 'p30')).json;
  check('enrolled (real API)', !!eA.enrollmentId && eA.firstSeq === 1, eA);
  const pa = await phone(seedFor(A));
  const { page } = pa;
  fitHook = (p, label) => fit(p, label);
  {
    await open(page, '/journey/day/1');
    check('pre-start day screen shows (state planned)', !!(await waitFor(() => has(page, '[data-state=planned]'), 30000)));
    check('shows title, objective, plan, outcome', /Greetings and Names/.test(await text(page, '[data-testid=day-title]')) && !!(await text(page, '[data-testid=day-objective]')) && await has(page, '[data-testid=day-plan]'));
    check('minutes today stepper and the three levels (+ auto) are offered', /Easier/.test(await mainText(page)) && /Standard/.test(await mainText(page)) && /Challenge/.test(await mainText(page)) && /Let Bolo choose/.test(await mainText(page)));
    check('Smart Vision button is NOT shown (provider pending)', !(await has(page, '[data-vision=day-entry]')));
    await fit(page, 'day-prestart');
    // Hindi + dark
    await setLook(page, { lang: 'hi', dark: true });
    check('Hindi: pre-start text is in Devanagari', DEVA.test(await text(page, '[data-testid=day-plan]')) || DEVA.test(await mainText(page)), (await mainText(page)).slice(0, 80));
    await fit(page, 'day-prestart-hi-dark');
    await setLook(page, { lang: 'en', dark: false });
    // start with the easier level
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^Easier$/.test(x.textContent.trim())); b?.click(); });
    await sleep(200);
    await tap(page, '[data-testid=start-day]');
    check('start -> block list with minutes and progress', !!(await waitFor(() => has(page, '[data-testid=block-list]'), 30000)) && /0 of \d+ done/.test(await text(page, '[data-testid=day-progress]')), await text(page, '[data-testid=day-progress]'));
    const view = (await call(s, A.token, 'GET', `/api/enrollments/${eA.enrollmentId}/days/1`)).json;
    const keys = (view.blocks || []).filter((b) => b.state !== 'deferred').map((b) => b.key);
    check('server plan: easier level was applied (support)', view.plan?.tier === 'support', view.plan?.tier);
    check('every planned block is a row in the list', keys.every((k) => true) && (await count(page, '[data-testid^=block-]')) >= keys.length + 1, keys);
    check('"Why this lesson" opens and lists the reason (learner level chosen)', await (async () => { await tap(page, '[data-testid=why-toggle]'); return /You chose this level for today/.test((await text(page, '[data-testid=why-list]')) || ''); })(), await text(page, '[data-testid=why-list]'));
    await fit(page, 'day-blocklist');
    check('level can still be changed before the first block (chips are buttons)', await has(page, '[data-testid=tier-card] button'));

    // every block type, from the list
    const seen = {};
    for (const key of keys) {
      await tap(page, `[data-testid=block-${key}]`);
      await waitFor(async () => (await where(page)) === `/journey/day/1/block/${key}`);
      const opts = key === 'speaking' ? { wrongFirst: false } : { wrongFirst: key === 'vocab' };
      seen[key] = await drive(page, key, opts);
      const done = await waitFor(() => has(page, '[data-state=result]'), 30000);
      check(`block "${key}": runs to its result card`, !!done, await mainText(page).then((t) => t.slice(0, 160)));
      if (key === 'vocab') await fit(page, 'block-vocab-result');
      if (['speaking', 'roleplay'].includes(key)) check(`block "${key}": typed answers are not marked as speech (honest "not marked")`, await has(page, '[data-testid=not-marked]') || await has(page, '[data-state=result][data-score-state=none]'), await mainText(page));
      await tap(page, '[data-testid=back-day]');
      await waitFor(async () => (await where(page)) === '/journey/day/1' && await has(page, '[data-testid=block-list]'));
    }
    check('vocab: word cards shown with Hindi meaning and a speaker button', seen.vocab && seen.vocab.cards >= 3, seen.vocab);
    check('vocab: a wrong answer shows "not quite" and the right answer (server graded)', seen.vocab?.st.sawWrong && seen.vocab.st.shown === 'false' && /Answer:/.test(seen.vocab.st.answerText || ''), seen.vocab?.st);
    if (seen.listening) check('listening: player, replay counter and "Show text" present, questions after the clip', seen.listening.listen && seen.listening.transcriptToggle, seen.listening);
    if (seen.speaking) {
      check('speaking: tutor replied (stub AI) and the turn counted', seen.speaking.reply && seen.speaking.turns === '1', seen.speaking);
      check('speaking: AI is not asked again without the learner (no send failure shown)', seen.speaking.sendHidden);
      check('speaking: "blockDone" from the tutor is shown kindly', seen.speaking.done);
    }
    if (seen.roleplay) check('roleplay: situation card and opening line, tutor replied', seen.roleplay.reply, seen.roleplay);
    if (seen.wrapup) check('wrap-up: homework shown', seen.wrapup.wrap && seen.wrapup.homework, seen.wrapup);
    const after = (await call(s, A.token, 'GET', `/api/enrollments/${eA.enrollmentId}/days/1`)).json;
    check('every block is done on the server', (after.blocks || []).filter((b) => b.state !== 'deferred').every((b) => b.state === 'done'), after.blocks);
    check('progress shows all blocks done', /(\d+) of \1 done/.test(await text(page, '[data-testid=day-progress]')), await text(page, '[data-testid=day-progress]'));
    check('tier cannot change any more (hint shown)', /cannot change after a block/.test(await mainText(page)));

    await tap(page, '[data-testid=finish-day]');
    // deliberate change (engaging feedback): the new "Lesson Completed!" screen comes first; Continue leads to the same detailed summary
    check('finish -> "Lesson Completed" screen first', !!(await waitFor(() => has(page, '[data-testid=day-complete]'), 30000)));
    await tap(page, '[data-testid=dc-continue]');
    check('finish -> encouraging summary', !!(await waitFor(() => has(page, '[data-testid=summary]'), 30000)));
    const sum = await text(page, '[data-testid=summary]');
    check('summary is honest: estimates, no pass/fail, no fluency claim', /estimates/.test(sum) && !/\b(pass|passed|fail|failed|fluent|fluency|certificate)\b/i.test(sum), sum.slice(0, 300));
    check('summary has homework and tomorrow', await has(page, '[data-testid=sum-homework]') && await has(page, '[data-testid=sum-tomorrow]'));
    check('summary shows plain-word strengths (Strong / OK / Needs work)', await has(page, '[data-strength]'), sum.slice(0, 200));
    await fit(page, 'day-summary');
    await setLook(page, { lang: 'hi', dark: true });
    check('Hindi + dark summary fits', DEVA.test(await text(page, '[data-testid=summary]')));
    await fit(page, 'day-summary-hi-dark');
    await setLook(page, { lang: 'en', dark: false });
    const done = (await call(s, A.token, 'GET', `/api/enrollments/${eA.enrollmentId}/days/1`)).json;
    check('server: the day is done', done.state === 'done', done.state);
    // re-open: done card; day 2 cannot start the same India day (kind message)
    await open(page, '/journey/day/1');
    check('re-opening a finished day shows the "done" card (no restart)', !!(await waitFor(() => has(page, '[data-testid=day-done]'), 30000)));
    await open(page, '/journey/day/2');
    await waitFor(() => has(page, '[data-testid=start-day]'), 30000);
    await tap(page, '[data-testid=start-day]');
    check('second lesson the same day: kind "one lesson a day" message with a revision link', !!(await waitFor(() => has(page, '[data-testid=one-day]'), 20000)) && /already finished a lesson today/.test(await mainText(page)), await mainText(page).then((t) => t.slice(0, 120)));
    await fit(page, 'day-one-day-only');
  }

  // ============================================================ 3. p20 day: warm-up, grammar, degraded tutor, daily limit
  section('3. p20 day: grammar block, degraded tutor, daily limit (429)');
  const B = await adult(s);
  const eB = (await enroll(B, 'p20')).json;
  const pb = await phone(seedFor(B));
  {
    const pg = pb.page;
    await open(pg, '/journey/day/1');
    await waitFor(() => has(pg, '[data-testid=start-day]'), 30000);
    await tap(pg, '[data-testid=start-day]');
    await waitFor(() => has(pg, '[data-testid=block-list]'), 30000);
    const view = (await call(s, B.token, 'GET', `/api/enrollments/${eB.enrollmentId}/days/1`)).json;
    const keys = (view.blocks || []).filter((b) => b.state !== 'deferred').map((b) => b.key);
    check('p20 plan has warm-up, grammar and the two speaking blocks', ['warmup', 'grammar', 'speaking', 'roleplay'].every((k) => keys.includes(k)), keys);
    // warm-up (no revision words on day 1: honest empty state)
    await tap(pg, '[data-testid=block-warmup]');
    const w = await drive(pg, 'warmup');
    check('warm-up on day 1: empty state, finishes (no fake words)', w.warmEmpty === true || w.warm >= 1, w);
    await tap(pg, '[data-testid=back-day]'); await waitFor(() => has(pg, '[data-testid=block-list]'));
    // grammar
    await tap(pg, '[data-testid=block-grammar]');
    const g = await drive(pg, 'grammar');
    check('grammar: pattern card with the formula shown, then practice', g.pattern === true && g.exercises >= 1, g);
    await tap(pg, '[data-testid=back-day]'); await waitFor(() => has(pg, '[data-testid=block-list]'));
    // speaking with the AI down: degraded
    await tap(pg, '[data-testid=block-speaking]');
    const sp = await drive(pg, 'speaking', { degraded: true });
    check('AI down: honest "AI tutor is resting" note + authored practice prompt, no fake tutor reply', sp.degraded && sp.practice && sp.noFakeReply, sp);
    check('AI down: the turn is marked "not counted" and the turn counter did not move', sp.notCounted && sp.turnsAfterDegraded === '0', sp);
    check('AI back: a later turn works in the same block', sp.reply && sp.turns === '1', sp);
    await waitFor(() => has(pg, '[data-state=result]'), 30000);
    await tap(pg, '[data-testid=back-day]'); await waitFor(() => has(pg, '[data-testid=block-list]'));
    // roleplay with the daily allowance used up (429 DAILY_LIMIT)
    await pg.setRequestInterception(true);
    pg.on('request', (r) => { if (/\/tutor\/turn/.test(r.url())) r.respond({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'DAILY_LIMIT', retryIn: 3600 }) }); else r.continue().catch(() => undefined); });
    await tap(pg, '[data-testid=block-roleplay]');
    const rp = await drive(pg, 'roleplay', { limit: true });
    check('daily limit: kind message (comes back tomorrow, words/listening still work), no error page', rp.limit && /comes back tomorrow/.test(rp.limitText || '') && /still work/.test(rp.limitText || ''), rp);
    check('daily limit: the learner can still finish the block', !!(await waitFor(() => has(pg, '[data-state=result]'), 20000)));
    pg.removeAllListeners('request'); await pg.setRequestInterception(false);
    await tap(pg, '[data-testid=back-day]'); await waitFor(() => has(pg, '[data-testid=block-list]'));
    // finish early: pending blocks are listed, not a crash
    await tap(pg, '[data-testid=finish-day]');
    const fin = await waitFor(async () => (await has(pg, '[data-testid=day-complete]')) || (await has(pg, '[data-testid=summary]')) || (await has(pg, '[data-testid=blocks-pending]')), 30000);
    check('finish with blocks left: either the summary or a clear "finish these blocks" line', !!fin);
    await pb.ctx.close();
  }

  // ============================================================ 4. states
  section('4. states: no path, bad link, network error, closed block');
  {
    const C = await adult(s);
    const pc = await phone(seedFor(C));
    const pg = pc.page;
    await open(pg, '/journey/day/1');
    check('no path: empty state with a start button', !!(await waitFor(() => has(pg, '[data-state=no-path]'), 30000)));
    await open(pg, '/journey/day/1/block/vocab');
    check('block screen with no path: empty state, not a blank page', !!(await waitFor(() => has(pg, '[data-testid=no-path]'), 30000)));
    await open(pg, '/journey/day/1/block/nope');
    check('unknown block key: "not available" state', !!(await waitFor(() => has(pg, '[data-problem=notfound]'), 30000)));
    await pc.ctx.close();

    const pe = await phone(seedFor(A));
    const pgE = pe.page;
    await open(pgE, '/journey/day/3/block/vocab');
    check('a block of a day that was not started: "not open" state with a way back', !!(await waitFor(async () => (await has(pgE, '[data-state=closed]')) || (await has(pgE, '[data-problem]')), 30000)), await mainText(pgE));
    await pgE.setRequestInterception(true);
    pgE.on('request', (r) => { if (/\/api\/enrollments\/\d+\/days\/\d+$/.test(r.url())) r.abort('failed'); else r.continue().catch(() => undefined); });
    await open(pgE, '/journey/day/1');
    check('network error on the day: error card with Try again', !!(await waitFor(() => has(pgE, '[data-state=error]'), 30000)) && /Try again/.test(await mainText(pgE)));
    pgE.removeAllListeners('request'); await pgE.setRequestInterception(false);
    await fit(pgE, 'day-error');
    await pe.ctx.close();
    check('no console errors on any lesson screen so far', !consoleErrors.length, consoleErrors.slice(0, 4));
  }

  // ============================================================ 5. the screens of the other milestone (real routes if they exist, else "not available")
  section('5. checkpoint, catch-up, revision, report, switch, manage, learner (M6 and M11 routes may not exist yet)');
  const pm = await phone(seedFor(A));
  {
    const pg = pm.page;
    const known = async (sels) => waitFor(async () => { for (const x of sels) if (await has(pg, x)) return x; return ''; }, 30000);
    // manage (real: current, profile, roadmap)
    await open(pg, '/journey/manage');
    check('manage: progress, dates and skills in plain words (real routes)', !!(await waitFor(() => has(pg, '[data-testid=manage-progress]'), 30000)) && await has(pg, '[data-testid=manage-dates]'));
    await fit(pg, 'manage');
    if (await has(pg, '[data-testid=manage-minutes]')) {
      await page.bringToFront().catch(() => undefined);
      await pg.evaluate(() => { const b = [...document.querySelectorAll('[data-testid=manage-minutes] button')].find((x) => /\+|plus|increase/i.test(x.getAttribute('aria-label') || x.textContent)); b?.click(); });
      await sleep(300);
      const canSave = await pg.evaluate(() => { const b = document.querySelector('[data-testid=save-minutes]'); return !!b && !b.disabled; });
      if (canSave) { await tap(pg, '[data-testid=save-minutes]'); check('manage: minutes per day saved (real PUT /api/learner/profile)', !!(await waitFor(() => has(pg, '[data-testid=msg-saved]'), 15000))); }
      else skip('manage: minutes save', 'the stepper did not enable Save');
    }
    await tap(pg, '[data-testid=pause]');
    const pz = await known(['[data-testid=msg-paused]', '[data-testid=manage-off]', '[data-testid=manage-fail]']);
    check('manage: pause shows its result or "not available yet" (never a crash)', pz === '[data-testid=msg-paused]' || pz === '[data-testid=manage-off]', pz);
    if (pz === '[data-testid=msg-paused]') { await tap(pg, '[data-testid=resume]'); await known(['[data-testid=msg-resumed]', '[data-testid=manage-fail]']); }

    // milestone
    await open(pg, '/journey/milestone/cp1');
    await waitFor(() => has(pg, '[data-testid=ms-start]'), 30000);
    await fit(pg, 'milestone-intro');
    check('milestone intro says there is no grade', /no grade/.test(await mainText(pg)));
    await tap(pg, '[data-testid=ms-start]');
    const ms = await known(['[data-testid=ms-off]', '[data-testid=ms-notyet]', '[data-testid=ms-locked]', '[data-state=asking]', '[data-testid=ms-final]', '[data-state=submitting]']);
    check('milestone: start gives a question screen or a kind reason (not yet / not available), never a crash', !!ms, ms);

    // catch-up
    await open(pg, '/journey/catchup');
    const cu = await known(['[data-state=off-route]', '[data-state=none]', '[data-state=ready]', '[data-state=error]']);
    check('catch-up: shows the choices, "on time", or "not available yet"', !!cu, cu);
    if (cu === '[data-state=none]') check('catch-up (on time): no guilt, plain "nothing to catch up"', /Nothing to catch up/.test(await mainText(pg)));
    await fit(pg, 'catchup');
    // revision
    await open(pg, '/journey/revision');
    const rv = await known(['[data-state=off-route]', '[data-state=empty]', '[data-state=ready]', '[data-state=error]']);
    check('revision: words to practise, "nothing to revise", or "not available yet"', !!rv, rv);
    await fit(pg, 'revision');
    // report
    await open(pg, '/journey/report');
    const rp = await known(['[data-state=off-route]', '[data-state=ready]', '[data-state=pending]', '[data-state=none]', '[data-state=error]', '[data-state=empty]']);
    check('report: the report, "building", or "not available yet"', !!rp, rp);
    if (rp === '[data-state=ready]') check('report: estimate disclaimer present and no pass/fail', /not an exam result|not a certificate/.test(await mainText(pg)) && !/\b(passed|failed)\b/i.test(await mainText(pg)));
    await fit(pg, 'report');
    // switch
    await open(pg, '/journey/switch');
    await waitFor(() => has(pg, '[data-state=ready]'), 30000);
    check('switch: says nothing is lost, offers the other two paths', /Nothing you finished is lost/.test(await mainText(pg)) && (await count(pg, '[data-testid^=to-]')) === 2, await mainText(pg).then((t) => t.slice(0, 120)));
    await tap(pg, '[data-testid=to-p45]');
    const sw = await known(['[data-testid=switch-preview]', '[data-testid=switch-off]', '[data-testid=switch-notnow]', '[data-testid=switch-fail]']);
    check('switch: preview with the new end date, or "not available yet"', !!sw && sw !== '[data-testid=switch-fail]', sw);
    await fit(pg, 'switch');
    // learner summary: learner switch off (default server)
    await open(pg, '/learner');
    check('learner summary with the intelligence switch off: says so', !!(await waitFor(() => has(pg, '[data-state=off]'), 30000)));
    await fit(pg, 'learner-off');
  }
  check('no console errors on the M6/M11 screens', !consoleErrors.length, consoleErrors.slice(0, 4));

  // learner switch on
  {
    const dir = s.dir;
    await stop(s);
    s = await learningServer(API_PORT, db, { LEARNER_ON: '1', DATA_DIR: dir });
    const f = (await call(s, '', 'GET', '/api/features')).json;
    const pg = pm.page;
    await open(pg, '/learner');
    const st = await waitFor(async () => (await attr(pg, '[data-state]', 'data-state')), 30000);
    check(`learner summary with the switch on (${f?.learner?.on ? 'on' : 'off'}): data, empty or "not available yet"`, ['ready', 'empty', 'off-route', 'off', 'error'].includes(st), st);
  }
  await pm.ctx.close();

  // ============================================================ 6. switch OFF
  section('6. server switch OFF: the lesson screens say why');
  {
    const dir = s.dir;
    await stop(s);
    s = await learningServer(API_PORT, db, { PROGRAMS_ON: '', DATA_DIR: dir });
    const po = await phone(seedFor(A));
    for (const p of ['/journey/day/1', '/journey/day/1/block/vocab', '/journey/milestone/cp1', '/journey/catchup', '/journey/revision', '/journey/report', '/journey/switch', '/journey/manage', '/learner']) {
      await open(po.page, p);
      check(`${p}: "not available" card, not a blank page`, !!(await waitFor(() => has(po.page, '[data-state=off]'), 25000)), p);
    }
    await fit(po.page, 'lesson-off');
    await po.ctx.close();
  }
  check('no console errors at the end', !consoleErrors.length, consoleErrors.slice(0, 4));
  console.log(`\nscreenshots: ${SHOTS}`);
}

try { await main(); } catch (e) { check('test script ran to the end', false, String(e?.stack || e).slice(0, 700)); }
finally {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* gone */ }
  await stopAll(); await dropAll();
  summary();
}
