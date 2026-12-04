// Bolo v7 QA: FEAT-005 v2 smart reminders and the streak freeze.
//   node qa/v7-reminders.mjs
// Starts its OWN API on port 8886 (fresh temp DATA_DIR) and its own Vite dev server on 8887 (live reload off), stops only those.
// Parts:
//  [1] pure scheduling rules with a fake clock (module imported in the page, India time): learned time, 19:00 default,
//      20:00 streak-at-risk, ladder 1/2/3/5/7/14 then silence, max 2 a day, quiet hours, minor 20:30 cut-off and no streak
//      wording, no back-to-back repeat, real numbers only, English and Hindi pools;
//  [2] phone (fake Capacitor bridge): what really gets scheduled, practice cancels today's, off and sign-out cancel all;
//  [3] server streak freeze with a fake clock (server/progress.js, temp DATA_DIR): earn every 7 days, cap 2, auto-use, too many missed;
//  [4] server over HTTP (8886): progress carries freezes, export and account delete still work;
//  [5] Settings UI (8887, Phase 2: moved from Profile): switch, time pick by tap, freeze count, 360 px, light/dark, en/hi, minor wording, no console errors.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = process.env.EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8886, WEB_PORT = 8887;
const API = `http://127.0.0.1:${API_PORT}`, WEB = `http://127.0.0.1:${WEB_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-remind-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 700)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ------------------------------------------------------------------------------------------ servers
const kids = [];
let cfgFile = '';
async function startAll() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, MOD_WEBHOOK_URL: '', GROQ_API_KEY: 'demo-not-real', FAST2SMS_API_KEY: '', AGE_GATE: '' }, stdio: 'ignore' }));
  cfgFile = path.join(APP, 'node_modules', '.bolo-remind-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start');
}
function stopAll() { for (const k of kids) { try { k.kill(); } catch { /* gone */ } } try { fs.unlinkSync(cfgFile); } catch { /* gone */ } }

async function http(method, p, body, token) {
  const r = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = {}; try { json = await r.json(); } catch { /* none */ }
  return { status: r.status, json };
}
let seq = 0;
async function account() {
  const mobile = '9000' + String(Date.now() + (seq++)).slice(-6);          // made-up test numbers on our own throwaway server
  const s = await http('POST', '/api/auth/otp/send', { mobile });
  const v = await http('POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode, ...(s.json.sid ? { sid: s.json.sid } : {}) });
  if (!v.json.token) throw new Error('no token ' + JSON.stringify(v));
  return { mobile, token: v.json.token };
}

// ------------------------------------------------------------------------------------------ browser helpers
const IGNORE = /Unimplemented|not implemented|BoloTheme|BoloAutofill|favicon|\[vite\]|DevTools|Download the React|Failed to load resource/i;
let browser;
async function page({ tz = 'Asia/Kolkata', width = 390, fake = null } = {}) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width, height: 844, isMobile: true, hasTouch: true });
  await p.emulateTimezone(tz);
  p.errs = [];
  p.on('pageerror', (e) => { if (!IGNORE.test(e.message)) p.errs.push('pageerror ' + e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) p.errs.push('console ' + m.text().slice(0, 200)); });
  if (fake) await p.evaluateOnNewDocument(FAKE, fake);
  p.close_ = () => ctx.close();
  return p;
}
async function openApp(p, state, to) {
  await p.goto(WEB + '/welcome', { waitUntil: 'domcontentloaded' });
  await p.evaluate((st) => localStorage.setItem('bolo-v1', JSON.stringify({ state: st, version: 0 })), state);
  await p.goto(WEB + to, { waitUntil: 'domcontentloaded' });
  await p.waitForNetworkIdle({ idleTime: 600, timeout: 15000 }).catch(() => {});
  await sleep(400);
}

// The fake Android bridge (same idea as qa/v6-notify.mjs), installed before any app code.
function FAKE(cfg) {
  const ln = window.__ln = { perm: cfg.perm, requests: 0, pending: {}, schedules: 0, badSchedules: 0, cancels: 0, listeners: {}, appListeners: {} };
  window.androidBridge = { postMessage() { /* unused */ } };
  const M = (names, rtype = 'promise') => names.map((name) => ({ name, rtype }));
  window.Capacitor = {
    PluginHeaders: [
      { name: 'LocalNotifications', methods: [...M(['checkPermissions', 'requestPermissions', 'schedule', 'cancel', 'getPending', 'removeListener', 'removeAllListeners']), { name: 'addListener', rtype: 'callback' }] },
      { name: 'App', methods: [...M(['exitApp', 'removeListener']), { name: 'addListener', rtype: 'callback' }] },
    ],
    nativePromise(plugin, method, opts) {
      if (plugin !== 'LocalNotifications') return Promise.resolve({});
      if (method === 'checkPermissions') return Promise.resolve({ display: ln.perm });
      if (method === 'requestPermissions') { ln.requests++; ln.perm = 'granted'; return Promise.resolve({ display: ln.perm }); }
      if (method === 'schedule') {
        if (ln.perm !== 'granted') { ln.badSchedules++; return Promise.reject(new Error('not allowed')); }
        ln.schedules++; for (const n of opts.notifications) ln.pending[n.id] = JSON.parse(JSON.stringify(n)); return Promise.resolve({ notifications: opts.notifications.map((n) => ({ id: n.id })) });
      }
      if (method === 'cancel') { ln.cancels++; for (const n of opts.notifications) delete ln.pending[n.id]; return Promise.resolve(); }
      return Promise.resolve();
    },
    nativeCallback(plugin, method, opts, cb) {
      if (method === 'addListener') { if (plugin === 'App') ln.appListeners[opts.eventName] = cb; else ln.listeners[opts.eventName] = cb; }
      return Promise.resolve('cb' + Math.random());
    },
  };
}

// ------------------------------------------------------------------------------------------ [1] pure rules
async function pureRules() {
  section('[1] pure scheduling rules (fake clock, India time)');
  const p = await page();
  await p.goto(WEB + '/welcome', { waitUntil: 'domcontentloaded' });
  const r = await p.evaluate(async () => {
    const N = await import('/src/lib/notify.ts');
    const T = await import('/src/lib/reminderText.ts');
    const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
    const key = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
    const DAY = 86400000;
    const now = at(2026, 12, 10, 10, 0);                        // Thu 10 Dec 2026, 10:00 India time
    const base = { now, on: true, streakOn: true, lastActiveDay: key(now - DAY), streak: 6, time: '', practiceTimes: [], minor: false, name: 'Kai', lang: 'en' };
    const plan = (o) => N.planReminders({ ...base, ...o }).map((x) => ({ ...x, at: x.at.getTime(), hm: `${x.at.getHours()}:${String(x.at.getMinutes()).padStart(2, '0')}`, dk: key(x.at.getTime()) }));
    const out = {};
    // learned time
    out.learned = N.learnedTime([at(2026, 12, 9, 18, 10), at(2026, 12, 8, 18, 40), at(2026, 12, 7, 19, 20)], now);
    out.learnedFew = N.learnedTime([at(2026, 12, 9, 18, 10), at(2026, 12, 8, 18, 40)], now);
    out.learnedOld = N.learnedTime([at(2026, 11, 1, 8, 0), at(2026, 11, 2, 8, 0), at(2026, 11, 3, 8, 0), at(2026, 12, 9, 18, 10)], now);
    out.timeDefault = N.reminderTime({ time: '', practiceTimes: [], now, minor: false });
    out.timeChosen = N.reminderTime({ time: '08:00', practiceTimes: [at(2026, 12, 9, 18, 10), at(2026, 12, 8, 18, 40), at(2026, 12, 7, 19, 20)], now, minor: false });
    out.timeLearnedUsed = N.reminderTime({ time: '', practiceTimes: [at(2026, 12, 9, 18, 10), at(2026, 12, 8, 18, 40), at(2026, 12, 7, 19, 20)], now, minor: false });
    out.lateNight = N.reminderTime({ time: '', practiceTimes: [at(2026, 12, 9, 23, 30), at(2026, 12, 8, 23, 40), at(2026, 12, 7, 23, 50)], now, minor: false });
    out.early = N.clampTime('05:00', false);
    out.minorLate = N.clampTime('21:30', true);
    out.badTime = N.reminderTime({ time: '25:99', practiceTimes: [], now, minor: false });
    // the ladder
    out.main = plan({});
    out.mainLearned = plan({ practiceTimes: [at(2026, 12, 9, 18, 10), at(2026, 12, 8, 18, 40), at(2026, 12, 7, 19, 20)] });
    out.today = plan({ lastActiveDay: key(now) });
    out.after14 = plan({ lastActiveDay: key(now - 15 * DAY) });
    out.day14 = plan({ lastActiveDay: key(now - 14 * DAY) });
    out.day4 = plan({ lastActiveDay: key(now - 4 * DAY) });
    out.never = plan({ lastActiveDay: '', anchorDay: key(now), streak: 0 });
    out.noStreak = plan({ streak: 0 });
    out.streakOff = plan({ streakOn: false });
    out.off = plan({ on: false });
    out.near = plan({ time: '20:30' });
    out.lateToday = plan({ now: at(2026, 12, 10, 19, 30) });     // the 19:00 one is past already
    out.minor = plan({ minor: true, time: '21:30' });
    out.hi = plan({ lang: 'hi' });
    out.firstAvoid = plan({ prevTextId: out.main[0].textId })[0].textId;
    // fuzz: many random learners, every rule checked on every item
    const bad = [];
    let rnd = 7; const rand = (n) => { rnd = (rnd * 1103515245 + 12345) % 2147483648; return rnd % n; };
    for (let i = 0; i < 600; i++) {
      const nowI = at(2026, 1 + rand(12), 1 + rand(28), rand(24), rand(60));
      const minor = rand(3) === 0;
      const input = { ...base, now: nowI, lastActiveDay: rand(10) === 0 ? '' : key(nowI - rand(18) * DAY), anchorDay: key(nowI), streak: rand(40), streakOn: rand(4) > 0, minor, lang: rand(2) ? 'en' : 'hi',
        time: rand(3) === 0 ? '' : `${String(rand(24)).padStart(2, '0')}:${String(rand(4) * 15).padStart(2, '0')}`,
        practiceTimes: Array.from({ length: rand(6) }, () => nowI - rand(20) * DAY - rand(DAY)), prevTextId: rand(2) ? 'daily3' : '' };
      const list = N.planReminders(input);
      const perDay = {};
      list.forEach((x, j) => {
        const m = x.at.getHours() * 60 + x.at.getMinutes();
        perDay[key(x.at.getTime())] = (perDay[key(x.at.getTime())] || 0) + 1;
        if (x.at.getTime() <= nowI) bad.push(['past', input, x]);
        if (m < 7 * 60 || m > (minor ? 20 * 60 + 30 : 21 * 60 + 30)) bad.push(['quiet', minor, x.at.toString()]);
        if (/[{}]/.test(x.title + x.body)) bad.push(['hole', x.title, x.body]);
        if (j > 0 && list[j - 1].textId === x.textId) bad.push(['repeat', x.textId]);
        if (j === 0 && input.prevTextId && x.textId === input.prevTextId) bad.push(['repeat-prev', x.textId]);
        if (minor && x.kind === 'risk') bad.push(['minor-risk']);
        if (minor && /streak|लगातार/i.test(x.title + x.body)) bad.push(['minor-streak-words', x.title]);
        const digits = (x.title + x.body).match(/\d+/g) || [];
        const real = x.kind === 'risk' ? [input.streak, input.streak + 1] : x.kind === 'comeback' ? [x.day] : [];
        if (digits.some((d) => !real.includes(Number(d)))) bad.push(['fake-number', x.kind, digits, real, x.body]);
        if (x.kind === 'risk' && !(input.streak > 0 && input.streakOn)) bad.push(['risk-without-streak']);
        if (!(x.day === 1 || x.day === 2 || x.day === 3 || x.day === 5 || x.day === 7 || x.day === 14)) bad.push(['ladder', x.day]);
      });
      if (Object.values(perDay).some((n) => n > 2)) bad.push(['max2', perDay]);
      if (new Set(list.map((x) => x.id)).size !== list.length) bad.push(['ids']);
    }
    out.fuzzBad = bad.slice(0, 5); out.fuzzBadN = bad.length;
    out.pools = Object.fromEntries(['en', 'hi'].map((l) => [l, Object.fromEntries(Object.entries(T.REMINDER_TEXT[l]).map(([k, v]) => [k, v.map((x) => x.id)]))]));
    out.hiDeva = Object.values(T.REMINDER_TEXT.hi).flat().every((x) => /[\u0900-\u097F]/.test(x.t + x.b));
    out.enText = Object.values(T.REMINDER_TEXT.en).flat().map((x) => x.t + ' ' + x.b).join(' | ');
    out.lastHasLine = T.REMINDER_TEXT.en.last.every((x) => /Whenever you're ready, \{name\} is here/.test(x.t + ' ' + x.b));
    out.reminderLang = [T.reminderLang('hi'), T.reminderLang('ta'), T.reminderLang('')];
    return out;
  });
  check('learned time = median of the last 14 days, rounded down to 15 min (18:10, 18:40, 19:20 -> 18:30)', r.learned === '18:30', r.learned);
  check('fewer than 3 practices: nothing learned', r.learnedFew === null, r.learnedFew);
  check('practice older than 14 days is ignored', r.learnedOld === null, r.learnedOld);
  check('no choice and nothing learned: 19:00', r.timeDefault === '19:00', r.timeDefault);
  check('a chosen time wins over the learned one', r.timeChosen === '08:00', r.timeChosen);
  check('no choice: the learned time is used', r.timeLearnedUsed === '18:30', r.timeLearnedUsed);
  check('a learned late-night time moves out of quiet hours (23:30 -> 21:30)', r.lateNight === '21:30', r.lateNight);
  check('05:00 moves to 07:00 (quiet hours end)', r.early === '07:00', r.early);
  check('minor: 21:30 moves to 20:30', r.minorLate === '20:30', r.minorLate);
  check('a broken time falls back to 19:00', r.badTime === '19:00', r.badTime);
  const m = r.main;
  check('practised yesterday, streak 6: today 19:00 daily + 20:00 streak-at-risk', m[0]?.kind === 'daily' && m[0].hm === '19:00' && m[1]?.kind === 'risk' && m[1].hm === '20:00' && m[0].dk === '2026-12-10' && m[1].dk === '2026-12-10', m.slice(0, 2));
  check('ladder days after the last practice are exactly 1, 2, 3, 5, 7, 14', JSON.stringify([...new Set(m.map((x) => x.day))]) === '[1,2,3,5,7,14]', m.map((x) => x.day));
  check('ladder dates: 10, 11, 12, 14, 16, 23 Dec', JSON.stringify([...new Set(m.map((x) => x.dk))]) === JSON.stringify(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14', '2026-12-16', '2026-12-23']), m.map((x) => x.dk));
  check('kinds: daily on day 1, comeback on 2-7, the last one on day 14', m.filter((x) => x.day >= 2 && x.day <= 7).every((x) => x.kind === 'comeback') && m[m.length - 1].kind === 'last' && m[m.length - 1].day === 14, m.map((x) => x.kind));
  check('the day-14 message says "Whenever you\'re ready, Kai is here"', /Whenever you're ready, Kai is here/.test(m[m.length - 1].title + ' ' + m[m.length - 1].body), m[m.length - 1]);
  check('the streak-at-risk text uses the real streak (6) or the next day (7)', /\b6\b|\b7\b/.test(m[1].title + m[1].body) && !/\{/.test(m[1].title + m[1].body), m[1].title + ' / ' + m[1].body);
  check('a comeback text with a number uses the real days since practice', m.filter((x) => x.kind === 'comeback').every((x) => ((x.title + x.body).match(/\d+/g) || []).every((d) => Number(d) === x.day)), m.filter((x) => x.kind === 'comeback').map((x) => x.body));
  check('the learned time is used for the daily reminders (18:30)', r.mainLearned.filter((x) => x.kind !== 'risk').every((x) => x.hm === '18:30'), r.mainLearned.map((x) => x.hm));
  check('practised today: nothing more today, the ladder starts tomorrow', r.today.length > 0 && r.today.every((x) => x.dk !== '2026-12-10') && r.today[0].dk === '2026-12-11' && r.today[0].day === 1, r.today.slice(0, 2));
  check('15 days without practice: nothing at all (stopped for good)', r.after14.length === 0, r.after14);
  check('day 14 today: only the last, gentle one', r.day14.length === 1 && r.day14[0].kind === 'last', r.day14);
  check('day 4 (a gap in the ladder): next ones are day 5, 7 and 14', JSON.stringify(r.day4.map((x) => x.day)) === '[5,7,14]', r.day4.map((x) => x.day));
  check('never practised: the ladder counts from the first set-up day, no streak reminder', r.never.length === 6 && r.never[0].dk === '2026-12-11' && r.never.every((x) => x.kind !== 'risk'), r.never.map((x) => x.dk));
  check('streak 0: no streak-at-risk', r.noStreak.every((x) => x.kind !== 'risk') && r.noStreak.length === 6, r.noStreak.map((x) => x.kind));
  check('streak reminder switched off: no streak-at-risk', r.streakOff.every((x) => x.kind !== 'risk'), r.streakOff.map((x) => x.kind));
  check('reminders off: nothing', r.off.length === 0);
  check('daily at 20:30 is within the hour of 20:00: one nudge that day, not two', r.near.filter((x) => x.dk === '2026-12-10').length === 1 && r.near[0].kind === 'risk', r.near.slice(0, 2));
  check('at 19:30 the 19:00 one is already past: only 20:00 left today', r.lateToday[0].hm === '20:00' && r.lateToday.filter((x) => x.dk === '2026-12-10').length === 1, r.lateToday.slice(0, 2));
  check('minor: 21:30 chosen -> rings at 20:30, nothing after 20:30', r.minor.every((x) => (x.hm.split(':')[0] * 60 + +x.hm.split(':')[1]) <= 20 * 60 + 30) && r.minor.some((x) => x.hm === '20:30'), r.minor.map((x) => x.hm));
  check('minor: the 20:00 nudge has no streak wording and no streak number', r.minor.every((x) => x.kind !== 'risk' && !/streak/i.test(x.title + x.body)) && r.minor.filter((x) => x.hm === '20:00').every((x) => !/\d/.test(x.title + x.body)) && r.minor.some((x) => x.hm === '20:00'), r.minor.map((x) => x.title + ' / ' + x.body).slice(0, 3));
  check('Hindi learner: Hindi text', r.hi.every((x) => /[\u0900-\u097F]/.test(x.title + x.body)), r.hi.slice(0, 2).map((x) => x.title));
  check('the message shown last is not repeated next', r.firstAvoid !== m[0].textId, [r.firstAvoid, m[0].textId]);
  check(`600 random learners: every rule held (max 2/day, quiet hours, minor cut-off, no repeat, real numbers, ladder days, no holes)`, r.fuzzBadN === 0, r.fuzzBad);
  check('pools: 12 daily, 12 streak, 12 comeback, 4 last; the same ids in English and Hindi', JSON.stringify(r.pools.en) === JSON.stringify(r.pools.hi) && r.pools.en.daily.length === 12 && r.pools.en.risk.length === 12 && r.pools.en.comeback.length === 12 && r.pools.en.last.length === 4, r.pools.en);
  check('every Hindi line is in Devanagari', r.hiDeva);
  check('every "last" line ends with "Whenever you\'re ready, {name} is here"', r.lastHasLine);
  check('no guilt-trip lines, no Duolingo owl phrasing, no emoji', !/disappoint|sad|cry|let me down|ignor|owl|duo|these reminders don't seem|you forgot|shame/i.test(r.enText) && !/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(r.enText));
  check('reminder language: hi for Hindi, English for everything else', JSON.stringify(r.reminderLang) === '["hi","en","en"]', r.reminderLang);
  check('pure part: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();
}

// ------------------------------------------------------------------------------------------ [2] phone, fake bridge
async function phone() {
  section('[2] phone (fake bridge): what really gets scheduled');
  const acct = await account();
  const p = await page({ fake: { perm: 'granted' } });
  const yesterday = await p.evaluate(() => { const d = new Date(Date.now() - 86400000); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }).catch(() => '');
  await p.goto(WEB + '/welcome', { waitUntil: 'domcontentloaded' });
  const y = yesterday || await p.evaluate(() => { const d = new Date(Date.now() - 86400000); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; });
  await openApp(p, { token: acct.token, onboarded: true, guest: false, name: 'Asha', phone: acct.mobile, micGranted: true, companionId: 'kai', streak: 4, lastActiveDay: y, xpImported: true, settings: { smartReminders: true, streakReminder: true, remindTime: '18:00' } }, '/profile');
  await p.evaluate(() => import('/src/lib/notify.ts').then((m) => m.startReminders()));
  await sleep(2600);
  const pend = async () => p.evaluate(() => Object.values(window.__ln.pending).map((n) => ({ id: n.id, at: new Date(n.schedule.at).getTime(), title: n.title, body: n.body, route: n.extra?.route, kind: n.extra?.kind, idle: n.schedule.allowWhileIdle, on: !!n.schedule.on })).sort((a, b) => a.at - b.at));
  let list = await pend();
  const info = await p.evaluate((l) => l.map((x) => { const d = new Date(x.at); return { dk: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`, m: d.getHours() * 60 + d.getMinutes() }; }), list);
  const perDay = info.reduce((a, x) => ((a[x.dk] = (a[x.dk] || 0) + 1), a), {});
  check('signed in, allowed, practised yesterday: reminders scheduled (one-off, ids 5200+, may fire while idle, open /call)', list.length >= 5 && list.every((x) => x.id >= 5200 && x.id < 5216 && !x.on && x.idle === true && x.route === '/call'), list);
  check('the old v1 repeating alarms (5101-5103) are gone', list.every((x) => x.id < 5101 || x.id > 5103));
  check('never more than 2 on one day', Object.values(perDay).every((n) => n <= 2), perDay);
  check('nothing in quiet hours (07:00-21:30 only)', info.every((x) => x.m >= 420 && x.m <= 1290), info);
  check('the chosen time (18:00) is used for the daily ones', list.filter((x) => x.kind !== 'risk').every((x) => new Date(x.at).getMinutes() === 0) && info.filter((_, i) => list[i].kind !== 'risk').every((x) => x.m === 18 * 60), info);
  check('a streak text shows the real streak (4) when one is scheduled', list.filter((x) => x.kind === 'risk').every((x) => /\b4\b|\b5\b/.test(x.title + x.body)), list.filter((x) => x.kind === 'risk'));
  check('start-up did not ask for permission', (await p.evaluate(() => window.__ln.requests)) === 0);
  check('listens for app open/close (appStateChange)', await p.evaluate(() => typeof window.__ln.appListeners.appStateChange === 'function'));
  // practise now: today's reminders go away
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().markActive(120); });
  await sleep(1500);
  list = await pend();
  const todayKey = await p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; });
  const days = await p.evaluate((l) => l.map((x) => { const d = new Date(x.at); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }), list);
  check('practice: nothing left for today, the ladder restarts tomorrow', list.length > 0 && !days.includes(todayKey) && list.length <= 7, days);
  check('practice is remembered for learning the time (practiceTimes)', await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); return useStore.getState().practiceTimes.length === 1; }));
  // app comes back to the front: rescheduled (same plan)
  const before = await p.evaluate(() => window.__ln.schedules);
  await p.evaluate(() => window.__ln.appListeners.appStateChange({ isActive: true }));
  await sleep(800);
  check('app open (appStateChange) reschedules', (await p.evaluate(() => window.__ln.schedules)) > before);
  // a snooze the learner asked for survives a resync
  await p.evaluate(() => import('/src/lib/notify.ts').then((m) => m.snoozeReminder('Kai')));
  await p.evaluate(() => window.__ln.appListeners.appStateChange({ isActive: false }));
  await sleep(800);
  check('a snooze survives a reschedule', (await pend()).some((x) => x.id === 5110));
  // switch off: all cancelled
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().setSettings({ smartReminders: false }); });
  await sleep(1200);
  check('reminders switched off: everything cancelled', (await pend()).length === 0, await pend());
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().setSettings({ smartReminders: true }); });
  await sleep(1200);
  check('switched on again: scheduled again', (await pend()).length > 0);
  await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ token: '' }); });
  await sleep(1200);
  check('sign-out: everything cancelled', (await pend()).length === 0, await pend());
  check('phone: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close_();
}

// ------------------------------------------------------------------------------------------ [3] server freeze, fake clock
async function serverClock() {
  section('[3] server streak freeze (server/progress.js, fake clock, temp DATA_DIR)');
  const dir = path.join(tmp, 'clock'); fs.mkdirSync(dir);
  process.env.DATA_DIR = dir;
  const P = await import(pathToFileURL(path.join(APP, 'server', 'progress.js')).href);
  const DAY = 86400000;
  const base = Date.parse('2026-01-05T06:30:00Z');             // 12:00 India time
  let n = 0;
  const practise = (mob, day) => P.recordEvent(mob, { id: `s${n++}`, kind: 'session', seconds: 120 }, base + day * DAY);
  const A = '9000000101';
  let out;
  for (let d = 0; d < 6; d++) out = practise(A, d);
  check('6 days in a row: no freeze yet', out.progress.streak === 6 && out.progress.freezes === 0, out.progress);
  out = practise(A, 6);
  check('day 7: one freeze earned', out.progress.streak === 7 && out.progress.freezes === 1, out.progress);
  for (let d = 7; d < 14; d++) out = practise(A, d);
  check('day 14: two freezes', out.progress.streak === 14 && out.progress.freezes === 2, out.progress);
  for (let d = 14; d < 21; d++) out = practise(A, d);
  check('day 21: still two (at most 2 held)', out.progress.streak === 21 && out.progress.freezes === 2, out.progress);
  check('same-day second practice does not earn again', practise(A, 20).progress.freezes === 2);
  // miss day 21, look on day 22 before practising
  let pr = P.progressOf(A, base + 22 * DAY);
  check('missed one day: the streak is still shown (21) and one freeze was used', pr.streak === 21 && pr.freezes === 1, pr);
  check('the saved day is reported (freezeSaved = the missed day)', pr.freezeSaved === P.dayOf(base + 21 * DAY), pr.freezeSaved);
  out = practise(A, 22);
  check('practice after the saved day: streak 22 (the frozen day does not add)', out.progress.streak === 22 && out.progress.freezes === 1, out.progress);
  // miss 3 days with 1 freeze: the streak breaks, the freeze is kept
  out = practise(A, 26);
  check('3 days missed with 1 freeze: the streak starts again at 1, the freeze is kept', out.progress.streak === 1 && out.progress.freezes === 1, out.progress);
  // B: 14 days -> 2 freezes, miss 2 days -> both used, streak kept
  const B = '9000000102';
  for (let d = 0; d < 14; d++) out = practise(B, d);
  out = practise(B, 16);
  check('2 days missed with 2 freezes: both used, streak goes on (15)', out.progress.streak === 15 && out.progress.freezes === 0, out.progress);
  // C: no freezes: a missed day breaks the streak as before
  const C = '9000000103';
  for (let d = 0; d < 3; d++) out = practise(C, d);
  pr = P.progressOf(C, base + 4 * DAY);
  check('no freeze: a missed day breaks the streak as before (shown 0)', pr.streak === 0 && pr.freezes === 0 && pr.freezeSaved === '', pr);
  // earning again after a break
  const D = '9000000104';
  for (let d = 0; d < 7; d++) out = practise(D, d);
  out = practise(D, 10);                                         // 2 missed with 1 freeze: break, keep 1
  for (let d = 11; d < 17; d++) out = practise(D, d);
  check('a new 7-day run after a break earns again (1 kept + 1 = 2)', out.progress.streak === 7 && out.progress.freezes === 2, out.progress);
  const ex = P.exportProgress(A);
  check('export holds the freezes and the frozen days', ex && ex.freezes === 1 && Array.isArray(ex.frozenDays) && ex.frozenDays.length === 1 && !('tickets' in ex), ex && { freezes: ex.freezes, frozenDays: ex.frozenDays });
  await P.eraseProgress(A);
  check('erase removes the record (freezes too)', P.exportProgress(A) === null);
}

// ------------------------------------------------------------------------------------------ [4] server over HTTP
async function serverHttp() {
  section('[4] server over HTTP (port 8886)');
  const a = await account();
  let r = await http('GET', '/api/progress', null, a.token);
  check('GET /api/progress has freezes 0 and freezeSaved ""', r.status === 200 && r.json.freezes === 0 && r.json.freezeSaved === '', r.json);
  r = await http('POST', '/api/progress/event', { id: 'rem-1', kind: 'session', seconds: 120 }, a.token);
  check('a session still earns XP and starts the streak', r.status === 200 && r.json.gained > 0 && r.json.progress.streak === 1 && r.json.progress.freezes === 0, r.json);
  r = await http('GET', '/api/account/export', null, a.token);
  check('export still works and includes the progress record with freezes', r.status === 200 && r.json.progress && r.json.progress.freezes === 0 && Array.isArray(r.json.progress.frozenDays), r.json.progress);
  r = await http('POST', '/api/account/delete', {}, a.token);
  check('account delete still works', r.status === 200, r);
  const files = fs.readdirSync(path.join(tmp, 'data')).filter((f) => f.startsWith('progress.json'));
  const left = files.some((f) => fs.readFileSync(path.join(tmp, 'data', f), 'utf8').includes(a.mobile));
  check('the deleted number is not in progress.json any more', !left, files);
}

/** In-app navigation without a reload (react-router listens to popstate). */
async function spaGo(p, route) { await p.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, route); await sleep(1500); }

// ------------------------------------------------------------------------------------------ [5] Profile UI
async function profileUi() {
  section('[5] Profile UI (Vite 8887)');
  for (const [lang, theme, width] of [['en', 'light', 390], ['en', 'dark', 360], ['hi', 'light', 360], ['hi', 'dark', 390]]) {
    const acct = await account();                               // a fresh person each time: an earlier run's cloud copy cannot change the language
    const p = await page({ width });
    await openApp(p, { token: acct.token, onboarded: true, guest: false, name: 'Asha', phone: acct.mobile, micGranted: true, companionId: 'kai', explainLang: lang, xpImported: true, settings: { smartReminders: true, theme } }, '/settings');
    const tag = `${lang} ${theme} ${width}px`;
    const L = lang === 'hi'
      ? { smart: 'स्मार्ट रिमाइंडर', streak: 'लगातार अभ्यास की याद', time: 'रिमाइंडर का समय', eight: 'शाम 8:00', chosen: 'हर दिन शाम 8:00', freeze: 'स्ट्रीक फ़्रीज़', two: '2 में से 2 तैयार', auto: 'अपने-आप' }
      : { smart: 'Smart reminders', streak: 'Streak reminder', time: 'Reminder time', eight: '8:00 PM', chosen: 'Every day at 8:00 PM', freeze: 'Streak freezes', two: '2 of 2 ready', auto: 'Auto: 7:00 PM' };
    const txt = () => p.evaluate(() => (document.querySelector('[data-testid=reminders]')?.innerText || '').replace(/\s+/g, ' '));
    let t = await txt();
    check(`${tag}: Reminders section with switch, streak switch, time row (auto 7 PM) and freezes`, t.includes(L.smart) && t.includes(L.streak) && t.includes(L.time) && t.includes(L.auto) && t.includes(L.freeze), t);
    const progress = await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); return useStore.getState().progress; });
    check(`${tag}: the freeze count comes from the server (0)`, progress && progress.freezes === 0 && (await p.$eval('[data-testid=freeze-count]', (e) => e.getAttribute('data-n')).catch(() => null)) === '0', progress && progress.freezes);
    const savedDay = new Date(Date.now() + 5.5 * 3600e3 - 86400e3).toISOString().slice(0, 10);
    await p.evaluate(async (d) => { const { useStore } = await import('/src/lib/store.ts'); const s = useStore.getState(); s.set({ progress: { ...s.progress, freezes: 2, freezeSaved: d } }); }, savedDay);
    await sleep(300);
    t = await txt();
    check(`${tag}: freezes 2 shown as "${L.two}" with the saved-day line`, t.includes(L.two) && (lang === 'hi' ? /फ़्रीज़ ने/.test(t) : /A freeze saved your streak on/.test(t)), t);
    // time picker
    await p.evaluate((label) => [...document.querySelectorAll('[data-testid=reminders] button')].find((b) => b.innerText.includes(label))?.click(), L.time);
    await sleep(700);
    const opts = await p.$$eval('[role=radiogroup] button[data-time]', (bs) => bs.map((b) => b.getAttribute('data-time')));
    check(`${tag}: time sheet offers Auto + 11 times, none in quiet hours`, opts.length === 12 && opts[0] === '' && opts.slice(1).every((x) => x >= '07:00' && x <= '21:30'), opts);
    await p.$eval('[role=radiogroup] button[data-time="20:00"]', (b) => b.click());
    await sleep(400);
    const chosen = await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); return useStore.getState().settings.remindTime; });
    check(`${tag}: tapping 8 PM saves 20:00`, chosen === '20:00', chosen);
    const fits = await p.evaluate(() => { const g = document.querySelector('[role=radiogroup]'); return [...g.querySelectorAll('button')].every((b) => b.scrollWidth <= b.clientWidth + 1) && g.getBoundingClientRect().right <= innerWidth + 1; });
    check(`${tag}: time buttons fit (no cut text)`, fits);
    await p.screenshot({ path: path.join(SHOTS, `time-${lang}-${theme}-${width}.png`) });
    await p.evaluate((done) => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === done)?.click(), lang === 'hi' ? 'हो गया' : 'Done');
    await sleep(600);
    t = await txt();
    check(`${tag}: the row now says "${L.chosen}"`, t.includes(L.chosen), t);
    // switch off hides the two rows
    await p.$eval(`button[role=switch][aria-label="${L.smart}"]`, (b) => b.click());
    await sleep(500);
    t = await txt();
    const off = await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); return useStore.getState().settings.smartReminders; });
    check(`${tag}: switch off saves it and hides the streak and time rows`, off === false && !t.includes(L.streak) && !t.includes(L.time), t);
    await p.$eval(`button[role=switch][aria-label="${L.smart}"]`, (b) => b.click());
    await sleep(500);
    await p.$eval(`button[role=switch][aria-label="${L.streak}"]`, (b) => b.click());
    await sleep(300);
    check(`${tag}: streak reminder switch saves false`, (await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); return useStore.getState().settings.streakReminder; })) === false);
    const wide = await p.evaluate(() => { const sec = document.querySelector('[data-testid=reminders]'); const els = [...sec.querySelectorAll('*')]; return { page: document.documentElement.scrollWidth, over: els.filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length }; });
    check(`${tag}: nothing wider than the screen`, wide.page <= width && wide.over === 0, wide);
    await p.evaluate(() => document.querySelector('[data-testid=reminders] > *').scrollIntoView({ block: 'center' }));
    await sleep(300);
    await p.screenshot({ path: path.join(SHOTS, `profile-${lang}-${theme}-${width}.png`) });
    check(`${tag}: no console errors`, p.errs.length === 0, p.errs.join(' | '));
    await p.close_();
  }

  // adult vs minor wording in the sign-out and delete sheets
  for (const minor of [false, true]) {
    const acct = await account();
    const p = await page({ width: 360 });
    await openApp(p, { token: acct.token, onboarded: true, guest: false, name: 'Asha', phone: acct.mobile, micGranted: true, companionId: 'kai', xpImported: true, settings: { smartReminders: true } }, '/settings');
    if (minor) { await p.evaluate(async () => { const { useStore } = await import('/src/lib/store.ts'); useStore.getState().set({ ageGate: true, ageBand: '13-17' }); }); await sleep(400); }
    const tag = minor ? 'minor' : 'adult';
    const t = await p.evaluate(() => (document.querySelector('[data-testid=reminders]')?.innerText || '').replace(/\s+/g, ' '));
    check(`${tag}: evening row says ${minor ? '"Evening reminder" (no streak wording)' : '"Streak reminder"'}`, minor ? t.includes('Evening reminder') && !/streak reminder/i.test(t) : t.includes('Streak reminder'), t);
    await p.evaluate(() => [...document.querySelectorAll('[data-testid=reminders] button')].find((b) => b.innerText.includes('Reminder time'))?.click());
    await sleep(700);
    const opts = await p.$$eval('[role=radiogroup] button[data-time]', (bs) => bs.map((b) => b.getAttribute('data-time')));
    const note = await p.evaluate(() => document.body.innerText.includes('8:30 PM and before 7 AM'));
    check(`${tag}: time options ${minor ? 'end at 20:30, quiet-hours note says 8:30 PM' : 'go to 21:30'}`, minor ? opts[opts.length - 1] === '20:30' && !opts.includes('21:00') && note : opts[opts.length - 1] === '21:30' && !note, opts);
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Done')?.click());
    await sleep(600);
    await spaGo(p, '/profile');                                   // Phase 2: sign-out stays on Profile, the rest is in Settings
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^Sign out\s*Removes your data/.test(b.innerText.trim()))?.click());
    await sleep(900);
    let sheet = await p.evaluate(() => [...document.querySelectorAll('[role=dialog]')].map((d) => d.innerText).join(' ').replace(/\s+/g, ' '));
    check(`${tag}: sign-out sheet ${minor ? 'does not mention a community name' : 'mentions the community name'}`, /Kept on your account/.test(sheet) && (minor ? !/community name/i.test(sheet) : /community name/i.test(sheet)), sheet.slice(0, 400));
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Stay')?.click());
    await sleep(700);
    await spaGo(p, '/settings');
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Delete my account'))?.click());
    await sleep(900);
    sheet = await p.evaluate(() => [...document.querySelectorAll('[role=dialog]')].map((d) => d.innerText).join(' ').replace(/\s+/g, ' '));
    check(`${tag}: delete sheet ${minor ? 'does not mention the leaderboard' : 'mentions the leaderboard'}`, /Deleted for good/.test(sheet) && (minor ? !/leaderboard/i.test(sheet) : /leaderboard/i.test(sheet)), sheet.slice(0, 400));
    check(`${tag}: no console errors`, p.errs.length === 0, p.errs.join(' | '));
    await p.close_();
  }
}

// ------------------------------------------------------------------------------------------ run
try {
  await startAll();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-first-run'] });
  await pureRules();
  await phone();
  await serverClock();
  await serverHttp();
  await profileUi();
} catch (e) {
  failed++; console.log('CRASH', e && e.stack || e);
} finally {
  try { await browser?.close(); } catch { /* closed */ }
  stopAll();
}
console.log(`\nScreenshots: ${SHOTS}`);
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
