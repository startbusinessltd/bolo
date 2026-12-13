// Smart Vision routes (contract 8.7). Mounted by the loader only when VISION_ON is on, MySQL is set and the age gate is 18+; otherwise these
// paths answer 404 like any unknown path. POST /vision/lessons explains a word (text only, lessons.js): a stored one is free, a new one counts one
// 'other' use (given back when it fails). POST /vision/wrong counts a "this is wrong" on the stored lesson.
// POST /api/vision/ask (a question about a photo) takes only a photo this account's scan has passed in the last 6 hours (409 SCAN_FIRST;
// the scan is the one safety gate), counts one 'visionask' use and allows VISION_ASK_PER_PHOTO questions per photo. The server keeps no
// conversation and no photo, only a hash of it in memory: the phone sends the photo and the last turns again.
//
// POST /api/vision/scan, in this order (tested): sign-in, 18+, per-minute limit, type (415), size (413), bytes and size of the picture (400),
// then the provider state (503 VISION_PENDING, nothing charged), then the camera consent (403 VISION_CONSENT), then the camera pause (200 refused:'paused', nothing sent or charged), then the
// daily allowance (429), then the adapter (502 VISION_FAIL = given back). A safety value other than 'ok' returns no names (200 refused:<type>);
// it stays charged and is recorded (strikes.js). No safety value at all = failure.
// The photo lives in memory for this request only: never written to disk, never logged, never put in an error. Nothing but the route and the
// status is ever printed. After a READY scan the small signal vision_scan {objects:n} is written (a count, never a name or a picture).
import crypto from 'node:crypto';
import { MAX_BYTES, MAX_EDGE, checkBytes, readBody, typeOk } from './validate-image.js';
import { resolveAdapter } from './adapter.js';
import { record } from '../signals.js';
import { CATEGORIES, pauseOf, pruneBlocks, recordBlock } from './strikes.js';
import { visionConsented } from '../../consentlog.js';
import { answerOf, cleanCategory, cleanName, fitName, cleanParts, findLesson, missingParts, reportWrong, writeLesson } from './lessons.js';
import { text } from '../../safe.js';
import { usageOf } from '../../usage.js';
import { unsafeAnswer, unsafeText } from '../../moderate.js';
import { bannedText } from '../programs/report.js';

const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
const ADAPTER_MS = 25000;
const PER_PHOTO = () => { const v = Number(process.env.VISION_ASK_PER_PHOTO); return Number.isInteger(v) && v > 0 ? v : 10; };
const lang = (v, dflt) => { const s = text(Array.isArray(v) ? v[0] : v, 12).trim().toLowerCase(); return LANG.test(s) ? s : dflt; };
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const short = (v, n) => text(v, n * 3).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** What the phone may see of an adapter answer: only what the contract names, cut to size. Nothing the adapter did not return is added. */
export function cleanObjects(list) {
  const out = [];
  for (const o of Array.isArray(list) ? list.slice(0, 12) : []) {
    const name = fitName(o?.name);
    if (!name || unsafeText(name)) continue;
    const meanings = {};
    if (o.meanings && typeof o.meanings === 'object' && !Array.isArray(o.meanings)) for (const [k, v] of Object.entries(o.meanings).slice(0, 4)) if (LANG.test(k) && typeof v === 'string' && short(v, 80) && !unsafeText(v)) meanings[k] = short(v, 80);
    const b = Array.isArray(o.box) && o.box.length === 4 ? o.box.map((x) => num(Number(x), 0, 1000)) : null;
    const box = b && b.every((x) => x !== null) && b[2] > b[0] && b[3] > b[1] ? b.map(Math.round) : null;
    const item = { name, meanings, box, confidence: num(Number(o.confidence), 0, 1) ?? 0 };
    const category = cleanCategory(o.category);
    if (category) item.category = category;
    const parts = Array.isArray(o.parts) ? o.parts.map((p) => fitName(p)).filter((p) => p && !unsafeText(p)).slice(0, 8) : [];
    if (parts.length) item.parts = parts;
    const ex = short(o.example, 140);
    if (ex && !unsafeSentence(ex)) item.example = ex;
    out.push(item);
  }
  return out;
}

const unsafeSentence = (t) => unsafeText(t) || bannedText(t);

/** The question request, cleaned and cut. null = not usable. The photo comes as base64 in the JSON body, which is never logged. */
export function readAsk(b) {
  const object = cleanName(b?.object); const question = short(b?.question, 300);
  if (!object || !question || typeof b.image !== 'string') return null;
  const history = (Array.isArray(b.history) ? b.history.slice(-8) : [])
    .map((t) => ({ role: t?.role === 'bolo' ? 'bolo' : 'you', text: short(t?.text, 600) })).filter((t) => t.text && !unsafeText(t.text));
  return { image: b.image, object, part: cleanName(b.part), question, history, lang: lang(b.lang, 'en'), explain: lang(b.explain, 'hi') };
}

/** The model's answer as the phone may see it. null = nothing to show, or text a learner must not see. */
export function cleanReply(a) {
  const reply = short(a?.reply, 600);
  if (!reply) return null;
  const out = { reply, suggestions: (Array.isArray(a.suggestions) ? a.suggestions : []).map((x) => short(x, 120)).filter(Boolean).slice(0, 3) };
  const line = short(a.explainLine, 300); if (line) out.explainLine = line;
  const say = short(a.say, 160); if (say) out.say = say;
  return unsafeAnswer(out) || [out.reply, out.explainLine, out.say].some((t) => t && bannedText(t)) ? null : out;
}

export function mount(router, deps) {
  const { auth, adultsOnly, limit, daily, refundUse } = deps;
  // counts one use through the usage middleware; resolves false when that middleware answered (429 / 503) itself
  const charge = (req, res, kind = 'vision') => new Promise((resolve) => {
    let done = false; const fin = (v) => { if (!done) { done = true; resolve(v); } };
    res.once('finish', () => fin(false)); res.once('close', () => fin(false));
    daily(kind)(req, res, () => fin(true));
  });

  // old block records are deleted once a day, whether or not the account comes back (the Privacy Notice says 90 days)
  const prune = () => pruneBlocks().catch((e) => console.error('vision: old records not removed', String(e?.code || 'error').slice(0, 40)));
  setTimeout(prune, 60000).unref(); setInterval(prune, 86400000).unref();

  // photos the scan has passed, and the questions asked about each: in memory only, keyed by account and a hash (the photo itself is not kept)
  const passed = new Map();
  const photoKey = (mobile, buf) => `${mobile}:${crypto.createHash('sha256').update(buf).digest('base64')}`;
  const KNOWN_MS = 6 * 3600000;
  const remember = (key) => {
    const asked = passed.get(key)?.asked || 0;            // scanning again does not give new questions
    passed.delete(key); passed.set(key, { asked, at: Date.now() });    // re-inserted: the oldest stays first
    if (passed.size > 5000) passed.delete(passed.keys().next().value);
  };
  const known = (key) => { const e = passed.get(key); return e && Date.now() - e.at < KNOWN_MS ? e : null; };
  const leftToday = (mobile) => { const u = usageOf(mobile); return { scan: Math.max(0, u.limitVision - u.vision), ask: Math.max(0, u.limitVisionask - u.visionask) }; };

  router.get('/vision/status', auth, adultsOnly, limit('vision-status', 60), async (req, res) => {
    const r = await resolveAdapter();
    res.setHeader('Cache-Control', 'no-store');
    const limits = { maxBytes: MAX_BYTES, types: ['image/jpeg'], maxEdge: MAX_EDGE };
    if (r.state === 'READY') {
      let paused = null;
      try { paused = await pauseOf(req.user.mobile); } catch (e) { console.error('vision: pause not read', String(e?.code || 'error').slice(0, 40)); }   // the scan checks again
      return res.json({ on: true, provider: 'ready', state: 'READY', reason: 'OK', limits, consentRequired: true, consented: visionConsented(req.user.mobile), left: leftToday(req.user.mobile), askPerPhoto: PER_PHOTO(), ...(paused ? { paused } : {}) });
    }
    res.json({ on: true, provider: 'pending', state: 'PENDING', reason: r.reason, message: 'learning.vision.pending', limits, consentRequired: true });
  });

  router.post('/vision/lessons', auth, adultsOnly, limit('vision-lessons', 20), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const b = req.body || {};
    const name = cleanName(b.name);
    if (!name) return res.status(400).json({ error: 'BAD_REQUEST' });
    const word = { name, category: cleanCategory(b.category), lang: lang(b.lang, 'en'), explain: lang(b.explain, 'hi') };
    const parts = cleanParts(b.parts);
    if ((await resolveAdapter()).state !== 'READY') return res.status(503).json({ error: 'VISION_PENDING' });
    const stored = await findLesson(word.lang, word.explain, name, word.category);
    if (stored && !missingParts(stored, parts).length) return res.json({ lesson: answerOf(stored, parts) });
    if (!(await charge(req, res, 'other'))) return;
    let made = null;
    try { made = await writeLesson({ ...word, stored, parts }); } catch (e) { console.error('vision: lesson not written', String(e?.code || 'error').slice(0, 40)); }
    if (!made) {
      await refundUse(req);
      return stored ? res.json({ lesson: answerOf(stored, parts) }) : res.status(502).json({ error: 'LESSON_FAIL' });
    }
    res.json({ lesson: answerOf(made, parts) });
  });

  router.post('/vision/wrong', auth, adultsOnly, limit('vision-wrong', 10), async (req, res) => {
    const b = req.body || {};
    const name = cleanName(b.name);
    if (!name || unsafeText(name)) return res.status(400).json({ error: 'BAD_REQUEST' });
    await reportWrong(lang(b.lang, 'en'), name, cleanCategory(b.category));
    res.json({ ok: true });
  });

  router.post('/vision/ask', auth, adultsOnly, limit('vision-ask', 12), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const q = readAsk(req.body);
    if (!q) return res.status(400).json({ error: 'BAD_REQUEST' });
    if ([q.question, q.object, q.part].some((t) => unsafeText(t))) return res.status(400).json({ error: 'BAD_WORDS' });   // nothing sent or charged
    let buf = Buffer.from(q.image, 'base64'); delete q.image; req.body = {};
    if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'TOO_LARGE' });
    const chk = checkBytes(buf);
    if (!chk.ok) return res.status(chk.status).json({ error: chk.error });
    const r = await resolveAdapter();
    if (r.state !== 'READY' || typeof r.adapter.ask !== 'function') return res.status(503).json({ error: 'VISION_PENDING' });
    if (!visionConsented(req.user.mobile)) return res.status(403).json({ error: 'VISION_CONSENT' });
    let paused;
    try { paused = await pauseOf(req.user.mobile); } catch { return res.status(503).json({ error: 'DB_DOWN' }); }
    if (paused) return res.json({ refused: 'paused', paused });
    const photo = known(photoKey(req.user.mobile, buf));
    if (!photo) return res.status(409).json({ error: 'SCAN_FIRST' });
    if (photo.asked >= PER_PHOTO()) return res.status(429).json({ error: 'PHOTO_LIMIT' });
    photo.asked++;                                           // before the waits below, so parallel questions cannot pass the cap
    if (!(await charge(req, res, 'visionask'))) { photo.asked--; return; }
    let a = null;
    try {
      a = await Promise.race([r.adapter.ask(buf, q), new Promise((_ok, no) => setTimeout(() => no(new Error('timeout')), ADAPTER_MS).unref())]);
    } catch (e) { console.error('vision: adapter failed', String(e?.code || e?.message || 'error').slice(0, 40)); a = null; }
    buf = null;
    const failed = async (billable) => { photo.asked--; await refundUse(req, { billable }); res.status(502).json({ error: 'VISION_FAIL' }); };
    if (!a || a.ok !== true) return failed(false);
    const out = cleanReply(a);
    if (!out) return failed(true);                            // the model did answer: the cost stays in the day's totals
    res.json({ ...out, left: leftToday(req.user.mobile).ask });
  });

  router.post('/vision/scan', auth, adultsOnly, limit('vision', 12), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!typeOk(req.headers['content-type'])) return res.status(415).json({ error: 'BAD_TYPE' });
    const body = await readBody(req);
    if (body.error) return res.status(400).json({ error: 'BAD_IMAGE' });
    if (body.tooLarge) { if (body.cut) res.setHeader('Connection', 'close'); return res.status(413).json({ error: 'TOO_LARGE' }); }
    const chk = checkBytes(body.buf);
    if (!chk.ok) return res.status(chk.status).json({ error: chk.error });
    const r = await resolveAdapter();
    if (r.state !== 'READY') return res.status(503).json({ error: 'VISION_PENDING', message: 'learning.vision.pending', provider: 'pending' });
    if (!visionConsented(req.user.mobile)) return res.status(403).json({ error: 'VISION_CONSENT' });     // no yes to today's wording: nothing is sent
    let paused;
    try { paused = await pauseOf(req.user.mobile); } catch { return res.status(503).json({ error: 'DB_DOWN' }); }   // unknown = closed
    if (paused) return res.json({ objects: [], refused: 'paused', paused });
    if (!(await charge(req, res))) return;                  // 429 DAILY_LIMIT / BUDGET / 503 DB_DOWN already sent
    const opts = { lang: lang(req.headers['x-vision-lang'] ?? req.query.lang, 'en'), explain: lang(req.headers['x-vision-explain'] ?? req.query.explain, 'hi') };
    const key = photoKey(req.user.mobile, body.buf);
    let a = null;
    try {
      a = await Promise.race([r.adapter.analyze(body.buf, opts), new Promise((_ok, no) => setTimeout(() => no(new Error('timeout')), ADAPTER_MS).unref())]);
    } catch (e) { console.error('vision: adapter failed', String(e?.code || e?.message || 'error').slice(0, 40)); a = null; }
    body.buf = null;
    if (!a || a.ok !== true || (a.safety !== 'ok' && !CATEGORIES.includes(a.safety))) { await refundUse(req); return res.status(502).json({ error: 'VISION_FAIL' }); }
    if (a.safety !== 'ok') {                                 // nothing the model saw goes on, only the type of refusal
      let now = null;
      try { await recordBlock(req.user.mobile, a.safety); now = await pauseOf(req.user.mobile); } catch (e) { console.error('vision: block not saved', String(e?.code || 'error').slice(0, 40)); }
      return res.json({ objects: [], refused: a.safety, ...(now ? { paused: now } : {}) });
    }
    remember(key);
    const objects = cleanObjects(a.objects);
    const out = { objects };
    const scene = short(a.scene, 200);
    if (scene && !unsafeSentence(scene)) out.scene = scene;
    if (objects.length) void record(req.user.mobile, 'vision', 'vision_scan', { objects: objects.length });
    res.json(out);
  });
}
