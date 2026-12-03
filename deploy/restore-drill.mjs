#!/usr/bin/env node
// Bolo RESTORE DRILL: proves that a backup can really be turned back into a working server. Everything happens on THIS computer
// with throwaway data: it never touches real data and never talks to a live server.
//
//   node deploy/restore-drill.mjs            (about 1 minute; run it monthly, and after any change to backup.sh / restore.sh)
//   node deploy/restore-drill.mjs --keep     (keep the temporary folders so you can look inside)
//
// The steps (each prints PASS or FAIL):
//   1. start server A on port 8830 with a fresh temp data folder
//   2. create two test accounts through the development sign-in (the code comes back in the answer)
//   3. save a profile, learner data and some XP for account A; read the admin numbers
//   4. run deploy/backup.sh (tar mode, encrypted with openssl when available)
//   5. stop server A
//   6. run deploy/restore.sh into a fresh folder (and check that it refuses a non-empty folder and the live folder)
//   7. start server B on port 8831 on the restored folder
//   8. check: admin numbers equal, then sign in as account A: profile, saved data and XP identical
// Ports used: 8830 and 8831 only. Needs: Node 18+, bash (Git Bash on Windows), tar. openssl is used for encryption if present.
// Options/env: --keep, --app-dir=<folder with server/index.js> (default ../app), BASH_BIN=<path to bash>
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const KEEP = argv.includes('--keep');
const APP = path.resolve(argv.find((a) => a.startsWith('--app-dir='))?.slice(10) || path.join(HERE, '..', 'app'));
const PORT_A = 8830; const PORT_B = 8831;
const ADMIN_KEY = 'drill-admin-key-' + crypto.randomBytes(6).toString('hex');
const AUTH_SECRET = 'drill-secret-' + crypto.randomBytes(20).toString('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIN = process.platform === 'win32';

// ---- bash: on Windows use Git Bash, never the WSL launcher ----
function findBash() {
  if (process.env.BASH_BIN) return process.env.BASH_BIN;
  if (!WIN) return 'bash';
  for (const p of ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe', path.join(process.env.LOCALAPPDATA || '', 'Programs\\Git\\bin\\bash.exe')]) if (fs.existsSync(p)) return p;
  return 'bash';
}
const BASH = findBash();
const posix = (p) => (WIN ? p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_m, d) => `/${d.toLowerCase()}`) : p);   // C:\x -> /c/x for Git Bash

let passed = 0; let failed = 0; const fails = [];
const step = (name, ok, detail = '') => {
  if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}${detail ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}` : ''}`); }
  return !!ok;
};
const info = (s) => console.log(`      ${s}`);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-drill-'));
const LIVE = path.join(root, 'live-data');
const BACKUPS = path.join(root, 'backups');
const RESTORED = path.join(root, 'restored-data');
const STAGE = path.join(root, 'stage');
fs.mkdirSync(LIVE, { recursive: true });
const servers = [];

function startServer(port, dataDir) {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: APP, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, TTS_CACHE_DIR: path.join(dataDir, 'tts-cache'), AUTH_SECRET, ADMIN_KEY, NODE_ENV: '', AUTH_REQUIRED: 'true', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', MOD_WEBHOOK_URL: '', TURN_URLS: '', TURN_SECRET: '' },
  });
  const s = { port, child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  servers.push(s);
  return s;
}
async function waitUp(s) {
  for (let i = 0; i < 80; i++) {
    if (s.exited) return false;
    try { const r = await fetch(`http://127.0.0.1:${s.port}/api/health`); if (r.ok) return true; } catch { /* not yet */ }
    await sleep(250);
  }
  return false;
}
async function stop(s) {
  if (!s.exited) { s.child.kill('SIGTERM'); for (let i = 0; i < 40 && !s.exited; i++) await sleep(100); if (!s.exited) { s.child.kill('SIGKILL'); await sleep(300); } }
}
async function call(port, token, method, url, body, headers = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json };
}
async function signIn(port, mobile) {
  let s;
  for (let i = 0; i < 3; i++) { s = await call(port, '', 'POST', '/api/auth/otp/send', { mobile }); if (s.status !== 429) break; await sleep(((s.json.retryIn || 30) + 1) * 1000); }
  if (!s.json.devCode) throw new Error(`no devCode for ${mobile} (status ${s.status}): is the server in development mode?`);
  const v = await call(port, '', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed (${v.status})`);
  return v.json.token;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function runBash(script, args, env) {
  const r = spawnSync(BASH, [posix(path.join(HERE, script)), ...args], { env: { ...process.env, ...env }, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

const mobA = String(9000070000 + (Date.now() % 9000)); const mobB = String(Number(mobA) + 1);

async function main() {
  console.log(`Restore drill. Work folder: ${root}\nApp: ${APP}   bash: ${BASH}\n`);
  if (!fs.existsSync(path.join(APP, 'server', 'index.js'))) { step('find the app (server/index.js)', false, APP); return; }
  const probe = spawnSync(BASH, ['-c', 'echo ok'], { encoding: 'utf8' });
  if (!step('bash is available', probe.stdout?.trim() === 'ok', String(probe.error || probe.stderr))) return;

  // 1. server A
  const A = startServer(PORT_A, LIVE);
  if (!step(`server A starts on port ${PORT_A}`, await waitUp(A), A.out.slice(-300))) return;

  // 2-3. accounts, data, xp
  let tokA; let tokB;
  try { tokA = await signIn(PORT_A, mobA); tokB = await signIn(PORT_A, mobB); } catch (e) { step('two test accounts sign in (development code)', false, e.message); return; }
  step('two test accounts sign in (development code)', true);

  const prof = await call(PORT_A, tokA, 'POST', '/api/me', { username: 'DrillTiger' + (Date.now() % 1000), gender: 'na', adult: true, avatar: 'a3', level: 'B1', learnLang: 'hi', interests: ['cricket', 'music'] });
  step('account A saves a profile', prof.status === 200, prof);
  await call(PORT_A, tokB, 'POST', '/api/me', { username: 'DrillOwl' + (Date.now() % 1000), gender: 'na', adult: true, avatar: 'a4', level: 'A2', learnLang: 'en' });
  const doc = {
    v: 7, onboarded: true, name: 'Asha', learnLang: 'hi', explainLang: 'en', goals: ['travel', 'work'], intensity: 10, dailyGoal: 15, companionId: 'maya', storyProgress: 3,
    mastered: ['namaste'], memory: ['likes cricket'], slots: [{ id: 'morning', on: true, time: '08:00' }],
    settings: { correctionStyle: 'gentle', correctionMode: 'live', speed: 1.0, subtitles: true, emotionAdaptive: false, smartReminders: true },
    vocab: [{ id: 'w1', word: 'ghar', meaning: 'home', example: 'mera ghar', lang: 'hi', box: 2, due: 5, added: 4 }],
    sessions: [{ id: 's1', date: 1_700_000_000_000, seconds: 120, companionId: 'c1', topic: 'topic 1', kind: 'chat', xp: 10, transcript: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }] }],
  };
  const put = await call(PORT_A, tokA, 'PUT', '/api/me/data', { baseRev: 0, data: doc });
  step('account A saves learner data (PUT /api/me/data)', put.status === 200 && put.json.rev === 1, put);
  const ev = await call(PORT_A, tokA, 'POST', '/api/progress/event', { id: 'drill-s1', kind: 'session', seconds: 600, words: 20 });
  step('account A earns XP (a 10-minute session)', ev.status === 200, ev);

  const before = {
    me: (await call(PORT_A, tokA, 'GET', '/api/me')).json,
    data: (await call(PORT_A, tokA, 'GET', '/api/me/data')).json,
    prog: (await call(PORT_A, tokA, 'GET', '/api/progress')).json,
    admin: (await call(PORT_A, '', 'GET', '/api/admin/stats?days=7', undefined, { 'X-Admin-Key': ADMIN_KEY })).json,
  };
  step('there is something to restore (XP above 0, 2 accounts, saved data present)', (before.prog.xp || 0) > 0 && before.admin?.totals?.accounts === 2 && before.data?.data?.name === 'Asha', { xp: before.prog.xp, totals: before.admin?.totals });
  info(`before: XP ${before.prog.xp}, accounts ${before.admin?.totals?.accounts}, sign-ins ${before.admin?.totals?.signIns}, data rev ${before.data.rev}`);
  await sleep(1500);                                               // let the server finish its writes

  // 4. backup
  const pass = path.join(root, 'backup.pass');
  const haveOpenssl = spawnSync(BASH, ['-c', 'command -v openssl'], { encoding: 'utf8' }).status === 0;
  if (haveOpenssl) fs.writeFileSync(pass, crypto.randomBytes(24).toString('hex') + '\n', { mode: 0o600 });
  const envFile = path.join(root, 'bolo-backup.env');
  fs.writeFileSync(envFile, [`DATA_DIR=${posix(LIVE)}`, 'BACKUP_MODE=tar', `BACKUP_DIR=${posix(BACKUPS)}`, haveOpenssl ? `BACKUP_PASSPHRASE_FILE=${posix(pass)}` : 'BACKUP_ENCRYPT=none', `BACKUP_STAGE_DIR=${posix(STAGE)}`, ''].join('\n'));
  const bk = runBash('backup.sh', [], { BACKUP_ENV_FILE: posix(envFile) });
  step('backup.sh runs (tar mode)', bk.code === 0 && /BACKUP OK/.test(bk.out), bk.out.slice(-400));
  const archives = fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS) : [];
  step(`backup file exists${haveOpenssl ? ' and is encrypted (.enc)' : ' (openssl not found: plain)'}`, archives.length === 1 && (haveOpenssl ? archives[0].endsWith('.enc') : archives[0].endsWith('.tar.gz')), archives);
  if (archives[0] && haveOpenssl) step('the encrypted file does not contain a readable phone number', !fs.readFileSync(path.join(BACKUPS, archives[0])).includes(mobA));
  let lb = null; try { lb = JSON.parse(fs.readFileSync(path.join(LIVE, '.last-backup'), 'utf8')); } catch { /* checked below */ }
  step('.last-backup written with a recent lastBackupAt', !!lb && Date.now() - Date.parse(lb.lastBackupAt) < 120000 && lb.lastBackupAtMs > 0, lb);
  if (!WIN) step('.last-backup has mode 600', (fs.statSync(path.join(LIVE, '.last-backup')).mode & 0o777) === 0o600);
  step('the staging copy (with phone numbers) was removed', !fs.existsSync(path.join(STAGE, 'data')));

  // 5. stop A
  await stop(A);
  step('server A stopped', A.exited);

  // 6. restore
  const rs = runBash('restore.sh', ['--to', posix(RESTORED), '--from', 'latest', '--env', posix(envFile)], { BACKUP_PASSPHRASE_FILE: posix(pass) });
  step('restore.sh restores into a fresh folder', rs.code === 0 && /RESTORE OK/.test(rs.out), rs.out.slice(-500));
  const rs2 = runBash('restore.sh', ['--to', posix(RESTORED), '--env', posix(envFile)], {});
  step('restore.sh REFUSES a folder that already has files', rs2.code === 2 && /not empty/.test(rs2.out), rs2.out.slice(-200));
  const rs3 = runBash('restore.sh', ['--to', posix(LIVE), '--env', posix(envFile)], {});
  step('restore.sh REFUSES the live data folder', rs3.code === 2, rs3.out.slice(-200));
  const files = fs.existsSync(RESTORED) ? fs.readdirSync(RESTORED) : [];
  step('restored folder has the data files', ['users.json', 'userdata.json', 'progress.json'].every((f) => files.includes(f)), files);

  // 7. server B
  const B = startServer(PORT_B, RESTORED);
  if (!step(`server B starts on port ${PORT_B} on the restored folder`, await waitUp(B), B.out.slice(-300))) return;

  // 8. compare. Admin numbers FIRST (signing in again adds a sign-in).
  const adminAfter = (await call(PORT_B, '', 'GET', '/api/admin/stats?days=7', undefined, { 'X-Admin-Key': ADMIN_KEY })).json;
  step('admin numbers: accounts equal', adminAfter?.totals?.accounts === before.admin.totals.accounts, { before: before.admin.totals, after: adminAfter?.totals });
  step('admin numbers: sign-ins and new accounts equal', adminAfter?.totals?.signIns === before.admin.totals.signIns && adminAfter?.totals?.newUsers === before.admin.totals.newUsers, { before: before.admin.totals, after: adminAfter?.totals });
  const oldTok = await call(PORT_B, tokA, 'GET', '/api/me');
  step('the OLD sign-in token still works on the restored server (same AUTH_SECRET)', oldTok.status === 200, oldTok);
  let tok2;
  try { tok2 = await signIn(PORT_B, mobA); step('account A signs in again on server B', true); } catch (e) { step('account A signs in again on server B', false, e.message); return; }
  const after = {
    me: (await call(PORT_B, tok2, 'GET', '/api/me')).json,
    data: (await call(PORT_B, tok2, 'GET', '/api/me/data')).json,
    prog: (await call(PORT_B, tok2, 'GET', '/api/progress')).json,
  };
  step('profile is identical', same(before.me, after.me), { before: before.me, after: after.me });
  step('saved learner data is identical (revision and content)', same(before.data, after.data), { before: before.data?.rev, after: after.data?.rev });
  step('XP and progress are identical', same(before.prog, after.prog) && after.prog.xp === before.prog.xp, { before: before.prog.xp, after: after.prog.xp });
}

try { await main(); } catch (e) { step('the drill ran without an unexpected error', false, e.stack || String(e)); }
finally {
  for (const s of servers) await stop(s);
  if (!KEEP) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* temp folder */ } } else console.log(`\nKept: ${root}`);
}
console.log(`\n${failed === 0 ? 'DRILL PASSED' : 'DRILL FAILED'}: ${passed} passed, ${failed} failed`);
if (fails.length) console.log('FAILED:\n - ' + fails.join('\n - '));
process.exitCode = failed === 0 ? 0 : 1;
