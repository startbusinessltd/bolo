// Bolo v5 backend QA 1/5 — hostile input: wrong types, prototype-pollution keys, long strings, error shapes.
// After EVERY request the server must still be alive. A request that kills the process is restarted and reported.
//   node qa/v5-backend-crash.mjs
import { BASE, check, get, http, info, post, readJson, section, seedUsers, sleep, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('crash');
const [A, B] = seedUsers(data, [{ name: 'Aravind Menon' }, { name: 'Bhavna Solanki' }]);
let srv = await startServer({ data });
const deaths = [];

async function probe(name, method, url, body, opt) {
  const r = await http(opt?.anon ? null : A, method, url, body, opt);
  await sleep(120);                                    // an unhandled rejection kills the process just after the request
  const alive = await srv.alive();
  if (!alive) {
    const tail = srv.log().split('\n').filter((l) => /Error|at /.test(l)).slice(0, 3).join(' | ');
    deaths.push({ name, method, url, body: opt?.raw ? String(body).slice(0, 120) : body, exit: srv.code, tail });
    check(`server survives: ${name}`, false, `client saw: ${r.text.slice(0, 80)} · process exit ${srv.code} · ${tail.slice(0, 260)}`);
    srv = await startServer({ data });
    return { ...r, died: true };
  }
  return { ...r, died: false };
}

try {
  section('tutor endpoints with a non-object where an object is expected');
  for (const [url, bodies] of [
    ['/api/assess', [{ profile: null }, { transcript: 'abc' }, { transcript: [null] }, { transcript: [1, 2] }, { profile: { goals: 'x' } }, { profile: 7 }, {}]],
    ['/api/analyze', [{ profile: null }, { transcript: [{ role: 'user', content: 'one two three four five six seven eight nine ten' }], seconds: 60, profile: null }, { transcript: 'x' }, { transcript: [null, 5, 'a'], seconds: 'NaN' }, {}]],
    ['/api/explain', [{ profile: null }, { correction: 'abc' }, { correction: 5 }, { correction: { wrong: {}, right: [] } }, {}]],
    ['/api/chat', [{ profile: null }, { companion: null }, { messages: 'x' }, { messages: [null, 1, 'a', { content: {} }] }, { profile: { memory: 'abc' } }, { profile: { memory: { length: 2 } } }, { profile: { interests: 'x', goals: 5 } }, { context: {} }, {}]],
    ['/api/generate', [{ system: {}, user: [] }, { temperature: 'hot' }, {}]],
    ['/api/tts', [{ text: {} }, { text: ['a'], lang: 'en' }, { text: 'hello', lang: {} }, { text: 'hello', lang: 'en', voice: {} }, { text: 'hello', lang: 'en', voice: '../../x' }, { text: 'x'.repeat(100000), lang: 'en' }, {}]],
  ]) {
    for (const b of bodies) {
      const r = await probe(`POST ${url} ${JSON.stringify(b).slice(0, 70)}`, 'POST', url, b);
      if (!r.died) check(`POST ${url} ${JSON.stringify(b).slice(0, 70)} answers JSON (status ${r.status})`, r.isJson && r.status > 0 && r.status !== 500, r.text.slice(0, 120));
    }
  }
  for (const [url, raw] of [['/api/assess', '[]'], ['/api/analyze', '[1]'], ['/api/explain', '[]'], ['/api/chat', '[]'], ['/api/tts', '[]'], ['/api/generate', '[]']]) {
    const r = await probe(`POST ${url} body ${raw}`, 'POST', url, raw, { raw: true });
    if (!r.died) check(`POST ${url} array body ${raw} answers JSON (status ${r.status})`, r.isJson && r.status !== 500, r.text.slice(0, 120));
  }

  section('objects that cannot be turned into a string (no token needed for the OTP endpoints)');
  for (const [url, raw, anon] of [['/api/auth/otp/send', '{"mobile":{"toString":1}}', true], ['/api/auth/otp/verify', '{"mobile":"9876543210","code":{"toString":1}}', true], ['/api/auth/otp/verify', '{"mobile":{"toString":1},"code":"123456"}', true], ['/api/tts', '{"text":{"toString":1},"lang":"en"}', false], ['/api/auth/profile', '{"name":{"toString":1}}', false], ['/api/generate', '{"system":{"toString":1}}', false], ['/api/chat', '{"messages":[{"content":{"toString":1}}]}', false], ['/api/stt', '{"prompt":{"toString":1}}', false]]) {
    const r = await probe(`${anon ? 'UNAUTHENTICATED ' : ''}POST ${url} ${raw}`, 'POST', url, raw, { raw: true, anon });
    if (!r.died) check(`${anon ? 'UNAUTHENTICATED ' : ''}POST ${url} ${raw} answers JSON (status ${r.status})`, r.isJson && r.status !== 500, r.text.slice(0, 120));
  }

  section('fallbacks are honest without an AI key');
  {
    const c = await post(A, '/api/chat', { messages: [{ role: 'user', content: 'hello there' }], profile: { learnLang: 'en' } });
    check('/api/chat without a model is flagged degraded', c.json.degraded === true && c.json.correction === null && c.json.teach === null, c.text.slice(0, 160));
    info(`/api/chat degraded body carries error text: ${JSON.stringify(c.json.error)}`);
    const an = await post(A, '/api/analyze', { transcript: [{ role: 'user', content: 'i am going to the market today because my mother asked me to buy vegetables' }], seconds: 90 });
    check('/api/analyze without a model: degraded, no scores', an.json.degraded === true && an.json.fluency === undefined && an.json.grammar === undefined && an.json.pronunciation === undefined && an.json.summary === undefined, an.text);
    const short = await post(A, '/api/analyze', { transcript: [{ role: 'user', content: 'hi' }], seconds: 5 });
    check('/api/analyze too short: tooShort, no scores', short.json.tooShort === true && short.json.fluency === undefined, short.text);
    const as = await post(A, '/api/assess', { transcript: [{ role: 'user', content: 'hello' }] });
    check('/api/assess without a model: { degraded: true } only', JSON.stringify(as.json) === '{"degraded":true}', as.text);
    const ex = await post(A, '/api/explain', { correction: { wrong: 'I goed', right: 'I went', note: 'past tense' } });
    check('/api/explain without a model is flagged degraded', ex.json.degraded === true, ex.text);
    const ge = await post(A, '/api/generate', { system: 'x', user: 'y' });
    check('/api/generate without a model: ok false, data null', ge.json.ok === false && ge.json.data === null, ge.text);
    const tts = await post(A, '/api/tts', { text: 'hello', lang: 'en' });
    check('/api/tts without Mithi: 502/503 with fallback flag', [502, 503].includes(tts.status) && tts.json.fallback === true, `${tts.status} ${tts.text}`);
    info(`/api/tts error text sent to the client: ${JSON.stringify(tts.json.error)}`);
    const stt = await http(A, 'POST', '/api/stt', undefined);
    check('/api/stt without a key: 503 JSON', stt.status === 503 && stt.isJson, `${stt.status} ${stt.text}`);
    const an2 = await post(A, '/api/analyze', { transcript: [{ role: 'user', content: 'a b c d e f g h i j k l' }], seconds: 1e308 });
    check('/api/analyze wpm is a finite number for seconds 1e308', Number.isFinite(an2.json.wpm), an2.text);
  }

  section('community + progress endpoints: wrong types and prototype-pollution keys');
  const polluted = '{"__proto__":{"polluted":"yes","adult":true,"username":"Hacked11"},"constructor":{"prototype":{"polluted":"yes"}}}';
  for (const url of ['/api/me', '/api/blocks', '/api/blocks/remove', '/api/reports', '/api/calls/feedback', '/api/progress/start', '/api/progress/event', '/api/progress/import', '/api/plan/refresh', '/api/plan/done', '/api/auth/profile', '/api/auth/otp/send', '/api/auth/otp/verify']) {
    for (const raw of [polluted, '[]', '[[]]', '"str"', '5', 'null', 'true', '{"uid":{"$gt":""}}', '{"uid":["a"],"callId":{},"reason":[],"rating":{}}', '{"id":{"length":5},"kind":"quiz"}', '{"privacy":[],"interests":{"0":"a","length":1},"username":["Abc123"]}', '{"profile":{"interests":"x","goals":{"length":3},"level":[],"__proto__":{"x":1}}}', '{"mobile":{"a":1},"code":["1"],"name":{"toString":1}}']) {
      const r = await probe(`POST ${url} ${raw.slice(0, 60)}`, 'POST', url, raw, { raw: true });
      if (!r.died && (r.status === 500 || !r.isJson)) check(`POST ${url} ${raw.slice(0, 60)} does not 500 / answers JSON`, false, `${r.status} ${r.text.slice(0, 120)}`);
    }
  }
  check('no prototype pollution after hostile bodies (server answers stay clean)', (await get(A, '/api/me')).json.polluted === undefined && (await get(A, '/api/progress')).json.polluted === undefined);
  const meA = (await get(A, '/api/me')).json;
  check('__proto__ body did not set username / adult', meA.username === '' && meA.adult === false, meA);

  section('real name field: types');
  {
    await post(B, '/api/auth/profile', { name: { a: 1 } });
    const n1 = (await get(B, '/api/auth/me')).json.user?.name;
    check('POST /api/auth/profile {name:{...}} is refused or ignored (name is a string)', n1 !== '[object Object]', `name stored as ${JSON.stringify(n1)}`);
    await post(B, '/api/auth/profile', { name: ['Zed', 'Q'] });
    const n2 = (await get(B, '/api/auth/me')).json.user?.name;
    check('POST /api/auth/profile {name:[...]} is refused or ignored', n2 !== 'Zed,Q', `name stored as ${JSON.stringify(n2)}`);
    await post(B, '/api/auth/profile', { name: 12345 });
    info(`name after {name:12345}: ${JSON.stringify((await get(B, '/api/auth/me')).json.user?.name)}`);
  }

  section('every error is JSON { error: CODE } (CONTRACT-V4 section 2)');
  {
    const nf = await get(A, '/api/does-not-exist');
    check('unknown /api route answers JSON', nf.isJson && nf.status === 404, `${nf.status} ${nf.ctype} ${nf.text.slice(0, 90).replace(/\n/g, ' ')}`);
    const nf2 = await post(A, '/api/me/extra', {});
    check('unknown POST /api route answers JSON', nf2.isJson && nf2.status === 404, `${nf2.status} ${nf2.ctype} ${nf2.text.slice(0, 90).replace(/\n/g, ' ')}`);
    const put = await http(A, 'PUT', '/api/me', { adult: true });
    check('PUT /api/me answers JSON', put.isJson, `${put.status} ${put.text.slice(0, 90).replace(/\n/g, ' ')}`);
    const uri = await get(A, '/api/%E0%A4%A');
    check('malformed URL escape answers JSON', uri.isJson, `${uri.status} ${uri.text.slice(0, 90)}`);
    const cs = await http(A, 'POST', '/api/me', '{"adult":true}', { raw: true, headers: { 'Content-Type': 'application/json; charset=klingon' } });
    check('unsupported charset answers 4xx, not 500 SERVER', cs.status >= 400 && cs.status < 500, `${cs.status} ${cs.text}`);
    const enc = await http(A, 'POST', '/api/me', '{"adult":true}', { raw: true, headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'bogus' } });
    check('unsupported content-encoding answers 4xx, not 500 SERVER', enc.status >= 400 && enc.status < 500, `${enc.status} ${enc.text}`);
    const deep = await http(A, 'POST', '/api/me', '['.repeat(200000) + ']'.repeat(200000), { raw: true });
    check('200000-deep JSON is answered as JSON (no crash)', deep.isJson && deep.status !== 500, `${deep.status} ${deep.text.slice(0, 80)}`);
    check('server alive after deep JSON', await srv.alive());
    const big = await http(A, 'POST', '/api/me', JSON.stringify({ interests: ['x'.repeat(1900000)] }), { raw: true });
    check('1.9 MB interest string is accepted and cut to 32 chars', big.status === 200 && big.json.interests?.[0]?.length === 32, `${big.status} ${big.text.slice(0, 80)}`);
    const txt = await http(A, 'POST', '/api/me', 'adult=true', { raw: true, headers: { 'Content-Type': 'text/plain' } });
    check('text/plain body does not 500', txt.status !== 500 && txt.isJson, `${txt.status} ${txt.text.slice(0, 80)}`);
    // multipart with the wrong field name on /api/stt
    const fd = new FormData(); fd.append('file', new Blob([Buffer.alloc(100)]), 'a.webm');
    const r = await fetch(BASE + '/api/stt', { method: 'POST', headers: { Authorization: `Bearer ${A.token}` }, body: fd });
    const t = await r.text();
    // this instance has no speech-to-text key: the upload is refused before it is read (503 STT_OFF). With a key the
    // wrong field name answers 400 BAD_REQUEST (checked in qa/v5-backend-fuzz.mjs, which starts an instance with a dummy key).
    check('multipart with an unexpected file field answers 4xx (or 503 STT_OFF when speech-to-text is off), not 500 SERVER', (r.status >= 400 && r.status < 500) || (r.status === 503 && /STT_OFF/.test(t)), `${r.status} ${t}`);
    check('server alive after multipart', await srv.alive());
  }

  section('result');
  check('no request killed the API process', deaths.length === 0, `${deaths.length} request(s) killed it`);
  for (const d of deaths) info(`KILLED BY: ${d.method} ${d.url} ${JSON.stringify(d.body)} -> exit ${d.exit} :: ${d.tail}`);
  const c = readJson(data, 'community.json');
  check('community.json still parses after the run', c && typeof c === 'object');
} finally { await srv.stop(); }
process.exit(summary().failed ? 1 : 0);
