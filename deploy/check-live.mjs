#!/usr/bin/env node
// Bolo "check-live": a READ-ONLY health and version check of a running Bolo server.
//
//   node deploy/check-live.mjs https://bolo.bsoft.ltd
//   node deploy/check-live.mjs http://127.0.0.1:8830 --json
//
// What it does (and ONLY this):
//   * sends a handful of plain GET requests with NO password, NO key and NO cookie;
//   * never sends POST / PUT / DELETE, never logs in, never sends an SMS;
//   * prints a table and tells you which "feature level" the code on that server has.
// It works like this: a route that exists but needs sign-in answers 401, a route that does not exist answers 404.
// So a 401 on /api/me/data proves "this server has cloud saving" without ever touching anybody's data.
//
// Exit code (for CI or a cron job):  0 = everything fine   1 = a problem was found   2 = wrong use of the command
// Options:
//   --json                  print one JSON object instead of the table
//   --strict                warnings also give exit code 1
//   --expect=a,b,c          these features MUST be present, else exit 1.
//                           names: account, cloud, admin2, moderation, voices, rtc   (or --expect=latest for all of them)
//   --timeout=ms            per request, default 10000
//   --label=NAME            which environment you are checking (staging, production ...). Printed in the result, so a report is never
//                           mistaken for another server. Note: accounts on a dev/staging server must NOT be copied to production
//                           without a decision about the people's consent (their phone numbers were given for that server).
//   --help
//
// Plain Node 18+, no packages.
import tls from 'node:tls';

const args = process.argv.slice(2);
const flag = (n) => args.some((a) => a === `--${n}`);
const opt = (n, d = '') => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base0 = args.find((a) => !a.startsWith('--'));

if (flag('help') || !base0) {
  console.log('Usage: node deploy/check-live.mjs <baseUrl> [--json] [--strict] [--expect=latest|account,cloud,admin2,moderation,voices,rtc] [--timeout=ms] [--label=staging|production]');
  console.log('Example: node deploy/check-live.mjs https://bolo.bsoft.ltd');
  process.exit(flag('help') ? 0 : 2);
}
let BASE;
try { BASE = new URL(base0); } catch { console.error(`Not a web address: ${base0}`); process.exit(2); }
if (!/^https?:$/.test(BASE.protocol)) { console.error('The address must start with http:// or https://'); process.exit(2); }
const ROOT = BASE.origin;
const LABEL = opt('label', '') || '(no label: pass --label=staging or --label=production)';
const TIMEOUT = Math.max(1000, Number(opt('timeout', '10000')) || 10000);
const EXPECT = (() => {
  const v = opt('expect', '');
  if (v === 'latest') return ['account', 'cloud', 'admin2', 'moderation', 'voices', 'rtc'];
  return v.split(',').map((s) => s.trim()).filter(Boolean);
})();

// ------------------------------------------------------------------ the requests (all GET, nothing else)
const PATHS = ['/api/health', '/api/admin/ping', '/api/me/data', '/api/account/export', '/api/voices', '/api/rtc/config', '/api/admin'];

async function get(path) {
  const t0 = Date.now();
  try {
    const r = await fetch(ROOT + path, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'bolo-check-live/1 (read-only)', Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON, fine */ }
    return { path, status: r.status, headers: r.headers, text, json, ms: Date.now() - t0 };
  } catch (e) {
    return { path, status: 0, headers: new Headers(), text: '', json: null, ms: Date.now() - t0, error: e?.cause?.code || e?.cause?.message || e?.message || String(e) };
  }
}

// How many days the HTTPS certificate still has. A TLS handshake only; no web request is made.
function certDaysLeft() {
  return new Promise((resolve) => {
    if (BASE.protocol !== 'https:') return resolve(null);
    const s = tls.connect({ host: BASE.hostname, port: Number(BASE.port || 443), servername: BASE.hostname, timeout: TIMEOUT }, () => {
      const c = s.getPeerCertificate();
      s.end();
      const end = c && c.valid_to ? Date.parse(c.valid_to) : NaN;
      resolve(Number.isFinite(end) ? Math.floor((end - Date.now()) / 86400000) : null);
    });
    s.on('error', () => resolve(null));
    s.on('timeout', () => { s.destroy(); resolve(null); });
  });
}

const [health, adminPing, meData, exportR, voices, rtc, adminPage] = await Promise.all(PATHS.map(get));
const certDays = await certDaysLeft();

// ------------------------------------------------------------------ what the answers mean
const exists = (r) => r.status === 401 || r.status === 403 || r.status === 200 || r.status === 429;   // answered like a real route
const missing = (r) => r.status === 404;

const features = {
  account: { label: 'account delete + data export', has: exists(exportR), known: exportR.status !== 0 && exportR.status < 500, how: `/api/account/export -> ${exportR.status}` },
  cloud: { label: 'cloud saving (saved learner data)', has: exists(meData), known: meData.status !== 0 && meData.status < 500, how: `/api/me/data -> ${meData.status}` },
  admin2: { label: 'new admin panel (key rules, growth card)', has: adminPing.status === 200 && adminPing.json && typeof adminPing.json.configured === 'boolean', known: adminPing.status !== 0 && adminPing.status < 500, how: `/api/admin/ping -> ${adminPing.status}` },
  voices: { label: 'voices list', has: exists(voices), known: voices.status !== 0 && voices.status < 500, how: `/api/voices -> ${voices.status}` },
  rtc: { label: 'call relay settings (TURN route)', has: exists(rtc), known: rtc.status !== 0 && rtc.status < 500, how: `/api/rtc/config -> ${rtc.status}` },
};
// Moderation (reports, pauses, bans) shipped together with the new admin panel. We cannot see it without a key, so this is an inference.
features.moderation = { label: 'moderation tools (reports, pauses, bans)', has: features.admin2.has, known: features.admin2.known, inferred: true, how: 'inferred from the new admin panel' };

const has = Object.entries(features).filter(([, f]) => f.has).map(([, f]) => f.label);
const lacks = Object.entries(features).filter(([, f]) => f.known && !f.has).map(([, f]) => f.label);
const unknown = Object.entries(features).filter(([, f]) => !f.known).map(([, f]) => f.label);

// ------------------------------------------------------------------ checks (ok / warn / fail)
const rows = [];
const add = (area, level, what, detail = '') => rows.push({ area, level, what, detail });

if (health.status === 0) add('server', 'fail', 'Server does not answer', health.error || 'no connection');
else if (health.status !== 200 || !health.json || health.json.ok !== true) add('server', 'fail', `/api/health did not say ok:true (status ${health.status})`, health.text.slice(0, 120));
else add('server', 'ok', `Server is up (answered in ${health.ms} ms)`);

const flags = health.json && health.json.ok === true ? health.json : null;
if (flags) {
  const show = ['llm', 'stt', 'mithi', 'auth', 'sms'].map((k) => `${k}=${flags[k] === true ? 'yes' : flags[k] === false ? 'NO' : '?'}`).join('  ');
  add('health flags', 'info', show);
  if (flags.auth !== true) add('sign-in', BASE.protocol === 'https:' ? 'fail' : 'warn', 'Sign-in is not required (auth=false)', 'In production every account route must need sign-in (AUTH_REQUIRED).');
  if (flags.sms !== true) add('SMS', BASE.protocol === 'https:' ? 'fail' : 'warn', 'SMS is not configured (sms=false)', 'Nobody can receive a sign-in code: set FAST2SMS_API_KEY.');
  if (flags.llm !== true) add('AI chat', 'warn', 'No AI chat key (llm=false)', 'GROQ_API_KEY / OPENROUTER_API_KEY.');
  if (flags.stt !== true) add('speech to text', 'warn', 'No speech-to-text key (stt=false)', 'GROQ_API_KEY.');
  if (flags.mithi !== true) add('voice server', 'warn', 'Studio voice server (Mithi) not reachable (mithi=false)', 'The app falls back to the phone voice.');
  const extra = Object.keys(flags).filter((k) => !['ok', 'llm', 'stt', 'mithi', 'auth', 'sms'].includes(k));
  if (extra.length) add('health extras', 'info', `public health also shows: ${extra.join(', ')}`, 'Only counts and yes/no flags are fine; never a key or a phone number.');
}

for (const [, f] of Object.entries(features)) {
  if (!f.known) add('feature', 'warn', `${f.label}: could not tell`, f.how);
  else add('feature', f.has ? 'ok' : 'warn', `${f.label}: ${f.has ? 'present' : 'MISSING'}${f.inferred ? ' (inferred)' : ''}`, f.how);
}
for (const name of EXPECT) {
  if (!features[name]) { add('expect', 'fail', `Unknown feature name "${name}"`, 'Use: account, cloud, admin2, moderation, voices, rtc'); continue; }
  if (!features[name].known) { add('expect', 'fail', `Required feature could not be checked: ${features[name].label}`, 'The server did not answer properly (see the route table).'); continue; }
  if (!features[name].has) add('expect', 'fail', `Required feature missing: ${features[name].label}`, 'The server runs older code than expected: deploy the newer version (deploy/deploy.sh).');
}

// the old admin page: only information
if (adminPage.status === 200) add('admin page', 'info', `/api/admin answers 200 (${features.admin2.has ? 'new admin panel' : 'older Logins page'})`);
else if (adminPage.status !== 0) add('admin page', 'info', `/api/admin answers ${adminPage.status}`);

// the new admin tells us whether the key is set and long enough, with no sign-in
if (adminPing.status === 200 && adminPing.json) {
  if (adminPing.json.weak === true) add('admin key', 'fail', 'Admin key is too short: the admin is switched OFF', 'Set ADMIN_KEY to a long random value (openssl rand -hex 24).');
  else if (adminPing.json.configured === true) add('admin key', 'ok', 'Admin key is set (and long enough)');
  else add('admin key', 'warn', 'No admin key is set: the admin answers "not set up"', 'Set ADMIN_KEY in /etc/bolo.env.');
}

// headers: look at the health answer (every route sends the same ones)
const hh = health.status ? health.headers : null;
if (hh) {
  const isHttps = BASE.protocol === 'https:';
  if (!isHttps) add('HSTS', 'info', 'HSTS not checked (the address is http, not https)');
  else if ((hh.get('strict-transport-security') || '') !== '') add('HSTS', 'ok', `Strict-Transport-Security present (${hh.get('strict-transport-security')})`);
  else add('HSTS', 'fail', 'Strict-Transport-Security header is missing', 'NODE_ENV=production adds it; nginx can add it too.');
  if ((hh.get('x-content-type-options') || '').toLowerCase() === 'nosniff') add('nosniff', 'ok', 'X-Content-Type-Options: nosniff present');
  else add('nosniff', 'fail', 'X-Content-Type-Options: nosniff is missing');
  if (hh.get('x-powered-by')) add('x-powered-by', 'fail', `The server announces "${hh.get('x-powered-by')}"`, 'Remove the X-Powered-By header (the app disables it; check nginx).');
  else add('x-powered-by', 'ok', 'x-powered-by header is absent');
  // clock: the Date header is the server's clock (a wrong clock breaks sign-in codes and tokens)
  const d = Date.parse(hh.get('date') || '');
  if (Number.isFinite(d)) {
    const skew = Math.round((Date.now() - d) / 1000);
    add('clock', Math.abs(skew) > 120 ? 'warn' : 'ok', `Server clock differs from this computer by ${skew} s`, Math.abs(skew) > 120 ? 'Either this computer or the server clock is wrong (check NTP on the server).' : '');
  }
}
if (certDays !== null) {
  if (certDays < 7) add('certificate', 'fail', `HTTPS certificate expires in ${certDays} days`, 'Renew now: sudo certbot renew');
  else if (certDays < 21) add('certificate', 'warn', `HTTPS certificate expires in ${certDays} days`, 'certbot should renew by itself; check sudo certbot renew --dry-run');
  else add('certificate', 'ok', `HTTPS certificate valid for ${certDays} more days`);
}

const fails = rows.filter((r) => r.level === 'fail').length;
const warns = rows.filter((r) => r.level === 'warn').length;
const code = fails > 0 || (flag('strict') && warns > 0) ? 1 : 0;

// ------------------------------------------------------------------ output
if (flag('json')) {
  console.log(JSON.stringify({
    base: ROOT, label: LABEL, checkedAt: new Date().toISOString(), exitCode: code, fails, warns,
    routes: [health, adminPing, meData, exportR, voices, rtc, adminPage].map((r) => ({ path: r.path, status: r.status, ms: r.ms, error: r.error })),
    health: flags, has, missing: lacks, unknown, checks: rows,
  }, null, 2));
  process.exitCode = code;
} else {

const pad = (s, n) => String(s).padEnd(n);
console.log(`\nBolo live check: ${ROOT}   ENVIRONMENT: ${LABEL}   (${new Date().toISOString()})   READ-ONLY: GET requests only\n`);
console.log(`${pad('ROUTE', 24)}${pad('STATUS', 8)}MEANING`);
const meaning = (r) => (r.status === 0 ? `no answer (${r.error})` : r.status === 200 ? 'answers' : r.status === 401 ? 'exists (needs sign-in)' : r.status === 404 ? 'not there (older code)' : r.status === 503 ? 'exists (switched off or not set up)' : 'answers');
for (const r of [health, adminPing, meData, exportR, voices, rtc, adminPage]) console.log(`${pad(r.path, 24)}${pad(r.status || '-', 8)}${meaning(r)}`);

console.log('\nFEATURE LEVEL OF THE CODE ON THIS SERVER');
console.log(`  has:     ${has.length ? has.join('; ') : '(nothing recognised)'}`);
console.log(`  missing: ${lacks.length ? lacks.join('; ') : '(nothing)'}`);
if (unknown.length) console.log(`  unknown: ${unknown.join('; ')}`);
if (lacks.length) console.log('  -> the server runs older code than this repository. Plan a deploy (deploy/deploy.sh) before relying on the missing parts.');

console.log('\nCHECKS');
const tag = { ok: 'OK  ', warn: 'WARN', fail: 'FAIL', info: 'info' };
for (const r of rows) console.log(`  ${tag[r.level]}  ${pad(r.area, 15)}${r.what}${r.detail ? `\n        ${r.detail}` : ''}`);

console.log(`\nRESULT: ${code === 0 ? 'PASS' : 'FAIL'}   (${fails} fail, ${warns} warnings)   exit code ${code}`);
console.log('Not checked here (needs a login on the server): NODE_ENV, secrets, TURN, backups, nginx WebSocket block, disk, time zone. See deploy/CHECKLIST.md.\n');
process.exitCode = code;      // not process.exit(): on Windows it can crash while a connection is still closing
}
