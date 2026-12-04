// Bolo v6 — server reliability: activity.json is guarded like every other data file (T7), account deletion can be
// retried after a failed store (T15), and SIGTERM / SIGINT stop the server gracefully (T17).
// Starts its OWN throwaway servers on port 8850 (QA_PORT overrides; use 8850-8854) with fresh temp DATA_DIRs.
//   node qa/v6-shutdown.mjs
// Windows cannot deliver SIGTERM to a child process (child.kill() is a hard kill there), so, as in v5-backend-shutdown.mjs,
// the server is started through a one-line wrapper that raises SIGTERM inside the process each time the test writes a
// line to its stdin. The handler that runs is the real one in server/index.js. Works the same on Linux and macOS.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

process.env.QA_PORT ||= '8850';
const port = Number(process.env.QA_PORT);
if (port < 8850 || port > 8854) throw new Error('use a port from 8850 to 8854');
const { BASE, HEALTH_KEY, PORT, ROOT, SECRET, Sock, check, get, info, newMobile, post, readJson, section, seedUsers, sleep, startServer, summary, tmpDir } = await import('./v5-backend-lib.mjs');

const ADMIN_KEY = 'qa-admin-key-0123456789';
const envFor = (data, extra = {}) => ({ ...process.env, PORT: String(PORT), DATA_DIR: data, TTS_CACHE_DIR: path.join(data, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, HEALTH_KEY, ADMIN_KEY, NODE_ENV: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', ...extra });
const WRAPPER = "await import('./server/index.js'); process.stdin.on('data', () => process.emit('SIGTERM'));";

/** The server behind the SIGTERM wrapper. stop() raises one SIGTERM; waitExit(ms) -> exit code or null. */
async function startWrapped(data, extra = {}) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', WRAPPER], { cwd: ROOT, env: envFor(data, extra), stdio: ['pipe', 'pipe', 'pipe'] });
  const s = { child, out: '', exit: undefined };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', (code, sig) => { s.exit = code ?? sig; });
  for (let i = 0; i < 75; i++) { try { await fetch(`${BASE}/api/health`); break; } catch { if (s.exit !== undefined) break; await sleep(200); } }
  s.stop = () => child.stdin.write('stop\n');
  s.waitExit = async (ms) => { const end = Date.now() + ms; while (s.exit === undefined && Date.now() < end) await sleep(25); return s.exit === undefined ? null : s.exit; };
  s.kill = async () => { if (s.exit === undefined) { child.kill('SIGKILL'); await s.waitExit(3000); } };
  return s;
}
/** Runs `node server/index.js` until it exits by itself (or 10 s). -> { code, out } */
async function startExpectExit(data) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: envFor(data), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const code = await Promise.race([new Promise((r) => child.on('exit', (c) => r(c))), sleep(10000).then(() => 'still running')]);
  if (code === 'still running') child.kill('SIGKILL');
  return { code, out };
}
/** A POST whose body is sent in two parts: the request is "running" on the server until finish() sends the rest. */
function slowPost(url, token, body) {
  const text = JSON.stringify(body); const cut = Math.floor(text.length / 2);
  let resolve; const answer = new Promise((r) => { resolve = r; });
  const req = http.request(`${BASE}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), Authorization: `Bearer ${token}` } }, (res) => {
    let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve({ status: res.statusCode, text: t, connection: res.headers.connection }));
  });
  req.on('error', (e) => resolve({ status: 0, text: e.code || e.message }));
  req.write(text.slice(0, cut));
  return { answer, finish: () => req.end(text.slice(cut)), abort: () => req.destroy() };
}
const adminStats = () => get(null, '/api/admin/stats', { headers: { 'X-Admin-Key': ADMIN_KEY } });
async function otpSignIn(mobile) {
  const s = await post(null, '/api/auth/otp/send', { mobile });
  const v = await post(null, '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  return v.json.token;
}
const procs = [];
const track = (p) => { procs.push(p); return p; };

try {
  // ---------------------------------------------------------------- T7: a damaged activity.json
  section('T7 activity.json that cannot be parsed: the server refuses to start, like every other store');
  {
    const data = tmpDir('v6sd-bad');
    const bad = '{"logins":[{"m":"9800000001","at":"2026-12-01T10:00:00.000Z","isNew":tr';
    fs.writeFileSync(path.join(data, 'activity.json'), bad);
    const r = await startExpectExit(data);
    check('exits with code 1', r.code === 1, r.code);
    check('says clearly which file is damaged and that it is not starting', /DATA FILE DAMAGED: .*activity\.json.*Not starting/s.test(r.out), r.out.trim().split('\n').slice(-3).join(' | '));
    check('the damaged file is NOT overwritten', fs.readFileSync(path.join(data, 'activity.json'), 'utf8') === bad);
    check('a copy of the damaged file is kept (activity.json.corrupt-*)', fs.readdirSync(data).some((f) => f.startsWith('activity.json.corrupt-')));
    fs.writeFileSync(path.join(data, 'activity.json'), '[1,2]');
    const r2 = await startExpectExit(data);
    check('valid JSON of the wrong kind (an array) is refused too', r2.code === 1 && /activity\.json/.test(r2.out), r2.code);
  }
  section('T7 a good activity.json is kept and copied to activity.json.bak at start');
  {
    const data = tmpDir('v6sd-good');
    const good = { logins: [{ m: '9800000002', at: new Date().toISOString(), isNew: true }], days: {}, seeded: true };
    fs.writeFileSync(path.join(data, 'activity.json'), JSON.stringify(good));
    const s = track(await startServer({ data, env: { ADMIN_KEY } }));
    check('starts', await s.alive());
    check('activity.json.bak written at start', readJson(data, 'activity.json.bak')?.logins?.length === 1);
    const st = await adminStats();
    check('the admin still sees the old sign-in', st.json.recent?.length === 1, st.text.slice(0, 160));
    await s.stop();
  }

  // ---------------------------------------------------------------- T7: activity saved on SIGTERM
  section('T7 sign-ins are saved by SIGTERM (well before the 30 s timer)');
  {
    const data = tmpDir('v6sd-act');
    const s = track(await startWrapped(data));
    const A = newMobile(); const B = newMobile();
    const ta = await otpSignIn(A); const tb = await otpSignIn(B);
    check('two OTP sign-ins', !!ta && !!tb);
    check('activity.json not written yet (the timer is 30 s)', !fs.existsSync(path.join(data, 'activity.json')));
    s.stop();
    const code = await s.waitExit(8000);
    check('SIGTERM: exits by itself with code 0', code === 0, `${code}; ${s.out.trim().split('\n').slice(-2).join(' | ')}`);
    const act = readJson(data, 'activity.json');
    const ms = (act?.logins || []).map((e) => e.m);
    check('activity.json on disk holds both sign-ins', ms.includes(A) && ms.includes(B), act);
    check('and both "used the app today" entries', Object.values(act?.days || {}).flat().filter((m) => m === A || m === B).length === 2);
    const s2 = track(await startServer({ data, env: { ADMIN_KEY } }));
    const st = await adminStats();
    check('after the restart the admin sees the 2 sign-ins today and 2 people who used the app', st.json.totals?.signInsToday === 2 && st.json.totals?.usedToday === 2, st.json.totals);
    await s2.stop();
  }

  // ---------------------------------------------------------------- T17: graceful stop
  section('T17 SIGTERM lets a running request finish, refuses new ones and closes call sockets politely');
  {
    const data = tmpDir('v6sd-flight');
    const [U] = seedUsers(data, [{ name: 'Uma Flight' }]);
    const s = track(await startWrapped(data, { SHUTDOWN_GRACE_MS: '8000' }));
    const sock = new Sock(U); await sock.wait('ready');
    check('a call socket is open and signed in', sock.has('ready'));
    const slow = slowPost('/api/progress/event', U.token, { id: 'in-flight-1', kind: 'vocab', words: 7 });
    await sleep(300);
    s.stop();
    await sleep(600);
    check('the server is still running while the request is unfinished', s.exit === undefined);
    const fresh = await get(null, '/api/health');
    check('a new connection is refused during the stop', fresh.status === 0, fresh.text.slice(0, 80));
    check('the call socket was closed politely (code 1001)', sock.closed && sock.code === 1001, sock.code);
    slow.finish();
    const ans = await slow.answer;
    let body = {}; try { body = JSON.parse(ans.text); } catch { /* not json */ }
    check('the running request completes with 200 and its result', ans.status === 200 && body.progress?.stats?.words === 7, `${ans.status} ${ans.text.slice(0, 100)}`);
    const code = await s.waitExit(6000);
    check('then the process exits with code 0', code === 0, `${code}; ${s.out.trim().split('\n').slice(-2).join(' | ')}`);
    check('the log says it stopped cleanly', /stopped cleanly/.test(s.out));
    const s2 = track(await startServer({ data }));
    const p = (await get(U, '/api/progress')).json;
    check('after the restart the change made by the in-flight request is there', p.stats?.words === 7, p.stats);
    await s2.stop();
  }
  section('T17 a request still running after SHUTDOWN_GRACE_MS is cut and the server still exits 0');
  {
    const data = tmpDir('v6sd-grace');
    const [U] = seedUsers(data, [{ name: 'Gita Grace' }]);
    const s = track(await startWrapped(data, { SHUTDOWN_GRACE_MS: '1000' }));
    const slow = slowPost('/api/progress/event', U.token, { id: 'never', kind: 'vocab', words: 1 });
    await sleep(300);
    const t0 = Date.now(); s.stop();
    const code = await s.waitExit(8000);
    check('exits with code 0 after about the grace time (1 s), not before', code === 0 && Date.now() - t0 >= 900 && Date.now() - t0 < 6000, `${code} after ${Date.now() - t0} ms`);
    check('the log says requests were cut', /still running after 1 s/.test(s.out));
    const ans = await slow.answer;
    check('the unfinished request was cut (no answer)', ans.status === 0, ans.status);
  }
  section('T17 a second signal during the stop forces the exit');
  {
    const data = tmpDir('v6sd-twice');
    const [U] = seedUsers(data, [{ name: 'Tara Twice' }]);
    const s = track(await startWrapped(data, { SHUTDOWN_GRACE_MS: '30000' }));
    await post(U, '/api/progress/event', { id: 'before-twice', kind: 'vocab', words: 3 });
    const slow = slowPost('/api/progress/event', U.token, { id: 'never2', kind: 'vocab', words: 1 });
    await sleep(300);
    s.stop(); await sleep(400);
    check('the first signal waits for the running request', s.exit === undefined);
    const t0 = Date.now(); s.stop();
    const code = await s.waitExit(5000);
    check('the second signal ends the process at once (code 1)', code === 1 && Date.now() - t0 < 3000, `${code} after ${Date.now() - t0} ms`);
    check('the log says so', /again: saving what is in memory and exiting now/.test(s.out));
    slow.abort();
    check('data acknowledged before the stop is on disk', Object.values(readJson(data, 'progress.json') || {})[0]?.stats?.words === 3);
  }

  // ---------------------------------------------------------------- T15: a deletion that fails can be retried
  section('T15 one store fails during account deletion: account kept and still signed in, a retry succeeds');
  {
    const data = tmpDir('v6sd-erase');
    const [D, K] = seedUsers(data, [{ name: 'Devi Delete' }, { name: 'Kiran Keep' }]);
    const s = track(await startServer({ data, env: { ADMIN_KEY, BOLO_TEST_ERASE_FAIL: 'activity' } }));
    await post(D, '/api/progress/event', { id: 'd-1', kind: 'vocab', words: 5 });
    await post(K, '/api/progress/event', { id: 'k-1', kind: 'vocab', words: 2 });
    const first = await post(D, '/api/account/delete');
    check('first delete answers 500 (the activity store failed, test hook)', first.status === 500 && first.json.error === 'SERVER', `${first.status} ${first.text}`);
    check('the log says the account was kept so the app can retry', /account kept so the app can retry/.test(s.log()));
    const still = await get(D, '/api/progress');
    check('the person is still signed in: the same token works (200, not 401)', still.status === 200, still.status);
    check('users.json on disk still has the account', !!readJson(data, 'users.json')?.[D.mobile]);
    const retry = await post(D, '/api/account/delete');
    check('the retry succeeds (200)', retry.status === 200 && retry.json.ok === true, `${retry.status} ${retry.text}`);
    const again = await post(D, '/api/account/delete');
    check('a third call has a dead token: 401', again.status === 401, again.status);
    check('users.json no longer has the account', !readJson(data, 'users.json')?.[D.mobile]);
    check('progress.json no longer has it', !readJson(data, 'progress.json')?.[D.mobile]);
    check('the other account is untouched', (await get(K, '/api/progress')).json.stats?.words === 2);
    const leftover = fs.readdirSync(data).filter((f) => !fs.statSync(path.join(data, f)).isDirectory()).filter((f) => { try { return fs.readFileSync(path.join(data, f), 'utf8').includes(D.mobile); } catch { return false; } });
    check('the number is in no file of the data folder', leftover.length === 0, leftover);
    await s.stop();
    const s2 = track(await startServer({ data }));
    check('after a restart the deleted account stays deleted (401)', (await get(D, '/api/progress')).status === 401);
    await s2.stop();
  }
  section('T15 the test hook is off in production');
  {
    const src = fs.readFileSync(path.join(ROOT, 'server', 'erase.js'), 'utf8');
    check("erase.js reads BOLO_TEST_ERASE_FAIL only when NODE_ENV is not 'production'", /process\.env\.NODE_ENV !== 'production' \? String\(process\.env\.BOLO_TEST_ERASE_FAIL/.test(src));
  }
  info(`port ${PORT}`);
} finally {
  for (const p of procs) await p.kill?.();
}
process.exit(summary().failed ? 1 : 0);
