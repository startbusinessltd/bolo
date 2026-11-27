// Bolo v4 — API latency on the local dev stack: p50 / p95 / max over 50 sequential calls per endpoint,
// straight to the API (:8787) and through the Vite proxy (:5199) as the browser uses it.
//   node qa/v4-latency.mjs
// Local loopback numbers only: no network, no TLS, no nginx. They show server processing cost, not field latency.
import fs from 'node:fs';
import { API, WEB, account, sleep } from './v4-lib.mjs';

const L = await account('L');
const N = 50;
const H = { Authorization: `Bearer ${L.token}` };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
async function run(base, name, method, url, body) {
  const times = []; let bad = 0;
  for (let i = 0; i < N + 3; i++) {
    const t0 = performance.now();
    const r = await fetch(base + url, { method, headers: body ? { ...H, 'Content-Type': 'application/json' } : H, body: body ? JSON.stringify(body(i)) : undefined });
    await r.arrayBuffer();
    const ms = performance.now() - t0;
    if (r.status !== 200) bad++;
    if (i >= 3) times.push(ms);                             // 3 warm-up calls are dropped
  }
  const row = { via: base === API ? 'api:8787' : 'vite-proxy:5199', endpoint: `${method} ${url.split('?')[0]}`, n: times.length, p50: +pct(times, 50).toFixed(1), p95: +pct(times, 95).toFixed(1), max: +Math.max(...times).toFixed(1), mean: +(times.reduce((x, y) => x + y, 0) / times.length).toFixed(1), non200: bad };
  console.log(`${row.via.padEnd(16)} ${row.endpoint.padEnd(26)} n=${row.n} p50=${row.p50} ms p95=${row.p95} ms max=${row.max} ms mean=${row.mean} ms non-200=${bad}`);
  return row;
}
const rows = [];
const stamp = Date.now();
for (const base of [API, WEB]) {
  rows.push(await run(base, 'me', 'GET', '/api/me'));
  rows.push(await run(base, 'event', 'POST', '/api/progress/event', (i) => ({ id: `lat-${stamp}-${base.length}-${i}`, kind: 'vocab', words: 0 })));   // 0 words = 0 XP: the account is not inflated
  rows.push(await run(base, 'leaderboard', 'GET', '/api/leaderboard?range=week'));
  if (base === API) { console.log('(waiting 62 s: /api/leaderboard allows 60 calls a minute per account)'); await sleep(62000); }
}
const users = JSON.parse(fs.readFileSync('data/users.json', 'utf8')); const prog = JSON.parse(fs.readFileSync('data/progress.json', 'utf8'));
console.log(`data size during the run: ${Object.keys(users).length} accounts, ${Object.keys(prog).length} progress records, progress.json ${fs.statSync('data/progress.json').size} bytes`);
fs.writeFileSync('qa/shots-v4/latency-result.json', JSON.stringify({ at: new Date().toISOString(), accounts: Object.keys(users).length, rows }, null, 1));
