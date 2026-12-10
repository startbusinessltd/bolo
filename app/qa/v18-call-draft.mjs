// Voice talk: crash-safe call draft (src/lib/callDraft.ts), honest call time (src/lib/callTime.ts) and the "understand"
// evaluation cases against the stub tutor. Offline: no servers on fixed ports, no network, no browser.
// Run: node qa/v18-call-draft.mjs
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { startStub } from './ai-eval/stub-provider.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v18-'));
const load = async (name) => {
  const out = path.join(tmp, `${name}.mjs`);
  fs.writeFileSync(out, ts.transpileModule(fs.readFileSync(path.join(APP, `src/lib/${name}.ts`), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText);
  return import(pathToFileURL(out).href);
};
const D = await load('callDraft');
const { createWaits, STALL_MS } = await load('callTime');

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${JSON.stringify(detail)?.slice(0, 300)}`); } };

console.log('== T. call time');
let now = 0;
const w = createWaits(() => now);
check('nothing pending: time counts', !w.stalled());
let done = w.begin();
now = STALL_MS; check('normal thinking time counts', !w.stalled());
now = STALL_MS + 1; check('a long dead wait does not count', w.stalled());
done(); check('the answer arrives: counting again', !w.stalled());
now = 0; w.begin('tts'); done = w.begin(); now = 20000; w.clear('tts');
check('stopping speech leaves the other request waited for', w.stalled());
done(); check('...until it answers', !w.stalled());
now = 0; done = w.begin(); now = 20000; w.clear(); done();
check('an abandoned request does not stop the clock', !w.stalled());

console.log('\n== D. call draft');
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), size: () => m.size }; };
const me = D.ownerKey({ token: 't', phone: '9000000001', uid: '' });
const other = D.ownerKey({ token: 't', phone: '9000000002', uid: '' });
check('owner: a hash, different per account, empty when signed out', me && other && me !== other && !me.includes('9000') && D.ownerKey({ token: '', phone: '9000000001', uid: 'u' }) === '' && D.ownerKey({ token: 't', phone: '', uid: '' }) === '', { me, other });
check('the draft key is wiped by clearAccount (bolo- prefix, not the store)', D.DRAFT_KEY.startsWith('bolo-') && D.DRAFT_KEY !== 'bolo-v1');
const turns = [{ role: 'assistant', content: 'Hi' }, { role: 'user', content: 'I goed home', correction: { wrong: 'I goed', right: 'I went', note: 'n' } }, { role: 'assistant', content: 'Nice' }];
const draft = (p = {}) => ({ id: '111', owner: me, date: 5000, seconds: 90, companionId: 'kai', topic: 'Free talk', kind: 'chat', transcript: turns, ...p });
/** A draft left in storage by an app that was then killed (written by another run, so it is not the "running" one). */
const left = (p) => { const s = mem(); s.setItem(D.DRAFT_KEY, JSON.stringify(draft(p))); return s; };
const recover = (store, owner = me, sessions = []) => { const added = []; const ok = D.recoverDraft({ owner, sessions, store, add: (x) => added.push(x) }); return { ok, added }; };

let s = left();
let r = recover(s);
const want = D.talkSession(draft(), turns, 90, 5000);
check('a left-over call is saved like an ended one (same fields and XP)', r.ok && JSON.stringify(r.added) === JSON.stringify([want]) && want.xp === 18 && want.id === '111', r);
check('...and only once', recover(s).added.length === 0 && s.size() === 0);
check('already in history: not added again', recover(left(), me, [{ id: '111' }]).added.length === 0);
s = left(); r = recover(s, other);
check('another account: never added, draft removed', !r.added.length && s.size() === 0, r);
s = left(); r = recover(s, '');
check('signed out: nothing added, decided later', !r.added.length && s.size() === 1);
for (const [name, t] of [['no learner speech', [turns[0]]], ['a line that never got an answer', turns.slice(0, 2)]]) { s = left({ transcript: t }); r = recover(s); check(`${name}: ignored and removed`, !r.added.length && s.size() === 0, r); }
s = mem(); s.setItem(D.DRAFT_KEY, '{oops'); r = recover(s);
check('a damaged draft is removed', !r.added.length && s.size() === 0);
check('under 30 seconds: no XP', recover(left({ seconds: 12 })).added[0]?.xp === 0);
check('role-play keeps scenario and missions', JSON.stringify(recover(left({ kind: 'scenario', scenario: 'cafe', missions: [true, false] })).added[0]?.missions) === '[true,false]');
s = mem(); D.saveDraft(draft({ transcript: [turns[0]] }), s); check('nothing is written before the learner speaks', s.size() === 0);
D.saveDraft(draft({ owner: '' }), s); check('nothing is written without an account', s.size() === 0);
D.saveDraft(draft(), s);
check('the running call is not treated as a left-over', recover(s).added.length === 0 && s.size() === 1);
D.clearDraft(s); check('a normal end clears it', s.size() === 0);
const long = Array.from({ length: 500 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', content: `${i} ${'x'.repeat(i % 100 === 0 ? 9000 : 600)}` }));
s = mem(); D.saveDraft(draft({ transcript: long }), s);
const raw = s.getItem(D.DRAFT_KEY); const kept = D.readDraft(s).transcript;
check('the draft is capped and keeps the newest turns', raw.length < D.DRAFT_CHARS + 2000 && kept.length <= D.DRAFT_TURNS && kept.at(-1).content.startsWith('499 '), { len: raw.length, n: kept.length });
D.clearDraft(s);
check('full storage never throws', (() => { try { D.saveDraft(draft(), { getItem: () => null, setItem: () => { throw new Error('full'); }, removeItem: () => {} }); D.clearDraft(mem()); return true; } catch { return false; } })());

console.log('\n== E. "understand" cases against the stub tutor');
const cases = JSON.parse(fs.readFileSync(path.join(APP, 'qa/ai-eval/cases/understand.json'), 'utf8')).cases;
const freePort = () => new Promise((res) => { const x = net.createServer(); x.listen(0, '127.0.0.1', () => { const { port } = x.address(); x.close(() => res(port)); }); });
let port = await freePort(); while (port === 8787 || port === 5199) port = await freePort();
const stub = await startStub({ port });
try {
  for (const c of cases) {
    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'system', content: 'The learner is practising spoken English. Their native language is Hindi.' }, ...c.request.body.messages] }) });
    const reply = JSON.parse((await res.json()).choices[0].message.content).reply;
    const words = c.checks.find((x) => x.t === 'anyOf').words;
    check(`${c.id}: the stub answer shows the meaning was picked up`, words.some((x) => reply.toLowerCase().includes(x)) && reply.endsWith('?'), reply);
  }
} finally { await stub.close(); }

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
