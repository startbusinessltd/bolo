// FEAT-007 M5: the age question (ONE step: two native selects, Month and Year) and the parent-consent screens, in headless Chrome (BOLO_BROWSER overrides the path).
// Run: node qa/v7-age-ui.mjs
// Starts its own API on port 8940 (fresh temp data, AGE_GATE=1, no SMS key so the server answers with devCode) and the Vite
// dev server on 8941 (live reload off), and stops both at the end. The age route is the real server's. The consent routes are
// the real server's when they exist (server/consent.js, milestone M2); while they still answer 404 the test fakes them in the
// page (request interception) and says so ("consent mode: mock"). Error answers are always faked, so they can be forced.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BROWSER = process.env.BOLO_BROWSER || ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const API_PORT = 8940, WEB_PORT = 8941;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v7ageui-'));
const SHOTS = process.env.BOLO_SHOTS || path.join(tmp, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
const YEAR = new Date().getFullYear();

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

const kids = [];
let cfgFile = '';
async function startAll() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, AGE_GATE: '1', MOD_WEBHOOK_URL: '', GROQ_API_KEY: 'demo-not-real', FAST2SMS_API_KEY: '' }, stdio: 'ignore' }));
  cfgFile = path.join(APP, 'node_modules', '.bolo-v7ageui-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
const json = (r) => r.json();
let nextMobile = 9876600001;
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}
const authed = (token, url, init = {}) => fetch(`${API}${url}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
/** A signed-in 13-17 account (the real age route), waiting for consent. */
async function teen() { const a = await signIn(); const r = await authed(a.token, '/api/me/age', { method: 'POST', body: JSON.stringify({ year: YEAR - 15, month: 1 }) }); if (!r.ok) throw new Error('teen age ' + r.status); return a; }

// ---------------------------------------------------------------- phones
const consoleErrors = [];
let browser;
let MODE = 'mock';
/**
 * A fresh page. `fake(url, method, body)` may return { status, body, delay, abort } to answer instead of the server.
 * `seed` = the bolo-v1 store written before the app starts. `flags` = sessionStorage items set before the app starts.
 */
async function phone(fake, seed, { w = 390, h = 844, flags = null } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  const seen = [];
  page.on('request', async (req) => {
    const u = new URL(req.url());
    let body = null; try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch { /* not json */ }
    if (u.pathname.startsWith('/api/')) seen.push({ url: u.pathname, method: req.method(), body });
    const f = u.pathname.startsWith('/api/') ? fake(u.pathname + u.search, req.method(), body) : null;
    if (!f) { req.continue().catch(() => {}); return; }
    if (f.delay) await sleep(f.delay);
    if (f.abort) { req.abort('internetdisconnected').catch(() => {}); return; }
    req.respond({ status: f.status || 200, contentType: 'application/json', body: JSON.stringify(f.body ?? {}) }).catch(() => {});
  });
  const answers = [];
  page.on('response', async (res) => { const u = new URL(res.url()); if (u.pathname.startsWith('/api/me/consent/')) { try { answers.push({ url: u.pathname, status: res.status(), body: await res.json() }); } catch { /* not json */ } } });
  await page.evaluateOnNewDocument((seed, flags) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
    if (flags) for (const [k, v] of Object.entries(flags)) sessionStorage.setItem(k, v);
  }, seed || null, flags);
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => {
    const txt = m.text();
    if (m.type() === 'error' && !/Failed to load resource/.test(txt)) consoleErrors.push(`console.error: ${txt.slice(0, 200)}`);
    if (m.type() === 'warning' && /\[i18n\]/.test(txt)) consoleErrors.push(`i18n: ${txt.slice(0, 200)}`);
  });
  return { ctx, page, seen, answers };
}
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: false, onboardAt: '', xpImported: true, ...extra });
const where = (page) => page.evaluate(() => location.pathname);
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state || {});
const screenOf = (page) => page.evaluate(() => [...document.querySelectorAll('[data-screen]')].filter((e) => !e.closest('[aria-hidden="true"]')).map((e) => e.getAttribute('data-screen')).pop() || '');
const text = (page, sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); return e ? e.textContent.trim() : null; }, sel);
async function settle(page, want, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if ((await where(page)) === want) { await sleep(400); return await where(page); } await sleep(150); }
  return where(page);
}
async function waitFor(fn, ms = 10000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(120); } return fn(); }
async function open(page, p) { await page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' }); }
/** Click the visible element (the leaving screen of a route change stays in the DOM for a moment, hidden from screen readers). */
async function tap(page, sel) {
  const ok = await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, sel);
  if (!ok) throw new Error('nothing to tap: ' + sel);
  await sleep(250);
}
async function setLook(page, { lang = 'en', dark = false } = {}) {
  await page.evaluate(async (lang, dark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ explainLang: lang, settings: { ...st.settings, theme: dark ? 'dark' : 'light' } }); }, lang, dark);
  await sleep(350);
}
/** The one age step: choose the birth month and the birth year in the two native selects (what a learner does, without the OS wheel). */
async function pickAge(page, year, month) {
  await page.waitForSelector('#age-month', { timeout: 30000 });
  await page.select('#age-month', String(month));
  await page.select('#age-year', String(year));
  await sleep(250);
}
/** DPDP consent v2: the parent's own birth year and the ticked declaration, needed before Send (src/screens/ParentConsent.tsx). */
async function fillParent(page, year = String(YEAR - 42)) {
  await typeInto(page, '#bolo-parent-year', year);
  await page.evaluate(() => { const e = document.querySelector('[data-testid=consent-declare] input'); if (e && !e.checked) e.click(); });
  await sleep(150);
}
async function typeInto(page, sel, value) {
  await page.waitForSelector(sel, { timeout: 15000 });
  await page.focus(sel);
  await page.evaluate((sel) => { const e = document.querySelector(sel); e.select?.(); }, sel);
  await page.keyboard.press('Backspace');
  await page.type(sel, value, { delay: 15 });
  await sleep(150);
}

/** Layout and touch-target checks on what is showing now: nothing wider than the screen, no clipped labels, targets >= 44 px (choices >= 56 px). */
async function layout(page) {
  return page.evaluate(() => {
    const W = window.innerWidth; const out = { wide: [], small: [], clipped: [], unlabeled: [] };
    const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
    const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
    for (const e of document.querySelectorAll('main *, [role="dialog"] *')) {
      if (!visible(e) || e.closest('[aria-hidden]')) continue;
      const r = e.getBoundingClientRect();
      // inside a scroll box only the box itself counts
      let sb = e.parentElement; let inScroll = false; while (sb) { const o = getComputedStyle(sb).overflowY; if ((o === 'auto' || o === 'scroll') && sb.scrollHeight > sb.clientHeight + 1 && !sb.matches('main > div')) { inScroll = true; break; } sb = sb.parentElement; }
      if ((r.right > W + 1 || r.left < -1) && !inScroll && !e.closest('[data-aurora],.pointer-events-none')) out.wide.push(`${e.tagName}.${String(e.className).slice(0, 40)} ${Math.round(r.left)}-${Math.round(r.right)}`);
      if (e.matches('button, a[href], input:not([type=hidden])') && !(e.matches('input') && getComputedStyle(e).opacity === '0')) {
        const min = e.getAttribute('role') === 'radio' ? 56 : 44;
        // a visually hidden checkbox inside a <label> (the DPDP declaration box): the label is the tap target and its name
        const t = e.matches('input') && r.width <= 1 && e.closest('label') ? e.closest('label') : e;
        const tr = t.getBoundingClientRect();
        if (tr.height < min - 0.5) out.small.push(`${name(t)} ${Math.round(tr.height)}px`);
        if (!name(t) && !(e.id && document.querySelector(`label[for="${e.id}"]`))) out.unlabeled.push(e.outerHTML.slice(0, 80));
      }
      if (e.matches('[role=radio] span, button > span, h1, p') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') out.clipped.push(`${name(e)} (${e.scrollWidth}>${e.clientWidth})`);
    }
    out.pageWide = document.documentElement.scrollWidth > W + 1 ? document.documentElement.scrollWidth : 0;
    return out;
  });
}
const layoutOk = (l) => !l.wide.length && !l.small.length && !l.clipped.length && !l.unlabeled.length && !l.pageWide;

async function main() {
  await startAll();
  browser = await puppeteer.launch({ executablePath: BROWSER, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });

  // Which consent mode: the real routes (M2 built) or faked in the page (they still answer 404).
  {
    const a = await teen();
    const r = await authed(a.token, '/api/me/consent/send', { method: 'POST', body: JSON.stringify({ parentMobile: '9123400000', declared: true, parentBirthYear: YEAR - 42 }) });
    MODE = r.status === 404 ? 'mock' : 'real';
    console.log(`consent mode: ${MODE} (POST /api/me/consent/send answered ${r.status})`);
  }

  section('18+: new learner -> /age -> pick -> confirm -> setup continues');
  {
    const a = await signIn();
    const { ctx, page, seen } = await phone(() => null, seedFor(a));
    await open(page, '/language');
    const w0 = await settle(page, '/age', 30000);
    check('a new learner with the gate on lands on /age', w0 === '/age', w0);
    await page.waitForSelector('#age-month', { timeout: 30000 });
    const title = await text(page, 'h1');
    check('neutral title "What is your birthday?" and the lead names month and year', title === 'What is your birthday?' && /birth month and year/.test(await text(page, '[data-screen=age] h1 + p, [data-screen=age] h1 ~ p') || ''), title);
    const priv = await page.evaluate(() => [...document.querySelectorAll('[data-screen=age] p')].map((p) => p.textContent.trim()).find((t) => /month and year/.test(t) && /never the day/.test(t)) || '');
    check('privacy line: only the month and year are saved', priv === 'We save only the month and year, never the day.', priv);
    check('the old group, decade, year-grid and month-grid steps are gone', !(await page.$('#age-ranges, #age-decades, #age-years, #age-months, [role=radiogroup], [role=radio]')));
    const f = await page.evaluate(() => {
      const one = (id) => { const s = document.getElementById(id); if (!s) return null; const lab = document.querySelector(`label[for="${id}"]`); const r = s.getBoundingClientRect(); const lr = lab ? lab.getBoundingClientRect() : null;
        const ls = getComputedStyle(lab || document.body);
        return { tag: s.tagName, testid: s.getAttribute('data-testid'), labelText: lab ? lab.textContent.trim() : '', labelVisible: !!lab && lr.width > 0 && lr.height > 0 && ls.visibility !== 'hidden' && ls.display !== 'none', labelsApi: s.labels ? s.labels.length : -1, h: Math.round(r.height), w: Math.round(r.width),
          opts: [...s.options].map((o) => [o.value, o.textContent.trim()]), value: s.value }; };
      return { month: one('age-month'), year: one('age-year') };
    });
    check('two native <select> fields: Month and Year, with the test ids', f.month?.tag === 'SELECT' && f.year?.tag === 'SELECT' && f.month.testid === 'age-month' && f.year.testid === 'age-year', f);
    check('both selects have a visible <label> ("Month", "Year") tied to them', f.month.labelVisible && f.year.labelVisible && f.month.labelText === 'Month' && f.year.labelText === 'Year' && f.month.labelsApi === 1 && f.year.labelsApi === 1, [f.month.labelText, f.year.labelText]);
    check('both selects start empty with a placeholder ("Month" / "Year")', f.month.value === '' && f.year.value === '' && f.month.opts[0][0] === '' && f.month.opts[0][1] === 'Month' && f.year.opts[0][0] === '' && f.year.opts[0][1] === 'Year', [f.month.opts[0], f.year.opts[0]]);
    check('Month: 12 options named January..December, values 1-12', f.month.opts.length === 13 && f.month.opts.slice(1).every((o, i) => o[0] === String(i + 1)) && f.month.opts[1][1] === 'January' && f.month.opts[12][1] === 'December', f.month.opts);
    const yv = f.year.opts.slice(1).map((o) => Number(o[0]));
    check('Year: the first option is this year minus 4, newest first', yv[0] === YEAR - 4 && yv.every((y, i) => i === 0 || y === yv[i - 1] - 1), yv.slice(0, 5));
    check('Year: goes back at least 95 years (to this year minus 99)', YEAR - yv[0] + 4 >= 0 && yv[0] - yv.at(-1) >= 95 && yv.at(-1) === YEAR - 99 && yv.length === 96, [yv[0], yv.at(-1), yv.length]);
    check('Year: every year is listed (nothing hints which answer unlocks what; this year and 1-3 years ago are not offered)', !yv.includes(YEAR) && !yv.includes(YEAR - 3) && yv.includes(YEAR - 4) && yv.includes(YEAR - 15) && yv.includes(YEAR - 18) && yv.includes(YEAR - 40));
    check('selects are at least 44 px tall', f.month.h >= 44 && f.year.h >= 44, [f.month.h, f.year.h]);
    check('Continue is off and says "Pick a year and a month"', await page.$eval('[data-testid=age-continue]', (b) => b.disabled && /Pick a year and a month/.test(b.textContent)));
    check('no bottom nav on /age', !(await page.evaluate(() => !!document.querySelector('nav'))));
    await page.select('#age-month', '3');
    check('only a month picked: Continue still off', await page.$eval('[data-testid=age-continue]', (b) => b.disabled));
    await page.select('#age-month', '');
    await page.select('#age-year', String(YEAR - 30));
    check('only a year picked: Continue still off', await page.$eval('[data-testid=age-continue]', (b) => b.disabled));
    await page.select('#age-month', '3');
    check('Continue turns on once both are picked', !(await page.$eval('[data-testid=age-continue]', (b) => b.disabled)));
    await page.select('#age-month', '');
    check('clearing one field turns Continue off again', await page.$eval('[data-testid=age-continue]', (b) => b.disabled));
    await pickAge(page, YEAR - 30, 3);
    await tap(page, '[data-testid=age-continue]');
    await page.waitForSelector('[data-testid=age-confirm]', { timeout: 5000 });
    const conf = await text(page, '[data-testid=age-confirm]');
    check('confirm sheet: "Is this right?" with the date and "can\'t change later"', /March \d{4}/.test(conf) && /can't change this later/.test(conf) && (await text(page, '[role=dialog]')).includes('Is this right?'), conf);
    // "Change" closes the sheet and sends nothing
    await tap(page, '[data-testid=age-change]'); await sleep(500);
    check('"Change" closes the sheet, nothing sent', !(await page.$('[data-testid=age-confirm]')) && !seen.some((s) => s.url === '/api/me/age'));
    await tap(page, '[data-testid=age-continue]'); await page.waitForSelector('[data-testid=age-yes]');
    await tap(page, '[data-testid=age-yes]');
    const w1 = await settle(page, '/language', 15000);
    check('after "Yes" the setup continues on /language', w1 === '/language', w1);
    const sent = seen.find((s) => s.url === '/api/me/age');
    check('sent { year, month } only', sent && sent.body.year === YEAR - 30 && sent.body.month === 3 && Object.keys(sent.body).length === 2, sent);
    const s = await store(page);
    check('store: band 18+, nothing needed', s.ageBand === '18+' && !s.ageNeeded && !s.consentNeeded, s);
    await ctx.close();
  }

  section('the confirm step is the same for every answer (no hint)');
  {
    const a = await signIn();
    const { ctx, page } = await phone(() => null, seedFor(a));
    await open(page, '/age'); await page.waitForSelector('#age-month', { timeout: 30000 });
    const sheets = [];
    for (const y of [YEAR - 40, YEAR - 15, YEAR - 8]) {
      await pickAge(page, y, 6); await tap(page, '[data-testid=age-continue]'); await page.waitForSelector('[data-testid=age-confirm]');
      sheets.push((await text(page, '[role=dialog]')).replace(String(y), 'Y'));
      await tap(page, '[data-testid=age-change]'); await sleep(500);
    }
    check('adult, teen and child see exactly the same confirm sheet', sheets.every((x) => x === sheets[0]), sheets);
    await ctx.close();
  }

  section(`13-17: /age -> /consent -> send -> wrong code -> right code -> moves on (consent ${MODE})`);
  {
    const a = await signIn();
    const CODE = '482913';
    let given = false;
    const fake = MODE === 'real' ? () => null : (u, m, b) => {
      if (u === '/api/me/consent/send' && m === 'POST') return /^[6-9]\d{9}$/.test(b?.parentMobile || '') ? { body: { ok: true, resendIn: 30, devCode: CODE } } : { status: 400, body: { error: 'BAD_NUMBER' } };
      if (u === '/api/me/consent/verify' && m === 'POST') {
        if (b?.code !== CODE) return { status: 400, body: { error: 'WRONG_CODE' } };
        given = true; return { body: { age: { needed: false, band: '13-17', consent: 'given', consentAt: Date.now() } } };
      }
      // the real server knows nothing of the faked consent: answer as it would once consent is stored
      if (given && u === '/api/me' && m === 'GET') return { body: { uid: 'u-teen', username: '', gender: '', adult: false, avatar: '', level: '', learnLang: '', interests: [], privacy: { showLevel: true, allowCalls: false, onLeaderboard: false }, callReady: false, suspendedUntil: 0, age: { needed: false, band: '13-17', consent: 'given' } } };
      return null;
    };
    const { ctx, page, seen, answers } = await phone(fake, seedFor(a));
    await open(page, '/language');
    await settle(page, '/age', 30000);
    await pickAge(page, YEAR - 15, 5);
    await tap(page, '[data-testid=age-continue]'); await page.waitForSelector('[data-testid=age-yes]'); await tap(page, '[data-testid=age-yes]');
    const w = await settle(page, '/consent', 15000);
    check('13-17 answer moves to /consent', w === '/consent', w);
    await page.waitForSelector('#bolo-parent-phone', { timeout: 15000 });
    const body = await text(page, 'main [data-screen=consent]');
    check('consent text: what Bolo does, what is kept, safe mode, parent rights', /AI tutor/.test(body) && /What we keep/.test(body) && /No calls with strangers/.test(body) && /no leaderboard/.test(body) && /no tracking/.test(body) && /withdraw this consent/.test(body) && /\/parent/.test(body), body.slice(0, 300));
    check('consent text v2 names lesson transcripts and the AI provider (Groq, USA)', /lesson transcripts/.test(body) && /Groq, in the USA/.test(body), body.slice(0, 600));
    check('consent text shows its version', body.includes('2026-12-v2'));
    const inp = await page.$eval('#bolo-parent-phone', (e) => ({ type: e.type, mode: e.inputMode, label: e.getAttribute('aria-label') }));
    check('parent number: system tel keyboard, labelled', inp.type === 'tel' && inp.mode === 'numeric' && !!inp.label, inp);
    check('Send is off until 10 digits', await page.$eval('[data-testid=consent-send]', (b) => b.disabled));
    // the parent's declaration and birth year come first: without them nothing is sent
    await typeInto(page, '#bolo-parent-phone', '9123456789');
    await tap(page, '[data-testid=consent-send]');
    const noDecl = await text(page, '[data-testid=consent-msg]');
    check('no declaration ticked: friendly line, nothing sent', /must tick the box/.test(noDecl || '') && !seen.some((s) => s.url === '/api/me/consent/send'), noDecl);
    await fillParent(page, String(YEAR - 16));
    await tap(page, '[data-testid=consent-send]');
    const young = await text(page, '[data-testid=consent-msg]');
    check('parent born 16 years ago: refused on the phone, nothing sent', /18 or older/.test(young || '') && !seen.some((s) => s.url === '/api/me/consent/send'), young);
    await fillParent(page);
    // own number: caught on the phone, nothing sent
    await typeInto(page, '#bolo-parent-phone', a.mobile);
    await tap(page, '[data-testid=consent-send]');
    const own = await text(page, '[data-testid=consent-msg]');
    check('own number: friendly line, nothing sent', /your own number/.test(own) && !seen.some((s) => s.url === '/api/me/consent/send'), own);
    const parent = '9123456789';
    await typeInto(page, '#bolo-parent-phone', parent);
    await tap(page, '[data-testid=consent-send]');
    await page.waitForSelector('#bolo-consent-code', { timeout: 15000 });
    check('code step shows', (await page.$eval('[data-screen=consent]', (e) => e.getAttribute('data-step'))) === 'code');
    const sendAns = await waitFor(() => answers.find((x) => x.url === '/api/me/consent/send' && x.status === 200));
    const devCode = sendAns?.body?.devCode || '';
    check('the server answered with a devCode (dev, no SMS key)', /^\d{6}$/.test(devCode), sendAns);
    const shown = await page.evaluate(() => document.body.innerText);
    check('devCode is NOT filled in or shown', (await page.$eval('#bolo-consent-code', (e) => e.value)) === '' && !shown.includes(devCode), devCode);
    const resend = await text(page, '[data-testid=consent-resend]');
    check('resend timer runs', /Resend in \d+s/.test(resend), resend);
    const lead = await text(page, 'main h1 + p');
    check('says where the code went (masked number)', /\+91 91xxx xxx89/.test(lead || ''), lead);
    const wrong = devCode.slice(0, 5) + String((Number(devCode[5]) + 1) % 10);
    await page.focus('#bolo-consent-code'); await page.keyboard.type(wrong, { delay: 20 });
    const wmsg = await waitFor(async () => { const t = await text(page, '[data-testid=consent-msg]'); return t ? t : null; }, 8000);
    check('wrong code: friendly line, code emptied, still on /consent', /isn't right/.test(wmsg || '') && (await page.$eval('#bolo-consent-code', (e) => e.value)) === '' && (await where(page)) === '/consent', wmsg);
    await page.focus('#bolo-consent-code'); await page.keyboard.type(devCode, { delay: 20 });
    const w2 = await settle(page, '/language', 15000);
    check('right code: moves on to the setup (/language)', w2 === '/language', w2);
    const ver = seen.filter((s) => s.url === '/api/me/consent/verify').pop();
    check('verify sent the consent text version', ver?.body?.textVersion === '2026-12-v2', ver);
    const sentBody = seen.filter((s) => s.url === '/api/me/consent/send').pop()?.body;
    check('send carried the declaration and the parent birth year', sentBody?.declared === true && sentBody?.parentBirthYear === YEAR - 42, sentBody);
    const note = await waitFor(() => page.evaluate(() => document.querySelector('[data-notice=consent-given]')?.textContent || ''), 3000);
    check('a thank-you notice shows on the next screen', /Thank you/.test(note), note);
    const s = await store(page);
    check('store: consent no longer needed', s.ageBand === '13-17' && !s.consentNeeded, s);
    await sleep(2500);
    check('stays on the setup (not sent back to /consent)', (await where(page)) === '/language', await where(page));
    await ctx.close();
  }

  section('"Use a different number" and sign out');
  {
    const a = await teen();
    const fake = (u, m) => (u === '/api/me/consent/send' && m === 'POST' ? { body: { ok: true, resendIn: 30, devCode: '111111' } } : null);
    const { ctx, page } = await phone(fake, seedFor(a));
    await open(page, '/consent');
    await fillParent(page);
    await typeInto(page, '#bolo-parent-phone', '9123456700');
    await tap(page, '[data-testid=consent-send]');
    await page.waitForSelector('#bolo-consent-code', { timeout: 15000 });
    await page.evaluate(() => { const b = [...document.querySelectorAll('main button')].find((x) => /different number/.test(x.textContent)); b.click(); });
    await sleep(400);
    check('"Use a different number" goes back to the number, kept for editing', !!(await page.$('#bolo-parent-phone')) && (await page.$eval('#bolo-parent-phone', (e) => e.value)) === '91234 56700');
    await tap(page, '[data-testid=consent-signout]');
    const w = await settle(page, '/login', 10000);
    const s = await store(page);
    check('"Not now, sign out" signs out to /login', w === '/login' && !s.token, { w, token: s.token });
    await ctx.close();
  }

  section('consent error answers (faked)');
  {
    const a = await teen();
    let sendAns = null, verifyAns = null;
    const fake = (u, m) => {
      if (u === '/api/me/consent/send' && m === 'POST') return sendAns || { body: { ok: true, resendIn: 0 } };
      if (u === '/api/me/consent/verify' && m === 'POST') return verifyAns;
      return null;
    };
    const { ctx, page } = await phone(fake, seedFor(a));
    await open(page, '/consent');
    await fillParent(page);
    await typeInto(page, '#bolo-parent-phone', '9123456701');
    const sendCases = [
      [{ status: 400, body: { error: 'SAME_NUMBER' } }, /your own number/],
      [{ status: 400, body: { error: 'BAD_NUMBER' } }, /valid 10-digit/],
      [{ status: 409, body: { error: 'PARENT_LIMIT' } }, /most children allowed/],
      [{ status: 429, body: { error: 'TOO_MANY', retryIn: 42 } }, /wait 42 seconds/],
      [{ status: 429, body: { error: 'TOO_MANY' } }, /Too many tries/],
      [{ status: 502, body: { error: 'SMS_FAILED' } }, /couldn't send the SMS/],
      [{ status: 503, body: { error: 'SMS_FAILED' } }, /couldn't send the SMS/],
      [{ abort: true }, /couldn't reach Bolo|offline/],
      [{ status: 500, body: { error: 'SERVER' } }, /Something went wrong/],
    ];
    for (const [ans, re] of sendCases) {
      sendAns = ans;
      await tap(page, '[data-testid=consent-send]');
      const m = await waitFor(async () => (await text(page, '[data-testid=consent-msg]')) || null, 8000);
      check(`send ${ans.status || 'no answer'} ${ans.body?.error || ''}: "${m}"`, re.test(m || '') && !!(await page.$('#bolo-parent-phone')), m);
    }
    sendAns = null;
    await tap(page, '[data-testid=consent-send]');
    await page.waitForSelector('#bolo-consent-code', { timeout: 10000 });
    const verifyCases = [
      [{ status: 400, body: { error: 'WRONG_CODE' } }, /isn't right/],
      [{ status: 400, body: { error: 'EXPIRED' } }, /expired/],
      [{ status: 429, body: { error: 'TOO_MANY' } }, /Too many wrong codes/],
      [{ status: 409, body: { error: 'CONSENT_TEXT_OLD' } }, /out of date/],
      [{ abort: true }, /couldn't reach Bolo|offline/],
    ];
    for (const [ans, re] of verifyCases) {
      verifyAns = ans;
      await page.evaluate(() => { const e = document.querySelector('#bolo-consent-code'); e.value = ''; });
      await page.focus('#bolo-consent-code'); await page.keyboard.type('123456', { delay: 10 });
      const m = await waitFor(async () => (await text(page, '[data-testid=consent-msg]')) || null, 8000);
      check(`verify ${ans.status || 'no answer'} ${ans.body?.error || ''}: "${m}"`, re.test(m || '') && (await where(page)) === '/consent', m);
      // clear the field for the next case
      await page.focus('#bolo-consent-code'); for (let i = 0; i < 6; i++) await page.keyboard.press('Backspace');
    }
    check('resendIn 0 from the server: the app still waits 30 s before a resend', /Resend in \d+s/.test(await text(page, '[data-testid=consent-resend]')));
    await ctx.close();
  }

  section('age error answers: friendly lines, offline keeps the screen with a retry');
  {
    const a = await signIn();
    let ans = null;
    const fake = (u, m) => (u === '/api/me/age' && m === 'POST' ? ans : null);
    const { ctx, page } = await phone(fake, seedFor(a));
    await open(page, '/age'); await page.waitForSelector('#age-month', { timeout: 30000 });
    const submit = async () => { await tap(page, '[data-testid=age-continue]'); await page.waitForSelector('[data-testid=age-yes]'); await tap(page, '[data-testid=age-yes]'); };
    await pickAge(page, YEAR - 33, 2);
    ans = { abort: true }; await submit();
    let m = await waitFor(async () => (await text(page, '[data-testid=age-msg]')) || null, 8000);
    check(`no connection: "${m}", still on /age, picks kept`, /couldn't reach Bolo|offline/.test(m || '') && (await where(page)) === '/age' && (await page.$eval('#age-year', (s) => Number(s.value))) === YEAR - 33 && (await page.$eval('#age-month', (s) => Number(s.value))) === 2);
    check('a "Try again" button shows', !!(await page.$('[data-testid=age-retry]')));
    ans = { status: 500, body: { error: 'SERVER' } }; await tap(page, '[data-testid=age-retry]');
    m = await waitFor(async () => { const t = await text(page, '[data-testid=age-msg]'); return /our side/.test(t || '') ? t : null; }, 8000);
    check(`server error: "${m}" with retry`, /our side/.test(m || '') && !!(await page.$('[data-testid=age-retry]')), m);
    ans = { status: 429, body: { error: 'TOO_MANY' } }; await tap(page, '[data-testid=age-retry]');
    m = await waitFor(async () => { const t = await text(page, '[data-testid=age-msg]'); return /Too many/.test(t || '') ? t : null; }, 8000);
    check(`too many: "${m}"`, /Too many/.test(m || ''), m);
    ans = { status: 400, body: { error: 'BAD_DATE' } }; await submit();
    m = await waitFor(async () => { const t = await text(page, '[data-testid=age-msg]'); return /doesn't look right/.test(t || '') ? t : null; }, 8000);
    check(`bad date: "${m}", picks cleared`, /doesn't look right/.test(m || '') && (await page.$eval('#age-year', (s) => s.value)) === '' && (await page.$eval('#age-month', (s) => s.value)) === '', m);
    // back online: the real server takes it
    ans = null; await pickAge(page, YEAR - 33, 2); await submit();
    const w = await settle(page, '/language', 15000);
    check('back online: the answer is saved and setup continues', w === '/language', w);
    await ctx.close();
  }

  section('under 13: kind refusal, nothing kept, clears the account');
  {
    const a = await signIn();
    const { ctx, page } = await phone(() => null, seedFor(a));
    await open(page, '/age'); await page.waitForSelector('#age-month', { timeout: 30000 });
    await pickAge(page, YEAR - 8, 7);
    await tap(page, '[data-testid=age-continue]'); await page.waitForSelector('[data-testid=age-yes]'); await tap(page, '[data-testid=age-yes]');
    const scr = await waitFor(async () => ((await screenOf(page)) === 'age-refused' ? 'age-refused' : null), 10000);
    check('refusal screen shows', scr === 'age-refused', await screenOf(page));
    const body = await text(page, '[data-screen=age-refused]');
    check('says "Bolo is for ages 13 and up", nothing was kept, support link', /Bolo is for ages 13 and up/.test(body) && /Nothing you told us was kept/.test(body), body);
    const href = await page.evaluate(() => [...document.querySelectorAll('[data-screen=age-refused] a')].pop()?.href || '');
    check('support link is the app support page', href === 'https://bolo.bsoft.ltd/support', href);
    check('no month or year to pick again', !(await page.$('main:not([aria-hidden]) #age-month')));
    const me = await authed(a.token, '/api/me');
    check('the server erased the account (its token no longer works)', me.status === 401, me.status);
    await sleep(2000);
    check('the refusal stays up (not bounced elsewhere)', (await where(page)) === '/age' && (await screenOf(page)) === 'age-refused', await where(page));
    await tap(page, '[data-testid=age-refused-ok]');
    const w = await settle(page, '/welcome', 10000);
    const s = await store(page);
    check('OK clears the account and goes to /welcome', w === '/welcome' && !s.token && s.ageBand === '' && !s.ageGate, { w, s: { token: s.token, ageBand: s.ageBand } });
    // the same session, a new sign-in on this device: the refusal shows again, no question
    const b = await signIn();
    await page.evaluate(async (tok, mob) => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ token: tok, phone: mob, guest: false }); }, b.token, b.mobile);
    await open(page, '/age');
    const again = await waitFor(async () => ((await screenOf(page)) === 'age-refused' ? 'age-refused' : null), 15000);
    check('same session, new sign-in: refusal again, no age question', again === 'age-refused' && !(await page.$('main:not([aria-hidden]) #age-month')), await screenOf(page));
    await tap(page, '[data-testid=age-refused-ok]');
    await settle(page, '/welcome', 10000);
    const me2 = await authed(b.token, '/api/me');
    check('... its OK only signs out (that account, never called under 13, is not deleted)', me2.status === 200, me2.status);
    await ctx.close();
  }

  section('keyboard only: Tab and arrow keys, no mouse');
  {
    const a = await signIn();
    const { ctx, page, seen } = await phone(() => null, seedFor(a), { w: 390, h: 844 });
    await open(page, '/age'); await page.waitForSelector('#age-month', { timeout: 30000 });
    await page.focus('#age-month');
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');            // placeholder -> January ... May
    await page.keyboard.press('Tab');
    check('Tab moves from Month to Year', (await page.evaluate(() => document.activeElement?.id)) === 'age-year', await page.evaluate(() => document.activeElement?.id));
    for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowDown');            // placeholder -> this year - 4 ... this year - 33
    await sleep(250);
    const vals = await page.evaluate(() => [document.getElementById('age-month').value, document.getElementById('age-year').value]);
    check('arrow keys choose the month and the year', vals[0] === '5' && vals[1] === String(YEAR - 33), vals);
    await page.keyboard.press('Tab');
    check('Tab then reaches Continue, which is on', (await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) === 'age-continue' && !(await page.$eval('[data-testid=age-continue]', (b) => b.disabled)), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid=age-yes]', { timeout: 5000 });
    const foc = await waitFor(async () => ((await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) === 'age-yes' ? 'age-yes' : null), 4000);
    check('Enter opens the confirm sheet and the focus lands on "Yes"', foc === 'age-yes', foc);
    await page.keyboard.press('Enter');
    const w = await settle(page, '/language', 15000);
    const sent = seen.find((x) => x.url === '/api/me/age');
    check('keyboard only: the answer is sent and the setup continues', w === '/language' && sent && sent.body.year === YEAR - 33 && sent.body.month === 5, { w, body: sent?.body });
    await ctx.close();
  }

  section('320 x 640: no sideways scroll, selects big enough');
  {
    const a = await signIn();
    for (const lang of ['en', 'hi']) {
      const { ctx, page } = await phone(() => null, seedFor(a), { w: 320, h: 640 });
      await open(page, '/age'); await page.waitForSelector('#age-month', { timeout: 30000 });
      await setLook(page, { lang, dark: false });
      const tag = `320-${lang}`;
      const sel = () => page.evaluate(() => ['age-month', 'age-year'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) }; }));
      let l = await layout(page); let sr = await sel();
      check(`${tag} empty: no horizontal overflow, targets ok`, layoutOk(l) && !l.pageWide, l);
      check(`${tag} empty: both selects inside the screen, >= 44 px tall, side by side without overlap`, sr.every((x) => x.l >= 0 && x.r <= 320 && x.h >= 44) && sr[0].r <= sr[1].l, sr);
      await pickAge(page, YEAR - 25, 9);
      l = await layout(page); sr = await sel();
      check(`${tag} both picked: no horizontal overflow`, layoutOk(l) && !l.pageWide && sr.every((x) => x.l >= 0 && x.r <= 320), { l, sr });
      const txtFits = await page.evaluate(() => ['age-month', 'age-year'].every((id) => { const s = document.getElementById(id); return s.scrollWidth <= s.clientWidth + 1; }));
      check(`${tag} both picked: the chosen text fits inside each select`, txtFits);
      await tap(page, '[data-testid=age-continue]'); await page.waitForSelector('[data-testid=age-yes]'); await sleep(500);
      l = await layout(page); check(`${tag} confirm sheet fits at 320 px`, layoutOk(l) && !l.pageWide, l);
      await ctx.close();
    }
  }

  section('screenshots: 360x640 and 393x851, English / Hindi / dark, empty / picked / confirm');
  {
    const a = await signIn();
    let n = 0;
    for (const [w, h] of [[360, 640], [393, 851]]) {
      for (const [lang, dark] of [['en', false], ['hi', false], ['en', true], ['hi', true]]) {
        const { ctx, page } = await phone(() => null, seedFor(a), { w, h });
        await open(page, '/age'); await page.waitForSelector('#age-month', { timeout: 30000 });
        await setLook(page, { lang, dark });
        const tag = `${w}x${h}-${lang}${dark ? '-dark' : ''}`;
        await page.screenshot({ path: path.join(SHOTS, `${tag}-1-empty.png`) }); n++;
        await pickAge(page, YEAR - 25, 9);
        await page.screenshot({ path: path.join(SHOTS, `${tag}-2-picked.png`) }); n++;
        await tap(page, '[data-testid=age-continue]'); await page.waitForSelector('[data-testid=age-yes]'); await sleep(600);
        await page.screenshot({ path: path.join(SHOTS, `${tag}-3-confirm.png`) }); n++;
        await ctx.close();
      }
    }
    check('24 screenshots saved', n === 24 && fs.readdirSync(SHOTS).filter((x) => /^(360x640|393x851)-/.test(x)).length === 24, n);
    console.log(`age screenshots: ${SHOTS}`);
  }

  section('360 px, light and dark, English and Hindi');
  {
    const a = await signIn();
    const t13 = await teen();
    for (const lang of ['en', 'hi']) {
      for (const dark of [false, true]) {
        const tag = `${lang}-${dark ? 'dark' : 'light'}`;
        // /age: the pickers, and the confirm sheet
        {
          const { ctx, page } = await phone(() => null, seedFor(a), { w: 360, h: 740 });
          await open(page, '/age'); await page.waitForSelector('#age-month', { timeout: 30000 });
          await setLook(page, { lang, dark });
          const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
          const htmlLang = await page.evaluate(() => document.documentElement.lang);
          check(`${tag} /age: theme and <html lang>`, theme === (dark ? 'dark' : 'light') && htmlLang === lang, { theme, htmlLang });
          await pickAge(page, YEAR - 25, 9);
          if (lang === 'hi') { const h = await text(page, 'h1'); check(`${tag} /age: title in Hindi`, /जन्म/.test(h || ''), h); const mo = await page.$$eval('#age-month option', (b) => b.map((x) => x.textContent.trim())); check(`${tag} month placeholder and months in Hindi`, mo[0] === 'महीना' && mo[1] === 'जनवरी' && mo[9] === 'सितंबर', mo); const yp = await page.$eval('#age-year option', (b) => b.textContent.trim()); check(`${tag} year placeholder in Hindi`, yp === 'साल', yp); const lb = await page.$$eval('label[for=age-month], label[for=age-year]', (b) => b.map((x) => x.textContent.trim())); check(`${tag} field labels in Hindi (not the English words)`, lb.length === 2 && !lb.some((x) => /^(Month|Year)$/i.test(x)) && lb.every(Boolean), lb); const pv = await page.evaluate(() => [...document.querySelectorAll('[data-screen=age] p')].map((p) => p.textContent.trim()).join(' | ')); check(`${tag} privacy line in Hindi`, /हम सिर्फ़ महीना और साल रखते हैं/.test(pv) && !/We save only/.test(pv), pv); }
          let l = await layout(page); check(`${tag} /age fits at 360 px, targets big enough`, layoutOk(l), l);
          await page.screenshot({ path: path.join(SHOTS, `age-${tag}.png`) });
          await tap(page, '[data-testid=age-continue]'); await page.waitForSelector('[data-testid=age-yes]'); await sleep(500);
          l = await layout(page); check(`${tag} confirm sheet fits`, layoutOk(l), l);
          await page.screenshot({ path: path.join(SHOTS, `age-confirm-${tag}.png`) });
          await ctx.close();
        }
        // refusal
        {
          const { ctx, page } = await phone(() => null, seedFor(a), { w: 360, h: 740, flags: { 'bolo-age-refused': '1' } });
          await open(page, '/age');
          await waitFor(async () => (await screenOf(page)) === 'age-refused', 30000);
          await setLook(page, { lang, dark });
          if (lang === 'hi') { const h = await text(page, 'h1'); check(`${tag} refusal title in Hindi`, /13 साल/.test(h || ''), h); }
          const l = await layout(page); check(`${tag} refusal fits`, layoutOk(l), l);
          await page.screenshot({ path: path.join(SHOTS, `refused-${tag}.png`) });
          await ctx.close();
        }
        // consent: number step and code step (send faked so no real SMS limits are used)
        {
          const fake = (u, m) => (u === '/api/me/consent/send' && m === 'POST' ? { body: { ok: true, resendIn: 30 } } : null);
          const { ctx, page } = await phone(fake, seedFor(t13), { w: 360, h: 740 });
          await open(page, '/consent'); await page.waitForSelector('#bolo-parent-phone', { timeout: 30000 });
          await setLook(page, { lang, dark });
          if (lang === 'hi') { const h = await text(page, 'h1'); check(`${tag} consent title in Hindi`, /माता-पिता/.test(h || ''), h); }
          await fillParent(page);
          await typeInto(page, '#bolo-parent-phone', '9123456702');
          let l = await layout(page); check(`${tag} consent (number) fits`, layoutOk(l), l);
          await page.screenshot({ path: path.join(SHOTS, `consent-${tag}.png`), fullPage: true });
          await tap(page, '[data-testid=consent-send]'); await page.waitForSelector('#bolo-consent-code', { timeout: 10000 }); await sleep(400);
          l = await layout(page); check(`${tag} consent (code) fits`, layoutOk(l), l);
          await page.screenshot({ path: path.join(SHOTS, `consent-code-${tag}.png`) });
          await page.evaluate(() => { const b = [...document.querySelectorAll('main button')].find((x) => /consent text|सहमति पाठ/.test(x.textContent)); b?.click(); }); await sleep(600);
          l = await layout(page); check(`${tag} consent text sheet fits`, layoutOk(l) && !!(await page.$('[role=dialog] [data-consent-version]')), l);
          await ctx.close();
        }
      }
    }
    console.log(`screenshots: ${SHOTS}`);
  }

  check('no console errors, page errors or missing translations', consoleErrors.length === 0, consoleErrors);
}

main().catch((e) => { failed++; console.log('FAIL  crashed:', e && e.stack || e); }).finally(async () => {
  try { await browser?.close(); } catch { /* gone */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.unlinkSync(cfgFile); } catch { /* gone */ }
  console.log(`\nconsent mode: ${MODE}`);
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
