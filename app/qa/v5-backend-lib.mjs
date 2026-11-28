// Bolo v5 backend QA — shared helpers. Every v5-backend-*.mjs script starts its OWN throwaway API on port 8811
// (override with QA_PORT) with a fresh DATA_DIR in the OS temp folder, and stops it at the end.
// Accounts are seeded straight into users.json and their tokens are forged with the instance's own AUTH_SECRET,
// so a run does not eat the OTP budget (30 sends per IP per hour). OTP itself is tested through the real endpoints.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PORT = Number(process.env.QA_PORT || 8811);
export const BASE = `http://127.0.0.1:${PORT}`;
export const SECRET = 'qa5-secret-' + crypto.randomBytes(8).toString('hex');
export const HEALTH_KEY = 'qa-health';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const tmpDir = (tag = 'd') => fs.mkdtempSync(path.join(os.tmpdir(), `bolo-qa5-${tag}-`));

let passed = 0; let failed = 0; const fails = [];
export const check = (name, ok, detail = '') => {
  const d = detail ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : '';
  if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}${d}`); }
  return !!ok;
};
export const info = (s) => console.log(`INFO  ${s}`);
export const section = (s) => console.log(`\n== ${s}`);
export const summary = () => { console.log(`\n${passed} passed, ${failed} failed`); if (fails.length) console.log('FAILED:\n - ' + fails.join('\n - ')); return { passed, failed }; };

/** Start the API. Returns { stop, kill, log, alive, data }. */
export async function startServer({ data = tmpDir(), env = {} } = {}) {
  const tts = path.join(data, 'tts-cache');
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR: data, TTS_CACHE_DIR: tts, AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, HEALTH_KEY, NODE_ENV: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const s = { data, child, out: '', exited: false, code: null };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', (code, sig) => { s.exited = true; s.code = code ?? sig; });
  for (let i = 0; i < 60; i++) { try { await fetch(BASE + '/api/health'); break; } catch { if (s.exited) break; await sleep(200); } }
  s.alive = async () => { if (s.exited) return false; try { return (await fetch(BASE + '/api/health', { signal: AbortSignal.timeout(4000) })).ok; } catch { return false; } };
  s.log = () => s.out;
  s.kill = async () => { if (!s.exited) { child.kill('SIGKILL'); for (let i = 0; i < 50 && !s.exited; i++) await sleep(50); } };
  s.stop = s.kill;
  return s;
}

export const forge = (payload) => { const body = Buffer.from(JSON.stringify(payload)).toString('base64url'); return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`; };
export const tokenFor = (mobile, v = 0) => { const now = Math.floor(Date.now() / 1000); return forge({ m: mobile, v, iat: now, exp: now + 86400 }); };

let seq = 0;
export const newMobile = () => `97${String(Date.now() % 1e5).padStart(5, '0')}${String(seq++).padStart(3, '0')}`;
/** Write accounts into users.json BEFORE the server starts. list: [{ name }] -> [{ mobile, name, token }]. */
export function seedUsers(data, list) {
  const file = path.join(data, 'users.json');
  let users = {}; try { users = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new */ }
  const out = [];
  for (const u of list) {
    const mobile = u.mobile || newMobile();
    users[mobile] = { name: u.name || '', v: 0, createdAt: new Date().toISOString(), lastLoginAt: new Date().toISOString() };
    out.push({ ...u, mobile, name: u.name || '', token: tokenFor(mobile), seen: [] });
  }
  fs.writeFileSync(file, JSON.stringify(users));
  return out;
}
export const readJson = (data, name) => { try { return JSON.parse(fs.readFileSync(path.join(data, name), 'utf8')); } catch { return null; } };

export async function http(user, method, url, body, { raw = false, headers: extra = {} } = {}) {
  const headers = { ...extra };
  const tok = typeof user === 'string' ? user : user?.token;
  if (tok) headers.Authorization = `Bearer ${tok}`;
  if (body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  try {
    const r = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const text = await r.text();
    if (user && typeof user === 'object' && user.seen) user.seen.push(text);
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json: json || {}, text, isJson: json !== null, ctype: r.headers.get('content-type') || '' };
  } catch (e) { return { status: 0, json: {}, text: `NETWORK ${e.name}: ${e.message} ${e.cause?.code || ''}`, isJson: false, ctype: '' }; }
}
export const get = (u, url, o) => http(u, 'GET', url, undefined, o);
export const post = (u, url, b = {}, o) => http(u, 'POST', url, b, o);

/** Set up a call-ready community profile through the real API. */
export async function ready(u, id) {
  const m = await post(u, '/api/me', { adult: true, ...id });
  if (m.status !== 200) throw new Error(`setup ${u.mobile} ${m.text}`);
  u.uid = m.json.uid; u.username = m.json.username;
  return u;
}

export class Sock {
  constructor(user, { auth = true } = {}) {
    this.user = user; this.frames = []; this.closed = false; this.code = 0;
    this.ws = new WebSocket(BASE.replace('http', 'ws') + '/api/ws', { maxPayload: 1 << 20 });
    this.ws.on('message', (raw) => { const s = raw.toString(); if (user?.seen) user.seen.push(s); try { this.frames.push(JSON.parse(s)); } catch { this.frames.push({ t: '?', raw: s }); } });
    this.ws.on('close', (c) => { this.closed = true; this.code = c; }); this.ws.on('error', () => {});
    this.open = new Promise((r) => { this.ws.once('open', () => r(true)); this.ws.once('close', () => r(false)); this.ws.once('error', () => r(false)); });
    if (auth && user) this.open.then((ok) => ok && this.send({ t: 'auth', token: user.token }));
  }
  send(o) { if (this.ws.readyState === 1) this.ws.send(typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o)); }
  async wait(t, ms = 3000, from = 0) { const end = Date.now() + ms; for (;;) { const f = this.frames.slice(from).find((x) => (typeof t === 'function' ? t(x) : x.t === t)); if (f) return f; if (Date.now() > end || this.closed) return null; await sleep(15); } }
  has(t, from = 0) { return this.frames.slice(from).some((x) => x.t === t); }
  mark() { return this.frames.length; }
  types(from = 0) { return this.frames.slice(from).map((f) => (f.t === 'error' ? `error:${f.code}` : f.t === 'ended' ? `ended:${f.reason}` : f.t)).join(','); }
  close() { try { this.ws.close(); } catch { /* closed */ } }
  terminate() { try { this.ws.terminate(); } catch { /* closed */ } }
}
export const F = { lang: 'en', level: 'B1', pref: 'any', mode: 'talk' };
export const health = async () => (await get(null, '/api/health', { headers: { 'X-Health-Key': HEALTH_KEY } })).json;

/** Two ready sockets -> a started call. Returns { a, b, callId } (a, b are Socks). */
export async function startCall(A, B, f = F) {
  const a = new Sock(A); const b = new Sock(B);
  await a.wait('ready'); await b.wait('ready');
  a.send({ t: 'find', ...f }); await a.wait('queued');
  b.send({ t: 'find', ...f });
  const ma = await a.wait('matched'); const mb = await b.wait('matched');
  if (!ma || !mb) return { a, b, callId: null, matched: false };
  a.send({ t: 'accept' }); b.send({ t: 'accept' });
  const sa = await a.wait('start'); await b.wait('start');
  return { a, b, callId: ma.callId, matched: true, started: !!sa };
}
/** Every frame and body `u` received must not contain another account's mobile or real-name words. */
export function leaks(u, others) {
  const hay = u.seen.join('\n').toLowerCase();
  const hits = [];
  for (const o of others) {
    if (o.mobile === u.mobile) continue;
    if (hay.includes(o.mobile)) hits.push(`mobile of ${o.name || o.mobile}`);
    for (const w of String(o.name || '').toLowerCase().split(/\s+/).filter((x) => x.length >= 4)) if (hay.includes(w)) hits.push(`name word "${w}"`);
    if (o.token && hay.includes(o.token.toLowerCase())) hits.push('token');
  }
  return hits;
}
