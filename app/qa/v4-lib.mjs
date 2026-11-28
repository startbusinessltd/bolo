// Shared helpers for the v4 QA browser scripts (qa/v4-*.mjs). Drives the installed Chrome through puppeteer-core.
// Accounts are created once through the OTP endpoints of the running dev API and cached in the OS temp folder
// (OTP sends are limited to 30 per IP per hour), so re-runs do not sign in again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

export const WEB = (process.env.QA_WEB || 'http://127.0.0.1:5199').replace(/\/$/, '');
export const API = (process.env.QA_API || 'http://127.0.0.1:8787').replace(/\/$/, '');
// QA_SET=cg (v5 calls/games cycle): its own accounts (9000042300+), token cache and screenshot folder, so two QA runs
// can share one dev stack. Unset = the v4 behaviour, unchanged.
const SET = process.env.QA_SET || '';
if (SET === 'cg' && !process.env.QA_HEALTH_KEY) process.env.QA_HEALTH_KEY = 'qa-health';
// QA_SHOTS: another folder for the screenshots (a regression re-run that must not overwrite a QA cycle's evidence)
export const SHOTS = path.resolve(process.env.QA_SHOTS || (SET === 'cg' ? 'qa/shots-v5' : 'qa/shots-v4'));
fs.mkdirSync(SHOTS, { recursive: true });
// QA_CG_FRESH=1 (with QA_SET=cg): the same eight people on fresh numbers 9000042400+ with usernames "Cx...", for a run on
// a day when the cycle's own accounts have already reached the daily XP / medal limits. Its own token cache.
const FRESH = SET === 'cg' && process.env.QA_CG_FRESH === '1';
const CACHE = path.join(os.tmpdir(), FRESH ? 'bolo-qa-cgx-accounts.json' : SET ? `bolo-qa-${SET}-accounts.json` : 'bolo-qa-v4-accounts.json');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function http(token, method, url, body) {
  const headers = {}; if (process.env.QA_HEALTH_KEY && url === '/api/health') headers['X-Health-Key'] = process.env.QA_HEALTH_KEY; if (token) headers.Authorization = `Bearer ${token}`; if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(API + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text };
}

/** People used by the browser tests. Real-looking names on purpose: the leak scans search for them. */
export const PEOPLE = SET === 'cg' ? {
  A: { mobile: '9000042300', name: 'Shrinivas Deshpande', id: { username: 'CgCalmFalcon', gender: 'male', adult: true, avatar: 'a2', level: 'B1' } },
  B: { mobile: '9000042301', name: 'Nasreen Qureshi', id: { username: 'CgBraveLotus', gender: 'female', adult: true, avatar: 'a3', level: 'B1' } },
  C: { mobile: '9000042302', name: 'Balwinder Dhillon', id: { username: 'CgSwiftTiger', gender: 'male', adult: true, avatar: 'a4', level: 'B1' } },
  D: { mobile: '9000042303', name: 'Meenakshi Iyengar', id: null },
  G: { mobile: '9000042304', name: 'Gurcharan Bhullar', id: { username: 'CgJollyRobin', gender: 'na', adult: true, avatar: 'a1', level: 'B1' } },
  E: { mobile: '9000042305', name: 'Sharmishtha Mukherjee', id: { username: 'CgKindOwl', gender: 'female', adult: true, avatar: 'a5', level: 'B1' } },
  F: { mobile: '9000042306', name: 'Yashwant Ranade', id: { username: 'CgEagerKite', gender: 'na', adult: true, avatar: 'a1', level: 'B1' } },
  H: { mobile: '9000042307', name: 'Thangaraj Pandian', id: { username: 'CgWittyMaple', gender: 'other', adult: true, avatar: 'a2', level: 'B1' } },
} : {
  A: { mobile: '9000041101', name: 'Raghavendra Kulkarni', id: { username: 'QaCalmFalcon', gender: 'male', adult: true, avatar: 'a2', level: 'B1' } },
  B: { mobile: '9000041102', name: 'Fatima Sheikh', id: { username: 'QaBraveLotus', gender: 'female', adult: true, avatar: 'a3', level: 'B1' } },
  C: { mobile: '9000041103', name: 'Devendra Chauhan', id: { username: 'QaSwiftTiger', gender: 'male', adult: true, avatar: 'a4', level: 'B1' } },
  D: { mobile: '9000041104', name: 'Lakshmi Narayanan', id: null },                 // no identity: gate + /identity screen
  G: { mobile: process.env.QA_G_MOBILE || '9000041105', name: 'Harpreet Sandhu', id: { username: process.env.QA_G_USER || 'QaJollyRobin', gender: 'na', adult: true, avatar: 'a1', level: 'B1' } },   // games
  T: { mobile: '9000041106', name: 'Ananya Banerjee', id: { username: 'QaKindOwl', gender: 'female', adult: true, avatar: 'a5', level: 'B1' } },   // tutor / profile
  L: { mobile: '9000041107', name: 'Latency Probe', id: { username: 'QaEagerKite', gender: 'na', adult: true, avatar: 'a1', level: 'B1' } },
};

if (FRESH) for (const p of Object.values(PEOPLE)) { p.mobile = p.mobile.replace(/^90000423/, '90000424'); if (p.id) p.id = { ...p.id, username: p.id.username.replace(/^Cg/, 'Cx') }; }

export async function account(key) {
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* first run */ }
  const p = PEOPLE[key]; let u = cache[key];
  if (u && (await http(u.token, 'GET', '/api/me')).status !== 200) u = null;
  if (!u) {
    const s = await http(null, 'POST', '/api/auth/otp/send', { mobile: p.mobile });
    if (!s.json.devCode) throw new Error(`otp send for ${key}: ${s.status} ${s.text}`);
    const v = await http(null, 'POST', '/api/auth/otp/verify', { mobile: p.mobile, code: s.json.devCode });
    u = { key, mobile: p.mobile, name: p.name, token: v.json.token };
    await http(u.token, 'POST', '/api/auth/profile', { name: p.name });
    if (p.id) { const m = await http(u.token, 'POST', '/api/me', p.id); if (m.status !== 200) throw new Error(`identity for ${key}: ${m.text}`); }
    cache[key] = u; fs.writeFileSync(CACHE, JSON.stringify(cache));
  }
  const me = (await http(u.token, 'GET', '/api/me')).json;
  return { ...u, uid: me.uid, username: me.username, me };
}
export function forget(key) { let c = {}; try { c = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* none */ } delete c[key]; fs.writeFileSync(CACHE, JSON.stringify(c)); }

export const launch = () => puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});

// Runs in the page before any app code: records every RTCPeerConnection, microphone stream and signaling frame.
const HOOK = () => {
  window.__pcs = []; window.__mics = []; window.__ws = []; window.__marks = {};
  const O = window.RTCPeerConnection;
  window.RTCPeerConnection = function (...a) {
    const pc = new O(...a); window.__pcs.push(pc); window.__marks.pcCreated = Date.now();
    pc.addEventListener('connectionstatechange', () => { window.__marks['pc_' + pc.connectionState] ??= Date.now(); });
    pc.addEventListener('track', () => { window.__marks.track ??= Date.now(); });
    return pc;
  };
  window.RTCPeerConnection.prototype = O.prototype;
  const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => { const s = await gum(c); window.__mics.push(s); return s; };
  const W = window.WebSocket;
  window.WebSocket = function (url, p) {
    const ws = p ? new W(url, p) : new W(url);
    if (String(url).includes('/api/ws')) {
      const send = ws.send.bind(ws);
      ws.send = (d) => { window.__ws.push({ dir: 'out', at: Date.now(), d: String(d).slice(0, 60) }); return send(d); };
      ws.addEventListener('message', (e) => window.__ws.push({ dir: 'in', at: Date.now(), d: String(e.data).slice(0, 60) }));
    }
    return ws;
  };
  window.WebSocket.prototype = W.prototype; Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  window.__stats = async () => {
    const pc = window.__pcs[window.__pcs.length - 1]; if (!pc) return null;
    const o = { conn: pc.connectionState, ice: pc.iceConnectionState, n: window.__pcs.length };
    (await pc.getStats()).forEach((s) => {
      if (s.type === 'inbound-rtp') o.in = { bytes: s.bytesReceived, packets: s.packetsReceived, level: s.audioLevel, energy: s.totalAudioEnergy };
      if (s.type === 'outbound-rtp') o.out = { bytes: s.bytesSent, packets: s.packetsSent };
      if (s.type === 'media-source') o.src = { level: s.audioLevel, energy: s.totalAudioEnergy };
      if (s.type === 'candidate-pair' && s.nominated) o.rtt = s.currentRoundTripTime;
    });
    return o;
  };
  window.__micState = () => window.__mics.map((s) => s.getTracks().map((t) => t.readyState).join('/'));
};

/**
 * A signed-in page in its own (incognito) browser context. Everything the page receives is kept for the leak scans:
 * page.qa = { errors, bad (HTTP >= 400), bodies (API response bodies), frames (signaling frames via CDP), inputs }.
 */
export async function openUser(browser, user, { width = 412, height = 880, to = '/home', extra = {}, signedIn = true } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.qa = { errors: [], warnings: [], bad: [], bodies: [], frames: [], ctx };
  const where = () => { try { return new URL(page.url()).pathname; } catch { return '?'; } };
  page.on('pageerror', (e) => page.qa.errors.push(`${where()} :: pageerror ${e.message}`));
  page.on('console', (m) => { const t = m.text(); if (/favicon|Download the React DevTools|\[vite\]/.test(t)) return; if (m.type() === 'error') page.qa.errors.push(`${where()} :: console.error ${t.slice(0, 240)}`); else if (m.type() === 'warn') page.qa.warnings.push(`${where()} :: console.warn ${t.slice(0, 240)}`); });
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText || '')) page.qa.bad.push(`${where()} -> FAILED ${r.method()} ${r.url().slice(0, 110)} ${r.failure()?.errorText}`); });
  page.on('response', async (r) => {
    const u = r.url(); if (r.status() >= 400) page.qa.bad.push(`${where()} -> ${r.status()} ${r.request().method()} ${u.replace(WEB, '').slice(0, 110)}`);
    if (u.includes('/api/')) { try { page.qa.bodies.push({ url: u.replace(WEB, ''), status: r.status(), body: await r.text() }); } catch { /* body gone (navigation) */ } }
  });
  const cdp = await page.createCDPSession(); await cdp.send('Network.enable');
  cdp.on('Network.webSocketFrameReceived', (e) => page.qa.frames.push({ dir: 'in', at: Date.now(), data: e.response.payloadData }));
  cdp.on('Network.webSocketFrameSent', (e) => page.qa.frames.push({ dir: 'out', at: Date.now(), data: e.response.payloadData }));
  await page.evaluateOnNewDocument(HOOK);
  await page.goto(WEB + '/welcome', { waitUntil: 'domcontentloaded' });
  if (signedIn && user) await page.evaluate((st) => localStorage.setItem('bolo-v1', JSON.stringify({ state: st, version: 0 })), { token: user.token, onboarded: true, guest: false, name: user.name, phone: user.mobile, micGranted: true, ...extra });
  await page.goto(WEB + to, { waitUntil: 'networkidle2' });
  await sleep(900);
  return page;
}

export const pathOf = (p) => new URL(p.url()).pathname;
// During a route change the leaving screen stays in the DOM for ~0.3 s as <main aria-hidden="true">: it is ignored.
export const textOf = (p) => p.evaluate(() => [...document.querySelectorAll('#stage > *')].filter((m) => m.getAttribute('aria-hidden') !== 'true').map((m) => m.innerText || '').join(' ').replace(/\s+/g, ' ').trim());
export const buttons = (p) => p.evaluate(() => [...document.querySelectorAll('#stage button, #stage a')].filter((x) => x.offsetParent !== null && !x.closest('main[aria-hidden=true]')).map((x) => (x.getAttribute('aria-label') || x.innerText || '').trim().replace(/\s+/g, ' ') + (x.disabled ? ' [disabled]' : '')).filter(Boolean));
/** Click the first enabled visible button / link whose label matches. Returns the label, or null. */
export const tap = (p, re) => p.evaluate((src, flags) => {
  const r = new RegExp(src, flags);
  const el = [...document.querySelectorAll('#stage button, #stage a, #stage [role=radio], #stage [role=switch]')].find((x) => !x.disabled && x.offsetParent !== null && !x.closest('main[aria-hidden=true]') && r.test((x.getAttribute('aria-label') || x.innerText || '').trim().replace(/\s+/g, ' ')));
  if (el) el.click(); return el ? (el.getAttribute('aria-label') || el.innerText).trim().replace(/\s+/g, ' ').slice(0, 50) : null;
}, re.source, re.flags.includes('i') ? 'i' : 'i');
/**
 * Profile -> "Sign out" -> the confirmation sheet's own "Sign out" (signing out asks first since v5).
 * Returns the label that was tapped last, or null when there was no Sign out button.
 */
export async function signOutTap(p) {
  const first = await tap(p, /^Sign out$/);
  if (!first) return null;
  const sheet = await until(() => p.evaluate(() => !!document.querySelector('#stage [role=dialog]')), 3000);
  if (!sheet) return first;                                 // a build without the sheet: the first tap already signed out
  await sleep(450);                                         // the sheet slides in
  return p.evaluate(() => { const b = [...document.querySelectorAll('#stage [role=dialog] button')].find((x) => !x.disabled && /^Sign out$/.test((x.innerText || '').trim())); if (b) b.click(); return b ? 'Sign out (confirmed in the sheet)' : null; });
}
/** Client-side navigation, the way the app itself moves (no page reload). */
export const go = async (p, to, ms = 1200) => { await p.evaluate((t) => { history.pushState({}, '', t); dispatchEvent(new PopStateEvent('popstate')); }, to); await sleep(ms); };
export async function until(fn, ms = 10000, step = 100) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } }
export const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, (SET === 'cg' && !name.startsWith('cg-') ? 'cg-' : '') + (name.endsWith('.png') ? name : name + '.png')) });

/** Layout facts of the current screen: horizontal scroll, small touch targets, text inputs, clipped text, nav state. */
export const audit = (p) => p.evaluate(() => {
  const stage = document.getElementById('stage'); const sr = stage.getBoundingClientRect();
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
  const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  const out = { hscroll: [], small: [], inputs: [], offscreen: [], underNav: [], clipped: [], nav: null };
  if (document.documentElement.scrollWidth > innerWidth + 1) out.hscroll.push(`document ${document.documentElement.scrollWidth} > ${innerWidth}`);
  const nav = stage.querySelector('nav[aria-label="Main"]'); const navTop = nav ? nav.getBoundingClientRect().top : Infinity;
  for (const el of stage.querySelectorAll('*')) {
    if (!vis(el) || el.closest('main[aria-hidden=true]')) continue;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    // a vertical scroller that also scrolls sideways = unwanted horizontal scroll (deliberate chip rows are overflow-x:auto with overflow-y hidden/visible and are skipped)
    if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollWidth > el.clientWidth + 1) out.hscroll.push(`${el.tagName}.${String(el.className).slice(0, 40)} ${el.scrollWidth} > ${el.clientWidth}`);
    if (el.matches('button, a, [role=radio], [role=switch], [role=button], input, select, textarea')) {
      // inside a sideways chip row an item may be partly outside on purpose
      const inRow = el.closest('.overflow-x-auto');
      if ((r.width < 44 || r.height < 44) && !el.closest('[aria-hidden=true]')) out.small.push(`${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (!inRow && (r.left < sr.left - 1 || r.right > sr.right + 1)) out.offscreen.push(`${label(el)} x ${Math.round(r.left)}..${Math.round(r.right)}`);
      if (nav && !nav.contains(el) && r.bottom > navTop + 2 && r.top < navTop + 60 && !el.closest('[role=dialog]')) {
        // only a problem when it cannot be scrolled clear of the nav
        const sc = el.closest('.overflow-y-auto, main'); if (!sc || sc.getBoundingClientRect().bottom > navTop + 2) out.underNav.push(`${label(el)} bottom ${Math.round(r.bottom)} > nav ${Math.round(navTop)}`);
      }
    }
    if (el.matches('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=hidden]), textarea, [contenteditable=true]')) out.inputs.push(`${el.tagName} type=${el.getAttribute('type') || 'text'} ${label(el)}`);
    // single-line text that is cut without an ellipsis
    if (el.children.length === 0 && el.innerText && el.scrollWidth > el.clientWidth + 2 && cs.overflow !== 'visible' && cs.textOverflow !== 'ellipsis' && cs.whiteSpace === 'nowrap') out.clipped.push(`${label(el)} ${el.scrollWidth}>${el.clientWidth}`);
  }
  if (nav) out.nav = [...nav.querySelectorAll('a, button')].map((a) => ({ label: label(a), active: a.getAttribute('aria-current') === 'page' || /text-cyan|text-ink(?!\/)/.test(a.className) && !/text-dim|text-muted/.test(a.className), cur: a.getAttribute('aria-current'), h: Math.round(a.getBoundingClientRect().height), w: Math.round(a.getBoundingClientRect().width) }));
  return out;
});

export function Tally(title) {
  const rows = []; let pass = 0; let fail = 0; let na = 0;
  return {
    ok(name, cond, detail = '') { const s = cond ? 'PASS' : 'FAIL'; if (cond) pass++; else fail++; rows.push({ s, name, detail }); console.log(`${s}  ${name}${detail !== '' && detail !== undefined ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); return !!cond; },
    na(name, why) { na++; rows.push({ s: 'N/A', name, detail: why }); console.log(`N/A   ${name}  -> ${why}`); },
    info(s) { console.log(`INFO  ${s}`); },
    done() { console.log(`\n${title}: ${pass} passed, ${fail} failed, ${na} not testable`); return { pass, fail, na, rows }; },
  };
}
