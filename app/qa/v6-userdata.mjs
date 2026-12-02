// Bolo v6 QA: the saved learner document (GET/PUT /api/me/data). Plain Node, no dependency.
// Start your own API first:  PORT=8899 DATA_DIR=<fresh folder> node server/index.js   (dev mode: the OTP code comes back in the answer)
// Then: node qa/v6-userdata.mjs      (BOLO_URL overrides http://127.0.0.1:8899)
const BASE = (process.env.BOLO_URL || 'http://127.0.0.1:8899').replace(/\/$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300)}`); } };

async function call(token, method, url, body) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, headers: r.headers, raw };
}
const get = (t) => call(t, 'GET', '/api/me/data');
const put = (t, baseRev, data) => call(t, 'PUT', '/api/me/data', { baseRev, data });

/** Dev OTP sign-in: the code is in the send answer when the API is not in production. Waits out the 30 s resend gap. */
async function signIn(mobile) {
  let s;
  for (let i = 0; i < 3; i++) {
    s = await call('', 'POST', '/api/auth/otp/send', { mobile });
    if (s.status !== 429) break;
    await sleep(((s.json.retryIn || 30) + 1) * 1000);
  }
  if (!s.json.devCode) throw new Error(`no devCode for ${mobile} (status ${s.status}); is the API in dev mode?`);
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}

const mk = (n) => String(9000064000 + n + (Date.now() % 900));          // unlikely to clash on a re-run against the same data
const mobA = mk(1); const mobB = mk(2);

const session = (i, extra = {}) => ({ id: `s${i}`, date: 1_700_000_000_000 + i * 1000, seconds: 120, companionId: 'c1', topic: `topic ${i}`, kind: 'chat', xp: 10,
  transcript: [{ role: 'user', content: `hello ${i}` }, { role: 'assistant', content: 'hi', correction: { wrong: 'a', right: 'b', note: 5 } }], ...extra });

const good = {
  v: 7, onboarded: true, name: 'Asha', learnLang: 'hi', explainLang: 'en', goals: ['travel', 'work'], intensity: 10, dailyGoal: 15, companionId: 'maya',
  tutorVoice: 'v1', storyProgress: 3, mastered: ['namaste'], memory: ['likes cricket'],
  slots: [{ id: 'morning', on: true, time: '08:00' }, { id: 'weekend', on: true, time: '09:00' }],
  settings: { correctionStyle: 'gentle', correctionMode: 'live', speed: 1.0, subtitles: true, emotionAdaptive: false, smartReminders: true, theme: 'dark', haptics: true },
  dna: { level: 'B1', rangeLow: 'A2', rangeHigh: 'B2', confidence: 0.7, skills: { speaking: 50, listening: 60, grammar: 40, vocabulary: 55, pronunciation: 45 }, strength: 's', focus: 'f', milestone: 'm', weeks: 6 },
  vocab: [{ id: 'w1', word: 'ghar', meaning: 'home', example: 'mera ghar', lang: 'hi', box: 2, due: 5, added: 4 }],
  sessions: [session(1)],
  secretAdminFlag: true, __proto__x: { a: 1 },
};

try {
  const tokA = await signIn(mobA); const tokB = await signIn(mobB);

  // empty
  let r = await get(tokA);
  check('empty GET -> 200 rev 0, data null', r.status === 200 && r.json.rev === 0 && r.json.updatedAt === 0 && r.json.data === null, r.json);
  check('GET is Cache-Control: no-store', /no-store/.test(r.headers.get('cache-control') || ''));

  // first save
  r = await put(tokA, 0, good);
  check('first PUT baseRev 0 -> 200 rev 1', r.status === 200 && r.json.rev === 1 && r.json.updatedAt > 0, r.json);
  const firstAt = r.json.updatedAt;

  r = await get(tokA); const d = r.json.data || {};
  check('GET returns rev 1 with the cleaned data', r.json.rev === 1 && d.name === 'Asha' && d.v === 1 && d.intensity === 10 && d.vocab?.length === 1, r.json);
  check('unknown keys dropped (top level)', !('secretAdminFlag' in d) && !('__proto__x' in d), Object.keys(d));
  check('theme and haptics dropped from settings', d.settings && !('theme' in d.settings) && !('haptics' in d.settings) && d.settings.speed === 1 && d.settings.correctionStyle === 'gentle', d.settings);
  check('slot with an unknown id dropped', d.slots?.length === 1 && d.slots[0].id === 'morning', d.slots);
  check('dna kept and clamped', d.dna?.level === 'B1' && d.dna.skills.speaking === 50 && d.dna.confidence === 0.7, d.dna);
  check('correction keeps only string fields', JSON.stringify(d.sessions?.[0]?.transcript?.[1]?.correction) === JSON.stringify({ wrong: 'a', right: 'b' }), d.sessions?.[0]?.transcript);

  // stale write
  r = await put(tokA, 0, { name: 'Stale' });
  check('second PUT with baseRev 0 -> 409 with the current document', r.status === 409 && r.json.error === 'CONFLICT' && r.json.rev === 1 && r.json.data?.name === 'Asha' && r.json.updatedAt === firstAt, r.json);
  r = await get(tokA);
  check('the stale write changed nothing', r.json.rev === 1 && r.json.data.name === 'Asha');

  // correct rev
  r = await put(tokA, 1, { name: 'Asha2', onboarded: 'yes', dailyGoal: 9999, intensity: 7, settings: { speed: 9, correctionStyle: 'wild' } });
  check('PUT with baseRev 1 -> rev 2', r.status === 200 && r.json.rev === 2, r.json);
  r = await get(tokA); const d2 = r.json.data;
  check('a partial document is stored as it is after cleaning (bad values dropped or clamped)', d2.name === 'Asha2' && !('onboarded' in d2) && d2.dailyGoal === 180 && !('intensity' in d2) && d2.settings.speed === 1.5 && !('correctionStyle' in d2.settings) && !('vocab' in d2), d2);

  // two writes at once: exactly one wins
  const [p1, p2] = await Promise.all([put(tokA, 2, { name: 'race1' }), put(tokA, 2, { name: 'race2' })]);
  const codes = [p1.status, p2.status].sort();
  check('two simultaneous PUTs on the same rev: one 200, one 409', codes[0] === 200 && codes[1] === 409, codes);
  r = await get(tokA);
  check('after the race rev is 3', r.json.rev === 3, r.json.rev);

  // sessions and transcripts
  const many = Array.from({ length: 61 }, (_, i) => session(i + 1));           // dates ascending: the highest date is the newest
  r = await put(tokA, 3, { sessions: many });
  check('61 sessions accepted', r.status === 200, r.json);
  r = await get(tokA); const ss = r.json.data.sessions || [];
  check('only 60 sessions kept (the 61st dropped)', ss.length === 60 && !ss.some((s) => s.id === 's61'), ss.length);
  const withT = ss.filter((s) => s.transcript.length > 0).map((s) => s.date).sort((a, b) => b - a);
  const all = ss.map((s) => s.date).sort((a, b) => b - a);
  check('exactly the 20 newest sessions keep their transcript', withT.length === 20 && JSON.stringify(withT) === JSON.stringify(all.slice(0, 20)), withT.length);
  check('older sessions have transcript []', ss.filter((s) => !withT.includes(s.date)).every((s) => Array.isArray(s.transcript) && s.transcript.length === 0));

  // size
  const huge = Array.from({ length: 20 }, (_, i) => session(i + 1, { transcript: Array.from({ length: 40 }, () => ({ role: 'user', content: 'x'.repeat(1500) })) }));
  r = await put(tokA, 4, { sessions: huge });
  check('oversize (> 600 KB cleaned) -> 413 TOO_BIG', r.status === 413 && r.json.error === 'TOO_BIG', { status: r.status, json: r.json });
  r = await get(tokA);
  check('the oversize write changed nothing', r.json.rev === 4, r.json.rev);

  // bad bodies
  const bad = [['no body fields', {}], ['baseRev as string', { baseRev: '0', data: {} }], ['negative baseRev', { baseRev: -1, data: {} }], ['data null', { baseRev: 4, data: null }], ['data array', { baseRev: 4, data: [] }], ['data string', { baseRev: 4, data: 'x' }], ['no data', { baseRev: 4 }]];
  for (const [name, body] of bad) { r = await call(tokA, 'PUT', '/api/me/data', body); check(`bad body (${name}) -> 400 BAD_REQUEST`, r.status === 400 && r.json.error === 'BAD_REQUEST', { status: r.status, json: r.json }); }
  r = await call(tokA, 'PUT', '/api/me/data', [1, 2]);
  check('bad body (array) -> 400', r.status === 400, r.status);
  r = await get(tokA);
  check('bad bodies changed nothing', r.json.rev === 4, r.json.rev);

  // privacy
  r = await get(tokB);
  check('another account sees rev 0 and no data', r.status === 200 && r.json.rev === 0 && r.json.data === null, r.json);
  r = await put(tokB, 4, { name: 'B' });
  check('another account cannot write on A\'s revision', r.status === 409 && r.json.rev === 0 && r.json.data === null, r.json);
  r = await put(tokB, 0, { name: 'Bee' });
  check('another account saves its own document', r.status === 200 && r.json.rev === 1, r.json);
  r = await get(tokA);
  check('A is untouched by B', r.json.rev === 4 && r.json.data.sessions?.length === 60);

  // no token
  r = await get(''); const r2 = await put('', 0, {});
  check('no token -> 401 on GET and PUT', r.status === 401 && r2.status === 401, [r.status, r2.status]);
  r = await get('not.a.token');
  check('forged token -> 401', r.status === 401, r.status);

  // export
  r = await call(tokA, 'GET', '/api/account/export');
  check('export contains savedData (rev and data)', r.status === 200 && r.json.savedData?.rev === 4 && r.json.savedData.data?.sessions?.length === 60, r.json.savedData && { rev: r.json.savedData.rev });
  r = await call(tokB, 'GET', '/api/account/export');
  check('export of B holds only B\'s data', r.json.savedData?.data?.name === 'Bee' && !JSON.stringify(r.json).includes('Asha2'), r.json.savedData);

  // delete
  r = await call(tokA, 'POST', '/api/account/delete', {});
  check('account delete -> 200', r.status === 200 && r.json.ok === true, r.json);
  r = await get(tokA);
  check('old token of the deleted account -> 401', r.status === 401, r.status);
  const tokA2 = await signIn(mobA);
  r = await get(tokA2);
  check('signing in again with the same number sees rev 0, data null', r.status === 200 && r.json.rev === 0 && r.json.data === null, r.json);
  r = await get(tokB);
  check('B still has its data after A was deleted', r.json.rev === 1 && r.json.data?.name === 'Bee', r.json);
} catch (e) {
  failed++; fails.push('script error'); console.log(`FAIL  script error  -> ${e.stack || e}`);
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log('FAILED:\n - ' + fails.join('\n - '));
process.exit(failed ? 1 : 0);
