// Small fictional data folders for the growth chart (fresh folder, before the server starts; never the real server/data):
//   node qa/seed-growth-cases.mjs <folder> tiny    2 accounts, activity only on the last 2 days (what a brand new app looks like)
//   node qa/seed-growth-cases.mjs <folder> empty   nothing at all
//   node qa/seed-growth-cases.mjs <folder> young   12 accounts over 5 days, activity on those 5 days (retention cannot be measured much yet)
import fs from 'node:fs';
import path from 'node:path';

const [dir, kind] = [process.argv[2], process.argv[3] || 'tiny'];
if (!dir) { console.error('usage: node qa/seed-growth-cases.mjs <empty folder> tiny|empty|young'); process.exit(2); }
if (/[\\/]server[\\/]data[\\/]?$/i.test(path.resolve(dir))) { console.error('refusing to write into server/data'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
if (fs.readdirSync(dir).length) { console.error('the folder is not empty'); process.exit(2); }
const H = 3600000; const D = 86400000; const now = Date.now();
const istDay = (t) => new Date(t + 5.5 * H).toISOString().slice(0, 10);
const dayStart = (day) => Date.parse(`${day}T00:00:00Z`) - 5.5 * H;
const iso = (t) => new Date(t).toISOString();
const users = {}; const logins = []; const days = {};
const use = (m, t, isNew) => { (days[istDay(t)] ||= []); if (!days[istDay(t)].includes(m)) days[istDay(t)].push(m); if (isNew !== undefined) logins.push({ m, at: iso(t), isNew }); };
const t0 = dayStart(istDay(now));
if (kind === 'tiny') {
  const a = t0 - 14 * H; const b = t0 + Math.min(2 * H, Math.max(1, now - t0 - 1000));   // A joined yesterday evening, B joined this morning
  users['9000000001'] = { name: 'Asha K.', v: 0, createdAt: iso(a), lastLoginAt: iso(b) }; users['9000000002'] = { name: '', v: 0, createdAt: iso(b), lastLoginAt: iso(b) };
  use('9000000001', a, true); use('9000000001', b - 1, false); use('9000000002', b, true);
} else if (kind === 'young') {
  for (let i = 0; i < 12; i++) {
    const dAgo = 4 - Math.floor(i / 3); const m = String(9000000001 + i); const c = dAgo === 0 ? t0 + 60000 : dayStart(istDay(now - dAgo * D)) + 9 * H + i * 60000;
    users[m] = { name: '', v: 0, createdAt: iso(c), lastLoginAt: iso(c) }; use(m, c, true);
    for (let k = 1; k <= dAgo; k++) if ((i + k) % 3 !== 0) use(m, dayStart(istDay(now - (dAgo - k) * D)) + 11 * H, false);
  }
}
fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify(users));
fs.writeFileSync(path.join(dir, 'activity.json'), JSON.stringify({ logins, days, seeded: true }));
console.log(`seeded ${dir} (${kind}): ${Object.keys(users).length} accounts, ${logins.length} sign-ins, activity on ${Object.keys(days).length} days`);
