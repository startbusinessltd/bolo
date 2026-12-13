// Bolo events (FEAT-003): small, anonymous product events, kept in plain files, summed into daily totals for the admin "Product" page.
// The contract lives in docs/features/FEAT-003-PROGRESS.md and server/ANALYTICS.md. In short:
//   envelope  { id, name, at (server time, ms), day (India day), uidHash (keyed hash of the account, '' = nobody), session, app, platform, props }
//   raw       DATA_DIR/events/YYYY-MM-DD.jsonl, one JSON line per event, appended in the background, 90 days kept
//   totals    DATA_DIR/events-daily.json, counts per India day (no ids), kept 730 days; a closed day is never changed again
//   never     transcripts, audio, names, phone numbers, user names, free text, IP addresses (props are an allow-list, see SPEC)
//   consent   opt-IN (DPDP): nothing is recorded for an account until it has an 'analytics' yes in the consent log (server/consentlog.js:
//             sign-up tick-box, consent sheet, Privacy switch). POST /api/events/optout { optOut } (the Privacy switch) writes that yes/no;
//             a no (or no answer) gets nothing recorded and its raw events are deleted
//   minors    FEAT-007: index.js plugs in setEventGuard(fn); an account the guard names (a minor, or one waiting for a parent's consent) gets
//             nothing recorded, and forgetEvents(mobile) deletes its earlier raw events when it becomes a minor. Not plugged in = no change.
// Nothing here may break a request: every failure is swallowed and counted (eventStats()).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fingerprint, limit, requireAuth } from './auth.js';
import { ai } from './ai/index.js';
import { DATA } from './store.js';
import { usageHistory } from './usage.js';
import { consented, onConsentChange, recordConsents } from './consentlog.js';

const DAY = 86400000;
const IST = 5.5 * 3600000;
const istDay = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const num = (name, def, min, max) => { const v = Number(process.env[name]); return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : def; };

/** The kill switch: EVENTS_ENABLED=0 (or off / false) stops recording and makes POST /api/events answer { ok: true, dropped: true }. Read at call time. */
export const eventsEnabled = () => !['0', 'off', 'false', 'no'].includes(String(process.env.EVENTS_ENABLED ?? '1').trim().toLowerCase());
const RAW_DAYS = () => num('EVENTS_RETENTION_DAYS', 90, 7, 365);
const ROLLUP_DAYS = 730;
const MAX_BODY = 16 * 1024;           // bytes of one POST /api/events
const MAX_BATCH = 20;                 // events of one POST
const MAX_QUEUE = 5000;               // events waiting for the disk; more are dropped and counted
const CLIENT_DAY_CAP = 1500;          // events one account may add from the phone per India day
const DIR = path.join(DATA, 'events');
const DAILY = path.join(DATA, 'events-daily.json');

// ---------------------------------------------------------------- the contract: names and allowed props
export const STEPS = ['welcome', 'login', 'language', 'goal', 'mic', 'assessment', 'account', 'companion', 'rhythm', 'identity', 'home'];
const oneOf = (...a) => (v) => (typeof v === 'string' && a.includes(v) ? v : undefined);
const int = (lo, hi) => (v) => (Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);
const word = (re) => (v) => (typeof v === 'string' && re.test(v) ? v : undefined);
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const SIDE = oneOf('a', 'b');
const PROG = oneOf('p20', 'p30', 'p45');
const TIER = oneOf('support', 'core', 'stretch');
/** from: who may send it ('client' = the phone may send it, 'server' = only the server writes it). need: props without which the event is dropped. */
export const SPEC = {
  app_opened: { from: 'client', props: {} },
  signup: { from: 'server', props: {} },
  onboarding_step: { from: 'client', props: { step: oneOf(...STEPS) }, need: ['step'] },
  first_talk_started: { from: 'client', props: {} },
  talk_ended: { from: 'server', props: { seconds: int(0, 1800), kind: oneOf('tutor'), degraded: bool }, need: ['seconds'] },
  call_matched: { from: 'server', props: { side: SIDE } },
  call_started: { from: 'server', props: { side: SIDE } },
  call_ended: { from: 'server', props: { seconds: int(0, 7200), side: SIDE }, need: ['seconds'] },
  quiz_finished: { from: 'server', props: { id: word(/^[A-Za-z0-9_-]{1,40}$/), score: int(0, 100) } },
  reminder_enabled: { from: 'client', props: {} },
  account_deleted: { from: 'server', props: {} },
  consent_sms: { from: 'server', props: { ok: bool } },                         // FEAT-007: one parent consent code sent (anonymous, for the SMS cost)
  ai_call: { from: 'server', props: { task: word(/^[a-z_]{1,16}$/), provider: word(/^[a-z0-9_.-]{1,24}$/), model: word(/^[A-Za-z0-9_.:/-]{1,48}$/), latencyMs: int(0, 600000), ok: bool, degraded: bool, tokensIn: int(0, 1e7), tokensOut: int(0, 1e7) } },
  // FEAT-001: one spoken tutor turn, milliseconds per phase only (never text or audio). firstAudioMs = end of the learner's speech -> Kai's first sound.
  voice_turn: { from: 'client', props: { stream: bool, silenceMs: int(0, 60000), sttMs: int(0, 120000), replyMs: int(0, 120000), ttftMs: int(0, 120000), llmMs: int(0, 120000), ttsMs: int(0, 120000), firstAudioMs: int(0, 180000), provider: word(/^[a-z0-9_.-]{1,24}$/), model: word(/^[A-Za-z0-9_.:/-]{1,48}$/), degraded: bool, cut: bool, cutBy: oneOf('voice', 'tap') }, need: ['stream'] },
  // Adaptive Learning (contract 9.4): enums, small whole numbers and unit codes only; never free text or a mobile number
  program_recommended: { from: 'server', props: { program: PROG, rule: word(/^(R[0-9]{1,2}|P[1-7]|default)$/) }, need: ['program'] },
  program_enrolled: { from: 'server', props: { program: PROG, placement: bool }, need: ['program'] },
  program_day_started: { from: 'server', props: { program: PROG, day: int(1, 45), tier: TIER }, need: ['program', 'day'] },
  program_day_completed: { from: 'server', props: { program: PROG, day: int(1, 45), minutes: int(0, 240) }, need: ['program', 'day'] },
  program_milestone: { from: 'server', props: { program: PROG, key: word(/^[a-z0-9_]{1,24}$/), passed: bool, attempt: int(1, 20) }, need: ['program', 'key'] },
  program_catchup: { from: 'server', props: { option: word(/^[a-z0-9_]{1,24}$/) } },
  program_paused: { from: 'server', props: {} },
  program_resumed: { from: 'server', props: {} },
  program_switched: { from: 'server', props: { from: PROG, to: PROG } },
  program_report_viewed: { from: 'client', props: {} },
  assessment_scored: { from: 'server', props: { kind: word(/^[a-z_]{1,24}$/), partial: bool } },
  vision_opened: { from: 'client', props: { state: oneOf('pending', 'ready') } },
  vision_pending_shown: { from: 'client', props: {} },
  exchange_profile_on: { from: 'server', props: {} },
  exchange_invited: { from: 'server', props: {} },
  exchange_accepted: { from: 'server', props: {} },
  exchange_session_ended: { from: 'server', props: { minutes: int(0, 240) } },
  exchange_report_filed: { from: 'server', props: {} },
};
const PLATFORMS = ['web', 'android', 'ios'];
const cleanProps = (spec, props) => {
  const out = {};
  const src = props !== null && typeof props === 'object' && !Array.isArray(props) ? props : {};
  for (const k of Object.keys(spec.props)) { if (!Object.hasOwn(src, k)) continue; const v = spec.props[k](src[k]); if (v !== undefined) out[k] = v; }
  for (const k of spec.need || []) if (!Object.hasOwn(out, k)) return null;
  return out;
};

// ---------------------------------------------------------------- counters (counts only: what was swallowed)
const stats = { accepted: 0, written: 0, dropped: 0, duplicates: 0, queueFull: 0, writeErrors: 0, rollupErrors: 0, rejected: 0, optedOut: 0, minor: 0 };
/** Counts since the server started: for the admin page and the tests. Never any event content. */
export const eventStats = () => ({ ...stats, queued: queue.length, enabled: eventsEnabled() });

/** The keyed hash of an account for events: stable per account, not the number, not any id the app shows. 16 hex characters. */
export const uidHashOf = (mobile) => (typeof mobile === 'string' && mobile ? fingerprint(`events:${mobile}`).slice(0, 16) : '');

// ---------------------------------------------------------------- consent (N3): the accounts that switched "Help improve Bolo" off
// DATA_DIR/events-optout.json = { v: 1, hashes: [uidHash, ...] }. Keyed by the same hash as the events (never the number).
// An opted-out account: no event with its hash is written (phone or server), its raw events are deleted when it opts out,
// and its entry goes when the account is erased. Anonymous events (ai_call, account_deleted) carry no hash and are not affected.
const OPTOUT = path.join(DATA, 'events-optout.json');
let optOuts = null;                   // Set of hashes, loaded on first use
const loadOptOuts = () => {
  if (optOuts) return optOuts;
  optOuts = new Set();
  try { const j = JSON.parse(fs.readFileSync(OPTOUT, 'utf8')); for (const h of Array.isArray(j?.hashes) ? j.hashes : []) if (typeof h === 'string' && /^[0-9a-f]{16}$/.test(h)) optOuts.add(h); }
  catch (e) { if (e.code !== 'ENOENT') { stats.rollupErrors++; console.error('events opt-out list not read', e.code || e.message); } }
  return optOuts;
};
const saveOptOuts = () => {           // small file, written at once (tmp + rename) so the choice survives a restart before the answer goes out
  const tmp = `${OPTOUT}.tmp`;
  fs.mkdirSync(path.dirname(OPTOUT), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, hashes: [...loadOptOuts()].sort() }), { mode: 0o600 });
  fs.renameSync(tmp, OPTOUT);
};
/** True when this account (by mobile or by hash) switched product events off. */
export const isOptedOut = (who) => { const h = /^[0-9a-f]{16}$/.test(String(who)) ? String(who) : uidHashOf(who); return !!h && loadOptOuts().has(h); };

// ---------------------------------------------------------------- DPDP: opt-IN. Nothing is counted for an account until it said yes.
// The yes is the 'analytics' consent of consentlog.js (sign-up tick-box, the consent sheet, or the Privacy switch). No record = no.
// The opt-out list above stays as a second "no" (older phones that switched off before this change).
/** True when nothing may be recorded for this account: no analytics consent, or switched off. */
export const analyticsOff = (mobile) => !consented(mobile, 'analytics') || isOptedOut(mobile);
/** Puts the account on (or takes it off) the opt-out list; off also deletes its raw events. Returns how many raw events went. */
async function applyOptOut(mobile, optOut) {
  const hash = uidHashOf(mobile);
  if (!hash) return 0;
  const set = loadOptOuts();
  const had = set.has(hash);
  if (optOut) set.add(hash); else set.delete(hash);
  try { if (had !== optOut) saveOptOuts(); } catch (e) { if (had) set.add(hash); else set.delete(hash); throw e; }
  if (!optOut) return 0;
  try { return await dropRaw(hash); } catch (e) { stats.writeErrors++; console.error('events opt-out erase failed', e.code || e.message); return 0; }
}
// a change made through POST /api/consents (or the sign-in boxes): the list follows it
onConsentChange(async (mobile, purpose, granted) => { if (purpose === 'analytics') await applyOptOut(mobile, !granted); });

// ---------------------------------------------------------------- FEAT-007: accounts that get no events at all (minors)
// events.js does not import age.js (D10): index.js plugs the rule in with setEventGuard(mobile => true when nothing may be recorded).
let eventGuard = null;
/** Plugs in (or, with anything but a function, removes) the rule that says an account gets no events. */
export const setEventGuard = (fn) => { eventGuard = typeof fn === 'function' ? fn : null; };
/** true when the guard says this account gets nothing recorded. A guard that throws counts as yes (privacy first). */
const noEvents = (mobile) => { if (!eventGuard || !mobile) return false; try { return !!eventGuard(mobile); } catch { return true; } };

// ---------------------------------------------------------------- writing: a bounded queue, one background writer
let queue = [];                       // { day, line, hash }
let chain = Promise.resolve();        // every write and rewrite of raw files runs one after the other
let timer = null;
const seen = new Set();               // `${uidHash}|${step}`: an onboarding step is stored once per person (so each count is people, not visits)
const capCount = new Map(); let capDay = '';
const dirty = new Set();              // India days whose totals must be built again

const later = () => { if (!timer) { timer = setTimeout(() => { timer = null; void flushEvents(); }, 1000); timer.unref(); } };
/** Writes everything waiting. Never rejects. */
export function flushEvents() {
  if (!queue.length) return chain;
  const batch = queue; queue = [];
  chain = chain.then(async () => {
    const byDay = new Map();
    for (const e of batch) byDay.set(e.day, (byDay.get(e.day) || '') + e.line);
    for (const [day, text] of byDay) {
      try { await fs.promises.mkdir(DIR, { recursive: true }); await fs.promises.appendFile(path.join(DIR, `${day}.jsonl`), text, { mode: 0o600 }); stats.written += text.split('\n').length - 1; }
      catch (e) { stats.writeErrors++; stats.dropped += text.split('\n').length - 1; console.error('events write failed', e.code || e.message); }
    }
  }).catch(() => { stats.writeErrors++; });
  return chain;
}
// a clean stop (and process.exit) writes what is still waiting
process.on('exit', () => {
  if (!queue.length) return;
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const byDay = new Map();
    for (const e of queue) byDay.set(e.day, (byDay.get(e.day) || '') + e.line);
    for (const [day, text] of byDay) fs.appendFileSync(path.join(DIR, `${day}.jsonl`), text, { mode: 0o600 });
  } catch { /* nothing more can be done at exit */ }
});

/** Adds one valid event to the queue. Returns true when it was kept. */
function push(name, props, hash, meta) {
  if (queue.length >= MAX_QUEUE) { stats.queueFull++; stats.dropped++; return false; }
  const at = Date.now();
  const day = istDay(at);
  if (name === 'onboarding_step') {
    const k = `${hash}|${props.step}`;
    if (hash && seen.has(k)) { stats.duplicates++; return false; }
    if (hash) seen.add(k);
  }
  const env = { id: crypto.randomBytes(6).toString('hex'), name, at, day, uidHash: hash, session: meta.session, app: meta.app, platform: meta.platform, props };
  queue.push({ day, line: `${JSON.stringify(env)}\n`, hash });
  dirty.add(day); dirty.add(addDay(day, -1));
  stats.accepted++;
  if (queue.length >= 200) void flushEvents(); else later();
  return true;
}

/**
 * Server-side event (the authoritative ones). ctx = { mobile } (the person) or nothing (anonymous). Props are cleaned by the same
 * allow-list as the phone's. Never throws, never waits.
 */
export function track(name, props = {}, ctx = {}) {
  try {
    if (!eventsEnabled()) return false;
    const spec = Object.hasOwn(SPEC, name) ? SPEC[name] : null;
    const p = spec ? cleanProps(spec, props) : null;
    if (!p) { stats.rejected++; return false; }
    const hash = ctx?.mobile ? uidHashOf(ctx.mobile) : '';
    if (hash && analyticsOff(ctx.mobile)) { stats.optedOut++; return false; }              // no yes on record, or the person said no (Privacy, "Help improve Bolo")
    if (hash && noEvents(ctx.mobile)) { stats.minor++; return false; }                     // FEAT-007: a minor, or consent still pending
    return push(name, p, hash, { session: '', app: '', platform: 'server' });
  } catch (e) { stats.writeErrors++; return false; }
}

/** One AI call, no text: { task, provider, model, latencyMs, ok, degraded, tokensIn, tokensOut } (the AI layer sends inputTokens / outputTokens). Anonymous. */
export function recordAiCall(info) {
  try {
    const i = info && typeof info === 'object' ? info : {};
    const t = (v) => (Number.isFinite(v) ? Math.round(v) : undefined);
    track('ai_call', { task: i.task, provider: i.provider, model: i.model, latencyMs: t(i.latencyMs ?? i.ms), ok: i.ok, degraded: i.degraded,
      tokensIn: t(i.inputTokens ?? i.tokensIn ?? i.tokens?.in), tokensOut: t(i.outputTokens ?? i.tokensOut ?? i.tokens?.out) });
  } catch { /* never breaks an AI call */ }
}
// FEAT-019: the AI layer emits one 'call' event per finished call (names and numbers only); each becomes an anonymous ai_call event.
let aiHooked = false;
function hookAi() { if (aiHooked) return; aiHooked = true; try { ai.on('call', recordAiCall); } catch { /* the AI layer is optional here */ } }

// ---------------------------------------------------------------- the phone's batch: POST /api/events
export function mountEvents(app) {
  const auth = requireAuth(true);
  app.post('/api/events', auth, limit('events', 30, 60000), (req, res) => {
    if (!eventsEnabled()) return res.json({ ok: true, dropped: true });
    const len = Number(req.headers['content-length']);
    if ((Number.isFinite(len) && len > MAX_BODY) || Buffer.byteLength(JSON.stringify(req.body)) > MAX_BODY) return res.status(413).json({ error: 'TOO_LARGE' });
    const b = req.body;
    const list = Array.isArray(b.events) ? b.events.slice(0, MAX_BATCH) : [];
    const meta = {
      session: typeof b.session === 'string' && /^[A-Za-z0-9]{8,24}$/.test(b.session) ? b.session : '',
      app: typeof b.app === 'string' && /^[A-Za-z0-9._+-]{1,20}$/.test(b.app) ? b.app : '',
      platform: PLATFORMS.includes(b.platform) ? b.platform : 'web',
    };
    const hash = uidHashOf(req.user.mobile);
    if (analyticsOff(req.user.mobile)) { stats.optedOut += list.length; return res.json({ ok: true, dropped: true, optedOut: true }); }   // no consent (or an old app that did not stop): nothing is kept
    if (noEvents(req.user.mobile)) { stats.minor += list.length; return res.json({ ok: true, dropped: true }); }                   // FEAT-007: a minor: nothing is kept
    const today = istDay();
    if (capDay !== today) { capDay = today; capCount.clear(); }
    let accepted = 0;
    for (const raw of list) {
      const name = raw && typeof raw === 'object' ? raw.name : undefined;
      const spec = typeof name === 'string' && Object.hasOwn(SPEC, name) ? SPEC[name] : null;
      const props = spec && spec.from === 'client' ? cleanProps(spec, raw.props) : null;       // the phone may only send its own kinds
      if (!props) { stats.rejected++; continue; }
      const n = capCount.get(hash) || 0;
      if (n >= CLIENT_DAY_CAP) { stats.dropped++; continue; }
      if (push(name, props, hash, meta)) { accepted++; capCount.set(hash, n + 1); }
    }
    res.json({ ok: true, accepted, dropped: list.length - accepted, ignored: Array.isArray(b.events) ? Math.max(0, b.events.length - MAX_BATCH) : 0 });
  });

  // consent (N3): the Privacy switch "Help improve Bolo". GET = the saved choice; POST { optOut: true | false }.
  // Off = stop and forget: the account is added to the opt-out list, then every raw event with its hash is deleted. On = removed from the list.
  app.get('/api/events/optout', auth, limit('events-optout-read', 30, 60000), (req, res) => {
    res.json({ ok: true, optOut: analyticsOff(req.user.mobile) });
  });
  // The switch is also the consent: on = an 'analytics' yes is written to the consent log, off = a no (consentlog.js).
  app.post('/api/events/optout', auth, limit('events-optout', 10, 60000), async (req, res) => {
    const want = req.body?.optOut;
    if (typeof want !== 'boolean') return res.status(400).json({ error: 'BAD_REQUEST' });
    if (!uidHashOf(req.user.mobile)) return res.status(400).json({ error: 'BAD_REQUEST' });
    let removed = 0;
    try {
      await recordConsents(req.user.mobile, [{ purpose: 'analytics', granted: !want }], { source: 'settings', effects: false });
      removed = await applyOptOut(req.user.mobile, want);
    } catch (e) { console.error('events opt-out not saved', e.code || e.message); return res.status(500).json({ error: 'NOT_SAVED' }); }
    res.json({ ok: true, optOut: want, removed });
  });
}

// ---------------------------------------------------------------- reading raw files
const rawDays = async () => { try { return (await fs.promises.readdir(DIR)).map((f) => f.replace(/\.jsonl$/, '')).filter((d) => DAY_RE.test(d)).sort(); } catch { return []; } };
async function readDay(day) {
  let text = '';
  try { text = await fs.promises.readFile(path.join(DIR, `${day}.jsonl`), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const out = [];
  for (const l of text.split('\n')) { if (!l) continue; try { const e = JSON.parse(l); if (e && typeof e.name === 'string') out.push(e); } catch { /* a cut line is skipped */ } }
  return out;
}

// ---------------------------------------------------------------- the daily totals
let daily = { v: 1, days: {} };
let ready = null;
let saving = null; let lastSaved = '';
const isFinal = (day, now = Date.now()) => istDay(now) > addDay(day, 1);
const emptyRoll = () => ({ final: false, events: 0, byName: {}, people: 0, steps: {}, signups: 0, matured: 0, activated: 0, talks: 0, talkSeconds: 0, talkPeople: 0,
  callsMatched: 0, callsStarted: 0, callsEnded: 0, callsCompleted: 0, callSeconds: 0, quizzes: 0, quizPeople: 0, deleted: 0,
  ai: { calls: 0, ok: 0, degraded: 0, tokensIn: 0, tokensOut: 0, latencyMs: 0 } });
const COMPLETED_S = 30;               // a call that lasted at least this long counts as completed

/** The totals of one India day from its raw events (and the next day's, for the 24 hour activation window). Counts only. */
export function rollDay(day, evs, nextEvs, now = Date.now()) {
  const r = emptyRoll();
  r.final = isFinal(day, now);
  const people = new Set(); const talkers = new Set(); const quizzers = new Set();
  const talksBy = new Map();
  for (const e of [...evs, ...nextEvs]) if (e.name === 'talk_ended' && e.uidHash && e.props && e.props.seconds >= 60) { if (!talksBy.has(e.uidHash)) talksBy.set(e.uidHash, []); talksBy.get(e.uidHash).push(e.at); }
  for (const e of evs) {
    const p = e.props || {};
    r.events++; r.byName[e.name] = (r.byName[e.name] || 0) + 1;
    if (e.uidHash) people.add(e.uidHash);
    switch (e.name) {
      case 'onboarding_step': r.steps[p.step] = (r.steps[p.step] || 0) + 1; break;
      case 'signup':
        r.signups++;
        if (now >= e.at + DAY) { r.matured++; if ((talksBy.get(e.uidHash) || []).some((t) => t >= e.at && t <= e.at + DAY)) r.activated++; }
        break;
      case 'talk_ended': r.talks++; r.talkSeconds += p.seconds || 0; if (e.uidHash) talkers.add(e.uidHash); break;
      case 'call_matched': if (p.side !== 'b') r.callsMatched++; break;
      case 'call_started': if (p.side !== 'b') r.callsStarted++; break;
      case 'call_ended': r.callSeconds += p.seconds || 0; if (p.side !== 'b') { r.callsEnded++; if ((p.seconds || 0) >= COMPLETED_S) r.callsCompleted++; } break;
      case 'quiz_finished': r.quizzes++; if (e.uidHash) quizzers.add(e.uidHash); break;
      case 'account_deleted': r.deleted++; break;
      case 'ai_call': r.ai.calls++; if (p.ok === true) r.ai.ok++; if (p.degraded === true) r.ai.degraded++; r.ai.tokensIn += p.tokensIn || 0; r.ai.tokensOut += p.tokensOut || 0; r.ai.latencyMs += p.latencyMs || 0; break;
      default: break;
    }
  }
  r.people = people.size; r.talkPeople = talkers.size; r.quizPeople = quizzers.size;
  return r;
}

async function buildDay(day, now) {
  const evs = await readDay(day);
  const next = await readDay(addDay(day, 1));
  daily.days[day] = rollDay(day, evs, next, now);
}
function saveDaily() {
  if (saving) return saving;
  saving = new Promise((r) => setTimeout(r, 1500)).then(async () => {
    saving = null;
    const cut = istDay(Date.now() - ROLLUP_DAYS * DAY);
    for (const d of Object.keys(daily.days)) if (d < cut) delete daily.days[d];
    const body = JSON.stringify(daily.days);
    if (body === lastSaved) return;
    const tmp = `${DAILY}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify({ v: 1, updatedAt: new Date().toISOString(), days: daily.days }), { mode: 0o600 });
    await fs.promises.rename(tmp, DAILY);
    lastSaved = body;
  }).catch((e) => { saving = null; stats.rollupErrors++; console.error('events totals not saved', e.code || e.message); });
  return saving;
}
let refreshing = null;
/** Builds the totals that are missing or out of date: today and yesterday when something was added, and any day that has just closed. */
export function refreshTotals() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const now = Date.now();
    const days = await rawDays();
    const todo = new Set();
    for (const d of days) { const r = daily.days[d]; if (!r || !r.final) todo.add(d); }          // a closed day is built once and never changed again
    for (const [d, r] of Object.entries(daily.days)) if (!r.final) todo.add(d);
    for (const d of todo) { dirty.delete(d); try { await buildDay(d, now); } catch (e) { stats.rollupErrors++; } }
    dirty.clear();
    void saveDaily();
  })().catch(() => { stats.rollupErrors++; }).finally(() => { refreshing = null; });
  return refreshing;
}
/** Raw files older than the retention go; their totals are made first so nothing is lost. */
export async function pruneEvents(now = Date.now()) {
  const cut = istDay(now - RAW_DAYS() * DAY);
  for (const d of await rawDays()) {
    if (d >= cut) continue;
    try {
      if (!daily.days[d]?.final) await buildDay(d, now);
      await fs.promises.unlink(path.join(DIR, `${d}.jsonl`));
    } catch (e) { if (e.code !== 'ENOENT') stats.rollupErrors++; }
  }
  void saveDaily();
}

/**
 * Account deletion: every raw event of this account goes (by its hash), and so does its opt-out entry (the account no longer exists).
 * Totals are anonymous counts and stay. Returns how many events went.
 */
export async function eraseEvents(mobile) {
  const hash = uidHashOf(mobile);
  if (!hash) return 0;
  const set = loadOptOuts();
  if (set.has(hash)) { set.delete(hash); try { saveOptOuts(); } catch (e) { stats.writeErrors++; console.error('events opt-out not saved', e.code || e.message); } }
  return dropRaw(hash);
}

/** FEAT-007: an account that became a minor: every raw event of it goes (the opt-out list is not touched). Returns how many went. */
export const forgetEvents = (mobile) => dropRaw(uidHashOf(mobile));

/** Deletes every raw event (waiting or on disk) with this hash. Used by account deletion and by switching "Help improve Bolo" off. */
async function dropRaw(hash) {
  if (!hash) return 0;
  queue = queue.filter((e) => e.hash !== hash);
  for (const k of [...seen]) if (k.startsWith(`${hash}|`)) seen.delete(k);
  await flushEvents();
  let removed = 0;
  const job = chain.then(async () => {
    const needle = `"uidHash":"${hash}"`;
    for (const d of await rawDays()) {
      const f = path.join(DIR, `${d}.jsonl`);
      const text = await fs.promises.readFile(f, 'utf8');
      if (!text.includes(needle)) continue;
      const keep = []; for (const l of text.split('\n')) { if (!l) continue; if (l.includes(needle)) removed++; else keep.push(l); }
      const tmp = `${f}.tmp`;
      await fs.promises.writeFile(tmp, keep.length ? `${keep.join('\n')}\n` : '', { mode: 0o600 });
      await fs.promises.rename(tmp, f);
      dirty.add(d);
    }
  });
  chain = job.catch(() => { stats.writeErrors++; });
  await job;
  return removed;
}

// ---------------------------------------------------------------- start
/** Called once from index.js. Builds the "seen" list, then the totals and the pruning in the background. */
export function startEvents() {
  if (ready) return ready;
  try {                                                         // the people who already did an onboarding step (once per step is stored)
    for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) {
      if (!f.endsWith('.jsonl')) continue;
      const text = fs.readFileSync(path.join(DIR, f), 'utf8');
      if (!text.includes('"onboarding_step"')) continue;
      for (const l of text.split('\n')) if (l.includes('"onboarding_step"')) { try { const e = JSON.parse(l); if (e.uidHash && e.props?.step) seen.add(`${e.uidHash}|${e.props.step}`); } catch { /* skip */ } }
    }
  } catch (e) { stats.rollupErrors++; }
  try { const j = JSON.parse(fs.readFileSync(DAILY, 'utf8')); if (j && typeof j.days === 'object' && j.days) daily = { v: 1, days: j.days }; }
  catch (e) { if (e.code !== 'ENOENT') { stats.rollupErrors++; try { fs.renameSync(DAILY, `${DAILY}.corrupt-${Date.now()}`); } catch { /* ignore */ } } }
  hookAi();
  ready = (async () => { await pruneEvents(); await refreshTotals(); })().catch(() => { stats.rollupErrors++; });
  const tick = setInterval(() => { void pruneEvents().then(() => refreshTotals()); }, 3600000); tick.unref();
  return ready;
}

// ---------------------------------------------------------------- the Product page numbers
const pct1 = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
/**
 * GET /api/admin/product: per India day (oldest first) and in total, for the last `days` days. Counts only.
 * funnel = people who reached each onboarding step in the range; activation = of the accounts created in the range whose first 24 hours are over,
 * how many had a talk of 60 seconds or more in those 24 hours; minutes spoken = tutor talks + calls (both people count).
 */
export async function productSummary(days) {
  await (ready || startEvents());
  await flushEvents();
  await refreshTotals();
  const list = [];
  for (let i = days - 1; i >= 0; i--) list.push(istDay(Date.now() - i * DAY));
  const first = Object.keys(daily.days).sort()[0] || null;
  const usage = usageHistory(days);
  const rows = list.map((day, i) => {
    const r = daily.days[day] || emptyRoll();
    const u = usage.days[i] || {};
    return { day, tracked: !!first && day >= first, people: r.people, signups: r.signups, activated: r.activated, matured: r.matured,
      talks: r.talks, talkSeconds: r.talkSeconds, talkPeople: r.talkPeople, callsMatched: r.callsMatched, callsStarted: r.callsStarted, callsCompleted: r.callsCompleted, callsEnded: r.callsEnded,
      callSeconds: r.callSeconds, quizzes: r.quizzes, quizPeople: r.quizPeople, steps: r.steps, aiUses: u.total || 0, aiPeople: u.people || 0, aiCostInr: u.costInr ?? null, aiCostPerPersonInr: u.costPerPersonInr ?? null,
      aiCalls: r.ai.calls, events: r.events };
  });
  const sum = (f) => rows.reduce((a, r) => a + (f(r) || 0), 0);
  const stepTotals = STEPS.map((s) => ({ step: s, people: sum((r) => r.steps[s]) }));
  const top = stepTotals[0].people;
  const funnel = stepTotals.map((s, i) => ({ ...s, ofFirstPct: pct1(s.people, top), dropPct: i ? (stepTotals[i - 1].people > 0 ? Math.round((1 - s.people / stepTotals[i - 1].people) * 1000) / 10 : null) : null }));
  const t = {
    signups: sum((r) => r.signups), matured: sum((r) => r.matured), activated: sum((r) => r.activated),
    talks: sum((r) => r.talks), talkSeconds: sum((r) => r.talkSeconds), talkPersonDays: sum((r) => r.talkPeople),
    callsStarted: sum((r) => r.callsStarted), callsCompleted: sum((r) => r.callsCompleted), callsEnded: sum((r) => r.callsEnded), callSeconds: sum((r) => r.callSeconds),
    quizzes: sum((r) => r.quizzes), people: sum((r) => r.people), aiCalls: sum((r) => r.aiCalls),
  };
  t.activationPct = pct1(t.activated, t.matured);
  t.talksPerPerson = t.talkPersonDays ? Math.round((t.talks / t.talkPersonDays) * 100) / 100 : null;
  t.avgCallSeconds = t.callsEnded ? Math.round(t.callSeconds / t.callsEnded) : null;
  t.minutesSpoken = Math.round(((t.talkSeconds + t.callSeconds) / 60) * 10) / 10;
  const k = usage.pricesSet;
  const ai = { estimate: true, pricesSet: k, uses: usage.totals.total, personDays: usage.totals.personDays, costInr: k ? usage.totals.costInr : null,
    costPerPersonInr: k && usage.totals.personDays ? Math.round((usage.totals.costInr / usage.totals.personDays) * 100) / 100 : null };
  return { enabled: eventsEnabled(), days, from: list[0], to: list[list.length - 1], firstDay: first, activationHours: 24, activationSeconds: 60, completedCallSeconds: COMPLETED_S,
    rows, funnel, totals: t, ai, generatedAt: new Date().toISOString() };
}

/** For the tests and tools only: a fresh start of the in-memory state is not needed in production. */
export const _paths = { DIR, DAILY };
