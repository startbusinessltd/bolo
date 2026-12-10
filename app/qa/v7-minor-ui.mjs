// FEAT-007 M6: safe mode on the existing screens (Identity, Call, Leaderboard, Profile, Privacy), in headless Edge.
// Run: node qa/v7-minor-ui.mjs
// Starts its own API on port 8880 (fresh temp data, AGE_GATE=1, BOLO_TEST_LLM=stub, no SMS key so the server answers with
// devCode and sends no SMS) and the Vite dev server on 8881 (live reload off). The age and parent-consent steps go through
// the real server routes. At the end the API is restarted with AGE_GATE=0 on the same data to check today's screens.
// Checks: an 18+ account sees today's screens; a 13-17 account with consent sees each safe-mode card; the age still
// unanswered goes to /age; the gate off shows today's screens; 360 px fit, 44 px targets, light/dark, English and Hindi,
// no console errors, no missing translations.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8880, WEB_PORT = 8881;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const SUPPORT = 'https://bolo.bsoft.ltd/support';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v7minorui-'));
const DATA = path.join(tmp, 'data'); fs.mkdirSync(DATA);
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
const YEAR = new Date().getFullYear();

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- static: the minor.* phrases
function readLocale(file) {
  const map = new Map();
  for (const line of fs.readFileSync(path.join(APP, 'src', 'locales', file), 'utf8').split(/\r?\n/)) {
    const m = /^\s*'([^']+)':\s*("(?:[^"\\]|\\.)*"),?\s*(\/\/.*)?$/.exec(line);
    if (m) map.set(m[1], JSON.parse(m[2]));
  }
  return map;
}
const EN = readLocale('en.ts'), HI = readLocale('hi.ts');

// ---------------------------------------------------------------- servers
let api = null; const kids = []; let cfgFile = '';
async function startApi(gate) {
  api = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: 'ignore', env: {
    ...process.env, PORT: String(API_PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AGE_GATE: gate ? '1' : '0', AGE_REQUIRE_KNOWN: '0',
    NODE_ENV: '', BOLO_TEST_LLM: 'stub', DB_MODE: 'json', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '',
    GROQ_API_KEY: 'demo-not-real', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', VOICE_STREAMING: '0' } });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500) return; } catch { /* not yet */ } await sleep(250); }
  throw new Error('API did not start');
}
async function stopApi() {
  if (!api || api.exitCode !== null) return;
  const gone = new Promise((r) => api.once('exit', r));
  api.kill(); await Promise.race([gone, sleep(5000)]); await sleep(300);
}
async function startWeb() {
  cfgFile = path.join(APP, 'node_modules', '.bolo-v7minorui-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('vite did not start');
}

// ---------------------------------------------------------------- accounts (test numbers only; no SMS key, so nothing is sent)
const json = (r) => r.json();
let nextMobile = 9876610001;
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}
const authed = (token, url, init = {}) => fetch(`${API}${url}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
async function setAge(a, years) { const r = await authed(a.token, '/api/me/age', { method: 'POST', body: JSON.stringify({ year: YEAR - years, month: 1 }) }); if (!r.ok) throw new Error('age ' + r.status); return r.json(); }
let nextParent = 9123410001;
/** A 13-17 account with a parent's consent, through the real consent routes (devCode, no SMS). */
async function teenWithConsent() {
  const a = await signIn(); await setAge(a, 15);
  const s = await authed(a.token, '/api/me/consent/send', { method: 'POST', body: JSON.stringify({ parentMobile: String(nextParent++), declared: true, parentBirthYear: 1980 }) }).then(json);
  if (!s.devCode) throw new Error('no consent devCode: ' + JSON.stringify(s));
  const v = await authed(a.token, '/api/me/consent/verify', { method: 'POST', body: JSON.stringify({ code: s.devCode, textVersion: '2026-12-v2' }) }).then(json);
  if (v.age?.consent !== 'given') throw new Error('consent not given: ' + JSON.stringify(v));
  return a;
}
/** An 18+ account with a username and gender (ready for calls) on the leaderboard. */
async function adult() {
  const a = await signIn(); await setAge(a, 30);
  const names = await authed(a.token, '/api/username/suggest').then(json);
  const username = names.names[0];
  const r = await authed(a.token, '/api/me', { method: 'POST', body: JSON.stringify({ username, gender: 'male', interests: ['Travel'], privacy: { showLevel: true, allowCalls: true, onLeaderboard: true } }) }).then(json);
  if (r.username !== username) throw new Error('adult save: ' + JSON.stringify(r));
  return { ...a, username };
}

// ---------------------------------------------------------------- phones
const consoleErrors = [];
let browser;
async function phone(seed, { w = 390, h = 844 } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const seen = [];
  page.on('request', (req) => { const u = new URL(req.url()); if (u.pathname.startsWith('/api/')) { let body = null; try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch { /* not json */ } seen.push({ url: u.pathname, method: req.method(), body }); } });
  await page.evaluateOnNewDocument((seed) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed || null);
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => {
    const txt = m.text();
    if (m.type() === 'error' && !/Failed to load resource/.test(txt)) consoleErrors.push(`console.error: ${txt.slice(0, 200)}`);
    if (m.type() === 'warning' && /\[i18n\]/.test(txt)) consoleErrors.push(`i18n: ${txt.slice(0, 200)}`);
  });
  return { ctx, page, seen };
}
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'es', companionId: 'kai', name: 'Test', ...extra });
const where = (page) => page.evaluate(() => location.pathname);
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state || {});
/** Text of the last visible match (a leaving screen stays in the DOM for a moment, hidden from screen readers). */
const text = (page, sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); return e ? e.textContent.trim() : null; }, sel);
const has = async (page, sel) => (await text(page, sel)) !== null;
const mainText = (page) => text(page, 'main');
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return fn(); }
async function open(page, p) { await page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' }); }
async function tap(page, sel) {
  const ok = await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, sel);
  if (!ok) throw new Error('nothing to tap: ' + sel);
  await sleep(300);
}
async function tapText(page, re) {
  const ok = await page.evaluate((src) => { const r = new RegExp(src); const e = [...document.querySelectorAll('main button')].filter((x) => !x.closest('[aria-hidden="true"]') && r.test(x.textContent.trim())).pop(); if (!e) return false; e.click(); return true; }, re);
  if (!ok) throw new Error('no button: ' + re);
  await sleep(300);
}
async function setLook(page, { lang = 'en', dark = false } = {}) {
  await page.evaluate(async (lang, dark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ explainLang: lang, settings: { ...st.settings, theme: dark ? 'dark' : 'light' } }); }, lang, dark);
  await sleep(400);
}
/** The switches on the page: { label, checked, disabled }. */
const switches = (page) => page.evaluate(() => [...document.querySelectorAll('main [role=switch]')].filter((x) => !x.closest('[aria-hidden="true"]')).map((x) => ({ label: x.getAttribute('aria-label'), checked: x.getAttribute('aria-checked') === 'true', disabled: x.disabled })));

/**
 * Layout on what is showing now: the page is never wider than the screen; inside the safe-mode parts (and the footer
 * button) nothing is clipped, every target is at least 44 px (choices 56 px) and has a name.
 */
async function layout(page) {
  return page.evaluate(() => {
    const W = window.innerWidth; const out = { wide: [], small: [], clipped: [], unlabeled: [] };
    const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
    const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
    const scope = '[data-testid^="minor"], [data-testid="age-confirmed"]';
    for (const e of document.querySelectorAll('main *')) {
      if (!visible(e)) continue;
      const r = e.getBoundingClientRect();
      let sb = e.parentElement; let inScroll = false; while (sb) { const o = getComputedStyle(sb).overflowX; if ((o === 'auto' || o === 'scroll') && sb.scrollWidth > sb.clientWidth + 1) { inScroll = true; break; } sb = sb.parentElement; }
      if ((r.right > W + 1 || r.left < -1) && !inScroll && !e.closest('[data-aurora],.pointer-events-none')) out.wide.push(`${e.tagName}.${String(e.className).slice(0, 40)} ${Math.round(r.left)}-${Math.round(r.right)}`);
      const mine = e.closest(scope) || (e.matches('button') && e.closest('main > div.shrink-0'));   // the safe-mode parts and the footer button
      if (!mine) continue;
      if (e.matches('button, a[href], [role=switch]')) {
        const min = e.getAttribute('role') === 'radio' ? 56 : 44;
        if (r.height < min - 0.5) out.small.push(`${name(e)} ${Math.round(r.height)}px`);
        if (!name(e)) out.unlabeled.push(e.outerHTML.slice(0, 80));
      }
      if (e.matches('button > span, h1, p, div') && !e.children.length && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') out.clipped.push(`${name(e)} (${e.scrollWidth}>${e.clientWidth})`);
    }
    out.pageWide = document.documentElement.scrollWidth > W + 1 ? document.documentElement.scrollWidth : 0;
    return out;
  });
}
const layoutOk = (l) => !l.wide.length && !l.small.length && !l.clipped.length && !l.unlabeled.length && !l.pageWide;
const DEVA = /[\u0900-\u097F]/;

/** The safe-mode screens: route, the part that must show, and how to wait for it. */
const MINOR_SCREENS = [
  { id: 'community', route: '/community', sel: '[data-testid=minor-calls]' },
  { id: 'leaderboard', route: '/leaderboard', sel: '[data-testid=minor-board]' },
  { id: 'profile', route: '/profile', sel: '[data-testid=minor-safe]' },
  { id: 'privacy', route: '/privacy', sel: '[data-testid=minor-parent]' },
  { id: 'identity', route: '/identity?from=profile', sel: '[data-testid=minor-identity]' },
];

async function main() {
  section('phrase books: the minor.* block');
  {
    const en = [...EN.keys()].filter((k) => k.startsWith('minor.')), hi = [...HI.keys()].filter((k) => k.startsWith('minor.'));
    check(`en.ts has the minor.* block (${en.length} keys)`, en.length >= 25, en.length);
    check('hi.ts has exactly the same minor.* keys', en.length === hi.length && en.every((k) => HI.has(k)), { missing: en.filter((k) => !HI.has(k)), extra: hi.filter((k) => !EN.has(k)) });
    check('every Hindi minor.* line has Devanagari and differs from English', en.every((k) => DEVA.test(HI.get(k) || '') && HI.get(k) !== EN.get(k)), en.filter((k) => !DEVA.test(HI.get(k) || '') || HI.get(k) === EN.get(k)));
    const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',') + (s.includes('<em>') ? '|em' : '');
    check('same {holes} and <em> in both languages', en.every((k) => holes(EN.get(k)) === holes(HI.get(k) || '')), en.filter((k) => holes(EN.get(k)) !== holes(HI.get(k) || '')));
    const screens = ['Identity', 'CallLobby', 'Leaderboard', 'Profile', 'Privacy'].map((f) => fs.readFileSync(path.join(APP, 'src', 'screens', `${f}.tsx`), 'utf8')).join('\n');
    const used = [...new Set([...screens.matchAll(/'(minor\.[\w.]+)'/g)].map((m) => m[1]))];
    check(`every minor.* key used in the screens exists (${used.length} used)`, used.length > 0 && used.every((k) => EN.has(k)), used.filter((k) => !EN.has(k)));
  }

  await startApi(true); await startWeb();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });

  const A = await adult();
  const T = await teenWithConsent();
  {
    const me = await authed(T.token, '/api/me').then(json);
    check('server: the teen account is 13-17 with consent given', me.age?.band === '13-17' && me.age.consent === 'given', me.age);
  }

  section('gate on, 18+: today\'s screens');
  {
    const { ctx, page, seen } = await phone(seedFor(A, { username: A.username, gender: 'male' }));
    await open(page, '/community');
    const ok = await waitFor(async () => /Start matching/.test((await mainText(page)) || ''), 30000);
    check('18+ call lobby: "Start matching" (calls open), no safe-mode card', ok && !(await has(page, '[data-testid=minor-calls]')), await mainText(page));
    const s = await store(page);
    check('store: gate on, band 18+', s.ageGate === true && s.ageBand === '18+', { g: s.ageGate, b: s.ageBand });
    await open(page, '/leaderboard');
    await waitFor(async () => /Top learners/.test((await mainText(page)) || ''));
    await waitFor(() => seen.some((r) => r.url.startsWith('/api/leaderboard')), 8000);
    check('18+ leaderboard: the list ("Top learners"), no safe-mode card', /Top learners/.test(await mainText(page)) && !(await has(page, '[data-testid=minor-board]')) && seen.some((r) => r.url.startsWith('/api/leaderboard')));
    await open(page, '/profile');
    await waitFor(async () => /Community name/.test((await mainText(page)) || ''));
    check('18+ profile: "Community name: <username>", no safe-mode badge', (await mainText(page)).includes(`Community name: ${A.username}`) && !(await has(page, '[data-testid=minor-safe]')));
    await open(page, '/privacy');
    await waitFor(async () => /Your privacy/.test((await mainText(page)) || ''));
    await sleep(800);
    const sw = await switches(page);
    check('18+ privacy: 5 working switches (incl. Kai remembers me), no safe-mode lines', sw.length === 5 && sw.every((x) => !x.disabled) && !(await has(page, '[data-testid^=minor]')), sw);
    await open(page, '/identity?from=profile&step=1');
    await waitFor(() => has(page, '[data-testid=age-confirmed]'));
    const idt = await mainText(page);
    check('18+ identity (gate on): "Your age is confirmed" card, the old "I am 18 or older" switch is gone', /Your age is confirmed/.test(idt) && !/I am 18 or older/.test(idt) && (await switches(page)).length === 0, idt.slice(0, 300));
    await ctx.close();
  }

  section('gate on, 13-17 with consent: the safe-mode cards');
  {
    const { ctx, page, seen } = await phone(seedFor(T));
    await open(page, '/community');
    const card = await waitFor(() => has(page, '[data-testid=minor-calls]'), 30000);
    const c = await mainText(page);
    check('call lobby (Connect tab): calm card "Calls with strangers are off", leads with a call to Kai', card && /Calls with strangers are off/.test(c) && /Call Kai/.test(c) && /Never with strangers/.test(c) && /Talk to Kai/.test(c), c);
    check('call lobby: no matching button, no setup list', !/Start matching|Set up my call profile|Three quick things/.test(c));
    check('call lobby: the app never opened the call socket', !seen.some((r) => r.url.startsWith('/api/ws')));
    const s = await store(page);
    check('store: gate on, band 13-17, no consent needed', s.ageGate === true && s.ageBand === '13-17' && !s.consentNeeded && !s.ageNeeded, { g: s.ageGate, b: s.ageBand, c: s.consentNeeded });
    await tapText(page, '^Talk to Kai$');
    check('"Talk to Kai" opens the tutor', (await waitFor(async () => (await where(page)) === '/tutor')) === true, await where(page));
    await open(page, '/community');
    await waitFor(() => has(page, '[data-testid=minor-kai-call]'), 30000);
    await tap(page, '[data-testid=minor-kai-call]');
    check('Phase 2: the Kai call card starts a voice call with Kai (/live)', (await waitFor(async () => (await where(page)) === '/live')) === true, await where(page));

    const before = seen.length;
    await open(page, '/leaderboard');
    await waitFor(() => has(page, '[data-testid=minor-board]'));
    await sleep(800);
    const b = await mainText(page);
    check('leaderboard: "The leaderboard is for 18+" card with own XP, level, streak', /The leaderboard is for 18\+/.test(b) && /Total XP/.test(b) && /Level/.test(b) && /Day streak/.test(b), b);
    check('leaderboard: no list of other people (nothing asked from /api/leaderboard)', !seen.slice(before).some((r) => r.url.startsWith('/api/leaderboard')) && !/Top learners/.test(b) && !b.includes(A.username));

    await open(page, '/profile');
    await waitFor(() => has(page, '[data-testid=minor-safe]'));
    const p = await mainText(page);
    check('profile: "Safe mode on (under 18)" with what it means', /Safe mode on \(under 18\)/.test(p) && /No calls with strangers/.test(p), p.slice(0, 400));
    check('profile: no username shown ("No public name in safe mode")', /No public name in safe mode/.test(p) && !/Community name:/.test(p));
    check('profile: community row says avatar and interests', /Your avatar and interests/.test(p));

    await open(page, '/privacy');
    await waitFor(() => has(page, '[data-testid=minor-parent]'));
    await sleep(600);
    const pv = await mainText(page);
    const sw = await switches(page);
    const locked = sw.filter((x) => x.disabled);
    check('privacy: analytics shown off ("under-18 accounts are never counted")', /Off: under-18 accounts are never counted/.test(pv));
    // the A8 'Kai remembers me' switch (v9) is locked off in safe mode too
    check('privacy: 4 locked switches (analytics, AI memory, calls, leaderboard), all off', locked.length === 4 && locked.every((x) => !x.checked) && ['Help improve Bolo', 'Kai remembers me', 'Allow community calls', 'Appear on the leaderboard'].every((l) => locked.some((x) => x.label === l)), sw);
    check('privacy: "Show my level" still works', sw.some((x) => x.label === 'Show my level' && !x.disabled));
    check('privacy: each locked row says why ("Off in safe mode")', (pv.match(/Off in safe mode \(under 18\)/g) || []).length === 2);
    const link = await page.evaluate(() => { const a = document.querySelector('[data-testid=minor-parent] a'); return a ? { href: a.href, text: a.textContent.trim() } : null; });
    check('privacy: parent line + "Contact support" link to LEGAL.support', /withdraw consent or delete this account/.test(pv) && link?.href === SUPPORT, link);
    check('privacy: "Nobody else can see you", no username', /Nobody else can see you/.test(pv));
    const sends = seen.filter((r) => r.url === '/api/me' && r.method === 'POST').length;
    await page.evaluate(() => { for (const b of document.querySelectorAll('main [role=switch][disabled]')) b.click(); });
    await sleep(500);
    check('privacy: tapping a locked switch changes and sends nothing', seen.filter((r) => r.url === '/api/me' && r.method === 'POST').length === sends && (await switches(page)).filter((x) => x.disabled).every((x) => !x.checked));

    const seenBeforeId = seen.length;   // only what the minor's identity screen asks counts (the adult part above may load names)
    await open(page, '/identity?from=profile');
    await waitFor(() => has(page, '[data-testid=minor-identity]'));
    const id0 = await mainText(page);
    check('identity: no username field ("No username under 18"), avatars only', /No username under 18/.test(id0) && !(await has(page, '[aria-label="Name suggestions"]')) && !seen.slice(seenBeforeId).some((r) => r.url === '/api/username/suggest'), id0.slice(0, 300));
    const dots = await page.evaluate(() => { const h = [...document.querySelectorAll('main header')].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); return h ? h.querySelectorAll('div[aria-hidden] > span').length : -1; });
    check('identity: two step dots (no gender step, calls are off)', dots === 2, dots);
    const cont = await page.evaluate(() => { const b = [...document.querySelectorAll('main button')].filter((x) => !x.closest('[aria-hidden="true"]')).find((x) => x.textContent.trim() === 'Continue'); return b ? !b.disabled : null; });
    check('identity: Continue works without a name', cont === true, cont);
    await tap(page, '[data-testid=minor-identity] [role=radio]:nth-child(3)');
    await tapText(page, '^Continue$');
    await waitFor(async () => /Your interests/.test((await mainText(page)) || ''));
    const id2 = await mainText(page);
    check('identity: Continue goes straight to interests (no gender, no 18+ tick)', /Your interests/.test(id2) && !/I am 18 or older|About you/.test(id2), id2.slice(0, 200));
    await tapText(page, '^Save and finish$');
    await waitFor(async () => (await where(page)) === '/profile');
    const save = seen.filter((r) => r.url === '/api/me' && r.method === 'POST').pop();
    check('identity: saved without a username, back on the profile', save && !('username' in (save.body || {})) && save.body.avatar && (await where(page)) === '/profile', save);
    await ctx.close();
  }

  section('gate on, age not answered yet: the call tab sends to /age');
  {
    const U = await signIn();
    const { ctx, page } = await phone(seedFor(U));
    await open(page, '/community');
    const w = await waitFor(async () => (await where(page)) === '/age' ? '/age' : '', 30000);
    check('no age yet -> /age (not the call lobby)', w === '/age', await where(page));
    await ctx.close();
  }

  section('13-17 safe-mode screens at 360 px: English / Hindi, light / dark');
  for (const lang of ['en', 'hi']) {
    for (const dark of [false, true]) {
      const tag = `${lang}-${dark ? 'dark' : 'light'}`;
      const { ctx, page } = await phone(seedFor(T, { explainLang: lang }), { w: 360, h: 740 });
      for (const s of MINOR_SCREENS) {
        await open(page, s.route);
        await waitFor(() => has(page, s.sel), 30000);
        await setLook(page, { lang, dark });
        await sleep(400);
        const part = (await page.evaluate(() => [...document.querySelectorAll('[data-testid^="minor"]')].filter((x) => !x.closest('[aria-hidden="true"]')).map((x) => x.textContent).join(' '))) || '';
        if (lang === 'hi') check(`${tag} ${s.id}: the safe-mode text is Hindi`, DEVA.test(part) && !/Safe mode on|Calls with|leaderboard is for|No username|withdraw consent/.test(part), part.slice(0, 200));
        else check(`${tag} ${s.id}: the safe-mode part shows`, part.length > 10, part);
        const th = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
        check(`${tag} ${s.id}: theme applied`, th === (dark ? 'dark' : 'light'), th);
        const l = await layout(page);
        check(`${tag} ${s.id}: fits at 360 px, targets >= 44 px, nothing clipped`, layoutOk(l), l);
        await page.screenshot({ path: path.join(SHOTS, `${s.id}-${tag}.png`) });
      }
      await ctx.close();
    }
  }

  section('gate off: today\'s screens, even for the 13-17 account');
  await stopApi(); await startApi(false);
  {
    const { ctx, page } = await phone(seedFor(T));
    await open(page, '/community');
    const ok = await waitFor(async () => /Three quick things first|Start matching|Talk to a learner|पहले तीन छोटी चीज़ें|मैच ढूँढना शुरू करें/.test((await mainText(page)) || ''), 30000);
    const s = await store(page);
    check('store: the gate is off (no age from the server)', s.ageGate === false && s.ageBand === '', { g: s.ageGate, b: s.ageBand });
    check('call lobby: today\'s setup screen, no safe-mode card', ok && !(await has(page, '[data-testid=minor-calls]')), await mainText(page));
    check('call lobby: the old "Confirm you are 18 or older" step is back', /Confirm you are 18 or older|पक्का करें कि आप 18 साल या उससे बड़े हैं/.test(await mainText(page)));
    await open(page, '/leaderboard');
    await waitFor(async () => /Top learners/.test((await mainText(page)) || ''));
    check('leaderboard: the list, no safe-mode card', /Top learners/.test(await mainText(page)) && !(await has(page, '[data-testid=minor-board]')));
    await open(page, '/profile');
    await waitFor(async () => /community name/i.test((await mainText(page)) || ''));
    check('profile: no safe-mode badge', !(await has(page, '[data-testid=minor-safe]')) && !/Safe mode/.test(await mainText(page)));
    await open(page, '/privacy');
    await waitFor(async () => /Your privacy/.test((await mainText(page)) || ''));
    await sleep(800);
    const sw = await switches(page);
    check('privacy: 5 working switches (incl. Kai remembers me), no safe-mode lines', sw.length === 5 && sw.every((x) => !x.disabled) && !(await has(page, '[data-testid^=minor]')), sw);
    await open(page, '/identity?from=profile');
    await waitFor(async () => /Your identity|Choose a name|आपकी पहचान|नाम चुनें/.test((await mainText(page)) || ''));
    check('identity: today\'s name step ("Choose a name"), no safe-mode card', /Choose a name|नाम चुनें/.test(await mainText(page)) && !(await has(page, '[data-testid=minor-identity]')));
    await ctx.close();
  }
  {
    const { ctx, page } = await phone(seedFor(A, { username: A.username, gender: 'male' }));
    await open(page, '/identity?from=profile&step=1');
    await waitFor(async () => /I am 18 or older/.test((await mainText(page)) || ''), 30000);
    check('18+ identity (gate off): the old "I am 18 or older" switch is back', /I am 18 or older/.test(await mainText(page)) && !(await has(page, '[data-testid=age-confirmed]')));
    await ctx.close();
  }
  console.log(`screenshots: ${SHOTS}`);

  check('no console errors, page errors or missing translations', consoleErrors.length === 0, consoleErrors);
}

main().catch((e) => { failed++; console.log('FAIL  crashed:', e && e.stack || e); }).finally(async () => {
  try { await browser?.close(); } catch { /* gone */ }
  try { await stopApi(); } catch { /* gone */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.unlinkSync(cfgFile); } catch { /* gone */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
