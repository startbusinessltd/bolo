// Bolo v6 QA: GET /api/me must not say callReady:true for a paused or banned account (defect D14), and must keep the
// fields the app reads (suspendedUntil, banned) so the paused / banned screens still work.
// Own server first:  PORT=8881 DATA_DIR=<fresh folder> ADMIN_KEY=test-admin-key node server/index.js
// Then:  BOLO_URL=http://127.0.0.1:8881 node qa/v6-melpaused.mjs
const BASE = (process.env.BOLO_URL || 'http://127.0.0.1:8899').replace(/\/$/, '');
const KEY = process.env.ADMIN_KEY || 'test-admin-key';
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail).slice(0, 300)}`); };
const call = async (token, method, url, body, admin) => {
  const h = {}; if (token) h.Authorization = `Bearer ${token}`; if (admin) h['X-Admin-Key'] = KEY; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let json = {}; try { json = JSON.parse(t); } catch { /* */ }
  return { status: r.status, json };
};
const mobile = '9' + String(Date.now()).slice(-9);
const s = await call('', 'POST', '/api/auth/otp/send', { mobile });
if (!s.json.devCode) { console.log('FAIL  no devCode (is the API in dev mode?)'); process.exit(1); }
const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
const token = v.json.token;
await call(token, 'POST', '/api/me', { username: 'Mel' + Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 5).padEnd(5, 'x'), gender: 'female', adult: true, avatar: 'a1', level: 'B1', learnLang: 'en' });
const me = async () => (await call(token, 'GET', '/api/me')).json;
const act = (action) => call('', 'POST', '/api/admin/mod/action', { uid: u0.uid, action }, true);
const u0 = await me();
check('normal account: callReady true, not suspended, no banned field', u0.callReady === true && u0.suspendedUntil === 0 && !('banned' in u0), u0);
let r = await act('suspend_24h'); let m = await me();
check('paused account: callReady false, suspendedUntil still reported', r.status === 200 && m.callReady === false && m.suspendedUntil > Date.now(), m);
await act('lift'); m = await me();
check('after the pause is lifted: callReady true again', m.callReady === true && m.suspendedUntil === 0, m);
r = await act('ban'); m = await me();
check('banned account: callReady false, banned true', r.status === 200 && m.callReady === false && m.banned === true, m);
process.exit(failed ? 1 : 0);
