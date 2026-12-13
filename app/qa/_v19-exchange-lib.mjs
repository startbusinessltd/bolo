// Helpers for the exchange tests (v19-exchange.mjs, v19-exchange-ws.mjs). Not a test itself.
// Accounts are written into users.json BEFORE the server starts and their tokens are forged with the server's own AUTH_SECRET (like qa/v5-backend-lib.mjs),
// so no SMS or OTP is used at all. Mobile numbers are 90000xxxxx only. Ports used here: 8990-8996 (inside 8970-8999, never 8787 or 5199).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { call, myEnv, setAdult, sleep, startServer, tmpDir } from './_v19-lib.mjs';

export const SECRET = 'qa-v19-secret-0123456789abcdef0123456789';       // the AUTH_SECRET that _v19-lib.mjs gives every test server
export const xport = (n) => { const p = 8990 + n; if (p < 8990 || p > 8996) throw new Error(`exchange test port ${p} is outside 8990-8996`); return p; };
const forge = (payload) => { const body = Buffer.from(JSON.stringify(payload)).toString('base64url'); return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`; };
let seq = 0;
const stamp = (Date.now() % 90000) + 1000;
/** n test accounts (90000xxxxx) written to <dir>/users.json. Returns [{ mobile, token, name }]. */
export function seedAccounts(dir, n) {
  const file = path.join(dir, 'users.json');
  let users = {}; try { users = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new */ }
  const out = [];
  for (let i = 0; i < n; i++) {
    const mobile = `90000${String((stamp + ++seq * 7) % 100000).padStart(5, '0')}`;
    const t = new Date(Date.now() - 60000).toISOString();
    users[mobile] = { name: '', v: 0, createdAt: t, lastLoginAt: t };
    const now = Math.floor(Date.now() / 1000);
    out.push({ mobile, name: '', token: forge({ m: mobile, v: 0, iat: now, exp: now + 86400 }), seen: [] });
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(users));
  return out;
}
/** The environment of an exchange test server: a test database, the switch, 18+ gate, the AI stub. */
export const exchangeEnv = (db, extra = {}) => ({ ...myEnv(db), EXCHANGE_ON: '1', AGE_GATE: '1', MIN_AGE: '18', BOLO_TEST_LLM: 'stub', FIND_MAX: '1000', ADMIN_KEY: 'qa-admin-key-0123456789', ...extra });
/** Seeds `n` accounts (the server reads users.json at start), starts the server. Returns the server object with .dir and .users. */
export async function start(port, db, extra = {}, n = 0) {
  const dir = tmpDir('xchg');
  const users = seedAccounts(dir, n);
  const s = await startServer(port, { ...exchangeEnv(db, extra), DATA_DIR: dir });
  s.users = users;
  return s;
}
/** Every response body of every api() call: the tests scan it for a mobile number. */
export const BODIES = [];
export const api = async (s, u, method, url, body, headers) => { const r = await call(s, u?.token || '', method, url, body, headers); BODIES.push(r.raw); return r; };
const NAMES = ['Alpha', 'Bravo', 'Cedar', 'Delta', 'Eagle', 'Fable', 'Gamma', 'Hotel', 'Indigo', 'Jolly', 'Karma', 'Lemon', 'Mango', 'Nobel', 'Olive', 'Pearl'];
/** An adult with a community profile (nickname + gender), ready for the exchange. */
export async function makeAdult(s, u, i) {
  const a = await setAdult(s, u);
  const name = `${NAMES[i % NAMES.length]}${20 + i}`;
  const p = await api(s, u, 'POST', '/api/me', { username: name, gender: 'na', avatar: 'a1', level: 'B1' });
  u.name = name; u.uid = p.json.uid;
  if (a.status !== 200 || p.status !== 200 || !p.json.callReady) throw new Error(`could not make an adult account: ${a.status}/${p.status}`);
  return u;
}
export const putProfile = (s, u, body) => api(s, u, 'PUT', '/api/exchange/profile', body);
/** Enable the exchange profile: teaches `native`, learns `target`. */
export const enable = (s, u, native, target, extra = {}) => putProfile(s, u, { enabled: true, nativeLang: native, targetLang: target, selfLevel: 'B1', goal: 'work', topics: ['intro', 'food'], ...extra });

/** A test WebSocket. */
export class Sock {
  constructor(s, u) {
    this.u = u; this.frames = []; this.closed = false;
    this.ws = new WebSocket(`ws://127.0.0.1:${s.port}/api/ws`);
    this.ws.on('message', (raw) => { const t = raw.toString(); u?.seen?.push(t); try { this.frames.push(JSON.parse(t)); } catch { this.frames.push({ t: '?' }); } });
    this.ws.on('close', () => { this.closed = true; }); this.ws.on('error', () => {});
    this.ws.once('open', () => this.send({ t: 'auth', token: u.token }));
  }
  send(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  async wait(t, ms = 4000, from = 0) { const end = Date.now() + ms; for (;;) { const f = this.frames.slice(from).find((x) => (typeof t === 'function' ? t(x) : x.t === t)); if (f) return f; if (Date.now() > end || this.closed) return null; await sleep(15); } }
  mark() { return this.frames.length; }
  has(t, from = 0) { return this.frames.slice(from).some((x) => (typeof t === 'function' ? t(x) : x.t === t)); }
  types(from = 0) { return this.frames.slice(from).map((f) => (f.t === 'error' ? `error:${f.code}` : f.t === 'xjoin_state' ? `xjoin_state:${f.state}` : f.t)).join(','); }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}
export const ready = async (s, u) => { const k = new Sock(s, u); await k.wait('ready'); return k; };
/** Inviter (a) invites b; b accepts. Returns the invitation id. */
export async function readyInvitation(s, a, b, extra = {}) {
  const inv = await api(s, a, 'POST', '/api/exchange/invitations', { toUid: b.uid, mode: 'now', ...extra });
  if (inv.status !== 200) throw new Error(`invite failed ${inv.status} ${inv.raw}`);
  const acc = await api(s, b, 'POST', `/api/exchange/invitations/${inv.json.invitation.id}/accept`);
  if (acc.status !== 200) throw new Error(`accept failed ${acc.status} ${acc.raw}`);
  return inv.json.invitation.id;
}
/** Both send xjoin and a call starts. Returns { ka, kb, callId, start } or throws. */
export async function startExchange(s, a, b, id) {
  const ka = await ready(s, a); const kb = await ready(s, b);
  ka.send({ t: 'xjoin', invitationId: id }); kb.send({ t: 'xjoin', invitationId: id });
  const sa = await ka.wait('start', 6000); const sb = await kb.wait('start', 6000);
  if (!sa || !sb) throw new Error(`call did not start: ${ka.types()} / ${kb.types()}`);
  return { ka, kb, callId: sa.callId, startA: sa, startB: sb };
}
export const multipart = async (s, token, url, fields, file) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  if (file) fd.append('audio', new Blob([file.data], { type: file.type || 'audio/webm' }), 'clip.webm');
  const r = await fetch(s.base + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* */ }
  return { status: r.status, json, raw };
};
export { sleep };
