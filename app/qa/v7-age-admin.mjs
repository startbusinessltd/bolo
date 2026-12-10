// Bolo v7 QA: FEAT-007 milestone M7, the "Age gate" card on the admin System page (server/adminui.js).
// Plain Node + puppeteer-core with headless Edge. Starts its OWN throwaway server on port 8890 (only that port) with a fresh temp DATA_DIR,
// its own AUTH_SECRET and ADMIN_KEY, NODE_ENV='', the stub tutor and no SMS key (codes come back as devCode; nothing is ever texted).
// The numbers below are made up. It stops what it started.
//   node qa/v7-age-admin.mjs
//
// Covers: GET /api/admin/age data (counts per band, consent given / waiting, no number in it, 401 without the key); the card renders the
// counts; no full number anywhere on the page; reset asks to confirm (Cancel changes nothing, confirm resets, the card updates, the audit
// line is masked); a bad number and an unknown number show an error; switch off -> the API answers 404 and the card says "off".
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8890;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = `age-admin-qa-${crypto.randomBytes(12).toString('hex')}`;
const KEY = `age-admin-qa-key-${crypto.randomBytes(8).toString('hex')}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-age-admin-'));
const EDGE = ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// made-up numbers (never texted: no SMS key)
const ADULT = '6000000101'; const TEEN_WAIT = '6000000102'; const TEEN_OK = '6000000103'; const NOANSWER = '6000000104'; const KID = '6000000105';
const PARENT = '6000000199'; const NOBODY = '6000000188';
const ALL = [ADULT, TEEN_WAIT, TEEN_OK, NOANSWER, KID, PARENT, NOBODY];

// ---------------------------------------------------------------- server
let srv = null;
async function start(extra = {}) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, PORT: String(PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, ADMIN_KEY: KEY,
    NODE_ENV: '', BOLO_TEST_LLM: 'stub', EVENTS_ENABLED: '1', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '',
    FAST2SMS_API_KEY: '', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '', MOD_WEBHOOK_URL: '', OPS_WEBHOOK_URL: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', DB_MODE: 'json',
    AGE_GATE: '1', AGE_MIN_YEARS: '', AGE_ADULT_YEARS: '', AGE_REQUIRE_KNOWN: '0', VOICE_STREAMING: '0', ...extra } });
  const s = { child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not yet */ } if (s.exited) break; await sleep(150); }
  if (s.exited) throw new Error(`server did not start:\n${s.out.slice(-1500)}`);
  srv = s;
}
async function stop() {
  if (!srv || srv.exited) return;
  const gone = new Promise((r) => srv.child.once('exit', r));
  srv.child.kill();
  await Promise.race([gone, sleep(5000)]);
  await sleep(200);
}

async function call(token, method, url, body, headers = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw };
}
const admin = (method, url, body) => call('', method, url, body, { 'X-Admin-Key': KEY });
async function signIn(mobile) {
  const s = await call('', 'POST', '/api/auth/otp/send', { mobile });
  if (!s.json.devCode) throw new Error(`no devCode (status ${s.status})`);
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}
const Y = new Date(Date.now() + 5.5 * 3600000).getUTCFullYear();
const age = (tok, year) => call(tok, 'POST', '/api/me/age', { year, month: 1 });
const VERSION = '2026-12-v2';

// ---------------------------------------------------------------- browser helpers
let browser = null;
const pageErrors = [];
async function openAdmin() {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 1000 });
  page.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) pageErrors.push(m.text().slice(0, 200)); });
  await page.goto(`${BASE}/api/admin`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#gk');
  await page.type('#gk', KEY); await page.click('button[type=submit]');
  await page.waitForSelector('#nav a');
  await page.evaluate(() => { location.hash = '#/system'; });
  await page.waitForSelector('#agecard h2');
  return page;
}
const cardText = (page) => page.$eval('#agecard', (e) => e.innerText);
const statOf = (page, label) => page.$$eval('#agecard [data-age=counts] > div', (ds, l) => { const d = ds.find((x) => x.querySelector('span')?.textContent === l); return d ? d.querySelector('b').textContent : null; }, label);
const fullNumbers = (s) => ALL.filter((m) => s.includes(m)).concat((s.match(/(?<!\d)[6-9]\d{9}(?!\d)/g) || []));
async function waitText(page, sel, txt, ms = 8000) {
  await page.waitForFunction((s, t) => [...document.querySelectorAll(s)].some((e) => e.textContent.includes(t)), { timeout: ms }, sel, txt);
}

try {
  if (!EDGE) throw new Error('Microsoft Edge was not found; this test drives the admin page in headless Edge');
  section('setup: switch on, five accounts');
  await start();
  const tAdult = await signIn(ADULT); const tWait = await signIn(TEEN_WAIT); const tOk = await signIn(TEEN_OK); await signIn(NOANSWER); const tKid = await signIn(KID);
  check('18+ answer', (await age(tAdult, Y - 30)).status === 200);
  check('13-17 answer (waiting)', (await age(tWait, Y - 15)).status === 200);
  check('13-17 answer (to consent)', (await age(tOk, Y - 15)).status === 200);
  let r = await age(tKid, Y - 9);
  check('under 13 -> erased', r.status === 200 && r.json.erased === true, r.json);
  r = await call(tOk, 'POST', '/api/me/consent/send', { parentMobile: PARENT, declared: true, parentBirthYear: 1980 });
  check('consent code sent (devCode, nothing texted)', r.status === 200 && /^\d{6}$/.test(r.json.devCode || ''), r.json);
  r = await call(tOk, 'POST', '/api/me/consent/verify', { code: r.json.devCode, textVersion: VERSION });
  check('consent given', r.status === 200 && r.json.age?.consent === 'given', r.json);

  section('the API behind the card');
  r = await call('', 'GET', '/api/admin/age');
  check('no admin key -> 401', r.status === 401, r.status);
  r = await admin('GET', '/api/admin/age');
  const a = r.json;
  check('GET /api/admin/age 200, gate on', r.status === 200 && a.gate === true, r.json);
  check('counts: 18+ 1, 13-17 2, unknown 1', a.counts?.['18+'] === 1 && a.counts?.['13-17'] === 2 && a.counts?.unknown === 1, a.counts);
  check('consent: given 1, waiting 1', a.consent?.given === 1 && a.consent?.pending === 1, a.consent);
  check('no number in the answer', fullNumbers(r.raw).length === 0, r.raw);
  for (const f of ['under13Erased', 'consentSmsToday', 'minorEventsDropped']) {
    console.log(`INFO  optional field ${f}: ${f in a ? JSON.stringify(a[f]) : 'not sent by the server (the card shows "Not counted yet")'}`);
  }

  section('the card (headless Edge)');
  browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: path.join(DATA, 'edge'), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
  let page = await openAdmin();
  await page.waitForSelector('#agecard [data-age=counts]');
  let txt = await cardText(page);
  check('card title "Age gate" and "Switch: on"', txt.includes('Age gate') && (await page.$eval('#agecard [data-age=switch]', (e) => e.textContent)) === 'Switch: on', txt.slice(0, 200));
  check('card: 18 and over = 1', (await statOf(page, '18 and over')) === '1');
  check('card: 13-17 with consent = 1', (await statOf(page, '13-17 with consent')) === '1');
  check('card: 13-17 waiting = 1', (await statOf(page, '13-17 waiting')) === '1');
  check('card: not answered yet = 1', (await statOf(page, 'Not answered yet')) === '1');
  const u13 = await statOf(page, 'Under 13');
  check('card: under 13 tile shown (a count, or "–" when the server does not count it)', u13 === '–' || /^\d+$/.test(u13 || ''), u13);
  check('card: consent SMS today tile shown', /^(–|\d+)$/.test((await statOf(page, 'Consent SMS today')) || ''));
  check('card: minors\u2019 events dropped tile shown', /^(–|\d+)$/.test((await statOf(page, 'Minors\u2019 events dropped')) || ''));
  check('card: reset form shown', !!(await page.$('#agecard form[data-age=reset] #agemob')));
  let html = await page.content(); let body = await page.evaluate(() => document.body.innerText);
  check('no full number anywhere on the page (HTML and text)', fullNumbers(html).length === 0 && fullNumbers(body).length === 0, fullNumbers(html + body));

  section('reset asks to confirm');
  await page.type('#agemob', '12345');
  await page.click('#agecard form[data-age=reset] button[type=submit]');
  await waitText(page, '#agecard [role=alert]', 'Enter a 10-digit mobile number.');
  check('bad number -> error, no dialog', !(await page.$('.dlg')));

  await page.$eval('#agemob', (e) => { e.value = ''; });
  await page.type('#agemob', `+91 ${TEEN_WAIT}`);
  await page.click('#agecard form[data-age=reset] button[type=submit]');
  await page.waitForSelector('.dlg h2');
  let dlg = await page.$eval('.dlg', (e) => e.innerText);
  check('confirm dialog appears with the number masked', dlg.includes('Reset the age for 60xxxx0102?') && !dlg.includes(TEEN_WAIT), dlg);
  await page.evaluate(() => [...document.querySelectorAll('.dlg button')].find((b) => b.textContent === 'Cancel').click());
  await sleep(500);
  r = await admin('GET', '/api/admin/age');
  check('Cancel -> nothing changed (13-17 still 2)', r.json.counts?.['13-17'] === 2 && r.json.counts?.unknown === 1, r.json);

  await page.click('#agecard form[data-age=reset] button[type=submit]');
  await page.waitForSelector('.dlg h2');
  await page.evaluate(() => [...document.querySelectorAll('.dlg button')].find((b) => b.textContent === 'Reset age').click());
  await waitText(page, '.toast', 'Age reset for 60xxxx0102');
  check('confirm -> toast with the masked number', true);
  r = await admin('GET', '/api/admin/age');
  check('after reset: 13-17 1, unknown 2, waiting 0', r.json.counts?.['13-17'] === 1 && r.json.counts?.unknown === 2 && r.json.consent?.pending === 0, r.json);
  r = await call(tWait, 'GET', '/api/me');
  check('the account is asked again (age.needed true)', r.json.age?.needed === true, r.json.age);
  await page.waitForFunction(() => { const d = [...document.querySelectorAll('#agecard [data-age=counts] > div')].find((x) => x.querySelector('span')?.textContent === 'Not answered yet'); return d && d.querySelector('b').textContent === '2'; }, { timeout: 8000 }).then(() => check('card refreshed: not answered yet = 2', true), () => check('card refreshed: not answered yet = 2', false));
  check('the number box is cleared', (await page.$eval('#agemob', (e) => e.value)) === '');
  r = await admin('GET', '/api/admin/mod/audit?limit=50');
  const line = (r.json.rows || []).find((x) => x.action === 'age_reset');
  check('audit log has the reset, number masked', !!line && /60xxxx0102/.test(line.note || '') && !r.raw.includes(TEEN_WAIT), line || r.json);

  await page.waitForFunction(() => !document.querySelector('.dlg'), { timeout: 8000 });   // the last confirm box must be gone, or the click lands on it while it fades
  await page.type('#agemob', NOBODY);
  await page.click('#agecard form[data-age=reset] button[type=submit]');
  await page.waitForSelector('.dlg h2');
  await page.evaluate(() => [...document.querySelectorAll('.dlg button')].find((b) => b.textContent === 'Reset age').click());
  await waitText(page, '#agecard [role=alert]', 'No account has that number.');
  check('unknown number -> "No account has that number."', true);
  html = await page.content(); body = await page.evaluate(() => document.body.innerText);
  const leftovers = fullNumbers(html + body).filter((m) => m !== NOBODY);
  check('still no account number on the page (only the one typed into the box)', leftovers.length === 0 && !body.includes(TEEN_WAIT), leftovers);
  await page.close();

  section('switch off');
  await stop();
  await start({ AGE_GATE: '0' });
  r = await admin('GET', '/api/admin/age');
  check('gate off: GET /api/admin/age -> 404', r.status === 404, r.status);
  r = await admin('POST', '/api/admin/age/reset', { mobile: ADULT });
  check('gate off: reset -> 404', r.status === 404, r.status);
  page = await openAdmin();
  await waitText(page, '#agecard [data-age=switch]', 'Switch: off');
  txt = await cardText(page);
  check('card says the switch is off', txt.includes('Switch: off') && txt.includes('The age gate is off'), txt);
  check('gate off: no counts, no reset form', !(await page.$('#agecard [data-age=counts]')) && !(await page.$('#agecard form')));
  check('gate off: the rest of the System page still loads', !!(await page.$('.tiles .tile')));
  await page.close();
  check('no page errors in the admin app', pageErrors.length === 0, pageErrors);
} catch (e) {
  failed++; fails.push(`crashed: ${e.message}`);
  console.log(`FAIL  crashed: ${e.stack || e.message}`);
  if (srv) console.log(srv.out.slice(-1500));
} finally {
  if (browser) await browser.close().catch(() => {});
  await stop();
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* Edge may still hold a file */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`Failed:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);
