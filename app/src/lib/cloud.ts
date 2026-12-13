// Cloud saving: keeps the learner's lessons, words, memory, level and settings on the server, so they come back on a new phone.
// Safety rules: nothing is ever uploaded before this phone has first read the server's copy (`ready`), and two copies are
// always merged, never overwritten. Every failure stays silent and keeps the local data.
import { ApiError, api } from './api';
import { cleanFixes, useStore } from './store';
import { cleanCourse, mergeCourse } from './course/progress';
import { cleanStudio, mergeStudio } from './studio/book';

export type Doc = Record<string, unknown>;
type Obj = Record<string, unknown>;

const MAX_SESSIONS = 60, MAX_VOCAB = 300, MAX_MEMORY = 50, KEEP_TRANSCRIPTS = 20, SAFE_BYTES = 520_000;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strs = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string' && x !== '');
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const real = (v: unknown) => v !== null && v !== undefined && v !== '';
const uniq = (l: string[]) => Array.from(new Set(l));

const SCALARS = ['name', 'learnLang', 'explainLang', 'uiLang', 'intensity', 'dailyGoal', 'companionId', 'tutorVoice'] as const;
const SETTING_KEYS = ['correctionStyle', 'correctionMode', 'speed', 'subtitles', 'emotionAdaptive', 'smartReminders', 'streakReminder', 'remindTime'] as const;

// ---------------------------------------------------------------- merge (pure)

/** The better of two copies of one session: the one with the transcript, then the one the server has credited. */
function betterSession(a: Obj, b: Obj): Obj {
  const ta = arr(a.transcript).length > 0, tb = arr(b.transcript).length > 0;
  let win = a, lose = b;
  if (ta !== tb) { if (tb) { win = b; lose = a; } }
  else if ((a.credited !== undefined) !== (b.credited !== undefined)) { if (b.credited !== undefined) { win = b; lose = a; } }
  return win.credited === undefined && lose.credited !== undefined ? { ...win, credited: lose.credited, ...(lose.xpCapped ? { xpCapped: true } : {}) } : win;
}
/** When a card or fix was last reviewed (FEAT-022 FSRS card), 0 = never / an old box card. */
const lastOf = (c: unknown) => (isObj(c) ? num(c.last) : 0);
function betterCard(a: Obj, b: Obj): Obj {
  // FEAT-022: the copy reviewed last wins (its FSRS card is the newest); old box cards as before
  if (lastOf(a.srs) !== lastOf(b.srs)) return lastOf(b.srs) > lastOf(a.srs) ? b : a;
  if (num(a.box) !== num(b.box)) return num(b.box) > num(a.box) ? b : a;
  return num(b.due) > num(a.due) ? b : a;
}
function unionById(first: unknown[], second: unknown[], pick: (a: Obj, b: Obj) => Obj): Obj[] {
  const map = new Map<string, Obj>();
  for (const x of [...first, ...second]) {
    if (!isObj(x) || typeof x.id !== 'string' || !x.id) continue;
    const have = map.get(x.id);
    map.set(x.id, have ? pick(have, x) : x);
  }
  return Array.from(map.values());
}

/**
 * Merge this phone's document with the server's. Lists are joined (nothing is lost), single values come from the copy that
 * changed last, and an empty value never replaces a real one. `localAt` = when this phone last changed something that was
 * not saved yet (0 = nothing), `remoteAt` = the server copy's `updatedAt`.
 */
export function mergeDocs(local: Doc, remote: Doc, opt: { localAt?: number; remoteAt?: number } = {}): Doc {
  const L: Obj = isObj(local) ? local : {}, R: Obj = isObj(remote) ? remote : {};
  const localWins = num(opt.localAt) > num(opt.remoteAt);
  const out: Doc = { v: 1 };
  const pick = (k: string): unknown => {
    const a = L[k], b = R[k];
    if (real(a) && real(b)) return localWins ? a : b;
    return real(a) ? a : real(b) ? b : undefined;
  };
  for (const k of SCALARS) { const v = pick(k); if (v !== undefined) out[k] = v; }
  const sp = Math.max(num(L.storyProgress), num(R.storyProgress)); if (L.storyProgress !== undefined || R.storyProgress !== undefined) out.storyProgress = sp;
  if (L.onboarded !== undefined || R.onboarded !== undefined) out.onboarded = L.onboarded === true || R.onboarded === true;
  const slots = pick('slots'); if (Array.isArray(slots)) out.slots = slots;
  const dna = pick('dna'); if (isObj(dna)) out.dna = dna;
  if (isObj(L.settings) || isObj(R.settings)) {
    const a = isObj(L.settings) ? L.settings : {}, b = isObj(R.settings) ? R.settings : {};
    const [lose, win] = localWins ? [b, a] : [a, b];
    const s: Obj = {};
    for (const k of [...Object.keys(lose), ...Object.keys(win)]) { const v = real(win[k]) ? win[k] : lose[k]; if (real(v)) s[k] = v; }
    out.settings = s;
  }
  out.goals = uniq([...strs(R.goals), ...strs(L.goals)]);
  out.mastered = uniq([...strs(R.mastered), ...strs(L.mastered)]);
  out.memory = uniq([...strs(R.memory), ...strs(L.memory)]).slice(0, MAX_MEMORY);
  out.sessions = unionById(arr(R.sessions), arr(L.sessions), betterSession).sort((a, b) => num(b.date) - num(a.date)).slice(0, MAX_SESSIONS);
  out.vocab = unionById(arr(R.vocab), arr(L.vocab), betterCard).sort((a, b) => num(b.added) - num(a.added)).slice(0, MAX_VOCAB);
  // FEAT-022: corrections to review; a fix removed on one phone (well learned) may come back from the other until both sync: harmless
  if (Array.isArray(L.fixes) || Array.isArray(R.fixes)) out.fixes = cleanFixes(unionById(arr(R.fixes), arr(L.fixes), (a, b) => (Math.max(num(b.at), lastOf(b.c)) > Math.max(num(a.at), lastOf(a.c)) ? b : a)));
  // FEAT-021: best stars, newest times, misses combined. A copy without `course` (an old server drops it) leaves the other intact.
  if (isObj(L.course) || isObj(R.course)) out.course = mergeCourse(L.course, R.course);
  // B7: Studio scores from both phones, the better one per item
  if (isObj(L.studio) || isObj(R.studio)) out.studio = mergeStudio(L.studio, R.studio);
  return out;
}

// ---------------------------------------------------------------- the document <-> the store

/** Only well-formed pieces of a document are used; anything else is dropped. */
function sanitize(d: unknown): Doc {
  const o: Obj = isObj(d) ? d : {};
  const out: Doc = {};
  if (typeof o.onboarded === 'boolean') out.onboarded = o.onboarded;
  for (const k of ['name', 'learnLang', 'explainLang', 'companionId', 'tutorVoice'] as const) if (typeof o[k] === 'string') out[k] = o[k];
  if (o.uiLang === 'en' || o.uiLang === 'hi') out.uiLang = o.uiLang;
  for (const k of ['intensity', 'dailyGoal', 'storyProgress'] as const) if (typeof o[k] === 'number' && Number.isFinite(o[k])) out[k] = o[k];
  if (Array.isArray(o.goals)) out.goals = strs(o.goals);
  if (Array.isArray(o.mastered)) out.mastered = strs(o.mastered);
  if (Array.isArray(o.memory)) out.memory = strs(o.memory).slice(0, MAX_MEMORY);
  if (Array.isArray(o.slots)) out.slots = o.slots.filter((s) => isObj(s) && typeof s.id === 'string' && typeof s.on === 'boolean' && typeof s.time === 'string');
  if (isObj(o.settings)) {
    const s: Obj = {};
    for (const k of SETTING_KEYS) if (o.settings[k] !== undefined && o.settings[k] !== null) s[k] = o.settings[k];
    out.settings = s;
  }
  if (isObj(o.dna) && typeof o.dna.level === 'string' && isObj(o.dna.skills)) out.dna = o.dna;
  if (Array.isArray(o.vocab)) out.vocab = o.vocab.filter((x) => isObj(x) && typeof x.id === 'string' && typeof x.word === 'string').slice(0, MAX_VOCAB);
  if (Array.isArray(o.sessions)) {
    out.sessions = o.sessions.filter((x) => isObj(x) && typeof x.id === 'string' && x.id).map((x) => ({ ...(x as Obj), transcript: arr((x as Obj).transcript) })).slice(0, MAX_SESSIONS);
  }
  if (isObj(o.course)) out.course = cleanCourse(o.course);
  if (isObj(o.studio)) out.studio = cleanStudio(o.studio);
  if (Array.isArray(o.fixes)) out.fixes = cleanFixes(o.fixes);
  return out;
}

/** Shape a document for sending: newest sessions first, transcripts only for the `keep` newest. */
function trimDoc(d: Doc, keep: number): Doc {
  const sessions = arr(d.sessions).filter(isObj).sort((a, b) => num(b.date) - num(a.date)).slice(0, MAX_SESSIONS).map((s, i) => (i < keep ? s : { ...s, transcript: [] }));
  const out: Doc = { ...d, v: 1, sessions, vocab: arr(d.vocab).slice(0, MAX_VOCAB), memory: arr(d.memory).slice(0, MAX_MEMORY) };
  return out;
}

/** The document for this phone's store (includes the FEAT-021 `course` progress; never includes theme, haptics, token, phone, identity, XP, streak, progress or the outbox). */
export function snapshotFromStore(keepTranscripts = KEEP_TRANSCRIPTS): Doc {
  const s = useStore.getState();
  const settings: Obj = {};
  for (const k of SETTING_KEYS) settings[k] = s.settings[k];
  return trimDoc({
    onboarded: s.onboarded, name: s.name, learnLang: s.learnLang, explainLang: s.explainLang, uiLang: s.uiLang || undefined, goals: s.goals, intensity: s.intensity, dailyGoal: s.dailyGoal,
    companionId: s.companionId, tutorVoice: s.tutorVoice, storyProgress: s.storyProgress, mastered: s.mastered, memory: s.memory, slots: s.slots, settings,
    dna: s.dna, vocab: s.vocab, sessions: s.sessions, course: s.course, studio: s.studio, fixes: s.fixes,
  }, keepTranscripts);
}

let applying = false;
/** True while a document is being written into the store (other store watchers must not treat that as new activity). */
export const isRestoring = () => applying;

/** Write a document into the store. Only the synced fields are touched. */
export function applyToStore(doc: Doc): void {
  const d = sanitize(doc);
  const st = useStore.getState();
  const p: Obj = {};
  for (const k of ['onboarded', 'name', 'learnLang', 'explainLang', 'uiLang', 'companionId', 'tutorVoice', 'intensity', 'dailyGoal', 'storyProgress', 'goals', 'mastered', 'memory', 'slots', 'dna', 'vocab', 'sessions', 'course', 'studio', 'fixes'] as const) {
    if (d[k] !== undefined) p[k] = d[k];
  }
  if (p.onboarded === false && st.onboarded) delete p.onboarded;        // a finished setup is never undone
  if (Array.isArray(p.memory) && st.forgotten.length) p.memory = (p.memory as string[]).filter((m) => !st.forgotten.includes(m));   // FEAT-022: a removed fact stays removed
  applying = true;
  try {
    if (Object.keys(p).length) st.set(p as Partial<ReturnType<typeof useStore.getState>>);
    if (isObj(d.settings) && Object.keys(d.settings).length) st.setSettings(d.settings as Partial<ReturnType<typeof useStore.getState>['settings']>);
  } finally { applying = false; }
}

const stable = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
};
/** True when the two documents say the same (after the same trimming). */
const sameDoc = (a: Doc, b: Doc) => stable(trimDoc(sanitize(a), KEEP_TRANSCRIPTS)) === stable(trimDoc(sanitize(b), KEEP_TRANSCRIPTS));

function worthSaving(): boolean {
  const s = useStore.getState();
  return s.sessions.length > 0 || s.vocab.length > 0 || s.fixes.length > 0 || s.memory.length > 0 || !!s.dna || s.onboarded || s.course.chosen || Object.keys(s.course.done).length > 0 || Object.keys(s.studio).length > 0;
}

// ---------------------------------------------------------------- per-account state

const KEY = 'bolo-cloud';
interface Saved { mobile: string; rev: number; dirtyAt: number; syncedAt: number; }
let cs: Saved | null = null;
const hashOf = (t: string) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
const fresh = (): Saved => ({ mobile: '', rev: 0, dirtyAt: 0, syncedAt: 0 });
function state(): Saved {
  const who = hashOf(useStore.getState().phone || '');
  if (!cs) {
    try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); cs = isObj(j) ? { mobile: typeof j.mobile === 'string' ? j.mobile : '', rev: num(j.rev), dirtyAt: num(j.dirtyAt), syncedAt: num(j.syncedAt) } : fresh(); } catch { cs = fresh(); }
  }
  if (cs.mobile && useStore.getState().phone && cs.mobile !== who) cs = fresh();     // saved state of another number
  return cs;
}
function save() {
  const c = state();
  if (useStore.getState().phone) c.mobile = hashOf(useStore.getState().phone);
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* storage unavailable */ }
}

let gen = 0;                          // bumped on every reset: results of an older account are dropped
let readyFor = '';                    // token for which the server's copy was read successfully
let pushTimer = 0, retryTimer = 0, pullTimer = 0;
let pushWait = 60000, pullWait = 60000;
let inflightPull: { token: string; p: Promise<void> } | null = null;
let inflightPush: Promise<void> | null = null;

const tok = () => useStore.getState().token;
const isReady = () => !!tok() && readyFor === tok();
const isDirty = () => state().dirtyAt > 0;

function markDirty() {
  if (!tok()) return;
  state().dirtyAt = Date.now(); save();
  schedulePush(6000);
}
function schedulePush(ms: number) {
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => void cloudPush(), ms);
}
function pushFailed() {
  window.clearTimeout(retryTimer);
  if (!isDirty() || !tok()) return;
  retryTimer = window.setTimeout(() => void cloudPush(), pushWait);
  pushWait = Math.min(600000, pushWait * 2);
}

/** Forget everything in memory (sign-out, another account). The `bolo-cloud` key itself is wiped by clearAccount. */
export function resetCloud() {
  gen++; cs = null; readyFor = ''; inflightPull = null; inflightPush = null;
  window.clearTimeout(pushTimer); window.clearTimeout(retryTimer); window.clearTimeout(pullTimer);
  pushWait = 60000; pullWait = 60000;
}

// ---------------------------------------------------------------- pull

/** Read the server's copy and merge it into this phone. Never throws. Sets `ready` only after a real answer. */
export function cloudPull(): Promise<void> {
  const token = tok();
  if (!token || readyFor === token) return Promise.resolve();
  if (inflightPull && inflightPull.token === token) return inflightPull.p;
  const g = gen;
  const stale = () => g !== gen || tok() !== token;
  const p = (async () => {
    try {
      const r = await api.getUserData();
      if (stale()) return;
      const c = state();
      const remote = r.data ? sanitize(r.data) : null;
      if (!remote || !Object.keys(remote).length) {
        if (worthSaving()) c.dirtyAt = c.dirtyAt || Date.now();           // first save from a phone that already has progress
      } else {
        applyMerge(mergeDocs(snapshotFromStore(), remote, { localAt: c.dirtyAt, remoteAt: r.updatedAt }), remote);
      }
      c.rev = r.rev; readyFor = token; pullWait = 60000; save();
      if (isDirty()) schedulePush(1500);
    } catch {
      if (stale()) return;
      window.clearTimeout(pullTimer);
      pullTimer = window.setTimeout(() => void cloudPull(), pullWait);
      pullWait = Math.min(600000, pullWait * 2);
    } finally { if (inflightPull && inflightPull.token === token) inflightPull = null; }
  })();
  inflightPull = { token, p };
  return p;
}

/** Write a merged document into the store; if it holds more than the server's copy, mark it to be uploaded. */
function applyMerge(merged: Doc, remote: Doc) {
  applyToStore(merged);
  const c = state();
  if (!sameDoc(snapshotFromStore(), remote)) c.dirtyAt = Date.now();
}

// ---------------------------------------------------------------- push

const bytes = (d: Doc) => { try { return JSON.stringify(d).length; } catch { return 0; } };
/** The document to send: transcripts are dropped from the oldest talks until it is small enough. */
function docToSend(keep: number): Doc {
  let k = keep, d = snapshotFromStore(k);
  while (bytes(d) > SAFE_BYTES && k > 0) { k = k > 1 ? Math.floor(k / 2) : 0; d = snapshotFromStore(k); }
  return d;
}

async function doPush(): Promise<void> {
  const token = tok();
  if (!token || !isReady() || !isDirty()) return;
  const g = gen;
  const stale = () => g !== gen || tok() !== token;
  let keep = KEEP_TRANSCRIPTS, shrunk = false;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const c = state(); const at = c.dirtyAt;
      if (at === 0) return;
      const doc = docToSend(keep);
      let r;
      try { r = await api.putUserData(c.rev, doc); }
      catch (e) {
        if (stale()) return;
        if (e instanceof ApiError && e.status === 413 && !shrunk) { shrunk = true; keep = Math.floor(keep / 4); continue; }
        pushFailed(); return;
      }
      if (stale()) return;
      const now = state();
      if ('conflict' in r) {
        const remote = sanitize(r.data);
        now.rev = r.rev;
        if (Object.keys(remote).length) {
          applyToStore(mergeDocs(snapshotFromStore(), remote, { localAt: now.dirtyAt, remoteAt: r.updatedAt }));
          if (sameDoc(snapshotFromStore(), remote)) { now.dirtyAt = 0; save(); pushWait = 60000; return; }       // the server already holds everything
        }
        save();
        continue;
      }
      now.rev = r.rev; now.syncedAt = Date.now();
      if (now.dirtyAt === at) now.dirtyAt = 0;
      save(); pushWait = 60000;
      if (isDirty()) schedulePush(6000);                           // changed again while saving
      return;
    }
    if (isDirty() && !stale()) pushFailed();                       // still not saved after the tries: later
  } catch { if (!stale()) pushFailed(); }
}

/** Upload now if something changed (only after the server's copy was read). Never throws. */
export function cloudPush(): Promise<void> {
  if (!tok() || !isReady() || !isDirty()) return Promise.resolve();
  if (!inflightPush) { const p: Promise<void> = doPush().catch(() => { /* silent */ }).finally(() => { if (inflightPush === p) inflightPush = null; }); inflightPush = p; }
  return inflightPush;
}

// ---------------------------------------------------------------- public helpers

const sleep = (ms: number) => new Promise<'timeout'>((res) => window.setTimeout(() => res('timeout'), ms));

/** Called right after sign-in: reads the saved copy, waiting at most `timeoutMs` (the read goes on in the background). Never throws. */
export async function restoreForLogin(timeoutMs = 4000): Promise<void> {
  try {
    startCloud();
    await Promise.race([cloudPull(), sleep(timeoutMs)]);
  } catch { /* silent */ }
}

/** True when everything on this phone is also saved on the account (or there is nothing worth saving). */
export function isCloudSaved(): boolean {
  if (!tok()) return true;
  return isReady() ? !isDirty() : !worthSaving();
}

/** Upload now if needed; resolves whether everything is saved (used before sign-out). */
export async function flushCloud(timeoutMs = 3000): Promise<boolean> {
  try {
    if (!tok()) return true;
    const work = (async () => {
      if (!isReady()) await cloudPull();
      if (isReady() && isDirty()) await cloudPush();
    })().catch(() => { /* silent */ });
    await Promise.race([work, sleep(timeoutMs)]);
    return isCloudSaved();
  } catch { return false; }
}

// ---------------------------------------------------------------- triggers

let started = false;
/** Install the store watcher and the phone events once. */
export function startCloud() {
  if (started || typeof window === 'undefined') return;
  started = true;
  useStore.subscribe((now, before) => {
    if (applying || !now.token) return;
    const a = now, b = before;
    const changed = a.onboarded !== b.onboarded || a.name !== b.name || a.learnLang !== b.learnLang || a.explainLang !== b.explainLang || a.uiLang !== b.uiLang || a.goals !== b.goals
      || a.intensity !== b.intensity || a.dailyGoal !== b.dailyGoal || a.companionId !== b.companionId || a.tutorVoice !== b.tutorVoice || a.storyProgress !== b.storyProgress
      || a.mastered !== b.mastered || a.memory !== b.memory || a.slots !== b.slots || a.dna !== b.dna || a.vocab !== b.vocab || a.sessions !== b.sessions || a.course !== b.course || a.studio !== b.studio
      || SETTING_KEYS.some((k) => a.settings[k] !== b.settings[k]);
    if (changed) markDirty();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void cloudPush(); });
  window.addEventListener('online', () => { if (!tok()) return; if (!isReady()) void cloudPull(); else void cloudPush(); });
}
