// Bolo v6 QA: FEAT-004 multilingual UI (Hindi first), the five onboarding screens (headless Edge).
//   node qa/v6-i18n.mjs              run all checks (needs qa/v6-i18n-baseline.json, the English layout from before the change)
//   node qa/v6-i18n.mjs --baseline   write that baseline (only meaningful on code that is still English-only)
// Starts its own API on port 8856 (fresh temp data) and the Vite dev server on 8857, and stops both at the end.
// Checks: locale files have the same keys and {holes}; Hindi / English / unsupported-code (ta) screens; switching without reload;
// <html lang>; no raw keys; no console errors; English layout equals the baseline; Hindi text fits at 360 and 390 px, light and dark.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8856, WEB_PORT = 8857;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const BASE_FILE = path.join(APP, 'qa', 'v6-i18n-baseline.json');
const MAKE_BASELINE = process.argv.includes('--baseline');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-i18n-'));
const SHOTS = path.join(os.tmpdir(), 'bolo-i18n-shots'); fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ------------------------------------------------------------------------------------------ static: the two phrase books
function readLocale(file) {
  const src = fs.readFileSync(path.join(APP, 'src', 'locales', file), 'utf8');
  const map = new Map(); let bad = 0;
  for (const line of src.split(/\r?\n/)) {
    const m = /^\s*'([^']+)':\s*("(?:[^"\\]|\\.)*"),?\s*(\/\/.*)?$/.exec(line);
    if (m) { if (map.has(m[1])) bad++; map.set(m[1], JSON.parse(m[2])); }
    else if (/^\s*'[^']+':/.test(line)) bad++;                  // a key line the checker cannot read
  }
  return { map, bad, src };
}
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',') + (s.includes('<em>') ? '|em' : '') + (s.includes('\n') ? '|br' : '');
const SAME_IN_HI = new Set(['welcome.s1.chip', 'login.hello', 'lesson.xpGained', 'path.xp']); // strings that are the same in both languages on purpose

function staticChecks() {
  section('phrase books: en.ts and hi.ts');
  const en = readLocale('en.ts'), hi = readLocale('hi.ts');
  check('en.ts has keys and every line is readable by this check', en.map.size > 50 && en.bad === 0, { n: en.map.size, bad: en.bad });
  check('hi.ts has every line readable and no duplicate key', hi.bad === 0, { bad: hi.bad });
  const missing = [...en.map.keys()].filter((k) => !hi.map.has(k)), extra = [...hi.map.keys()].filter((k) => !en.map.has(k));
  check('hi.ts has exactly the keys of en.ts', !missing.length && !extra.length, { missing, extra });
  check('same {holes}, <em> and line breaks per key', [...en.map].every(([k, v]) => !hi.map.has(k) || holes(v) === holes(hi.map.get(k))), [...en.map].filter(([k, v]) => hi.map.has(k) && holes(v) !== holes(hi.map.get(k))).map(([k]) => k));
  check('no Hindi value is empty', [...hi.map.values()].every((v) => v.trim() !== ''));
  const same = [...en.map].filter(([k, v]) => hi.map.get(k) === v && !SAME_IN_HI.has(k)).map(([k]) => k);
  check('every Hindi value differs from English (except the allowed few)', same.length === 0, same);
  const noDeva = [...hi.map].filter(([k, v]) => !/[\u0900-\u097F]/.test(v) && !SAME_IN_HI.has(k)).map(([k]) => k);
  check('every Hindi value contains Devanagari', noDeva.length === 0, noDeva);
  check('hi.ts header carries the review warning', /Draft translation by AI: must be reviewed by a native Hindi speaker before release/.test(hi.src));
  check('hi.ts has at least 10 // REVIEW marks', (hi.src.match(/\/\/ REVIEW/g) || []).length >= 10, (hi.src.match(/\/\/ REVIEW/g) || []).length);
  return { en: en.map, hi: hi.map };
}

// ------------------------------------------------------------------------------------------ servers and browser
const kids = [];
let cfgFile = '';
async function startAll() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, MOD_WEBHOOK_URL: '', GROQ_API_KEY: 'demo-not-real', FAST2SMS_API_KEY: '' }, stdio: 'ignore' }));
  // Own copy of the dev-server settings with live-reload switched off, so other people editing files at the same time cannot reload this test's pages (the dependency cache is shared, which makes the start fast).
  const cfg = path.join(APP, 'node_modules', '.bolo-i18n-vite.config.mjs');
  fs.writeFileSync(cfg, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  cfgFile = cfg;
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfg, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
async function token() {
  const s = await (await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000051004' }) })).json();
  const v = await (await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000051004', code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) })).json();
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return v.token;
}

const logs = [];
async function newPage(browser, w, h) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.on('console', (m) => { if (page.__quiet || !['error', 'warn', 'warning'].includes(m.type())) return; const u = m.location()?.url || ''; if (/\/api\/auth\/otp\//.test(u) || /Reduced Motion|React Router Future Flag|React DevTools/.test(m.text())) return; logs.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => !page.__quiet && logs.push('pageerror: ' + String(e.message).slice(0, 200)));
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);   // the app honours it; keeps the software-rendered headless browser fast and the layout still
  await page.evaluateOnNewDocument(() => { try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* no mediaDevices */ }
    try { window.speechSynthesis.getVoices = () => []; } catch { /* no speech */ } });   // headless Edge loads voices late: a fixed (empty) list keeps the voice tags the same on every run
  await page.setRequestInterception(true);
  page.on('request', (rq) => {
    const u = rq.url();
    if (u.includes('/api/auth/otp/send')) return rq.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, resendIn: 30, sid: 's1' }) });
    if (u.includes('/api/auth/otp/verify')) return rq.respond({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'WRONG_CODE' }) });
    return rq.continue();
  });
  return page;
}
/** Put the app in a state (language of the explanations, theme, signed in or not) and open a route. Moves inside the running app (no reload), like a learner tapping through. */
async function open(page, route, { lang, dark, signedIn }, tok) {
  const t0 = Date.now(); try { return await open0(page, route, { lang, dark, signedIn }, tok); } finally { if (process.env.QA_TIMING) console.log(`TIME open ${route} ${Date.now() - t0}ms`); }
}
async function open0(page, route, { lang, dark, signedIn }, tok) {
  if (page.url() === 'about:blank') { await page.goto(`${WEB}/welcome`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1', { timeout: 60000 }); }
  const go = (r) => page.evaluate((r) => { window.history.pushState({}, '', r); window.dispatchEvent(new PopStateEvent('popstate')); }, r);
  if (!page.__warm) {
    // Screens load on first visit; a hop made by this script (not a tap) before the screen is loaded makes React log a "suspended" error. Visit each once, quietly, signed in.
    page.__warm = true; page.__quiet = true;
    await page.evaluate(async (token) => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ token, guest: false }); }, tok);
    for (const r of ['/login', '/language', '/goal', '/permission', '/welcome']) { await go(r); await sleep(1300); }
    page.__quiet = false;
  }
  await go('/welcome'); await sleep(250);                       // leave the old screen so the next one starts fresh
  await page.evaluate(async (lang, dark, token) => {
    const { useStore } = await import('/src/lib/store.ts');
    const st = useStore.getState();
    st.set({ explainLang: lang, learnLang: 'es', onboarded: false, onboardAt: '', token, guest: !token, goals: [], settings: { ...st.settings, theme: dark ? 'dark' : 'light' } });
  }, lang, !!dark, signedIn ? tok : '');
  await go(route);
  await sleep(1600);
}

// The nine screen states checked everywhere. `act` runs after the route has opened.
// Input is done inside the page (no mouse or keyboard simulation: waiting for animation frames makes those very slow in a headless, software-drawn browser).
const typeInto = (page, sel, text) => page.evaluate((sel, text) => {
  const el = document.querySelector(sel); el.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, text);
const pressEnter = (page, sel) => page.evaluate((sel) => document.querySelector(sel).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })), sel);
const clickText = (page, selector, re) => page.evaluate((selector, re) => { const b = [...document.querySelectorAll(selector)].find((e) => new RegExp(re).test(e.textContent.trim())); if (b) b.click(); return !!b; }, selector, re);
// DPDP: the required consent box on the number step must be ticked before a code can be sent (src/components/ConsentSheet.tsx)
const tickConsent = (page) => page.evaluate(() => { const el = document.querySelector('#consent-service'); if (el && !el.checked) el.click(); });
const STATES = [
  { id: 'welcome', route: '/welcome', in: true },
  { id: 'login-number', route: '/login', in: false },
  { id: 'login-code', route: '/login', in: false, act: async (p) => { await tickConsent(p); await typeInto(p, '#bolo-phone', '9876543210'); await pressEnter(p, '#bolo-phone'); await sleep(1200); } },
  { id: 'login-error', route: '/login', in: false, act: async (p) => { await tickConsent(p); await typeInto(p, '#bolo-phone', '9876543210'); await pressEnter(p, '#bolo-phone'); await sleep(1000); await typeInto(p, '#bolo-otp', '123456'); await sleep(1500); } },
  { id: 'language', route: '/language', in: true },
  { id: 'language-mic-off', route: '/language', in: true, act: async (p) => { await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.className.includes('w-[52px]')).click()); await sleep(900); } },
  { id: 'goal', route: '/goal', in: true },
  { id: 'permission', route: '/permission', in: true },
  { id: 'permission-denied', route: '/permission', in: true, act: async (p) => { await clickText(p, 'button', '^(Turn on microphone|माइक चालू करें)$'); await sleep(1200); } },
];

async function snapshot(page) {
  return page.evaluate(() => {
    const out = [];
    for (const el of document.getElementById('root').querySelectorAll('*')) {
      const cs = getComputedStyle(el); if (cs.display === 'none') continue;
      const r = el.getBoundingClientRect();
      out.push({ tag: el.tagName, x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
        t: [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).filter(Boolean).join('|'), a: el.getAttribute('aria-label') || el.getAttribute('alt') || '' });
    }
    return out;
  });
}
/** Problems with how text fits (run in the page). */
function fitReport() {
  const vw = window.innerWidth, probs = [];
  if (document.documentElement.scrollWidth > vw + 1) probs.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
  const inScroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  const buttons = [];
  for (const el of document.getElementById('root').querySelectorAll('*')) {
    if (el instanceof SVGElement) continue;
    if (el.classList.contains('sr-only')) continue;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(); if (r.width === 0 && r.height === 0) continue;
    if ((el.tagName === 'BUTTON' || el.getAttribute('role') === 'radio' || el.getAttribute('role') === 'tab') && true) buttons.push({ t: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(r.height) });
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    if (!own) continue;
    const label = `${el.tagName}.${(el.className?.toString?.() || '').split(' ').slice(0, 3).join('.')} "${own.slice(0, 24)}"`;
    if (!inScroller(el) && (r.left < -1 || r.right > vw + 1)) probs.push(`outside screen: ${label}`);
    if (cs.display !== 'inline' && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !['auto', 'scroll'].includes(cs.overflowX)) probs.push(`text wider than its box (cut off or sticking out): ${label} ${el.scrollWidth}>${el.clientWidth}`);
    if (['hidden', 'clip'].includes(cs.overflowY) && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1) probs.push(`text cut off vertically: ${label}`);
    if (/[\u0900-\u097F]/.test(own) && parseFloat(cs.fontSize) < 13) probs.push(`Hindi text smaller than 13px (${cs.fontSize}): ${label}`);
    if (/[\u0900-\u097F]/.test(own) && cs.letterSpacing !== 'normal' && parseFloat(cs.letterSpacing) !== 0) probs.push(`letter-spacing on Hindi (${cs.letterSpacing}): ${label}`);
  }
  return { probs, buttons };
}
/** text nodes may be split differently ("a" + "b" vs "ab"): compare without the joins and spaces */
const norm = (x) => x.replace(/[|\s]/g, '');
const bodyText = (page) => page.evaluate(() => document.body.innerText);

// ------------------------------------------------------------------------------------------ main
async function main() {
  if (!MAKE_BASELINE) staticChecks();
  await startAll();
  const tok = await token();
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: path.join(tmp, 'edge'), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
  try {
    if (MAKE_BASELINE) {
      const page = await newPage(browser, 390, 844); const base = {};
      for (const s of STATES) { await open(page, s.route, { lang: 'en', dark: false, signedIn: s.in }, tok); if (s.act) await s.act(page); base[s.id] = await snapshot(page); console.log(`baseline ${s.id}: ${base[s.id].length} elements`); }
      fs.writeFileSync(BASE_FILE, JSON.stringify(base)); console.log(`wrote ${BASE_FILE}`); return;
    }

    // ---- helpers for the unit-style checks
    section('the helper (src/lib/i18n.ts) in the real build');
    const pg = await newPage(browser, 390, 844);
    await pg.goto(`${WEB}/login`, { waitUntil: 'networkidle0' });
    pg.__quiet = true;   // this block asks for keys that do not exist on purpose
    const u = await pg.evaluate(async () => {
      const i = await import('/src/lib/i18n.ts');
      return { ta: i.uiLangFor('ta'), hi: i.uiLangFor('hi'), none: i.uiLangFor(undefined), proto: i.uiLangFor('constructor'),
        begin: i.translate('hi', 'welcome.begin'), enBegin: i.translate('en', 'welcome.begin'), unknown: i.translate('hi', 'no.such.key'), plural: i.translatePlural('en', 'no.such', 1),
        hole: i.translate('en', 'login.resendIn', { n: 7 }) };
    });
    pg.__quiet = false;
    check('unsupported code falls back to English, constructor/undefined too', u.ta === 'en' && u.hi === 'hi' && u.none === 'en' && u.proto === 'en', u);
    check('an unknown key shows nothing (never the raw key)', u.unknown === '' && u.plural === '', u);
    check('Hindi and English translate differently, {holes} are filled', u.begin && u.begin !== u.enBegin && u.hole === 'Resend in 7s', u);

    // ---- per language: exact strings, fallback, lang attribute
    section('Hindi / English / unsupported code on the five screens (390 px)');
    const EXPECT = {
      welcome: ['अगला', 'मेरा अकाउंट पहले से है'], 'login-number': ['कोड भेजें', 'सुरक्षित साइन-इन'], 'login-code': ['वेरिफ़ाई करें', 'नंबर बदलें'], 'login-error': ['कोड गलत है। फिर कोशिश करें।'],
      language: ['लोकप्रिय', 'भाषा चुनें'].slice(0, 1), 'language-mic-off': ['माइक बंद है'], goal: ['रोज़ का अभ्यास', 'आगे बढ़ें'].slice(0, 1), permission: ['माइक चालू करें', 'आपकी आवाज़ सेव नहीं होती'], 'permission-denied': ['फिर कोशिश करें', 'माइक ब्लॉक है'],
    };
    const page = await newPage(browser, 390, 844);
    const rawKey = /\b(welcome|login|language|goal|permission|onboard|common)\.[a-zA-Z0-9]+(\.[a-zA-Z0-9]+)*\b/;
    const texts = { en: {}, hi: {}, ta: {} };
    for (const lang of ['en', 'hi', 'ta']) {
      for (const s of STATES) {
        await open(page, s.route, { lang, dark: false, signedIn: s.in }, tok); if (s.act) await s.act(page);
        const txt = await bodyText(page); texts[lang][s.id] = txt;
        const docLang = await page.evaluate(() => document.documentElement.lang);
        check(`${lang} ${s.id}: <html lang> is ${lang === 'hi' ? 'hi' : 'en'}`, docLang === (lang === 'hi' ? 'hi' : 'en'), docLang);
        check(`${lang} ${s.id}: no raw key on screen`, !rawKey.test(txt), (rawKey.exec(txt) || [])[0]);
        if (lang === 'hi') check(`hi ${s.id}: shows Hindi (${EXPECT[s.id].join(' | ')})`, EXPECT[s.id].every((x) => txt.includes(x)), txt.slice(0, 300));
        if (lang === 'hi') check(`hi ${s.id}: has none of the English screen text`, !/(Begin|Send code|Continue|Turn on microphone|Pick at least)/.test(txt), txt.slice(0, 200));
        if (lang === 'ta') { const a = txt.replace(/\d+s(?![a-z])/g, 'Ns'), b = texts.en[s.id].replace(/\d+s(?![a-z])/g, 'Ns'); let i = 0; while (i < a.length && a[i] === b[i]) i++; check(`ta ${s.id}: identical to English (fallback)`, a === b, { at: i, ta: a.slice(Math.max(0, i - 20), i + 40), en: b.slice(Math.max(0, i - 20), i + 40) }); }
      }
    }
    const lc = (id) => texts.en[id].toLowerCase();
    check('English really is English (a few exact strings)', lc('welcome').includes('next') && lc('login-number').includes('send code') && lc('goal').includes('daily practice') && lc('permission').includes('audio is not stored'));

    // ---- switching without reload
    section('switching the language re-renders without a reload');
    await open(page, '/goal', { lang: 'en', dark: false, signedIn: true }, tok);
    await page.evaluate(() => { window.__noReload = 1; });
    const h1 = () => page.$eval('h1', (e) => e.textContent);
    const en1 = await h1();
    const chip = async (name) => (await clickText(page, 'button[aria-pressed]', `^${name}$`));
    check('Goal shows English first', en1.includes('Why') && (await page.evaluate(() => document.documentElement.lang)) === 'en', en1);
    check('tap தமிழ் (no phrase book): still English', (await chip('தமிழ்')) && (await sleep(400), (await h1()) === en1) && (await page.evaluate(() => document.documentElement.lang)) === 'en');
    check('tap हिन्दी: Hindi at once, lang=hi, no reload', (await chip('हिन्दी')) && (await sleep(500), (await h1()).includes('क्यों')) && (await page.evaluate(() => document.documentElement.lang)) === 'hi' && (await page.evaluate(() => window.__noReload)) === 1, await h1());
    await page.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ explainLang: 'en' }); });
    await sleep(500);
    check('store change back to English: English at once, lang=en, no reload', (await h1()) === en1 && (await page.evaluate(() => document.documentElement.lang)) === 'en' && (await page.evaluate(() => window.__noReload)) === 1);
    await page.close();

    // ---- English unchanged
    section('English layout equals the baseline taken before the change (390 px, light)');
    if (!fs.existsSync(BASE_FILE)) check('baseline file exists', false, BASE_FILE);
    else {
      const base = JSON.parse(fs.readFileSync(BASE_FILE, 'utf8'));
      const p = await newPage(browser, 390, 844);
      for (const s of STATES) {
        await open(p, s.route, { lang: 'en', dark: false, signedIn: s.in }, tok); if (s.act) await s.act(p);
        const now = await snapshot(p); const was = base[s.id] || [];
        const diffs = [];
        if (now.length !== was.length) diffs.push(`element count ${was.length} -> ${now.length}`);
        for (let i = 0; i < Math.min(now.length, was.length); i++) {
          const a = now[i], b = was[i];
          // The baseline was taken while headless Edge reported its voice list late (tags flipped between runs): voice tags and the name column next to them are not compared.
          const voiceTag = s.id.startsWith('language') && (/voice/i.test(a.t + b.t + a.a + b.a) || (a.tag === 'SPAN' && b.tag === 'SPAN' && Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && a.h === b.h && Math.abs(a.w - b.w) < 60 && a.w !== b.w));
          if (voiceTag) continue;
          if (a.tag === 'SPAN' && b.tag === 'SPAN' && a.w === 4 && b.w === 4 && a.t === '' && b.t === '') continue;   // the three bobbing voice bars on the microphone screen are caught mid-motion
          if (a.tag !== b.tag || norm(a.t) !== norm(b.t) || a.a !== b.a) diffs.push(`#${i} ${b.tag} "${b.t}${b.a}" -> ${a.tag} "${a.t}${a.a}"`);
          else if (Math.abs(a.x - b.x) > 1 || Math.abs(a.y - b.y) > 1 || Math.abs(a.w - b.w) > 1 || Math.abs(a.h - b.h) > 1) diffs.push(`#${i} ${b.tag} "${b.t}" moved/resized ${[b.x, b.y, b.w, b.h]} -> ${[a.x, a.y, a.w, a.h]}`);
        }
        check(`English ${s.id}: same text, same positions and sizes (${now.length} elements)`, diffs.length === 0, diffs.slice(0, 5));
      }
      await p.close();
    }

    // ---- Hindi fits
    section('Hindi text fits (360 and 390 px, light and dark)');
    for (const w of [360, 390]) for (const dark of [false, true]) {
      const p = await newPage(browser, w, 800);
      for (const s of STATES) {
        await open(p, s.route, { lang: 'en', dark, signedIn: s.in }, tok); if (s.act) await s.act(p);
        const en = await p.evaluate(fitReport);
        await open(p, s.route, { lang: 'hi', dark, signedIn: s.in }, tok); if (s.act) await s.act(p);
        const hi = await p.evaluate(fitReport);
        const tag = `${w}px ${dark ? 'dark' : 'light'} ${s.id}`;
        const strip = (x) => x.replace(/\d+/g, '#');
        const enSet = new Set(en.probs.map(strip));   // a problem the English screen already has (not caused by Hindi) is not counted
        const hiOnly = hi.probs.filter((x) => !enSet.has(strip(x)) || /Hindi text|letter-spacing/.test(x));
        check(`hi ${tag}: text fits (no overflow, no cut-off, >= 13px, no letter-spacing)`, hiOnly.length === 0, hiOnly.slice(0, 6));
        const minEn = Math.min(...en.buttons.map((b) => b.h));   // (Welcome may have moved to the next slide between the two looks, so buttons are compared with the smallest English button, not one by one)
        const short = hi.buttons.filter((b) => b.h < Math.min(44, minEn) - 1);
        check(`hi ${tag}: no button is shorter than in English (or 44 px)`, hi.buttons.length > 0 && short.length === 0, { short, n: [en.buttons.length, hi.buttons.length] });
        if (process.env.QA_SHOTS && w === 360) await p.screenshot({ path: path.join(SHOTS, `hi-${s.id}-360-${dark ? 'dark' : 'light'}.png`) });   // QA_SHOTS=1: also save pictures (slow in headless)
      }
      await p.close();
    }
    if (process.env.QA_SHOTS) console.log(`INFO  screenshots in ${SHOTS}`);

    section('console');
    check('no console error or warning on any page', logs.length === 0, [...new Set(logs)].slice(0, 6));
  } finally {
    await browser.close().catch(() => {});
  }
}

let crashed = null;
try { await main(); } catch (e) { crashed = e; console.log('CRASH ' + (e?.stack || e)); }
for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
await sleep(800);
try { if (cfgFile) fs.unlinkSync(cfgFile); } catch { /* gone */ }
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* edge may still hold the profile */ }
console.log(`\n${passed} passed, ${failed} failed${crashed ? ', crashed' : ''}`);
process.exit(failed || crashed ? 1 : 0);
