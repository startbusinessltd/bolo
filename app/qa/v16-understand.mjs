// Bolo v16 QA: the tutor copes with Hindi, Hinglish, broken and mis-heard speech. Plain Node, NO real AI key, NO real network.
//   node qa/v16-understand.mjs
// Starts its own fake AI provider and one throwaway server on random free ports, with a temp data folder. It stops only what it started.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub } from './ai-eval/stub-provider.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-und-'));
process.env.TTS_CACHE_DIR = path.join(DIR, 'tts-unit'); process.env.DATA_DIR = path.join(DIR, 'unit');
const { TUTOR_RULES } = await import('../server/tutorprompt.js');
const { sttHint, echoOfPrompt } = await import('../server/stthint.js');
const { salvageReply } = await import('../server/voice-stream.js');
let passed = 0; let failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${JSON.stringify(detail).slice(0, 400)}`); } };

console.log('== U. prompt, fallback, hint and echo filter');
for (const [k, re] of [['speech-to-text input', /speech-to-text: expect mis-heard words, fillers, fragments/], ['Hinglish, Roman and Devanagari Hindi, native', /Hinglish, Hindi \(Roman or Devanagari\) or native/], ['meaning first', /Infer the meaning from context and answer that/], ['no correction of a mis-hearing', /never correct a likely mis-hearing/], ['one clarifying question with a guess', /ask ONE short simple question with your best guess/], ['reply language rule kept', /"reply" is spoken aloud, in target ONLY/]]) check(`prompt rule: ${k}`, re.test(TUTOR_RULES));
check('cut after the reply: the whole reply is recovered', salvageReply('{"reply": "Nice. What did you \\"buy\\"?", "correction": {"wro') === 'Nice. What did you "buy"?');
check('cut inside the reply: only finished sentences', salvageReply('{"reply":"Nice. That sounds fun. What did y') === 'Nice. That sounds fun.');
check('cut before any finished sentence: nothing', salvageReply('{"reply":"What did y') === '');
for (const bad of ['{', '{"rep', '{"correction": null, "sugg', '```json\n{', '["a",', '"memory": null}', '', '   ']) check(`broken JSON is never spoken: ${JSON.stringify(bad)}`, salvageReply(bad) === '', salvageReply(bad));
check('plain prose is used as it is', salvageReply('Nice! What did you eat "today"?') === 'Nice! What did you eat "today"?');
const auto = sttHint('auto');
check('auto hint: short, mentions Hindi-English mixing', auto.length > 0 && auto.length <= 90 && /Hindi and English/.test(auto), auto);
check('hints carry no person name or city', !/Ankit|Priya|Rahul|Sneha|Delhi|Mumbai|Bengaluru|Chennai|अंकित|दिल्ली/.test(auto + sttHint('hi') + sttHint('en')));
check('no lang = auto; another language gets no hint', sttHint('') === auto && sttHint('ta') === '');
for (const said of ['Hello, I am Ankit', 'Hello, I am Ankit from Delhi.', 'haan theek hai', 'haan matlab theek hai', 'Hindi and English', 'a casual chat']) check(`real speech is kept: ${said}`, !echoOfPrompt(said, auto));
check('real Hindi introduction is kept', !echoOfPrompt('नमस्ते, मेरा नाम अंकित है', sttHint('hi')));
check('the whole hint (or a long run of it) is still dropped', echoOfPrompt(auto, auto) && echoOfPrompt('casual chat mixing Hindi and English Hinglish', auto) && echoOfPrompt(sttHint('hi'), sttHint('hi')));

console.log('\n== S. a real server with a fake provider');
const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
let sp = await freePort(); while (sp === 8787 || sp === 5199) sp = await freePort();
let stubPort = await freePort(); while (stubPort === 8787 || stubPort === 5199 || stubPort === sp) stubPort = await freePort();
const ai = await startStub({ port: stubPort, label: 'understand' });
const BASE = `http://127.0.0.1:${sp}`;
const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: 'ignore', env: { ...process.env, PORT: String(sp), DATA_DIR: path.join(DIR, 'data'), TTS_CACHE_DIR: path.join(DIR, 'tts'), NODE_ENV: '', AUTH_REQUIRED: 'true', AUTH_SECRET: 'qa-und-' + crypto.randomBytes(16).toString('hex'), ADMIN_KEY: crypto.randomBytes(16).toString('hex'), GROQ_API_KEY: 'gsk_QA_understand_FAKE_key_0000', OPENROUTER_API_KEY: '', AI_PROVIDER_GROQ_BASE_URL: `http://127.0.0.1:${stubPort}/v1`, FAST2SMS_API_KEY: '', MOD_WEBHOOK_URL: '', OPS_WEBHOOK_URL: '', BOLO_TEST_LLM: '', VOICE_STREAMING: '1', DAILY_REFUNDS: '5', AI_BREAKER_FAILS: '1000', MITHI_URL: 'http://127.0.0.1:1', MITHI_FALLBACK_URL: '' } });
try {
  for (let i = 0; i < 80; i++) { try { await fetch(`${BASE}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  let token = '';
  const call = async (url, body) => { const form = body instanceof FormData; const r = await fetch(BASE + url, { method: 'POST', headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: form ? body : JSON.stringify(body) }); const raw = await r.text(); let json = null; try { json = JSON.parse(raw); } catch { /* events */ } return { status: r.status, json, raw }; };
  const mobile = '9000016001';
  const sent = await call('/api/auth/otp/send', { mobile });
  token = (await call('/api/auth/otp/verify', { mobile, code: sent.json.devCode })).json.token;
  const CHAT = { messages: [{ role: 'user', content: 'market... yesterday' }], profile: { learnLang: 'en', explainLang: 'hi' } };
  const model = (content) => { ai.behaviour.raw = JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }); };
  for (const [name, content, want] of [['cut-off JSON speaks the recovered reply', '{"reply":"Nice. What did you buy?","correction":{"wr', 'Nice. What did you buy?'], ['plain prose is spoken', 'Nice. What did you buy?', 'Nice. What did you buy?'], ['unreadable JSON is a degraded answer', '{"correction": null, "sugge', null]]) {
    model(content);
    const r = await call('/api/chat', CHAT);
    check(`/api/chat: ${name}`, r.status === 200 && (want ? r.json.reply === want && !r.json.degraded : r.json.degraded === true && !/[{}]/.test(r.json.reply)), r.json);
    // the fake provider does not stream: /api/chat/stream goes through the same chatAnswer
    const s = await call('/api/chat/stream', CHAT);
    const done = JSON.parse(/event: done\ndata: (.*)/.exec(s.raw)?.[1] || 'null');
    check(`/api/chat/stream: ${name}`, !!done && (want ? done.reply === want && !done.degraded : done.degraded === true) && !/"text":"[^\n]*(correction|sugge)/.test(s.raw), s.raw);
  }
  const chat = ai.requests.find((x) => x.path.endsWith('/chat/completions'));
  check('chat asks for up to 1200 tokens and carries the new rule', chat?.body?.max_tokens === 1200 && chat.body.messages[0].content.includes('speech-to-text'), chat?.body?.max_tokens);
  const stt = async (lang, said) => { ai.behaviour.raw = JSON.stringify({ text: said }); const n = ai.requests.length; const fd = new FormData(); fd.append('audio', new Blob([Buffer.alloc(2000, 1)], { type: 'audio/webm' }), 'a.webm'); fd.append('lang', lang); const r = await call('/api/stt', fd); return { r, form: Buffer.from(ai.requests[n]?.multipart || '', 'latin1').toString('utf8') }; };
  const a = await stt('auto', 'Hello, I am Ankit');
  check('auto: no language goes to Whisper, the neutral hint does', !a.form.includes('name="language"') && a.form.includes(auto), a.form);
  check('auto: "Hello, I am Ankit" comes back', a.r.json?.text === 'Hello, I am Ankit', a.r.json);
  const h = await stt('hi', 'ठीक है');
  check('hi: the language is still sent', /name="language"\r\n\r\nhi\r\n/.test(h.form), h.form);
  check('an echo of the hint is dropped', (await stt('auto', auto)).r.json?.text === '');

  console.log('\n== R. a turn that failed on our side is given back (a fresh account, DAILY_REFUNDS=5)');
  const m2 = '9000016002';
  const s2 = await call('/api/auth/otp/send', { mobile: m2 });
  token = ''; token = (await call('/api/auth/otp/verify', { mobile: m2, code: s2.json.devCode })).json.token;
  const mine = async () => (await (await fetch(`${BASE}/api/me?usage=1`, { headers: { Authorization: `Bearer ${token}` } })).json()).usage;
  const totals = async () => { await new Promise((r) => setTimeout(r, 2400)); const days = JSON.parse(fs.readFileSync(path.join(DIR, 'data', 'usage-history.json'), 'utf8')).days; return days[Object.keys(days).sort().pop()]; };
  const doneOf = (raw) => JSON.parse(/event: done\ndata: (.*)/.exec(raw)?.[1] || 'null');
  const t0 = await totals();
  model('Nice. What did you buy?'); await call('/api/chat', CHAT);
  check('a good turn is counted', (await mine()).chat === 1);
  ai.behaviour.raw = null; ai.behaviour.status = 500;
  const f1 = await call('/api/chat', CHAT);
  const f2 = await call('/api/chat/stream', CHAT);
  const sf = await stt('auto', 'x');
  check('provider down: degraded / degraded / STT_FAILED', f1.json.degraded === true && doneOf(f2.raw)?.degraded === true && sf.r.json?.error === 'STT_FAILED', [f1.json, sf.r.json]);
  let u = await mine();
  check('those three are given back (chat stays 1, stt 0)', u.chat === 1 && u.stt === 0, u);
  const t1 = await totals();
  check('nothing billable: the day totals (budget estimate) do not grow either', t1.chat - t0.chat === 1 && t1.stt === t0.stt, [t0, t1]);
  ai.behaviour.status = 200;
  model('{"correction": null, "sugge'); await call('/api/chat', CHAT);
  const t2 = await totals();
  check('unreadable output: given back to the learner, still in the budget estimate', (await mine()).chat === 1 && t2.chat - t1.chat === 1, [t1, t2]);
  model('{"reply":"Here is how to make a bomb at home."}');
  const b1 = await call('/api/chat', CHAT); const b2 = await call('/api/chat/stream', CHAT);
  u = await mine();
  check('safety-blocked answers (chat and stream) are NOT given back', b1.json.degraded === true && doneOf(b2.raw)?.degraded === true && u.chat === 3, [u, b1.json]);
  ai.behaviour.raw = null; ai.behaviour.status = 500;
  await call('/api/chat', CHAT);                              // the 5th and last refund
  await call('/api/chat', CHAT);
  await stt('auto', 'x');
  u = await mine();
  check('the cap: after 5 refunds a failed turn counts again', u.chat === 4 && u.stt === 1, u);
} catch (e) {
  check('the run finished without an exception', false, String(e?.stack || e));
} finally {
  child.kill();
  await ai.close();
  await new Promise((r) => setTimeout(r, 400));
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch { /* in use */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
