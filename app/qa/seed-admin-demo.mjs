// Fills a FRESH data folder with clearly fictional demo data in the real file formats, for the admin panel screenshots and load tests.
// Run it BEFORE the server starts, never against the real server/data:
//   node qa/seed-admin-demo.mjs <empty folder>          about 40 accounts, 14 days of activity, 8 reported people, 10 audit rows
//   node qa/seed-admin-demo.mjs <empty folder> --big    5,000 accounts, 60 days of activity, 300 reports, 400 audit rows
// Numbers are 9000000001 and up (not real). Names and usernames are made up. Nothing here touches the network.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const BIG = process.argv.includes('--big');
if (!dir) { console.error('usage: node qa/seed-admin-demo.mjs <empty folder> [--big]'); process.exit(2); }
if (/[\\/]server[\\/]data[\\/]?$/i.test(path.resolve(dir))) { console.error('refusing to write into server/data'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
if (fs.readdirSync(dir).length) { console.error('the folder is not empty'); process.exit(2); }

let seed = 20261202;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const H = 3600000; const D = 86400000;
const now = Date.now();
const istDay = (t) => new Date(t + 5.5 * H).toISOString().slice(0, 10);
const dayStart = (day) => Date.parse(`${day}T00:00:00Z`) - 5.5 * H;
const iso = (t) => new Date(t).toISOString();
const hex = (n) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(rnd() * 16)]).join('');
const write = (f, v) => fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v), { mode: 0o600 });

// ---------------------------------------------------------------- accounts
const NAMES = ['luna_k', 'ravi_plays', 'mehul_talks', 'rowdy_rex', 'chatty_sam', 'dev_dances', 'noor_n', 'priya_pen', 'sunny_arya', 'kiwi_trails', 'maya_reads', 'jay_speaks', 'tara_t', 'neel_codes', 'zoya_z', 'kabir_k',
  'mira_m', 'rohan_r', 'anu_sings', 'vikram_v', 'sana_s', 'ishaan_i', 'diya_d', 'arjun_a', 'leela_l', 'farhan_f', 'nisha_n', 'rahul_r', 'pooja_p', 'aman_a', 'kavya_k', 'sameer_s', 'ritu_r', 'yash_y', 'esha_e', 'omkar_o', 'tanvi_t', 'harsh_h', 'meera_m', 'dhruv_d'];
const ADJ = ['Sunny', 'Brave', 'Calm', 'Swift', 'Bright', 'Lucky', 'Kind', 'Bold', 'Cool', 'Jolly', 'Merry', 'Witty'];
const NOUN = ['Panda', 'Falcon', 'River', 'Comet', 'Mango', 'Lotus', 'Kite', 'Owl', 'Lion', 'Wave', 'Peak', 'Robin'];
const N = BIG ? 5000 : 40;
const DAYS = BIG ? 60 : 14;
const accounts = [];
// join times: the first 8 are older (they are the reported people); the rest join with a growing number per day
const perDay = [1, 1, 2, 1, 2, 1, 2, 2, 2, 3, 3, 3, 4, 5];
const joinAt = [];
if (!BIG) { [28, 25, 22, 20, 18, 16, 15, 14.5].forEach((d) => joinAt.push(now - d * D)); }
for (let d = DAYS - 1; d >= 0 && joinAt.length < N; d--) {
  const k = BIG ? Math.round(20 + (DAYS - d) * 1.4 + rnd() * 20) : perDay[DAYS - 1 - d];
  for (let j = 0; j < k && joinAt.length < N; j++) joinAt.push(d === 0 ? now - rnd() * Math.min(now - dayStart(istDay(now)), 12 * H) : now - (d + rnd() * 0.9) * D);
}
while (joinAt.length < N) joinAt.push(now - (DAYS + rnd() * 60) * D);
joinAt.sort((a, b) => a - b);
for (let i = 0; i < N; i++) {
  const username = i < NAMES.length ? NAMES[i] : `${pick(ADJ)}${pick(NOUN)}${i}`;
  const first = username.split('_')[0].replace(/\d+$/, '');
  accounts.push({
    i, mobile: String(9000000001 + i), uid: `u${hex(12)}`, username, name: i % 13 === 7 ? '' : `${first.charAt(0).toUpperCase()}${first.slice(1)} ${String.fromCharCode(65 + Math.floor(rnd() * 26))}.`,
    createdAt: joinAt[i], logins: [], lastLoginAt: joinAt[i],
  });
}

// ---------------------------------------------------------------- activity: sign-ins and "used the app" days (growing, weekend dip)
const act = { logins: [], days: {}, seeded: true };
for (let d = DAYS - 1; d >= 0; d--) {
  const t0 = now - d * D; const day = istDay(t0);
  const start = dayStart(day); const end = Math.min(start + D, now);
  const wd = new Date(`${day}T12:00:00Z`).getUTCDay();
  const dip = wd === 0 ? 0.55 : wd === 6 ? 0.7 : 1;
  const frac = d === 0 ? Math.max(0.35, (now - start) / D) : 1;
  const base = BIG ? 120 + (DAYS - d) * 18 : 8 + (DAYS - 1 - d) * 1.7;
  const eligible = accounts.filter((a) => a.createdAt < end);
  const target = Math.min(Math.round(base * dip * frac * (0.92 + rnd() * 0.16)), Math.round(eligible.length * 1.4));
  const used = new Set();
  const todays = [];
  for (const a of eligible) {
    if (a.createdAt >= start) { todays.push({ a, at: a.createdAt, isNew: true }); used.add(a.mobile); }
  }
  while (todays.length < target) {
    const a = eligible[Math.floor(rnd() * eligible.length)];
    if (a.createdAt >= start) continue;
    todays.push({ a, at: start + rnd() * (end - start), isNew: false }); used.add(a.mobile);
  }
  for (const a of eligible) if (rnd() < 0.18 * dip) used.add(a.mobile);       // opened the app without a fresh sign-in
  for (const e of todays) { act.logins.push({ m: e.a.mobile, at: iso(e.at), isNew: e.isNew }); if (e.at > e.a.lastLoginAt) e.a.lastLoginAt = e.at; }
  act.days[day] = [...used];
}
act.logins.sort((a, b) => a.at.localeCompare(b.at));
write('activity.json', act);
write('users.json', Object.fromEntries(accounts.map((a) => [a.mobile, { name: a.name, v: 0, createdAt: iso(a.createdAt), lastLoginAt: iso(a.lastLoginAt) }])));

// ---------------------------------------------------------------- community profiles
const profiles = {};
for (const a of accounts) {
  profiles[a.mobile] = { uid: a.uid, username: a.username, gender: a.i % 2 ? 'female' : 'male', adult: true, avatar: `a${(a.i % 8) + 1}`, level: pick(['A2', 'B1', 'B1', 'B2']), learnLang: 'en', interests: [], privacy: { showLevel: true, allowCalls: true, onLeaderboard: false }, blocked: [], reports: [], suspendedUntil: 0, strikes: 0, createdAt: a.createdAt };
}
const byName = Object.fromEntries(accounts.slice(0, 40).map((a) => [a.username, a]));
const REPORTERS = accounts.slice(8, Math.min(accounts.length, 40));

// ---------------------------------------------------------------- reports
const lines = []; const reviewed = {}; const reportIdsOf = {};
function report(target, reason, ago, by, o = {}) {
  const at = now - ago;
  const id = hex(12);
  const line = { id, at: iso(at), callId: hex(16), reason, callSeconds: o.sec ?? Math.round(20 + rnd() * 400), reporter: { mobile: by.mobile, uid: by.uid, username: by.username }, reported: { mobile: target.mobile, uid: target.uid, username: target.username }, counted: o.counted !== false, suspended: o.suspended === true };
  lines.push(line); (reportIdsOf[target.username] ||= []).push(id);
  if (o.status) reviewed[id] = { status: o.status, by: 'admin', at: iso(at + (o.after ?? 2 * H)), note: o.note || '' };
  if (o.counted !== false && !o.status) profiles[target.mobile].reports.push({ by: by.uid, at, reason });
  return id;
}
const R = (n) => byName[n];
const P = (n) => profiles[byName[n].mobile];
// 1 under-age report: automatic 24 h hold, needs review
report(R('luna_k'), 'underage', 5 * H, R('sunny_arya'), { sec: 94 }); report(R('luna_k'), 'underage', 3 * H, R('kiwi_trails'), { sec: 61 }); report(R('luna_k'), 'inappropriate', 26 * H, R('maya_reads'), { sec: 148 });
Object.assign(P('luna_k'), { strikes: 1, suspendedAt: now - 5 * H, suspendedUntil: now + 19 * H, needsReview: true });
// 2 three different people in a day: automatic 24 h pause
report(R('ravi_plays'), 'harassment', 15 * H, R('jay_speaks'), { sec: 233 }); report(R('ravi_plays'), 'harassment', 12 * H, R('tara_t'), { sec: 310 }); report(R('ravi_plays'), 'inappropriate', 9 * H, R('neel_codes'), { sec: 87, suspended: true });
Object.assign(P('ravi_plays'), { strikes: 1, suspendedAt: now - 9 * H, suspendedUntil: now + 15 * H });
// 3 third strike: 7 day pause and needs review (two older reports were acted on)
report(R('mehul_talks'), 'harassment', 20 * D, R('zoya_z'), { status: 'actioned', note: 'First complaint: warned and paused', sec: 205 });
report(R('mehul_talks'), 'harassment', 9 * D, R('kabir_k'), { status: 'actioned', note: 'Second complaint within a month', sec: 340 });
report(R('mehul_talks'), 'harassment', 2 * D, R('mira_m'), { sec: 120 }); report(R('mehul_talks'), 'harassment', 2 * D - H, R('rohan_r'), { sec: 75 }); report(R('mehul_talks'), 'inappropriate', D, R('anu_sings'), { sec: 260, suspended: true }); report(R('mehul_talks'), 'harassment', D - 2 * H, R('mira_m'), { counted: false, sec: 40 });
Object.assign(P('mehul_talks'), { strikes: 3, suspendedAt: now - D, suspendedUntil: now + 6 * D, needsReview: true });
// 4 permanent ban
for (const [r, ago, by] of [['harassment', 6 * D, 'vikram_v'], ['harassment', 5.5 * D, 'sana_s'], ['inappropriate', 5 * D, 'ishaan_i'], ['harassment', 4.2 * D, 'diya_d']]) report(R('rowdy_rex'), r, ago, R(by), { status: 'actioned', note: 'Reviewed the report notes', sec: Math.round(60 + rnd() * 300) });
Object.assign(P('rowdy_rex'), { strikes: 2, banned: true });
// 5 a single harmless spam report
report(R('chatty_sam'), 'spam', 4 * H, R('arjun_a'), { sec: 12 });
// 6 dismissed
report(R('dev_dances'), 'harassment', 3 * D, R('leela_l'), { status: 'dismissed', note: 'Two friends, a misunderstanding', sec: 400 }); report(R('dev_dances'), 'other', 2 * D, R('farhan_f'), { status: 'dismissed', note: 'No evidence', sec: 33 });
// 7 and 8 quiet cases
report(R('noor_n'), 'inappropriate', D, R('nisha_n'), { sec: 156 }); report(R('noor_n'), 'harassment', 20 * H, R('rahul_r'), { sec: 98 });
report(R('priya_pen'), 'personal_info', 6 * D, R('pooja_p'), { sec: 188 });
// big mode: many more reports on other people, with a mix of states
if (BIG) {
  const REASONS = ['harassment', 'inappropriate', 'spam', 'underage', 'personal_info', 'other'];
  while (lines.length < 300) {
    const t = accounts[8 + Math.floor(rnd() * 140)]; const by = accounts[200 + Math.floor(rnd() * 4000)];
    const st = rnd() < 0.55 ? undefined : pick(['actioned', 'dismissed']);
    report(t, pick(REASONS), Math.round((0.2 + rnd() * 40) * D), by, { status: st, note: st ? 'Reviewed' : '' });
    if (rnd() < 0.04) Object.assign(profiles[t.mobile], { strikes: 1, suspendedAt: now - H, suspendedUntil: now + 23 * H });
    else if (rnd() < 0.02) profiles[t.mobile].banned = true;
    else if (rnd() < 0.03) Object.assign(profiles[t.mobile], { strikes: 3, needsReview: true, suspendedUntil: now + 5 * D, suspendedAt: now - 2 * D });
  }
}
lines.sort((a, b) => a.at.localeCompare(b.at));
write('community.json', profiles);
write('reports.jsonl', lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
write('moderation.json', { reviewed, safetyFlags: {} });

// ---------------------------------------------------------------- audit log (10 rows, or 400 in big mode) and a few admin sign-ins
const audit = [];
const A = (ago, action, who, note) => audit.push({ at: iso(now - ago), action, uid: byName[who].uid, username: who, note, reportIds: (reportIdsOf[who] || []).slice(0, action === 'dismiss' ? 2 : 1) });
A(20 * D, 'suspend_24h', 'mehul_talks', 'First complaint: warned and paused'); A(11 * D, 'suspend_24h', 'zoya_z', 'Looked like abuse, paused while checking');
A(10.6 * D, 'lift', 'zoya_z', 'Mistaken identity, lifted'); A(9 * D, 'suspend_7d', 'mehul_talks', 'Second complaint within a month');
A(6 * D, 'suspend_24h', 'rowdy_rex', 'Abusive language on a call'); A(5 * D, 'suspend_7d', 'rowdy_rex', 'Repeated after the first pause');
A(4 * D, 'ban', 'rowdy_rex', 'Third complaint, reviewed the report notes'); A(3 * D, 'dismiss', 'dev_dances', 'Two friends, a misunderstanding');
A(2 * D, 'dismiss', 'dev_dances', 'No evidence'); A(12 * D, 'dismiss', 'kabir_k', 'Report was about a game, not behaviour');
audit.sort((a, b) => a.at.localeCompare(b.at));
if (BIG) for (let k = 0; k < 390; k++) audit.push({ at: iso(now - (1 + k * 0.1) * 3600000 * 6), action: pick(['dismiss', 'suspend_24h', 'suspend_7d', 'lift']), uid: pick(accounts).uid, username: pick(accounts).username, note: 'Routine check', reportIds: [hex(12)] });
audit.sort((a, b) => a.at.localeCompare(b.at));
write('moderation-actions.jsonl', audit.map((l) => JSON.stringify(l)).join('\n') + '\n');
const access = [[6 * D, true, 'signin'], [3 * D, false, 'wrong_key'], [3 * D - 60000, true, 'signin'], [D, true, 'signin']].map(([ago, ok, kind]) => JSON.stringify({ at: iso(now - ago), ok, kind, who: '3fa91c0e' }));
write('admin-access.jsonl', access.join('\n') + '\n');
console.log(`seeded ${dir}: ${N} accounts, ${act.logins.length} sign-ins over ${DAYS} days, ${lines.length} reports, ${audit.length} audit rows`);
