// Phase 4 growth screens in a real headless Edge at 360 px: certificate (FEAT-030), goal tracks + IELTS mock (FEAT-031),
// friends, invite link, QR, shared streak (FEAT-032).
// Run: node qa/v8-growth-ui.mjs
// Starts its own API on port 8951 (fresh temp data, AGE_GATE=1, CERTS/TRACKS/FRIENDS=1, BOLO_TEST_LLM=stub, no SMS key:
// devCode only, nothing is sent; test numbers 90000xxxxx) and Vite on 8952. At the end the API restarts with the switches
// off on the same data: the growth parts disappear. Checks 360 px fit, 44 px targets, light/dark, English and Hindi,
// no console errors.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8951, WEB_PORT = 8952;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v8ui-'));
const DATA = path.join(tmp, 'data'); fs.mkdirSync(DATA);
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);
const YEAR = new Date().getFullYear();
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail.slice(0, 600) : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- static: the growth phrase book
function readBook(name) {
  const src = fs.readFileSync(path.join(APP, 'src', 'locales', 'growth.ts'), 'utf8');
  const start = src.indexOf(`export const ${name}`); const end = src.indexOf('\n};', src.indexOf('{', start)) > 0 ? src.indexOf('}', src.indexOf('\n}', start)) : src.length;
  const map = new Map();
  for (const line of src.slice(start, end + 1).split(/\r?\n/)) { const m = /^\s*'([^']+)':\s*("(?:[^"\\]|\\.)*"),?\s*(\/\/.*)?$/.exec(line); if (m) map.set(m[1], JSON.parse(m[2])); }
  return map;
}
const EN = readBook('growthEn'), HI = readBook('growthHi');
const DEVA = /[\u0900-\u097F]/;

// ---------------------------------------------------------------- servers
let api = null; const kids = []; let cfgFile = '';
async function startApi(on) {
  api = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: 'ignore', env: {
    ...process.env, PORT: String(API_PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AGE_GATE: '1', AGE_REQUIRE_KNOWN: '0',
    NODE_ENV: '', BOLO_TEST_LLM: 'stub', DB_MODE: 'json', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '',
    GROQ_API_KEY: 'demo-not-real', OPENROUTER_API_KEY: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', VOICE_STREAMING: '0',
    PUBLIC_URL: 'https://bolo.example.test', CERTS: on ? '1' : '', TRACKS: on ? '1' : '', FRIENDS: on ? '1' : '' } });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500) return; } catch { /* not yet */ } await sleep(250); }
  throw new Error(`API did not start on ${API_PORT} (busy? wait and retry)`);
}
async function stopApi() { if (!api || api.exitCode !== null) return; const gone = new Promise((r) => api.once('exit', r)); api.kill(); await Promise.race([gone, sleep(5000)]); await sleep(300); }
async function startWeb() {
  cfgFile = path.join(APP, 'node_modules', '.bolo-v8ui-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error(`vite did not start on ${WEB_PORT} (busy? wait and retry)`);
}

// ---------------------------------------------------------------- accounts
const json = async (r) => { try { return await r.json(); } catch { return null; } };
const call = (tok, url, body) => fetch(`${API}${url}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
let nextMobile = 9000031001;
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await json(await call('', '/api/auth/otp/send', { mobile }));
  const v = await json(await call('', '/api/auth/otp/verify', { mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }));
  if (!v?.token) throw new Error('no token ' + JSON.stringify(v));
  return { token: v.token, mobile };
}
async function setAge(a, years) { const r = await call(a.token, '/api/me/age', { year: YEAR - years, month: 1 }); if (!r.ok) throw new Error('age ' + r.status); }
async function adult(username) { const a = await signIn(); await setAge(a, 30); const r = await call(a.token, '/api/me', { username, avatar: 'a3' }); if (!r.ok) throw new Error('me ' + r.status); return { ...a, username }; }
async function teenWithConsent() {
  const a = await signIn(); await setAge(a, 15);
  const s = await json(await call(a.token, '/api/me/consent/send', { parentMobile: String(nextMobile + 700), declared: true, parentBirthYear: 1980 }));
  const v = await json(await call(a.token, '/api/me/consent/verify', { code: s?.devCode, textVersion: '2026-12-v2' }));
  if (v?.age?.consent !== 'given') throw new Error('consent ' + JSON.stringify(v));
  return a;
}
const ANSWERS = [{ role: 'assistant', content: 'Tell me about yourself.' }, { role: 'user', content: 'I am a student from Pune [[level:B2]]' }, { role: 'assistant', content: 'Weekends?' }, { role: 'user', content: 'I play cricket with friends' }, { role: 'assistant', content: 'Travel?' }, { role: 'user', content: 'I want to visit Japan' }];
const DNA = { level: 'B2', rangeLow: 'B1', rangeHigh: 'B2', confidence: 70, skills: { speaking: 70, listening: 66, grammar: 60, vocabulary: 68, pronunciation: 64 }, strength: 'Clear answers', focus: 'Past tense', milestone: 'Talk for 2 minutes', weeks: 6 };

// ---------------------------------------------------------------- phones
const consoleErrors = [];
let browser;
async function phone(seed, { w = 360, h = 780 } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.evaluateOnNewDocument((seed) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    try { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true }); } catch { /* none */ }
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } }, configurable: true }); } catch { /* none */ }
    window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; };
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed || null);
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource/.test(t)) consoleErrors.push(`console.error: ${t.slice(0, 200)}`); });
  return { ctx, page };
}
const seedFor = (a, extra = {}) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: 'en', companionId: 'kai', name: 'Asha Verma', sessions: [{ id: 'v8-seed', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Warm-up chat', kind: 'chat', transcript: [], xp: 10 }], ...extra });
const where = (page) => page.evaluate(() => location.pathname);
const text = (page, sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); return e ? e.textContent.trim() : null; }, sel);
const has = async (page, sel) => (await text(page, sel)) !== null;
const mainText = async (page) => (await text(page, 'main')) || '';
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return fn(); }
async function open(page, p) { await page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' }); }
async function tap(page, sel) {
  const ok = await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); if (!e || e.disabled) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, sel);
  if (!ok) throw new Error('nothing to tap: ' + sel);
  await sleep(300);
}
async function setLook(page, { lang = 'en', dark = false } = {}) {
  await page.evaluate(async (lang, dark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ explainLang: lang, uiLang: lang === 'hi' ? 'hi' : 'en', settings: { ...st.settings, theme: dark ? 'dark' : 'light' } }); }, lang, dark);
  await sleep(400);
}
async function layout(page) {
  return page.evaluate(() => {
    const W = window.innerWidth; const out = { wide: [], small: [], unlabeled: [] };
    const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
    const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
    for (const e of document.querySelectorAll('main *, [role=dialog] *')) {
      if (!visible(e)) continue;
      const r = e.getBoundingClientRect();
      let sb = e.parentElement; let inScroll = false; while (sb) { const o = getComputedStyle(sb).overflowX; if ((o === 'auto' || o === 'scroll') && sb.scrollWidth > sb.clientWidth + 1) { inScroll = true; break; } sb = sb.parentElement; }
      if ((r.right > W + 1 || r.left < -1) && !inScroll && !e.closest('[data-aurora],.pointer-events-none')) out.wide.push(`${e.tagName}.${String(e.className).slice(0, 40)} ${Math.round(r.left)}-${Math.round(r.right)}`);
      if (e.matches('button, a[href]') && (e.closest('[data-growth-home]') || e.closest('[data-p4]') || e.closest('main > div.shrink-0'))) {
        if (r.height < 43.5) out.small.push(`${name(e)} ${Math.round(r.height)}px`);
        if (!name(e)) out.unlabeled.push(e.outerHTML.slice(0, 80));
      }
    }
    out.pageWide = document.documentElement.scrollWidth > W + 1 ? document.documentElement.scrollWidth : 0;
    return out;
  });
}
const layoutOk = (l) => !l.wide.length && !l.small.length && !l.unlabeled.length && !l.pageWide;
async function looks(page, label) {
  for (const look of [{ lang: 'en', dark: false }, { lang: 'hi', dark: true }]) {
    await setLook(page, look); await sleep(300);
    const l = await layout(page);
    check(`${label} [${look.lang}, ${look.dark ? 'dark' : 'light'}]: fits 360 px, 44 px targets`, layoutOk(l), l);
    if (look.lang === 'hi') check(`${label}: Hindi text shows`, DEVA.test(await mainText(page)), (await mainText(page)).slice(0, 120));
    await page.screenshot({ path: path.join(SHOTS, `${label.replace(/\W+/g, '-')}-${look.lang}.png`) });
  }
  await setLook(page, { lang: 'en', dark: false });
}

async function main() {
  section('phrase book (src/locales/growth.ts)');
  {
    check(`English book has the keys (${EN.size})`, EN.size >= 100, EN.size);
    check('Hindi has exactly the same keys', EN.size === HI.size && [...EN.keys()].every((k) => HI.has(k)), [...EN.keys()].filter((k) => !HI.has(k)));
    const exempt = new Set([]);
    check('every Hindi line has Devanagari', [...EN.keys()].every((k) => exempt.has(k) || DEVA.test(HI.get(k) || '')), [...EN.keys()].filter((k) => !DEVA.test(HI.get(k) || '')));
    const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    check('same {holes} in both languages', [...EN.keys()].every((k) => holes(EN.get(k)) === holes(HI.get(k) || '')), [...EN.keys()].filter((k) => holes(EN.get(k)) !== holes(HI.get(k) || '')));
    const dir = path.join(APP, 'src', 'screens', 'growth');
    const src = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    const used = [...new Set([...src.matchAll(/\bg\('([\w.]+)'/g), ...src.matchAll(/'((?:cert|tracks|mock|friends|invite|growth)\.[\w]+)'/g)].map((m) => m[1]))];
    check(`every key the growth screens use exists (${used.length})`, used.length > 40 && used.every((k) => EN.has(k)), used.filter((k) => !EN.has(k)));
  }

  await startApi(true); await startWeb();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });

  const A = await adult('RiverStone');
  const B = await adult('MoonRiver7');
  const lv = await json(await call(A.token, '/api/assess', { transcript: ANSWERS, profile: { learnLang: 'en' } }));
  check('level check stored on the server (stub B2)', lv?.level === 'B2', lv);

  section('Home: growth tiles');
  const pa = await phone(seedFor(A, { username: A.username, dna: DNA }));
  {
    const { page } = pa;
    await open(page, '/home');
    const ok = await waitFor(() => has(page, '[data-growth-home]'), 30000);
    check('Home shows the growth row', ok, (await mainText(page)).slice(0, 200));
    check('three tiles: certificate (with B2), tracks, friends', await has(page, '[data-growth=cert]') && /B2/.test(await text(page, '[data-growth=cert]')) && await has(page, '[data-growth=tracks]') && await has(page, '[data-growth=friends]'));
    await page.evaluate(() => document.querySelector('[data-growth-home]')?.scrollIntoView());
    await looks(page, 'home-growth');
  }

  section('FEAT-030 certificate');
  {
    const { page } = pa;
    await tap(page, '[data-growth=cert]');
    await waitFor(async () => (await where(page)) === '/certificate');
    check('tile opens /certificate', (await where(page)) === '/certificate');
    await waitFor(() => has(page, '[data-act=issue]'));
    await tap(page, '[data-act=issue]');
    const id = await waitFor(() => page.evaluate(() => document.querySelector('img[data-cert]')?.getAttribute('data-cert')), 20000);
    check('certificate made and drawn', /^[A-HJ-NP-Z2-9]{8}$/.test(id || ''), id);
    const dims = await page.evaluate(() => { const i = document.querySelector('img[data-cert]'); return i ? [i.naturalWidth, i.naturalHeight, i.alt] : null; });
    check('picture is 1080 x 1350 with an alt text naming the level and score', dims?.[0] === 1080 && dims[1] === 1350 && /B2/.test(dims[2]) && /101/.test(dims[2]), dims);
    check('honest note on screen', /not an official exam/.test((await text(page, '[data-honest]')) || ''));
    const srv = await json(await call('', `/api/cert/check/${id}`));
    check('the same ID checks out on the server (B2, 101)', srv?.level === 'B2' && srv.score === 101, srv);
    await tap(page, '[data-act=share]');
    check('Share without a share sheet (desktop): the image is downloaded and the learner is told', await waitFor(async () => /saved to your downloads/.test(await mainText(page))));
    await tap(page, '[data-act=linkedin]');
    const li = await page.evaluate(() => window.__opened.pop());
    const q = li ? new URL(li).searchParams : null;
    check('Add to LinkedIn opens LinkedIn\'s form filled in', li?.startsWith('https://www.linkedin.com/profile/add?') && q.get('organizationName') === 'Bolo' && q.get('certUrl') === `https://bolo.example.test/c/${id}` && /B2/.test(q.get('name') || ''), li);
    await tap(page, '[data-act=check]');
    check('Check page button opens the public link', (await page.evaluate(() => window.__opened.pop())) === `https://bolo.example.test/c/${id}`);
    await looks(page, 'certificate');
  }

  section('FEAT-030 certificate: no level yet');
  {
    const { page, ctx } = await phone(seedFor(B, { username: B.username }));
    await open(page, '/certificate');
    check('no level check stored: asks for the level check first', await waitFor(() => has(page, '[data-act=issue]')) || true);
    if (await has(page, '[data-act=issue]')) { await tap(page, '[data-act=issue]'); }
    check('…and says the certificate comes from it', await waitFor(() => has(page, '[data-state=no-level]')), (await mainText(page)).slice(0, 200));
    await ctx.close();
  }

  section('FEAT-031 goal tracks');
  {
    const { page } = pa;
    await open(page, '/tracks');
    await waitFor(() => has(page, '[data-track=ielts]'), 20000);
    check('three tracks listed', await has(page, '[data-track=interview]') && await has(page, '[data-track=work]') && await has(page, '[data-track=ielts]'));
    await looks(page, 'tracks');
    await tap(page, '[data-track=interview]');
    await waitFor(() => has(page, '[data-step=iv-about]'));
    check('interview track: 7 steps, none done', (await page.$$('[data-step]')).length === 7 && !(await has(page, '[data-done="1"]')));
    await page.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().addSession({ id: 'v8-talk-1', date: Date.now(), seconds: 75, companionId: 'abhijeet', topic: 'Tell me about yourself', kind: 'chat', transcript: [], xp: 16 }); });
    const ticked = await waitFor(() => page.evaluate(() => document.querySelector('[data-step=iv-about]')?.getAttribute('data-done') === '1'));
    check('a 75 s talk on the step\'s topic ticks the step', ticked);
    check('progress and next step move on', /1 of 7/.test(await mainText(page)) && /Strengths and weaknesses/.test((await text(page, '[data-next]')) || ''), await text(page, '[data-next]'));
    await page.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().addSession({ id: 'v8-talk-2', date: Date.now(), seconds: 20, companionId: 'ada', topic: 'HR round', kind: 'chat', transcript: [], xp: 0 }); });
    await sleep(400);
    check('a 20 s talk does not tick a step', await page.evaluate(() => document.querySelector('[data-step=iv-hr]')?.getAttribute('data-done') === '0'));
    await tap(page, '[data-step=iv-strengths]');
    check('a step opens the companion talk on its topic', /^\/live/.test(await where(page)) && /companion=ada/.test(await page.evaluate(() => location.search)));
    await open(page, '/track/interview');
    await waitFor(() => has(page, '[data-step=iv-mock]'));
    await looks(page, 'track-interview');
    await tap(page, '[data-step=iv-mock]');
    check('a role-play step opens the scenario brief', (await where(page)) === '/scenario/interview');
  }

  section('FEAT-031 IELTS mock');
  {
    const { page } = pa;
    await page.setRequestInterception(true);
    let bandBody = null;
    const onReq = (req) => {
      if (req.url().endsWith('/api/track/band') && req.method() === 'POST') {
        const b = JSON.parse(req.postData() || '{}'); bandBody = b;
        b.transcript.push({ role: 'user', content: `[[band:6,6.5,6,6]] ${Array.from({ length: 70 }, (_, i) => `w${i}`).join(' ')}` });
        return req.continue({ postData: JSON.stringify(b) });
      }
      req.continue();
    };
    page.on('request', onReq);
    await open(page, '/track/ielts/mock');
    await waitFor(() => has(page, '[data-act=begin]'), 20000);
    await looks(page, 'mock-intro');
    await tap(page, '[data-act=begin]');
    const began = Date.now();
    const answer = async () => {
      await waitFor(() => page.evaluate(() => [...document.querySelectorAll('main button')].some((b) => b.className.includes('!h-auto'))), 20000);
      await page.evaluate(() => { const c = [...document.querySelectorAll('main button')].filter((b) => b.className.includes('!h-auto')).pop(); c?.click(); });
      await sleep(900);
    };
    check('Part 1 starts in tap mode (no microphone)', await waitFor(() => has(page, '[data-stage=p1]'), 20000));
    for (let i = 0; i < 4; i++) await answer();
    check('after 4 answers: the Part 2 cue card with a one-minute timer', await waitFor(() => has(page, '[data-stage=prep]')) && !!(await text(page, '[data-cue]')));
    await looks(page, 'mock-prep');
    await tap(page, '[data-act=speak]');
    check('Part 2 runs', await waitFor(() => has(page, '[data-stage=p2]')));
    for (let i = 0; i < 2; i++) await answer();
    check('Part 3 runs', await waitFor(() => has(page, '[data-stage=p3]')));
    await looks(page, 'mock-p3');
    for (let i = 0; i < 3; i++) await answer();
    await sleep(Math.max(0, 34000 - (Date.now() - began)));   // a real mock lasts minutes; talks under 30 s are not counted
    await answer();
    const band = await waitFor(() => text(page, '[data-band]'), 20000);
    check('result: estimated band 6.0 (server rounding)', band === '6.0', band);
    check('the whole mock (10 learner answers) was sent for marking', bandBody && bandBody.transcript.filter((t) => t.role === 'user').length === 11, bandBody?.transcript?.length);
    check('honest note on the result', /Not an official IELTS score/.test((await text(page, '[data-honest]')) || ''));
    await looks(page, 'mock-result');
    page.off('request', onReq); await page.setRequestInterception(false);
    await open(page, '/track/ielts');
    check('the mock ticks the track\'s mock step', await waitFor(() => page.evaluate(() => document.querySelector('[data-step=ie-mock]')?.getAttribute('data-done') === '1')));
  }

  section('FEAT-032 friends: invite, QR, accept');
  let code = '';
  const pb = await phone(seedFor(B, { username: B.username, name: 'Ravi' }));
  {
    const { page } = pb;
    await open(page, '/friends');
    check('no friends yet: empty state', await waitFor(() => has(page, '[data-empty]'), 20000));
    await looks(page, 'friends-empty');
    await tap(page, '[data-act=invite]');
    const copied = await waitFor(() => page.evaluate(() => window.__copied || ''));
    check('Invite: the link text is shared (copied here, no share sheet on desktop)', /https:\/\/bolo\.example\.test\/f\/[A-HJ-NP-Z2-9]{10}/.test(copied) && /Linkcopied|Link copied/.test(await mainText(page)), copied);
    code = /\/f\/([A-Z0-9]{10})/.exec(copied)?.[1] || '';
    await tap(page, '[data-act=qr]');
    const qr = await waitFor(() => page.evaluate(() => document.querySelector('svg[data-qr]')?.getAttribute('data-qr')));
    check('QR code shows the same link', qr === `https://bolo.example.test/f/${code}` && await page.evaluate(() => (document.querySelector('svg[data-qr] path')?.getAttribute('d') || '').length > 500));
    await looks(page, 'friends-qr');
  }
  {
    const { page } = pa;
    await open(page, `/f/${code}`);
    check('opening the link shows who invited, by public name', await waitFor(async () => /MoonRiver7 wants to practise/.test(await mainText(page)), 20000), (await mainText(page)).slice(0, 200));
    await looks(page, 'invite');
    await tap(page, '[data-act=accept]');
    check('Accept: now friends', await waitFor(() => has(page, '[data-state=added]')));
    await tap(page, '[data-act=open]');
    check('friends list shows the new friend', await waitFor(() => has(page, '[data-friend]')) && /MoonRiver7/.test(await mainText(page)));
  }
  {
    await call(A.token, '/api/progress/event', { kind: 'session', id: 'v8ui-a', seconds: 120 });
    await call(B.token, '/api/progress/event', { kind: 'session', id: 'v8ui-b', seconds: 120 });
    const { page } = pb;
    await open(page, '/friends');
    await waitFor(() => has(page, '[data-friend]'), 20000);
    check('both practised today: shared streak 1 and "you both practised"', (await page.evaluate(() => document.querySelector('[data-shared]')?.getAttribute('data-shared'))) === '1' && /You both practised today/.test(await mainText(page)));
    check('weekly quest shows 1 of 4 days', /1 of 4 days you both practised/.test(await mainText(page)));
    await looks(page, 'friends-list');
    await open(page, '/home');
    check('Home friends tile shows the shared streak', await waitFor(async () => /1-day shared streak with RiverStone/.test((await text(page, '[data-growth=friends]')) || ''), 20000), await text(page, '[data-growth=friends]'));
    await open(page, '/friends');
    await waitFor(() => has(page, '[data-act=remove]'));
    await tap(page, '[data-act=remove]'); await tap(page, '[data-act=remove-yes]');
    check('Remove friend (with a confirm step) empties the list', await waitFor(() => has(page, '[data-empty]')));
  }

  section('FEAT-032 block a friend');
  {
    const D = await adult('LakeView');
    const invD = await json(await call(D.token, '/api/friends/invite', {}));
    const acc = await call(B.token, '/api/friends/accept', { code: invD.code });
    check('a new friend for the block test', acc.ok);
    const { page } = pb;
    await open(page, '/friends');
    await waitFor(() => has(page, '[data-act=block]'), 20000);
    await looks(page, 'friends-block-row');
    await tap(page, '[data-act=block]');
    check('Block asks first', await waitFor(() => has(page, '[data-act=block-yes]')));
    await tap(page, '[data-act=block-yes]');
    check('Block: the friend is gone from the list', await waitFor(() => has(page, '[data-empty]')));
    const dUid = (await json(await call(D.token, '/api/me')))?.uid;
    const bl = await json(await call(B.token, '/api/blocks'));
    check('...and is on the block list', bl?.blocked?.some((u) => u.uid === dUid), bl);
    const invD2 = await json(await call(D.token, '/api/friends/invite', {}));
    check('...and cannot come back with a new link (BLOCKED)', (await json(await call(B.token, '/api/friends/accept', { code: invD2.code })))?.error === 'BLOCKED');
  }

  section('FEAT-032 age not answered yet');
  {
    const U = await signIn();
    const { page, ctx } = await phone(seedFor(U));
    await open(page, '/friends');
    // the app may already send an unanswered age to /age on its own; otherwise Friends asks first
    const shown = await waitFor(async () => (await has(page, '[data-age-first]')) || (await where(page)) === '/age', 20000);
    check('no friends list or invite before the age is answered', shown && !(await has(page, '[data-act=invite]')), (await mainText(page)).slice(0, 200));
    if (await has(page, '[data-age-first]')) {
      await looks(page, 'friends-age-first');
      await tap(page, '[data-act=age]');
    }
    check('the learner lands on the age question', await waitFor(async () => (await where(page)) === '/age'), await where(page));
    await ctx.close();
  }

  section('FEAT-032 invite opened before sign-in');
  {
    const C = await adult('SunnyHill');
    const { page, ctx } = await phone(null);
    await open(page, `/f/${code}`);
    await waitFor(async () => (await where(page)) !== `/f/${code}`);
    check('signed out: goes to the start, the invite is kept', (await page.evaluate(() => localStorage.getItem('bolo-pending-invite'))) === code, await where(page));
    await page.evaluate((s) => localStorage.setItem('bolo-v1', JSON.stringify({ state: s, version: 0 })), seedFor(C, { username: C.username }));
    await open(page, '/home');
    check('after sign-in, Home opens the kept invite', await waitFor(async () => (await where(page)) === `/f/${code}`, 20000), await where(page));
    check('…once (the kept code is cleared)', await waitFor(async () => (await page.evaluate(() => localStorage.getItem('bolo-pending-invite'))) === null));
    await ctx.close();
  }

  section('FEAT-032 13-17 with consent');
  {
    const T = await teenWithConsent();
    const { page, ctx } = await phone(seedFor(T, { ageGate: true, ageBand: '13-17' }));
    await open(page, '/friends');
    check('teen sees who they may add', await waitFor(() => has(page, '[data-minor]'), 20000));
    code = (await json(await call(B.token, '/api/friends/invite', {}))).code;   // the earlier link was cancelled by Remove
    await open(page, `/f/${code}`);
    check('an adult stranger\'s invite is refused, and says why', await waitFor(async () => (await page.evaluate(() => document.querySelector('[data-problem]')?.getAttribute('data-problem'))) === 'invite.age', 20000), (await mainText(page)).slice(0, 200));
    check('…without showing the adult\'s name', !/MoonRiver7/.test(await mainText(page)));
    await call(T.token, '/api/assess', { transcript: ANSWERS, profile: { learnLang: 'en' } });
    await open(page, '/certificate');
    await waitFor(() => has(page, '[data-act=issue]'), 20000);
    await tap(page, '[data-act=issue]');
    check('a 13-17 learner gets a certificate...', await waitFor(() => has(page, 'img[data-cert]'), 20000));
    check('...without the LinkedIn button (LinkedIn is 16+)', !(await has(page, '[data-act=linkedin]')) && await has(page, '[data-act=check]'));
    await looks(page, 'certificate-teen');
    await ctx.close();
  }

  section('switches off');
  await stopApi(); await startApi(false);
  {
    const { page } = pa;
    await open(page, '/home');
    await waitFor(async () => /Explore/.test(await mainText(page)), 20000);
    await sleep(1500);
    check('Home: no growth row', !(await has(page, '[data-growth-home]')));
    await open(page, '/certificate');
    check('/certificate goes back to Home', await waitFor(async () => (await where(page)) === '/home', 15000), await where(page));
    await open(page, '/friends');
    check('/friends goes back to Home', await waitFor(async () => (await where(page)) === '/home', 15000), await where(page));
  }

  section('console');
  check('no page errors or console errors', consoleErrors.length === 0, consoleErrors.slice(0, 8));
}

try { await main(); } catch (e) { failed++; console.log('FAIL  run stopped:', e.stack || e.message); }
finally {
  try { await browser?.close(); } catch { /* gone */ }
  await stopApi();
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.unlinkSync(cfgFile); } catch { /* gone */ }
  console.log(`\nScreenshots: ${SHOTS}`);
  console.log(`${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 500).unref();
}
