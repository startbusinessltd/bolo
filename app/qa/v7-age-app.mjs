// FEAT-007 M4: the app's age-gate data layer and routing, in headless Edge.
// Run: node qa/v7-age-app.mjs
// Starts its own API on port 8878 (fresh temp data, AGE_GATE=0, so /api/me has no `age`) and the Vite dev server on 8879
// (live reload off), and stops both at the end. The age answers are faked in the browser (request interception), so this
// checks only the app side: with no `age` the app behaves as before; with `age` it routes to /age or /consent.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8878, WEB_PORT = 8879;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v7ageapp-'));

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

const kids = [];
let cfgFile = '';
async function startAll() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, AGE_GATE: '0', MOD_WEBHOOK_URL: '', GROQ_API_KEY: 'demo-not-real', FAST2SMS_API_KEY: '' }, stdio: 'ignore' }));
  cfgFile = path.join(APP, 'node_modules', '.bolo-v7ageapp-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
const json = (r) => r.json();
let nextMobile = 9876500001;
async function signIn() {
  const mobile = String(nextMobile++);
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  if (!v.token) throw new Error('no token: ' + JSON.stringify(v));
  return { token: v.token, mobile };
}

// ---------------------------------------------------------------- phone with faked answers
const logs = [];
let browser;
/**
 * A fresh page. `fake(url, method)` may return { status, body, delay } to answer a request instead of the server.
 * `seed` = the bolo-v1 store written before the app starts (a signed-in, set-up learner).
 */
async function phone(fake, seed) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const u = new URL(req.url());
    const f = u.pathname.startsWith('/api/') ? fake(u.pathname + u.search, req.method()) : null;
    if (!f) { req.continue().catch(() => {}); return; }
    if (f.delay) await sleep(f.delay);
    req.respond({ status: f.status || 200, contentType: 'application/json', body: JSON.stringify(f.body ?? {}) }).catch(() => {});
  });
  await page.evaluateOnNewDocument((seed) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed || null);
  page.on('pageerror', (e) => logs.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  return { ctx, page };
}
const ME = (token) => ({ uid: 'u-test', username: 'tester', gender: 'female', adult: true, avatar: 'a1', level: '', learnLang: 'en', interests: [], privacy: { showLevel: true, allowCalls: true, onLeaderboard: false }, callReady: true, suspendedUntil: 0 });
const seedFor = (token, mobile, extra = {}) => ({ token, phone: mobile, guest: false, onboarded: true, name: 'Tester', username: 'tester', gender: 'female', adult: true, xpImported: true, ...extra });
const where = (page) => page.evaluate(() => location.pathname);
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state || {});
const hasNav = (page) => page.evaluate(() => !!document.querySelector('nav'));
const placeholder = (page) => page.evaluate(() => document.querySelector('[data-screen]')?.getAttribute('data-screen') || '');
async function settle(page, want, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if ((await where(page)) === want) { await sleep(400); return await where(page); } await sleep(150); }
  return where(page);
}
async function open(page, p) { await page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' }); }

async function main() {
  await startAll();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'edge-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });

  section('no age field (old server / switch off): as before');
  {
    const a = await signIn();
    const { ctx, page } = await phone(() => null, seedFor(a.token, a.mobile));
    await open(page, '/home');
    await sleep(2500);
    check('lands on /home', (await where(page)) === '/home', await where(page));
    check('bottom nav shows on /home', await hasNav(page));
    const s = await store(page);
    check('store age fields stay at defaults', s.ageGate === false && s.ageBand === '' && s.ageNeeded === false && s.consentNeeded === false, s);
    await open(page, '/age'); const w1 = await settle(page, '/home');
    check('/age with the gate off moves on to /home', w1 === '/home', w1);
    await open(page, '/consent'); const w2 = await settle(page, '/home');
    check('/consent with the gate off moves on to /home', w2 === '/home', w2);
    await open(page, '/community'); await sleep(1500);
    check('/community opens as before', (await where(page)) === '/community', await where(page));
    // callReady with the gate off = the old adult tick
    const cr = await page.evaluate(async () => { const m = await import('/src/lib/store.ts'); return [m.callReady({ username: 'x', adult: true, gender: 'male' }), m.callReady({ username: 'x', adult: false, gender: 'male' })]; });
    check('callReady uses the adult tick when the gate is off', cr[0] === true && cr[1] === false, cr);
    await ctx.close();
  }

  section('age needed -> /age');
  {
    const a = await signIn();
    const fake = (u, m) => (u === '/api/me' && m === 'GET' ? { body: { ...ME(), age: { needed: true, band: '', consent: 'not_needed' } } } : null);
    const { ctx, page } = await phone(fake, seedFor(a.token, a.mobile));
    await open(page, '/home');
    const w = await settle(page, '/age');
    check('routes to /age', w === '/age', w);
    check('/age shows the age screen', (await placeholder(page)) === 'age', await placeholder(page));
    check('no bottom nav on /age', !(await hasNav(page)));
    const s = await store(page);
    check('store: ageGate on, ageNeeded', s.ageGate === true && s.ageNeeded === true && s.consentNeeded === false, s);
    await open(page, '/tutor'); const w2 = await settle(page, '/age');
    check('a tab screen sends back to /age', w2 === '/age', w2);
    await open(page, '/identity'); const w3 = await settle(page, '/age');
    check('an Authed screen (/identity) sends back to /age', w3 === '/age', w3);
    await open(page, '/consent'); const w4 = await settle(page, '/age');
    check('/consent sends to /age while age is needed', w4 === '/age', w4);
    // the cloud document never carries the age fields
    const doc = await page.evaluate(async () => { const c = await import('/src/lib/cloud.ts'); return Object.keys(c.snapshotFromStore()); });
    check('cloud document has no age fields', !doc.some((k) => /^age|consent/i.test(k)), doc);
    // sign-out clears them
    const after = await page.evaluate(async () => { const sy = await import('/src/lib/sync.ts'); sy.clearAccount(); const st = (await import('/src/lib/store.ts')).useStore.getState(); return { ageGate: st.ageGate, ageBand: st.ageBand, ageNeeded: st.ageNeeded, consentNeeded: st.consentNeeded, token: st.token }; });
    check('sign-out (clearAccount) clears the age fields', after.ageGate === false && after.ageBand === '' && !after.ageNeeded && !after.consentNeeded && after.token === '', after);
    await ctx.close();
  }

  section('consent required -> /consent');
  {
    const a = await signIn();
    const fake = (u, m) => (u === '/api/me' && m === 'GET' ? { body: { ...ME(), adult: false, callReady: false, age: { needed: false, band: '13-17', consent: 'required' } } } : null);
    const { ctx, page } = await phone(fake, seedFor(a.token, a.mobile));
    await open(page, '/home');
    const w = await settle(page, '/consent');
    check('routes to /consent', w === '/consent', w);
    check('/consent shows the consent screen', (await placeholder(page)) === 'consent', await placeholder(page));
    check('no bottom nav on /consent', !(await hasNav(page)));
    const s = await store(page);
    check('store: band 13-17, consentNeeded', s.ageGate === true && s.ageBand === '13-17' && s.consentNeeded === true && s.ageNeeded === false, s);
    const cr = await page.evaluate(async () => { const m = await import('/src/lib/store.ts'); return m.callReady({ username: 'x', adult: true, gender: 'male' }); });
    check('callReady false for 13-17 even with the adult tick', cr === false, cr);
    await ctx.close();
  }

  section('gate on, 18+: as before, calls by band');
  {
    const a = await signIn();
    const fake = (u, m) => (u === '/api/me' && m === 'GET' ? { body: { ...ME(), age: { needed: false, band: '18+', consent: 'not_needed' } } } : null);
    const { ctx, page } = await phone(fake, seedFor(a.token, a.mobile, { adult: false }));
    await open(page, '/home'); await sleep(2500);
    check('lands on /home', (await where(page)) === '/home', await where(page));
    check('bottom nav shows', await hasNav(page));
    const s = await store(page);
    check('store: ageGate on, band 18+', s.ageGate === true && s.ageBand === '18+' && !s.ageNeeded && !s.consentNeeded, s);
    const cr = await page.evaluate(async () => { const m = await import('/src/lib/store.ts'); return m.callReady({ username: 'x', adult: false, gender: 'male' }); });
    check('callReady true for 18+ without the old tick', cr === true, cr);
    await ctx.close();
  }

  section('central 403 handler and the age routes');
  {
    const a = await signIn();
    let block = '';
    let age404 = false;
    const fake = (u, m) => {
      if (block && u === '/api/progress' && m === 'GET') return { status: 403, body: { error: block } };
      if (age404 && u.startsWith('/api/me/')) return { status: 404, body: { error: 'NOT_FOUND' } };
      if (u === '/api/me/age' && m === 'POST') return { body: { age: { needed: false, band: '13-17', consent: 'required' } } };
      if (u === '/api/me/consent/send' && m === 'POST') return { body: { ok: true, resendIn: 30, devCode: '123456' } };
      if (u === '/api/me/consent/verify' && m === 'POST') return { body: { age: { needed: false, band: '13-17', consent: 'given', consentAt: 1 } } };
      return null;
    };
    const { ctx, page } = await phone(fake, seedFor(a.token, a.mobile));
    await open(page, '/home'); await sleep(2000);
    check('starts on /home', (await where(page)) === '/home', await where(page));
    block = 'CONSENT_REQUIRED';
    const r1 = await page.evaluate(async () => { const { api } = await import('/src/lib/api.ts'); try { await api.progress(); return 'ok'; } catch (e) { return `${e.status} ${e.code}`; } });
    check('403 CONSENT_REQUIRED throws ApiError 403', r1 === '403 CONSENT_REQUIRED', r1);
    const w1 = await settle(page, '/consent');
    check('... and moves the app to /consent', w1 === '/consent', w1);
    check('... without signing out', !!(await store(page)).token);
    // the age routes
    const sub = await page.evaluate(async () => { const { api } = await import('/src/lib/api.ts'); const r = await api.ageSubmit(2011, 5); return r; });
    check('ageSubmit returns the age', sub.erased === false && sub.age.band === '13-17', sub);
    const send = await page.evaluate(async () => { const { api } = await import('/src/lib/api.ts'); return api.consentSend('9876543210'); });
    check('consentSend returns resendIn and devCode', send.ok === true && send.resendIn === 30 && send.devCode === '123456', send);
    block = '';
    const ver = await page.evaluate(async () => { const { api } = await import('/src/lib/api.ts'); return api.consentVerify('123456'); });
    check('consentVerify returns the age with consent given', ver.consent === 'given', ver);
    const w2 = await settle(page, '/home');
    check('consent given: the app moves on to /home', w2 === '/home', w2);
    // AGE_REQUIRED and AGE_BLOCKED
    block = 'AGE_REQUIRED';
    await page.evaluate(async () => { const { api } = await import('/src/lib/api.ts'); await api.progress().catch(() => null); });
    const w3 = await settle(page, '/age');
    check('403 AGE_REQUIRED moves to /age', w3 === '/age' && (await store(page)).ageNeeded === true, w3);
    block = 'AGE_BLOCKED';
    await page.evaluate(async () => { const { api } = await import('/src/lib/api.ts'); await api.progress().catch(() => null); });
    const s3 = await store(page);
    check('403 AGE_BLOCKED notes band under13 (stays on /age)', s3.ageBand === 'under13' && (await where(page)) === '/age', s3);
    // 404 from an age route = gate off
    block = ''; age404 = true;
    const r4 = await page.evaluate(async () => { const { api } = await import('/src/lib/api.ts'); try { await api.ageSubmit(1990, 1); return 'ok'; } catch (e) { return `${e.status} ${e.code}`; } });
    check('ageSubmit 404 throws GATE_OFF', r4 === '404 GATE_OFF', r4);
    const s4 = await store(page);
    check('... and turns the gate off in the store', s4.ageGate === false && s4.ageBand === '' && !s4.ageNeeded && !s4.consentNeeded, s4);
    const w4 = await settle(page, '/home');
    check('... and the app moves on to /home', w4 === '/home', w4);
    const old = await page.evaluate(async () => (await import('/src/lib/config.ts')).serverIsOld());
    check('a 404 from an age route does not mark the server as old', old === false, old);
    // under 13
    age404 = false;
    await ctx.close();
  }

  section('under 13 answer');
  {
    const a = await signIn();
    const fake = (u, m) => (u === '/api/me/age' && m === 'POST' ? { body: { band: 'under13', erased: true } } : null);
    const { ctx, page } = await phone(fake, seedFor(a.token, a.mobile));
    await open(page, '/home'); await sleep(1500);
    const r = await page.evaluate(async () => { const { api } = await import('/src/lib/api.ts'); return api.ageSubmit(2018, 3); });
    check('ageSubmit under 13 returns erased', r.erased === true && r.age === null, r);
    const w = await settle(page, '/age');
    check('... band under13 sends the app to /age', w === '/age' && (await store(page)).ageBand === 'under13', w);
    await ctx.close();
  }

  section('sign-in through the Login screen');
  async function loginUi(fake) {
    const { ctx, page } = await phone(fake, null);
    await open(page, '/login');
    await page.waitForSelector('#bolo-phone', { timeout: 60000 });
    const mobile = String(nextMobile++);
    await page.type('#bolo-phone', mobile);
    // DPDP: the required consent box must be ticked before a code is sent
    await page.evaluate(() => { const e = document.querySelector('#consent-service'); if (e && !e.checked) e.click(); });
    await page.focus('#bolo-phone');
    await page.keyboard.press('Enter');
    const t0 = Date.now();
    await page.waitForSelector('#bolo-otp', { timeout: 20000 });
    return { ctx, page, t0 };
  }
  {
    const fake = (u, m) => (u === '/api/me' && m === 'GET' ? { body: { ...ME(), username: '', age: { needed: true, band: '', consent: 'not_needed' } } } : null);
    const { ctx, page } = await loginUi(fake);
    const w = await settle(page, '/age', 20000);
    check('new learner with age needed: sign-in ends on /age', w === '/age', w);
    await ctx.close();
  }
  {
    const { ctx, page } = await loginUi(() => null);
    const w = await settle(page, '/language', 20000);
    check('new learner, no age field: sign-in ends on /language as before', w === '/language', w);
    await ctx.close();
  }
  {
    const fake = (u, m) => (u === '/api/me' && m === 'GET' ? { delay: 25000, body: { ...ME(), age: { needed: true, band: '', consent: 'not_needed' } } } : null);
    const { ctx, page, t0 } = await loginUi(fake);
    const w = await settle(page, '/language', 20000);
    const took = Date.now() - t0;
    check('slow /api/me never blocks sign-in (moves on within the time limit)', w === '/language' && took < 15000, { w, took });
    await ctx.close();
  }

  check('no page errors', logs.length === 0, logs);
}

main().catch((e) => { failed++; console.log('FAIL  crashed:', e && e.stack || e); }).finally(async () => {
  try { await browser?.close(); } catch { /* gone */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.unlinkSync(cfgFile); } catch { /* gone */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
