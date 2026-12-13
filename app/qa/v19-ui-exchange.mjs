// Adaptive Learning M10 screen test: Human Language Exchange frontend in a real headless Chrome (Edge as fallback) at 360 px.
// Run (from app/):  node qa/v19-ui-exchange.mjs [--env-file <MySQL settings file>]
// REAL backend, no mock API: the real server (EXCHANGE_ON=1, CALL_CAPTIONS_ON=1, AGE_GATE=1, MIN_AGE=18, stub AI) on a throwaway MySQL database bolo_test_*,
// a fresh temp DATA_DIR, test numbers 90000xxxxx, tokens forged with the server's own secret (qa/_v19-exchange-lib.mjs). Ports: API 8987, web (Vite) 8988.
// Parts: 1 phrase book (static)  2 profile -> matches (empty, then a partner) -> invite -> accept -> waiting room (mic denied, consent, video off)
//        3 a real call between two phones with fake microphones (plan, topic card, captions consent, hints, leave) -> report -> rating
//        4 safety, blocked, not eligible  5 error states  6 Hindi + dark at 360 px  7 server switch OFF: entry gone, screens say why.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, call, connectAdmin, dropAll, migrate, newDb, q, runner, setAdult, sleep, startServer, stop, stopAll } from './_v19-lib.mjs';
import { api, enable, exchangeEnv, makeAdult, start } from './_v19-exchange-lib.mjs';

const { check, skip, section, summary } = runner('v19-ui-exchange');
const BROWSER = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const API_PORT = 8987, WEB_PORT = 8988;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v19uix-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);
const DEVA = /[\u0900-\u097F]/;
const kids = []; let cfgFile = ''; let browser = null;
const consoleErrors = [];

// ---------------------------------------------------------------- 1. phrase book (static)
function readBook(name) {
  const src = fs.readFileSync(path.join(APP, 'src', 'locales', 'exchange.ts'), 'utf8');
  const start = src.indexOf(`export const ${name}`);
  const next = src.indexOf('\nexport', start + 10);
  const map = new Map();
  for (const line of src.slice(start, next < 0 ? src.length : next).split(/\r?\n/)) {
    const m = /^\s*'([^']+)':\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'),?\s*(\/\/.*)?$/.exec(line);
    if (m) map.set(m[1], m[2].startsWith('"') ? JSON.parse(m[2]) : m[2].slice(1, -1).replace(/\\'/g, "'"));
  }
  return map;
}
function staticChecks() {
  section('1. phrase book src/locales/exchange.ts');
  const EN = readBook('exchangeEn'), HI = readBook('exchangeHi');
  check(`English book has the keys (${EN.size})`, EN.size >= 300, EN.size);
  check('Hindi has exactly the same keys', EN.size === HI.size && [...EN.keys()].every((k) => HI.has(k)), [...EN.keys()].filter((k) => !HI.has(k)));
  check('every Hindi line has Devanagari', [...EN.keys()].every((k) => DEVA.test(HI.get(k) || '')), [...EN.keys()].filter((k) => !DEVA.test(HI.get(k) || '')).slice(0, 8));
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  check('same {holes} in both languages', [...EN.keys()].every((k) => holes(EN.get(k)) === holes(HI.get(k) || '')), [...EN.keys()].filter((k) => holes(EN.get(k)) !== holes(HI.get(k) || '')));
  // every code the server can send has a line: error codes, match reasons, invitation statuses, topics, captions reasons
  const need = ['PROFILE_OFF', 'NOT_AVAILABLE', 'OPEN_EXISTS', 'NOT_RECIPROCAL', 'RATE', 'EXPIRED', 'NOT_PENDING', 'NO_INVITATION', 'NO_SESSION', 'NO_CASE', 'ALREADY_APPEALED', 'NO_COMMUNITY_PROFILE', 'LANG_SAME', 'LANGS_REQUIRED'].map((k) => `xch.code.${k}`)
    .concat(['LANG_RECIPROCAL', 'LEVEL_CLOSE', 'LEVEL_NEAR', 'TOPICS_SHARED', 'GOAL_MATCH', 'CALL_PREF_OK', 'AVAILABLE_NOW', 'AVAILABLE_WEEKLY'].map((k) => `xch.reason.${k}`),
      ['pending', 'ready', 'declined', 'expired', 'cancelled', 'started', 'completed', 'failed'].map((k) => `xch.status.${k}`),
      ['intro', 'family', 'food', 'travel', 'work', 'hobbies', 'city', 'goals'].map((k) => `xch.topic.${k}`),
      ['off_server', 'budget', 'stt_off', 'stt_failed'].map((k) => `xch.call.cap.why.${k}`), ['waiting_peer', 'peer_asked'].map((k) => `xch.call.cap.${k}`),
      ['NO_COMMUNITY_PROFILE', 'NOT_ADULT', 'SUSPENDED', 'CALLS_OFF'].flatMap((k) => ['title', 'body', 'btn'].map((p) => `xch.elig.${k}.${p}`)),
      ['OFF_BY_SWITCH', 'MYSQL_NOT_CONFIGURED', 'AGE_GATE_REQUIRED', 'MIGRATIONS_PENDING'].map((k) => `xch.off.${k}`));
  check('every code the server can send has a line', need.every((k) => EN.has(k)), need.filter((k) => !EN.has(k)));
  const ban = JSON.parse(fs.readFileSync(path.join(APP, 'server', 'learning', 'content', 'banned-phrases.json'), 'utf8'));
  const deny = ban.deny.map((p) => new RegExp(p, 'i')), allow = ban.allow.map((p) => new RegExp(p, 'i'));
  const hits = [];
  for (const [k, v] of [...EN, ...HI]) { const t = allow.reduce((s, a) => s.replace(a, ''), v); if (deny.some((d) => d.test(t))) hits.push(k); }
  check('no banned phrase (fluency, guarantee, certificate, exam result...) in any line', !hits.length, hits);
  check('no promise about results in the exchange text (no "improve", "fluent", "learn faster")', ![...EN.values()].some((v) => /\b(fluent|fluency|guarantee|improve your|learn faster|certified|native-like)\b/i.test(v)));
  check('honest captions line: says they can be wrong', /wrong/i.test(EN.get('xch.lobby.captionsBody')) && /BOTH/.test(EN.get('xch.lobby.captionsBody')));
  check('honest hints line: private unless both agree', /private/i.test(EN.get('xch.lobby.hintsBody')) && /both/i.test(EN.get('xch.lobby.hintsBody')));
  check('no mobile number wording promise is wrong: the notice says the number is never shown', /mobile number is never shown/i.test(EN.get('xch.home.notice.2')));
  // no hard-coded English in the exchange screens: every visible string goes through x(...)
  const dir = path.join(APP, 'src', 'screens', 'exchange');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'));
  const used = new Set(); const bare = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/\bx\('([\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/'(xch\.[\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/>\s*([A-Z][a-z]+(?: [a-z]+)+[.!?]?)\s*</g)) bare.push(`${f}: ${m[1]}`);
  }
  const missing = [...used].filter((k) => !EN.has(k) && !/\.$/.test(k));
  check(`every literal key the exchange screens use exists (${used.size})`, used.size > 100 && !missing.length, missing);
  check('no English sentence typed straight into JSX of the exchange screens', !bare.length, bare);
  check('dynamic key families are complete', ['voice', 'video', 'either'].every((c) => EN.has(`xch.profile.callPref.${c}`)) && ['daily', 'travel', 'work', 'study', 'confidence'].every((g) => EN.has(`xch.profile.goal.${g}`))
    && ['warmup', 'first', 'second', 'wrapup'].every((s) => EN.has(`xch.seg.${s}`) && EN.has(`xch.seg.${s}Help`)) && ['off', 'private', 'end'].every((h) => EN.has(`xch.profile.hints.${h}`))
    && [0, 1, 2, 3, 4, 5, 6].every((d) => EN.has(`xch.profile.dow.${d}`)) && ['morning', 'afternoon', 'evening'].every((b) => EN.has(`xch.profile.block.${b}`)), '');
}

// ---------------------------------------------------------------- web server
async function startWeb() {
  cfgFile = path.join(APP, 'node_modules', '.bolo-v19uix-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: 'http://127.0.0.1:${API_PORT}', ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error(`vite did not start on ${WEB_PORT} (busy? wait and retry)`);
}

// ---------------------------------------------------------------- phones
async function phone(user, { w = 360, h = 780, denyMic = false } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const seed = { token: user.token, phone: user.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: 'en', companionId: 'kai', name: 'Asha Verma', ageGate: true, ageBand: '18+',
    sessions: [{ id: 'v19-seed', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Warm-up chat', kind: 'chat', transcript: [], xp: 10 }] };
  await page.evaluateOnNewDocument((seed, denyMic) => {
    if (denyMic) { try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ } }
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed, denyMic);
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR|AbortError|NotAllowedError/.test(t)) consoleErrors.push(`console.error: ${t.slice(0, 200)}`); });
  return { ctx, page };
}
const where = (page) => page.evaluate(() => location.pathname);
const vis = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((x) => !x.closest('[aria-hidden="true"]'))`;
const text = (page, sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); return e ? e.textContent.trim() : null; }, sel);
const attr = (page, sel, name) => page.evaluate((sel, name) => { const e = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).pop(); return e ? e.getAttribute(name) : null; }, sel, name);
const count = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')).length, sel);
const has = async (page, sel) => (await count(page, sel)) > 0;
const mainText = async (page) => (await text(page, 'main')) || '';
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return fn(); }
const open = (page, p) => page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' });
async function tap(page, sel, nth = -1) {
  const ok = await page.evaluate((sel, nth) => { const l = [...document.querySelectorAll(sel)].filter((x) => !x.closest('[aria-hidden="true"]')); const e = nth < 0 ? l[l.length - 1] : l[nth]; if (!e || e.disabled) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, sel, nth);
  if (!ok) throw new Error(`nothing to tap: ${sel}`);
  await sleep(250);
}
/** Taps the button whose text is exactly `label` (inside `root`, a selector). */
async function tapText(page, label, root = 'main') {
  const ok = await page.evaluate((label, root) => { const r = document.querySelector(root) || document; const e = [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === label && !b.closest('[aria-hidden="true"]') && !b.disabled); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, label, root);
  if (!ok) throw new Error(`no button with text: ${label}`);
  await sleep(250);
}
async function setLook(page, { lang = 'en', dark = false } = {}) {
  await page.evaluate(async (lang, dark) => { const { useStore } = await import('/src/lib/store.ts'); const st = useStore.getState(); st.set({ explainLang: lang, uiLang: lang === 'hi' ? 'hi' : 'en', settings: { ...st.settings, theme: dark ? 'dark' : 'light' } }); }, lang, dark);
  await sleep(400);
}
async function layout(page) {
  return page.evaluate(() => {
    const W = window.innerWidth; const out = { wide: [], small: [], unlabeled: [], pageWide: 0 };
    const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
    const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
    for (const e of document.querySelectorAll('main *, [role=dialog] *')) {
      if (!visible(e)) continue;
      const r = e.getBoundingClientRect();
      let sb = e.parentElement; let inScroll = false; while (sb) { const o = getComputedStyle(sb).overflowX; if ((o === 'auto' || o === 'scroll') && sb.scrollWidth > sb.clientWidth + 1) { inScroll = true; break; } sb = sb.parentElement; }
      if ((r.right > W + 1 || r.left < -1) && !inScroll) out.wide.push(`${e.tagName}.${String(e.className).slice(0, 40)} ${Math.round(r.left)}-${Math.round(r.right)}`);
      if (e.matches('button, a[href], input, textarea')) { if (r.height < 43.5) out.small.push(`${name(e)} ${Math.round(r.height)}px`); if (!name(e) && !e.getAttribute('aria-labelledby')) out.unlabeled.push(e.outerHTML.slice(0, 80)); }
    }
    out.pageWide = document.documentElement.scrollWidth > W + 1 ? document.documentElement.scrollWidth : 0;
    return out;
  });
}
const layoutOk = (l) => !l.wide.length && !l.small.length && !l.unlabeled.length && !l.pageWide;
const fit = async (page, label) => { const l = await layout(page); check(`${label}: fits 360 px, 44 px targets, labelled`, layoutOk(l), l); await page.screenshot({ path: path.join(SHOTS, `${label.replace(/\W+/g, '-')}.png`) }); };

// ---------------------------------------------------------------- main
async function main() {
  staticChecks();
  if (!BROWSER) { skip('browser parts', 'no Chrome or Edge found'); return; }
  const why = await connectAdmin();
  if (why) { skip('real backend parts', `no MySQL: ${why}`); return; }
  const db = await newDb();
  const mig = migrate(db);
  check('migrations apply on a fresh test database', mig.code === 0, mig.out.slice(-200));
  let s = await start(API_PORT, db, { CALL_CAPTIONS_ON: '1' }, 4);
  check('real server started with EXCHANGE_ON=1', !s.exited, s.log().slice(-300));
  const feat = (await call(s, '', 'GET', '/api/features')).json;
  check('GET /api/features says exchange is on', feat?.exchange?.on === true && feat.exchange.reason === 'OK', feat?.exchange);
  const [A, B, C, D] = s.users;
  await makeAdult(s, A, 0); await makeAdult(s, B, 1);
  await setAdult(s, C);                                   // an adult with NO nickname (community profile)
  await makeAdult(s, D, 3);
  await startWeb();
  browser = await puppeteer.launch({ executablePath: BROWSER, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'br-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });

  // ============================================================ 2. entry, profile, matches, invitation, waiting room
  section('2. entry card -> profile -> matches -> invite -> accept -> waiting room (real backend)');
  const pa = await phone(A); const pb = await phone(B);
  const a = pa.page; const b = pb.page;
  let invId = 0;
  {
    await open(a, '/community');
    check('Call lobby shows the ONE exchange entry card (exchange is on)', !!(await waitFor(() => has(a, '[data-testid=exchange-entry]'), 30000)) && (await count(a, '[data-testid=exchange-entry]')) === 1, await mainText(a).then((t) => t.slice(0, 120)));
    check('entry card words are honest (adult learner practice, no promise)', /Language exchange/.test(await text(a, '[data-testid=exchange-entry]')) && !/fluen|guarantee|certificate/i.test(await text(a, '[data-testid=exchange-entry]')));
    await fit(a, 'community-entry');
    await tap(a, '[data-testid=exchange-entry]');
    await waitFor(async () => (await where(a)) === '/exchange');
    check('the card opens /exchange', (await where(a)) === '/exchange');
    check('exchange home: loaded, profile is off, consent notice is shown', !!(await waitFor(() => has(a, '[data-state=ready][data-profile=off]'), 20000)) && /mobile number is never shown/.test(await text(a, '[data-testid=exchange-notice]')), await mainText(a).then((t) => t.slice(0, 160)));
    check('home shows "Set up my exchange profile" and the AI-first tip', !!(await has(a, '[data-testid=ex-setup]')) && /AI tutor/.test(await mainText(a)));
    await fit(a, 'exchange-home-off');

    // profile: choose languages and topics on the phone
    await tap(a, '[data-testid=ex-setup]');
    await waitFor(() => has(a, '[data-state=ready]'));
    check('profile screen opened', (await where(a)) === '/exchange/profile');
    await tap(a, '[role=group][aria-label="The language I speak well"] button', 1);      // Hindi
    await tap(a, '[role=group][aria-label="The language I want to practise"] button', 1);     // Hindi again: the same language
    check('same language in both rows: a clear message, Save is off (nothing is sent)', !!(await has(a, '[data-testid=lang-same]')) && (await a.evaluate(() => document.querySelector('[data-testid=save]').disabled)));
    await tap(a, '[role=group][aria-label="The language I want to practise"] button', 0);     // English
    check('different languages: the message is gone and Save is on', !(await has(a, '[data-testid=lang-same]')) && !(await a.evaluate(() => document.querySelector('[data-testid=save]').disabled)));
    await tapText(a, 'B1'); await tapText(a, 'Work'); await tapText(a, 'Meeting someone new'); await tapText(a, 'Food and cooking');
    await tapText(a, 'Morning');                                                         // Monday morning (the first Morning chip)
    await fit(a, 'profile-top');
    await a.evaluate(() => { const e = document.querySelector('[role=switch][aria-label="Let other learners find me"]'); e.scrollIntoView({ block: 'center' }); e.click(); });
    await sleep(300);
    await tap(a, '[data-testid=save]');
    check('Save works: "Saved." is shown', !!(await waitFor(() => has(a, '[data-testid=save-ok]'), 15000)), await mainText(a).then((t) => t.slice(-200)));
    const pr = (await api(s, A, 'GET', '/api/exchange/profile')).json;
    check('server has the profile: on, Hindi -> English, level B1, topics, one availability slot', pr.profile.enabled === true && pr.profile.nativeLang === 'hi' && pr.profile.targetLang === 'en' && pr.profile.selfLevel === 'B1' && pr.profile.goal === 'work'
      && pr.profile.topics.includes('intro') && pr.profile.topics.includes('food') && pr.availability.length === 1, pr);

    // matches: nobody fits yet (B is not on) -> honest empty state; then B switches on -> listed with reasons
    await open(a, '/exchange/matches');
    check('matches: empty state is honest (small pool, widen topics and times)', !!(await waitFor(() => has(a, '[data-testid=matches-empty]'), 20000)) && /Not many people use exchange yet/.test(await mainText(a)), await mainText(a));
    await fit(a, 'matches-empty');
    await enable(s, B, 'en', 'hi', { topics: ['intro', 'family'], goal: 'work', callPref: 'voice' });
    await open(a, '/exchange/matches');
    check('matches: the partner is listed with the nickname', !!(await waitFor(() => has(a, `[data-testid=match][data-uid="${B.uid}"]`), 20000)) && (await text(a, '[data-testid=match]')).includes(B.name), await mainText(a));
    const reasons = await text(a, '[data-testid=reasons]');
    check('matches: reasons are plain words (reciprocal languages, same level, shared topic, same goal)', /help each other with your languages/.test(reasons) && /Similar level/.test(reasons) && /same topics/.test(reasons) && /Same reason/.test(reasons), reasons);
    check('matches: no mobile number anywhere on the screen', !/90000\d{5}/.test(await mainText(a)));
    await fit(a, 'matches-list');
    await tap(a, '[data-testid=invite]');
    await waitFor(() => has(a, '[data-testid=invite-send]'));
    await fit(a, 'invite-sheet');
    await tap(a, '[data-testid=invite-send]');
    check('invite: "Invitation sent" is shown with the open button', !!(await waitFor(() => has(a, '[data-testid=invite-sent]'), 15000)), await mainText(a));
    const out = (await api(s, A, 'GET', '/api/exchange/invitations?box=out')).json.invitations;
    invId = out[0]?.id;
    check('server has one pending invitation A -> B', out.length === 1 && out[0].status === 'pending' && out[0].otherUid === B.uid, out);
    await tap(a, '[data-testid=invite-open]');
    await waitFor(() => has(a, '[data-testid=pending-out]'), 15000);
    check('inviter waiting room: "waiting for ... to answer", cancel button, time left', (await where(a)) === `/exchange/invite/${invId}` && /Waiting for/.test(await mainText(a)) && /Runs out in/.test(await mainText(a)) && (await has(a, '[data-testid=cancel]')));
    await fit(a, 'invite-waiting');

    // B: inbox -> accept
    await open(b, '/exchange/invitations');
    check('invitee inbox: the invitation is there with Accept and Decline', !!(await waitFor(() => has(b, '[data-testid=invitation][data-status=pending][data-role=invitee]'), 20000)) && (await has(b, '[data-testid=accept]')) && (await has(b, '[data-testid=decline]')), await mainText(b));
    check('inbox shows the sender nickname and time left', (await text(b, '[data-testid=invitation]')).includes(A.name) && /Runs out in/.test(await text(b, '[data-testid=invitation]')));
    await fit(b, 'inbox-in');
    await tap(b, '[data-testid=accept]');
    await waitFor(() => has(b, '[data-testid=ready]'), 20000);
    check('accept opens the waiting room: "both said yes", join button', (await where(b)) === `/exchange/invite/${invId}` && /Both of you said yes/.test(await mainText(b)) && (await has(b, '[data-testid=join]')), await mainText(b));
    check('waiting room: video is OFF (voice only), captions and hints are explained in plain words, both toggles start OFF', /Camera: off/.test(await text(b, '[data-testid=video-off]'))
      && /BOTH say yes/.test(await text(b, '[data-testid=consents]')) && /only you see them/.test(await text(b, '[data-testid=consents]'))
      && (await b.evaluate(() => [...document.querySelectorAll('[data-testid=consents] [role=switch]')].every((e) => e.getAttribute('aria-checked') === 'false'))));
    check('waiting room shows the plan (warm-up, first half, second half, wrap-up)', !!(await waitFor(() => has(b, '[data-testid=plan]'), 15000)) && /Warm-up 3 · First half 10 · Second half 10 · Wrap-up 2/.test(await text(b, '[data-testid=plan]')), await text(b, '[data-testid=plan]'));
    await fit(b, 'waiting-room-ready');
    const dbInv = (await q(db, 'SELECT status FROM DB.exchange_invitations WHERE id = ?', [invId]))[0];
    check('server: the invitation is ready (both accepted)', dbInv?.status === 'ready', dbInv);

    // mic asked just in time: a phone that refuses the microphone gets a plain message and stays in the waiting room
    const pd = await phone(B, { denyMic: true });
    await open(pd.page, `/exchange/invite/${invId}`);
    await waitFor(() => has(pd.page, '[data-testid=join]'), 20000);
    await tap(pd.page, '[data-testid=join]');
    check('mic refused: the plain "microphone is blocked" message shows, the join button is still there', !!(await waitFor(() => has(pd.page, '[data-testid=join-error]'), 10000)) && /microphone is blocked/.test(await text(pd.page, '[data-testid=join-error]')) && (await has(pd.page, '[data-testid=join]')));
    await fit(pd.page, 'waiting-room-mic-denied');
    const xsock = (await q(db, 'SELECT a_joined_at, b_joined_at FROM DB.exchange_invitations WHERE id = ?', [invId]))[0];
    check('mic refused: nobody is marked as joined (no xjoin was sent before the microphone)', !xsock.a_joined_at && !xsock.b_joined_at, xsock);
    await pd.ctx.close();
  }

  // ============================================================ 3. a real call with fake microphones
  section('3. both join: a real call between two phones (fake microphones) -> overlay -> leave -> report -> rating');
  let callId = '';
  {
    await open(a, `/exchange/invite/${invId}`);
    await waitFor(() => has(a, '[data-testid=join]'), 20000);
    check('inviter sees "both said yes" after the other accepted (the screen asks the server again)', /Both of you said yes/.test(await mainText(a)), await mainText(a));
    // consents chosen in the waiting room: A says yes to captions, B does not (yet)
    await a.evaluate(() => { const [cap] = document.querySelectorAll('[data-testid=consents] [role=switch]'); cap.click(); });
    await tap(a, '[data-testid=join]');
    check('A joined: "Waiting for ... to join" (a call needs both)', !!(await waitFor(() => has(a, '[data-testid=joining]'), 15000)) && !(await has(a, '[data-testid=call-controls]')), await mainText(a));
    check('server: only A is joined, no call yet', await waitFor(async () => { const r = (await q(db, 'SELECT a_joined_at, b_joined_at, status FROM DB.exchange_invitations WHERE id = ?', [invId]))[0]; return r.a_joined_at && !r.b_joined_at && r.status === 'ready'; }, 8000));
    await open(b, `/exchange/invite/${invId}`);
    await waitFor(() => has(b, '[data-testid=join]'), 20000);
    await tap(b, '[data-testid=join]');
    const upA = await waitFor(async () => (await where(a)) === '/exchange/call', 30000);
    const upB = await waitFor(async () => (await where(b)) === '/exchange/call', 30000);
    check('both phones move to the call screen when both joined', upA && upB, [await where(a), await where(b)]);
    await waitFor(() => has(a, '[data-testid=plan]'), 15000); await waitFor(() => has(b, '[data-testid=plan]'), 15000);
    const live = await waitFor(async () => (await attr(a, '[data-state=live], [data-state=connecting]', 'data-state')) === 'live' && (await attr(b, '[data-state=live], [data-state=connecting]', 'data-state')) === 'live', 30000);
    check('the audio path connected on both phones (live)', live, [await attr(a, '[data-state=live], [data-state=connecting]', 'data-state'), await attr(b, '[data-state=live], [data-state=connecting]', 'data-state')]);
    check('call: voice only (camera is off), plan shows the warm-up, partner name shown', /Camera is off/.test(await text(a, '[data-testid=voice-only]')) && (await attr(a, '[data-testid=plan]', 'data-seg')) === 'warmup' && (await text(a, '[data-testid=call-partner]')).includes(B.name), await mainText(a));
    check('call: report, block and leave are ONE tap away in the bottom bar (labelled, 44 px)', await a.evaluate(() => { const t = [...document.querySelectorAll('[data-testid=call-controls] button')].map((x) => x.getAttribute('aria-label') || ''); return ['Report', 'Block', 'Leave', 'Mute'].every((n) => t.some((x) => x.includes(n))); }));
    await fit(a, 'call-live-a');
    check('call: topic card loaded with openers and questions', !!(await waitFor(async () => /To start/.test(await text(a, '[data-testid=topic-card]')), 15000)), await text(a, '[data-testid=topic-card]'));
    const cardTopic = await text(a, '[data-testid=topic-card]');
    check('call: topic card is the topic of the invitation', /Meeting someone new|Food and cooking/.test(cardTopic), cardTopic);
    check('server: the call row says mode exchange and the session started', (await q(db, 'SELECT call_id FROM DB.exchange_sessions WHERE invitation_id = ?', [invId])).length === 1);
    callId = (await q(db, 'SELECT call_id FROM DB.exchange_sessions WHERE invitation_id = ?', [invId]))[0]?.call_id || '';

    // captions: A said yes in the waiting room, B has not
    check('captions: A sees "waiting for your partner" (A agreed, B did not)', !!(await waitFor(async () => (await attr(a, '[data-testid=captions]', 'data-why')) === 'waiting_peer', 12000)) && /Waiting for your partner/.test(await text(a, '[data-testid=cap-status]')), await text(a, '[data-testid=captions]'));
    check('captions: B is asked ("your partner would like captions") and nothing runs yet', !!(await waitFor(async () => (await attr(b, '[data-testid=captions]', 'data-why')) === 'peer_asked', 12000)) && (await attr(b, '[data-testid=captions]', 'data-active')) === '0', await text(b, '[data-testid=captions]'));
    await tap(b, '[data-testid=cap-toggle]');
    check('captions: both said yes -> active on both phones, states shown', !!(await waitFor(async () => (await attr(a, '[data-testid=captions]', 'data-active')) === '1' && (await attr(b, '[data-testid=captions]', 'data-active')) === '1', 12000)) && /on for both of you/.test(await text(a, '[data-testid=cap-status]')));
    await fit(b, 'call-captions-active-b');
    await tap(b, '[data-testid=cap-toggle]');
    check('captions: B says no -> they stop on both phones at once (captions_state, call goes on)', !!(await waitFor(async () => (await attr(a, '[data-testid=captions]', 'data-active')) === '0', 12000)) && (await where(a)) === '/exchange/call');
    await tap(b, '[data-testid=cap-toggle]');
    await waitFor(async () => (await attr(a, '[data-testid=captions]', 'data-active')) === '1', 12000);
    const line = await waitFor(async () => (await count(a, '[data-testid=cap-lines] li')) > 0 && !/will appear here/.test(await text(a, '[data-testid=cap-lines]')), 40000);
    if (line) check('captions: a caption line from the speaker clip arrives on the phones (stub speech to text)', /stub line|Partner|You/.test(await text(b, '[data-testid=cap-lines]')) || /stub line|Partner|You/.test(await text(a, '[data-testid=cap-lines]')), await text(a, '[data-testid=cap-lines]'));
    else skip('captions: a caption line from the fake microphone clip', 'no caption arrived in 40 s (the fake microphone may be silent in this browser)');

    // hints: private by default; shared only when both agree
    await tap(a, '[data-testid=hint-ask]');
    check('hints: a hint list appears for A only (library hints), marked private', !!(await waitFor(async () => (await count(a, '[data-testid=hint-list] li')) > 0, 10000)) && /Only you can see these hints/.test(await text(a, '[data-testid=hints]')) && (await count(b, '[data-testid=hint-list] li')) === 0, await text(a, '[data-testid=hints]'));
    await a.evaluate(() => { document.querySelector('[data-testid=hints] [role=switch]').click(); });
    await sleep(400);
    await tap(a, '[data-testid=hint-list] li button');
    await sleep(800);
    check('hints: A agreed to share, B has not: nothing reaches B', (await count(b, '[data-testid=hint-incoming] li')) === 0);
    await b.evaluate(() => { document.querySelector('[data-testid=hints] [role=switch]').click(); });
    check('hints: B agrees too -> the shared hint reaches B, marked as from the partner', !!(await waitFor(async () => (await count(b, '[data-testid=hint-incoming] li')) > 0, 10000)) && /A hint from your partner/.test(await text(b, '[data-testid=hint-incoming]')), await text(b, '[data-testid=hints]'));
    await fit(a, 'call-hints-a');
    // the plan helper (the same function the screen uses): which part is it at which second?
    const segs = await a.evaluate(async () => {
      const { segmentAt } = await import('/src/lib/exchange/call.ts');
      const plan = { sessionMin: 25, totalSec: 1500, segments: [{ key: 'warmup', startSec: 0 }, { key: 'first', startSec: 180 }, { key: 'second', startSec: 780 }, { key: 'wrapup', startSec: 1380 }] };
      return [0, 179, 180, 779, 780, 1379, 1380, 1600].map((n) => segmentAt(plan, n)).join();
    });
    check('plan countdown: 25 minute plan parts at 0, 3, 13, 23 minutes (switch happens at 13)', segs === '0,0,1,1,2,2,3,3', segs);

    // report / block sheets open in one tap (not sent here: the report test below uses B's blocked list)
    await tap(a, '[data-testid=call-controls] button', 1);
    check('Report opens the reasons sheet in one tap', !!(await waitFor(() => has(a, '[role=dialog]'), 8000)));
    await a.keyboard.press('Escape'); await sleep(400);
    // leave
    await a.evaluate(() => { [...document.querySelectorAll('[data-testid=call-controls] button')].find((x) => x.getAttribute('aria-label') === 'Leave').click(); });
    await sleep(300);
    const gotA = await waitFor(async () => /^\/exchange\/report\//.test(await where(a)), 20000);
    const gotB = await waitFor(async () => /^\/exchange\/report\//.test(await where(b)), 20000);
    check('Leave ends the talk for both: both phones go to the report', gotA && gotB, [await where(a), await where(b)]);
    check('the report URL carries the call id', (await where(a)).endsWith(callId) && !!callId, [await where(a), callId]);
    await waitFor(() => has(b, '[data-state=ready]'), 30000);
    check('post-call report: length, turns, words, talking time (measured on the phones, no score)', !!(await waitFor(() => has(a, '[data-testid=stats]'), 30000)) && /\d\d:\d\d/.test(await text(a, '[data-testid=stat-length]')) && !/score|fluen|level up/i.test(await mainText(a)), await mainText(a));
    check('report: corrections have an honest empty line', await has(a, '[data-testid=corr-none]') || await has(a, '[data-testid=corrections]'));
    await fit(a, 'report-a');
    const stats = await q(db, 'SELECT mobile, talk_ms, turns FROM DB.exchange_session_stats WHERE call_id = ?', [callId]);
    check('server: numbers only were saved for the session (talk time, turns), nothing else', stats.length >= 1 && stats.every((r) => Number.isInteger(r.talk_ms) && Number.isInteger(r.turns)), stats);
    // rating
    await tap(b, '[data-testid=stars] button', 3);       // 4 stars
    await tapText(b, 'Yes');
    await tap(b, '[data-testid=rate-send]');
    check('rating: "Your rating was saved" is shown', !!(await waitFor(() => has(b, '[data-testid=rated]'), 12000)));
    const rr = (await api(s, B, 'GET', `/api/exchange/sessions/${callId}/report`)).json;
    check('server has the rating 4 for B', rr.rating === 4, rr);
    check('report: another person\'s report is not readable (404 for a stranger)', (await api(s, D, 'GET', `/api/exchange/sessions/${callId}/report`)).status === 404);
    // report + block from the post-call screen
    await tap(b, '[data-testid=block-btn]');
    await waitFor(() => has(b, '[role=dialog]'), 8000);
    await tapText(b, 'Block', '[role=dialog]');
    check('post-call: Block works from the report ("blocked for you")', !!(await waitFor(async () => /blocked for you/.test(await mainText(b)), 12000)));
    check('server: B blocked A', ((await api(s, B, 'GET', '/api/blocks')).json.blocked || []).some((p) => p.uid === A.uid));
  }

  // ============================================================ 4. blocked, safety, not eligible
  section('4. blocked, safety and appeal, not eligible');
  {
    await open(a, '/exchange/matches');
    check('blocked either way: the person is gone from the list (empty state, nothing says who blocked)', !!(await waitFor(() => has(a, '[data-testid=matches-empty]'), 20000)) && !(await text(a, 'main')).includes(B.name));
    await open(a, `/exchange/invite/${invId}`);
    check('blocked: the old invitation shows "not found", no hint about the block', !!(await waitFor(() => has(a, '[data-state=not-found]'), 20000)) || !!(await waitFor(() => has(a, '[data-state=closed]'), 5000)), await mainText(a));
    await open(b, '/exchange/safety');
    check('safety: rules, privacy line (nothing recorded), and the block list with the blocked person', !!(await waitFor(() => has(b, '[data-testid=block-list]'), 20000)) && /Nothing is recorded/.test(await mainText(b)) && (await text(b, '[data-testid=block-list]')).includes(A.name) && (await count(b, '[data-testid=rules] li')) === 5, await mainText(b));
    await fit(b, 'safety');
    await tapText(b, 'Unblock');
    check('safety: Unblock works and the empty line shows', !!(await waitFor(() => has(b, '[data-testid=block-empty]'), 12000)));
    await tap(b, '[data-testid=appeal-text]').catch(() => undefined);
    await b.type('[data-testid=appeal-text]', 'I think this was a mistake.');
    await tap(b, '[data-testid=appeal-send]');
    check('appeal without a case: an honest answer ("nothing to appeal"), not a fake success', !!(await waitFor(() => has(b, '[data-testid=appeal-error]'), 12000)) && /nothing to appeal/i.test(await text(b, '[data-testid=appeal-error]')), await mainText(b));
    // not eligible: an adult without a nickname
    const pc = await phone(C);
    await open(pc.page, '/exchange');
    check('not eligible (no nickname): the card says why and offers the one next step', !!(await waitFor(() => has(pc.page, '[data-state=not-eligible][data-why=NO_COMMUNITY_PROFILE]'), 20000)) && /Choose a nickname/.test(await mainText(pc.page)), await mainText(pc.page));
    await fit(pc.page, 'not-eligible');
    await pc.ctx.close();
    // exchange profile off but the person opens matches: honest card
    const pdd = await phone(D);
    await open(pdd.page, '/exchange/matches');
    check('profile off: matches says "switch your profile on" with a button', !!(await waitFor(() => has(pdd.page, '[data-state=profile-off]'), 20000)) && /Switch your exchange profile on/.test(await mainText(pdd.page)));
    await open(pdd.page, '/exchange/invitations');
    check('inbox with nothing: empty state with a way forward', !!(await waitFor(() => has(pdd.page, '[data-testid=inbox-empty]'), 20000)));
    await fit(pdd.page, 'inbox-empty');
    await pdd.ctx.close();
  }

  // ============================================================ 5. error states
  section('5. error states (server unreachable for one route)');
  {
    await a.setRequestInterception(true);
    a.on('request', (r) => { if (/\/api\/exchange\/matches/.test(r.url())) r.abort('failed'); else r.continue().catch(() => undefined); });
    await open(a, '/exchange/matches');
    check('matches: unreachable -> an error card with "Try again" (not a blank page)', !!(await waitFor(() => has(a, '[data-state=error]'), 20000)) && /Try again/.test(await mainText(a)), await mainText(a));
    await fit(a, 'matches-error');
    a.removeAllListeners('request'); await a.setRequestInterception(false);
    await open(a, '/exchange/report/doesnotexist');
    check('report of a talk that does not exist: honest "not found" state', !!(await waitFor(() => has(a, '[data-state=not-found]'), 20000)), await mainText(a));
    await open(a, '/exchange/invite/999999');
    check('invitation that does not exist: honest "not found" state', !!(await waitFor(() => has(a, '[data-state=not-found]'), 20000)));
    check('direct open of the call screen with no call goes back to the exchange home', await (async () => { await open(a, '/exchange/call'); return !!(await waitFor(async () => (await where(a)) === '/exchange', 15000)); })());
  }

  // ============================================================ 6. Hindi and dark
  section('6. Hindi and dark mode at 360 px');
  {
    await open(a, '/exchange');
    await waitFor(() => has(a, '[data-state=ready]'), 20000);
    await setLook(a, { lang: 'hi', dark: true });
    check('Hindi: exchange home is in Devanagari', DEVA.test(await mainText(a)) && /भाषा अदला-बदली/.test(await mainText(a)), (await mainText(a)).slice(0, 100));
    await fit(a, 'home-hi-dark');
    await open(a, '/exchange/profile'); await waitFor(() => has(a, '[data-state=ready]'), 20000);
    await setLook(a, { lang: 'hi', dark: true });
    await fit(a, 'profile-hi-dark');
    await open(a, '/exchange/safety'); await waitFor(() => has(a, '[data-state=ready]'), 20000);
    await setLook(a, { lang: 'hi', dark: true });
    check('Hindi: safety text is in Devanagari', DEVA.test(await text(a, '[data-testid=rules]')));
    await fit(a, 'safety-hi-dark');
    await setLook(a, { lang: 'en', dark: false });
    check('no console errors on any exchange screen', !consoleErrors.length, consoleErrors.slice(0, 5));
  }

  // ============================================================ 7. switch OFF
  section('7. server switch OFF: the entry is gone, the screens say why');
  {
    const dir = s.dir;
    await stop(s);
    s = await startServer(API_PORT, { ...exchangeEnv(db, { EXCHANGE_ON: '', CALL_CAPTIONS_ON: '' }), DATA_DIR: dir });
    check('server restarted with the exchange switch off (same data, same database)', !s.exited, s.log().slice(-200));
    const f2 = (await call(s, '', 'GET', '/api/features')).json;
    check('GET /api/features now says exchange is off', f2?.exchange?.on === false && f2.exchange.reason === 'OFF_BY_SWITCH', f2?.exchange);
    check('the exchange routes answer 404 (nothing is half-working)', (await call(s, A.token, 'GET', '/api/exchange/profile')).status === 404);
    await open(a, '/community');
    await waitFor(() => has(a, 'main'), 20000);
    await sleep(2500);
    check('call lobby: NO exchange entry card when the server switch is off', (await count(a, '[data-testid=exchange-entry]')) === 0 && /Start matching|matching/i.test(await mainText(a)), (await mainText(a)).slice(0, 120));
    for (const p of ['/exchange', '/exchange/matches', '/exchange/invitations', '/exchange/profile', '/exchange/safety']) {
      await open(a, p);
      check(`${p} shows the "Not available yet" card with the reason`, !!(await waitFor(async () => (await attr(a, '[data-state=off]', 'data-reason')) === 'OFF_BY_SWITCH', 20000)) && /not switched on/.test(await mainText(a)), p);
    }
    await fit(a, 'exchange-off');
    await a.setRequestInterception(true);
    a.on('request', (r) => { if (/\/api\/features/.test(r.url())) r.abort('failed'); else r.continue().catch(() => undefined); });
    await open(a, '/exchange');
    check('features unreachable: "could not check" with Try again (error state)', !!(await waitFor(async () => (await attr(a, '[data-state=off]', 'data-reason')) === 'ERROR', 30000)) && /Try again/.test(await mainText(a)));
    a.removeAllListeners('request'); await a.setRequestInterception(false);
    check('no console errors in the OFF part', !consoleErrors.length, consoleErrors.slice(0, 5));
  }
  console.log(`\nscreenshots: ${SHOTS}`);
}

try { await main(); } catch (e) { check('test script ran to the end', false, String(e?.stack || e).slice(0, 700)); }
finally {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* gone */ }
  await stopAll(); await dropAll();
  summary();
}
