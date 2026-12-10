// Progress and rewards for Bolo: XP, streak, medals, badges, leaderboard, weekly challenges and the 7-day plan.
// The server decides every number; the client only reports what happened (with an idempotency id).
// Quiz and game results earn only with a server-issued ticket; call XP comes from the server's own call log.
import crypto from 'node:crypto';
import { limit, requireAuth } from './auth.js';
import { avatarOf, callFor, peekProfile } from './community.js';
import { jsonStore } from './store.js';
import { daily } from './usage.js';
import { track } from './events.js';
import { isMinor } from './age.js';

const DAY = 86400000;
const IST = 5.5 * 3600000;                                   // days are Indian calendar days (Asia/Kolkata, no DST)
const DAILY_CAP = 600;
const KINDS = ['session', 'quiz', 'game', 'call', 'vocab'];
const SKILLS = ['vocabulary', 'grammar', 'pronunciation', 'listening', 'speaking', 'conversation'];
const MULT = { easy: 4, medium: 6, hard: 9 };
const MEDALS = ['bronze', 'silver', 'gold', 'platinum'];
const PLAN_KINDS = ['talk', 'vocab', 'quiz', 'scenario', 'assessment'];
const QUIZ_MAX = 30;                                         // questions one result may report
const MEDALS_A_DAY = 12;
const TICKETS_OPEN = 5;                                      // open game tickets per account; the oldest is dropped
const SESSION_MIN_S = 30;                                    // a tutor session shorter than this is not a session: no XP, no stats
const CALL_MIN_S = 60;                                       // a call this long earns XP and counts toward the confidence badge
const TICKET_MAX_MS = 2 * 3600000;
const TICKET_MIN_MS = (() => { const v = Number(process.env.QUIZ_MIN_MS_PER_Q || NaN); return Number.isFinite(v) && v >= 0 ? v : 2000; })();   // per question
const EARNED_DAYS = 30;                                      // how long an id that earned something is remembered
const EARNED_MAX = 5000;
const FREEZE_EVERY = 7;                                      // a streak freeze is earned for every 7 days of streak
const FREEZE_MAX = 2;                                        // at most 2 held

const db = jsonStore('progress.json', {});                   // mobile -> record

export const dayOf = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
// FEAT-032 (server/growth/friends.js): who wants to hear that an account earned XP today, and its XP per India day (last 20 days).
const creditHooks = [];
export const onXpCredited = (fn) => { creditHooks.push(fn); };
/** { 'YYYY-MM-DD': xp } for the days the record still holds; {} for an account without a record (none is created). */
export function dailyXpOf(mobile) {
  const r = Object.hasOwn(db.data, mobile) ? db.data[mobile] : null;
  const out = {};
  if (r?.daily) for (const [d, v] of Object.entries(r.daily)) out[d] = v?.xp || 0;
  return out;
}
const dayAdd = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekStart = (d) => dayAdd(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));       // Monday
const int = (v, lo, hi) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };
export const levelFromXp = (xp) => ({ level: Math.floor(xp / 500) + 1, into: xp % 500, need: 500 });

function rec(mobile) {
  const r = (db.data[mobile] ||= { xp: 0, streak: 0, lastDay: '', daily: {}, badges: [], medals: { bronze: 0, silver: 0, gold: 0, platinum: 0 },
    stats: { speakSeconds: 0, sessions: 0, words: 0, quizzes: 0, quizCorrect: 0, quizTotal: 0, calls: 0, callSeconds: 0, bySkill: {} },
    ids: [], imported: false, pron80: 0, gram80: 0, plan: null, plans: 0, createdAt: Date.now() });
  r.earned ||= []; r.tickets ||= [];                         // records written before tickets existed
  r.playedUntil ||= 0;
  r.freezes ??= 0; r.frozenDays ||= [];                      // streak freezes (FEAT-005 v2), records written before them start with none
  // calls of 60 s or more (the confidence badge). Older records only have the totals: the most such calls they can hold.
  r.longCalls ??= Math.min(r.stats.calls || 0, Math.floor((r.stats.callSeconds || 0) / CALL_MIN_S));
  return r;
}
const dayRec = (r, d) => (r.daily[d] ||= { xp: 0, speak: 0, medals: 0, words: 0, calls: 0, vocab: 0 });

export function medalFor(correct, total, difficulty) {
  if (!(total >= 5)) return null;
  const pct = correct / total;
  if (pct >= 1 && difficulty === 'hard') return 'platinum';
  return pct >= 0.9 ? 'gold' : pct >= 0.75 ? 'silver' : pct >= 0.6 ? 'bronze' : null;
}

/** A game starts: the ticket its result must carry to earn anything. */
export function startGame(mobile, gameId, difficulty, now = Date.now()) {
  const r = rec(mobile);
  const id = crypto.randomBytes(12).toString('base64url');
  r.tickets = [...r.tickets.filter((t) => now - t.at <= TICKET_MAX_MS).slice(-(TICKETS_OPEN - 1)), { id, gameId, difficulty, at: now }];
  db.save();
  return id;
}
/**
 * The open ticket this result belongs to (removed: one result per ticket), or null when it earns nothing.
 * The time floor is per account, not per ticket: playing `total` questions takes `total x TICKET_MIN_MS`, and that
 * time cannot be the same time another paid result of the account was played in. `playedUntil` is where the
 * account's paid play time ends so far; a game counts from its ticket or from there, whichever is later. So tickets
 * opened side by side pay one after the other, at the pace of one person playing, however many are open.
 */
function takeTicket(r, ev, total, now) {
  const i = typeof ev.ticket === 'string' ? r.tickets.findIndex((t) => t.id === ev.ticket) : -1;
  const t = r.tickets[i];
  if (!t || t.gameId !== ev.gameId || now - t.at > TICKET_MAX_MS) return null;
  const from = Math.max(t.at, Math.min(r.playedUntil, now));
  if (now - from < total * TICKET_MIN_MS) return null;
  r.playedUntil = from + total * TICKET_MIN_MS;
  r.tickets.splice(i, 1);
  return t;
}

/**
 * XP an event is worth before the daily cap, plus the stat changes. Mutates the record; returns { raw, medal, reason }.
 * `call` is the server's own log entry ({ seconds }) for a call event.
 */
function apply(r, ev, today, now, call) {
  const d = dayRec(r, today);
  const s = r.stats;
  let raw = 0; let medal = null; let reason; let medalDue = null;
  const capped = [];                                                     // which daily limits held something back: 'medals' | 'calls' | 'words' ('xp' is added by the caller)
  if (ev.kind === 'session') {
    const sec = int(ev.seconds, 0, 1800);                                // at most 30 minutes count per event
    if (sec >= SESSION_MIN_S) { raw = Math.floor(sec / 60 * 5) + 10; s.sessions++; s.speakSeconds += sec; d.speak += sec; }
  } else if (ev.kind === 'quiz' || ev.kind === 'game') {
    const total = int(ev.total, 0, QUIZ_MAX);
    const correct = int(ev.correct, 0, total);
    const ticket = takeTicket(r, ev, total, now);
    s.quizzes++; s.quizCorrect += correct; s.quizTotal += total;                 // stats are kept either way
    if (SKILLS.includes(ev.skill) && total > 0) {
      const k = (s.bySkill[ev.skill] ||= { correct: 0, total: 0 });
      k.correct += correct; k.total += total;
    }
    if (!ticket) reason = 'NO_TICKET';                                           // no XP, medal, badge or weekly credit
    else {
      raw = correct * MULT[ticket.difficulty];                                   // the difficulty the game was started with
      if (total >= 5 && correct / total >= 0.8) { if (ev.skill === 'pronunciation') r.pron80++; if (ev.skill === 'grammar') r.gram80++; }
      const won = medalFor(correct, total, ticket.difficulty);
      medal = d.medals < MEDALS_A_DAY ? won : null;
      if (won && !medal) { capped.push('medals'); medalDue = won; }
      if (medal) { r.medals[medal]++; d.medals++; }
    }
  } else if (ev.kind === 'call') {
    const sec = int(call.seconds, 0, 1800);                                      // measured by the signaling server
    if (sec > 0) { s.calls++; s.callSeconds += sec; d.speak += sec; }
    if (sec >= CALL_MIN_S) r.longCalls++;                                        // only these count toward the confidence badge
    if (sec >= CALL_MIN_S && d.calls < 5) { d.calls++; raw = Math.floor(Math.min(sec, 1200) / 60 * 3); }       // 5 rewarded calls a day
    else if (sec >= CALL_MIN_S) capped.push('calls');
  } else if (ev.kind === 'vocab') {
    const words = int(ev.words, 0, 50);
    const paid = Math.min(words, 20 - d.vocab);                          // 20 rewarded words a day
    d.vocab += paid; raw = paid * 2;
    if (paid < words) capped.push('words');
    s.words += words; d.words += words;
  }
  return { raw, medal, reason, capped, medalDue };
}

function badgesFor(r) {
  const s = r.stats;
  const earned = {
    vocabulary: s.words >= 50,
    speaking: s.speakSeconds + s.callSeconds >= 3600,
    confidence: r.streak >= 7 || r.longCalls >= 10,
    pronunciation: r.pron80 >= 5,
    grammar: r.gram80 >= 10,
    conversation: s.sessions >= 20,
  };
  const fresh = Object.keys(earned).filter((id) => earned[id] && !r.badges.some((b) => b.id === id));
  for (const id of fresh) r.badges.push({ id, at: Date.now() });
  return fresh;
}

function weekly(r, today) {
  const sum = { speak: 0, medals: 0, words: 0 };
  for (let d = weekStart(today); d <= today; d = dayAdd(d, 1)) { const x = r.daily[d]; if (x) { sum.speak += x.speak || 0; sum.medals += x.medals || 0; sum.words += x.words || 0; } }
  const row = (id, title, goal, done) => ({ id, title, goal, done: Math.min(goal, done) });
  return [row('speak30', 'Speak 30 minutes', 30, Math.floor(sum.speak / 60)), row('medals3', 'Win 3 medals', 3, sum.medals), row('words20', 'Learn 20 words', 20, sum.words)];
}

const last7 = (r, today) => { let n = 0; for (let i = 0; i < 7; i++) n += r.daily[dayAdd(today, -i)]?.xp || 0; return n; };

/**
 * Streak freeze (FEAT-005 v2): when the streak would break because of missed days, and the learner holds at least as many
 * freezes as days missed, the freezes are used (one per missed day) and the streak is kept: the last day moves to
 * yesterday, so the next practice counts as the next day. Frozen days do not add to the streak. With more missed days than
 * freezes the streak breaks as before and the freezes are kept. Returns true when it changed the record.
 */
export function settleFreeze(r, today) {
  if (!r.lastDay || !(r.streak > 0) || !(r.freezes > 0)) return false;
  const yesterday = dayAdd(today, -1);
  if (r.lastDay >= yesterday) return false;
  const missed = Math.round((Date.parse(`${yesterday}T00:00:00Z`) - Date.parse(`${r.lastDay}T00:00:00Z`)) / DAY);
  if (!(missed >= 1) || missed > r.freezes) return false;
  const days = Array.from({ length: missed }, (_, i) => dayAdd(r.lastDay, i + 1));
  r.freezes -= missed;
  r.frozenDays = [...(r.frozenDays || []), ...days].slice(-10);
  r.lastDay = yesterday;
  return true;
}

export function progressOf(mobile, now = Date.now()) {
  const r = rec(mobile);
  const today = dayOf(now);
  if (settleFreeze(r, today)) db.save();
  const week = [];
  for (let i = 6; i >= 0; i--) week.push(r.daily[dayAdd(today, -i)]?.xp || 0);
  return { xp: r.xp, ...levelFromXp(r.xp), streak: r.lastDay === today || r.lastDay === dayAdd(today, -1) ? r.streak : 0, todayXp: r.daily[today]?.xp || 0,
    badges: r.badges, medals: { ...r.medals }, stats: { ...r.stats, bySkill: { ...r.stats.bySkill } }, week, weekly: weekly(r, today),
    freezes: r.freezes, freezeSaved: r.frozenDays.length ? r.frozenDays[r.frozenDays.length - 1] : '' };
}

/** `lookup(callId, mobile)` answers { id, seconds } for a finished call the account took part in, else null. */
export function recordEvent(mobile, ev, now = Date.now(), lookup = callFor) {
  const r = rec(mobile);
  const nothing = (reason) => ({ gained: 0, ...(reason ? { reason } : {}), progress: progressOf(mobile, now), newBadges: [], medal: null });
  let call = null; let key = ev.id;
  if (ev.kind === 'call') {
    call = lookup(typeof ev.callId === 'string' ? ev.callId : ev.id.startsWith('c-') ? ev.id.slice(2) : '', mobile);
    if (!call) return nothing('NO_CALL');
    key = `c-${call.id}`;                                    // one credit per call, whatever id the client sends
  }
  const seen = (id) => r.ids.includes(id) || r.earned.some((e) => e[0] === id);
  if (seen(key) || seen(ev.id)) return nothing();
  const today = dayOf(now);
  const { raw, medal, reason, capped, medalDue } = apply(r, ev, today, now, call);
  if (ev.kind === 'session' && int(ev.seconds, 0, 1800) >= SESSION_MIN_S) track('talk_ended', { seconds: int(ev.seconds, 0, 1800), kind: 'tutor' }, { mobile });    // the server's own count of a credited talk
  else if ((ev.kind === 'quiz' || ev.kind === 'game') && ev.total > 0) track('quiz_finished', { id: ev.gameId, score: Math.round((ev.correct / ev.total) * 100) }, { mobile });
  if (raw > 0 || medal || call) {                            // an id that was credited is remembered for 30 days
    const old = dayAdd(today, -EARNED_DAYS);
    r.earned = [...r.earned.filter((e) => e[1] >= old), [key, today]].slice(-EARNED_MAX);
  } else { r.ids.push(key); if (r.ids.length > 200) r.ids.splice(0, r.ids.length - 200); }
  const d = dayRec(r, today);
  const gained = Math.max(0, Math.min(raw, DAILY_CAP - d.xp));
  d.xp += gained; r.xp += gained;
  if (gained < raw) capped.unshift('xp');                    // the daily XP limit took some or all of it
  if (raw > 0 && r.lastDay !== today) {
    settleFreeze(r, today);                                  // a missed day covered by a freeze keeps the streak
    const before = r.streak;
    r.streak = r.lastDay === dayAdd(today, -1) ? r.streak + 1 : 1; r.lastDay = today;
    if (r.streak > before && r.streak % FREEZE_EVERY === 0) r.freezes = Math.min(FREEZE_MAX, (r.freezes || 0) + 1);
  }
  const cutoff = dayAdd(today, -20);
  for (const k of Object.keys(r.daily)) if (k < cutoff) delete r.daily[k];
  const newBadges = badgesFor(r);
  db.save();
  if (gained > 0) for (const fn of creditHooks) { try { fn(mobile, today); } catch (e) { console.error('progress: a credit listener failed', e.message); } }
  // `capped` says why a reward was reduced or withheld (absent when nothing was): `due` = the XP the result was worth
  // before the daily limit, `medalDue` = the medal the daily medal limit held back
  const why = capped.length ? { capped, ...(capped.includes('xp') ? { due: raw } : {}), ...(medalDue ? { medalDue } : {}) } : {};
  return { gained, ...(reason ? { reason } : {}), ...why, progress: progressOf(mobile, now), newBadges, medal };
}

// ---------------------------------------------------------------- 7-day plan
const SCENARIO = { student: ['group-discussion', 'Group discussion practice'], jobseeker: ['hr-round', 'HR round: tell me about yourself'], professional: ['team-standup', 'Team stand-up meeting'], daily: ['shopping-trip', 'Shopping at a store'], career: ['job-interview', 'Job interview practice'], travel: ['airport-check-in', 'At the airport'], exams: ['speaking-test', 'IELTS speaking warm-up'], relationships: ['meeting-new-people', 'Meeting new people'], culture: ['festival-chat', 'Talking about festivals'] };
const FOCUS_WORDS = { vocabulary: 'vocabulary', grammar: 'grammar', pronunciation: 'pronunciation', listening: 'listening', speaking: 'speaking', conversation: 'conversation' };

/** The skill with the lowest accuracy so far (needs at least 3 answers), or null. */
export function weakestSkill(bySkill = {}) {
  let worst = null;
  for (const [k, v] of Object.entries(bySkill)) {
    if (!SKILLS.includes(k) || !(v?.total >= 3)) continue;
    const acc = v.correct / v.total;
    if (!worst || acc < worst.acc) worst = { skill: k, acc };
  }
  return worst ? worst.skill : null;
}

const text = (v, n) => (typeof v === 'string' ? v.replace(/[<>{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n) : '');
function planInput(mobile, profile) {
  const c = peekProfile(mobile);
  const p = profile && typeof profile === 'object' ? profile : {};
  const list = (v) => (Array.isArray(v) ? v.map((x) => text(x, 32)).filter(Boolean).slice(0, 8) : []);
  const interests = list(p.interests); const goals = list(p.goals);
  return { level: text(p.level, 4) || c?.level || 'B1', learnLang: text(p.learnLang, 3) || c?.learnLang || 'en', goals, interests: interests.length ? interests : (c?.interests || []).slice(0, 8) };
}

export function fallbackPlan(input, skill) {
  const focus = skill ? FOCUS_WORDS[skill] : input.goals[0] ? `${input.goals[0]} speaking` : 'speaking confidence';
  const quizSkill = skill || 'grammar';
  const second = quizSkill === 'listening' ? 'vocabulary' : 'listening';
  const interest = input.interests[0] || 'your day';
  // goals are the client's words: only an own key of SCENARIO counts ("constructor" or "toString" is not a scenario)
  const [sref, stitle] = SCENARIO[input.goals.find((g) => Object.hasOwn(SCENARIO, g))] || ['ordering-food', 'Ordering food'];
  const day = (n, title, kind, ref, minutes) => ({ day: n, title, kind, ref, minutes, done: false });
  return { focus, days: [
    day(1, 'Introduce yourself', 'talk', 'introduce-yourself', 8),
    day(2, `Words for ${interest}`, 'vocab', interest, 6),
    day(3, `Quick ${quizSkill} quiz`, 'quiz', quizSkill, 6),
    day(4, stitle, 'scenario', sref, 10),
    day(5, `Talk about ${interest}`, 'talk', interest, 10),
    day(6, `${second[0].toUpperCase()}${second.slice(1)} challenge`, 'quiz', second, 8),
    day(7, 'Weekly speaking assessment', 'assessment', 'weekly', 10),
  ] };
}

/** Accept an LLM plan only when it is complete and well-formed; otherwise null (the template is used). */
export function cleanPlan(j) {
  if (!j || typeof j !== 'object' || !Array.isArray(j.days) || j.days.length < 7) return null;
  const days = [];
  for (let i = 0; i < 7; i++) {
    const x = j.days[i] || {};
    const title = text(x.title, 60); const ref = text(x.ref, 60);
    if (!title || !PLAN_KINDS.includes(x.kind)) return null;
    days.push({ day: i + 1, title, kind: x.kind, ref: ref || title.toLowerCase(), minutes: int(x.minutes, 3, 30), done: false });
  }
  days[0] = { ...days[0], kind: 'talk' };
  days[6] = { day: 7, title: 'Weekly speaking assessment', kind: 'assessment', ref: 'weekly', minutes: int(days[6].minutes, 5, 30), done: false };
  for (const d of days) if (d.kind === 'quiz' && !SKILLS.includes(d.ref)) d.ref = 'grammar';
  return { focus: text(j.focus, 60), days };
}

async function buildPlan(mobile, profile, { llm, parseJson } = {}) {
  const r = rec(mobile);
  const input = planInput(mobile, profile);
  const skill = weakestSkill(r.stats.bySkill);
  let made = null;
  if (llm && parseJson) {
    try {
      const sys = `You plan one week of spoken-language practice for a learner in the voice app "Bolo". Level CEFR ${input.level}, learning language code "${input.learnLang}". Goals: ${input.goals.join(', ') || 'confidence'}. Interests: ${input.interests.join(', ') || 'everyday life'}. ${skill ? `Their weakest skill is ${skill}; make it the focus.` : ''}
Day 1 is "Introduce yourself" (kind talk). Day 7 is "Weekly speaking assessment" (kind assessment). Days 2-6 mix kinds and use the learner's interests. Titles are at most 5 words, in English.
kind is one of talk, vocab, quiz, scenario, assessment. ref: for talk and vocab the topic in a few words; for quiz one of ${SKILLS.join(', ')}; for scenario a short slug like job-interview; for assessment "weekly". minutes 5-15.
Return ONLY JSON: {"focus": "max 4 words", "days": [7 of {"title": string, "kind": string, "ref": string, "minutes": number}]}`;
      const out = await Promise.race([llm([{ role: 'system', content: sys }, { role: 'user', content: 'Make my plan for this week.' }], { temperature: 0.6, maxTokens: 700 }), new Promise((_, no) => setTimeout(() => no(new Error('plan timeout')), 15000).unref())]);
      made = cleanPlan(parseJson(out));
    } catch { /* no provider or a bad answer: the template below */ }
  }
  const base = fallbackPlan(input, skill);
  r.plans = (r.plans || 0) + 1;
  r.plan = { week: r.plans, createdAt: Date.now(), focus: (skill ? base.focus : made?.focus) || base.focus, days: (made || base).days };
  db.save();
  return r.plan;
}

// ---------------------------------------------------------------- account deletion / export
/** Deletes the account's progress (XP, streak, badges, medals, plan, tickets). Memory now; the promise resolves when it is on disk. */
export async function eraseProgress(mobile) {
  delete db.data[mobile];
  db.scrubBak((v) => { delete v[mobile]; });
  await db.flush();
}
/** The account's own progress record for the export (open game tickets are server-internal and left out). null when it never had one. */
export function exportProgress(mobile) {
  const r = Object.hasOwn(db.data, mobile) ? db.data[mobile] : null;
  if (!r) return null;
  const { tickets, ...rest } = r;
  return rest;
}

// ---------------------------------------------------------------- routes
export function mountProgress(app, deps = {}) {
  const auth = requireAuth(true);
  const bad = (res) => res.status(400).json({ error: 'BAD_REQUEST' });
  const building = new Map();           // mobile -> Promise<Plan>, so two quick calls never make two plans
  const plan = (mobile, profile) => {
    if (!building.has(mobile)) building.set(mobile, buildPlan(mobile, profile, deps).finally(() => building.delete(mobile)));
    return building.get(mobile);
  };

  // numbers must be real JSON numbers: no strings, arrays, null, NaN or negatives
  const amount = (v) => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
  const count = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

  app.get('/api/progress', auth, limit('pget', 120), (req, res) => res.json(progressOf(req.user.mobile)));

  // Every route that changes progress answers only after the change is on disk (db.flush()): what the app was told
  // it earned is not lost when the process dies right after the answer.
  app.post('/api/progress/start', auth, limit('pstart', 30), async (req, res) => {
    const { gameId, difficulty } = req.body;
    if (typeof gameId !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(gameId) || typeof difficulty !== 'string' || !Object.hasOwn(MULT, difficulty)) return bad(res);
    const ticket = startGame(req.user.mobile, gameId, difficulty);
    await db.flush();
    res.json({ ticket });
  });

  app.post('/api/progress/event', auth, limit('pevent', 120), async (req, res) => {
    const ev = req.body;
    if (typeof ev.id !== 'string' || !ev.id || ev.id.length > 80 || !KINDS.includes(ev.kind)) return bad(res);
    if (!amount(ev.seconds) || !amount(ev.words)) return bad(res);
    if (ev.kind === 'quiz' || ev.kind === 'game') {
      if (!count(ev.total, QUIZ_MAX) || !count(ev.correct, ev.total)) return bad(res);
      if (ev.difficulty !== undefined && (typeof ev.difficulty !== 'string' || !Object.hasOwn(MULT, ev.difficulty))) return bad(res);
    }
    const out = recordEvent(req.user.mobile, ev);
    await db.flush();
    res.json(out);
  });

  app.post('/api/progress/import', auth, limit('pimport', 10), async (req, res) => {
    if (!amount(req.body.xp) || !amount(req.body.streak)) return bad(res);
    const r = rec(req.user.mobile);
    if (!r.imported) {
      const today = dayOf();
      r.imported = true;
      r.xp += int(req.body.xp, 0, 5000);                                 // old on-device XP: not today's XP, not on the weekly board
      const streak = int(req.body.streak, 0, 30);
      if (streak > r.streak) { r.streak = streak; if (r.lastDay !== today) r.lastDay = dayAdd(today, -1); }     // lapses unless they practise today
      badgesFor(r);
      await db.flush();
    }
    res.json(progressOf(req.user.mobile));
  });

  app.get('/api/leaderboard', auth, limit('board', 60), (req, res) => {
    const range = req.query.range === 'all' ? 'all' : 'week';
    const today = dayOf();
    rec(req.user.mobile);                                    // the asker always has a record, so `me` does not depend on what was called first
    const rows = [];
    for (const [mobile, r] of Object.entries(db.data)) {
      const p = peekProfile(mobile);
      // a username under review gives the real name away: it is not shown to anyone until a new one is saved
      if (!p || !p.username || p.usernameReview || !p.privacy?.onLeaderboard) continue;
      if (isMinor(mobile)) continue;                         // FEAT-007: a minor is never on the leaderboard, whatever the profile says
      rows.push({ mobile, uid: p.uid, username: p.username, avatar: avatarOf(p), xp: range === 'all' ? r.xp : last7(r, today), level: levelFromXp(r.xp).level });
    }
    rows.sort((a, b) => b.xp - a.xp || (a.username < b.username ? -1 : 1));
    let me = null; let rank = 0;
    // equal XP shares a rank (1, 2, 2, 4); the mobile is dropped here
    const out = rows.map(({ mobile, ...row }, i) => { if (i === 0 || row.xp !== rows[i - 1].xp) rank = i + 1; const ranked = { rank, ...row }; if (mobile === req.user.mobile) me = ranked; return ranked; });
    res.json({ top: out.filter((x) => x.xp > 0).slice(0, 50), me });
  });

  // Reading a saved plan costs nothing; making a new one is an AI call and is charged like every other AI route (daily('other')).
  const chargeIfMaking = (req, res, next) => (rec(req.user.mobile).plan ? next() : chargeOther(req, res, next));
  const chargeOther = daily('other');
  app.get('/api/plan', auth, limit('plan', 30), chargeIfMaking, async (req, res) => {
    const r = rec(req.user.mobile);
    res.json({ plan: r.plan || await plan(req.user.mobile, null) });
  });
  app.post('/api/plan/refresh', auth, limit('planmake', 6), daily('other'), async (req, res) => res.json({ plan: await plan(req.user.mobile, req.body.profile) }));
  app.post('/api/plan/done', auth, limit('plan', 30), async (req, res) => {
    const day = req.body.day;
    if (!Number.isInteger(day) || day < 1 || day > 7) return bad(res);
    const r = rec(req.user.mobile);
    const p = r.plan || await plan(req.user.mobile, null);
    const d = Array.isArray(p?.days) ? p.days[day - 1] : null;
    if (!d) return bad(res);                                             // a stored plan with fewer days (never written by this server)
    d.done = true;
    await db.flush();
    res.json({ plan: p });
  });
}
