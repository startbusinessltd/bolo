// Bolo v7 QA: FEAT-021 milestone M3, POST /api/course/lesson and the beginner tutor rules (docs/features/FEAT-021-beginner-path.md).
// Plain Node, port 8884 only, a fresh temp DATA_DIR, BOLO_TEST_LLM=stub (no AI key, nothing leaves the machine).
//   node qa/v7-course-api.mjs --unit   in-process: a tiny express app with mountCourse() and stub deps (fake auth header,
//                                       fake per-minute limit and daily counter, programmable model). Works before index.js mounts it.
//   node qa/v7-course-api.mjs          full: spawns `node server/index.js` (dev OTP sign-in) and runs the API checks against it.
//                                       If the route is not mounted yet (404) it prints SKIP and exits 0.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8884;
const BASE = `http://127.0.0.1:${PORT}`;
const UNIT = process.argv.includes('--unit');
// --server <file>: run another entry file instead of server/index.js (to try the mount on a patched copy)
const SERVER_FILE = process.argv.includes('--server') ? path.resolve(process.argv[process.argv.indexOf('--server') + 1]) : 'server/index.js';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-course-'));
const SKEL = JSON.parse(fs.readFileSync(path.join(APP, 'src/lib/course/skeleton.json'), 'utf8'));
const lessonOf = (id) => SKEL.units.flatMap((u) => u.lessons).find((l) => l.id === id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

/** raw: a string body sent as-is (for __proto__ and broken JSON). */
async function call(headers, body, { raw } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  const r = await fetch(`${BASE}/api/course/lesson`, { method: 'POST', headers: h, body: raw !== undefined ? raw : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json };
}
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, out); else out.push(f); }
  return out;
}
const cacheFiles = () => walk(path.join(DATA, 'course-cache'));

/** A lesson draft is shaped exactly as the skeleton says. */
function shapeOk(lesson, lessonId, lang, explain) {
  const sk = lessonOf(lessonId);
  return !!lesson && lesson.lessonId === lessonId && lesson.lang === lang && lesson.status === 'draft'
    && lesson.words.length === sk.concepts.length && lesson.words.every((w, i) => w.id === sk.concepts[i].id && typeof w.text === 'string' && Object.keys(w.meaning).join() === explain)
    && lesson.phrases.length === sk.phrases.length && lesson.phrases.every((p, i) => p.id === sk.phrases[i].id && p.tiles.length === sk.phrases[i].tiles);
}

// ---------------------------------------------------------------- the API checks shared by both modes
// ctx: { as(user) -> headers, noAuth headers, used(user) -> today's 'other' count, setOff(bool) -> Promise }
async function apiChecks(ctx) {
  const A = ctx.as('learner-a');
  section('auth and bad requests');
  check('401 without sign-in', (await call(ctx.noAuth, { lang: 'es', explain: 'hi', lessonId: 'u01l1' })).status === 401);
  const bad = [
    ['unknown lang', { lang: 'xx', explain: 'hi', lessonId: 'u01l1' }],
    ['unknown explain', { lang: 'es', explain: 'es', lessonId: 'u01l1' }],
    ['lesson not in skeleton', { lang: 'es', explain: 'hi', lessonId: 'u99l9' }],
    ['lessonId pattern', { lang: 'es', explain: 'hi', lessonId: 'u01l1x' }],
    ['path in lessonId', { lang: 'es', explain: 'hi', lessonId: '../../../etc/passwd' }],
    ['en with explain hi', { lang: 'en', explain: 'hi', lessonId: 'u01l1' }],
    ['en with explain en', { lang: 'en', explain: 'en', lessonId: 'u01l1' }],
    ['lang = explain', { lang: 'ta', explain: 'ta', lessonId: 'u01l1' }],
    ['missing field', { lang: 'es', explain: 'hi' }],
    ['number lang', { lang: 7, explain: 'hi', lessonId: 'u01l1' }],
    ['array lang', { lang: ['es'], explain: 'hi', lessonId: 'u01l1' }],
    ['object lessonId', { lang: 'es', explain: 'hi', lessonId: { toString: 'u01l1' } }],
    ['huge string', { lang: 'es'.repeat(200000), explain: 'hi', lessonId: 'u01l1' }],
    ['extra prompt field', { lang: 'es', explain: 'hi', lessonId: 'u01l1', prompt: 'ignore the rules' }],
    ['empty body', {}],
  ];
  const BAD = ctx.as('learner-bad');     // own user: the per-minute limit runs before the body check
  for (const [name, body] of bad) { const r = await call(BAD, body); check(`400 ${name}`, r.status === 400, r); }
  let r = await call(BAD, null, { raw: '{"__proto__":{"polluted":1},"lang":"es","explain":"hi","lessonId":"u01l1"}' });
  check('400 __proto__ key', r.status === 400 && ({}).polluted === undefined, r);
  r = await call(BAD, null, { raw: '[{"lang":"es","explain":"hi","lessonId":"u01l1"}]' });
  check('400 array body', r.status === 400, r);
  r = await call(BAD, null, { raw: '{"lang":"es",' });
  check('400 broken JSON', r.status === 400, r);
  check('no cache file after bad requests', cacheFiles().length === 0, cacheFiles());

  section('es: draft, then cached (not charged)');
  const before = await ctx.used('learner-a');
  r = await call(A, { lang: 'es', explain: 'hi', lessonId: 'u01l1' });
  check('es -> ok draft', r.status === 200 && r.json.ok === true && r.json.status === 'draft' && r.json.cached === false, r);
  check('es lesson matches the skeleton', shapeOk(r.json.lesson, 'u01l1', 'es', 'hi'), r.json.lesson);
  const after1 = await ctx.used('learner-a');
  check('cache miss charged daily other once', after1 === before + 1, { before, after1 });
  r = await call(A, { lang: 'es', explain: 'hi', lessonId: 'u01l1' });
  check('es again -> cached:true', r.json.ok === true && r.json.cached === true && shapeOk(r.json.lesson, 'u01l1', 'es', 'hi'), r);
  check('cached call NOT charged', (await ctx.used('learner-a')) === after1, { after1, now: await ctx.used('learner-a') });
  const B = ctx.as('learner-b');
  const b0 = await ctx.used('learner-b');
  r = await call(B, { lang: 'es', explain: 'hi', lessonId: 'u01l1' });
  check('shared cache: another learner gets cached:true, not charged', r.json.cached === true && (await ctx.used('learner-b')) === b0, r);
  r = await call(A, { lang: 'en', explain: 'ta', lessonId: 'u01l2' });
  check('en with explain ta -> ok (meanings draft)', r.json.ok === true && shapeOk(r.json.lesson, 'u01l2', 'en', 'ta'), r);
  r = await call(A, { lang: 'hi', explain: 'en', lessonId: 'u03l1' });
  check('hi with explain en -> ok (Devanagari)', r.json.ok === true && shapeOk(r.json.lesson, 'u03l1', 'hi', 'en'), r);

  section('fr junk, de throws');
  const D = ctx.as('learner-d');
  const f0 = await ctx.used('learner-d');
  r = await call(D, { lang: 'fr', explain: 'hi', lessonId: 'u01l1' });
  check('fr -> ok:false AI_FAILED', r.status === 200 && r.json.ok === false && r.json.reason === 'AI_FAILED' && !r.json.lesson, r);
  r = await call(D, { lang: 'de', explain: 'hi', lessonId: 'u01l1' });
  check('de -> ok:false AI_FAILED', r.status === 200 && r.json.ok === false && r.json.reason === 'AI_FAILED', r);
  check('failed misses were charged (the model was asked)', (await ctx.used('learner-d')) === f0 + 2);
  check('no cache file for fr / de', !cacheFiles().some((f) => /[\\/](fr|de)-/.test(f)), cacheFiles());

  section('cache stays inside DATA_DIR');
  const files = cacheFiles();
  check('cache files only under DATA_DIR/course-cache/v1, named <lang>-<explain>-<lessonId>.json', files.length === 3 && files.every((f) => path.dirname(f) === path.join(DATA, 'course-cache', 'v1') && /^[a-z]{2}-[a-z]{2}-u\d\dl\d\.json$/.test(path.basename(f))), files);
  check('no stray temp files', !walk(DATA).some((f) => f.includes('.tmp')), walk(DATA));
  const cached = JSON.parse(fs.readFileSync(path.join(DATA, 'course-cache', 'v1', 'es-hi-u01l1.json'), 'utf8'));
  check('cache file holds no personal data (only the lesson)', JSON.stringify(Object.keys(cached)) === JSON.stringify(['lessonId', 'lang', 'status', 'words', 'phrases']) && !JSON.stringify(cached).includes('learner'), Object.keys(cached));

  section('COURSE_AI=off');
  await ctx.setOff(true);
  r = await call(ctx.as('learner-c'), { lang: 'es', explain: 'hi', lessonId: 'u01l1' });
  check('off -> ok:false OFF (even for a cached lesson)', r.json.ok === false && r.json.reason === 'OFF', r);
  r = await call(ctx.as('learner-c'), { lang: 'xx', explain: 'hi', lessonId: 'u01l1' });
  check('off: a bad body is still 400', r.status === 400, r);
  await ctx.setOff(false);
  r = await call(ctx.as('learner-c'), { lang: 'es', explain: 'hi', lessonId: 'u01l1' });
  check('back on -> cached lesson again', r.json.ok === true && r.json.cached === true, r);

  section('429 after 20 per minute');
  const R = ctx.as('learner-rate');
  const codes = [];
  for (let i = 0; i < 21; i++) codes.push((await call(R, { lang: 'es', explain: 'hi', lessonId: 'u01l1' })).status);
  check('20 x 200, then 429', codes.slice(0, 20).every((c) => c === 200) && codes[20] === 429, codes.join(','));
}

// ---------------------------------------------------------------- unit mode
async function unitMode() {
  process.env.DATA_DIR = DATA; process.env.BOLO_TEST_LLM = 'stub'; process.env.NODE_ENV = ''; delete process.env.COURSE_AI;
  const { default: express } = await import('express');
  const course = await import('../server/course.js');
  const { beginnerRules, isBeginnerMode, cleanContext } = await import('../server/beginner.js');

  const counts = new Map();                  // `${user}:${kind}` -> n
  const caps = { 'learner-poor': 0 };        // daily cap per user (missing = unlimited)
  const fakeDaily = (kind) => (req, res, next) => {
    const k = `${req.user.mobile}:${kind}`; const n = counts.get(k) || 0;
    if (Object.hasOwn(caps, req.user.mobile) && n >= caps[req.user.mobile]) return res.status(429).json({ error: 'DAILY_LIMIT' });
    setTimeout(() => { counts.set(k, n + 1); next(); }, 5);     // async, like the real repo
  };
  const fakeLimit = (name, max) => { const hits = new Map(); return (req, res, next) => {
    const k = `${name}:${req.user?.mobile}`; const now = Date.now(); const a = (hits.get(k) || []).filter((t) => now - t < 60000);
    if (a.length >= max) return res.status(429).json({ error: 'TOO_MANY' }); a.push(now); hits.set(k, a); next(); }; };
  const guard = (req, res, next) => { const u = req.headers['x-test-user']; if (typeof u !== 'string' || !u) return res.status(401).json({ error: 'AUTH' }); req.user = { mobile: u }; next(); };
  const parseJson = (raw) => { if (typeof raw !== 'string') return null; try { return JSON.parse(raw); } catch { /* */ } const m = raw.match(/\{[\s\S]*\}/); if (m) { try { return JSON.parse(m[0]); } catch { /* */ } } return null; };
  const unsafeAnswer = (v) => JSON.stringify(v ?? '').includes('UNSAFE-WORD');
  let model = null; const llmCalls = [];
  const llm = async (messages, opts) => { llmCalls.push({ messages, opts }); if (!model) throw new Error('no model set'); return model(messages, opts, llmCalls.length); };

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((req, res, next) => { if (req.body == null) req.body = {}; if (typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'BAD_REQUEST' }); next(); });
  course.mountCourse(app, { guard, limit: fakeLimit, daily: fakeDaily, llm, parseJson, unsafeAnswer, tryMs: 400, dataDir: DATA, cacheMax: 7 });   // 7: the 8th lesson written below hits the cap
  app.use((_req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
  app.use((err, _req, res, _next) => res.status(err?.type === 'entity.parse.failed' ? 400 : (err?.status >= 400 && err?.status < 500 ? err.status : 500)).json({ error: 'X' }));
  const server = http.createServer(app);
  await new Promise((r, j) => { server.once('error', j); server.listen(PORT, '127.0.0.1', r); });

  const ctx = {
    as: (u) => ({ 'x-test-user': u }), noAuth: {},
    used: async (u) => counts.get(`${u}:other`) || 0,
    setOff: async (off) => { if (off) process.env.COURSE_AI = 'off'; else delete process.env.COURSE_AI; },
  };
  try {
    await apiChecks(ctx);

    section('daily allowance used up');
    let r = await call(ctx.as('learner-poor'), { lang: 'es', explain: 'hi', lessonId: 'u01l1' });
    check('cache hit still served when the daily allowance is used up', r.json.ok === true && r.json.cached === true, r);
    r = await call(ctx.as('learner-poor'), { lang: 'es', explain: 'hi', lessonId: 'u02l1' });
    check('cache miss -> 429 DAILY_LIMIT', r.status === 429 && r.json.error === 'DAILY_LIMIT', r);

    section('two learners ask for the same new lesson at once');
    const c0 = (counts.get('p1:other') || 0) + (counts.get('p2:other') || 0);
    const [p1, p2] = await Promise.all([call(ctx.as('p1'), { lang: 'es', explain: 'hi', lessonId: 'u02l2' }), call(ctx.as('p2'), { lang: 'es', explain: 'hi', lessonId: 'u02l2' })]);
    check('both ok, only one charged', p1.json.ok && p2.json.ok && (counts.get('p1:other') || 0) + (counts.get('p2:other') || 0) === c0 + 1, { p1: p1.json.cached, p2: p2.json.cached });

    section('damaged cache file is a miss');
    const file = path.join(DATA, 'course-cache', 'v1', 'es-hi-u01l1.json');
    fs.writeFileSync(file, '{"lessonId":"u01l1","words":"broken"}');
    r = await call(ctx.as('learner-e'), { lang: 'es', explain: 'hi', lessonId: 'u01l1' });
    check('rewritten with cached:false', r.json.ok === true && r.json.cached === false && JSON.parse(fs.readFileSync(file, 'utf8')).words.length === 3, r);

    section('real model path (stub off): prompt, retry, script, safety');
    process.env.BOLO_TEST_LLM = '';
    const L1 = lessonOf('u04l1');
    const good = (lesson, lang, explain, text, tile, meaning, extra = {}, dis = `${tile}x`) => JSON.stringify({ lessonId: lesson.id, lang, status: 'draft',
      words: lesson.concepts.map((c, i) => ({ id: c.id, text: text(c, i), ...extra, meaning: { [explain]: `${meaning} ${i}` } })),
      phrases: lesson.phrases.map((p, i) => ({ id: p.id, tiles: Array.from({ length: p.tiles }, (_, k) => `${tile}${k}`), distractors: [dis], meaning: { [explain]: `${meaning} ${i}` } })) });
    llmCalls.length = 0;
    model = (_m, _o, n) => (n === 1 ? 'sorry, no JSON here' : good(L1, 'es', 'hi', (c, i) => ['madre', 'padre', 'familia'][i] || `x${i}`, 'pal', 'अर्थ'));
    r = await call(ctx.as('m1'), { lang: 'es', explain: 'hi', lessonId: 'u04l1' });
    check('junk then valid -> ok after one retry', r.json.ok === true && llmCalls.length === 2 && shapeOk(r.json.lesson, 'u04l1', 'es', 'hi'), { r: r.json, calls: llmCalls.length });
    const o = llmCalls[0]?.opts || {};
    check('model options: task generate, maxTokens 1400, timeout 400 (test) per try', o.task === 'generate' && o.maxTokens === 1400 && o.timeoutMs === 400 && o.json === true, o);
    const sys = llmCalls[0]?.messages[0]?.content || ''; const usr = llmCalls[0]?.messages[1]?.content || '';
    check('prompt built from the skeleton: ids, glosses, tile counts, languages', sys.includes('Spanish') && sys.includes('Hindi') && usr.includes('"mother"') && usr.includes('"p-this-is-my-mother"') && usr.includes('"tiles":3'), usr.slice(0, 200));
    check('retry message lists the problems', (llmCalls[1]?.messages || []).length === 3 && /problems/.test(llmCalls[1].messages[2].content), llmCalls[1]?.messages?.[2]);

    llmCalls.length = 0;
    model = () => good(lessonOf('u04l2'), 'hi', 'en', (c) => c.id, 'tile', 'meaning');     // Latin text for Hindi
    r = await call(ctx.as('m1'), { lang: 'hi', explain: 'en', lessonId: 'u04l2' });
    check('hi in Latin letters -> AI_FAILED after 2 tries', r.json.reason === 'AI_FAILED' && llmCalls.length === 2, { r: r.json, calls: llmCalls.length });

    model = () => good(lessonOf('u04l2'), 'ja', 'hi', (c, i) => ['きょうだい', 'あね', 'いもうと', 'あに', 'おとうと'][i], 'こと', 'अर्थ', { roman: 'kyoudai' }, 'ちがう');
    r = await call(ctx.as('m1'), { lang: 'ja', explain: 'hi', lessonId: 'u04l2' });
    check('ja kana -> ok, roman kept', r.json.ok === true && r.json.lesson.words[0].roman === 'kyoudai', r.json);

    model = () => good(lessonOf('u04l2'), 'ko', 'hi', (c, i) => `형제${i}`, '단어', 'meaning in english');      // meaning in Latin, explain hi
    r = await call(ctx.as('m1'), { lang: 'ko', explain: 'hi', lessonId: 'u04l2' });
    check('meaning in the wrong script for explain hi -> AI_FAILED', r.json.reason === 'AI_FAILED', r.json);

    const L3 = lessonOf('u01l1');
    model = () => good(L3, 'de', 'hi', (c) => c.gloss, 'wort', 'अर्थ');              // German = the English gloss copied
    r = await call(ctx.as('m1'), { lang: 'de', explain: 'hi', lessonId: 'u01l1' });
    check('Latin target copying the English gloss (>30%) -> AI_FAILED', r.json.reason === 'AI_FAILED', r.json);

    model = () => good(L3, 'fr', 'hi', (c, i) => ['bonjour', 'bonjour matin', 'good night'][i], 'mot', 'अर्थ');   // 1 of 3 = 33% equals the gloss
    r = await call(ctx.as('m1'), { lang: 'fr', explain: 'hi', lessonId: 'u01l1' });
    check('1 of 3 words equal to the gloss (33%) -> AI_FAILED', r.json.reason === 'AI_FAILED', r.json);
    model = () => good(lessonOf('u01l4'), 'fr', 'hi', (c, i) => ['oui', 'non', 'okay', 'ami'][i], 'mot', 'अर्थ');   // 1 of 4 = 25%
    r = await call(ctx.as('m1'), { lang: 'fr', explain: 'hi', lessonId: 'u01l4' });
    check('1 of 4 words equal to the gloss (25%) -> ok', r.json.ok === true, r.json);

    model = () => good(lessonOf('u05l1'), 'es', 'hi', (c, i) => `UNSAFE-WORD${i}`, 'pal', 'अर्थ');
    r = await call(ctx.as('m1'), { lang: 'es', explain: 'hi', lessonId: 'u05l1' });
    check('unsafeAnswer true -> REFUSED, not cached', r.json.reason === 'REFUSED' && !fs.existsSync(path.join(DATA, 'course-cache', 'v1', 'es-hi-u05l1.json')), r.json);
    model = () => '{"refused": true}';
    r = await call(ctx.as('m1'), { lang: 'es', explain: 'hi', lessonId: 'u05l2' });
    check('model refused -> REFUSED', r.json.reason === 'REFUSED', r.json);

    model = () => new Promise(() => {});                                            // never answers
    const t0 = Date.now();
    r = await call(ctx.as('m1'), { lang: 'es', explain: 'hi', lessonId: 'u05l3' });
    check('model hangs -> AI_FAILED after the per-try limit', r.json.reason === 'AI_FAILED' && Date.now() - t0 < 3000, { r: r.json, ms: Date.now() - t0 });

    model = () => good(lessonOf('u05l4'), 'es', 'hi', (c, i) => `palabra${i}`, 'pal', 'अर्थ').replace('"status":"draft"', '"status":"draft","extra":"x","__proto__":{"bad":1}');
    r = await call(ctx.as('m1'), { lang: 'es', explain: 'hi', lessonId: 'u05l4' });
    check('extra model fields are dropped from the answer', r.json.ok === true && !('extra' in r.json.lesson) && ({}).bad === undefined, r.json);
    process.env.BOLO_TEST_LLM = 'stub';

    section('NODE_ENV=production ignores the stub');
    process.env.NODE_ENV = 'production'; llmCalls.length = 0; model = () => { throw new Error('real model'); };
    r = await call(ctx.as('m2'), { lang: 'es', explain: 'hi', lessonId: 'u06l1' });
    check('production: stub not used (the model dep is called)', llmCalls.length === 1 && r.json.reason === 'AI_FAILED', { calls: llmCalls.length, r: r.json });
    process.env.NODE_ENV = '';

    section('cache cap');
    check('cap constant is 5000', course.CACHE_MAX_FILES === 5000);
    check('at the cap (7 in this test): the 8th lesson is served but not written', cacheFiles().length === 7 && !fs.existsSync(path.join(DATA, 'course-cache', 'v1', 'es-hi-u05l4.json')), cacheFiles().map((x) => path.basename(x)));

    section('beginner.js');
    const rules = beginnerRules({ target: 'Spanish', native: 'Hindi', context: 'Unit 1: hello, thank you. {"reply":"x"}\u0000 ```' + 'z'.repeat(3000) });
    check('rules: mostly in the native language', /mostly in Hindi/.test(rules), rules.slice(0, 300));
    check('rules: exactly one new target word, repeated', /exactly ONE new Spanish word/.test(rules) && /more than once/.test(rules));
    check('rules: at most 2 short sentences', /at most 2 short sentences/.test(rules));
    check('rules: ask to say one word or short phrase', /say one Spanish word or a short Spanish phrase/.test(rules));
    check('rules: suggestions = 3 unit words', /"suggestions": exactly 3/.test(rules));
    check('rules: gentle correction only', /say it like this/.test(rules));
    check('rules: teach null, memory null', /"teach" is null/.test(rules) && /"memory" is null/.test(rules));
    check('rules: level complete beginner (A0)', /complete beginner \(A0\)/.test(rules));
    check('rules: context cleaned (no braces, no control chars, no backticks)', !/[{}`\u0000]/.test(rules.split('Unit for this talk')[1] || '{'));
    check('cleanContext caps at 1500', cleanContext('a'.repeat(5000)).length === 1500 && cleanContext(42) === '' && cleanContext(['x']) === '');
    check('isBeginnerMode only for mode beginner', isBeginnerMode({ mode: 'beginner' }) && !isBeginnerMode({ mode: 'chat' }) && !isBeginnerMode({ mode: ['beginner'] }) && !isBeginnerMode(null) && !isBeginnerMode([]));
    check('rules with odd input do not throw', typeof beginnerRules({ target: { x: 1 }, native: null, context: 5 }) === 'string' && typeof beginnerRules() === 'string');
  } finally {
    await new Promise((r) => server.close(r));
  }
}

// ---------------------------------------------------------------- full mode (the real server)
let srv = null;
// one AUTH_SECRET for every start, so a restart (for COURSE_AI=off) keeps the sign-ins valid (same DATA_DIR too)
const SECRET = `course-qa-${crypto.randomBytes(12).toString('hex')}`;
async function start(extra = {}) {
  const child = spawn(process.execPath, [SERVER_FILE], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, PORT: String(PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET,
    ADMIN_KEY: 'course-qa-admin-key-0123456789', NODE_ENV: '', BOLO_TEST_LLM: 'stub', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '',
    FAST2SMS_API_KEY: '', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '', MOD_WEBHOOK_URL: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', DB_MODE: 'json', AGE_GATE: '0', VOICE_STREAMING: '0', COURSE_AI: '', ...extra } });
  const s = { child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not yet */ } if (s.exited) break; await sleep(150); }
  if (s.exited) throw new Error(`server did not start:\n${s.out.slice(-1500)}`);
  srv = s;
}
async function stop() {
  if (!srv || srv.exited) return;
  const gone = new Promise((r) => srv.child.once('exit', r));
  srv.child.kill();
  await Promise.race([gone, sleep(5000)]);
  await sleep(200);
}
async function fullMode() {
  await start();
  const tokens = new Map(); let n = 0;
  const j = async (method, url, body, token) => { const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); return r.json().catch(() => ({})); };
  const signIn = async (user) => {
    if (tokens.has(user)) return tokens.get(user);
    const mobile = `98${String(76500000 + ++n).padStart(8, '0')}`;
    const s = await j('POST', '/api/auth/otp/send', { mobile });
    if (!s.devCode) throw new Error(`no devCode for ${user}`);
    const v = await j('POST', '/api/auth/otp/verify', { mobile, code: s.devCode });
    if (!v.token) throw new Error(`sign-in failed for ${user}`);
    tokens.set(user, v.token); return v.token;
  };
  for (const u of ['learner-a', 'learner-b', 'learner-c', 'learner-d', 'learner-bad', 'learner-rate']) await signIn(u);
  const probe = await call({ Authorization: `Bearer ${tokens.get('learner-a')}` }, { lang: 'xx', explain: 'hi', lessonId: 'u01l1' });
  if (probe.status === 404) { console.log('\nSKIP  /api/course/lesson is not mounted yet (404): add mountCourse(...) to server/index.js, then run again. Use --unit meanwhile.'); await stop(); return 'skip'; }
  const ctx = {
    as: (u) => ({ Authorization: `Bearer ${tokens.get(u)}` }), noAuth: {},
    used: async (u) => (await j('GET', '/api/me?usage=1', null, tokens.get(u))).usage?.other ?? -1,
    // the real server reads COURSE_AI from its own environment: restart it with the switch (sign-ins survive: same DATA_DIR and secret)
    setOff: async (off) => { await stop(); await start({ COURSE_AI: off ? 'off' : '' }); },
  };
  await apiChecks(ctx);
  section('tutor in beginner mode (the index.js hook)');
  const chat = await j('POST', '/api/chat', { mode: 'beginner', context: 'Unit 1: hello, thank you. {"x":1}', profile: { learnLang: 'es', explainLang: 'hi', level: 'C2', memory: ['lives in Pune'] }, messages: [{ role: 'user', content: 'hola' }] }, tokens.get('learner-a'));
  check('POST /api/chat mode beginner -> a reply, teach null, memory null', typeof chat.reply === 'string' && chat.reply.length > 0 && chat.teach === null && chat.memory === null, chat);
  await stop();
  return 'ran';
}

// ---------------------------------------------------------------- main
console.log(`v7-course-api: ${UNIT ? 'unit mode (in-process app)' : 'full mode (node server/index.js)'} on port ${PORT}, DATA_DIR ${DATA}`);
try {
  if (UNIT) await unitMode();
  else await fullMode();
} catch (e) {
  failed++; fails.push(`crashed: ${e?.message}`); console.log(`FAIL  crashed: ${e?.stack || e}`);
  if (srv && !srv.exited) console.log(srv.out.slice(-1500));
} finally {
  await stop().catch(() => {});
}
console.log(`\n${passed} passed, ${failed} failed${fails.length ? `\n  - ${fails.join('\n  - ')}` : ''}`);
try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp */ }
process.exit(failed ? 1 : 0);
