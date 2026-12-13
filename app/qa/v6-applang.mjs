// Bolo v6 QA: N2, the app language on a brand-new install follows the PHONE's language, and switches with one tap (headless Edge).
//   node qa/v6-applang.mjs
// Starts its own API on port 8826 (fresh temp data) and the Vite dev server on 8827 (live reload off), stops both at the end.
// Each "phone" is a fresh browser profile started with Edge's --lang flag, and navigator.language(s) set to the same value.
// Checks: English / Hindi / unsupported (fr-FR) / Tamil phones on first start; the Welcome pill switches without a reload and
// <html lang> follows; a tapped choice survives a reload; the Goal chips stay in sync; the Profile "App language" row switches;
// a restored cloud copy (explainLang hi) on an English phone ends in Hindi (and en on a Hindi phone ends in English);
// no console errors; nothing wider than the screen at 360 px in both languages, light and dark; `npx tsc --noEmit` clean.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8826, WEB_PORT = 8827;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-applang-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ------------------------------------------------------------------------------------------ servers
const kids = [];
let cfgFile = '';
async function startAll() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, MOD_WEBHOOK_URL: '', GROQ_API_KEY: 'demo-not-real', FAST2SMS_API_KEY: '' }, stdio: 'ignore' }));
  // Own copy of the dev-server settings with live reload off, so other people editing files cannot reload this test's pages.
  cfgFile = path.join(APP, 'node_modules', '.bolo-applang-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
const json = (r) => r.json();
async function signIn(mobile) {
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return v;
}
/** Save a learner document on the server, as an older phone of this learner would have. */
async function saveDoc(token, data) {
  const cur = await fetch(`${API}/api/me/data`, { headers: { Authorization: `Bearer ${token}` } }).then(json);
  const r = await fetch(`${API}/api/me/data`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ baseRev: cur.rev, data }) });
  if (!r.ok) throw new Error('save doc failed ' + r.status);
}

// ------------------------------------------------------------------------------------------ "phones"
const logs = [];
const browsers = [];
/** A brand-new install on a phone whose language list is `langs` (first = the phone's language). */
async function phone(langs, { w = 390, h = 844, dark = false } = {}) {
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')),
    args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', `--lang=${langs[0]}`, `--accept-lang=${langs.join(',')}`] });
  browsers.push(browser);
  const page = (await browser.pages())[0] || await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
  await page.evaluateOnNewDocument((langs) => {
    // Headless Edge does not always pass --lang on to navigator: make the page see exactly this phone's languages.
    Object.defineProperty(Navigator.prototype, 'language', { get: () => langs[0], configurable: true });
    Object.defineProperty(Navigator.prototype, 'languages', { get: () => Object.freeze([...langs]), configurable: true });
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    try { window.speechSynthesis.getVoices = () => []; } catch { /* none */ }
  }, langs);
  const tag = langs[0];
  page.on('console', (m) => { if (!['error'].includes(m.type())) return; const u = m.location()?.url || ''; if (/\/api\/auth\/otp\//.test(u) || /Reduced Motion|React Router Future Flag|React DevTools/.test(m.text())) return; logs.push(`[${tag}] ${m.type()}: ${m.text().slice(0, 200)} ${u}`); });
  page.on('pageerror', (e) => logs.push(`[${tag}] pageerror: ${String(e.message).slice(0, 200)}`));
  return { browser, page };
}
const closePhone = async (b) => { try { await b.close(); } catch { /* gone */ } };

const htmlLang = (page) => page.evaluate(() => document.documentElement.lang);
const h1 = (page) => page.evaluate(() => document.querySelector('h1')?.textContent || '');
const storeLang = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state?.explainLang ?? null);
/** Click the first element matching `sel` whose text matches `re` (inside the page; quick in a headless browser). */
const clickText = (page, sel, re) => page.evaluate((sel, re) => { const b = [...document.querySelectorAll(sel)].find((e) => new RegExp(re).test(e.textContent.trim())); if (b) b.click(); return !!b; }, sel, re);
const pill = (page) => page.evaluate(() => {
  const g = document.querySelector('[role="group"][aria-label="App language"], [role="group"][aria-label="ऐप की भाषा"]');
  if (!g) return null;
  return { label: g.getAttribute('aria-label'), buttons: [...g.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), lang: b.lang, pressed: b.getAttribute('aria-pressed'), h: Math.round(r.height), w: Math.round(r.width) }; }) };
});
async function openWelcome(page) {
  await page.goto(`${WEB}/welcome`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h1', { timeout: 60000 });
  await sleep(600);
}

/** Problems with how text fits (run in the page). */
function fitReport() {
  const vw = window.innerWidth, probs = [];
  if (document.documentElement.scrollWidth > vw + 1) probs.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
  const inScroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  for (const el of document.getElementById('root').querySelectorAll('*')) {
    if (el instanceof SVGElement || el.classList.contains('sr-only')) continue;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(); if (r.width === 0 && r.height === 0) continue;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    if (!own) continue;
    const label = `${el.tagName} "${own.slice(0, 24)}"`;
    if (!inScroller(el) && (r.left < -1 || r.right > vw + 1)) probs.push(`outside screen: ${label}`);
    if (cs.display !== 'inline' && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !['auto', 'scroll'].includes(cs.overflowX) && cs.textOverflow !== 'ellipsis') probs.push(`text wider than its box: ${label} ${el.scrollWidth}>${el.clientWidth}`);
  }
  return probs;
}
/** Problems inside the brand row only (the new pill must not push the logo or "Skip" off or onto two lines). */
function brandRowReport() {
  const g = document.querySelector('[role="group"][aria-label]'); if (!g) return ['no pill'];
  const row = g.parentElement.parentElement, rr = row.getBoundingClientRect(), probs = [];
  for (const el of row.querySelectorAll('button, div')) {
    const r = el.getBoundingClientRect();
    if (r.left < rr.left - 9 || r.right > rr.right + 9) probs.push(`outside the row: ${el.tagName} "${el.textContent.trim().slice(0, 20)}"`);
    if (el.tagName === 'BUTTON' && r.height > 46) probs.push(`wraps to two lines: "${el.textContent.trim().slice(0, 20)}" ${Math.round(r.height)}px`);
  }
  if (rr.height > 50) probs.push(`brand row taller than one line: ${Math.round(rr.height)}px`);
  return probs;
}

// ------------------------------------------------------------------------------------------ main
async function main() {
  section('type check');
  const tsc = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsc', '--noEmit'], { cwd: APP, encoding: 'utf8', shell: process.platform === 'win32' });
  check('npx tsc --noEmit is clean', tsc.status === 0, (tsc.stdout + tsc.stderr).slice(0, 600));

  await startAll();

  section('first start follows the phone language');
  const cases = [
    { langs: ['en-US', 'en'], want: 'en', h1: 'Talk your way' },
    { langs: ['en-IN', 'hi-IN'], want: 'en', h1: 'Talk your way' },
    { langs: ['hi-IN', 'hi', 'en-US'], want: 'hi', h1: 'अपने अंदाज़ में' },
    { langs: ['hi'], want: 'hi', h1: 'अपने अंदाज़ में' },
    { langs: ['fr-FR', 'fr'], want: 'en', h1: 'Talk your way' },
    { langs: ['ta-IN'], want: 'ta', ui: 'en', h1: 'Talk your way' },   // Tamil explanations, no Tamil phrase book yet: English screens
  ];
  for (const c of cases) {
    const { browser, page } = await phone(c.langs);
    await openWelcome(page);
    const nav = await page.evaluate(() => [navigator.language, [...navigator.languages]]);
    const lang = await htmlLang(page), head = await h1(page);
    const ex = await page.evaluate(async () => (await import('/src/lib/store.ts')).useStore.getState().explainLang);
    check(`${c.langs.join(',')}: explain language starts as "${c.want}"`, ex === c.want, { ex, nav });
    check(`${c.langs.join(',')}: Welcome is in ${c.ui || c.want} (<html lang=${lang}>)`, lang === (c.ui || c.want) && head.includes(c.h1), { lang, head });
    const p = await pill(page);
    check(`${c.langs.join(',')}: the pill shows English and हिन्दी, the right one pressed, both 44 px tall`, !!p && p.buttons.length === 2 && p.buttons[0].t === 'English' && p.buttons[1].t === 'हिन्दी'
      && p.buttons[0].lang === 'en' && p.buttons[1].lang === 'hi' && p.buttons.every((b) => b.h >= 44) && p.buttons.find((b) => b.pressed === 'true')?.lang === (c.ui || c.want), p);
    await closePhone(browser);
  }

  section('Welcome pill: one tap, no reload; the choice is kept');
  {
    const { browser, page } = await phone(['en-US', 'en']);
    await openWelcome(page);
    await page.evaluate(() => { window.__sameDoc = 'still here'; });
    const p0 = await pill(page);
    check('pill has an accessible name ("App language")', p0?.label === 'App language', p0);
    await clickText(page, '[role="group"] button', '^हिन्दी$'); await sleep(500);
    check('tap हिन्दी: Welcome turns Hindi at once', (await h1(page)).includes('अपने अंदाज़ में'), await h1(page));
    check('tap हिन्दी: <html lang> is hi', (await htmlLang(page)) === 'hi');
    check('tap हिन्दी: no page reload', (await page.evaluate(() => window.__sameDoc)) === 'still here');
    check('tap हिन्दी: pill name is now Hindi ("ऐप की भाषा") and हिन्दी is pressed', (await pill(page))?.label === 'ऐप की भाषा' && (await pill(page)).buttons[1].pressed === 'true', await pill(page));
    check('tap हिन्दी: saved on this phone (explainLang hi)', (await storeLang(page)) === 'hi', await storeLang(page));
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1'); await sleep(600);
    check('after a reload the learner\'s choice (Hindi) beats the English phone', (await htmlLang(page)) === 'hi' && (await h1(page)).includes('अपने अंदाज़ में'), await h1(page));
    await page.evaluate(() => { window.__sameDoc = 'still here'; });
    await clickText(page, '[role="group"] button', '^English$'); await sleep(500);
    check('tap English: back to English, <html lang> en, no reload', (await htmlLang(page)) === 'en' && (await h1(page)).includes('Talk your way') && (await page.evaluate(() => window.__sameDoc)) === 'still here');
    await page.screenshot({ path: path.join(SHOTS, 'welcome-en-390.png') });

    section('Goal chips stay in sync with the app language');
    const acct = await signIn('9000051027');
    await page.evaluate(async (token, mobile) => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ token, phone: mobile, guest: false, learnLang: 'es' }); }, acct.token, acct.user.mobile);
    await page.goto(`${WEB}/goal`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1'); await sleep(900);
    check('Goal opens in English', (await htmlLang(page)) === 'en');
    await clickText(page, 'button[aria-pressed]', '^हिन्दी$'); await sleep(500);
    check('Goal chip हिन्दी: screen turns Hindi', (await htmlLang(page)) === 'hi', await htmlLang(page));
    await page.goto(`${WEB}/welcome`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1'); await sleep(600);
    check('then the Welcome pill shows हिन्दी pressed', (await pill(page))?.buttons[1].pressed === 'true', await pill(page));
    await clickText(page, '[role="group"] button', '^English$'); await sleep(300);
    await page.goto(`${WEB}/goal`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1'); await sleep(900);
    const chip = await page.evaluate(() => [...document.querySelectorAll('button[aria-pressed="true"]')].map((b) => b.textContent.trim()));
    check('and the pill\'s English shows as the Goal chip "English"', chip.includes('English') && (await htmlLang(page)) === 'en', chip);
    await closePhone(browser);
  }

  section('cloud: a restored copy wins over the phone language');
  for (const c of [{ phoneLangs: ['en-US', 'en'], doc: 'hi', mobile: '9000051028' }, { phoneLangs: ['hi-IN', 'hi'], doc: 'en', mobile: '9000051029' }]) {
    const acct = await signIn(c.mobile);
    await saveDoc(acct.token, { v: 1, onboarded: true, name: 'Asha', learnLang: c.doc === 'hi' ? 'en' : 'es', explainLang: c.doc, goals: ['career'], intensity: 10, dailyGoal: 10, companionId: 'kai' });
    const { browser, page } = await phone(c.phoneLangs);
    await openWelcome(page);
    const before = await htmlLang(page);
    // What the sign-in screen does after the code is right (Login.tsx): keep the token, then read the saved copy.
    await page.evaluate(async (token, mobile) => {
      const { useStore } = await import('/src/lib/store.ts'); const { restoreForLogin } = await import('/src/lib/cloud.ts');
      useStore.getState().set({ token, phone: mobile, guest: false }); await restoreForLogin(8000);
    }, acct.token, acct.user.mobile);
    await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
    const ex = await page.evaluate(async () => (await import('/src/lib/store.ts')).useStore.getState().explainLang);
    check(`${c.phoneLangs[0]} phone, saved copy says ${c.doc}: phone default was ${c.phoneLangs[0].slice(0, 2)} before sign-in`, before === c.phoneLangs[0].slice(0, 2), before);
    check(`${c.phoneLangs[0]} phone, saved copy says ${c.doc}: after restore explainLang is ${c.doc}`, ex === c.doc, ex);
    const row = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^(App language|ऐप की भाषा)/.test(x.textContent.trim())); return b ? b.textContent.trim() : null; });
    check(`${c.phoneLangs[0]} phone, saved copy says ${c.doc}: Profile "App language" row shows ${c.doc === 'hi' ? 'हिन्दी' : 'English'}`, !!row && row.endsWith(c.doc === 'hi' ? 'हिन्दी' : 'English'), row);
    await page.goto(`${WEB}/welcome`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1'); await sleep(600);
    check(`${c.phoneLangs[0]} phone, saved copy says ${c.doc}: the app is in ${c.doc} (<html lang>)`, (await htmlLang(page)) === c.doc, await htmlLang(page));
    // The restore must not be undone by a second start (the saved value now lives on this phone).
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1'); await sleep(600);
    check(`${c.phoneLangs[0]} phone, saved copy says ${c.doc}: still ${c.doc} after the app restarts`, (await htmlLang(page)) === c.doc);
    await closePhone(browser);
  }

  section('the app language is its own setting: kept after refresh, sign-out and sign-in; the tutor languages are not touched');
  {
    const acct = await signIn('9000051031');
    await saveDoc(acct.token, { v: 1, onboarded: true, name: 'Meena', learnLang: 'en', explainLang: 'en', goals: ['travel'], intensity: 10, dailyGoal: 10, companionId: 'kai' });
    const state = (page) => page.evaluate(async () => { const m = await import('/src/lib/store.ts'); const s = m.useStore.getState(); return { ui: s.uiLang, ex: s.explainLang, learn: s.learnLang, sent: m.tutorProfile().uiLang }; });
    const login = (page) => page.evaluate(async (token, mobile) => {
      const { useStore } = await import('/src/lib/store.ts'); const { restoreForLogin } = await import('/src/lib/cloud.ts');
      useStore.getState().set({ token, phone: mobile, guest: false }); await restoreForLogin(8000);
    }, acct.token, acct.user.mobile);
    const one = await phone(['en-US', 'en']);
    await openWelcome(one.page); await login(one.page);
    await one.page.evaluate(async () => { const { setAppLang } = await import('/src/lib/i18n.ts'); setAppLang('hi'); const { cloudPush } = await import('/src/lib/cloud.ts'); await new Promise((r) => setTimeout(r, 300)); await cloudPush(); });
    let v = await state(one.page);
    check('choosing Hindi changes the app language only', v.ui === 'hi' && v.ex === 'en' && v.learn === 'en' && v.sent === 'hi', v);
    await one.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(1500);
    check('after a refresh the app is still Hindi', (await htmlLang(one.page)) === 'hi' && (await state(one.page)).ui === 'hi', await state(one.page));
    await one.page.evaluate(async () => { (await import('/src/lib/store.ts')).useStore.getState().reset(); });
    await one.page.goto(`${WEB}/welcome`, { waitUntil: 'domcontentloaded' }); await one.page.waitForSelector('h1'); await sleep(600);
    check('after sign-out the phone stays in Hindi', (await htmlLang(one.page)) === 'hi', await state(one.page));
    await closePhone(one.browser);
    const two = await phone(['en-US', 'en']);
    await openWelcome(two.page); await login(two.page); await sleep(500);
    v = await state(two.page);
    check('signing in on another English phone brings Hindi from the account', v.ui === 'hi' && v.ex === 'en' && v.learn === 'en', v);
    await closePhone(two.browser);
  }

  section('Settings "App language" row and sheet (Phase 2: moved from Profile)');
  {
    const acct = await signIn('9000051030');
    await saveDoc(acct.token, { v: 1, onboarded: true, name: 'Ravi', learnLang: 'en', explainLang: 'en', goals: ['travel'], intensity: 10, dailyGoal: 10, companionId: 'kai' });
    const { browser, page } = await phone(['en-US', 'en'], { w: 360, h: 780 });
    await openWelcome(page);
    await page.evaluate(async (token, mobile) => {
      const { useStore } = await import('/src/lib/store.ts'); const { restoreForLogin } = await import('/src/lib/cloud.ts');
      useStore.getState().set({ token, phone: mobile, guest: false }); await restoreForLogin(8000);
    }, acct.token, acct.user.mobile);
    await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
    const opened = await clickText(page, 'button', '^App language');
    await sleep(900);
    const sheet = await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return d ? { label: d.getAttribute('aria-label'), text: d.innerText, radios: [...d.querySelectorAll('[role="radio"]')].map((r) => ({ t: r.textContent.trim(), on: r.getAttribute('aria-checked'), h: Math.round(r.getBoundingClientRect().height) })) } : null; });
    check('tap the row: a sheet opens with English and हिन्दी (English checked, 44 px+ targets)', opened && !!sheet && sheet.radios.length === 2 && sheet.radios[0].on === 'true' && sheet.radios.every((r) => r.h >= 44), sheet);
    check('the sheet says only the app changes', !!sheet && /Only the app changes/.test(sheet.text), sheet?.text);
    check('360 px, English: Profile + sheet fit', (await page.evaluate(fitReport)).length === 0, await page.evaluate(fitReport));
    await page.screenshot({ path: path.join(SHOTS, 'profile-sheet-en-360.png') });
    await clickText(page, '[role="dialog"] [role="radio"]', '^हिन्दी'); await sleep(600);
    const after = await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return { text: d?.innerText || '', on: [...(d?.querySelectorAll('[role="radio"]') || [])].map((r) => r.getAttribute('aria-checked')) }; });
    const ex = await page.evaluate(async () => (await import('/src/lib/store.ts')).useStore.getState().explainLang);
    check('tap हिन्दी in the sheet: sheet now in Hindi, हिन्दी checked, explain language untouched', ex === 'en' && /ऐप की भाषा|समझाने/.test(after.text) && after.on[1] === 'true', { ex, after });
    check('360 px, Hindi: Profile + sheet fit', (await page.evaluate(fitReport)).length === 0, await page.evaluate(fitReport));
    await page.screenshot({ path: path.join(SHOTS, 'profile-sheet-hi-360.png') });
    await clickText(page, '[role="dialog"] button', '^ठीक है$'); await sleep(800);
    const row = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^(App language|ऐप की भाषा)/.test(x.textContent.trim())); return b ? { t: b.textContent.trim(), lang: b.querySelector('[lang]')?.lang } : null; });
    check('the row now reads "ऐप की भाषा · हिन्दी" (marked lang=hi)', !!row && row.t.startsWith('ऐप की भाषा') && row.t.endsWith('हिन्दी') && row.lang === 'hi', row);
    const chips = await page.evaluate(() => [...document.querySelectorAll('[aria-label="Explanation language"] button[aria-pressed="true"], [aria-label="समझाने की भाषा"] button[aria-pressed="true"]')].map((b) => b.textContent.trim()));
    check('the "Explain in" chips keep the explain language (only English pressed)', chips.length === 1 && chips[0] === 'English', chips);
    // the change is saved to the account (synced field)
    let saved = null;
    for (let i = 0; i < 30 && saved !== 'hi'; i++) { await page.evaluate(async () => { const { cloudPush } = await import('/src/lib/cloud.ts'); await cloudPush(); }); saved = (await fetch(`${API}/api/me/data`, { headers: { Authorization: `Bearer ${acct.token}` } }).then(json)).data?.uiLang; if (saved !== 'hi') await sleep(500); }
    check('the switch is saved to the account copy (uiLang hi on the server)', saved === 'hi', saved);
    await closePhone(browser);
  }

  section('fit at 360 px: Welcome in both languages, light and dark, every slide');
  for (const dark of [false, true]) for (const lang of ['en-US', 'hi-IN']) {
    const { browser, page } = await phone([lang], { w: 360, h: 740, dark });
    await openWelcome(page);
    await page.evaluate(async (dark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.setSettings({ theme: dark ? 'dark' : 'light' }); }, dark);
    await sleep(400);
    const name = `${lang.slice(0, 2)} ${dark ? 'dark' : 'light'}`;
    for (let k = 0; k < 3; k++) {
      await page.evaluate((k) => document.querySelectorAll('[role="tab"]')[k]?.click(), k); await sleep(700);
      const probs = [...await page.evaluate(fitReport), ...await page.evaluate(brandRowReport)];
      check(`360 px ${name}, slide ${k + 1}: nothing cut off or off screen (brand row: back, logo, pill, Skip on one line)`, probs.length === 0, probs);
    }
    await page.screenshot({ path: path.join(SHOTS, `welcome-${lang.slice(0, 2)}-${dark ? 'dark' : 'light'}-360.png`) });
    await closePhone(browser);
  }

  section('console');
  check('no console errors or page errors in any run', logs.length === 0, logs);
  console.log(`\nScreenshots: ${SHOTS}`);
}

try { await main(); }
catch (e) { failed++; console.log('FAIL  the test itself crashed -> ' + (e?.stack || e)); }
finally {
  for (const b of browsers) await closePhone(b);
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* fine */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}
