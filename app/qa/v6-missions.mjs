// Bolo v6 QA: scenario missions judged by the tutor (POST /api/chat `missions` / `missionsDone`). Plain Node, no dependency.
// Start your own API with the test model:
//   BOLO_TEST_LLM=stub PORT=8871 DATA_DIR=<fresh folder> node server/index.js
// Then: node qa/v6-missions.mjs      (BOLO_URL overrides http://127.0.0.1:8871)
// Optional: BOLO_URL_DEGRADED=http://127.0.0.1:8873 points at a second server started WITHOUT the stub (no AI keys) to prove
// that a degraded answer never carries missionsDone.
import { cleanMissions, cleanPrior, missionPrompt, normaliseDone } from '../server/missions.js';

const BASE = (process.env.BOLO_URL || 'http://127.0.0.1:8871').replace(/\/$/, '');
const DEG = (process.env.BOLO_URL_DEGRADED || '').replace(/\/$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300)}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function call(base, token, method, url, body) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json };
}
async function signIn(base, mobile) {
  let s;
  for (let i = 0; i < 3; i++) {
    s = await call(base, '', 'POST', '/api/auth/otp/send', { mobile });
    if (s.status !== 429) break;
    await sleep(((s.json.retryIn || 30) + 1) * 1000);
  }
  if (!s.json.devCode) throw new Error(`no devCode for ${mobile} (status ${s.status}); is the API in dev mode?`);
  const v = await call(base, '', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}
const mobile = String(9000071000 + (Date.now() % 900));
const M = ['Order a drink', 'Ask the price', 'Ask for the bill'];

// ---------------------------------------------------------------- pure helper cases (no server, no model)
check('unit: cleanMissions keeps good strings', same(cleanMissions(['a', ' b  c ']), ['a', 'b c']));
check('unit: cleanMissions cuts to 120 chars', cleanMissions(['x'.repeat(300)])[0].length === 120);
check('unit: cleanMissions trims to 6 items', cleanMissions(['1', '2', '3', '4', '5', '6', '7', '8']).length === 6);
check('unit: cleanMissions rejects a non-string item', cleanMissions(['a', 5]) === null && cleanMissions(['a', null]) === null && cleanMissions([{}]) === null);
check('unit: cleanMissions rejects empty / non-array', cleanMissions([]) === null && cleanMissions('a') === null && cleanMissions({ 0: 'a' }) === null && cleanMissions(undefined) === null && cleanMissions(['  ']) === null);
check('unit: cleanPrior accepts matching booleans', same(cleanPrior([true, false, true], 3), [true, false, true]));
check('unit: cleanPrior wrong length / type -> all false', same(cleanPrior([true], 3), [false, false, false]) && same(cleanPrior(['true', 1, 0], 3), [false, false, false]) && same(cleanPrior(undefined, 2), [false, false]));
check('unit: normaliseDone valid answer', same(normaliseDone([true, false, false], 3, [false, false, false]), [true, false, false]));
check('unit: normaliseDone never un-does', same(normaliseDone([false, false, true], 3, [true, false, false]), [true, false, true]));
check('unit: normaliseDone wrong length -> null', normaliseDone([true], 3, [false, false, false]) === null && normaliseDone([true, true, true, true], 3, []) === null);
check('unit: normaliseDone wrong types -> null', normaliseDone('yes', 3, []) === null && normaliseDone([true, 'x', false], 3, []) === null && normaliseDone([1, 0, 1], 3, []) === null && normaliseDone(null, 3, []) === null && normaliseDone({ 0: true }, 1, []) === null);
const mp = missionPrompt(M, [true, false, false]);
check('unit: missionPrompt lists missions, marks done ones, asks for the field', mp.includes('1. Order a drink [ALREADY DONE]') && mp.includes('2. Ask the price [not done yet]') && mp.includes('"missionsDone"') && mp.includes('exactly 3'));
check('unit: missionPrompt says the tutor doing it does not count', /tutor\) said or did it for them, it does NOT count/.test(mp) && /close but wrong/.test(mp));

// ---------------------------------------------------------------- the route, with the stub model
let tok;
try { tok = await signIn(BASE, mobile); } catch (e) { console.log(`FAIL  sign-in -> ${e.message}`); process.exit(1); }
const chat = (text, extra = {}) => call(BASE, tok, 'POST', '/api/chat', { messages: [{ role: 'user', content: text }], companion: { name: 'Kai' }, profile: {}, mode: 'scenario', context: '', ...extra });

let r = await chat('[[done:1,0,0]] one coffee please', { missions: M, missionsDone: [false, false, false] });
check('valid answer is applied', r.status === 200 && same(r.json.missionsDone, [true, false, false]), r.json);
check('the rest of the reply is unchanged in shape', typeof r.json.reply === 'string' && Array.isArray(r.json.suggestions) && 'correction' in r.json && 'newWords' in r.json && 'memory' in r.json && !r.json.degraded, r.json);

r = await chat('[[done:0,1,0]] how much', { missions: M, missionsDone: [true, false, false] });
check('an already done mission is never un-done', same(r.json.missionsDone, [true, true, false]), r.json);
r = await chat('[[done:0,0,0]] hmm', { missions: M, missionsDone: [true, true, false] });
check('model says all false, earlier ticks stay', same(r.json.missionsDone, [true, true, false]), r.json);

r = await chat('[[done:1,1,1]] the bill please', { missions: M, missionsDone: [true, true, false] });
check('all done is reported', same(r.json.missionsDone, [true, true, true]), r.json);

for (const [label, text] of [['malformed (string)', '[[bad]] x'], ['wrong length (model)', '[[short]] x'], ['mixed types', '[[mixed]] x'], ['field absent', 'hello there']]) {
  r = await chat(text, { missions: M, missionsDone: [false, false, false] });
  check(`model answer ${label}: ignored, no missionsDone, normal reply`, r.status === 200 && !('missionsDone' in r.json) && typeof r.json.reply === 'string' && !r.json.degraded, r.json);
}
r = await chat('[[done:1,0]] two only', { missions: M, missionsDone: [false, false, false] });
check('model answer with 2 booleans for 3 missions: ignored', !('missionsDone' in r.json), r.json);

// the request side
r = await chat('[[done:1,0,0]] x', { missions: M, missionsDone: [true, false] });
check('client missionsDone of the wrong length counts as nothing done (reply still valid)', r.status === 200 && same(r.json.missionsDone, [true, false, false]), r.json);
r = await chat('[[done:0,0,0]] x', { missions: M, missionsDone: 'yes' });
check('client missionsDone of the wrong type counts as nothing done', r.status === 200 && same(r.json.missionsDone, [false, false, false]), r.json);
r = await chat('[[done:1,0,0]] x', { missions: M });
check('missionsDone omitted by the client is fine', r.status === 200 && same(r.json.missionsDone, [true, false, false]), r.json);
r = await chat('[[done:1,0,0]] x', { missions: 'Order a drink' });
check('missions of the wrong type: plain chat turn, no field', r.status === 200 && !('missionsDone' in r.json) && typeof r.json.reply === 'string', r.json);
r = await chat('[[done:1,0,0]] x', { missions: ['ok', 5, {}] });
check('missions with bad item types: plain chat turn, no field', r.status === 200 && !('missionsDone' in r.json), r.json);
r = await chat('[[done:1,0,0,0,0,0,0,0]] x', { missions: ['1', '2', '3', '4', '5', '6', '7', '8'], missionsDone: [] });
check('more than 6 missions are trimmed to 6', r.status === 200 && Array.isArray(r.json.missionsDone) ? r.json.missionsDone.length === 0 : r.status === 200 && !('missionsDone' in r.json), r.json);
r = await chat('[[done:1,0,0,0,0,0]] x', { missions: ['1', '2', '3', '4', '5', '6', '7', '8'] });
check('6 booleans for 8 sent missions are accepted as the trimmed 6', r.status === 200 && same(r.json.missionsDone, [true, false, false, false, false, false]), r.json);
r = await chat('[[done:1]] x', { missions: ['y'.repeat(5000)] });
check('a 5000-character mission is cut, request still works', r.status === 200 && same(r.json.missionsDone, [true]), r.json);
r = await chat('[[done:1,0,0]] x', {});
check('no missions sent: no missionsDone in the reply', r.status === 200 && !('missionsDone' in r.json), r.json);
r = await call(BASE, tok, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'hi' }], missions: null, missionsDone: [[]] });
check('null missions / odd missionsDone do not crash', r.status === 200, r);
r = await call(BASE, tok, 'POST', '/api/chat', { messages: [{ role: 'user', content: '[[done:1,0,0]]' }], missions: M, missionsDone: [{ a: 1 }, null, 'x'] });
check('array of junk as missionsDone does not crash', r.status === 200 && same(r.json.missionsDone, [true, false, false]), r);

// ---------------------------------------------------------------- degraded (no AI): never invents progress
if (DEG) {
  const t2 = await signIn(DEG, mobile + '1'.slice(0, 0));
  const d = await call(DEG, t2, 'POST', '/api/chat', { messages: [{ role: 'user', content: '[[done:1,1,1]] x' }], missions: M, missionsDone: [true, false, false], mode: 'scenario' });
  check('degraded server (no AI): degraded:true and NO missionsDone', d.status === 200 && d.json.degraded === true && !('missionsDone' in d.json), d);
} else console.log('SKIP  degraded check (set BOLO_URL_DEGRADED to a server started without BOLO_TEST_LLM)');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
