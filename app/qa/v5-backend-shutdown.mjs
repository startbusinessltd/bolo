// Bolo v5 backend — a wanted stop (SIGTERM, as a deploy sends it) closes running calls in the call log and writes
// every data file before the process ends; a second instance on a taken port fails fast instead of lingering.
// Windows cannot deliver SIGTERM to a child, so the server is started through a one-line wrapper that raises the
// signal inside the process when the test writes to its stdin. The handler that runs is the real one in index.js.
//   node qa/v5-backend-shutdown.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import { BASE, F, HEALTH_KEY, PORT, ROOT, SECRET, check, get, info, post, ready, readJson, section, seedUsers, sleep, startCall, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('shutdown');
const [A, B] = seedUsers(data, [{ name: 'Asha Stop' }, { name: 'Bala Stop' }]);
const env = { ...process.env, PORT: String(PORT), DATA_DIR: data, TTS_CACHE_DIR: path.join(data, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, HEALTH_KEY, NODE_ENV: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', MATCH_ACCEPT_MS: '3000' };
const wrapper = "await import('./server/index.js'); process.stdin.once('data', () => process.emit('SIGTERM'));";
const child = spawn(process.execPath, ['--input-type=module', '-e', wrapper], { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'] });
let out = ''; let exit = null; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; }); child.on('exit', (code, sig) => { exit = code ?? sig; });
for (let i = 0; i < 60; i++) { try { await fetch(`${BASE}/api/health`); break; } catch { await sleep(200); } }
let srv = null;
try {
  section('a second instance on the same port');
  {
    const two = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...env, DATA_DIR: tmpDir('shutdown2') }, stdio: ['ignore', 'pipe', 'pipe'] });
    let o2 = ''; two.stderr.on('data', (d) => { o2 += d; }); two.stdout.on('data', (d) => { o2 += d; });
    const code = await Promise.race([new Promise((r) => two.on('exit', r)), sleep(8000).then(() => 'still running')]);
    if (code === 'still running') two.kill('SIGKILL');
    check('exits with code 1 and says the port is taken (it does not stay alive without listening)', code === 1 && /cannot listen on port/.test(o2), `${code} ${o2.trim().split('\n').pop()}`);
    check('the first instance still answers', (await get(null, '/api/health')).status === 200);
  }

  section('SIGTERM in the middle of a call');
  await ready(A, { username: 'CalmFalcon11', gender: 'male' }); await ready(B, { username: 'BraveLotus12', gender: 'female' });
  const c = await startCall(A, B, F);
  check('call started', c.started === true);
  await sleep(2200);
  const acked = (await post(A, '/api/progress/event', { id: 'before-stop', kind: 'vocab', words: 4 })).json.progress?.stats.words;
  child.stdin.write('stop\n');
  for (let i = 0; i < 100 && exit === null; i++) await sleep(50);
  check('the process ends by itself with exit code 0', exit === 0, `exit ${exit}; log: ${out.trim().split('\n').slice(-2).join(' | ')}`);
  const ea = c.a.frames.find((f) => f.t === 'ended'); const eb = c.b.frames.find((f) => f.t === 'ended');
  check('both sides were told the call ended (reason drop, about 2 s) before the sockets closed', ea?.reason === 'drop' && eb?.reason === 'drop' && ea.seconds >= 2 && ea.seconds === eb.seconds, { ea, eb });
  const row = (readJson(data, 'calls.json') || []).find((r) => r.id === c.callId);
  check('calls.json has the call closed with its length', row?.end === 'drop' && row.seconds === ea?.seconds, row && { end: row.end, seconds: row.seconds });
  srv = await startServer({ data });
  const p = (await get(A, '/api/progress')).json;
  check('the progress acknowledged just before the stop is there after the restart', p.stats.words === acked && acked === 4, [p.stats.words, acked]);
  const claim = await post(A, '/api/progress/event', { id: `c-${c.callId}`, kind: 'call' });
  check('the call can be claimed after the restart (counted, server length; under 60 s so 0 XP)', claim.json.reason === undefined && claim.json.progress.stats.calls === 1 && claim.json.progress.stats.callSeconds === ea?.seconds, claim.text.slice(0, 120));
  info(`shutdown log: ${out.trim().split('\n').filter((l) => /SIGTERM|closing/.test(l)).join(' | ')}`);
} finally { if (exit === null) child.kill('SIGKILL'); if (srv) await srv.stop(); }
process.exit(summary().failed ? 1 : 0);
