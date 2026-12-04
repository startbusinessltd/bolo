// Bolo v7 QA: FEAT-021 milestone M4, course progress + cloud sync (docs/features/FEAT-021-beginner-path.md).
// Plain Node. Runs from the app folder:  node qa/v7-course-sync.mjs
//   1. Unit checks (no server): bundles src/lib/course/progress.ts, src/lib/store.ts and src/lib/cloud.ts with the project's
//      esbuild and checks markActive / addSession (same streak rules), the course actions, unlock order, nextLesson,
//      weekSummary (fake clock), mergeCourse and mergeDocs (two phones, an old server without `course`).
//   2. API checks: starts its own server on port 8888 with a fresh temp DATA_DIR (dev OTP sign-in) and checks that
//      PUT /api/me/data cleans `course` on the server, the worst-case size, GET, and a two-phone merge through the server.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8888;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);
const DAY = 86400000;

// ---------------------------------------------------------------- bundle the app code
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0 };
globalThis.window ??= globalThis;
const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;                                     // fake clock for the store actions and weekSummary

const tmp = mkdtempSync(join(tmpdir(), 'bolo-csync-'));
const p = (f) => JSON.stringify(join(APP, f).replace(/\\/g, '/'));
writeFileSync(join(tmp, 'entry.ts'), [
  `export * from ${p('src/lib/course/progress.ts')};`,
  `export { useStore, activityPatch } from ${p('src/lib/store.ts')};`,
  `export { mergeDocs } from ${p('src/lib/cloud.ts')};`,
].join('\n'));
await build({ entryPoints: [join(tmp, 'entry.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(tmp, 'b.mjs'), logLevel: 'error', define: { 'import.meta.env': '{}' } });
const M = await import(pathToFileURL(join(tmp, 'b.mjs')).href);
rmSync(tmp, { recursive: true, force: true });
const SKEL = JSON.parse(readFileSync(join(APP, 'src/lib/course/skeleton.json'), 'utf8'));
const LESSONS = SKEL.units.flatMap((u) => u.lessons.map((l) => l.id));

// ---------------------------------------------------------------- 1. store: markActive == addSession's streak part
section('store: markActive and addSession');
const S = () => M.useStore.getState();
const base = { streak: 0, lastActiveDay: '', minutesToday: 0, todayKey: '', pendingCelebration: null, sessions: [], xp: 0, course: M.emptyCourse() };
const at = (y, m, d, h = 10) => new Date(y, m - 1, d, h).getTime();
const pick = (s) => ({ streak: s.streak, lastActiveDay: s.lastActiveDay, minutesToday: Math.round(s.minutesToday * 1000) / 1000, todayKey: s.todayKey, pendingCelebration: s.pendingCelebration });
/** The old addSession streak code, copied as it was before M4: the reference the new code must match. */
const dk = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
function oldAddSession(s, seconds, now) {
  const today = dk(new Date(now)), yesterday = dk(new Date(now - DAY));
  let streak = s.streak;
  if (s.lastActiveDay !== today) streak = s.lastActiveDay === yesterday ? s.streak + 1 : 1;
  const minutesToday = (s.todayKey === today ? s.minutesToday : 0) + seconds / 60;
  const milestone = streak !== s.streak && [3, 7, 14, 30, 50, 100].includes(streak);
  return { streak, lastActiveDay: today, minutesToday, todayKey: today, pendingCelebration: milestone ? { kind: 'streak', title: `${streak}-day streak!`, sub: 'You showed up again. That is how fluency happens.', xp: streak * 10 } : s.pendingCelebration };
}
// a scripted month: same day twice, next days, a gap, a milestone at 3 and 7
const days = [[1, 120], [1, 60], [2, 300], [3, 30], [6, 90], [7, 10], [8, 10], [9, 10], [10, 10], [11, 10], [12, 10], [12, 600], [13, 45]];
let ref = { ...base }; M.useStore.setState({ ...base }); const viaSession = []; const viaActive = []; const viaRef = [];
for (const [d, secs] of days) { clock = at(2026, 3, d); S().addSession({ id: `s${d}-${secs}`, date: clock, seconds: secs, companionId: 'kai', topic: 't', kind: 'chat', transcript: [], xp: 5 }); viaSession.push(pick(S())); ref = { ...ref, ...oldAddSession(ref, secs, clock) }; viaRef.push(pick(ref)); }
const afterSessions = S();
check('addSession keeps sessions and xp as before', afterSessions.sessions.length === days.length && afterSessions.xp === days.length * 5, { n: afterSessions.sessions.length, xp: afterSessions.xp });
M.useStore.setState({ ...base });
for (const [d, secs] of days) { clock = at(2026, 3, d); S().markActive(secs); viaActive.push(pick(S())); }
check('addSession matches the old streak code step by step', JSON.stringify(viaSession) === JSON.stringify(viaRef), { viaSession, viaRef });
check('markActive gives exactly the same streak/minutes/celebration as addSession', JSON.stringify(viaActive) === JSON.stringify(viaSession), { viaActive, viaSession });
check('markActive does not touch sessions or xp', S().sessions.length === 0 && S().xp === 0);
// the specific rules
M.useStore.setState({ ...base }); clock = at(2026, 4, 1); S().markActive(60);
check('first day: streak 1, 1 minute today', S().streak === 1 && S().minutesToday === 1 && S().lastActiveDay === '2026-4-1');
clock = at(2026, 4, 1, 20); S().markActive(30);
check('same day: streak stays 1, minutes add up', S().streak === 1 && S().minutesToday === 1.5);
clock = at(2026, 4, 2); S().markActive(60);
check('next day: streak +1, minutes reset to the new day', S().streak === 2 && S().minutesToday === 1);
clock = at(2026, 4, 3); S().markActive(0);
check('third day in a row: streak 3 and the 3-day celebration', S().streak === 3 && S().pendingCelebration?.kind === 'streak' && S().pendingCelebration.title === '3-day streak!' && S().pendingCelebration.xp === 30, S().pendingCelebration);
M.useStore.setState({ pendingCelebration: null }); clock = at(2026, 4, 6); S().markActive(60);
check('after a gap the streak goes back to 1 (no celebration)', S().streak === 1 && S().pendingCelebration === null);
clock = at(2026, 4, 7); S().markActive(Number.NaN);
check('markActive with a bad number counts as 0 seconds (streak still moves)', S().streak === 2 && S().minutesToday === 0);
clock = at(2026, 4, 30, 23); const p1 = M.activityPatch({ streak: 4, lastActiveDay: '2026-4-29', minutesToday: 3, todayKey: '2026-4-29', pendingCelebration: null }, 60, clock);
check('activityPatch across a month end (29 -> 30)', p1.streak === 5 && p1.todayKey === '2026-4-30' && p1.minutesToday === 1, p1);

section('store: course actions');
M.useStore.setState({ ...base, course: M.emptyCourse() });
clock = 1_000_000;
S().completeLesson('u01l1', { stars: 2, perfect: false, secs: 200 });
clock = 2_000_000;
S().completeLesson('u01l1', { stars: 1, perfect: true, secs: 150 });
let c = S().course;
check('completeLesson keeps the best stars, the newest at and secs, perfect sticks', c.done.u01l1.stars === 2 && c.done.u01l1.at === 2_000_000 && c.done.u01l1.secs === 150 && c.done.u01l1.perfect === true, c.done.u01l1);
S().completeLesson('u01l2', { stars: 9, perfect: 'yes', secs: 99999 });
check('stars 9 -> 3, secs -> 1800, perfect only when true', S().course.done.u01l2.stars === 3 && S().course.done.u01l2.secs === 1800 && S().course.done.u01l2.perfect === false, S().course.done.u01l2);
S().completeLesson('bad', { stars: 3, perfect: true, secs: 1 }); S().completeLesson('__proto__', { stars: 3, perfect: true, secs: 1 });
check('completeLesson ignores unknown ids', Object.keys(S().course.done).sort().join() === 'u01l1,u01l2' && Object.getPrototypeOf(S().course.done) === Object.prototype);
check('completeLesson does not touch the streak', S().streak === 0 && S().sessions.length === 0);
for (let i = 0; i < 50; i++) { clock = 3_000_000 + i; S().noteMiss('u01l1', `w${i}`); }
clock = 4_000_000; S().noteMiss('u01l1', 'w49'); S().noteMiss('u01l1', 'Bad Id'); S().noteMiss('zz', 'w1');
c = S().course;
check('noteMiss: capped at 40, newest first, deduped, bad ids ignored', c.misses.length === 40 && c.misses[0].i === 'w49' && c.misses[0].at === 4_000_000 && c.misses.filter((m) => m.i === 'w49').length === 1 && !c.misses.some((m) => m.i === 'w0'), c.misses.slice(0, 3));
S().clearMiss('u01l1', 'w49');
check('clearMiss removes it', S().course.misses.length === 39 && !S().course.misses.some((m) => m.i === 'w49'));
const before = S().course; S().clearMiss('u01l1', 'nothing');
check('clearMiss of an unknown item changes nothing (same object)', S().course === before);
clock = 5_000_000; S().markUnitTalk('u01'); S().markUnitTalk('u01l1'); S().markUnitTalk('x');
check('markUnitTalk keeps unit ids only', JSON.stringify(S().course.talks) === JSON.stringify({ u01: 5_000_000 }), S().course.talks);
S().chooseBeginner();
check('chooseBeginner sets chosen', S().course.chosen === true);
S().reset();
check('reset (sign-out) empties the course', S().course.chosen === false && Object.keys(S().course.done).length === 0 && S().course.misses.length === 0);

// ---------------------------------------------------------------- 2. progress.ts
section('progress: cleanCourse');
const hostile = JSON.parse('{"v":9,"chosen":"yes","extra":1,"done":{"u01l1":{"stars":9,"perfect":1,"at":-5,"secs":-3,"x":1},"u1l1":{"stars":1},"__proto__":{"stars":3},"u02":{"stars":1},"u01l2":"no","u01l3":{"stars":2.7,"secs":1234.4,"at":9}},"talks":{"u01":5,"u01l1":5,"__proto__":1,"u02":"x"},"misses":[{"l":"u01l1","i":"hi","at":1},{"l":"u01l1","i":"hi","at":2},{"l":"bad","i":"hi","at":1},{"l":"u01l1","i":"BAD","at":1},{"l":"u01l1","i":"x","at":"1"}]}');
c = M.cleanCourse(hostile);
check('cleanCourse: v 1, chosen only when true, unknown keys gone', c.v === 1 && c.chosen === false && !('extra' in c), c);
check('cleanCourse: only lesson ids kept in done, clamped', JSON.stringify(c.done) === JSON.stringify({ u01l1: { stars: 3, perfect: false, at: 0, secs: 0 }, u01l3: { stars: 2, perfect: false, at: 9, secs: 1234 } }), c.done);
check('cleanCourse: only unit ids in talks', JSON.stringify(c.talks) === JSON.stringify({ u01: 5 }), c.talks);
check('cleanCourse: misses deduped (newest), bad ones dropped', JSON.stringify(c.misses) === JSON.stringify([{ l: 'u01l1', i: 'hi', at: 2 }]), c.misses);
check('cleanCourse of junk -> empty', JSON.stringify(M.cleanCourse(null)) === JSON.stringify(M.emptyCourse()) && JSON.stringify(M.cleanCourse([1])) === JSON.stringify(M.emptyCourse()));

section('progress: unlock order and nextLesson');
const done = (ids, at = 1) => ({ ...M.emptyCourse(), done: Object.fromEntries(ids.map((id) => [id, { stars: 1, perfect: false, at, secs: 60 }])) });
let cc = M.emptyCourse();
check('new learner: u01l1 open, u01l2 locked, u02l1 locked', M.lessonState(cc, SKEL, 'u01l1') === 'open' && M.lessonState(cc, SKEL, 'u01l2') === 'locked' && M.lessonState(cc, SKEL, 'u02l1') === 'locked');
check('new learner: nextLesson = u01l1', M.nextLesson(cc, SKEL)?.lesson.id === 'u01l1' && M.nextLesson(cc, SKEL)?.unit.id === 'u01');
cc = done(['u01l1']);
check('after u01l1: u01l2 open, next = u01l2', M.lessonState(cc, SKEL, 'u01l1') === 'done' && M.lessonState(cc, SKEL, 'u01l2') === 'open' && M.nextLesson(cc, SKEL)?.lesson.id === 'u01l2');
cc = done(['u01l1', 'u01l2', 'u01l3']);
check('unit 1 not done with 3 of 4 lessons; u02l1 still locked', !M.unitDone(cc, SKEL.units[0]) && M.lessonState(cc, SKEL, 'u02l1') === 'locked' && !M.unitUnlocked(cc, SKEL, SKEL.units[1]));
cc = done(['u01l1', 'u01l2', 'u01l3', 'u01l4']);
check('unit 1 done -> u02l1 open without the talk (talk never blocks)', M.unitDone(cc, SKEL.units[0]) && !M.talkDone(cc, 'u01') && M.lessonState(cc, SKEL, 'u02l1') === 'open' && M.nextLesson(cc, SKEL)?.lesson.id === 'u02l1' && M.currentUnit(cc, SKEL)?.id === 'u02');
cc = done(['u03l2']);
check('a done lesson out of order stays playable; nextLesson is still u01l1', M.lessonState(cc, SKEL, 'u03l2') === 'done' && M.lessonState(cc, SKEL, 'u03l3') === 'open' && M.nextLesson(cc, SKEL)?.lesson.id === 'u01l1');
cc = done(LESSONS);
check('everything done: nextLesson null, currentUnit = last unit, 40 lessons', M.nextLesson(cc, SKEL) === null && M.currentUnit(cc, SKEL)?.id === 'u10' && LESSONS.length === 40);
check('unknown lesson id is locked', M.lessonState(M.emptyCourse(), SKEL, 'u99l9') === 'locked' && !M.lessonUnlocked(M.emptyCourse(), SKEL, 'nope'));
check('totalStars adds up', M.totalStars(done(['u01l1', 'u01l2'])) === 2);

section('progress: weekSummary (fake clock)');
const NOW = at(2026, 5, 20, 12);
const empty = M.weekSummary(M.emptyCourse(), [], [], NOW, SKEL);
check('empty store: all zeros', JSON.stringify(empty) === JSON.stringify({ lessons: 0, newWords: 0, speakingMinutes: 0, canDos: 0, canDoUnits: [] }), empty);
const wk = {
  ...M.emptyCourse(),
  done: {
    u01l1: { stars: 3, perfect: true, at: NOW - 6 * DAY, secs: 240 }, u01l2: { stars: 2, perfect: false, at: NOW - 2 * DAY, secs: 200 },
    u01l3: { stars: 1, perfect: false, at: NOW - 1 * DAY, secs: 130 }, u01l4: { stars: 1, perfect: false, at: NOW - 3600000, secs: 90 },
    u02l1: { stars: 2, perfect: false, at: NOW - 8 * DAY, secs: 300 },               // older than the week
  },
  talks: { u01: NOW - 1000 },
};
const vocab = [{ added: NOW - DAY }, { added: NOW - 3 * DAY }, { added: NOW - 9 * DAY }, { added: NOW + DAY }];
const sessions = [{ date: NOW - 2 * DAY, seconds: 300 }, { date: NOW - 10 * DAY, seconds: 900 }, { date: NOW - DAY, seconds: -50 }];
const ws = M.weekSummary(wk, vocab, sessions, NOW, SKEL);
check('weekSummary lessons = 4 (the 8-day-old one is out)', ws.lessons === 4, ws);
check('weekSummary newWords = 2 (not the old one, not a future one)', ws.newWords === 2, ws);
check('weekSummary speakingMinutes = floor((240+200+130+90 + 300)/60) = 16', ws.speakingMinutes === 16, ws);
check('weekSummary canDos = 1 (unit 1 finished this week)', ws.canDos === 1 && ws.canDoUnits.join() === 'u01', ws);
check('weekSummary a week later: all zeros', JSON.stringify(M.weekSummary(wk, vocab, sessions, NOW + 9 * DAY, SKEL)) === JSON.stringify(empty));
check('weekSummary without a skeleton: canDos 0', M.weekSummary(wk, vocab, sessions, NOW).canDos === 0);

section('progress: mergeCourse and mergeDocs');
const A = { v: 1, chosen: true, done: { u01l1: { stars: 3, perfect: true, at: 100, secs: 200 }, u01l2: { stars: 1, perfect: false, at: 500, secs: 99 } }, talks: { u01: 10 }, misses: [{ l: 'u01l2', i: 'chai', at: 50 }, { l: 'u01l1', i: 'hello', at: 20 }] };
const B = { v: 1, chosen: false, done: { u01l1: { stars: 1, perfect: false, at: 300, secs: 120 }, u01l2: { stars: 3, perfect: false, at: 200, secs: 180 }, u01l3: { stars: 2, perfect: false, at: 400, secs: 60 } }, talks: { u01: 30, u02: 5 }, misses: [{ l: 'u01l1', i: 'hello', at: 70 }, { l: 'u01l3', i: 'roti', at: 40 }] };
const m = M.mergeCourse(A, B);
check('merge: best stars per lesson', m.done.u01l1.stars === 3 && m.done.u01l2.stars === 3 && m.done.u01l3.stars === 2, m.done);
check('merge: newest at (and that run\'s secs), perfect if either', m.done.u01l1.at === 300 && m.done.u01l1.secs === 120 && m.done.u01l1.perfect === true && m.done.u01l2.at === 500 && m.done.u01l2.secs === 99, m.done);
check('merge: chosen if either, talks newest', m.chosen === true && m.talks.u01 === 30 && m.talks.u02 === 5, m);
check('merge: misses combined, deduped, newest first', JSON.stringify(m.misses) === JSON.stringify([{ l: 'u01l1', i: 'hello', at: 70 }, { l: 'u01l2', i: 'chai', at: 50 }, { l: 'u01l3', i: 'roti', at: 40 }]), m.misses);
check('merge is symmetric', JSON.stringify(M.mergeCourse(B, A)) === JSON.stringify(m));
const bigMiss = (pre, n, t0) => Array.from({ length: n }, (_, i) => ({ l: 'u01l1', i: `${pre}${i}`, at: t0 + i }));
const mm = M.mergeCourse({ misses: bigMiss('a', 40, 0) }, { misses: bigMiss('b', 40, 1000) });
check('merge: misses capped at 40 after the union (newest kept)', mm.misses.length === 40 && mm.misses.every((x) => x.i.startsWith('b')));
const local = { name: 'X', course: A };
check('mergeDocs: old server copy without course leaves the local course intact', JSON.stringify(M.mergeDocs(local, { name: 'X', vocab: [] }, { localAt: 0, remoteAt: 5 }).course) === JSON.stringify(M.cleanCourse(A)));
check('mergeDocs: local without course takes the server\'s', JSON.stringify(M.mergeDocs({ name: 'X' }, { course: B }).course) === JSON.stringify(M.cleanCourse(B)));
check('mergeDocs: neither has course -> no course key (old documents unchanged)', !('course' in M.mergeDocs({ name: 'X' }, { name: 'Y' })));
check('mergeDocs: both -> mergeCourse', JSON.stringify(M.mergeDocs({ course: A }, { course: B }).course) === JSON.stringify(m));
check('mergeDocs: a broken server course does not hurt the local one', JSON.stringify(M.mergeDocs({ course: A }, { course: 'junk' }).course) === JSON.stringify(M.cleanCourse(A)));

/** The largest course the cleaning lets through. */
const worst = () => ({
  v: 1, chosen: true,
  done: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`u${String(10 + Math.floor(i / 9)).padStart(2, '0')}l${i % 9 + 1}`, { stars: 3, perfect: true, at: 1_799_999_999_999, secs: 1800 }])),
  talks: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`u${String(10 + i).padStart(2, '0')}`, 1_799_999_999_999])),
  misses: Array.from({ length: 40 }, (_, i) => ({ l: 'u99l9', i: `${'a'.repeat(36)}-${String(i).padStart(3, '0')}`, at: 1_799_999_999_999 - i })),
});
const worstBytes = JSON.stringify(M.cleanCourse(worst())).length;
check(`worst-case course is small (${worstBytes} bytes < 12 KB, cap is 600 KB)`, worstBytes < 12_000 && Object.keys(M.cleanCourse(worst()).done).length === 60, worstBytes);

// ---------------------------------------------------------------- 3. the server
Date.now = realNow;
const DATA = mkdtempSync(join(tmpdir(), 'bolo-csync-data-'));
let srv = null;
async function startServer() {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, PORT: String(PORT), DATA_DIR: DATA, TTS_CACHE_DIR: join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: `csync-${crypto.randomBytes(12).toString('hex')}`,
    ADMIN_KEY: 'csync-qa-admin-key-0123456789', NODE_ENV: '', BOLO_TEST_LLM: 'stub', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '',
    FAST2SMS_API_KEY: '', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '', MOD_WEBHOOK_URL: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', DB_MODE: 'json', AGE_GATE: '0', VOICE_STREAMING: '0' } });
  const s = { child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not yet */ } if (s.exited) break; await sleep(150); }
  if (s.exited) throw new Error(`server did not start:\n${s.out.slice(-1500)}`);
  srv = s;
}
async function call(token, method, url, body, raw) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json };
}
async function signIn(mobile) {
  let s;
  for (let i = 0; i < 3; i++) { s = await call('', 'POST', '/api/auth/otp/send', { mobile }); if (s.status !== 429) break; await sleep(((s.json.retryIn || 30) + 1) * 1000); }
  if (!s.json.devCode) throw new Error(`no devCode (status ${s.status})`);
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}

try {
  section('server: PUT /api/me/data cleans course');
  await startServer();
  const tok = await signIn('9000088001');
  const tok2 = await signIn('9000088002');
  // raw JSON so "__proto__" really arrives as a key
  const hostileDoc = `{"name":"Asha","course":${JSON.stringify(hostile).replace('"extra":1', '"extra":1,"__proto__":{"admin":true}')}}`;
  let r = await call(tok, 'PUT', '/api/me/data', undefined, `{"baseRev":0,"data":${hostileDoc}}`);
  check('PUT with a hostile course -> 200', r.status === 200 && r.json.rev === 1, r);
  r = await call(tok, 'GET', '/api/me/data');
  const sc = r.json.data?.course;
  check('GET returns the course cleaned exactly like the app cleans it', JSON.stringify(sc) === JSON.stringify(M.cleanCourse(hostile)), { server: sc, app: M.cleanCourse(hostile) });
  check('no __proto__ / admin / extra keys stored', sc && !Object.hasOwn(sc, 'extra') && !Object.hasOwn(sc, '__proto__') && !Object.hasOwn(sc.done, '__proto__') && !Object.hasOwn(sc.talks, '__proto__') && sc.admin === undefined, sc);

  const huge = {
    chosen: true,
    done: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`u${String(i % 100).padStart(2, '0')}l${i % 10}`, { stars: 99, perfect: true, at: i, secs: 1e9 }]).concat(Array.from({ length: 2000 }, (_, i) => [`junk${i}`, { stars: 1 }]))),
    talks: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`u${String(i % 100).padStart(2, '0')}`, i])),
    misses: Array.from({ length: 20000 }, (_, i) => ({ l: 'u01l1', i: `w${i}`, at: i })),
  };
  r = await call(tok, 'PUT', '/api/me/data', { baseRev: 1, data: { course: huge } });
  check('PUT with huge course arrays -> 200 (cut, not refused)', r.status === 200 && r.json.rev === 2, r);
  r = await call(tok, 'GET', '/api/me/data');
  const hc = r.json.data?.course || {};
  const hb = JSON.stringify(hc).length;
  check(`huge course cut: done <= 60, talks <= 20, misses 40 newest, stars <= 3, secs <= 1800 (${hb} bytes)`,
    Object.keys(hc.done || {}).length <= 60 && Object.keys(hc.talks || {}).length <= 20 && hc.misses?.length === 40 && hc.misses[0].i === 'w399'
      && Object.values(hc.done).every((d) => d.stars === 3 && d.secs === 1800) && hb < 12_000, { done: Object.keys(hc.done || {}).length, talks: Object.keys(hc.talks || {}).length, misses: hc.misses?.slice(0, 2), hb });
  check('server and app cut a huge course the same way', JSON.stringify(hc) === JSON.stringify(M.cleanCourse(huge)));

  r = await call(tok, 'PUT', '/api/me/data', { baseRev: 2, data: { course: worst() } });
  r = await call(tok, 'GET', '/api/me/data');
  const wb = JSON.stringify(r.json.data?.course).length;
  check(`worst-case course round-trips and stays small (${wb} bytes, well under 600 KB)`, r.json.rev === 3 && wb < 12_000 && JSON.stringify(r.json.data.course) === JSON.stringify(M.cleanCourse(worst())), wb);

  let rev2 = 0;
  for (const [name, bad] of [['course array', [1, 2]], ['course string', 'x'], ['course null', null], ['course number', 5]]) {
    r = await call(tok2, 'PUT', '/api/me/data', { baseRev: rev2, data: { name: `B-${name}`, course: bad } });
    if (r.status === 200) rev2 = r.json.rev;
    const g = await call(tok2, 'GET', '/api/me/data');
    check(`${name}: dropped, the rest saved`, r.status === 200 && g.json.data?.name === `B-${name}` && !('course' in g.json.data), g.json.data);
  }
  r = await call(tok, 'PUT', '/api/me/data', { baseRev: 3, data: { name: 'NoCourse' } });
  r = await call(tok, 'GET', '/api/me/data');
  check('a document without course (old app) stays without course', r.json.rev === 4 && !('course' in r.json.data), r.json.data);

  section('server: two phones merge through the server');
  const tokP = await signIn('9000088003');
  // phone 1 saves first
  const phone1 = { name: 'Asha', course: A };
  r = await call(tokP, 'PUT', '/api/me/data', { baseRev: 0, data: phone1 });
  check('phone 1 saves rev 1', r.status === 200 && r.json.rev === 1);
  // phone 2 did not read yet and tries to save on rev 0: conflict, gets phone 1's copy, merges with the same code, saves again
  const phone2 = { name: 'Asha', course: B };
  r = await call(tokP, 'PUT', '/api/me/data', { baseRev: 0, data: phone2 });
  check('phone 2 gets 409 with phone 1\'s copy', r.status === 409 && !!r.json.data?.course, r.status);
  const merged = M.mergeDocs(phone2, r.json.data, { localAt: 2, remoteAt: r.json.updatedAt });
  r = await call(tokP, 'PUT', '/api/me/data', { baseRev: r.json.rev, data: merged });
  check('phone 2 saves the merge (rev 2)', r.status === 200 && r.json.rev === 2, r);
  r = await call(tokP, 'GET', '/api/me/data');
  const fin = r.json.data?.course;
  check('server copy: best stars, newest at, union of misses', JSON.stringify(fin) === JSON.stringify(m), { fin, m });
  // phone 1 pulls and merges: ends with the same
  const p1Final = M.mergeDocs(phone1, r.json.data, { localAt: 0, remoteAt: r.json.updatedAt });
  check('phone 1 after its next pull has the same course', JSON.stringify(p1Final.course) === JSON.stringify(m));
  // an old server (simulated: a copy without course) never wipes this phone's course
  const oldServerCopy = { ...r.json.data }; delete oldServerCopy.course;
  check('old server copy without course: the phone keeps its course through mergeDocs', JSON.stringify(M.mergeDocs({ name: 'Asha', course: m }, oldServerCopy, { localAt: 0, remoteAt: realNow() }).course) === JSON.stringify(m));
} catch (e) {
  failed++; fails.push('script error'); console.log(`FAIL  script error  -> ${e.stack || e}`);
} finally {
  if (srv && !srv.exited) { const gone = new Promise((r) => srv.child.once('exit', r)); srv.child.kill(); await Promise.race([gone, sleep(3000)]); }
  try { rmSync(DATA, { recursive: true, force: true }); } catch { /* still in use on Windows */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log('FAILED:\n - ' + fails.join('\n - '));
process.exit(failed ? 1 : 0);
