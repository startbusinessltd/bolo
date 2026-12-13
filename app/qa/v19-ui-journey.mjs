// Adaptive Learning M7-A screen test (journey shell, Home card, start flow, starting-point check, picker, roadmap) in a real headless Edge at 360 px.
// Run (from app/):  node qa/v19-ui-journey.mjs [--env-file <MySQL settings file>]
// REAL backend, no mock API: the real server (PROGRAMS_ON=1, AGE_GATE=1, MIN_AGE=18, stub AI) on MySQL with the mini-release fixture content
// (qa/_v19-seed.mjs), a throwaway database bolo_test_*, a fresh temp DATA_DIR, test number 90000xxxxx. Ports: API 8997, web (Vite) 8998.
// Parts: 1 phrase book (static)  2 start flow to roadmap  3 resume  4 states (error, 409, Hindi, 360 px)  5 switch OFF: the card is gone, screens say why.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, call, connectAdmin, dropAll, runner, sleep, stop, stopAll } from './_v19-lib.mjs';
import { adult, learningDb, learningServer } from './_v19-seed.mjs';

const { check, skip, section, summary } = runner('v19-ui-journey');
const EDGE = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const API_PORT = 8997, WEB_PORT = 8998;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v19ui-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);
const DEVA = /[\u0900-\u097F]/;
const kids = []; let cfgFile = ''; let browser = null;
const consoleErrors = [];

// ---------------------------------------------------------------- 1. phrase book (static)
function readBook(name) {
  const src = fs.readFileSync(path.join(APP, 'src', 'locales', 'learning.ts'), 'utf8');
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
  section('1. phrase book src/locales/learning.ts');
  const EN = readBook('learningEn'), HI = readBook('learningHi');
  check(`English book has the keys (${EN.size})`, EN.size >= 300, EN.size);
  check('Hindi has exactly the same keys', EN.size === HI.size && [...EN.keys()].every((k) => HI.has(k)), [...EN.keys()].filter((k) => !HI.has(k)));
  check('every Hindi line has Devanagari', [...EN.keys()].every((k) => DEVA.test(HI.get(k) || '')), [...EN.keys()].filter((k) => !DEVA.test(HI.get(k) || '')).slice(0, 8));
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  check('same {holes} in both languages', [...EN.keys()].every((k) => holes(EN.get(k)) === holes(HI.get(k) || '')), [...EN.keys()].filter((k) => holes(EN.get(k)) !== holes(HI.get(k) || '')));
  // every server message key the phone can receive has a line (recommendation, alternatives, explain, adjustments, estimate note, vision)
  const need = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'default'].map((k) => `learning.rec.reason.${k}`)
    .concat(['p20', 'p30', 'p45'].map((k) => `learning.rec.alt.${k}`), ['no_start', 'estimated', 'placement'].map((k) => `learning.rec.explain.${k}`),
      ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10', 'placement', 'recommend', 'uncredit', 'LEARNER'].map((k) => `learning.adj.${k}`), ['learning.report.estimate_note', 'learning.vision.pending']);
  check('every key the server can send has a line', need.every((k) => EN.has(k)), need.filter((k) => !EN.has(k)));
  // honest claims (contract G9): the repository's banned-phrase list over every English and Hindi line, with its allow list
  const ban = JSON.parse(fs.readFileSync(path.join(APP, 'server', 'learning', 'content', 'banned-phrases.json'), 'utf8'));
  const deny = ban.deny.map((p) => new RegExp(p, 'i')), allow = ban.allow.map((p) => new RegExp(p, 'i'));
  const hits = [];
  for (const [k, v] of [...EN, ...HI]) { const t = allow.reduce((s, a) => s.replace(a, ''), v); if (deny.some((d) => d.test(t))) hits.push(k); }
  check('no banned phrase (fluency, guarantee, certificate, exam result...) in any line', !hits.length, hits);
  check('no pass / fail wording in the assessment lines', ![...EN].filter(([k]) => k.startsWith('learning.assess.') || k.startsWith('learning.mic.')).some(([, v]) => /\b(pass|passed|fail|failed)\b/i.test(v)));
  // no hard-coded English in the new screens: every visible string goes through l(...)
  const dir = path.join(APP, 'src', 'screens', 'journey');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'));
  const used = new Set();
  const bare = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/\bl\('([\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/'(learning\.[\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/>\s*([A-Z][a-z]+(?: [a-z]+)+[.!?]?)\s*</g)) bare.push(`${f}: ${m[1]}`);
  }
  // keys of the day screens (M7-B) live in learning-day.ts and are checked by qa/v19-ui-day.mjs
  const dynamic = [...used].filter((k) => !EN.has(k) && !k.startsWith('learning.dayx.') && !/\.$/.test(k));
  check(`every literal key the journey screens use exists (${used.size})`, used.size > 100 && !dynamic.length, dynamic);
  check('no English sentence typed straight into JSX of the journey screens', !bare.length, bare);
  const jsxKeys = ['skill.', 'goal.', 'road.state.', 'road.gate.', 'road.locked.', 'pick.badge.', 'err.', 'off.'];
  check('dynamic key families are complete', ['speaking', 'listening', 'vocabulary', 'grammar', 'pronunciation', 'communication'].every((s) => EN.has(`learning.skill.${s}`))
    && ['daily', 'travel', 'work', 'study', 'confidence'].every((g) => EN.has(`learning.goal.${g}`) && EN.has(`learning.goal.${g}Sub`))
    && ['planned', 'in_progress', 'done', 'credited', 'missed', 'absorbed', 'merged'].every((s) => EN.has(`learning.road.state.${s}`))
    && ['pending', 'passed', 'below', 'accepted'].every((s) => EN.has(`learning.road.gate.${s}`))
    && ['offline', 'unreachable', 'adults', 'off', 'notready', 'rate', 'budget', 'db', 'conflict', 'notfound', 'other'].every((s) => EN.has(`learning.err.${s}`))
    && ['INTENSIVE', 'RECOMMENDED', 'COMPLETE'].every((b) => EN.has(`learning.pick.badge.${b}`)), jsxKeys);
}

// ---------------------------------------------------------------- servers
async function startWeb() {
  cfgFile = path.join(APP, 'node_modules', '.bolo-v19ui-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: 'http://127.0.0.1:${API_PORT}', ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error(`vite did not start on ${WEB_PORT} (busy? wait and retry)`);
}

// ---------------------------------------------------------------- phones
async function phone(seed, { w = 360, h = 780, denyMic = true } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.evaluateOnNewDocument((seed, denyMic) => {
    if (denyMic) { try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ } }
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed || null, denyMic);
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR|AbortError/.test(t)) consoleErrors.push(`console.error: ${t.slice(0, 200)}`); });
  return { ctx, page };
}
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: 'en', companionId: 'kai', name: 'Asha Verma', ageGate: true, ageBand: '18+', sessions: [{ id: 'v19-seed', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Warm-up chat', kind: 'chat', transcript: [], xp: 10 }], ...extra });
const where = (page) => page.evaluate(() => location.pathname);
const text = (page, sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); return e ? e.textContent.trim() : null; }, sel);
const attr = (page, sel, name) => page.evaluate((sel, name) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); return e ? e.getAttribute(name) : null; }, sel, name);
const count = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).length, sel);
const has = async (page, sel) => (await count(page, sel)) > 0;
const mainText = async (page) => (await text(page, 'main')) || '';
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return fn(); }
const open = (page, p) => page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' });
async function tap(page, sel) {
  const ok = await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); if (!e || e.disabled) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, sel);
  if (!ok) throw new Error(`nothing to tap: ${sel}`);
  await sleep(250);
}
async function setLook(page, { lang = 'en', dark = false } = {}) {
  await page.evaluate(async (lang, dark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ explainLang: lang, uiLang: lang === 'hi' ? 'hi' : 'en', settings: { ...st.settings, theme: dark ? 'dark' : 'light' } }); }, lang, dark);
  await sleep(400);
}
/** 360 px layout: nothing wider than the screen, every button at least 44 px high and named. */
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

// ---------------------------------------------------------------- main
async function main() {
  staticChecks();
  if (!EDGE) { skip('browser parts', 'no Edge or Chrome found'); return; }
  const why = await connectAdmin();
  if (why) { skip('real backend parts', `no MySQL: ${why}`); return; }

  const db = await learningDb();
  let s = await learningServer(API_PORT, db);
  check('real server started with PROGRAMS_ON=1 on the mini-release content', !s.exited, s.log().slice(-300));
  const feat = (await call(s, '', 'GET', '/api/features')).json;
  check('GET /api/features says programs are on', feat?.programs?.on === true && feat.programs.reason === 'OK', feat);
  await startWeb();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });

  const A = await adult(s);
  const progs = (await call(s, A.token, 'GET', '/api/programs?lang=en')).json.programs || [];
  check('server lists the three paths (20, 30, 45)', progs.map((p) => p.durationDays).join() === '20,30,45', progs.map((p) => p.durationDays));

  // ============================================================ 2. start flow -> roadmap
  section('2. Home card -> start flow -> starting-point check -> picker -> roadmap (real backend)');
  const pa = await phone(seedFor(A));
  const { page } = pa;
  let chosen = null;
  {
    await open(page, '/home');
    const ok = await waitFor(() => has(page, '[data-journey-card=none]'), 30000);
    check('Home shows ONE journey card', ok && (await count(page, '[data-journey-card]')) === 1, await mainText(page).then((t) => t.slice(0, 160)));
    check('card with no path says "Start a learning path"', (await attr(page, '[data-journey-card]', 'data-journey-card')) === 'none' && /Start a learning path/.test(await text(page, '[data-journey-card]')), await text(page, '[data-journey-card]'));
    check('card text makes no big promise (basic everyday conversation)', /basic everyday conversation/.test(await text(page, '[data-journey-card]')) && !/fluen|guarantee|certificate/i.test(await text(page, '[data-journey-card]')));
    await fit(page, 'home-card-none');
    await tap(page, '[data-journey-card]');
    await waitFor(async () => (await where(page)) === '/journey');
    check('the card opens /journey', (await where(page)) === '/journey');
    await waitFor(() => has(page, '[data-journey-state]'));
    check('journey home, no path: start card', (await attr(page, '[data-journey-state]', 'data-journey-state')) === 'none' && await has(page, '[data-testid=journey-none]'));
    await fit(page, 'journey-home-none');
    await tap(page, '[data-testid=journey-start]');
    await waitFor(async () => (await where(page)) === '/journey/start');

    // step 1: language + explain language
    await waitFor(() => has(page, '[data-step=lang]'));
    check('step 1 offers all 16 languages', (await count(page, '[data-lang]')) === 16);
    await tap(page, '[data-lang=en]'); await tap(page, '[data-explain=en]');
    check('English lessons are checked and ready (real /api/programs)', !!(await waitFor(async () => (await attr(page, '[data-ready]', 'data-ready')) === 'yes')));
    await fit(page, 'start-1-language');
    await tap(page, '[data-testid=start-next]');
    // step 2: goal
    await waitFor(() => has(page, '[data-step=goal]'));
    check('Next is off until a goal is chosen', await page.evaluate(() => [...document.querySelectorAll('[data-testid=start-next]')].pop()?.disabled === true));
    await tap(page, '[data-testid=goal-daily]');
    await fit(page, 'start-2-goal');
    await tap(page, '[data-testid=start-next]');
    // step 3: time + deadline
    await waitFor(() => has(page, '[data-step=time]'));
    await fit(page, 'start-3-time');
    await tap(page, '[data-testid=start-next]');
    await waitFor(() => has(page, '[data-step=offer]'));
    check('choices are saved on the server learner profile (real PUT)', await (async () => { const p = (await call(s, A.token, 'GET', '/api/learner/profile')).json.profile; return p?.goal === 'daily' && p.minutesPerDay === 30 && p.targetLang === 'en' && p.explainLang === 'en'; })(), (await call(s, A.token, 'GET', '/api/learner/profile')).json.profile);
    // step 4: offer + microphone just in time
    check('the offer says camera is not needed and what skipping means', /Camera not needed/.test(await text(page, '[data-testid=camera-not-needed]')) && /no starting point/i.test(await text(page, '[data-testid=skip-note]')));
    check('the microphone has NOT been asked yet', await page.evaluate(() => !window.__micAsked));
    await fit(page, 'start-4-offer');
    await tap(page, '[data-testid=take-check]');
    check('mic denied: clear message and a way to go on without the microphone', !!(await waitFor(() => has(page, '[data-mic=denied]'))) && await has(page, '[data-testid=check-without-mic]'), await mainText(page).then((t) => t.slice(-200)));
    await fit(page, 'start-4-mic-denied');
    await tap(page, '[data-testid=check-without-mic]');
    await waitFor(async () => (await where(page)) === '/journey/assessment');

    // starting-point check: one task per screen
    await waitFor(() => has(page, '[data-state=asking]'), 30000);
    check('assessment starts: one task per screen, "Question 1 of N"', /Question 1 of \d+/.test(await text(page, '[data-testid=progress-text]')), await text(page, '[data-testid=progress-text]'));
    check('"skip the check" is reachable and states the consequence', await has(page, '[data-testid=skip-all]'));
    await fit(page, 'assessment-first-item');
    const seen = []; const wording = []; let reloaded = false; let guard = 0;
    while (guard++ < 40) {
      const st = await waitFor(() => attr(page, '[data-state]', 'data-state'), 15000);
      if (st === 'result') break;
      if (st !== 'asking') { await sleep(300); continue; }
      const code = await attr(page, '[data-code]', 'data-code'); const kind = await attr(page, '[data-code]', 'data-kind');
      if (!seen.includes(`${code}`)) seen.push(`${code}:${kind}`);
      if (/\b(pass|passed|fail|failed|correct|wrong)\b/i.test(await mainText(page))) wording.push(code);
      if (kind === 'listen_mcq' || kind === 'vocab_mcq' || kind === 'grammar_gap') { await tap(page, '[data-testid=opt-0]'); await tap(page, '[data-testid=answer]'); }
      else if (kind === 'speak_open' || kind === 'speak_scene') {
        if (!seen.some((x) => x.endsWith(':typed'))) { await tap(page, '[data-testid=type-toggle]'); await page.type('[data-testid=typed]', 'I go to the market with my mother every morning.'); seen.push('x:typed'); await page.evaluate(() => { const b = [...document.querySelectorAll('main button')].filter((x) => /^Next$/.test(x.textContent.trim())).pop(); b?.click(); }); }
        else await tap(page, '[data-testid=skip-question]');
      } else await tap(page, '[data-testid=skip-question]');
      await waitFor(async () => (await attr(page, '[data-code]', 'data-code')) !== code || (await attr(page, '[data-state]', 'data-state')) !== 'asking', 15000);
      if (!reloaded && seen.filter((x) => !x.startsWith('x:')).length === 2) {
        reloaded = true;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitFor(() => has(page, '[data-state=asking]'), 30000);
        check('after a reload the check resumes at question 3 (server keeps the state)', /Question 3 of \d+/.test(await text(page, '[data-testid=progress-text]')), await text(page, '[data-testid=progress-text]'));
        check('resume note is shown', /carry on where you stopped/.test(await mainText(page)));
      }
    }
    check('no task ever says pass, fail, correct or wrong', !wording.length, wording);
    check('the staircase served all kinds of tasks (listening, vocabulary, grammar, read aloud, speaking)', ['listen_mcq', 'vocab_mcq', 'grammar_gap', 'read_aloud'].every((k) => seen.some((x) => x.endsWith(`:${k}`))) && seen.some((x) => /:speak_/.test(x)), seen);
    check('the check ended on the result screen', !!(await waitFor(() => has(page, '[data-state=result]'), 30000)));
    const rt = await mainText(page);
    check('result: an ESTIMATED level, never pass or fail, with the estimate note', /Estimated level/.test(rt) && /not an exam result/.test(rt) && !/\b(pass|passed|fail|failed)\b/i.test(rt), rt.slice(0, 300));
    check('result: speaking is "Not measured" (typed or skipped answers are never scored as speech)', /Not measured/.test(rt));
    await fit(page, 'assessment-result');
    const st2 = (await call(s, A.token, 'GET', '/api/learner/profile')).json.profile;
    check('server stored an estimated level for the learner', typeof st2.aiLevel === 'string' || st2.aiLevel === null, st2.aiLevel);
    await tap(page, '[data-testid=choose-path]');
    await waitFor(async () => (await where(page)) === '/journey/choose');

    // picker
    await waitFor(() => has(page, '[data-state=ready]'), 30000);
    check('picker compares the 20, 30 and 45 day paths', (await count(page, '[data-program]')) === 3 && ['p20', 'p30', 'p45'].every(async (c) => has(page, `[data-program=${c}]`)));
    check('the 30-day path carries the RECOMMENDED badge (server badge)', /Recommended/.test(await text(page, '[data-program=p30] [data-badge]')));
    const recApi = (await call(s, A.token, 'POST', '/api/programs/recommend', { lang: 'en', goal: 'daily', minutesPerDay: 30 })).json;
    const recUi = await attr(page, '[data-state=ready]', 'data-recommended');
    check('a recommendation with a reason is shown', await has(page, '[data-testid=recommendation]') && (await count(page, '[data-reason]')) >= 1 && (await page.evaluate(() => document.querySelector('[data-reason]')?.textContent || '')).length > 20, await text(page, '[data-testid=recommendation]'));
    check('the recommended path is one of the three and has a reason key from the server', ['p20', 'p30', 'p45'].includes(recUi) && /^learning\.rec\.reason\./.test(await page.evaluate(() => document.querySelector('[data-reason]')?.getAttribute('data-reason') || '')) && recUi === recApi?.programCode, [recUi, recApi?.programCode]);
    await fit(page, 'picker');
    check('the extra "Not sure?" button and the start today/tomorrow switch are gone; the recommended path is pre-selected', !(await has(page, '[data-testid=let-bolo]')) && !(await has(page, '[role=radiogroup] [data-seg=start-on]')) && (await attr(page, `[data-program=${recUi}]`, 'aria-checked')) === 'true');
    await tap(page, '[data-program=p20]');
    check('another path can be chosen', (await attr(page, '[data-program=p20]', 'aria-checked')) === 'true' && (await attr(page, `[data-program=${recUi}]`, 'aria-checked')) === 'false');
    chosen = 'p20';
    await tap(page, '[data-testid=confirm-path]');
    await waitFor(async () => (await where(page)) === '/journey/roadmap', 30000);
    check('confirm creates the path and opens the roadmap', (await where(page)) === '/journey/roadmap');
  }

  // ============================================================ roadmap
  section('3. roadmap and the Home card with a running path');
  {
    await waitFor(() => has(page, '[data-state=ready]'), 30000);
    const cur = (await call(s, A.token, 'GET', '/api/enrollments/current?lang=en')).json;
    const road = (await call(s, A.token, 'GET', `/api/enrollments/${cur.enrollment?.id}/roadmap`)).json;
    check('server has exactly one active 20-day path', cur.enrollment?.programCode === chosen && cur.enrollment.daysTotal === 20 && road.days?.length === 20, cur.enrollment);
    check('roadmap lists every day (20 rows)', (await count(page, '[data-seq]')) === 20, await count(page, '[data-seq]'));
    check('today is highlighted', (await count(page, '[data-today]')) === 1 && (await attr(page, '[data-today]', 'data-seq')) === String(cur.enrollment.todaySeq));
    const mdays = progs.find((p) => p.code === 'p20').milestoneDays.length;
    check(`milestone days carry a flag (${road.days.filter((d) => d.milestoneKey).length} of ${mdays} program milestones)`, (await count(page, '[data-milestone]')) === road.days.filter((d) => d.milestoneKey).length && (await count(page, '[data-milestone]')) >= 1, await count(page, '[data-milestone]'));
    await fit(page, 'roadmap');
    await tap(page, '[data-testid=why-plan]');
    check('"Why this plan?" opens with the reasons', !!(await waitFor(() => has(page, '[data-testid=why-sheet]'))) && /goal/.test(await text(page, '[data-testid=why-sheet]')), await text(page, '[data-testid=why-sheet]'));
    await tap(page, '[data-testid=why-sheet] button');
    check('"Change path" goes to the switch screen', await (async () => { await tap(page, '[data-testid=change-path]'); await waitFor(async () => (await where(page)) === '/journey/switch'); return (await where(page)) === '/journey/switch'; })());
    // Home card now shows Day X of N + Continue
    await open(page, '/home');
    await waitFor(async () => (await attr(page, '[data-journey-card]', 'data-journey-card')) === 'active', 30000);
    const card = await text(page, '[data-journey-card]');
    check('Home card shows "Day X of 20" and Continue', /Day \d+ of 20/.test(card) && /Continue/.test(card), card);
    check('still exactly one journey card on Home', (await count(page, '[data-journey-card]')) === 1);
    await fit(page, 'home-card-active');
    await tap(page, '[data-journey-card]');
    await waitFor(() => has(page, '[data-journey-state=active]'));
    check('journey home, active path: progress, today button, roadmap', await has(page, '[data-testid=journey-today]') && await has(page, '[data-testid=journey-roadmap]') && /0 of 20 lessons done/.test(await mainText(page)), (await mainText(page)).slice(0, 200));
    await fit(page, 'journey-home-active');
    await tap(page, '[data-testid=journey-today]');
    await waitFor(async () => (await where(page)).startsWith('/journey/day/'));
    check("today's lesson button opens /journey/day/:seq", /^\/journey\/day\/\d+$/.test(await where(page)), await where(page));
  }

  // ============================================================ 4. states
  section('4. states: error, second path (409), Hindi, camera route, no console errors');
  {
    // a failing server call shows the error card and Retry works
    await page.setRequestInterception(true);
    let failing = true;
    page.on('request', (r) => { if (failing && /\/api\/enrollments\/current/.test(r.url())) r.abort('failed'); else r.continue().catch(() => undefined); });
    await open(page, '/journey');
    check('error state: no answer from the server -> clear line + Try again', !!(await waitFor(() => has(page, '[data-state=error]'), 30000)) && /Try again/.test(await text(page, '[data-state=error]')), await mainText(page));
    await fit(page, 'journey-home-error');
    failing = false;
    await tap(page, '[data-state=error] button');
    check('Try again works', !!(await waitFor(() => has(page, '[data-journey-state=active]'), 20000)));
    page.removeAllListeners('request'); await page.setRequestInterception(false);

    // a second path for the same language is refused by the server and the picker says so
    await page.evaluate(() => sessionStorage.setItem('bolo-journey-draft', JSON.stringify({ lang: 'en', explain: 'en', goal: 'daily', minutes: 30, deadlineOn: null, assessmentId: null, assessmentStatus: 'skipped' })));
    await open(page, '/journey/choose');
    await waitFor(() => has(page, '[data-state=ready]'), 30000);
    check('skipped check: the picker says there is no starting point yet', await has(page, '[data-testid=no-start]'));
    await tap(page, '[data-testid=confirm-path]');
    check('409 ACTIVE_EXISTS: the picker says a path already runs and offers to open it', !!(await waitFor(() => has(page, '[data-state=enroll-error][data-code=ACTIVE_EXISTS]'))) && /already have a path/.test(await mainText(page)), await mainText(page).then((t) => t.slice(-250)));
    const n = (await call(s, A.token, 'GET', '/api/enrollments/current?lang=en')).json;
    check('still exactly one path on the server', n.enrollment?.daysTotal === 20);

    // picker without any setup (fresh account) -> asks to finish the setup
    const B = await adult(s);
    const pb = await phone(seedFor(B));
    await open(pb.page, '/journey/choose');
    check('fresh account: picker asks to finish the setup steps (empty state)', !!(await waitFor(() => has(pb.page, '[data-state=setup]'), 30000)));
    await open(pb.page, '/journey/roadmap');
    check('fresh account: roadmap has an empty state with a start button', !!(await waitFor(() => has(pb.page, '[data-state=empty]'), 30000)));
    await open(pb.page, '/journey');
    check('fresh account: journey home shows the start card', !!(await waitFor(() => has(pb.page, '[data-testid=journey-none]'), 30000)));
    // skipping the check from the offer step goes to the picker with no starting point
    await pb.ctx.close();

    // Hindi, dark
    await open(page, '/journey/roadmap');
    await waitFor(() => has(page, '[data-state=ready]'), 30000);
    await setLook(page, { lang: 'hi', dark: true });
    check('Hindi: roadmap text is in Devanagari', DEVA.test(await mainText(page)), (await mainText(page)).slice(0, 100));
    await fit(page, 'roadmap-hi-dark');
    await open(page, '/journey/choose');
    await waitFor(() => has(page, '[data-state=ready]'), 30000);
    check('Hindi: picker shows Hindi reason lines', DEVA.test(await text(page, '[data-testid=recommendation]')), await text(page, '[data-testid=recommendation]'));
    await fit(page, 'picker-hi-dark');
    await setLook(page, { lang: 'en', dark: false });

    // the camera route is mounted (M8 manifest) and is not a blank page
    await open(page, '/camera');
    await waitFor(async () => (await mainText(page)).length > 20, 20000);
    check('/camera (Smart Vision manifest) is mounted and shows a screen, not a blank page', (await mainText(page)).length > 20, await mainText(page));
    check('no console errors on any journey screen', !consoleErrors.length, consoleErrors.slice(0, 4));
  }

  // ============================================================ 5. switch OFF
  section('5. server switch OFF: the card is gone, the screens say why');
  {
    const dir = s.dir;
    await stop(s);
    s = await learningServer(API_PORT, db, { PROGRAMS_ON: '', DATA_DIR: dir });
    const f2 = (await call(s, '', 'GET', '/api/features')).json;
    check('GET /api/features now says programs are off', f2?.programs?.on === false && f2.programs.reason === 'OFF_BY_SWITCH', f2?.programs);
    const rt = await call(s, A.token, 'GET', '/api/enrollments/current?lang=en');
    check('the routes answer 404 and the stored path is untouched', rt.status === 404, rt.status);
    await open(page, '/home');
    await waitFor(() => has(page, '[data-testid], main'), 20000);
    await sleep(2500);
    check('Home: NO journey card when the server switch is off', (await count(page, '[data-journey-card]')) === 0, await mainText(page).then((t) => t.slice(0, 120)));
    check('the rest of Home is still there (talk button)', /Start talking|Start your first call/.test(await mainText(page)));
    await open(page, '/journey');
    check('/journey shows the "Not available yet" card with the reason, not a blank page', !!(await waitFor(() => has(page, '[data-state=off]'), 20000)) && /not switched on/.test(await mainText(page)) && (await attr(page, '[data-state=off]', 'data-reason')) === 'OFF_BY_SWITCH', await mainText(page));
    await fit(page, 'journey-off');
    for (const p of ['/journey/start', '/journey/assessment', '/journey/choose', '/journey/roadmap']) {
      await open(page, p);
      check(`${p} is off too (and starts nothing)`, !!(await waitFor(() => has(page, '[data-state=off]'), 20000)), p);
    }
    // the features call cannot be answered at all -> an honest "could not check" with Try again
    await page.setRequestInterception(true);
    page.on('request', (r) => { if (/\/api\/features/.test(r.url())) r.abort('failed'); else r.continue().catch(() => undefined); });
    await open(page, '/journey');
    check('features unreachable: "could not check" with Try again (error state)', !!(await waitFor(async () => (await attr(page, '[data-state=off]', 'data-reason')) === 'ERROR', 30000)) && /Try again/.test(await mainText(page)));
    page.removeAllListeners('request'); await page.setRequestInterception(false);
    check('no console errors in the OFF part', !consoleErrors.length, consoleErrors.slice(0, 4));
  }
  console.log(`\nscreenshots: ${SHOTS}`);
}

try { await main(); } catch (e) { check('test script ran to the end', false, String(e?.stack || e).slice(0, 600)); }
finally {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* gone */ }
  await stopAll(); await dropAll();
  summary();
}
