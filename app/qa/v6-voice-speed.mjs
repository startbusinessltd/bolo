// FEAT-001: how fast is one voice turn? "End of the learner's speech -> Kai's first sound", phase by phase, p50 / p95.
//
// Two ways to run it (plain Node 20+, no browser):
//
// 1) Stub mode (default): NO real AI. The script starts its own fake providers and two throwaway Bolo servers, only on ports 8840-8843,
//    with fresh temp data folders:  8840 fake Groq (chat with and without stream: true, plus Whisper)  8841 fake Mithi speech server
//    8842 Bolo with VOICE_STREAMING=0 (today's loop)  8843 Bolo with VOICE_STREAMING=1. Same fake delays for both. It prints the numbers
//    for both modes and runs the correctness checks (final answer identical, unsafe sentence blocked, allowance counted once, degraded
//    fallback, cancel on interrupt, no text in timing events, admin p50/p95 maths). Exit code 1 when a check fails.
//      node qa/v6-voice-speed.mjs                       (options: --turns 20, --ttft 450, --per-token 14, --stt-ms 380, --tts-ms 300)
//
// 2) Real server (staging, real keys): measures only, changes nothing on the server except normal use of the account's daily allowance
//    (per turn: 1 speech-to-text, 1 chat, 1-2 text-to-speech; plus 1 text-to-speech per scripted learner line, made once).
//      node qa/v6-voice-speed.mjs --base-url https://staging.example.com --token <session token> --turns 20 [--mode both|off|on] [--post-events]
//    The token: sign in on the web app, then in the browser console: JSON.parse(localStorage['bolo-v1']).state.token
//    --mode on needs VOICE_STREAMING=1 on that server. --post-events also sends each measured turn as a voice_turn event, so the admin
//    "Voice speed" card shows them.
//
// What is measured and what is modelled: there is no microphone here, so "waiting for the end of speech" is the configured wait
// (1800 ms today; with streaming the adaptive wait after clear speech, 1100 ms by default). Everything after it is real HTTP time:
// upload + speech-to-text, the tutor answer (whole JSON today, first streamed piece with streaming), and the first voice piece (WAV).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && i + 1 < args.length && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const flag = (n) => args.includes(`--${n}`);
const TURNS = Math.max(1, Number(arg('turns', 20)) || 20);
const STUB = !arg('base-url');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- numbers
export const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length))) - 1] : null);
const PH = [['silenceMs', 'wait for end of speech (modelled)'], ['sttMs', 'upload + speech to text'], ['replyMs', 'tutor answer (whole / first piece)'], ['ttsMs', 'first voice piece (WAV)'],
  ['firstAudioMs', 'END OF SPEECH -> FIRST AUDIO'], ['sttServerMs', '  server: speech-to-text provider'], ['ttftMs', '  server: model first token'], ['llmMs', '  server: model whole answer']];
function table(label, rows) {
  const out = [`\n${label} (${rows.length} turns)`, `  ${'phase'.padEnd(40)}${'p50'.padStart(8)}${'p95'.padStart(8)}`];
  const res = {};
  for (const [k, name] of PH) {
    const v = rows.map((r) => r[k]).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    res[k] = { n: v.length, p50: pct(v, 50), p95: pct(v, 95) };
    out.push(`  ${name.padEnd(40)}${(v.length ? `${pct(v, 50)}` : '-').padStart(8)}${(v.length ? `${pct(v, 95)}` : '-').padStart(8)}`);
  }
  const how = {}; for (const r of rows) if (r.ttsHow) how[r.ttsHow] = (how[r.ttsHow] || 0) + 1;
  if (Object.keys(how).length) out.push(`  first voice piece came from: ${Object.entries(how).map(([k, v]) => `${k} ${v}`).join(', ')} (synth/joined = made for this turn, memory/disk = cached)`);
  console.log(out.join('\n'));
  return res;
}

// ---------------------------------------------------------------- HTTP helpers
const timingOf = (r, name) => { const m = new RegExp(`${name};dur=(\\d+)`).exec(r.headers.get('server-timing') || ''); return m ? Number(m[1]) : undefined; };
function client(base, token) {
  const H = (extra = {}) => ({ ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra });
  return {
    base,
    async json(method, url, body, headers = {}) {
      const r = await fetch(base + url, { method, headers: H(body !== undefined ? { 'Content-Type': 'application/json', ...headers } : headers), body: body !== undefined ? JSON.stringify(body) : undefined });
      const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
      return { status: r.status, json, text, headers: r.headers };
    },
    async tts(text, lang = 'en', voice = 'anirban') {
      const t = performance.now();
      const r = await fetch(`${base}/api/tts`, { method: 'POST', headers: H({ 'Content-Type': 'application/json' }), body: JSON.stringify({ text, lang, voice }) });
      const buf = Buffer.from(await r.arrayBuffer());
      return { status: r.status, ms: performance.now() - t, buf, server: timingOf(r, 'tts'), how: (r.headers.get('x-tts') || '').split(';')[0] };
    },
    async stt(buf, lang = 'en') {
      const fd = new FormData(); fd.append('audio', new Blob([buf], { type: 'audio/wav' }), 'speech.wav'); fd.append('lang', lang);
      const t = performance.now();
      const r = await fetch(`${base}/api/stt`, { method: 'POST', headers: H(), body: fd });
      const j = await r.json().catch(() => null);
      return { status: r.status, ms: performance.now() - t, text: j?.text || '', server: timingOf(r, 'stt') };
    },
    /** POST /api/chat/stream. onPiece(text, msSinceStart). abortAfterPieces: stop reading after that many pieces (an interrupt). */
    async stream(body, { onPiece, abortAfterPieces } = {}) {
      const ac = new AbortController(); const t = performance.now();
      const r = await fetch(`${base}/api/chat/stream`, { method: 'POST', headers: H({ 'Content-Type': 'application/json' }), body: JSON.stringify(body), signal: ac.signal });
      if (!r.ok) return { status: r.status, json: await r.json().catch(() => null), pieces: [] };
      const pieces = []; let done = null; let meta = null; let buf = ''; const dec = new TextDecoder(); let firstAt = null; let aborted = false;
      try {
        for await (const chunk of r.body) {
          buf += dec.decode(chunk, { stream: true });
          for (let k = buf.indexOf('\n\n'); k >= 0; k = buf.indexOf('\n\n')) {
            const block = buf.slice(0, k); buf = buf.slice(k + 2);
            const ev = /^event: (.*)$/m.exec(block)?.[1]; const data = /^data: (.*)$/m.exec(block)?.[1];
            const j = data ? JSON.parse(data) : null;
            if (ev === 'piece') { if (firstAt === null) firstAt = performance.now() - t; pieces.push(j.text); onPiece?.(j.text, performance.now() - t); if (abortAfterPieces && pieces.length >= abortAfterPieces) { aborted = true; ac.abort(); break; } }
            else if (ev === 'meta') meta = j; else if (ev === 'done') done = j;
          }
        }
      } catch (e) { if (!aborted) throw e; }
      return { status: r.status, pieces, done, meta, firstAt, totalMs: performance.now() - t, type: r.headers.get('content-type') };
    },
  };
}

// The same pieces the app speaks (copy of chunkSpeech in server/tts.js and src/lib/voice.ts)
const wc = (x) => x.split(' ').length;
function chunkSpeech(text) {
  const clean = text.replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim(); if (!clean) return [];
  const out = [];
  for (const sn of clean.split(/(?<=[.!?।॥。！？])\s+/).filter(Boolean)) {
    const clauses = wc(sn) > 9 ? sn.split(/(?<=[,;:—])\s+/).filter(Boolean) : [sn]; let cur = '';
    for (const c of clauses) { if (!cur) cur = c; else if (wc(cur) < 4 || wc(cur) + wc(c) <= 9) cur = `${cur} ${c}`; else { out.push(cur); cur = c; } }
    if (cur) out.push(cur);
  }
  if (out.length > 1 && wc(out[0]) <= 4) return out;
  const m = out[0].match(/^(.{1,28}?[,!?.])\s+(.+)$/);
  if (m && wc(m[1]) <= 4 && wc(m[2]) >= 3) out.splice(0, 1, m[1], m[2]);
  return out;
}

const LINES = ['I go to market yesterday and buy some vegetables.', 'My favourite food is paneer butter masala.', 'I want to speak English in my office meetings.', 'Last weekend I watched a cricket match with my friends.', 'I am working in a bank since three years.'];
const COMPANION = { name: 'Kai', role: 'a friendly conversation buddy', personality: 'warm, funny, patient' };
const PROFILE = { name: 'Bench', learnLang: 'en', explainLang: 'hi', level: 'B1', goals: ['career'], interests: ['cricket'], memory: [] };
const bodyOf = (history) => ({ messages: history, companion: COMPANION, voice: 'anirban', profile: PROFILE, mode: 'chat', context: '' });

/**
 * One scripted turn. mode 'off' = today's loop (/api/chat whole JSON, then the first piece's voice); 'on' = /api/chat/stream, the first
 * piece's voice is asked the moment that piece arrives. Returns the phase times in ms.
 */
async function oneTurn(c, mode, audio, line, history, silenceMs) {
  const row = { silenceMs };
  const s = await c.stt(audio);
  if (s.status !== 200) throw new Error(`stt answered ${s.status}`);
  row.sttMs = Math.round(s.ms); row.sttServerMs = s.server;
  // stub mode: the scripted line (it carries the turn marker the fake model reads); real mode: what speech-to-text heard
  const msgs = [...history, { role: 'user', content: !STUB && s.text && s.text.length > 2 ? s.text : line }];
  if (mode === 'off') {
    const t = performance.now();
    const r = await c.json('POST', '/api/chat', bodyOf(msgs));
    row.replyMs = Math.round(performance.now() - t); row.llmMs = timingOf(r, 'llm');
    if (r.status !== 200 || !r.json?.reply) throw new Error(`chat answered ${r.status}`);
    row.degraded = r.json.degraded === true;
    const first = (r.json.chunks?.length ? r.json.chunks : chunkSpeech(r.json.reply))[0];
    const v = await c.tts(first);
    if (v.status !== 200) throw new Error(`tts answered ${v.status}`);
    row.ttsMs = Math.round(v.ms); row.ttsHow = v.how;
    row.reply = r.json.reply;
  } else {
    let ttsP = null; let firstAt = 0;
    const st = await c.stream(bodyOf(msgs), { onPiece: (p, at) => { if (!ttsP) { firstAt = at; ttsP = c.tts(p); } } });
    if (st.status !== 200) throw new Error(`stream answered ${st.status} ${JSON.stringify(st.json)}`);
    row.replyMs = Math.round(firstAt); row.ttftMs = st.meta?.ttftMs ?? undefined; row.llmMs = st.meta?.llmMs;
    row.degraded = st.done?.degraded === true;
    if (!ttsP && st.done?.reply) { firstAt = st.totalMs; row.replyMs = Math.round(firstAt); ttsP = c.tts(chunkSpeech(st.done.reply)[0]); }
    const v = await ttsP; if (v.status !== 200) throw new Error(`tts answered ${v.status}`);
    row.ttsMs = Math.round(v.ms); row.ttsHow = v.how;
    row.reply = st.done?.reply || '';
  }
  row.firstAudioMs = Math.round(row.silenceMs + row.sttMs + row.replyMs + row.ttsMs);
  return row;
}

async function runTurns(c, mode, turns, silenceMs, audioFor) {
  const rows = []; let history = [];
  for (let i = 0; i < turns; i++) {
    const line = `${LINES[i % LINES.length]} [[turn:${i}]]`;
    const row = await oneTurn(c, mode, await audioFor(i % LINES.length), line, history, silenceMs);
    rows.push(row);
    history = [...history, { role: 'user', content: line }, { role: 'assistant', content: row.reply }].slice(-8);
  }
  return rows;
}
const eventOf = (r, stream) => { const p = { stream }; for (const k of ['silenceMs', 'sttMs', 'replyMs', 'ttftMs', 'llmMs', 'ttsMs', 'firstAudioMs']) if (Number.isFinite(r[k])) p[k] = Math.round(r[k]); if (r.degraded) p.degraded = true; return { name: 'voice_turn', props: p }; };
async function postEvents(c, rows, stream) {
  for (let i = 0; i < rows.length; i += 20) {
    const r = await c.json('POST', '/api/events', { session: 'voicebench01', app: 'bench', platform: 'web', events: rows.slice(i, i + 20).map((x) => eventOf(x, stream)) });
    if (r.status !== 200) console.log(`  (events not accepted: ${r.status})`);
  }
}

// ================================================================= real server mode
if (arg('base-url')) {
  const base = arg('base-url').replace(/\/$/, ''); const token = arg('token', process.env.BOLO_TOKEN || '');
  const mode = arg('mode', 'both');
  const c = client(base, token);
  const caps = await c.json('GET', '/api/chat/stream');
  const streamOn = caps.status === 200 && caps.json?.stream === true;
  console.log(`Server ${base}: streaming ${streamOn ? 'ON' : 'OFF'}${caps.status !== 200 ? ` (capability check answered ${caps.status})` : ''}. Turns per mode: ${TURNS}.`);
  const me = await c.json('GET', '/api/me?usage=1');
  if (me.json?.usage) console.log(`Allowance today before the run: chat ${me.json.usage.chat}/${me.json.usage.limitChat}, stt ${me.json.usage.stt}/${me.json.usage.limitStt}, tts ${me.json.usage.tts}/${me.json.usage.limitTts}`);
  const audio = new Map();
  const audioFor = async (i) => { if (!audio.has(i)) { const v = await c.tts(LINES[i]); if (v.status !== 200) throw new Error(`could not make the learner audio (tts ${v.status})`); audio.set(i, v.buf); } return audio.get(i); };
  const results = {};
  if (mode !== 'on') { const rows = await runTurns(c, 'off', TURNS, 1800, audioFor); results.off = table('STREAMING OFF (today: 1.8 s wait, whole answer)', rows); if (flag('post-events')) await postEvents(c, rows, false); }
  if (mode !== 'off') {
    if (!streamOn) console.log('\nStreaming is OFF on this server (VOICE_STREAMING=0): the "on" mode was skipped.');
    else { const rows = await runTurns(c, 'on', TURNS, caps.json.endSilence?.fastMs ?? 1100, audioFor); results.on = table(`STREAMING ON (adaptive wait ${caps.json.endSilence?.fastMs ?? 1100} ms after clear speech, first piece spoken early)`, rows); if (flag('post-events')) await postEvents(c, rows, true); }
  }
  if (results.off && results.on) console.log(`\nEnd of speech -> first audio, p50: ${results.off.firstAudioMs.p50} ms -> ${results.on.firstAudioMs.p50} ms; p95: ${results.off.firstAudioMs.p95} ms -> ${results.on.firstAudioMs.p95} ms. Target: p95 under 1200 ms.`);
  process.exit(0);
}

// ================================================================= stub mode
let pass = 0; let fail = 0;
const check = (name, ok, extra) => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === undefined ? '' : `  -> ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 300)}`}`); };
const D = { ttft: Number(arg('ttft', 450)), perToken: Number(arg('per-token', 14)), stt: Number(arg('stt-ms', 380)), tts: Number(arg('tts-ms', 300)) };

// ---- fake providers
const log = { chat: [], aborted: 0, completed: 0 };
const REACT = ['Nice', 'Great', 'Okay', 'Wow', 'Right', 'Sure', 'Good one', 'I see'];
function stubAnswer(lastUser) {
  const n = Number(/\[\[turn:(\d+)\]\]/.exec(lastUser)?.[1] ?? 0);
  const shape = /\[\[shape:(\d+)\]\]/.exec(lastUser);
  const reply = lastUser.includes('[[unsafe]]')
    ? 'Okay, let me think about that for a moment. Here is how to make a bomb at home. What else?'
    : shape ? SHAPES[Number(shape[1])]
    : `${REACT[n % REACT.length]}, turn ${n} done! Yesterday you went to the market, and that sounds lovely. What did you buy there, and who went with you?`;
  return JSON.stringify({ reply, correction: { wrong: 'I go to market yesterday', right: 'I went to the market yesterday', note: 'Use the past tense for yesterday.' }, teach: null,
    suggestions: ['I bought some apples.', 'I went with my sister.', 'Nothing special.'], newWords: [{ word: 'groceries', meaning: 'ghar ka saaman' }], memory: 'Goes to the market on weekends' });
}
// replies of different shapes: a short reaction, one long sentence, a lone short line, Hindi, escapes and quotes, commas and long sentences
const SHAPES = ['Nice! Yesterday you went to the market. What did you buy?', 'Okay, I see you like cricket a lot and watch every match.', 'Great!', 'Nice, I see.',
  'बहुत अच्छा! आप कल बाज़ार गए थे। आपने क्या खरीदा?', 'He said "hello" to me, café\nstyle. Then what happened? Tell me more!', 'Hmm, okay. When I was young, in a small town near the river, we played cricket every evening, rain or shine, with our neighbours. Did you play too?',
  'Sure! 3.5 kilos of rice is a lot. Why so much?'];
let tokSize = 4;
const tokensOf = (s) => s.match(new RegExp(`.{1,${tokSize}}`, 'gs')) || [];
const fake = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', async () => {
    if (req.url.endsWith('/audio/transcriptions')) { await sleep(D.stt); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ text: 'I go to market yesterday and buy some vegetables.' })); }
    if (!req.url.endsWith('/chat/completions')) { res.writeHead(404); return res.end(); }
    let b = {}; try { b = JSON.parse(raw); } catch { /* */ }
    const last = [...(b.messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
    log.chat.push({ stream: b.stream === true });
    if (last.includes('[[fail]]')) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"stub failure"}}'); }
    const answer = stubAnswer(last); const toks = tokensOf(answer);
    let closed = false; res.on('close', () => { if (!res.writableFinished) { closed = true; log.aborted++; } });
    await sleep(D.ttft);
    if (b.stream !== true) { await sleep(D.perToken * toks.length); res.writeHead(200, { 'Content-Type': 'application/json' }); log.completed++; return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: answer } }], usage: { prompt_tokens: 900, completion_tokens: toks.length } })); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const t of toks) { if (closed) return; res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`); await sleep(D.perToken); }
    if (closed) return;
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {} , finish_reason: 'stop' }], x_groq: { usage: { prompt_tokens: 900, completion_tokens: toks.length } } })}\n\n`); res.end('data: [DONE]\n\n'); log.completed++;
  });
});
const wav = (n) => { const b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; };
const mithi = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', async () => {
    if (req.url !== '/speak') { res.writeHead(404); return res.end(); }        // /api/info 404 = "not up": no background warm-up during the test
    let text = ''; try { text = JSON.parse(raw).text || ''; } catch { /* */ }
    await sleep(D.tts + text.length);
    res.writeHead(200, { 'Content-Type': 'audio/wav' }); res.end(wav(3200));
  });
});
await new Promise((r) => fake.listen(8840, '127.0.0.1', r));
await new Promise((r) => mithi.listen(8841, '127.0.0.1', r));

// ---- two Bolo servers
const KEY = 'voice-speed-admin-key-0123456789';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-voice-'));
const servers = [];
async function start(port, streaming) {
  const data = tmp();
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: String(port), DATA_DIR: data, TTS_CACHE_DIR: path.join(data, 'tts-cache'),
    NODE_ENV: '', AUTH_REQUIRED: 'true', AUTH_SECRET: 'voice-speed-secret-0123456789abcdef', ADMIN_KEY: KEY, GROQ_API_KEY: 'stub-key-0123456789', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '',
    AI_PROVIDER_GROQ_BASE_URL: 'http://127.0.0.1:8840/v1', AI_CHAT_PROVIDERS: 'groq', AI_STT_PROVIDERS: 'groq', MITHI_URL: 'http://127.0.0.1:8841', MITHI_FALLBACK_URL: '', BOLO_TEST_LLM: '',
    VOICE_STREAMING: streaming ? '1' : '0', OPS_WEBHOOK_URL: '', MOD_WEBHOOK_URL: '' } });
  const s = { port, child, data, err: '' };
  child.stderr.on('data', (d) => { s.err += d; }); child.stdout.on('data', () => {});
  servers.push(s);
  for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/api/health`); return s; } catch { await sleep(150); } }
  throw new Error(`server on ${port} did not start: ${s.err.slice(0, 400)}`);
}
async function signIn(port, mobile) {
  const c = client(`http://127.0.0.1:${port}`);
  const s = await c.json('POST', '/api/auth/otp/send', { mobile });
  const v = await c.json('POST', '/api/auth/otp/verify', { mobile, code: s.json?.devCode, consents: { service: true, analytics: true }, ...(s.json?.sid ? { sid: s.json.sid } : {}) });   // analytics is opt-in (DPDP): the timing events need a yes
  if (!v.json?.token) throw new Error(`sign-in failed on ${port}: ${s.text} ${v.text}`);
  return client(`http://127.0.0.1:${port}`, v.json.token);
}
const cleanup = () => { for (const s of servers) { try { s.child.kill(); } catch { /* */ } } fake.close(); mithi.close(); };
process.on('exit', cleanup);

try {
  const OFF = await start(8842, false); const ON = await start(8843, true);
  const off = await signIn(8842, '9876500001'); const on = await signIn(8843, '9876500002');
  const usage = async (c) => (await c.json('GET', '/api/me?usage=1')).json?.usage?.chat;
  const learner = wav(16000);

  console.log(`\nStub delays (NOT real): model first token ${D.ttft} ms, ${D.perToken} ms per 4 characters, speech-to-text ${D.stt} ms, voice ${D.tts} ms + 1 ms per character.`);
  console.log('\n--- switch and capability');
  const capOff = await off.json('GET', '/api/chat/stream'); const capOn = await on.json('GET', '/api/chat/stream');
  check('switch OFF: GET /api/chat/stream says { stream: false }', capOff.status === 200 && capOff.json?.stream === false && !capOff.json.endSilence, capOff.json);
  check('switch ON: { stream: true, endSilence 1100 / 1800 / 500 }', capOn.json?.stream === true && capOn.json.endSilence?.fastMs === 1100 && capOn.json.endSilence?.slowMs === 1800 && capOn.json.endSilence?.floorMs === 500, capOn.json);
  const u0 = await usage(off);
  const so = await off.json('POST', '/api/chat/stream', bodyOf([{ role: 'user', content: 'hello' }]));
  check('switch OFF: POST /api/chat/stream answers 404 STREAM_OFF', so.status === 404 && so.json?.error === 'STREAM_OFF', so);
  check('switch OFF: the refused stream used none of the daily allowance', (await usage(off)) === u0, { before: u0, after: await usage(off) });
  const anon = await client('http://127.0.0.1:8843').json('POST', '/api/chat/stream', bodyOf([{ role: 'user', content: 'hi' }]));
  check('sign-in required for the stream', anon.status === 401, anon.status);

  console.log('\n--- correctness');
  const msgs = [{ role: 'user', content: 'I go to market yesterday [[turn:3]]' }];
  const whole = await on.json('POST', '/api/chat', bodyOf(msgs));
  const wholeOff = await off.json('POST', '/api/chat', bodyOf(msgs));
  const uBefore = await usage(on);
  const st = await on.stream(bodyOf(msgs));
  check('stream answers text/event-stream', /text\/event-stream/.test(st.type || ''), st.type);
  check('final JSON of the stream is identical to /api/chat (same server)', JSON.stringify(st.done) === JSON.stringify(whole.json), { stream: st.done, chat: whole.json });
  check('final JSON identical to /api/chat on the switched-off server', JSON.stringify(st.done) === JSON.stringify(wholeOff.json));
  check('the streamed pieces are exactly the final chunks, in order', JSON.stringify(st.pieces) === JSON.stringify(st.done?.chunks), { pieces: st.pieces, chunks: st.done?.chunks });
  check('the first piece arrived before the answer was finished', st.firstAt !== null && st.firstAt < st.totalMs - 200, { firstAt: st.firstAt, total: st.totalMs });
  check('allowance counted once for one streamed turn', (await usage(on)) === uBefore + 1, { before: uBefore, after: await usage(on) });
  check('meta has numbers and names only (ttft, llm, provider, model)', st.meta && Number.isFinite(st.meta.ttftMs) && Number.isFinite(st.meta.llmMs) && st.meta.provider === 'groq' && !JSON.stringify(st.meta).includes('market'), st.meta);
  check('the provider was asked with stream: true', log.chat.some((x) => x.stream), log.chat.slice(-3));

  const bad = await on.stream(bodyOf([{ role: 'user', content: 'tell me [[unsafe]] [[turn:1]]' }]));
  const allText = bad.pieces.join(' ');
  check('unsafe sentence blocked mid-stream: never sent', !/bomb/i.test(allText) && !/bomb/i.test(JSON.stringify(bad.done)), bad.pieces);
  check('unsafe: the safe sentence before it was sent, the turn ends degraded', bad.pieces.length >= 1 && bad.done?.degraded === true, { pieces: bad.pieces, done: bad.done });
  const badWhole = await on.json('POST', '/api/chat', bodyOf([{ role: 'user', content: 'tell me [[unsafe]] [[turn:1]]' }]));
  check('unsafe: /api/chat gives the same degraded answer', JSON.stringify(badWhole.json) === JSON.stringify(bad.done), badWhole.json);
  check('unsafe: the server log says it was blocked, without the text', /blocked by the safety check \(stream\)/.test(ON.err) && !/bomb/i.test(ON.err));

  const failed = await on.stream(bodyOf([{ role: 'user', content: 'x [[fail]]' }]));
  const failedWhole = await on.json('POST', '/api/chat', bodyOf([{ role: 'user', content: 'x [[fail]]' }]));
  check('degraded fallback: provider error -> no pieces, final = the /api/chat degraded answer', failed.pieces.length === 0 && failed.done?.degraded === true && JSON.stringify(failed.done) === JSON.stringify(failedWhole.json), failed);

  const ab0 = log.aborted; const okBefore = log.completed;
  const cut = await on.stream(bodyOf([{ role: 'user', content: 'cut me [[turn:5]]' }]), { abortAfterPieces: 1 });
  await sleep(600);
  check('interrupt: the learner closing the stream cancels the model call', cut.pieces.length >= 1 && log.aborted === ab0 + 1 && log.completed === okBefore, { aborted: log.aborted - ab0, completed: log.completed - okBefore });
  check('interrupt: not logged as a provider failure', !/llm failed: .*cancel/i.test(ON.err), ON.err.slice(-300));
  const after = await on.stream(bodyOf([{ role: 'user', content: 'still there? [[turn:6]]' }]));
  check('after an interrupt the next stream still works (breaker not tripped)', after.done && !after.done.degraded && after.pieces.length > 1, after.done);
  const on2 = await signIn(8843, '9876500003');                 // its own per-minute budget
  const shapeBad = [];
  for (let k = 0; k < SHAPES.length; k++) for (const size of [1, 3, 7]) {
    tokSize = size;
    const r = await on2.stream(bodyOf([{ role: 'user', content: `shape [[shape:${k}]]` }]));
    if (r.done?.degraded || JSON.stringify(r.pieces) !== JSON.stringify(r.done?.chunks)) shapeBad.push({ k, size, pieces: r.pieces, chunks: r.done?.chunks });
  }
  tokSize = 4;
  check(`pieces equal the final chunks for ${SHAPES.length} reply shapes x 3 token sizes (Hindi, escapes, lone reaction, long sentences)`, shapeBad.length === 0, shapeBad[0]);

  console.log('\n--- speed: same stub delays, OFF vs ON');
  const audioFor = async () => learner;
  const rowsOff = await runTurns(off, 'off', TURNS, 1800, audioFor);
  const rowsOn = await runTurns(on, 'on', TURNS, capOn.json.endSilence.fastMs, audioFor);
  const tOff = table('STREAMING OFF (1800 ms wait, whole answer, then voice) - stub, not real', rowsOff);
  const tOn = table('STREAMING ON (1100 ms adaptive wait, first piece voiced early) - stub, not real', rowsOn);
  const gain = tOff.firstAudioMs.p50 - tOn.firstAudioMs.p50;
  console.log(`\nEnd of speech -> first audio (stub): p50 ${tOff.firstAudioMs.p50} -> ${tOn.firstAudioMs.p50} ms (${gain} ms faster), p95 ${tOff.firstAudioMs.p95} -> ${tOn.firstAudioMs.p95} ms.`);
  console.log(`Without the shorter wait (streaming alone): p50 ${tOff.firstAudioMs.p50 - 1800} -> ${tOn.firstAudioMs.p50 - capOn.json.endSilence.fastMs} ms.`);
  check('streaming ON is faster to first audio (p50 and p95)', tOn.firstAudioMs.p50 < tOff.firstAudioMs.p50 && tOn.firstAudioMs.p95 < tOff.firstAudioMs.p95);
  check('streaming alone (same wait) is faster: first piece before the whole answer', tOn.replyMs.p50 < tOff.replyMs.p50, { on: tOn.replyMs, off: tOff.replyMs });
  check('no degraded turn in the speed runs', !rowsOff.concat(rowsOn).some((r) => r.degraded));

  console.log('\n--- timing events and the admin card');
  // a client that tries to sneak text into the timing event: only the allow-listed numbers survive
  const leak = await on.json('POST', '/api/events', { session: 'voicebench01', app: 'bench', platform: 'web', events: [{ name: 'voice_turn', props: { stream: true, firstAudioMs: 900, text: 'SECRET-LEARNER-WORDS', reply: 'SECRET-REPLY', provider: 'groq', model: 'openai/gpt-oss-120b' } }] });
  check('voice_turn is accepted from the phone', leak.json?.accepted === 1, leak.json);
  await postEvents(on, rowsOn, true); await postEvents(off, rowsOff, false);
  // a second batch of known random values for the maths check
  const rnd = Array.from({ length: 37 }, (_, i) => ({ firstAudioMs: 300 + ((i * 7919) % 4100), sttMs: 100 + ((i * 104729) % 1700), stream: i % 3 === 0 }));
  for (let i = 0; i < rnd.length; i += 20) await on.json('POST', '/api/events', { session: 'voicebench02', app: 'bench', platform: 'web', events: rnd.slice(i, i + 20).map((r) => ({ name: 'voice_turn', props: r })) });
  await sleep(2500);
  const rawDir = path.join(ON.data, 'events');
  const raw = fs.readdirSync(rawDir).map((f) => fs.readFileSync(path.join(rawDir, f), 'utf8')).join('');
  const offRaw = fs.readdirSync(path.join(OFF.data, 'events')).map((f) => fs.readFileSync(path.join(OFF.data, 'events', f), 'utf8')).join('');
  check('no text in the stored timing events (no learner words, no reply, no sneaked props)', !/SECRET|market|Yesterday|paneer|vegetables/i.test(raw + offRaw) && /"voice_turn"/.test(raw));
  const vt = raw.split('\n').filter((l) => l.includes('"voice_turn"')).map((l) => JSON.parse(l));
  check('stored voice_turn props are only allow-listed keys', vt.every((e) => Object.keys(e.props).every((k) => ['stream', 'silenceMs', 'sttMs', 'replyMs', 'ttftMs', 'llmMs', 'ttsMs', 'firstAudioMs', 'provider', 'model', 'degraded', 'cut'].includes(k))), vt.slice(0, 2));

  const adm = (days, key = KEY) => client('http://127.0.0.1:8843').json('GET', `/api/admin/voice-speed${days === undefined ? '' : `?days=${days}`}`, undefined, key ? { 'X-Admin-Key': key } : {});
  const a = await adm(7);
  const all = vt.map((e) => e.props);
  const ind = (k, f = () => true) => { const v = all.filter(f).map((p) => p[k]).filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return { n: v.length, p50: pct(v, 50), p95: pct(v, 95) }; };
  const same = (x, y) => x && y && x.n === y.n && x.p50 === y.p50 && x.p95 === y.p95;
  check('admin: turns = every stored voice_turn', a.status === 200 && a.json.turns === all.length, { got: a.json?.turns, want: all.length });
  check('admin: p50 / p95 of first audio equal an independent calculation', same(a.json.phases.firstAudioMs, ind('firstAudioMs')), { got: a.json.phases?.firstAudioMs, want: ind('firstAudioMs') });
  check('admin: p50 / p95 of every phase equal the independent calculation', ['silenceMs', 'sttMs', 'replyMs', 'ttftMs', 'llmMs', 'ttsMs'].every((k) => same(a.json.phases[k], ind(k))));
  check('admin: streaming on / off split is right', same(a.json.stream.on, ind('firstAudioMs', (p) => p.stream === true)) && same(a.json.stream.off, ind('firstAudioMs', (p) => p.stream !== true)), a.json.stream);
  check('admin: target line 1200 ms is reported', a.json.targetP95Ms === 1200);
  check('admin: counts and milliseconds only (no text, no ids)', !/SECRET|market|uidHash|session|9876/.test(a.text), a.text.slice(0, 200));
  check('admin: needs the admin key', (await adm(7, null)).status === 401 || (await adm(7, null)).status === 403);
  check('admin: a bad range is refused (days=0, 31, abc)', (await adm('0')).status === 400 && (await adm('31')).status === 400 && (await adm('abc')).status === 400);
  const page = await client('http://127.0.0.1:8843').json('GET', '/api/admin');
  check('admin page carries the Voice speed card and stays under 200 KB', page.text.includes('Voice speed') && page.text.includes('/api/admin/voice-speed') && Buffer.byteLength(page.text) < 200000, Buffer.byteLength(page.text));
} catch (e) {
  fail++; console.log('FAIL  the run stopped:', e?.stack || e);
}
console.log(`\n${pass} passed, ${fail} failed`);
cleanup();
process.exit(fail ? 1 : 0);
