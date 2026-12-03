// Bolo v6 - FEAT-005 reminders: browser-side logic test with a FAKE Android notification bridge (headless Edge).
// Run from the app folder (own servers, never 8787/5199):
//   PORT=8851 DATA_DIR=<fresh temp dir> node server/index.js
//   BOLO_API_TARGET=http://127.0.0.1:8851 npx vite --port 8852 --strictPort
//   node qa/v6-notify.mjs            (env: WEB=http://127.0.0.1:8852  API=http://127.0.0.1:8851  EDGE=<path to msedge.exe>)
// The fake plugin sits at Capacitor's bridge level (window.androidBridge + window.Capacitor.nativePromise/nativeCallback), so the REAL
// @capacitor/local-notifications JS runs; only Android itself is replaced. It records every call.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const WEB = (process.env.WEB || 'http://127.0.0.1:8852').replace(/\/$/, '');
const API = (process.env.API || 'http://127.0.0.1:8851').replace(/\/$/, '');
const EDGE = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FAIL  ${name} ${extra}`); } return !!cond; };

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
  const verified = await http('POST', '/api/auth/otp/verify', { mobile, code: sent.json.devCode });
  if (!verified.json.token) { console.log('could not sign in on the test server', sent.status, verified.status); process.exit(2); }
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

const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-first-run'] });
const IGNORE = /Unimplemented|not implemented|BoloTheme|BoloAutofill|favicon|\[vite\]|DevTools|Download the React|Failed to load resource/i;

async function open({ native = true, perm = 'prompt', willGrant = true, slots = SLOTS(true, true, false), smart = true, signedIn = true, to = '/home', tapAtStart = null, tz = 'Asia/Kolkata' } = {}) {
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
  const state = { token: signedIn ? acct.token : '', onboarded: signedIn, guest: !signedIn, name: 'Asha', phone: acct.mobile, micGranted: true, companionId: 'kai', slots, settings: { smartReminders: smart }, ...{} };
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
const toggle = (p, label) => click(p, `button[role=switch][aria-label="${label}"]`);
const pend = async (p) => { const l = await ln(p); return Object.values(l.pending).sort((a, b) => a.id - b.id); };
const hm = (n) => `${n.schedule.on.hour}:${String(n.schedule.on.minute).padStart(2, '0')}`;

// =====================================================================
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
  ok('buildReminders: ON + valid only, one per slot (morning 5101, night 5103)', rem.length === 2 && rem[0].id === 5101 && rem[1].id === 5103 && rem[1].time === '21:30', JSON.stringify(rem));
  ok('buildReminders: text uses the companion name and slot word, route is /call?slot=', rem[0].title === 'Kai is ready to talk' && /morning chat is waiting/.test(rem[0].body) && rem[0].route === '/call?slot=morning');
  ok('notification text has no emoji and no digits (nothing personal on a lock screen)', !/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(rem[0].title + rem[0].body) && !/\d/.test(rem[0].title + rem[0].body));
  const w = await p.evaluate(async () => { const m = await import('/src/lib/notify.ts'); const r = {}; r.perm = await m.reminderPermission(); r.req = await m.requestReminderPermission(); r.sch = await m.scheduleDailyReminders([{ id: 'morning', on: true, time: '08:00' }], 'Kai'); r.snz = await m.snoozeReminder('Kai'); await m.cancelAllReminders(); await m.syncReminders(true); m.startReminders(); m.openFromNotification('/call'); return r; });
  ok('web: every function is a safe no-op (unsupported / false), nothing thrown', w.perm === 'unsupported' && w.req === 'unsupported' && w.sch === false && w.snz === false, JSON.stringify(w));
  ok('web: only /call may be opened from a notification', await p.evaluate(async () => { const { safeRoute } = await import('/src/lib/notify.ts'); return safeRoute('/call?slot=lunch') === '/call?slot=lunch' && safeRoute('//evil.example') === '/call' && safeRoute('/profile') === '/call' && safeRoute('javascript:1') === '/call' && safeRoute(undefined) === '/call'; }));
  ok('web: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();
}

console.log('\n[2] web build: the screens show no reminder claims');
{
  const p = await open({ native: false, to: '/home' });
  await spa(p, '/rhythm'); const t = await text(p);
  ok('Rhythm on the web: no permission line, no "phone settings" note', !/show notifications|phone settings/.test(t), t.slice(0, 160));
  await spa(p, '/profile'); const t2 = await text(p);
  ok('Profile on the web: Smart reminders row present, plain subtitle', /Smart reminders/.test(t2) && /A nudge at the times you chose/.test(t2) && !/phone settings/.test(t2));
  ok('web: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();
}

console.log('\n[3] phone (fake bridge): start-up never asks, never schedules without permission');
{
  const p = await open({ perm: 'prompt', to: '/home' });
  await sleep(2500);
  const l = await ln(p);
  ok('app start: permission box NOT requested', l.requests === 0, JSON.stringify(l.log));
  ok('app start: nothing scheduled without permission (and no schedule call that would pop the box)', l.badSchedules === 0 && Object.keys(l.pending).length === 0, JSON.stringify(l));
  ok('start-up registered the tap listener', await p.evaluate(() => typeof window.__ln.listeners.localNotificationActionPerformed === 'function'));
  await spa(p, '/rhythm'); await sleep(500);
  const t = await text(p);
  ok('Rhythm shows the calm one-line reason BEFORE any box', /Bolo will ask once to show notifications, so Kai can call/.test(t), t.slice(0, 200));
  ok('still no permission request just by viewing the screen', (await ln(p)).requests === 0);
  // turn the night call ON (a tap): the phone is asked once, now
  await toggle(p, 'Night call'); await sleep(1200);
  let s = await ln(p);
  ok('turning a call ON (a tap) asks the phone exactly once, inside the tap', s.requests === 1 && s.requestsInTap === 1, JSON.stringify({ r: s.requests, t: s.requestsInTap }));
  ok('granted -> the SAVED slots (morning, lunch) are scheduled right away', (await pend(p)).map(hm).join() === '8:00,13:00', JSON.stringify(await pend(p)));
  ok('reason line gone once granted', !/Bolo will ask once/.test(await text(p)));
  await clickText(p, /^Continue$/); await sleep(1200);
  const n = await pend(p);
  ok('Continue: exactly one daily notification per ON slot (3), at 08:00, 13:00, 21:30', n.length === 3 && n.map(hm).join() === '8:00,13:00,21:30', n.map(hm).join());
  ok('ids are 5101/5102/5103, repeating daily via {hour,minute}, no exact-alarm flag, may fire while idle', n.map((x) => x.id).join() === '5101,5102,5103' && n.every((x) => !x.schedule.at && !x.schedule.every && x.schedule.allowWhileIdle === true && !x.schedule.on.day) && n.every((x) => !x.isExactNotification));
  ok('title and body use the companion name and slot', n.length === 3 && n[0].title === 'Kai is ready to talk' && n[0].body === 'Your morning chat is waiting. Two minutes is enough.' && /lunch/.test(n[1].body) && /night/.test(n[2].body), n[0].title + ' / ' + n[0].body);
  ok('no schedule call without permission, ever', (await ln(p)).badSchedules === 0);
  ok('still only ONE permission request', (await ln(p)).requests === 1);
  ok('went on to the next step', (await path(p)) === '/identity', await path(p));

  console.log('\n[4] change a time, turn a slot off, switch off, on again, sign out');
  await spa(p, '/rhythm');
  await clickText(p, /^Morning call at 8:00 AM/); await sleep(600);
  await clickText(p, /^7:00 AM$/); await sleep(500);
  await clickText(p, /^Continue$/); await sleep(1200);
  let m = await pend(p);
  ok('new morning time 07:00 replaces the old alarm (still 3, morning at 7:00)', m.length === 3 && m[0].id === 5101 && hm(m[0]) === '7:00', m.map(hm).join());
  await spa(p, '/rhythm');
  await toggle(p, 'Lunch call'); await sleep(300);
  await clickText(p, /^Continue$/); await sleep(1200);
  m = await pend(p);
  ok('lunch OFF cancels its alarm (left: morning, night)', m.map((x) => x.id).join() === '5101,5103', m.map((x) => x.id).join());
  await spa(p, '/profile');
  await toggle(p, 'Smart reminders'); await sleep(1200);
  ok('Profile: Smart reminders OFF cancels everything', (await pend(p)).length === 0, JSON.stringify((await pend(p)).map((x) => x.id)));
  const before = (await ln(p)).requests;
  await toggle(p, 'Smart reminders'); await sleep(1200);
  m = await pend(p);
  ok('Profile: Smart reminders ON again re-schedules the 2 ON slots', m.map((x) => x.id).join() === '5101,5103', m.map((x) => x.id).join());
  ok('already allowed: no second permission request', (await ln(p)).requests === before);
  // store changes from anywhere (cloud restore, other screens) are followed: edit the store directly
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ slots: [{ id: 'morning', on: true, time: '09:00' }, { id: 'lunch', on: false, time: '13:00' }, { id: 'night', on: false, time: '21:30' }] }); });
  await sleep(1200);
  m = await pend(p);
  ok('slots changed in the store (e.g. restored from the cloud) -> alarms follow', m.length === 1 && hm(m[0]) === '9:00', m.map(hm).join());
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ companionId: 'ada' }); });
  await sleep(1200);
  m = await pend(p);
  ok('companion changed -> the text follows (name in title)', m.length === 1 && /ready to talk/.test(m[0].title) && m[0].title === 'Ada is ready to talk', m[0] && m[0].title);
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ token: '' }); });
  await sleep(1200);
  ok('signing out cancels all reminders', (await pend(p)).length === 0);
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
  await toggle(p, 'Morning call'); await sleep(600); await toggle(p, 'Reminders: notify me at these times'); await sleep(300); await toggle(p, 'Reminders: notify me at these times'); await sleep(600);
  s = await ln(p);
  ok('later taps do not ask again (still 1 request)', s.requests === 1, String(s.requests));
  await clickText(p, /^Continue$/); await sleep(1200);
  s = await ln(p);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1')).state.slots);
  ok('choice is kept: night and morning ON in the saved slots', saved.find((x) => x.id === 'night').on && saved.find((x) => x.id === 'morning').on, JSON.stringify(saved));
  ok('nothing scheduled, no schedule call made', Object.keys(s.pending).length === 0 && s.badSchedules === 0 && s.schedules === 0);
  ok('the step still continued', (await path(p)) === '/identity');
  await spa(p, '/profile');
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

await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
