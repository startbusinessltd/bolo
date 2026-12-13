// Adaptive Learning: runs every v19 test script, one after the other, and prints one summary table.
//   node qa/v19-all.mjs                 all API scripts, then the UI scripts if a headless browser (Chrome or Edge) is found
//   node qa/v19-all.mjs --no-ui         API scripts only
//   node qa/v19-all.mjs --ui            UI scripts too, and a missing browser counts as a failure
//   node qa/v19-all.mjs --only day,vision   only these scripts (names without "v19-")
//   node qa/v19-all.mjs --env-file <path>   passed on to every script (MySQL test settings; never printed)
//   node qa/v19-all.mjs --log-dir <dir>     keep the full output of every script there (default: a temp folder)
// Exit code is non-zero when any script fails, times out, or prints no result.
// Several scripts share ports (see PORT_BLOCK in _v19-lib.mjs), so they run STRICTLY one after another and the runner waits until the
// script's own ports (8970-8999 only, never 8787 or 5199) are free before it starts the next one.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argOf = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// name, ports the script uses (from its header), UI?
const SCRIPTS = [
  ['foundation', [8970, 8974]], ['content', [8985, 8985]], ['scoring', null], ['planner', null],
  ['enroll', [8975, 8977]], ['assess', [8978, 8980]], ['day', [8981, 8984]], ['revision', [8990, 8991]],
  ['catchup', [8992, 8993]], ['milestones', [8994, 8995]], ['paths', [8994, 8995]], ['vision', [8976, 8979]],
  ['exchange', [8990, 8991]], ['exchange-ws', [8992, 8992]], ['intel', [8995, 8995]], ['admin', [8999, 8999]],
  ['security', [8970, 8975]],
  ['ui-journey', [8997, 8998], true], ['ui-day', [8986, 8989], true], ['ui-m6', [8995, 8996], true], ['ui-exchange', [8987, 8988], true],
].filter(([n]) => fs.existsSync(path.join(APP, 'qa', `v19-${n}.mjs`)));

const browser = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const wantUi = argv.includes('--ui') || (!argv.includes('--no-ui') && !!browser);
const only = (argOf('--only') || '').split(',').map((s) => s.trim()).filter(Boolean);
const logDir = argOf('--log-dir') || fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v19-all-'));
fs.mkdirSync(logDir, { recursive: true });
const TIMEOUT_MS = 20 * 60 * 1000;

const listening = (port) => new Promise((resolve) => {
  const s = net.connect({ port, host: '127.0.0.1' });
  s.setTimeout(500);
  s.on('connect', () => { s.destroy(); resolve(true); });
  s.on('timeout', () => { s.destroy(); resolve(false); });
  s.on('error', () => resolve(false));
});
async function waitPortsFree(range, label) {
  if (!range) return true;
  const [a, b] = range;
  for (let i = 0; i < 60; i++) {
    let busy = 0;
    for (let p = a; p <= b; p++) if (p >= 8970 && p <= 8999 && await listening(p)) busy++;
    if (!busy) return true;
    if (i === 0) console.log(`   waiting for ports ${a}-${b} to be free (${label})`);
    await sleep(1000);
  }
  return false;
}

function runOne(name) {
  return new Promise((resolve) => {
    const file = path.join('qa', `v19-${name}.mjs`);
    const extra = argOf('--env-file') ? ['--env-file', argOf('--env-file')] : [];
    const child = spawn(process.execPath, [file, ...extra], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    let out = ''; let timedOut = false;
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, TIMEOUT_MS);
    child.on('exit', (code) => { clearTimeout(timer); resolve({ code, out, timedOut }); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: String(e), timedOut: false }); });
  });
}

const rows = [];
const t0 = Date.now();
console.log(`v19-all: log folder ${logDir}; UI scripts ${wantUi ? 'ON' : `OFF${browser ? '' : ' (no headless Chrome/Edge found)'}`}`);
for (const [name, ports, ui] of SCRIPTS) {
  if (only.length && !only.includes(name)) continue;
  if (ui && !wantUi) { rows.push({ name, state: 'SKIPPED', passed: 0, failed: 0, secs: 0, note: 'UI off (no browser or --no-ui)' }); continue; }
  const free = await waitPortsFree(ports, name);
  const s0 = Date.now();
  console.log(`>> ${name} ...`);
  const r = await runOne(name);
  fs.writeFileSync(path.join(logDir, `v19-${name}.log`), r.out);
  const m = r.out.match(/(\d+) passed, (\d+) failed(?:, (\d+) skipped)?/g);
  const last = m ? m[m.length - 1].match(/(\d+) passed, (\d+) failed(?:, (\d+) skipped)?/) : null;
  const passed = last ? +last[1] : (r.out.match(/^PASS /gm) || []).length;
  const failed = last ? +last[2] : (r.out.match(/^FAIL /gm) || []).length;
  const skipped = last && last[3] ? +last[3] : 0;
  let state = 'PASS'; let note = '';
  if (r.timedOut) { state = 'FAIL'; note = 'timed out'; }
  else if (r.code !== 0 || failed) { state = 'FAIL'; note = `exit ${r.code}`; }
  else if (!last && !passed) { state = 'FAIL'; note = 'no result line'; }
  if (!free) note += (note ? '; ' : '') + 'ports were busy before start';
  if (skipped) note += (note ? '; ' : '') + `${skipped} skipped`;
  rows.push({ name, state, passed, failed, secs: Math.round((Date.now() - s0) / 1000), note });
  console.log(`   ${state}  ${passed} passed, ${failed} failed (${rows[rows.length - 1].secs}s) ${note}`);
  if (state === 'FAIL') console.log(r.out.split('\n').filter((l) => /^FAIL|Error/.test(l)).slice(0, 12).join('\n'));
}

console.log('\n==== v19 summary ====');
console.log('script'.padEnd(16) + 'result'.padEnd(10) + 'passed'.padStart(7) + 'failed'.padStart(8) + 'secs'.padStart(7) + '  note');
let tp = 0; let tf = 0; let bad = 0;
for (const r of rows) {
  tp += r.passed; tf += r.failed; if (r.state === 'FAIL') bad++;
  console.log(r.name.padEnd(16) + r.state.padEnd(10) + String(r.passed).padStart(7) + String(r.failed).padStart(8) + String(r.secs).padStart(7) + '  ' + r.note);
}
console.log(`TOTAL ${rows.length} scripts, ${tp} passed, ${tf} failed, ${bad} script(s) failed, ${Math.round((Date.now() - t0) / 1000)}s`);
process.exitCode = bad ? 1 : 0;
