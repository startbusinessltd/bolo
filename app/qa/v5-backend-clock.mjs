// Bolo v5 backend QA (extra) — time-dependent XP rules, driven through the exported functions of server/progress.js
// with a made-up clock (no HTTP, no server process; DATA_DIR is a temp folder).   node qa/v5-backend-clock.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, check, info, section, summary } from './v5-backend-lib.mjs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-qa5-clock-'));
process.env.QUIZ_MIN_MS_PER_Q = '2000';
const P = await import(pathToFileURL(path.join(ROOT, 'server', 'progress.js')).href);
const DAY = 86400000; const IST = 5.5 * 3600000;
const at = (iso) => Date.parse(iso) - IST;                // an IST wall-clock time as a timestamp
let n = 0; const id = () => `k${n++}`;
const sess = (m, now, seconds = 60) => P.recordEvent(m, { id: id(), kind: 'session', seconds }, now);

section('days are IST calendar days');
{
  const m = '9000000001';
  const a = sess(m, at('2027-03-01T23:58:00Z')); const b = sess(m, at('2027-03-02T00:02:00Z'));
  check('23:58 IST and 00:02 IST are two days: streak 2, todayXp only the second', b.progress.streak === 2 && b.progress.todayXp === 15 && a.progress.todayXp === 15, [b.progress.streak, b.progress.todayXp]);
  check('week[] has yesterday at index 5 and today at index 6', b.progress.week[5] === 15 && b.progress.week[6] === 15, b.progress.week);
  const c = sess(m, at('2027-03-04T09:00:00Z'));
  check('one missed day: streak back to 1', c.progress.streak === 1, c.progress.streak);
  check('two days later with no practice the shown streak is 0', P.progressOf(m, at('2027-03-06T09:00:00Z')).streak === 0);
}

section('daily cap, medal cap and call cap reset at IST midnight');
{
  const m = '9000000002';
  let last; for (let i = 0; i < 5; i++) last = sess(m, at('2027-03-10T10:00:00Z'), 1800);
  check('600 XP cap on day 1', last.progress.todayXp === 600 && last.gained === 0, [last.progress.todayXp, last.gained]);
  const next = sess(m, at('2027-03-11T00:00:30Z'), 1800);
  check('first event after midnight earns again (160)', next.gained === 160 && next.progress.todayXp === 160, next.gained);
  const calls = []; for (let i = 0; i < 7; i++) calls.push(P.recordEvent(m, { id: id(), kind: 'call', callId: `call${i}` }, at('2027-03-12T10:00:00Z'), (cid) => ({ id: cid, seconds: 120 })).gained);
  check('5 rewarded calls a day (6 XP each), then 0', calls.join() === '6,6,6,6,6,0,0', calls);
}

section('game tickets and the clock');
{
  const m = '9000000003'; const t0 = at('2027-03-15T10:00:00Z');
  const tk = P.startGame(m, 'grammar', 'hard', t0);
  const tooLate = P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'grammar', ticket: tk, total: 5, correct: 5 }, t0 + 2 * 3600000 + 1);
  check('a ticket older than 2 h pays nothing', tooLate.reason === 'NO_TICKET' && tooLate.gained === 0, tooLate.reason);
  const tk2 = P.startGame(m, 'grammar', 'hard', t0);
  const edge = P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'grammar', ticket: tk2, total: 5, correct: 5 }, t0 + 9999);
  const ok = P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'grammar', ticket: tk2, total: 5, correct: 5 }, t0 + 10000);
  check('9.999 s for 5 questions: nothing; 10.000 s: 45 XP + platinum', edge.gained === 0 && ok.gained === 45 && ok.medal === 'platinum', [edge.gained, ok.gained, ok.medal]);
  // 12 medals a day, new day -> medals again
  const day = at('2027-03-16T10:00:00Z'); const medals = [];
  // 13 games played one after the other, 10 s each (the floor is per account: 13 games in the same 10 s pay once, see below)
  let last;
  for (let i = 0; i < 13; i++) { const t = P.startGame(m, 'g', 'easy', day + i * 10000); last = P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'g', ticket: t, total: 5, correct: 3 }, day + (i + 1) * 10000); medals.push(last.medal); }
  check('12 medals on one day, the 13th result has medal null but still earns XP', medals.filter(Boolean).length === 12 && medals[12] === null && last.gained === 12, [medals, last.gained]);
  // B5-06: tickets opened side by side cannot share the same seconds
  const d2 = at('2027-03-17T10:00:00Z');
  const side = Array.from({ length: 5 }, () => P.startGame(m, 'g', 'easy', d2));
  const paid = side.map((t) => P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'g', ticket: t, total: 5, correct: 5 }, d2 + 10000));
  check('5 tickets opened together, 5 results 10 s later: one is paid, four are NO_TICKET', paid.filter((r) => r.gained > 0).length === 1 && paid.filter((r) => r.reason === 'NO_TICKET').length === 4, paid.map((r) => r.gained));
  const later = side.slice(1).map((t, i) => P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'g', ticket: t, total: 5, correct: 5 }, d2 + 10000 * (i + 2)));
  check('the refused tickets were kept: each pays once its own 10 s have passed (20 s, 30 s, 40 s, 50 s)', later.every((r) => r.gained === 20), later.map((r) => r.gained));
  // an honest burst: two games played one after the other, both results delivered late and together
  const g1 = P.startGame(m, 'g', 'easy', d2 + 100000); const g2 = P.startGame(m, 'g', 'easy', d2 + 115000);
  const b1 = P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'g', ticket: g1, total: 5, correct: 5 }, d2 + 130000);
  const b2 = P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'g', ticket: g2, total: 5, correct: 5 }, d2 + 130001);
  check('two games played one after the other and reported together (the phone was offline) are both paid', b1.gained === 20 && b2.gained === 20, [b1.gained, b2.gained]);
  const six = Array.from({ length: 6 }, () => P.startGame(m, 'g', 'easy', d2 + 200000));
  check('5 open tickets per account: a 6th drops the oldest', P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'g', ticket: six[0], total: 1, correct: 1 }, d2 + 300000).reason === 'NO_TICKET' && P.recordEvent(m, { id: id(), kind: 'quiz', gameId: 'g', ticket: six[1], total: 1, correct: 1 }, d2 + 300000).gained === 4);
}

section('idempotency over time');
{
  const m = '9000000004'; const d0 = at('2027-04-01T10:00:00Z');
  const first = P.recordEvent(m, { id: 'same-id', kind: 'session', seconds: 60 }, d0);
  const d29 = P.recordEvent(m, { id: 'same-id', kind: 'session', seconds: 60 }, d0 + 29 * DAY);
  const d31 = P.recordEvent(m, { id: 'same-id', kind: 'session', seconds: 60 }, d0 + 31 * DAY);
  check('a credited id is refused 29 days later', first.gained === 15 && d29.gained === 0, [first.gained, d29.gained]);
  info(`the same id 31 days later: gained ${d31.gained} (contract: remembered for 30 days)`);
  const c0 = P.recordEvent(m, { id: 'c-abc', kind: 'call' }, d0, (cid) => ({ id: cid, seconds: 600 }));
  const c40 = P.recordEvent(m, { id: 'c-abc', kind: 'call' }, d0 + 40 * DAY, (cid) => ({ id: cid, seconds: 600 }));
  info(`one call claimed on day 0 (${c0.gained} XP) and again on day 40: ${c40.gained} XP, calls stat ${c40.progress.stats.calls} (the call log itself only keeps 500 rows, so this needs a call that is still in it)`);
}

section('weekly challenges start on Monday (IST), the leaderboard week is the last 7 days');
{
  const m = '9000000005';
  sess(m, at('2027-03-21T23:50:00Z'), 600);                       // Sunday
  const mon = sess(m, at('2027-03-22T00:10:00Z'), 600);           // Monday
  const sp = mon.progress.weekly.find((w) => w.id === 'speak30');
  check('Sunday minutes are not in Monday\'s weekly challenge (10 of 30)', sp.done === 10, sp);
  check('but both days are in week[] (the board)', mon.progress.week[5] === 60 && mon.progress.week[6] === 60, mon.progress.week);
}
process.exit(summary().failed ? 1 : 0);
