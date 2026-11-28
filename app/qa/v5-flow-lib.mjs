// Helpers for the v5 app-flow / resilience QA scripts (qa/v5-flow-*.mjs). Builds on qa/v4-lib.mjs.
// Network modes are simulated in the browser with puppeteer request interception; the dev stack is never touched.
//   real    : everything goes to the dev API untouched
//   prod    : the released APK against the OLD production API: every v4 endpoint answers 404 with an HTML body,
//             the /api/ws socket cannot be opened, the old endpoints work (stt / chat / assess / analyze / tts are
//             answered with canned "working" replies because this PC has no AI or speech keys; auth goes to the dev API)
//   offline : every /api call fails with ERR_INTERNET_DISCONNECTED (the app shell still loads, as in the APK)
//   slow    : every /api call is held for `page.qa.delay` ms (default 9000) and then answered by the dev API
//   hang    : every /api call gets no answer for 90 s (dead server / captive Wi-Fi), then fails
//   weird   : every v4 endpoint answers 200 with the JSON body {} (a proxy / half-updated server)
//   e500    : every v4 endpoint answers 500 {"error":"SERVER"}; the rest goes to the dev API
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WEB, API, sleep, http, launch, textOf, buttons, tap, signOutTap, audit, pathOf, go, until, Tally } from './v4-lib.mjs';

export { WEB, API, sleep, http, launch, textOf, buttons, tap, signOutTap, audit, pathOf, go, until, Tally };
export const SHOTS5 = path.resolve(process.env.QA_SHOTS || 'qa/shots-v5');
fs.mkdirSync(SHOTS5, { recursive: true });
const CACHE = path.join(os.tmpdir(), 'bolo-qa-v5-flow-accounts.json');

export const V4 = /^\/api\/(me|voices|progress|plan|leaderboard|blocks|rtc\/config|username\/suggest|reports|calls\/feedback)(\/|\?|$)/;
const html404 = (m, p) => `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>Cannot ${m} ${p}</pre>\n</body>\n</html>\n`;

function silentWav(ms = 400) {
  const rate = 8000; const n = Math.round(rate * ms / 1000); const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}
const CANNED = {
  '/api/stt': () => ({ json: { text: 'My name is Meera' } }),
  '/api/chat': () => ({ json: { reply: 'Nice to meet you! What do you usually do in the evening?', correction: null, suggestions: ['I watch movies with my family.', 'I cook dinner and read.'], newWords: [], memory: null } }),
  '/api/assess': () => ({ json: { level: 'A2', rangeLow: 'A2', rangeHigh: 'B1', confidence: 72, skills: { speaking: 55, listening: 60, grammar: 50, vocabulary: 58, pronunciation: 52 }, strength: 'You answer in full sentences.', focus: 'Past tense verbs.', milestone: 'Hold a 5-minute chat', weeks: 8 } }),
  '/api/analyze': () => ({ json: { fluency: 71, grammar: 64, pronunciation: 69, fixes: [], words: [], summary: 'You kept the chat going.', heat: [], wpm: 92, userWords: 24 } }),
  '/api/tts': () => ({ body: silentWav(), type: 'audio/wav' }),
};

/**
 * Chrome whose fake microphone plays "speech": 1.4 s of a loud wobbling tone, then 2.6 s of silence, looped.
 * (The default fake device only beeps for a few ms, which the app rightly does not count as speech.)
 */
export async function launchVoice() {
  const rate = 16000; const total = rate * 4; const b = Buffer.alloc(44 + total * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + total * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(total * 2, 40);
  for (let i = 0; i < total; i++) { const t = i / rate; const v = t < 1.4 ? Math.sin(2 * Math.PI * (220 + 80 * Math.sin(t * 9)) * t) * 0.6 * (0.6 + 0.4 * Math.sin(t * 23)) : 0; b.writeInt16LE(Math.round(v * 32767), 44 + i * 2); }
  const file = path.join(os.tmpdir(), 'bolo-qa-v5-voice.wav'); fs.writeFileSync(file, b);
  const puppeteer = (await import('puppeteer-core')).default;
  return puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${file}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
}

/** One mobile number per key, signed in once through the dev API and cached (OTP sends are rationed). */
export async function acct(key, mobile, { name = '', identity = null } = {}) {
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* first run */ }
  let u = cache[key];
  if (u && (await http(u.token, 'GET', '/api/me')).status !== 200) u = null;
  if (!u) {
    const s = await http(null, 'POST', '/api/auth/otp/send', { mobile });
    if (!s.json.devCode) throw new Error(`otp send for ${key}: ${s.status} ${s.text}`);
    const v = await http(null, 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
    u = { key, mobile, name, token: v.json.token, isNew: v.json.user?.isNew };
    if (name) await http(u.token, 'POST', '/api/auth/profile', { name });
    if (identity) { const m = await http(u.token, 'POST', '/api/me', identity); if (m.status !== 200) throw new Error(`identity for ${key}: ${m.text}`); }
    cache[key] = u; fs.writeFileSync(CACHE, JSON.stringify(cache));
  }
  return u;
}
export function forget(key) { let c = {}; try { c = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* none */ } delete c[key]; fs.writeFileSync(CACHE, JSON.stringify(c)); }
/** Remember a token that was obtained through the UI. */
export function remember(key, u) { let c = {}; try { c = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* none */ } c[key] = u; fs.writeFileSync(CACHE, JSON.stringify(c)); }

/** Persisted store of a signed-in, onboarded learner (what a finished install holds). */
export const signedState = (u, extra = {}) => ({ token: u.token, onboarded: true, guest: false, name: u.name || 'Meera', phone: u.mobile, micGranted: true, ...extra });

/**
 * A page in its own browser context. `state` (optional) is written to localStorage `bolo-v1` before the app starts.
 * page.qa = { mode, delay, errors, warnings, bad, api (every /api call: method, path, status|FAILED, ms), ctx }
 */
export async function openPage(browser, { width = 360, height = 740, mode = 'real', state = null, raw = null, to = '/', mic = 'ok', wait = 900, noSynth = false, canned = [] } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.qa = { mode, delay: 9000, canned: new Set(canned), errors: [], warnings: [], bad: [], api: [], ctx };
  const where = () => { try { return new URL(page.url()).pathname; } catch { return '?'; } };
  page.on('pageerror', (e) => page.qa.errors.push(`${where()} :: pageerror ${e.message}`));
  page.on('console', (m) => { const t = m.text(); if (/favicon|Download the React DevTools|\[vite\]/.test(t)) return; if (m.type() === 'error') page.qa.errors.push(`${where()} :: console.error ${t.slice(0, 260)}`); else if (m.type() === 'warn') page.qa.warnings.push(`${where()} :: console.warn ${t.slice(0, 260)}`); });
  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    let u; try { u = new URL(req.url()); } catch { return req.continue().catch(() => {}); }
    const p = u.pathname; const m = page.qa.mode;
    if (!p.startsWith('/api/')) return req.continue().catch(() => {});
    const t0 = Date.now(); const rec = { at: where(), method: req.method(), path: p + u.search, status: 0, ms: 0 }; page.qa.api.push(rec);
    const done = (status) => { rec.status = status; rec.ms = Date.now() - t0; };
    try {
      if (m === 'offline') { done('FAILED'); return await req.abort('internetdisconnected'); }
      if (m === 'slow') await sleep(page.qa.delay);
      if (m === 'hang') { await sleep(page.qa.hangMs || 90000); done('HUNG'); return await req.abort('timedout'); }   // the request gets no answer at all for 90 s
      if (m === 'prod') {
        if (V4.test(p)) { done(404); return await req.respond({ status: 404, contentType: 'text/html; charset=utf-8', headers: { 'access-control-allow-origin': '*' }, body: html404(req.method(), p) }); }
        if (CANNED[p]) { const c = CANNED[p](); done(200); return await req.respond(c.json ? { status: 200, contentType: 'application/json', body: JSON.stringify(c.json) } : { status: 200, contentType: c.type, body: c.body }); }
      }
      if (page.qa.canned.has(p) && CANNED[p]) { const c = CANNED[p](); done(200); return await req.respond(c.json ? { status: 200, contentType: 'application/json', body: JSON.stringify(c.json) } : { status: 200, contentType: c.type, body: c.body }); }
      if (m === 'weird' && V4.test(p)) { done(200); return await req.respond({ status: 200, contentType: 'application/json', body: '{}' }); }   // a 200 answer that is not the promised shape
      if (m === 'e500' && V4.test(p)) { done(500); return await req.respond({ status: 500, contentType: 'application/json', body: '{"error":"SERVER"}' }); }
      await req.continue();
    } catch { /* page went away */ }
  });
  page.on('response', (r) => { let u; try { u = new URL(r.url()); } catch { return; } if (!u.pathname.startsWith('/api/')) { if (r.status() >= 400 && !/favicon/.test(u.pathname)) page.qa.bad.push(`${where()} -> ${r.status()} ${u.pathname}`); return; } const rec = [...page.qa.api].reverse().find((x) => x.path === u.pathname + u.search && x.status === 0); if (rec) { rec.status = r.status(); } });
  await page.evaluateOnNewDocument((opts) => {
    window.__wsTried = 0;
    const W = window.WebSocket;
    const blocked = () => ['prod', 'offline'].includes(window.__qaMode || opts.mode);
    window.WebSocket = function (url, p) {
      if (String(url).includes('/api/ws')) { window.__wsTried++; if (blocked()) return new W('ws://127.0.0.1:9/closed'); }   // refused: error + close 1006, like a 404 on the upgrade
      return p ? new W(url, p) : new W(url);
    };
    window.WebSocket.prototype = W.prototype; Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
    if (opts.mic === 'deny' && navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    if (opts.noSynth) { try { Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true }); } catch { /* keep */ } }
  }, { mode, mic, noSynth });
  if (state || raw) {
    // the storage has to be written on the app origin before the app code runs
    await page.evaluateOnNewDocument((v) => { if (!sessionStorage.getItem('__qaSeeded')) { sessionStorage.setItem('__qaSeeded', '1'); localStorage.setItem('bolo-v1', v); } }, raw || JSON.stringify({ state, version: 0 }));
  }
  await page.goto(WEB + to, { waitUntil: 'domcontentloaded' });
  await sleep(wait);
  return page;
}
export const setMode = async (page, mode) => { page.qa.mode = mode; await page.evaluate((m) => { window.__qaMode = m; }, mode).catch(() => {}); };

export const shot5 = (p, name) => p.screenshot({ path: path.join(SHOTS5, (name.startsWith('flow-') ? name : 'flow-' + name) + (name.endsWith('.png') ? '' : '.png')) });
/** How many screens are drawn at once, loading markers, and the visible text. */
export const look = (p) => p.evaluate(() => {
  const stage = document.getElementById('stage'); if (!stage) return { mains: 0, text: document.body.innerText.slice(0, 300), noStage: true };
  const mains = [...stage.querySelectorAll('main')].filter((m) => m.getAttribute('aria-hidden') !== 'true');
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  return {
    path: location.pathname + location.search, mains: mains.length,
    text: mains.map((m) => m.innerText || '').join(' | ').replace(/\s+/g, ' ').trim(),
    skeletons: [...stage.querySelectorAll('.animate-pulse, [role=status][aria-label*=Loading], .animate-spin')].filter(vis).length,
    dialogs: [...stage.querySelectorAll('[role=dialog]')].filter(vis).map((d) => (d.innerText || '').replace(/\s+/g, ' ').slice(0, 200)),
    primary: [...stage.querySelectorAll('button')].filter((b) => vis(b) && !b.closest('main[aria-hidden=true]') && /grad-btn/.test(b.className)).map((b) => (b.getAttribute('aria-label') || b.innerText || '').trim().replace(/\s+/g, ' ') + (b.disabled ? ' [disabled]' : '')),
    hist: history.length,
  };
});
/** Print one step: where we are, what is on screen, which buttons exist; save a screenshot. */
export async function step(p, name, { shot = true, quiet = false } = {}) {
  await sleep(450);
  const l = await look(p); const b = await buttons(p).catch(() => []);
  if (shot) await shot5(p, name);
  if (!quiet) console.log(`\n[${name}] ${l.path}  mains=${l.mains} skel=${l.skeletons} primary=${JSON.stringify(l.primary)}\n  text: ${String(l.text).slice(0, 420)}\n  btns: ${b.join(' · ').slice(0, 520)}${l.dialogs?.length ? `\n  dialog: ${l.dialogs.join(' || ')}` : ''}`);
  return { ...l, buttons: b };
}
export const store = (p) => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('bolo-v1') || '{}').state || {}; } catch { return { broken: true }; } });
/** Press the keys of the on-screen number pad. */
export async function keypad(p, digits) { for (const d of digits) { await p.evaluate((k) => { const b = [...document.querySelectorAll('#stage [aria-label="Number pad"] button')].find((x) => x.getAttribute('aria-label') === k); b?.click(); }, d); await sleep(40); } }
export function report(p, label = '') {
  const calls = p.qa.api; const by = {};
  for (const c of calls) { const k = `${c.method} ${c.path.replace(/\?.*/, '')} ${c.status}`; by[k] = (by[k] || 0) + 1; }
  console.log(`\n--- ${label} api calls: ${Object.entries(by).map(([k, n]) => `${k} x${n}`).join(' | ')}`);
  console.log(`--- ${label} console errors (${p.qa.errors.length}):`); [...new Set(p.qa.errors)].slice(0, 40).forEach((e) => console.log('   ' + e));
  if (p.qa.bad.length) console.log(`--- ${label} non-api HTTP errors: ${[...new Set(p.qa.bad)].slice(0, 10).join(' | ')}`);
  console.log(`--- ${label} console warnings (${p.qa.warnings.length}):`); [...new Set(p.qa.warnings)].slice(0, 12).forEach((e) => console.log('   ' + e));
}
