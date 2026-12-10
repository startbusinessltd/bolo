// Bolo v8 QA (Phase 2 "simpler and faster"): the newly translated screens, the Settings screen and the Connect tab,
// in headless Edge at 360 px, Hindi and English, light and dark.
//   node qa/v8-phase2-ui.mjs            (--only=/settings,/profile to limit the routes)
// Starts its own API on 8905 (temp data, no AI/SMS keys) and Vite on 8906, and stops both at the end.
// Per screen: it opens, shows Devanagari in Hindi, no raw locale key, no "[i18n] missing" warning, no console/page error,
// nothing wider than the 360 px screen; the longest left-over English lines are printed (info, not a failure).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8905, WEB_PORT = 8906;
const WEB = `http://127.0.0.1:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-p2ui-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 700)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);

const kids = []; let cfgFile = '';
async function startAll() {
  const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
  kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, MOD_WEBHOOK_URL: '', OPS_WEBHOOK_URL: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', AGE_GATE: '1' }, stdio: 'ignore' }));
  cfgFile = path.join(APP, 'node_modules', '.bolo-p2ui-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)}, ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500 && (await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error('servers did not start (ports 8905/8906 busy?)');
}
function stopAll() { for (const k of kids) { try { k.kill(); } catch { /* gone */ } } try { fs.unlinkSync(cfgFile); } catch { /* gone */ } }
async function account(mobile) {
  const s = await (await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) })).json();
  const v = await (await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) })).json();
  if (!v.token) throw new Error('no token ' + JSON.stringify(v));
  return { mobile, token: v.token };
}
async function setAge(token, year) {
  return (await fetch(`${API}/api/me/age`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ year, month: 1 }) })).status;
}

const IGNORE = /Unimplemented|not implemented|BoloTheme|BoloAutofill|favicon|\[vite\]|DevTools|Download the React|Failed to load resource|ERR_CONNECTION|net::|WebSocket|navigator\.vibrate/i;
let browser;
async function page(dark) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: 360, height: 780, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
  p.errs = []; p.i18n = [];
  p.on('pageerror', (e) => { if (!IGNORE.test(e.message)) p.errs.push('pageerror ' + e.message.slice(0, 200)); });
  p.on('console', (m) => { const t = m.text(); if (/\[i18n\]/.test(t)) p.i18n.push(t.slice(0, 160)); else if (m.type() === 'error' && !IGNORE.test(t)) p.errs.push('console ' + t.slice(0, 200)); });
  p.close_ = () => ctx.close();
  return p;
}
async function openApp(p, state, to) {
  await p.goto(WEB + '/welcome', { waitUntil: 'domcontentloaded' });
  await p.evaluate((st) => localStorage.setItem('bolo-v1', JSON.stringify({ state: st, version: 0 })), state);
  await p.goto(WEB + to, { waitUntil: 'domcontentloaded' });
  await p.waitForNetworkIdle({ idleTime: 700, timeout: 15000 }).catch(() => {});
  await sleep(900);
}
/** What the screen shows: text, Devanagari count, raw keys, overflow, English-only lines. */
const look = () => {
  const main = document.querySelector('#stage') || document.body;
  const text = main.innerText || '';
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  const KEY = /\b(live|recap|callroom|callparts|incoming|explain|progress|rewards|timeline|celebration|membership|plan|explore|galaxy|story|storyplayer|scenariobrief|gamearena|exgames|quiz|quizresult|tutor|vocab|voices|companion|settings|profile|reminders|minor|connect)\.[a-z][A-Za-z]+(\.[A-Za-z]+)*\b/;
  const wide = [...main.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('.overflow-x-auto, .no-scrollbar, [aria-hidden="true"]'); }).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)} right=${Math.round(e.getBoundingClientRect().right)}`);
  const english = lines.filter((l) => /[A-Za-z]{3,}.*\s[A-Za-z]{3,}/.test(l) && !/[\u0900-\u097F]/.test(l)).sort((a, b) => b.length - a.length).slice(0, 4);
  return { path: location.pathname, deva: (text.match(/[\u0900-\u097F]/g) || []).length, raw: lines.filter((l) => KEY.test(l)).slice(0, 3), pageWide: document.documentElement.scrollWidth > innerWidth + 1, wide: wide.slice(0, 3), english, len: text.length };
};

const ROUTES = [
  ['/settings', 'Settings'], ['/profile', 'Profile'], ['/explore', 'Explore'], ['/galaxy', 'Galaxy'], ['/story', 'Story'], ['/scenario/interview', 'ScenarioBrief'],
  ['/game/wordchain', 'GameArena'], ['/progress', 'Progress'], ['/rewards', 'Rewards'], ['/timeline', 'Timeline'], ['/plan', 'Plan'], ['/membership', 'Membership'],
  ['/tutor', 'Tutor'], ['/vocab', 'Vocab'], ['/voices', 'VoiceSelect'], ['/companion/kai', 'CompanionProfile'], ['/quiz/vocab', 'Quiz'], ['/call', 'IncomingCall'],
  ['/recap/s1', 'Recap'], ['/community', 'Connect tab'], ['/games', 'Games'],
].filter(([r]) => !only.length || only.includes(r));

try {
  await startAll();
  browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-first-run', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const adult = await account('9000058101');
  check('adult account: age set (18+)', [200, 204].includes(await setAge(adult.token, 1995)));
  const now = Date.now();
  const base = { token: adult.token, onboarded: true, guest: false, name: 'Asha', phone: adult.mobile, micGranted: true, companionId: 'kai', xpImported: true, xp: 340, streak: 3,
    learnLang: 'en', settings: { smartReminders: true },
    sessions: [{ id: 's1', date: now - 3600e3, seconds: 360, kind: 'chat', topic: 'Free talk', companionId: 'kai', xp: 40, credited: 40,
      transcript: [{ role: 'assistant', content: 'Hi Asha, how was your day?' }, { role: 'user', content: 'It was good, I go to office.', correction: { wrong: 'I go to office', right: 'I went to the office', note: 'past tense' } }],
      fixes: [{ wrong: 'I go to office', right: 'I went to the office', note: 'past tense' }], scores: { fluency: 70, grammar: 62, pronunciation: 74 }, words: [{ word: 'commute', meaning: 'daily trip to work' }] }] };

  const enUser = await account('9000058103');
  check('English account: age set (18+)', [200, 204].includes(await setAge(enUser.token, 1995)));
  const baseEn = { ...base, token: enUser.token, phone: enUser.mobile };
  for (const [lang, dark] of [['hi', false], ['hi', true], ['en', false]]) {
    section(`${lang === 'hi' ? 'Hindi' : 'English'}, ${dark ? 'dark' : 'light'}, 360 px`);
    const p = await page(dark);
    // a fresh account per language: the server keeps each account's languages and would override the local choice
    const who = lang === 'hi' ? adult : enUser;
    for (const [route, name] of ROUTES) {
      p.errs.length = 0; p.i18n.length = 0;
      await openApp(p, { ...base, token: who.token, phone: who.mobile, explainLang: lang }, route);
      const l = await p.evaluate(look);
      const tag = `${name} (${route}) ${lang}${dark ? ' dark' : ''}`;
      const ok = l.len > 20 && !l.raw.length && !l.pageWide && !l.wide.length && !p.errs.length && !p.i18n.length && (lang === 'en' || l.deva >= 20);
      check(`${tag}: opens, ${lang === 'hi' ? 'in Hindi, ' : ''}no raw keys, fits 360 px, no errors`, ok, { path: l.path, deva: l.deva, raw: l.raw, wide: l.wide, pageWide: l.pageWide, errs: p.errs.slice(0, 2), i18n: p.i18n.slice(0, 2) });
      if (lang === 'hi' && !dark && l.english.length) console.log(`      info: English left on ${name}: ${l.english.map((x) => JSON.stringify(x.slice(0, 70))).join(' | ')}`);
      await p.screenshot({ path: path.join(SHOTS, `${name.replace(/\W+/g, '-')}-${lang}${dark ? '-dark' : ''}.png`) });
    }
    await p.close_();
  }

  if (!only.length || only.includes('/settings')) {
    section('Settings: reached from Profile, Profile is short');
    const p = await page(false);
    await openApp(p, { ...baseEn, explainLang: 'en' }, '/profile');
    await p.waitForFunction(() => ((document.querySelector('#stage') || document.body).innerText || '').length > 300, { timeout: 30000 }).catch(() => {});
    if (process.env.QA_DEBUG) console.log('DEBUG', await p.evaluate(() => ({ path: location.pathname, stage: !!document.querySelector('#stage'), body: document.body.innerText.slice(0, 3000) })));
    const prof = await p.evaluate(() => (document.querySelector('#stage') || document.body).innerText);
    check('Profile no longer holds the preferences (voice speed, reminders, theme, app language, delete account)', !/Voice speed|Smart reminders|App language|Delete my account|System status/.test(prof), prof.slice(0, 300));
    check('Profile keeps Edit profile, progress, rewards, identity, privacy, sign out', /Edit profile/.test(prof) && /Progress/.test(prof) && /Achievements/.test(prof) && /Privacy/.test(prof) && /Sign out/.test(prof), prof.slice(0, 300));
    await p.click('[data-testid=open-settings]'); await sleep(1500);
    const at = await p.evaluate(() => location.pathname);
    await p.waitForFunction(() => ((document.querySelector('#stage') || document.body).innerText || '').length > 300, { timeout: 30000 }).catch(() => {});
    const st = await p.evaluate(() => (document.querySelector('#stage') || document.body).innerText);
    check('tap "Settings" on Profile opens /settings', at === '/settings', at);
    check('Settings has correction style, voice speed, experience, reminders, languages, data, about', /How should Kai correct you/i.test(st) && /Voice speed/i.test(st) && /Smart reminders/.test(st) && /App language/.test(st) && /Delete my account/.test(st) && /About Bolo/i.test(st), st.slice(0, 400));
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Back')?.click()); await sleep(1200);
    check('Back from Settings returns to Profile', (await p.evaluate(() => location.pathname)) === '/profile');
    await p.close_();
  }

  if (!only.length || only.includes('/community')) {
    section('Bottom nav: "Call" is now "Connect"; a 13-17 account gets the Kai call');
    const p = await page(false);
    await openApp(p, { ...base, explainLang: 'hi' }, '/home');
    const navHi = await p.evaluate(() => document.querySelector('nav')?.innerText || '');
    check('Hindi nav says "लोगों से बात" (no "Call")', /लोगों से बात/.test(navHi) && !/\bCall\b/.test(navHi), navHi);
    await openApp(p, { ...baseEn, explainLang: 'en' }, '/home');
    const navEn = await p.evaluate(() => document.querySelector('nav')?.innerText || '');
    check('English nav says "Connect"', /Connect/.test(navEn) && !/^Call$/m.test(navEn), navEn);
    await p.close_();
    const teen = await account('9000058102');
    check('teen account: age set (13-17)', [200, 204].includes(await setAge(teen.token, 2011)));
    { // a parent's consent through the real routes (devCode, no SMS; test number only)
      const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${teen.token}` };
      const c = await (await fetch(`${API}/api/me/consent/send`, { method: 'POST', headers: H, body: JSON.stringify({ parentMobile: '9000058199', declared: true, parentBirthYear: 1980 }) })).json();
      const v = await (await fetch(`${API}/api/me/consent/verify`, { method: 'POST', headers: H, body: JSON.stringify({ code: c.devCode, textVersion: '2026-12-v2' }) })).json();
      check('teen account: parent consent given', v.age?.consent === 'given', v.age);
    }
    const q = await page(false);
    await openApp(q, { ...base, token: teen.token, phone: teen.mobile, ageGate: true, ageBand: '13-17', explainLang: 'en' }, '/community');
    const tx = await q.evaluate(() => (document.querySelector('#stage') || document.body).innerText);
    check('teen Connect tab: Kai call card, never strangers', !!(await q.$('[data-testid=minor-kai-call]')) && /Never with strangers/.test(tx), tx.slice(0, 300));
    await q.click('[data-testid=minor-kai-call]'); await sleep(1500);
    check('teen: tapping the Kai card opens the call (/live)', (await q.evaluate(() => location.pathname)) === '/live');
    await openApp(q, { ...base, token: teen.token, phone: teen.mobile, ageGate: true, ageBand: '13-17', explainLang: 'en' }, '/home');
    const navTeen = await q.evaluate(() => document.querySelector('nav')?.innerText || '');
    check('teen nav: the tab says "Call Kai" (only the tutor call), not "Connect"', /Call Kai/.test(navTeen) && !/Connect/.test(navTeen), navTeen);
    await q.close_();
  }

  if (!only.length || only.includes('/permission')) {
    section('Shorter setup: language, goal, mic, then the first talk with Kai');
    const p = await page(false);
    const newbie = await account('9000058105');                    // a new account: the server knows nothing set up yet
    check('new account: age set (18+)', [200, 204].includes(await setAge(newbie.token, 1995)));
    await openApp(p, { ...base, token: newbie.token, phone: newbie.mobile, onboarded: false, dna: undefined, sessions: [], explainLang: 'en' }, '/goal');
    await p.goto(WEB + '/permission', { waitUntil: 'domcontentloaded' });   // the goal step stays behind it in the history, as after a tap
    await p.waitForFunction(() => [...document.querySelectorAll('span[aria-hidden]')].some((e) => /^\d\/\d$/.test(e.textContent)), { timeout: 30000 }).catch(() => {});
    const bar = await p.evaluate(() => [...document.querySelectorAll('span[aria-hidden]')].map((e) => e.textContent).find((x) => /^\d\/\d$/.test(x)) || '');   // the app may open in Hindi for a new account
    if (process.env.QA_DEBUG) console.log('DEBUG2', await p.evaluate(() => location.pathname + ' :: ' + document.body.innerText.slice(0, 400)), p.errs);
    check('Permission is step 3 of 3', bar === '3/3', bar);
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Turn on microphone|माइक चालू करें/.test(b.textContent))?.click());
    await sleep(2500);
    const after = await p.evaluate(() => ({ path: location.pathname, onboarded: JSON.parse(localStorage.getItem('bolo-v1') || '{}').state?.onboarded }));
    check('mic on: straight into the first talk (/live), set up done (no level check, tutor, times, identity first)', after.path === '/live' && after.onboarded === true, after);
    await p.goBack().catch(() => {}); await sleep(2000);
    check('Back from the first talk does not reopen setup (lands on Home)', (await p.evaluate(() => location.pathname)) === '/home', await p.evaluate(() => location.pathname));
    for (const r of ['/language', '/goal', '/permission']) {
      await p.goto(WEB + r, { waitUntil: 'domcontentloaded' }); await sleep(2500);
      check(`set up: ${r} sends to Home`, (await p.evaluate(() => location.pathname)) === '/home', await p.evaluate(() => location.pathname));
    }
    await p.goto(WEB + '/goal?later=1', { waitUntil: 'domcontentloaded' }); await sleep(2500);
    check('set up: /goal?later=1 still opens on purpose', (await p.evaluate(() => location.pathname)) === '/goal');
    await p.close_();

    const r = await page(false);
    await openApp(r, { ...baseEn, explainLang: 'en' }, '/recap/s1');
    await sleep(1500);
    const first = await r.evaluate(() => document.querySelector('[data-testid=later-nudge]')?.getAttribute('data-later'));
    check('recap after a talk asks the next setup question: level check first', first === 'level', first);
    await r.evaluate(() => [...document.querySelectorAll('[data-testid=later-nudge] button')].find((b) => /Not now/.test(b.textContent))?.click());
    await sleep(600);
    check('"Not now" hides it', !(await r.$('[data-testid=later-nudge]')));
    await openApp(r, { ...baseEn, explainLang: 'en' }, '/recap/s1'); await sleep(1500);
    const second = await r.evaluate(() => document.querySelector('[data-testid=later-nudge]')?.getAttribute('data-later'));
    check('next talk: the next question (tutor), the level one does not come back', second === 'tutor', second);
    await r.evaluate(() => document.querySelector('[data-testid=later-nudge] button')?.click()); await sleep(1500);
    check('tap it: opens the tutor choice', (await r.evaluate(() => location.pathname)) === '/companion');
    await r.close_();
  }
} catch (e) {
  check('suite ran to the end', false, String(e?.stack || e).slice(0, 600));
} finally {
  try { await browser?.close(); } catch { /* */ }
  stopAll();
  console.log(`\nscreenshots: ${SHOTS}`);
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
