// One private document per account: the learner's lessons, vocabulary, memory, level check and settings, so a new
// phone or a reinstall does not lose them. The phone sends the whole document; the server keeps it under a revision
// number (a save must name the revision it was based on, so a stale phone can never overwrite newer data) and cleans
// every field itself: nothing the client sends is stored as it came.
import { limit, requireAuth } from './auth.js';
import { list, obj, text } from './safe.js';
import { jsonStore } from './store.js';
import { isMinor } from './age.js';
import { registerRepo, isDbUnavailable } from './db/index.js';
import { createUserdataRepo, EMPTY_DOC } from './db/repos/userdata.js';
import { setDocReader } from './applang.js';

export const MAX_BYTES = 600 * 1024;
const TRANSCRIPT_SESSIONS = 20;                              // only the newest sessions keep their conversation text
const SESSIONS_MAX = 60;

const db = jsonStore('userdata.json', {});                   // mobile -> { rev, updatedAt, data }
// FEAT-002: every read and write goes through the repository (server/db/repos/userdata.js). DB_MODE=json (the default)
// is exactly the old behaviour on userdata.json; dual and mysql modes add the MySQL table user_data.
const repo = registerRepo('userdata', createUserdataRepo(db));

// ---------------------------------------------------------------- cleaning
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const BIG = 1e15;
/** A finite number cut into lo..hi, or undefined when it is not a number. */
const num = (v, lo = -BIG, hi = BIG) => (isNum(v) ? clamp(v, lo, hi) : undefined);
const oneOf = (v, set) => (set.includes(v) ? v : undefined);
/** Sets out[k] only when the cleaned value is not undefined. */
const put = (out, k, v) => { if (v !== undefined) out[k] = v; return out; };
const strs = (v, max, len) => list(v).filter((s) => typeof s === 'string').slice(0, max).map((s) => s.slice(0, len));
/** A flat object whose string values are cut to `len` (other values dropped); null stays null; anything else is undefined. */
function flat(v, len = 300) {
  if (v === null) return null;
  if (v === undefined || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out = {};
  for (const [k, x] of Object.entries(v).slice(0, 20)) if (typeof x === 'string' && k.length <= 40 && k !== '__proto__') out[k] = x.slice(0, len);
  return out;
}

/** The reminder time: '' (no choice, the phone learns one) or 'HH:MM' with hours 00-23 and minutes 00/15/30/45; else undefined. */
const cleanRemindTime = (v) => {
  if (typeof v !== 'string') return undefined;
  const m = /^(\d{2}):(\d{2})$|^$/.exec(v);
  if (!m) return undefined;
  if (v === '') return '';
  return Number(m[1]) <= 23 && ['00', '15', '30', '45'].includes(m[2]) ? v : undefined;
};

const cleanSettings = (s) => {
  const o = obj(s); const out = {};
  put(out, 'correctionStyle', oneOf(o.correctionStyle, ['gentle', 'balanced', 'strict']));
  if (typeof o.correctionMode === 'string') out.correctionMode = text(o.correctionMode, 20);
  put(out, 'speed', num(o.speed, 0.5, 1.5));
  for (const k of ['subtitles', 'emotionAdaptive', 'smartReminders', 'streakReminder']) if (typeof o[k] === 'boolean') out[k] = o[k];
  put(out, 'remindTime', cleanRemindTime(o.remindTime));     // FEAT-005 v2: '' (learned time) or a real 'HH:MM'
  return out;                                                // no theme, no haptics: those belong to the phone
};

const cleanDna = (d) => {
  if (d === null) return null;
  if (d === undefined || typeof d !== 'object' || Array.isArray(d)) return undefined;
  const out = {};
  for (const k of ['level', 'rangeLow', 'rangeHigh']) if (typeof d[k] === 'string') out[k] = text(d[k], 4);
  put(out, 'confidence', num(d.confidence, 0, 1));
  const sk = obj(d.skills); const skills = {};
  for (const k of ['speaking', 'listening', 'grammar', 'vocabulary', 'pronunciation']) put(skills, k, num(sk[k], 0, 100));
  out.skills = skills;
  for (const [k, n] of [['strength', 200], ['focus', 200], ['milestone', 300]]) if (typeof d[k] === 'string') out[k] = text(d[k], n);
  put(out, 'weeks', num(d.weeks, 0, 104));
  return out;
};

const cleanVocab = (v) => list(v).slice(0, 300).flatMap((x) => {
  const o = obj(x);
  if (typeof o.id !== 'string' || !o.id || typeof o.word !== 'string' || !o.word) return [];
  return [{ id: text(o.id, 80), word: text(o.word, 80), meaning: text(o.meaning, 200), example: text(o.example, 300), lang: text(o.lang, 8),
    box: Math.floor(num(o.box, 0, 5) ?? 0), due: num(o.due, 0) ?? 0, added: num(o.added, 0) ?? 0, ...(cleanCard(o.srs) ? { srs: cleanCard(o.srs) } : {}) }];
});

const KINDS = ['chat', 'scenario', 'story', 'game', 'assessment'];
function cleanSession(x, keepTranscript) {
  const o = obj(x);
  if (typeof o.id !== 'string' || !o.id) return null;
  const s = { id: text(o.id, 80), date: num(o.date, 0) ?? 0, seconds: num(o.seconds, 0, 1e6) ?? 0, companionId: text(o.companionId, 40),
    topic: text(o.topic, 200), kind: oneOf(o.kind, KINDS) ?? 'chat', xp: num(o.xp, 0, 1e5) ?? 0 };
  put(s, 'credited', num(o.credited, 0, 1e5));
  if (typeof o.xpCapped === 'boolean') s.xpCapped = o.xpCapped;
  if (typeof o.measured === 'boolean') s.measured = o.measured;     // FEAT-022: pronunciation and heat were measured from the speech service
  if (typeof o.summary === 'string') s.summary = text(o.summary, 800);
  if (typeof o.scenario === 'string' && o.scenario) s.scenario = text(o.scenario, 40);      // which role-play (Recap shows its missions)
  if (Array.isArray(o.missions)) s.missions = o.missions.slice(0, 6).map((m) => m === true);
  put(s, 'wpm', num(o.wpm, 0, 1000));
  if (o.scores !== undefined) { const sc = obj(o.scores); const out = {}; for (const k of ['fluency', 'grammar', 'pronunciation']) put(out, k, num(sc[k])); s.scores = out; }
  if (o.words !== undefined) {
    s.words = list(o.words).slice(0, 20).flatMap((w) => {
      const p = obj(w); if (typeof p.word !== 'string' || !p.word) return [];
      const out = { word: text(p.word, 80), meaning: text(p.meaning, 200) };
      if (typeof p.example === 'string') out.example = text(p.example, 300);
      return [out];
    });
  }
  if (o.fixes !== undefined) s.fixes = list(o.fixes).slice(0, 20).map((f) => flat(f)).filter((f) => f);
  if (o.heat !== undefined) s.heat = list(o.heat).slice(0, 80).flatMap((h) => { const p = obj(h); return typeof p.w === 'string' && [0, 1, 2].includes(p.s) ? [{ w: text(p.w, 40), s: p.s }] : []; });
  s.transcript = keepTranscript ? list(o.transcript).slice(0, 40).flatMap((t) => {
    const p = obj(t); const role = oneOf(p.role, ['user', 'assistant']);
    if (!role) return [];
    const turn = { role, content: text(p.content, 1500) };
    if (p.correction !== undefined) { const c = flat(p.correction); if (c !== undefined) turn.correction = c; }
    return [turn];
  }) : [];
  return s;
}

// FEAT-022: one FSRS review card (src/lib/srs.ts cleanCard, same rules): { s, d, reps, lapses, last, due, state } or undefined.
export function cleanCard(v) {
  const o = obj(v);
  if (!isNum(o.s) || !isNum(o.due)) return undefined;
  return { s: clamp(o.s, 0, 36500), d: isNum(o.d) ? clamp(o.d, 0, 10) : 0, reps: isNum(o.reps) ? clamp(Math.floor(o.reps), 0, 100000) : 0,
    lapses: isNum(o.lapses) ? clamp(Math.floor(o.lapses), 0, 100000) : 0, last: isNum(o.last) ? Math.max(0, o.last) : 0,
    due: Math.max(0, o.due), state: o.state === 1 || o.state === 2 ? o.state : 0 };
}
// FEAT-022: a sentence Kai corrected, scheduled for "Fix my mistakes": { id, wrong, right, note, at, c }. Newest 60.
const FIXES_MAX = 60;
const cleanFixes = (v) => list(v).slice(0, 200).flatMap((x) => {
  const o = obj(x);
  if (typeof o.id !== 'string' || !o.id || typeof o.right !== 'string' || !o.right.trim()) return [];
  const f = { id: text(o.id, 80), wrong: text(o.wrong, 300), right: text(o.right, 300), note: text(o.note, 300), at: num(o.at, 0) ?? 0 };
  const c = cleanCard(o.c); if (c) f.c = c;
  return [f];
}).sort((a, b) => b.at - a.at).slice(0, FIXES_MAX);

// FEAT-021 course progress: the same rules as cleanCourse in src/lib/course/progress.ts. Worst case about 6 KB.
const LESSON_ID = /^u\d\dl\d$/, UNIT_ID = /^u\d\d$/, ITEM_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const COURSE_DONE_CAP = 60, COURSE_TALKS_CAP = 20, MISSES_CAP = 40, LESSON_SECS_MAX = 1800;
/** { v:1, chosen, done: {lessonId: {stars 0-3, perfect, at, secs 0-1800}}, talks: {unitId: at}, misses: [{l,i,at}] newest 40 } */
export function cleanCourse(c) {
  const o = obj(c);
  const out = { v: 1, chosen: o.chosen === true, done: {}, talks: {}, misses: [] };
  let n = 0;
  for (const [id, d] of Object.entries(obj(o.done))) {
    if (n >= COURSE_DONE_CAP) break;
    if (!LESSON_ID.test(id) || d === null || typeof d !== 'object' || Array.isArray(d)) continue;
    out.done[id] = { stars: isNum(d.stars) ? clamp(Math.floor(d.stars), 0, 3) : 0, perfect: d.perfect === true,
      at: num(d.at, 0) ?? 0, secs: isNum(d.secs) ? clamp(Math.round(d.secs), 0, LESSON_SECS_MAX) : 0 };
    n++;
  }
  n = 0;
  for (const [id, at] of Object.entries(obj(o.talks))) {
    if (n >= COURSE_TALKS_CAP) break;
    if (UNIT_ID.test(id) && isNum(at)) { out.talks[id] = num(at, 0); n++; }
  }
  const best = new Map();
  const touched = (m) => Math.max(m.at, m.c ? m.c.last : 0);
  for (const m of list(o.misses).slice(0, 400)) {
    const p = obj(m);
    if (typeof p.l !== 'string' || !LESSON_ID.test(p.l) || typeof p.i !== 'string' || p.i.length > 40 || !ITEM_ID.test(p.i) || !isNum(p.at)) continue;
    const k = `${p.l}|${p.i}`; const c = cleanCard(p.c);
    const x = { l: p.l, i: p.i, at: num(p.at, 0), ...(c ? { c } : {}) };
    if (!best.has(k) || touched(x) > touched(best.get(k))) best.set(k, x);
  }
  out.misses = [...best.values()].sort((a, b) => b.at - a.at).slice(0, MISSES_CAP);
  return out;
}

// B7 Learning Studio progress: the same rules as cleanStudio in src/lib/studio/book.ts. Worst case about 100 KB.
const STUDIO_LABS = ['grammar', 'reading', 'writing', 'dictionary', 'path'], STUDIO_ITEMS_CAP = 300;
/** { lab: { itemId (1-60 chars, no control chars): best score 0-100 } }, at most 300 newest items per lab */
export function cleanStudio(v) {
  const o = obj(v); const out = {};
  for (const lab of STUDIO_LABS) {
    const items = Object.entries(obj(o[lab])).filter(([k, n]) => k.length > 0 && k.length <= 60 && !/[\u0000-\u001f]/.test(k) && isNum(n)).slice(-STUDIO_ITEMS_CAP);
    if (items.length) out[lab] = Object.fromEntries(items.map(([k, n]) => [k, clamp(Math.round(n), 0, 100)]));
  }
  return out;
}

/** Everything the app may store, cut to type and size. Unknown keys are gone; a missing key stays missing. */
export function cleanUserData(d) {
  const o = obj(d); const out = { v: 1 };
  if (typeof o.onboarded === 'boolean') out.onboarded = o.onboarded;
  for (const [k, n] of [['name', 60], ['learnLang', 8], ['explainLang', 8], ['companionId', 40], ['tutorVoice', 60]]) if (typeof o[k] === 'string') out[k] = text(o[k], n);
  put(out, 'uiLang', oneOf(o.uiLang, ['en', 'hi']));               // the app screens' language (not the tutor's)
  if (o.goals !== undefined) out.goals = strs(o.goals, 12, 40);
  put(out, 'intensity', oneOf(o.intensity, [5, 10, 20]));
  put(out, 'dailyGoal', num(o.dailyGoal, 1, 180));
  put(out, 'storyProgress', num(o.storyProgress, 0, 50));
  if (o.mastered !== undefined) out.mastered = strs(o.mastered, 100, 60);
  if (o.memory !== undefined) out.memory = strs(o.memory, 50, 300);
  if (o.slots !== undefined) {
    out.slots = list(o.slots).slice(0, 3).flatMap((s) => { const p = obj(s); const id = oneOf(p.id, ['morning', 'lunch', 'night']); return id ? [{ id, on: p.on === true, time: text(p.time, 8) }] : []; });
  }
  if (o.settings !== undefined) out.settings = cleanSettings(o.settings);
  if (o.dna !== undefined) put(out, 'dna', cleanDna(o.dna));
  if (o.vocab !== undefined) out.vocab = cleanVocab(o.vocab);
  if (o.fixes !== undefined) out.fixes = cleanFixes(o.fixes);
  if (o.sessions !== undefined) {
    const raw = list(o.sessions).slice(0, SESSIONS_MAX);
    const newest = new Set(raw.map((s, i) => [i, num(obj(s).date, 0) ?? 0]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, TRANSCRIPT_SESSIONS).map((p) => p[0]));
    out.sessions = raw.flatMap((s, i) => { const c = cleanSession(s, newest.has(i)); return c ? [c] : []; });
  }
  if (o.course !== undefined && o.course !== null && typeof o.course === 'object' && !Array.isArray(o.course)) out.course = cleanCourse(o.course);
  if (o.studio !== undefined && o.studio !== null && typeof o.studio === 'object' && !Array.isArray(o.studio)) out.studio = cleanStudio(o.studio);
  return out;
}

// ---------------------------------------------------------------- account integration
/** Account deletion: the document is gone from memory at once, from the file and its .bak copy (and the MySQL table in dual / mysql mode) before the call ends. */
export async function eraseUserData(mobile) {
  await repo.erase(mobile);
}
/**
 * The saved document for the data export (null when there is none). json and dual mode: the value itself, as before.
 * mysql mode: a promise for it, so the caller must `await exportUserData(...)` (await works in every mode).
 */
export function exportUserData(mobile) {
  if (repo.peek) { const d = repo.peek(mobile); return d ? structuredClone(d) : null; }
  return repo.get(mobile).then((d) => (d ? structuredClone(d) : null));
}

setDocReader(async (mobile) => (await exportUserData(mobile))?.data ?? null);     // server-written screen text follows the saved app language (applang.js)

const dbDown = (res, e, what) => {
  console.error(`userdata: ${what}`, e?.code || e?.message);
  if (res.headersSent) return;
  if (e?.code !== 'SAVE_FAILED' && isDbUnavailable(e)) return res.status(503).json({ error: 'DB_DOWN' });
  res.status(500).json({ error: 'SERVER' });
};

// ---------------------------------------------------------------- routes
export function mountUserData(app) {
  const auth = requireAuth(true);

  app.get('/api/me/data', auth, limit('userdataread', 600, 3600000), async (req, res) => {
    let doc;
    try { doc = (await repo.get(req.user.mobile)) || EMPTY_DOC; } catch (e) { return dbDown(res, e, 'not read'); }
    const { rev, updatedAt, data } = doc;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ rev, updatedAt, data });
  });

  app.put('/api/me/data', auth, limit('userdatawrite', 120, 3600000), async (req, res) => {
    const mobile = req.user.mobile;
    const b = req.body;
    res.setHeader('Cache-Control', 'no-store');
    if (b === null || typeof b !== 'object' || Array.isArray(b) || !isNum(b.baseRev) || b.baseRev < 0 || b.data === null || typeof b.data !== 'object' || Array.isArray(b.data)) {
      return res.status(400).json({ error: 'BAD_REQUEST' });
    }
    const data = cleanUserData(b.data);
    if (isMinor(mobile)) delete data.memory;                     // FEAT-022 Part 4: nothing Kai learned about a 13-17 learner is kept
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) return res.status(413).json({ error: 'TOO_BIG' });
    // the revision check and the write are one step in the repository (JSON: no await in between; MySQL: UPDATE ... WHERE rev = ?)
    let r;
    try { r = await repo.update(mobile, b.baseRev, data, Date.now()); } catch (e) { return dbDown(res, e, 'not saved'); }
    if (!r.ok) { const cur = r.current; return res.status(409).json({ error: 'CONFLICT', rev: cur.rev, updatedAt: cur.updatedAt, data: cur.data }); }
    res.json({ rev: r.doc.rev, updatedAt: r.doc.updatedAt });
  });
}
