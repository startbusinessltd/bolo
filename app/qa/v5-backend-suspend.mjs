// Bolo v5 backend QA (extra) — can ONE earlier reporter suspend a user again, with the callId of the OLD call and
// without ever meeting them again?   node qa/v5-backend-suspend.mjs
import fs from 'node:fs';
import path from 'node:path';
import { check, get, info, post, section, seedUsers, sleep, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('suspend');
const [T, R1, R2, R3] = seedUsers(data, [{ name: 'Tanmay Kelkar' }, { name: 'Rukmini Paswan' }, { name: 'Second Reporter' }, { name: 'Third Reporter' }]);
const now = Date.now(); const twoDays = now - 2 * 86400000;
const prof = (uid, username, extra = {}) => ({ uid, username, gender: 'male', adult: true, avatar: 'a1', level: 'B1', learnLang: 'en', interests: [], privacy: { showLevel: true, allowCalls: true, onLeaderboard: true }, blocked: [], reports: [], suspendedUntil: 0, createdAt: now, ...extra });
T.uid = 'uSeedTTTTTTT'; R1.uid = 'uSeedR1R1R1R'; R2.uid = 'uSeedR2R2R2R'; R3.uid = 'uSeedR3R3R3R';
// state as the server itself would have written it: 2 days ago three people each had one call with T and reported T;
// T was suspended for 24 h; that suspension ended yesterday.
fs.writeFileSync(path.join(data, 'community.json'), JSON.stringify({
  [T.mobile]: prof(T.uid, 'SeedTiger13', { suspendedUntil: twoDays + 24 * 3600000, reports: [R1, R2, R3].map((r) => ({ by: r.uid, at: twoDays, reason: 'spam' })) }),
  [R1.mobile]: prof(R1.uid, 'SeedRobin14', { blocked: [T.uid] }), [R2.mobile]: prof(R2.uid, 'SeedRobin15', { blocked: [T.uid] }), [R3.mobile]: prof(R3.uid, 'SeedRobin16', { blocked: [T.uid] }),
}));
fs.writeFileSync(path.join(data, 'calls.json'), JSON.stringify([R1, R2, R3].map((r, i) => ({ id: `oldcall${i}AAAAAAAA`, a: r.mobile, b: T.mobile, at: twoDays, start: twoDays + 5000, seconds: 120, lang: 'en', mode: 'talk', end: 'end' }))));
const srv = await startServer({ data });
try {
  section('re-report with the old callId');
  const me0 = (await get(T, '/api/me')).json;
  check('T: the 24 h suspension is over, calls are allowed again', me0.suspendedUntil === 0 && me0.callReady === true, me0);
  const r = await post(R1, '/api/reports', { uid: T.uid, callId: 'oldcall0AAAAAAAA', reason: 'spam' });
  await sleep(150);
  const me1 = (await get(T, '/api/me')).json;
  info(`R1 sends the same report again (same 2-day-old callId, no new call): ${r.status} ${r.text}; T.suspendedUntil = now + ${Math.round((me1.suspendedUntil - Date.now()) / 3600000)} h`);
  check('a repeated report about the same old call does not suspend T again', me1.suspendedUntil === 0, `suspended again until ${new Date(me1.suspendedUntil).toISOString()}`);
  const line = fs.readFileSync(path.join(data, 'reports.jsonl'), 'utf8').trim().split('\n').pop();
  info(`reports.jsonl line: ${line.replace(/"mobile":"\d+"/g, '"mobile":"<hidden>"')}`);
  const stored = JSON.parse(fs.readFileSync(path.join(data, 'community.json'), 'utf8'))[T.mobile].reports;
  info(`T.reports now: ${stored.length} entries, ages in days: ${stored.map((x) => ((Date.now() - x.at) / 86400000).toFixed(1)).join(', ')} (the repeat got a fresh timestamp, so it never ages out)`);
} finally { await srv.stop(); }
process.exit(summary().failed ? 1 : 0);
