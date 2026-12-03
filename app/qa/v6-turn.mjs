// Bolo v6 QA: TURN credentials from GET /api/rtc/config must match what coturn (use-auth-secret) expects.
// coturn's "time-limited REST" scheme: username = "<expiryUnixSeconds>[:anything]", credential = base64(HMAC-SHA1(secret, username)).
// Plain Node, no dependency. Two modes:
//   1) Default (no BOLO_URL): this script starts its OWN two throwaway APIs (ports 8840 = TURN off, 8841 = TURN on, fresh temp
//      DATA_DIRs) and stops them by port-owner process at the end. Run from the app folder:  node qa/v6-turn.mjs
//   2) BOLO_URL=http://127.0.0.1:8841 TEST_TURN_URLS="..." TEST_TURN_SECRET="..." node qa/v6-turn.mjs
//      (you started the API yourself, dev mode, with TURN_URLS / TURN_SECRET set to those same values; the "unset" checks are skipped
//       unless BOLO_URL_OFF points at a second API that has no TURN variables.)
// Manual start of the "on" server, for reference:
//   TURN_URLS="turn:turn.example.test:3478?transport=udp,turns:turn.example.test:5349?transport=tcp" TURN_SECRET=<long random> PORT=8841 DATA_DIR=<fresh folder> node server/index.js
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } };
const info = (s) => console.log(`INFO  ${s}`);

const children = [];
async function startApi(port, env) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), `bolo-turn-${port}-`));
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: APP, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: data, TTS_CACHE_DIR: path.join(data, 'tts'), AUTH_REQUIRED: 'true', AUTH_SECRET: 'qa-turn-auth-' + crypto.randomBytes(12).toString('hex'), NODE_ENV: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', TURN_URLS: '', TURN_SECRET: '', ...env },
  });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  children.push(child);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/health'); return { base, out: () => out, data }; } catch { await sleep(200); } }
  throw new Error(`API on ${port} did not start: ${out.slice(-300)}`);
}
const stopAll = async () => { for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } } await sleep(300); };

async function call(base, token, url) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const r = await fetch(base + url, { headers });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw };
}
async function signIn(base, mobile) {
  const post = async (u, b) => { const r = await fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* */ } return { status: r.status, json }; };
  let s;
  for (let i = 0; i < 3; i++) { s = await post('/api/auth/otp/send', { mobile }); if (s.status !== 429) break; await sleep(((s.json.retryIn || 30) + 1) * 1000); }
  if (!s.json.devCode) throw new Error(`no devCode (status ${s.status}); is the API in dev mode?`);
  const v = await post('/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}
const hmacSha1b64 = (secret, text) => crypto.createHmac('sha1', secret).update(text).digest('base64');
const mk = (n) => String(9000074000 + n + (Date.now() % 900));

async function main() {
  const SECRET = process.env.TEST_TURN_SECRET || 'qa-turn-secret-' + crypto.randomBytes(24).toString('hex');
  // deliberately messy list: spaces, an empty item, a trailing comma, both turn: and turns:
  const RAW_URLS = process.env.TEST_TURN_URLS || ' turn:turn.example.test:3478?transport=udp , turns:turn.example.test:5349?transport=tcp ,, turn:turn.example.test:3478?transport=tcp,';
  const WANT_URLS = RAW_URLS.split(',').map((x) => x.trim()).filter(Boolean);

  let off = null; let on = null;
  if (process.env.BOLO_URL) {
    on = { base: process.env.BOLO_URL.replace(/\/$/, '') };
    if (process.env.BOLO_URL_OFF) off = { base: process.env.BOLO_URL_OFF.replace(/\/$/, '') };
  } else {
    off = await startApi(8840, {});
    on = await startApi(8841, { TURN_URLS: RAW_URLS, TURN_SECRET: SECRET });
  }

  console.log('\n== TURN variables unset');
  if (off) {
    const t = await signIn(off.base, mk(1));
    const r = await call(off.base, t, '/api/rtc/config');
    check('unset: 200 with iceServers', r.status === 200 && Array.isArray(r.json.iceServers), r);
    const all = (r.json.iceServers || []).flatMap((s) => [].concat(s.urls));
    check('unset: only STUN entries (no turn:/turns:)', all.length > 0 && all.every((u) => u.startsWith('stun:')), all);
    check('unset: no username/credential anywhere', (r.json.iceServers || []).every((s) => !s.username && !s.credential), r.raw);
  } else info('skipped (no BOLO_URL_OFF)');

  console.log('\n== TURN variables set');
  const tokA = await signIn(on.base, mk(2));
  const tokB = await signIn(on.base, mk(3));
  const before = Math.floor(Date.now() / 1000);
  const r = await call(on.base, tokA, '/api/rtc/config');
  const after = Math.floor(Date.now() / 1000);
  check('set: 200', r.status === 200, r);
  const servers = r.json.iceServers || [];
  const stun = servers.filter((s) => [].concat(s.urls).every((u) => u.startsWith('stun:')));
  const turn = servers.filter((s) => [].concat(s.urls).some((u) => /^turns?:/.test(u)));
  check('set: has a STUN entry', stun.length >= 1, servers);
  check('set: has one TURN entry with username and credential', turn.length === 1 && typeof turn[0].username === 'string' && typeof turn[0].credential === 'string', turn);
  const t = turn[0] || {};
  const urls = [].concat(t.urls || []);
  check('urls: split on commas, trimmed, empty items dropped (exactly the expected list, in order)', JSON.stringify(urls) === JSON.stringify(WANT_URLS), { got: urls, want: WANT_URLS });
  check('urls: no item has surrounding whitespace', urls.every((u) => u === u.trim() && u.length > 0), urls);
  check('urls: both turn: and turns: present', urls.some((u) => u.startsWith('turn:')) && urls.some((u) => u.startsWith('turns:')), urls);
  check('urls: ?transport=... kept intact (not split)', urls.some((u) => u.includes('?transport=udp')) && urls.some((u) => u.includes('?transport=tcp')), urls);

  // username = <expiryUnixSeconds>[:suffix]
  const m = /^(\d+)(?::(.+))?$/.exec(t.username || '');
  check('username: format <expiryUnixSeconds>[:suffix]', !!m, t.username);
  if (m) {
    const exp = Number(m[1]);
    check('username: expiry is in UNIX SECONDS (10 digits, not milliseconds)', m[1].length === 10, m[1]);
    check('username: expiry in the future by about 1 hour (3590..3610 s)', exp - before >= 3590 && exp - after <= 3610, { exp, before, after, ttl: exp - after });
    check('username: suffix present and has no colon (coturn splits at the first colon)', !!m[2] && !m[2].includes(':'), m[2]);
    check('username: suffix is not a phone number', !/\d{10}/.test(m[2] || ''), m[2]);
  }
  // independent computation
  const expected = hmacSha1b64(SECRET, t.username || '');
  check('credential EQUALS base64(HMAC-SHA1(secret, username)) computed independently', t.credential === expected, { got: t.credential, want: expected });
  check('credential is standard base64 of a 20-byte SHA-1 digest (28 chars, ends with "=")', /^[A-Za-z0-9+/]{27}=$/.test(t.credential || ''), t.credential);
  const wrong = [hmacSha1b64(SECRET, 'x' + t.username), crypto.createHmac('sha256', SECRET).update(t.username || '').digest('base64'), crypto.createHmac('sha1', SECRET).update(t.username || '').digest('hex')];
  check('credential differs from wrong-recipe values (control for the check above)', wrong.every((w) => w !== t.credential));
  check('secret never appears in the response body', !r.raw.includes(SECRET), 'secret leaked');
  const bodyB = await call(on.base, tokB, '/api/rtc/config');
  const tb = (bodyB.json.iceServers || []).find((s) => s.username) || {};
  check('second account gets its own username (different suffix) and a valid credential', tb.username && tb.username !== t.username && tb.credential === hmacSha1b64(SECRET, tb.username), { a: t.username, b: tb.username });
  const again = await call(on.base, tokA, '/api/rtc/config');
  const ta = (again.json.iceServers || []).find((s) => s.username) || {};
  check('same account: same suffix on a repeat call (stable uid)', (ta.username || '').split(':')[1] === (t.username || '').split(':')[1], { a: ta.username, b: t.username });
  // the secret must not be in any other response a signed-in user can read
  const others = [await call(on.base, tokA, '/api/me'), await call(on.base, null, '/api/health')];
  check('secret not in /api/me or /api/health', others.every((o) => !o.raw.includes(SECRET)));

  console.log('\n== access control and rate limit');
  const anon = await call(on.base, null, '/api/rtc/config');
  check('no sign-in -> 401', anon.status === 401, anon);
  check('anonymous answer has no iceServers', !anon.json.iceServers, anon.raw);
  const bad = await call(on.base, 'not.a.token', '/api/rtc/config');
  check('garbage token -> 401', bad.status === 401, bad);
  check('secret not in the 401 body', !anon.raw.includes(SECRET) && !bad.raw.includes(SECRET));
  // limit('rtc', 60) = 60 per minute per account. tokA already used 2.
  let first429 = 0; let n = 2; let r429 = null;
  for (let i = 0; i < 70; i++) { const x = await call(on.base, tokA, '/api/rtc/config'); n++; if (x.status === 429) { first429 = n; r429 = x; break; } }
  check('rate limit exists: 429 TOO_MANY after about 60 requests in a minute', first429 >= 58 && first429 <= 63 && r429?.json?.error === 'TOO_MANY', { first429, r429 });
  check('rate limit is per account (another account still works)', (await call(on.base, tokB, '/api/rtc/config')).status === 200);
  check('429 body does not leak the secret', !(r429?.raw || '').includes(SECRET));

  console.log('\n== coturn parsing model');
  // What coturn does with this username: strip at the first ":", read the number as a Unix time, compare with now; the password is
  // the base64 HMAC-SHA1. Nothing else is needed (no encoding of the secret, no extra suffix rules).
  const colon = (t.username || '').indexOf(':');
  check('coturn reads the timestamp before the first colon as an integer', Number.isInteger(Number((t.username || '').slice(0, colon))));
  info('Cannot be checked here: a real coturn accepting these credentials (no TURN server available). Use deploy/turn/turn-test.html and turnutils_uclient.');
}

try { await main(); } catch (e) { check('script ran without an error', false, String(e.stack || e)); } finally { await stopAll(); }
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log('FAILED:\n - ' + fails.join('\n - '));
process.exit(failed ? 1 : 0);
