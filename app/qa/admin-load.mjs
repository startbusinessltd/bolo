// Times every admin endpoint on a big data folder (seed it with: node qa/seed-admin-demo.mjs <folder> --big).
//   BOLO_URL=http://127.0.0.1:8892 ADMIN_KEY=bolo-demo-key node qa/admin-load.mjs
const BASE = process.env.BOLO_URL || 'http://127.0.0.1:8892';
const KEY = process.env.ADMIN_KEY || 'bolo-demo-key';
const paths = ['/api/admin/ping', '/api/admin/stats?days=7&limit=50', '/api/admin/stats?days=90&limit=200&sort=name&dir=asc', '/api/admin/stats?days=30&search=sunny', '/api/admin/mod/queue?status=open&limit=24',
  '/api/admin/mod/queue?status=all&limit=200', '/api/admin/mod/queue?status=attention&limit=5', '/api/admin/mod/queue?status=all&search=pan', '/api/admin/mod/audit?limit=200', '/api/admin/access?limit=100', '/api/admin/system'];
let worst = 0;
for (const p of paths) {
  const t = [];
  let size = 0;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const r = await fetch(BASE + p, { headers: { 'X-Admin-Key': KEY } });
    const body = await r.text(); size = body.length;
    t.push(performance.now() - t0);
    if (r.status !== 200) { console.log('FAIL', p, r.status); process.exitCode = 1; }
    if (i === 0) await new Promise((x) => setTimeout(x, 20));
  }
  worst = Math.max(worst, ...t);
  console.log(`${p.padEnd(62)} first ${t[0].toFixed(0).padStart(4)} ms   next ${Math.max(...t.slice(1)).toFixed(0).padStart(4)} ms max   ${(size / 1024).toFixed(1)} KB`);
}
console.log(`slowest single answer: ${worst.toFixed(0)} ms (target under 300 ms)`);
