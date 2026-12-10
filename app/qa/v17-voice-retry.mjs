// Voice talk: automatic retry (src/lib/retry.ts). Offline unit test: no servers, no network, no browser.
// Run: node qa/v17-voice-retry.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v17-'));
const out = path.join(tmp, 'retry.mjs');
fs.writeFileSync(out, ts.transpileModule(fs.readFileSync(path.join(APP, 'src/lib/retry.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText);
const { withRetry, retryDelay, DegradedReply, RetryStopped, troubleKind, shouldAutoResume, patientWait } = await import(pathToFileURL(out).href);

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${JSON.stringify(detail)}`); } };
/** The shape of ApiError (src/lib/api.ts). */
const err = (status, code = 'ERROR', retryIn = 0) => Object.assign(new Error(`${status} ${code}`), { status, code, retryIn });

/** Runs withRetry over a script of outcomes ('ok' or an error), with a fake sleep. */
async function run(script, opts = {}) {
  const waits = []; const retries = []; let calls = 0;
  const fn = async () => { const x = script[Math.min(calls++, script.length - 1)]; if (x instanceof Error) throw x; return x; };
  const res = { waits, retries };
  try { res.value = await withRetry(fn, { sleep: async (ms) => { waits.push(ms); }, onRetry: (n) => retries.push(n), ...opts }); } catch (e) { res.error = e; }
  res.calls = calls;
  return res;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let r = await run([err(0, 'TIMEOUT'), 'ok']);
check('timeout then ok', r.value === 'ok' && r.calls === 2 && same(r.waits, [800]) && same(r.retries, [1]), r);
r = await run([err(0, 'NETWORK'), err(0, 'NETWORK'), 'ok']);
check('network twice then ok: waits 0.8 s then 2.5 s', r.value === 'ok' && r.calls === 3 && same(r.waits, [800, 2500]), r);
for (const s of [502, 503, 504]) { r = await run([err(s), 'ok']); check(`${s} then ok`, r.value === 'ok' && r.calls === 2, r); }
const last = err(502, 'STT_FAILED');
r = await run([last]);
check('gives up after two extra tries with the real error', r.calls === 3 && r.error === last, r);

r = await run([err(429, 'TOO_MANY', 4), 'ok']);
check('TOO_MANY waits retryIn', r.value === 'ok' && same(r.waits, [4000]), r);
r = await run([err(429, 'TOO_MANY', 55), 'ok']);
check('TOO_MANY retryIn is capped at 10 s', same(r.waits, [10000]), r);
r = await run([err(429, 'TOO_MANY'), 'ok']);
check('TOO_MANY without retryIn uses the normal wait', same(r.waits, [800]), r);

for (const [name, e] of [['DAILY_LIMIT', err(429, 'DAILY_LIMIT', 3600)], ['BUDGET', err(429, 'BUDGET', 3600)], ['401', err(401)], ['400', err(400, 'BAD_REQUEST')], ['403', err(403, 'CONSENT_REQUIRED')], ['404', err(404)], ['413', err(413, 'TOO_LARGE')], ['other 429', err(429)], ['500', err(500)], ['STT_OFF', err(503, 'STT_OFF')], ['a plain code error', new TypeError('x')]]) {
  r = await run([e, 'ok']);
  check(`${name}: no retry`, r.calls === 1 && r.error === e && r.waits.length === 0, r);
}

r = await run([new DegradedReply(), 'ok']);
check('degraded then ok', r.value === 'ok' && r.calls === 2, r);
r = await run([new DegradedReply()]);
check('always degraded: three tries, then the failure', r.calls === 3 && r.error instanceof DegradedReply, r);

r = await run([err(0, 'NETWORK'), 'ok'], { stop: () => true });
check('already paused / ended: no wait, RetryStopped', r.calls === 1 && r.waits.length === 0 && r.error instanceof RetryStopped, r);
let stopped = false;
r = await run([err(502), 'ok'], { stop: () => stopped, sleep: async () => { stopped = true; } });
check('stopped during the wait: no further request', r.calls === 1 && r.error instanceof RetryStopped && r.error.cause?.status === 502, r);
r = await run([err(401), 'ok'], { stop: () => true });
check('stopped does not hide a failure that is never retried', r.error?.status === 401, r);

let got = false; let tries = 0;
try { await withRetry(async () => { tries++; got = true; throw err(0, 'NETWORK'); }, { delivered: () => got, sleep: async () => {} }); } catch { /* expected */ }
check('streamed reply partly delivered: never retried', tries === 1, tries);

check('retryDelay: no third retry', retryDelay(err(0), 2) === null);

// words on the failure screen
for (const [name, e, online, want] of [
  ['no connection', err(0, 'NETWORK'), false, 'offline'], ['no answer', err(0, 'TIMEOUT'), true, 'unreachable'], ['429 TOO_MANY', err(429, 'TOO_MANY', 5), true, 'busy'],
  ['502', err(502), true, 'hiccup'], ['503', err(503), true, 'hiccup'], ['504', err(504), true, 'hiccup'], ['degraded / empty reply', new DegradedReply(), true, 'hiccup'], ['unreadable answer', err(200, 'BAD_ANSWER'), true, 'hiccup'],
  ['401', err(401), true, 'signedout'], ['DAILY_LIMIT', err(429, 'DAILY_LIMIT'), true, 'limit'], ['BUDGET', err(429, 'BUDGET'), true, 'budget'], ['speech-to-text off', err(503, 'STT_OFF'), true, 'unavailable'], ['other', err(500), true, 'unavailable'],
]) check(`trouble: ${name} -> ${want}`, troubleKind(e, online) === want, troubleKind(e, online));

// automatic retry when the connection comes back
const stuck = { trouble: 'offline', stuck: true, userPaused: false, online: true, visible: true, used: false };
check('resume: offline and back online', shouldAutoResume(stuck) === true);
check('resume: unreachable too', shouldAutoResume({ ...stuck, trouble: 'unreachable' }) === true);
for (const t of ['limit', 'budget', 'signedout', 'busy', 'hiccup', 'unavailable', null]) check(`resume: never for ${t}`, shouldAutoResume({ ...stuck, trouble: t }) === false);
for (const [name, patch] of [['paused by the learner', { userPaused: true }], ['ended or not stuck', { stuck: false }], ['still offline', { online: false }], ['app in the background', { visible: false }], ['already tried once', { used: true }]]) check(`resume: not when ${name}`, shouldAutoResume({ ...stuck, ...patch }) === false);

// end-of-speech wait: an old server cannot shorten it
check('old server waits are raised', same(patientWait({ fastMs: 700, slowMs: 1300, floorMs: 500 }), { fastMs: 1100, slowMs: 1800, floorMs: 500 }));
check('longer server waits are kept', same(patientWait({ fastMs: 1500, slowMs: 2500, floorMs: 500 }), { fastMs: 1500, slowMs: 2500, floorMs: 500 }));

const api = fs.readFileSync(path.join(APP, 'src/lib/api.ts'), 'utf8');
check('ApiError carries retryIn', /this\.retryIn = body\?\.retryIn \|\| 0/.test(api));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
