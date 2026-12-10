// FEAT-022 Part 4: what Kai remembers about each learner, kept on the server per account (before: on the phone only,
// 30 facts, the newest 8 sent with every talk).
//
//   - Up to MAX_FACTS facts per account: { id, text, topic, at, uses }. A new fact that is nearly the same as one we have
//     replaces it (no duplicates). Above SUMMARY_AT facts, the oldest little-used ones are summarised into a few short
//     facts by the model (task "plan"); when the model is off or answers badly they are simply dropped (oldest first).
//   - Each talk gets only the facts relevant to its topic: up to PICK facts by shared words with the topic and the last
//     things the learner said, then the newest.
//   - 13-17 accounts (server/age.js isMinor): nothing is kept, nothing is sent, anything kept before is deleted.
//   - Never kept: something that looks like a phone number, an email address or a long number.
//   - The learner can see the list (GET /api/memory) and forget one fact or all of them. A forgotten fact is remembered
//     only as a short keyed fingerprint, so an older phone cannot bring it back.
//   - Account deletion erases it (server/erase.js), the data export includes it (server/account.js).
//   - DPDP opt-IN: nothing is kept or used until the account has a 'memory' yes in the consent log (server/consentlog.js: the sign-up
//     tick-box, the consent sheet or the Privacy switch). No answer = off. Withdrawing deletes every fact (like the switch off).
//   - Switch: MEMORY_SERVER=0 turns it off (the talk then uses the phone's list, as before). Default on.
//
// Store "memory": memory.json, or the MySQL table learner_memory (DB_MODE / DB_STORES, migration 004).
import crypto from 'node:crypto';
import { jsonStore } from './store.js';
import { registerRepo, isDbUnavailable } from './db/index.js';
import { createMemoryRepo } from './db/repos/memory.js';
import { isMinor } from './age.js';
import { limit } from './auth.js';
import { consented, onConsentChange, recordConsents } from './consentlog.js';

export const MAX_FACTS = 60;
export const SUMMARY_AT = 40;
export const PICK = 8;
const FORGOTTEN_MAX = 200;
const LEN = 200;

const db = jsonStore('memory.json', {});                       // mobile -> { updatedAt, facts, forgotten? }
const repo = registerRepo('memory', createMemoryRepo(db));

export const memoryOn = () => !['0', 'false', 'off', 'no'].includes(String(process.env.MEMORY_SERVER ?? '').trim().toLowerCase());

// ---------------------------------------------------------------- pure helpers (exported for qa/v8-memory.mjs)
const STOP = new Set('the a an and or but if then so to of in on at for with from by is are was were be been am i im you your yours my me we our they them their he she his her it its this that these those do does did have has had not no yes very really just also too like want wants wanted would could should will can about into over after before when what where who how why which there here all some any more most much many one two get got make made go going went say said tell told know think thing things lot learner learners user'.split(' '));
const norm = (s) => String(s || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
export const tokens = (s) => new Set(norm(s).split(' ').filter((w) => w.length >= 3 && !STOP.has(w)));
const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const w of a) if (b.has(w)) n++; return n / (a.size + b.size - n); };

/** True for text that must never be kept: a phone number, an email, a long number (Aadhaar, card, PIN code + house no.). */
export function personalDetail(s) {
  const t = String(s || '');
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return true;
  if (/(?:\d[\s-]?){7,}/.test(t)) return true;
  if (/\b(?:aadhaar|aadhar|pan card|passport|password|otp|pin code|pincode|bank account|upi)\b/i.test(t)) return true;
  return false;
}

/** One fact text, cleaned: one line, at most LEN characters; '' when empty or personal. */
export function cleanText(v) {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, LEN) : '';
  return t && !personalDetail(t) ? t : '';
}

const fingerprint = (t) => crypto.createHash('sha256').update(`bolo-memory:${norm(t)}`).digest('hex').slice(0, 16);
const newId = () => crypto.randomBytes(6).toString('base64url');
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** A stored document read back: every fact checked (old or hand-edited data cannot break a talk). */
export function cleanDoc(d) {
  const o = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  const seen = new Set();
  const facts = (Array.isArray(o.facts) ? o.facts : []).flatMap((f) => {
    if (!f || typeof f !== 'object') return [];
    const text = cleanText(f.text);
    const id = typeof f.id === 'string' && /^[\w-]{1,24}$/.test(f.id) ? f.id : '';
    if (!text || !id || seen.has(id)) return [];
    seen.add(id);
    return [{ id, text, topic: typeof f.topic === 'string' ? f.topic.slice(0, 60) : '', at: num(f.at), uses: Math.max(0, Math.floor(num(f.uses))) }];
  }).slice(0, MAX_FACTS);
  const forgotten = (Array.isArray(o.forgotten) ? o.forgotten : []).filter((x) => typeof x === 'string' && /^[0-9a-f]{16}$/.test(x)).slice(-FORGOTTEN_MAX);
  return { updatedAt: num(o.updatedAt), facts, forgotten, migrated: o.migrated === true, off: o.off === true };
}

/**
 * The facts after adding `texts` (newest last). A text nearly the same as a kept fact (shared words ≥ 80%) replaces it.
 * Forgotten texts are skipped. Returns { facts, changed }. Never more than MAX_FACTS (the oldest little-used go first).
 */
export function addFacts(doc, texts, { topic = '', now = Date.now() } = {}) {
  const facts = doc.facts.map((f) => ({ ...f }));
  const gone = new Set(doc.forgotten || []);
  let changed = false;
  for (const raw of texts) {
    const text = cleanText(raw);
    if (!text || gone.has(fingerprint(text))) continue;
    const tk = tokens(text);
    const i = facts.findIndex((f) => norm(f.text) === norm(text) || jaccard(tokens(f.text), tk) >= 0.8);
    if (i >= 0) {
      if (facts[i].text === text) continue;                    // already known word for word: nothing to save
      facts[i] = { ...facts[i], text, at: now, topic: topic || facts[i].topic };
    } else facts.push({ id: newId(), text, topic: String(topic || '').slice(0, 60), at: now, uses: 0 });
    changed = true;
  }
  return { facts: trimFacts(facts, MAX_FACTS), changed };
}

/** Keeps at most `max` facts: drops the ones used least, then the oldest. Order of the rest is kept. */
export function trimFacts(facts, max) {
  if (facts.length <= max) return facts;
  const drop = new Set([...facts].sort((a, b) => a.uses - b.uses || a.at - b.at).slice(0, facts.length - max).map((f) => f.id));
  return facts.filter((f) => !drop.has(f.id));
}

/** Up to `n` facts for a talk: most shared words with the topic first, then the newest. */
export function pickFacts(facts, topic, n = PICK) {
  const tk = tokens(topic);
  return facts.map((f) => {
    const ft = tokens(`${f.text} ${f.topic}`);
    let hit = 0; for (const w of ft) if (tk.has(w)) hit++;
    return { f, hit };
  }).sort((a, b) => b.hit - a.hit || b.f.at - a.f.at).slice(0, n).map((x) => x.f);
}

/** The prompt that asks the model to fold old facts into a few short ones. */
export function summaryPrompt(texts) {
  return [
    { role: 'system', content: 'You keep short notes about a language learner for their speaking tutor. Merge the notes below into at most 6 short facts in English (each under 120 characters), keeping what helps future conversations: their goals, work or studies, interests, people and places they talk about in general terms, what they find hard. Drop anything personal like phone numbers, addresses, exact birthdays, health or money details. Return ONLY JSON: {"facts": [string]}' },
    { role: 'user', content: texts.map((t) => `- ${t}`).join('\n') },
  ];
}
/** The model's answer to summaryPrompt, checked: 1..6 clean strings, else null (then the old facts are just dropped). */
export function parseSummary(raw, parseJson) {
  const j = parseJson(raw);
  if (!j || typeof j !== 'object' || !Array.isArray(j.facts)) return null;
  const out = j.facts.map(cleanText).filter(Boolean).slice(0, 6);
  return out.length ? out : null;
}

// ---------------------------------------------------------------- the store, one change at a time per account
const chains = new Map();
/** Runs fn(doc) -> newDoc | null for one account after any earlier change for it has finished. */
function change(mobile, fn) {
  const prev = chains.get(mobile) || Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    const doc = cleanDoc(await repo.get(mobile));
    const next = await fn(doc);
    if (next) await repo.put(mobile, { updatedAt: Date.now(), facts: next.facts, forgotten: next.forgotten ?? doc.forgotten, migrated: next.migrated ?? doc.migrated, off: next.off ?? doc.off });
    return next || doc;
  });
  const tail = run.finally(() => { if (chains.get(mobile) === tail) chains.delete(mobile); });
  chains.set(mobile, tail);
  return run;
}

let llmFn = null; let parseFn = null;
const summarising = new Set();

/** Folds the oldest facts into a few when there are more than SUMMARY_AT. Background; never throws. */
async function summarise(mobile) {
  if (summarising.has(mobile)) return;
  summarising.add(mobile);
  try {
    const doc = cleanDoc(await repo.get(mobile));
    if (doc.facts.length <= SUMMARY_AT) return;
    const old = [...doc.facts].sort((a, b) => a.uses - b.uses || a.at - b.at).slice(0, doc.facts.length - SUMMARY_AT + 10);
    let merged = null;
    if (llmFn) { try { merged = parseSummary(await llmFn(summaryPrompt(old.map((f) => f.text)), { task: 'plan', temperature: 0.2, maxTokens: 400, timeoutMs: 20000 }), parseFn); } catch { merged = null; } }
    const oldIds = new Set(old.map((f) => f.id));
    await change(mobile, (cur) => {
      if (cur.facts.length <= SUMMARY_AT) return null;
      const keep = cur.facts.filter((f) => !oldIds.has(f.id));
      const at = Math.min(...old.map((f) => f.at)) || Date.now();
      const add = (merged || []).map((text) => ({ id: newId(), text, topic: 'summary', at, uses: 0 }));
      return { facts: trimFacts([...add, ...keep], SUMMARY_AT) };
    });
  } catch (e) { console.error('memory: summary failed', e?.code || e?.message); }
  finally { summarising.delete(mobile); }
}

// ---------------------------------------------------------------- what the chat routes use
/**
 * Middleware for /api/chat and /api/chat/stream (after the sign-in guard). Sets req.learnerMemory:
 *   undefined  memory switched off or not readable: the talk uses the phone's list, as before
 *   []         a 13-17 account (and anything kept before is deleted), or nothing kept yet and the phone sent nothing
 *   [facts]    the account's facts. The phone's list is added ONCE (the move from phone-only memory; the record is then
 *              marked `migrated`), never again: later the phone only repeats what the server told it, and re-adding it would
 *              undo the summary of old facts.
 * Never fails the request.
 */
export async function loadMemory(req, _res, next) {
  try {
    const mobile = req.user?.mobile;
    if (req.method !== 'POST' || !memoryOn() || !mobile) return next();
    if (isMinor(mobile)) {
      req.learnerMemory = [];
      repo.get(mobile).then((d) => (d ? repo.erase(mobile) : null)).catch(() => {});
      return next();
    }
    const phone = Array.isArray(req.body?.profile?.memory) ? req.body.profile.memory.filter((x) => typeof x === 'string').slice(0, 30) : [];
    let doc = cleanDoc(await repo.get(mobile));
    // the learner switched memory off (Privacy), or never said yes: no facts in the prompt, not even the phone's own list
    if (doc.off || !consented(mobile, 'memory')) { req.learnerMemory = []; return next(); }
    if (!doc.migrated) {
      doc = await change(mobile, (d) => {
        if (d.migrated) return null;
        const r = addFacts(d, [...phone].reverse(), { now: Date.now() - 1000 });
        return { facts: r.facts, migrated: true };
      });
    }
    req.learnerMemory = doc.facts;
  } catch (e) { console.error('memory: not read', e?.code || e?.message); }
  next();
}

/** The facts for this talk's prompt (strings), or null to keep the phone's list (memory off / not readable). */
export function memoryForTalk(req, topic) {
  const facts = req?.learnerMemory;
  if (!Array.isArray(facts)) return null;
  const picked = pickFacts(facts, topic);
  req.memoryPicked = picked.map((f) => f.id);
  return picked.map((f) => f.text);
}

/** After a talk turn: keep the model's new fact (if any) and count the facts that were used. Background; never throws. */
export function rememberAfterTurn(mobile, fact, { topic = '', used = [] } = {}) {
  if (!memoryOn() || !mobile || isMinor(mobile) || !consented(mobile, 'memory')) return;
  const text = cleanText(fact);
  if (!text && !used.length) return;
  const usedSet = new Set(used);
  change(mobile, (doc) => {
    if (doc.off) return null;                                    // memory switched off: nothing new is kept
    let facts = doc.facts.map((f) => (usedSet.has(f.id) ? { ...f, uses: f.uses + 1 } : f));
    let changed = used.length > 0 && facts.some((f, i) => f !== doc.facts[i]);
    if (text) { const r = addFacts({ ...doc, facts }, [text], { topic }); facts = r.facts; changed = changed || r.changed; }
    return changed ? { facts } : null;
  }).then((d) => { if (d.facts.length > SUMMARY_AT) void summarise(mobile); })
    .catch((e) => console.error('memory: not saved', e?.code || e?.message));
}

// ---------------------------------------------------------------- account integration
/** Account deletion: gone from memory.json (+.bak) and the MySQL table. */
export async function eraseMemory(mobile) {
  chains.delete(mobile);
  await repo.erase(mobile);
}
/** For the data export: { facts: [{ text, at }] } or null. Fingerprints of forgotten facts are not personal text and are left out. */
export async function exportMemory(mobile) {
  const d = await repo.get(mobile);
  if (!d) return null;
  const c = cleanDoc(d);
  return { updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : null, facts: c.facts.map((f) => ({ text: f.text, rememberedAt: f.at ? new Date(f.at).toISOString() : null })) };
}

const fail = (res, e, what) => {
  console.error(`memory: ${what}`, e?.code || e?.message);
  if (res.headersSent) return;
  res.status(isDbUnavailable(e) ? 503 : 500).json({ error: isDbUnavailable(e) ? 'DB_DOWN' : 'SERVER' });
};

/** On: memory may be kept again. Off: every fact goes (remembered only as fingerprints, so an old phone cannot bring it back). */
function switchMemory(mobile, on) {
  return change(mobile, (doc) => (on ? { facts: doc.facts, off: false }
    : { facts: [], off: true, forgotten: [...doc.forgotten, ...doc.facts.map((f) => fingerprint(f.text))].slice(-FORGOTTEN_MAX) }));
}
// a change made through POST /api/consents (or the sign-in boxes): the stored switch follows it
onConsentChange(async (mobile, purpose, granted) => { if (purpose === 'memory' && memoryOn() && !isMinor(mobile)) await switchMemory(mobile, granted); });

/** Routes: GET /api/memory, POST /api/memory/forget { id? , text? }, DELETE /api/memory (everything). */
export function mountMemory(app, { guard, llm, parseJson }) {
  llmFn = llm; parseFn = parseJson;
  const read = limit('memoryread', 120, 3600000); const write = limit('memorywrite', 120, 3600000);
  app.get('/api/memory', guard, read, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const mobile = req.user.mobile;
    if (!memoryOn() || isMinor(mobile)) return res.json({ on: memoryOn(), facts: [] });
    try { const d = cleanDoc(await repo.get(mobile)); res.json({ on: true, off: d.off || !consented(mobile, 'memory'), facts: d.facts.map(({ id, text, at }) => ({ id, text, at })) }); } catch (e) { fail(res, e, 'not read'); }
  });
  app.post('/api/memory/forget', guard, write, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const id = typeof b.id === 'string' ? b.id.slice(0, 24) : '';
    const text = typeof b.text === 'string' ? b.text.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
    if (!id && !text) return res.status(400).json({ error: 'BAD_REQUEST' });
    try {
      const d = await change(req.user.mobile, (doc) => {
        const hit = doc.facts.filter((f) => f.id === id || (text && norm(f.text) === norm(text)));
        const prints = [...new Set([...hit.map((f) => fingerprint(f.text)), ...(text ? [fingerprint(text)] : [])])];
        const forgotten = [...doc.forgotten.filter((p) => !prints.includes(p)), ...prints].slice(-FORGOTTEN_MAX);
        return { facts: doc.facts.filter((f) => !hit.includes(f)), forgotten };
      });
      res.json({ ok: true, left: d.facts.length });
    } catch (e) { fail(res, e, 'not forgotten'); }
  });
  // Privacy switch "Kai remembers me": off deletes every fact and keeps nothing new until it is switched on again
  app.post('/api/memory/switch', guard, write, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const on = req.body?.on;
    if (typeof on !== 'boolean') return res.status(400).json({ error: 'BAD_REQUEST' });
    if (!memoryOn() || isMinor(req.user.mobile)) return res.json({ ok: true, off: !on });
    try {
      // the switch is also the consent: on = a 'memory' yes in the consent log, off = a no
      await recordConsents(req.user.mobile, [{ purpose: 'memory', granted: on }], { source: 'settings', effects: false });
      const d = await switchMemory(req.user.mobile, on);
      res.json({ ok: true, off: d.off === true });
    } catch (e) { fail(res, e, 'not switched'); }
  });
  app.delete('/api/memory', guard, write, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await change(req.user.mobile, (doc) => ({ facts: [], forgotten: [...doc.forgotten, ...doc.facts.map((f) => fingerprint(f.text))].slice(-FORGOTTEN_MAX) }));
      res.json({ ok: true });
    } catch (e) { fail(res, e, 'not cleared'); }
  });
}
