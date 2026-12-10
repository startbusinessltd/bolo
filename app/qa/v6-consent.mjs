// Bolo v6 QA: analytics consent (N3), DPDP opt-IN since v12: nothing is counted for an account until it said yes (sign-up box,
// consent sheet or the Privacy switch, server/consentlog.js). The Privacy switch "Help improve Bolo" (default OFF) stops product events on the phone AND
// on the server for that account only, deletes the account's earlier raw events, comes back on, survives app and server restarts,
// and its opt-out entry goes when the account is deleted.
// Plain Node. Starts its OWN throwaway servers with fresh temp data, only on ports 8830-8834:
//   8830 API   8831 Vite dev server (for the Privacy screen in headless Edge)
//   node qa/v6-consent.mjs            everything
//   node qa/v6-consent.mjs --no-ui    without the browser part
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8830, WEB_PORT = 8831;
const API = `http://127.0.0.1:${API_PORT}`, WEB = `http://127.0.0.1:${WEB_PORT}`;
const NO_UI = process.argv.includes('--no-ui');
const SECRET = `qa-consent-${crypto.randomBytes(8).toString('hex')}`;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-consent-'));
const DATA = path.join(root, 'data'); fs.mkdirSync(DATA);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);
const hashOf = (mobile) => crypto.createHmac('sha256', SECRET).update(`fp:events:${mobile}`).digest('hex').slice(0, 16);
const rand = () => `9${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`;

// ---------------------------------------------------------------- servers
const kids = [];
let api = null;
function startApi() {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(API_PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, NODE_ENV: '',
      GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', MOD_WEBHOOK_URL: '', EVENTS_ENABLED: '1' } });
  const s = { child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  kids.push(s);
  return s;
}
async function up() { for (let i = 0; i < 150; i++) { try { await fetch(`${API}/api/auth/me`); return true; } catch { if (api.exited) return false; await sleep(150); } } return false; }
async function stopApi() { if (!api.exited) api.child.kill('SIGKILL'); for (let i = 0; i < 80 && !api.exited; i++) await sleep(50); }
async function req(method, url, { token, body } = {}) {
  const h = {}; if (token) h.Authorization = `Bearer ${token}`;
  let b; if (body !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await fetch(`${API}${url}`, { method, headers: h, body: b });
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json };
}
/** consents: the sign-in tick-boxes; by default this person ticked "Help improve Bolo" (analytics yes). null = an older app, no boxes. */
async function signIn(mobile, consents = { service: true, memory: false, analytics: true }) {
  let s;
  for (let i = 0; i < 3; i++) { s = await req('POST', '/api/auth/otp/send', { body: { mobile } }); if (s.status !== 429) break; await sleep(31000); }
  const v = await req('POST', '/api/auth/otp/verify', { body: { mobile, code: s.json.devCode, ...(consents ? { consents } : {}) } });
  if (!v.json.token) throw new Error(`no token: ${JSON.stringify(s.json)} ${JSON.stringify(v.json)}`);
  return v.json.token;
}
const raw = () => { const out = []; const d = path.join(DATA, 'events'); if (!fs.existsSync(d)) return out; for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.jsonl'))) for (const l of fs.readFileSync(path.join(d, f), 'utf8').split('\n')) { if (!l) continue; try { out.push(JSON.parse(l)); } catch { /* cut */ } } return out; };
const of = (mobile, name) => raw().filter((e) => e.uidHash === hashOf(mobile) && (!name || e.name === name));
const settle = () => sleep(2500);                     // the server writes events about 1 s after they arrive (negative checks)
const until = async (fn, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(200); } return fn(); };
const optFile = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'events-optout.json'), 'utf8')); } catch { return null; } };
const phone = (t, events) => req('POST', '/api/events', { token: t, body: { session: 'abcdEFGH1234', app: '1.2.3', platform: 'android', events } });
let sid = 0;
const talk = (t) => req('POST', '/api/progress/event', { token: t, body: { id: `s-consent-${++sid}`, kind: 'session', seconds: 90 } });
const quiz = (t) => req('POST', '/api/progress/event', { token: t, body: { id: `q-consent-${++sid}`, kind: 'quiz', gameId: 'verbs-1', total: 5, correct: 4 } });

async function apiChecks() {
  api = startApi();
  if (!check('API server starts', await up(), api.out.slice(-800))) return false;
  const A = rand(), B = rand();
  const tA = await signIn(A), tB = await signIn(B);

  section('default OFF (DPDP opt-in): no yes, nothing recorded');
  const N = rand(); const tN = await signIn(N, { service: true, memory: false, analytics: false });
  const N2 = rand(); const tN2 = await signIn(N2, null);
  check('analytics box left empty: GET optout says opted out', (await req('GET', '/api/events/optout', { token: tN })).json.optOut === true);
  check('an older app (no boxes): opted out too', (await req('GET', '/api/events/optout', { token: tN2 })).json.optOut === true);
  const pn = await phone(tN, [{ name: 'app_opened' }]);
  check('phone events without a yes: answered dropped, nothing kept', pn.status === 200 && pn.json.dropped === true && pn.json.optedOut === true, pn.json);
  await talk(tN); await talk(tN2);

  section('with a yes at sign-up: events are recorded');
  check('GET /api/events/optout: an account that ticked the box is not opted out', (await req('GET', '/api/events/optout', { token: tA })).json.optOut === false);
  const p = await phone(tA, [{ name: 'app_opened' }, { name: 'onboarding_step', props: { step: 'home' } }]);
  check('phone events of A accepted', p.json.accepted === 2, p.json);
  await talk(tA); await quiz(tA); await phone(tB, [{ name: 'app_opened' }]); await talk(tB);
  const t0 = Date.now(); await until(() => ['signup', 'app_opened', 'onboarding_step', 'talk_ended', 'quiz_finished'].every((n) => of(A, n).length >= 1) && of(B, 'talk_ended').length === 1);
  console.log(`INFO  events on disk after ${Date.now() - t0} ms`);
  check('A: signup, app_opened, onboarding_step, talk_ended, quiz_finished all on disk', ['signup', 'app_opened', 'onboarding_step', 'talk_ended', 'quiz_finished'].every((n) => of(A, n).length >= 1), of(A).map((e) => e.name));
  const beforeA = of(A).length;
  check('no event at all (not even signup) for the two accounts without a yes', of(N).length === 0 && of(N2).length === 0, [...of(N), ...of(N2)].map((e) => e.name));

  section('the opt-out route: checks');
  check('no sign-in: 401', (await req('POST', '/api/events/optout', { body: { optOut: true } })).status === 401);
  check('optOut not a yes/no: 400', (await req('POST', '/api/events/optout', { token: tA, body: { optOut: 'yes' } })).status === 400);
  check('no body: 400', (await req('POST', '/api/events/optout', { token: tA })).status === 400);

  section('OFF for A: stop and forget');
  const off = await req('POST', '/api/events/optout', { token: tA, body: { optOut: true } });
  check('POST optOut true: ok, and it says how many raw events went', off.status === 200 && off.json.optOut === true && off.json.removed === beforeA && beforeA >= 5, { off: off.json, beforeA });
  check('A has no raw events left (deleted at once)', of(A).length === 0, of(A).length);
  check('B still has its raw events', of(B, 'talk_ended').length === 1 && of(B, 'app_opened').length === 1);
  const f = optFile(); const text = fs.readFileSync(path.join(DATA, 'events-optout.json'), 'utf8');
  check('opt-out list holds A\'s keyed hash only, never the number', f?.v === 1 && f.hashes.includes(hashOf(A)) && !f.hashes.includes(hashOf(B)) && !text.includes(A), f);
  check('GET optout for A: true, for B: false', (await req('GET', '/api/events/optout', { token: tA })).json.optOut === true && (await req('GET', '/api/events/optout', { token: tB })).json.optOut === false);
  const p2 = await phone(tA, [{ name: 'app_opened' }]);
  check('an old phone that still sends for A: answered "dropped", nothing kept', p2.status === 200 && p2.json.dropped === true && p2.json.optedOut === true, p2.json);
  await talk(tA); await quiz(tA); await talk(tB); await quiz(tB); await phone(tB, [{ name: 'onboarding_step', props: { step: 'home' } }]);
  await settle();
  check('A: no server event (talk, quiz) and no phone event recorded after OFF', of(A).length === 0, of(A).map((e) => e.name));
  check('B (another account) still recorded: talks, quiz, phone event', of(B, 'talk_ended').length === 2 && of(B, 'quiz_finished').length === 1 && of(B, 'onboarding_step').length === 1, of(B).map((e) => e.name));
  const anon = raw().filter((e) => !e.uidHash);
  check('anonymous lines (no account id) are not touched', anon.every((e) => ['ai_call', 'account_deleted'].includes(e.name)), anon.map((e) => e.name));

  section('server restart keeps the choice');
  await stopApi(); api = startApi();
  check('API restarts', await up(), api.out.slice(-800));
  check('after restart: A still opted out', (await req('GET', '/api/events/optout', { token: tA })).json.optOut === true);
  await talk(tA); await phone(tA, [{ name: 'app_opened' }]); await talk(tB);
  await settle();
  check('after restart: still nothing for A, B still counted', of(A).length === 0 && of(B, 'talk_ended').length === 3, { A: of(A).length, B: of(B, 'talk_ended').length });

  section('ON again: resumes');
  const on = await req('POST', '/api/events/optout', { token: tA, body: { optOut: false } });
  check('POST optOut false: ok', on.status === 200 && on.json.optOut === false && on.json.removed === 0, on.json);
  check('opt-out list no longer has A', !optFile().hashes.includes(hashOf(A)));
  await talk(tA); await phone(tA, [{ name: 'app_opened' }]);
  await settle();
  check('A recorded again (talk + phone event)', of(A, 'talk_ended').length === 1 && of(A, 'app_opened').length === 1, of(A).map((e) => e.name));

  section('account deletion removes the opt-out entry');
  await req('POST', '/api/events/optout', { token: tA, body: { optOut: true } });
  check('A opted out again (in the list)', optFile().hashes.includes(hashOf(A)));
  const del = await req('POST', '/api/account/delete', { token: tA });
  check('account A deleted', del.status === 200, del);
  check('A\'s opt-out entry is gone with the account', !optFile().hashes.includes(hashOf(A)), optFile());
  const tA2 = await signIn(A);
  await settle();
  check('the same number signing up again (box ticked) is a fresh account: signup recorded, not opted out', of(A, 'signup').length === 1 && (await req('GET', '/api/events/optout', { token: tA2 })).json.optOut === false);

  section('rate limit');
  let r429 = false; for (let i = 0; i < 12; i++) if ((await req('POST', '/api/events/optout', { token: tB, body: { optOut: false } })).status === 429) r429 = true;
  check('POST /api/events/optout is rate limited (10 a minute)', r429);
  return true;
}

// ---------------------------------------------------------------- calls: track() directly (a real call needs two live sockets; same code path)
function callChecks() {
  section('calls: call_matched / call_started / call_ended skip an opted-out account (track() in a child process)');
  const dir = path.join(root, 'calls'); fs.mkdirSync(dir);
  const X = rand(), Y = rand();
  fs.writeFileSync(path.join(dir, 'events-optout.json'), JSON.stringify({ v: 1, hashes: [hashOf(X)] }));
  // both said yes at sign-up (DPDP opt-in); X switched off later (the opt-out list), Y did not
  const yes = [{ purpose: 'analytics', granted: true, version: 'qa', at: new Date().toISOString(), source: 'signup' }];
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify({ [X]: { name: '', v: 0, createdAt: new Date().toISOString(), consents: yes }, [Y]: { name: '', v: 0, createdAt: new Date().toISOString(), consents: yes } }));
  const url = pathToFileURL(path.join(APP, 'server', 'events.js')).href;
  const code = `const e = await import(${JSON.stringify(url)});
    for (const n of ['call_matched', 'call_started']) { e.track(n, { side: 'a' }, { mobile: ${JSON.stringify(X)} }); e.track(n, { side: 'b' }, { mobile: ${JSON.stringify(Y)} }); }
    e.track('call_ended', { seconds: 40, side: 'a' }, { mobile: ${JSON.stringify(X)} }); e.track('call_ended', { seconds: 40, side: 'b' }, { mobile: ${JSON.stringify(Y)} });
    await e.flushEvents(); console.log(JSON.stringify({ x: e.isOptedOut(${JSON.stringify(X)}), y: e.isOptedOut(${JSON.stringify(Y)}), s: e.eventStats() })); process.exit(0);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: APP, encoding: 'utf8', timeout: 60000, env: { ...process.env, DATA_DIR: dir, AUTH_SECRET: SECRET, NODE_ENV: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '' } });
  let out = null; try { out = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* below */ }
  check('child ran', !!out, r.stdout + r.stderr);
  const lines = []; const d = path.join(dir, 'events'); if (fs.existsSync(d)) for (const fl of fs.readdirSync(d)) for (const l of fs.readFileSync(path.join(d, fl), 'utf8').split('\n')) if (l) lines.push(JSON.parse(l));
  check('the opted-out side: no call event written', lines.filter((e) => e.uidHash === hashOf(X)).length === 0, lines);
  check('the other side: its 3 call events written', lines.filter((e) => e.uidHash === hashOf(Y)).length === 3, lines.map((e) => e.name));
  check('isOptedOut() and the optedOut counter agree', out && out.x === true && out.y === false && out.s.optedOut === 3, out);
}

// ---------------------------------------------------------------- the Privacy screen in headless Edge
async function uiChecks() {
  section('the Privacy screen: "Help improve Bolo" (headless Edge, 360 px, light and dark)');
  const puppeteer = (await import('puppeteer-core')).default;
  const cfg = path.join(APP, 'node_modules', '.bolo-consent-vite.config.mjs');
  fs.writeFileSync(cfg, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, cacheDir: ${JSON.stringify(path.join(root, 'vite-cache'))}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  const vite = spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfg, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' });
  kids.push({ child: vite, exited: false }); vite.on('exit', () => { kids.at(-1).exited = true; });
  let webUp = false; for (let i = 0; i < 160 && !webUp; i++) { try { webUp = (await fetch(WEB)).ok; } catch { await sleep(500); } }
  if (!check('Vite dev server starts', webUp)) return;

  const C = rand(), D = rand();
  const tC = await signIn(C, { service: true, memory: false, analytics: false }), tD = await signIn(D, { service: true, memory: false, analytics: false });
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: path.join(root, 'edge'), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
  const logs = [];
  try {
    for (const dark of [false, true]) {
      const tag = dark ? 'dark' : 'light';
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      await page.setViewport({ width: 360, height: 780, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      page.on('console', (m) => { if (!['error', 'warn', 'warning'].includes(m.type())) return; if (/Reduced Motion|React Router Future Flag|React DevTools|\/api\/auth\/otp\//.test(m.text())) return; logs.push(`${tag} ${m.type()}: ${m.text().slice(0, 200)}`); });
      page.on('pageerror', (e) => logs.push(`${tag} pageerror: ${String(e.message).slice(0, 200)}`));
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      const tok = dark ? tD : tC; const who = dark ? D : C;
      await page.goto(`${WEB}/welcome`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1', { timeout: 90000 });
      await page.evaluate(async (token, isDark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ token, guest: false, onboarded: true, settings: { ...st.settings, theme: isDark ? 'dark' : 'light' } }); }, tok, dark);
      await sleep(400);
      await page.goto(`${WEB}/privacy`, { waitUntil: 'networkidle0' });
      const sw = 'button[role="switch"][aria-label="Help improve Bolo"]';
      const ok = await page.waitForSelector(sw, { timeout: 60000 }).then(() => true).catch(() => false);
      if (!check(`${tag}: the card and its switch render`, ok, await page.evaluate(() => document.body.innerText.slice(0, 400)))) { await ctx.close(); continue; }
      await sleep(800);
      const look = await page.evaluate((sel) => {
        const b = document.querySelector(sel); const r = b.getBoundingClientRect(); const card = document.querySelector('[data-testid="improve-card"]');
        const link = [...card.querySelectorAll('a')].find((a) => /Privacy policy/.test(a.textContent)); const lr = link?.getBoundingClientRect();
        const bg = getComputedStyle(document.body).backgroundColor;
        return { checked: b.getAttribute('aria-checked'), w: r.width, h: r.height, text: card.innerText, link: link?.getAttribute('href'), lh: lr?.height ?? 0,
          title: document.getElementById('improve-title')?.textContent, labelled: card.getAttribute('aria-labelledby'), overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          cardOut: card.getBoundingClientRect().right > window.innerWidth, dark: document.documentElement.classList.contains('dark') || /dark/.test(document.documentElement.dataset.theme || ''), bg };
      }, sw);
      check(`${tag}: default OFF (aria-checked false, DPDP opt-in)`, look.checked === 'false', look);
      check(`${tag}: switch and link are at least 44 px tall`, look.h >= 44 && look.w >= 44 && look.lh >= 44, look);
      check(`${tag}: plain text says what is counted, what never, 90 days, can turn off, deletes`, /which screens you reach/.test(look.text) && /talks and calls last/.test(look.text) && /app version/.test(look.text) && /Never your voice, words, name or number/.test(look.text) && /90 days/.test(look.text) && /turn this off any time/.test(look.text) && /deletes what was already counted/.test(look.text), look.text);
      check(`${tag}: privacy policy link points to LEGAL.privacy`, look.link === 'https://bolo.bsoft.ltd/privacy', look.link);
      check(`${tag}: card is a labelled section with a heading`, look.title === 'Help improve Bolo' && look.labelled === 'improve-title');
      check(`${tag}: nothing wider than 360 px`, !look.overflow && !look.cardOut, look);
      await page.evaluate(() => document.querySelector('[data-testid="improve-card"]').scrollIntoView({ block: 'center' })); await sleep(300); await page.screenshot({ path: path.join(root, `privacy-${tag}.png`), fullPage: true });

      // ON: the tap is the consent (an analytics yes on the account)
      await page.click(sw);
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-checked') === 'true', {}, sw);
      await sleep(1200);
      check(`${tag}: tap turns it ON: phone remembers it, the account has an analytics yes`, (await page.evaluate(() => localStorage.getItem('bolo-events'))) === 'on' && (await req('GET', '/api/events/optout', { token: tok })).json.optOut === false && (await req('GET', '/api/consents', { token: tok })).json.consents?.analytics === true);
      // OFF
      await page.click(sw);
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-checked') === 'false', {}, sw);
      await page.waitForFunction(() => /Turned off|Saved on this phone/.test(document.querySelector('[data-testid="improve-card"]').innerText), { timeout: 15000 }).catch(() => null);
      const st = await page.evaluate(() => ({ ls: localStorage.getItem('bolo-events'), msg: document.querySelector('[data-testid="improve-card"] [role="status"]')?.textContent || '' }));
      check(`${tag}: tap turns it OFF, remembered on the phone, says it was deleted`, st.ls === 'off' && /Turned off/.test(st.msg), st);
      check(`${tag}: the server now has this account opted out`, (await req('GET', '/api/events/optout', { token: tok })).json.optOut === true);
      await page.evaluate(() => document.querySelector('[data-testid="improve-card"]').scrollIntoView({ block: 'center' })); await sleep(300); await page.screenshot({ path: path.join(root, `privacy-${tag}-off.png`), fullPage: true });
      // the app is restarted: still OFF, and the module's own flag says so
      await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector(sw, { timeout: 60000 }); await sleep(800);
      const after = await page.evaluate(async (sel) => { const ev = await import('/src/lib/events.ts'); return { checked: document.querySelector(sel).getAttribute('aria-checked'), mod: ev.eventsEnabled() }; }, sw);
      check(`${tag}: after an app restart the switch is still OFF and logging is off`, after.checked === 'false' && after.mod === false, after);
      // logEvent does nothing now
      const sent = await page.evaluate(async () => { const ev = await import('/src/lib/events.ts'); ev.logEvent('reminder_enabled'); await ev.flush(); return true; });
      await settle();
      check(`${tag}: a logEvent while OFF reaches nothing on the server`, sent && of(who, 'reminder_enabled').length === 0);
      // ON again
      await page.click(sw);
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-checked') === 'true', {}, sw);
      await sleep(1200);
      check(`${tag}: tap turns it back ON (phone + server)`, (await page.evaluate(() => localStorage.getItem('bolo-events'))) === 'on' && (await req('GET', '/api/events/optout', { token: tok })).json.optOut === false);
      await page.evaluate(async () => { const ev = await import('/src/lib/events.ts'); ev.logEvent('reminder_enabled'); await ev.flush(); });
      await settle();
      check(`${tag}: events reach the server again`, of(who, 'reminder_enabled').length === 1, of(who).map((e) => e.name));
      // keyboard: the switch is a real button (Enter / Space toggle it)
      await page.focus(sw); await page.keyboard.press('Space');
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-checked') === 'false', { timeout: 5000 }, sw).catch(() => null);
      check(`${tag}: works from the keyboard (Space)`, (await page.$eval(sw, (b) => b.getAttribute('aria-checked'))) === 'false');
      await sleep(1200);
      await page.click(sw); await sleep(1200);
      await ctx.close();
    }
    // another phone follows the account: its yes turns a new phone on, its no turns a phone that was on off
    section('a second phone follows the account choice');
    const follow = async (token, preset) => {
      const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
      await page.setViewport({ width: 360, height: 780, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      await page.goto(`${WEB}/welcome`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1', { timeout: 90000 });
      if (preset) { await page.evaluate((v) => localStorage.setItem('bolo-events', v), preset); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('h1', { timeout: 90000 }); }
      await page.evaluate(async (t) => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ token: t, guest: false, onboarded: true }); }, token);
      await sleep(2000);
      const r = await page.evaluate(async () => { const ev = await import('/src/lib/events.ts'); return { mod: ev.eventsEnabled(), ls: localStorage.getItem('bolo-events') }; });
      await ctx.close(); return r;
    };
    await req('POST', '/api/events/optout', { token: tC, body: { optOut: false } });
    const on2 = await follow(tC);
    check('signing in on a new phone adopts the account\'s yes (ON)', on2.mod === true && on2.ls === 'on', on2);
    await req('POST', '/api/events/optout', { token: tC, body: { optOut: true } });
    const off2 = await follow(tC, 'on');
    check('a phone that was ON adopts the account\'s later no (OFF)', off2.mod === false && off2.ls === 'off', off2);
  } finally { await browser.close(); try { fs.unlinkSync(cfg); } catch { /* ignore */ } }
  check('no console errors or warnings on the Privacy screen', logs.length === 0, logs);
  console.log(`INFO  screenshots: ${root}`);
}

// ---------------------------------------------------------------- main
try {
  if (await apiChecks()) { callChecks(); if (!NO_UI) await uiChecks(); }
} catch (e) { check('no crash in the test', false, e.stack || String(e)); }
finally { for (const k of kids) if (!k.exited) { try { k.child.kill('SIGKILL'); } catch { /* ignore */ } } }
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);
