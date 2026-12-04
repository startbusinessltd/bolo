// Bolo v6 - FEAT-005 reminders: browser-side logic test with a FAKE Android notification bridge (headless Edge).
//   node qa/v6-notify.mjs            (env: EDGE=<path to msedge.exe>)
// Starts its OWN API on port 8851 (fresh temp DATA_DIR) and its own Vite dev server on 8852 (live reload off), stops only those.
// Written for v1 (daily repeating alarms 5101-5103 from the Rhythm slots); updated for v2 (FEAT-005 section 14): one-off
// notifications with ids 5200+, at the time chosen in Profile (else learned, else 19:00). The full v2 rules (ladder, streak at
// risk, quiet hours, minors, max 2 a day, practice cancels, off / sign-out cancel, Profile UI) are tested in qa/v7-reminders.mjs;
// this file keeps: [1] the pure time helpers, [2]-[5] the Rhythm / Profile permission flow on v2, [6] notification taps, [7] the manifest.
// The fake plugin sits at Capacitor's bridge level (window.androidBridge + window.Capacitor.nativePromise/nativeCallback), so the REAL
// @capacitor/local-notifications JS runs; only Android itself is replaced. It records every call.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');
const API_PORT = 8851, WEB_PORT = 8852;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const API = `http://127.0.0.1:${API_PORT}`;
const EDGE = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FAIL  ${name} ${extra}`); } return !!cond; };

// ---- our own servers (never 8787/5199) ----
const tmp = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'bolo-notify-'));
const kids = [];
let cfgFile = '';
async function startAll() {
  const dir = nodePath.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, MOD_WEBHOOK_URL: '', GROQ_API_KEY: 'demo-not-real', FAST2SMS_API_KEY: '', AGE_GATE: '' }, stdio: 'ignore' }));
  cfgFile = nodePath.join(APP, 'node_modules', '.bolo-notify-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(nodePath.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [nodePath.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
function stopAll() { for (const k of kids) { try { k.kill(); } catch { /* gone */ } } try { fs.unlinkSync(cfgFile); } catch { /* gone */ } }

// ---- a real signed-in account on our own test server ----
async function http(method, path, body, token) {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = {}; try { json = await r.json(); } catch { /* none */ }
  return { status: r.status, json };
}
let seq = 0;
async function newAccount() {
  const mobile = '9000' + String(Date.now() + (seq++)).slice(-6);
  const sent = await http('POST', '/api/auth/otp/send', { mobile });
  const verified = await http('POST', '/api/auth/otp/verify', { mobile, code: sent.json.devCode, ...(sent.json.sid ? { sid: sent.json.sid } : {}) });
  if (!verified.json.token) throw new Error(`could not sign in on the test server ${sent.status} ${verified.status}`);
  return { mobile, token: verified.json.token };
}

const SLOTS = (m, l, n) => [{ id: 'morning', on: m, time: '08:00' }, { id: 'lunch', on: l, time: '13:00' }, { id: 'night', on: n, time: '21:30' }];

// ---- the fake Android bridge, installed before any app code ----
function FAKE(cfg) {
  const ln = window.__ln = { perm: cfg.perm, willGrant: cfg.willGrant, requests: 0, requestsInTap: 0, lastTap: -1e9, pending: {}, schedules: 0, badSchedules: 0, cancels: 0, listeners: {}, log: [] };
  document.addEventListener('click', (e) => { if (e.isTrusted) ln.lastTap = performance.now(); }, true);
  window.androidBridge = { postMessage() { /* unused: calls go through nativePromise below */ } };
  const M = (names, rtype = 'promise') => names.map((name) => ({ name, rtype }));
  window.Capacitor = {
    PluginHeaders: [
      { name: 'LocalNotifications', methods: [...M(['checkPermissions', 'requestPermissions', 'schedule', 'cancel', 'getPending', 'removeListener', 'removeAllListeners']), { name: 'addListener', rtype: 'callback' }] },
      { name: 'App', methods: [...M(['exitApp', 'removeListener']), { name: 'addListener', rtype: 'callback' }] },
    ],
    nativePromise(plugin, method, opts) {
      if (plugin !== 'LocalNotifications') return Promise.resolve({});
      ln.log.push(method);
      if (method === 'checkPermissions') return Promise.resolve({ display: ln.perm });
      if (method === 'requestPermissions') {
        ln.requests++; if (performance.now() - ln.lastTap < 3000) ln.requestsInTap++;
        ln.perm = ln.willGrant ? 'granted' : 'denied'; return Promise.resolve({ display: ln.perm });
      }
      if (method === 'schedule') {
        if (ln.perm !== 'granted') { ln.badSchedules++; return Promise.reject(new Error('not allowed')); }
        ln.schedules++; for (const n of opts.notifications) ln.pending[n.id] = JSON.parse(JSON.stringify(n)); return Promise.resolve({ notifications: opts.notifications.map((n) => ({ id: n.id })) });
      }
      if (method === 'cancel') { ln.cancels++; for (const n of opts.notifications) delete ln.pending[n.id]; return Promise.resolve(); }
      if (method === 'getPending') return Promise.resolve({ notifications: Object.values(ln.pending) });
      return Promise.resolve();
    },
    nativeCallback(plugin, method, opts, cb) {
      if (plugin === 'LocalNotifications' && method === 'addListener') {
        ln.listeners[opts.eventName] = cb;
        if (cfg.tapAtStart) setTimeout(() => cb(cfg.tapAtStart), 0);   // a tap that started the app: delivered as soon as we listen
      }
      return Promise.resolve('cb' + Math.random());
    },
  };
}

let browser;
async function launch() { browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-first-run'] }); }
const IGNORE = /Unimplemented|not implemented|BoloTheme|BoloAutofill|favicon|\[vite\]|DevTools|Download the React|Failed to load resource/i;

async function open({ native = true, perm = 'prompt', willGrant = true, slots = SLOTS(true, true, false), smart = true, remindTime = '', signedIn = true, to = '/home', tapAtStart = null, tz = 'Asia/Kolkata' } = {}) {
  const acct = await newAccount();   // a fresh person every time: the cloud copy of an earlier run can never leak in
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.emulateTimezone(tz);
  page.errs = [];
  page.on('pageerror', (e) => { if (!IGNORE.test(e.message)) page.errs.push('pageerror ' + e.message); });
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) page.errs.push('console ' + m.text().slice(0, 200)); });
  if (native) await page.evaluateOnNewDocument(FAKE, { perm, willGrant, tapAtStart });
  await page.goto(WEB + '/welcome', { waitUntil: 'domcontentloaded' });
  const state = { token: signedIn ? acct.token : '', onboarded: signedIn, guest: !signedIn, name: 'Asha', phone: acct.mobile, micGranted: true, companionId: 'kai', slots, settings: { smartReminders: smart, streakReminder: true, remindTime } };
  await page.evaluate((st) => localStorage.setItem('bolo-v1', JSON.stringify({ state: st, version: 0 })), state);
  await page.goto(WEB + to, { waitUntil: 'domcontentloaded' });
  // This is the one line the main assistant adds to App.tsx at start-up: startReminders(). Done here the same way, as early as the page allows.
  if (native) await page.evaluate(() => import('/src/lib/notify.ts').then((m) => m.startReminders()));
  await page.waitForNetworkIdle({ idleTime: 600, timeout: 15000 }).catch(() => {});
  await sleep(300);
  page.close_ = () => ctx.close();
  return page;
}
const spa = (p, path) => p.evaluate((x) => { history.pushState(null, '', x); dispatchEvent(new PopStateEvent('popstate')); }, path).then(() => sleep(900));
const path = (p) => p.evaluate(() => location.pathname + location.search);
const text = (p) => p.evaluate(() => (document.getElementById('stage')?.innerText || '').replace(/\s+/g, ' '));
const ln = (p) => p.evaluate(() => JSON.parse(JSON.stringify(window.__ln)));
const click = async (p, sel) => { const h = await p.$(sel); if (!h) return false; await h.click(); return true; };
const clickText = async (p, re, tag = 'button') => {
  const h = (await p.evaluateHandle((src, t) => { const r = new RegExp(src); return [...document.querySelectorAll(t)].find((x) => r.test((x.getAttribute('aria-label') || x.innerText || '').trim())) || null; }, re.source, tag)).asElement();
  if (!h) return false; await h.click(); return true;
};
/** Tap a switch; waits (up to 8 s) for it to be on screen, so a slow first compile of a screen is not a false failure. */
const toggle = async (p, label) => { const sel = `button[role=switch][aria-label="${label}"]`; await p.waitForSelector(sel, { visible: true, timeout: 8000 }).catch(() => {}); await sleep(250); return click(p, sel); };
const pend = async (p) => { const l = await ln(p); return Object.values(l.pending).sort((a, b) => a.id - b.id); };
/** local "H:MM" of a v2 one-off notification (schedule.at), in the page's time zone (India) */
const hm = (n) => { const d = new Date(new Date(n.schedule.at).getTime() + 330 * 60e3); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const RHYTHM_SWITCH = 'Reminders: a nudge at your practice time';
/** the v2 plan as scheduled: one-off, ids 5200+, open /call, may fire while idle, no exact alarm */
const isV2 = (list) => list.length > 0 && list.every((x) => x.id >= 5200 && x.id < 5216 && x.schedule && x.schedule.at && !x.schedule.on && !x.schedule.every && x.schedule.allowWhileIdle === true && !x.isExactNotification && x.extra && x.extra.route === '/call');
const plan = async (p) => (await pend(p)).filter((x) => x.id !== 5110);
/** Date-proof name check: some reminder lines have no {name} at all (the line is picked by date). Each reminder must
 *  hold `name` unless it was made from one of those lines; never the `other` name; no {placeholder} left. */
const namesOk = (p, list, name, other) => p.evaluate(async (list, name, other) => {
  const { REMINDER_TEXT } = await import('/src/lib/reminderText.ts');
  const esc = (x) => x.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const noName = Object.values(REMINDER_TEXT).flatMap((kinds) => Object.values(kinds).flat()).filter((l) => !/\{name\}/.test(l.t + l.b))
    .map((l) => new RegExp('^' + esc(l.t).replace(/\\?\{\w+\\?\}/g, '.+') + '$'));
  return list.length > 0 && list.every((x) => {
    const all = x.title + x.body;
    if (/\{/.test(all) || all.includes(other)) return false;
    return all.includes(name) || noName.some((re) => re.test(x.title));
  });
}, list, name, other);

// =====================================================================
try {
await startAll();
await launch();
console.log('\n[1] pure time logic (module imported in the page; same code as the app)');
{
  const p = await open({ native: false, to: '/welcome' });
  const run = (tz, f) => p.emulateTimezone(tz).then(() => p.evaluate(f));
  ok('parseTime accepts 08:00, 7:05, " 23:59 "', await p.evaluate(async () => { const { parseTime } = await import('/src/lib/notify.ts'); const a = parseTime('08:00'), b = parseTime('7:05'), c = parseTime(' 23:59 '); return a.hour === 8 && a.minute === 0 && b.hour === 7 && b.minute === 5 && c.hour === 23 && c.minute === 59; }));
  ok('parseTime rejects 24:00, 12:60, "", null, "8", "ab:cd"', await p.evaluate(async () => { const { parseTime } = await import('/src/lib/notify.ts'); return ['24:00', '12:60', '', null, '8', 'ab:cd', undefined, 800].every((x) => parseTime(x) === null); }));
  // midnight
  ok('Kolkata: 23:59:30 + "00:00" fires 30 s later, next day', await run('Asia/Kolkata', async () => { const { nextFireAt } = await import('/src/lib/notify.ts'); const from = new Date('2026-06-15T23:59:30+05:30'); const d = nextFireAt('00:00', from); return d.toISOString() === '2026-06-15T18:30:00.000Z'; }));
  ok('exactly at 08:00:00.000 the NEXT fire is tomorrow 08:00 (strictly after)', await run('Asia/Kolkata', async () => { const { nextFireAt } = await import('/src/lib/notify.ts'); const d = nextFireAt('08:00', new Date('2026-06-15T08:00:00+05:30')); return d.toISOString() === '2026-06-16T02:30:00.000Z'; }));
  ok('07:59:59 + "08:00" fires today', await run('Asia/Kolkata', async () => { const { nextFireAt } = await import('/src/lib/notify.ts'); return nextFireAt('08:00', new Date('2026-06-15T07:59:59+05:30')).toISOString() === '2026-06-15T02:30:00.000Z'; }));
  ok('month and year end roll over (31 Dec 23:00, "07:00" -> 1 Jan)', await run('Asia/Kolkata', async () => { const { nextFireAt } = await import('/src/lib/notify.ts'); const d = nextFireAt('07:00', new Date('2026-12-31T23:00:00+05:30')); return d.getFullYear() === 2027 && d.getMonth() === 0 && d.getDate() === 1 && d.getHours() === 7; }));
  // time zone change: the same wall-clock time, a different instant
  ok('time zone change: "08:00" from the same instant is 02:30Z in Kolkata but 15:00Z next day in Los Angeles', await (async () => {
    const f = () => import('/src/lib/notify.ts').then(({ nextFireAt }) => nextFireAt('08:00', new Date('2026-06-15T20:00:00Z')).toISOString());
    const a = await run('Asia/Kolkata', f), b = await run('America/Los_Angeles', f);
    return a === '2026-06-16T02:30:00.000Z' && b === '2026-06-16T15:00:00.000Z';
  })());
  // daylight saving (New York 2026: spring forward 8 Mar 02:00 -> 03:00; fall back 1 Nov 02:00 -> 01:00)
  ok('DST spring forward: "02:30" (a time that does not exist) still fires once, same day, within the hour after', await run('America/New_York', async () => { const { nextFireAt } = await import('/src/lib/notify.ts'); const from = new Date('2026-03-08T01:30:00-05:00'); const d = nextFireAt('02:30', from); const gap = d - from; return d.getDate() === 8 && gap > 0 && gap <= 2 * 3600e3; }));
  ok('DST: a daily 08:00 stays 08:00 local across the change (7 Mar -> 8 Mar)', await run('America/New_York', async () => { const { nextFireAt } = await import('/src/lib/notify.ts'); const d = nextFireAt('08:00', new Date('2026-03-07T09:00:00-05:00')); return d.getDate() === 8 && d.getHours() === 8 && d.getMinutes() === 0; }));
  ok('DST fall back: "01:30" from 00:30 fires within 2 h, never skipped', await run('America/New_York', async () => { const { nextFireAt } = await import('/src/lib/notify.ts'); const from = new Date('2026-11-01T00:30:00-04:00'); const d = nextFireAt('01:30', from); return d - from > 0 && d - from <= 2 * 3600e3; }));
  ok('India has no DST: 24 h between consecutive 08:00 fires all year', await run('Asia/Kolkata', async () => { const { nextFireAt } = await import('/src/lib/notify.ts'); let from = new Date('2026-01-01T00:00:00+05:30'); for (let i = 0; i < 365; i++) { const a = nextFireAt('08:00', from); const b = nextFireAt('08:00', new Date(a.getTime() + 1)); if (b - a !== 86400e3) return false; from = b; } return true; }));
  // reminders contract
  const rem = await p.evaluate(async () => { const { buildReminders } = await import('/src/lib/notify.ts'); return buildReminders([{ id: 'morning', on: true, time: '08:00' }, { id: 'lunch', on: false, time: '13:00' }, { id: 'night', on: true, time: '25:99' }, { id: 'night', on: true, time: '21:30' }, { id: 'night', on: true, time: '22:00' }], 'Kai'); });
  ok('legacy v1 buildReminders (no longer scheduled): ON + valid only, one per slot (morning 5101, night 5103)', rem.length === 2 && rem[0].id === 5101 && rem[1].id === 5103 && rem[1].time === '21:30', JSON.stringify(rem));
  ok('buildReminders: text uses the companion name and slot word, route is /call?slot=', rem[0].title === 'Kai is ready to talk' && /morning chat is waiting/.test(rem[0].body) && rem[0].route === '/call?slot=morning');
  ok('notification text has no emoji and no digits (nothing personal on a lock screen)', !/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(rem[0].title + rem[0].body) && !/\d/.test(rem[0].title + rem[0].body));
  const w = await p.evaluate(async () => { const m = await import('/src/lib/notify.ts'); const r = {}; r.perm = await m.reminderPermission(); r.req = await m.requestReminderPermission(); r.sch = await m.scheduleDailyReminders([{ id: 'morning', on: true, time: '08:00' }], 'Kai'); r.snz = await m.snoozeReminder('Kai'); await m.cancelAllReminders(); await m.syncReminders(true); m.startReminders(); m.openFromNotification('/call'); return r; });
  ok('web: every function is a safe no-op (unsupported / false), nothing thrown', w.perm === 'unsupported' && w.req === 'unsupported' && w.sch === false && w.snz === false, JSON.stringify(w));
  ok('web: only /call may be opened from a notification', await p.evaluate(async () => { const { safeRoute } = await import('/src/lib/notify.ts'); return safeRoute('/call?slot=lunch') === '/call?slot=lunch' && safeRoute('//evil.example') === '/call' && safeRoute('/profile') === '/call' && safeRoute('javascript:1') === '/call' && safeRoute(undefined) === '/call'; }));
  ok('web: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();
}

console.log('\n[2] web build: the screens show no reminder claims, and the wording is v2');
{
  const p = await open({ native: false, to: '/home' });
  await spa(p, '/rhythm'); const t = await text(p);
  ok('Rhythm on the web: no permission line, no "phone settings" note', !/show notifications|phone settings/.test(t), t.slice(0, 160));
  ok('Rhythm: honest switch ("a nudge at your practice time", time set in Settings), no "notify me at these times"', t.includes(RHYTHM_SWITCH) && /Set the time in Settings/.test(t) && !/notify me at these times/i.test(t), t.slice(-260));
  ok('Rhythm switch has the same accessible name', !!(await p.$(`button[role=switch][aria-label="${RHYTHM_SWITCH}"]`)));
  await spa(p, '/settings'); const t2 = await text(p);
  ok('Profile on the web: Smart reminders row present, practice-time subtitle', /Smart reminders/.test(t2) && /at your practice time/.test(t2) && !/phone settings/.test(t2));
  ok('web: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();
}

console.log('\n[3] phone (fake bridge): start-up never asks; once allowed, the v2 plan is scheduled (not the slots)');
{
  const p = await open({ perm: 'prompt', to: '/home' });
  await sleep(2500);
  const l = await ln(p);
  ok('app start: permission box NOT requested', l.requests === 0, JSON.stringify(l.log));
  ok('app start: nothing scheduled without permission (and no schedule call that would pop the box)', l.badSchedules === 0 && Object.keys(l.pending).length === 0, JSON.stringify(l));
  ok('start-up registered the tap listener', await p.evaluate(() => typeof window.__ln.listeners.localNotificationActionPerformed === 'function'));
  await spa(p, '/rhythm'); await sleep(500);
  const t = await text(p);
  ok('Rhythm shows the calm one-line reason BEFORE any box (practice-time wording)', /Bolo will ask once to show notifications, so Kai can send a short nudge at your practice time/.test(t), t.slice(0, 200));
  ok('still no permission request just by viewing the screen', (await ln(p)).requests === 0);
  // turn the night call ON (a tap): the phone is asked once, now
  await toggle(p, 'Night call'); await sleep(1500);
  let s = await ln(p);
  ok('a tap on the screen asks the phone exactly once, inside the tap', s.requests === 1 && s.requestsInTap === 1, JSON.stringify({ r: s.requests, t: s.requestsInTap }));
  let n = await plan(p);
  ok('granted -> the v2 plan is scheduled right away (one-off, ids 5200+, open /call)', isV2(n), JSON.stringify(n.slice(0, 2)));
  ok('never practised, no time chosen: the ladder (6 reminders) from tomorrow at 19:00, nothing at the slot times', n.length === 6 && n.every((x) => hm(x) === '19:00'), n.map(hm).join());
  ok('the v1 repeating alarms 5101-5103 are never scheduled', Object.keys((await ln(p)).pending).every((id) => id < 5101 || id > 5103));
  ok('reason line gone once granted', !/Bolo will ask once/.test(await text(p)));
  await clickText(p, /^Continue$/); await sleep(1500);
  n = await plan(p);
  ok('Continue: still the same v2 plan (19:00), the night slot 21:30 did not add an alarm', isV2(n) && n.every((x) => hm(x) === '19:00'), n.map(hm).join());
  ok('text uses the companion name, no emoji, no placeholder left', (await namesOk(p, n, 'Kai', 'Ada')) && n.every((x) => !/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(x.title + x.body)), n[0] && n[0].title + ' / ' + n[0].body);
  ok('no schedule call without permission, ever', (await ln(p)).badSchedules === 0);
  ok('still only ONE permission request', (await ln(p)).requests === 1);
  ok('went on to the next step (set up already: back to Home)', (await path(p)) === '/home', await path(p));

  console.log('\n[4] the time comes from Profile, not from the Rhythm slots (rest of the v2 rules: qa/v7-reminders.mjs)');
  await spa(p, '/rhythm');
  await clickText(p, /^Morning call at 8:00 AM/); await sleep(600);
  await clickText(p, /^7:00 AM$/); await sleep(500);
  await clickText(p, /^Continue$/); await sleep(1500);
  let m = await plan(p);
  ok('changing a slot time (morning 7:00) does NOT move the reminders (still 19:00)', isV2(m) && m.every((x) => hm(x) === '19:00'), m.map(hm).join());
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().setSettings({ remindTime: '18:00' }); });
  await sleep(1500);
  m = await plan(p);
  ok('remindTime 18:00 (the Profile choice) -> every reminder moves to 18:00', isV2(m) && m.length === 6 && m.every((x) => hm(x) === '18:00'), m.map(hm).join());
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ companionId: 'ada' }); });
  await sleep(1500);
  m = await plan(p);
  ok('companion changed -> the text follows (Ada, not Kai)', await namesOk(p, m, 'Ada', 'Kai'), m[0] && m[0].title);
  const before = (await ln(p)).requests;
  await spa(p, '/settings');
  await toggle(p, 'Smart reminders'); await sleep(1500);
  ok('Profile: Smart reminders OFF cancels everything', (await plan(p)).length === 0, JSON.stringify((await plan(p)).map((x) => x.id)));
  await toggle(p, 'Smart reminders'); await sleep(1500);
  ok('Profile: Smart reminders ON again re-schedules the plan', isV2(await plan(p)));
  ok('already allowed: no second permission request', (await ln(p)).requests === before);
  ok('phone: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();
}

console.log('\n[5] denied: honest note, choice kept, no nagging');
{
  const p = await open({ perm: 'prompt', willGrant: false, slots: SLOTS(false, false, false), to: '/home' });
  await spa(p, '/rhythm');
  await toggle(p, 'Night call'); await sleep(1200);
  let s = await ln(p);
  const t = await text(p);
  ok('asked once, answer "no"', s.requests === 1 && s.perm === 'denied');
  ok('inline note "Reminders are off in your phone settings"', /Reminders are off in your phone settings/.test(t), t.slice(0, 220));
  await toggle(p, 'Morning call'); await sleep(600); await toggle(p, RHYTHM_SWITCH); await sleep(300); await toggle(p, RHYTHM_SWITCH); await sleep(600);
  s = await ln(p);
  ok('later taps do not ask again (still 1 request)', s.requests === 1, String(s.requests));
  await clickText(p, /^Continue$/); await sleep(1200);
  s = await ln(p);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1')).state);
  ok('choice is kept: night and morning ON, reminders switch ON', saved.slots.find((x) => x.id === 'night').on && saved.slots.find((x) => x.id === 'morning').on && saved.settings.smartReminders === true, JSON.stringify(saved.slots));
  ok('nothing scheduled, no schedule call made', Object.keys(s.pending).length === 0 && s.badSchedules === 0 && s.schedules === 0);
  ok('the step still continued (back to Home)', (await path(p)) === '/home');
  await spa(p, '/settings');
  ok('Profile shows the same honest note under Smart reminders', /Reminders are off in your phone settings/.test(await text(p)));
  ok('denied: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();
}

console.log('\n[6] tap on a notification');
{
  const p = await open({ perm: 'granted', to: '/home' });
  await sleep(1500);
  await p.evaluate(() => window.__ln.listeners.localNotificationActionPerformed({ actionId: 'tap', notification: { id: 5101, extra: { route: '/call?slot=morning', slot: 'morning' } } }));
  await sleep(900);
  let t = await text(p);
  ok('app already open: tap opens the incoming-call screen', (await path(p)) === '/call?slot=morning', await path(p));
  ok('call screen names the companion and the slot ("Kai", "Morning warm-up")', /Kai/.test(t) && /Morning warm-up/i.test(t) && /is calling/.test(t), t.slice(0, 160));
  await p.evaluate(() => window.__ln.listeners.localNotificationActionPerformed({ actionId: 'tap', notification: { id: 5103, extra: { route: '/call?slot=night' } } }));
  await sleep(500);
  ok('a second tap while ringing does not stack another screen', (await path(p)) === '/call?slot=morning');
  await clickText(p, /^Snooze/); await sleep(1000);
  const sn = (await pend(p)).find((x) => x.id === 5110);
  ok('Snooze (15 min) schedules ONE one-off reminder about 15 minutes ahead', !!sn && sn.schedule.at && Math.abs(new Date(sn.schedule.at).getTime() - Date.now() - 15 * 60e3) < 90e3, JSON.stringify(sn && sn.schedule));
  ok('Snooze goes back home', (await path(p)) === '/home');
  await p.evaluate(() => window.__ln.listeners.localNotificationActionPerformed({ actionId: 'tap', notification: { id: 1, extra: { route: '//evil.example/x' } } }));
  await sleep(700);
  ok('a bad route in a notification falls back to /call (nothing else can be opened)', (await path(p)) === '/call', await path(p));
  await spa(p, '/live'); await sleep(300);
  await p.evaluate(() => window.__ln.listeners.localNotificationActionPerformed({ actionId: 'tap', notification: { id: 5101, extra: { route: '/call' } } }));
  await sleep(600);
  ok('a tap during a live talk does not interrupt it', (await path(p)).startsWith('/live'), await path(p));
  ok('tap: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();

  const q = await open({ perm: 'granted', to: '/', tapAtStart: { actionId: 'tap', notification: { id: 5102, extra: { route: '/call?slot=lunch' } } } });
  await sleep(4500);
  t = await text(q);
  ok('fresh start from a tap: waits for the splash, then opens /call', (await path(q)) === '/call?slot=lunch' && /Lunch break/i.test(t), (await path(q)) + ' ' + t.slice(0, 100));
  ok('fresh start: no page errors', q.errs.length === 0, q.errs.join(' | '));
  await q.close_();

  const r = await open({ perm: 'granted', signedIn: false, to: '/', tapAtStart: { actionId: 'tap', notification: { id: 5102, extra: { route: '/call' } } } });
  await sleep(4500);
  ok('signed out: a tap does not open /call (normal sign-in flow)', !(await path(r)).startsWith('/call'), await path(r));
  await r.close_();
}

console.log('\n[7] Android manifest');
{
  const mf = fs.readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  ok('POST_NOTIFICATIONS and RECEIVE_BOOT_COMPLETED present', /POST_NOTIFICATIONS/.test(mf) && /RECEIVE_BOOT_COMPLETED/.test(mf));
  ok('SCHEDULE_EXACT_ALARM is only there to be REMOVED from the merged manifest', /SCHEDULE_EXACT_ALARM"\s+tools:node="remove"/.test(mf) && !/USE_EXACT_ALARM/.test(mf));
  ok('no SMS permission', !/SMS/i.test(mf));
}

} catch (e) {
  fail++; console.log('CRASH', (e && e.stack) || e);
} finally {
  try { await browser?.close(); } catch { /* closed */ }
  stopAll();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
