// FEAT-022 Part 1: honest pronunciation feedback (docs/features/FEAT-022-phase3-advanced.md).
// Run: node qa/v8-pron.mjs
// 1. Unit: server/pron.js (word sureness from a verbose STT answer, grading against a target, talk clarity) and
//    server/pron/index.js (provider switch off, Azure / Speechace answer mapping, Indian-English hints).
// 2. API: its own server on port 8950 with a FAKE speech-to-text provider on 8951 (a tiny local HTTP server speaking the
//    OpenAI /audio/transcriptions shape; no real provider, no key). /api/stt with a target grades every word, a mumbled
//    word is flagged although its text matched, the target is never sent as a prompt, a provider that refuses
//    verbose_json still gives text; /api/analyze takes pronunciation only from measured words.
// 3. Phone: the lesson say step (Vite on 8952, headless Edge with a fake microphone) shows the coloured words.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { clarityOf, scoreTarget, wordsFromStt } from '../server/pron.js';
import { assessSounds, hintFor, mapAzure, mapSpeechace, mergeSounds, pronProvider } from '../server/pron/index.js';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const API_PORT = 8950, FAKE_PORT = 8951, WEB_PORT = 8952;
const API = `http://127.0.0.1:${API_PORT}`, WEB = `http://127.0.0.1:${WEB_PORT}`;
const HARNESS = path.join(APP, 'qa', '_v8-pron-harness');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v8pron-'));
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- 1. unit
section('unit: server/pron.js');
const seg = (start, end, lp, nsp = 0.01) => ({ start, end, avg_logprob: lp, no_speech_prob: nsp });
const clear = { text: 'I think this is the best', words: [['I', 0, 0.2], ['think', 0.2, 0.55], ['this', 0.6, 0.85], ['is', 0.9, 1.05], ['the', 1.1, 1.25], ['best', 1.3, 1.7]].map(([word, start, end]) => ({ word, start, end })), segments: [seg(0, 1.8, -0.1)] };
const w1 = wordsFromStt(clear);
check('six words with a sureness from the segment', w1.length === 6 && w1.every((w) => typeof w.p === 'number' && w.p > 0.85), w1);
const g1 = scoreTarget('I think this is the best.', w1);
check('clear speech: every word green, measured, high score', g1.measured && g1.words.every((w) => w.s === 0) && g1.score >= 85, g1);
// the mumbled word: the TEXT is right, but the provider was unsure (per-word probability, like faster-whisper)
const mumbled = { ...clear, words: clear.words.map((w) => ({ ...w, probability: w.word === 'think' ? 0.31 : 0.94 })) };
const g2 = scoreTarget('I think this is the best', wordsFromStt(mumbled));
check('mumbled word flagged unclear although its text matched', g2.words.find((w) => w.w === 'think')?.s === 1 && g2.words.filter((w) => w.s === 0).length === 5, g2.words);
check('mumbled word lowers the score', g2.score < g1.score, { g1: g1.score, g2: g2.score });
// a word squeezed into almost no time in a segment-only provider (Groq) is less sure
const squeezed = { ...clear, words: clear.words.map((w) => (w.word === 'think' ? { ...w, end: w.start + 0.04 } : w)), segments: [seg(0, 1.8, -0.35)] };
const g3 = scoreTarget('I think this is the best', wordsFromStt(squeezed));
check('a word said in 40 ms is flagged unclear (segment-only provider)', g3.words.find((w) => w.w === 'think')?.s === 1, g3.words);
const g4 = scoreTarget('I think that is the best', w1);
check('a different word is red (wrong) and shows what was heard', g4.words[2].s === 2 && g4.words[2].heard === 'this', g4.words);
const g5 = scoreTarget('I think this is the very best', w1);
check('a missing word is red with nothing heard', g5.words.find((w) => w.w === 'very')?.s === 2 && g5.words.find((w) => w.w === 'very')?.heard === '', g5.words);
const plain = wordsFromStt({ text: 'I think this is the best' });
const g6 = scoreTarget('I think this is the best', plain);
check('text only (no sureness): not "measured", nothing claimed unclear', !g6.measured && g6.words.every((w) => w.s === 0 && w.p === null), g6);
check('Hindi (Devanagari) words are kept', scoreTarget('मेरा नाम राम है', wordsFromStt({ text: 'मेरा नाम राम है।' })).words.every((w) => w.s === 0));
check('punctuation and case are ignored', scoreTarget('Hello, Kai!', wordsFromStt({ text: 'hello kai' })).words.every((w) => w.s === 0));
check('junk input never throws', (() => { try { wordsFromStt(null); wordsFromStt({ words: [null, 5, { word: '' }] }); scoreTarget('', null); clarityOf('x'); clarityOf([[{ w: 1, p: 'x' }]]); return true; } catch { return false; } })());
const turns = [[...Array(5)].map((_, i) => ({ w: `w${i}`, p: 0.95 })), [{ w: 'i', p: 0.9 }, { w: 'tink', p: 0.35 }, { w: 'so', p: 0.55 }, { w: 'yes', p: 0.92 }]];
const c = clarityOf(turns);
check('talk clarity: a number from measured words, heat from the sentence with the most unclear words', c && c.pronunciation > 50 && c.pronunciation < 100 && c.heat.length === 4 && c.heat[1].s === 2 && c.heat[2].s === 1, c);
check('talk clarity: fewer than 8 measured words = not measured (null)', clarityOf([[{ w: 'a', p: 0.9 }, { w: 'b', p: 0.9 }]]) === null);

section('unit: server/pron/index.js (step 2, off by default)');
delete process.env.PRON_PROVIDER;
check('switch off by default', pronProvider() === 'off');
check('off: no assessment, no network', (await assessSounds({ audioBuffer: Buffer.from('x'), target: 'hello', lang: 'en' })) === null);
process.env.PRON_PROVIDER = 'speechace'; delete process.env.SPEECHACE_KEY;
check('on but no key: nothing is called (null)', (await assessSounds({ audioBuffer: Buffer.from('x'), target: 'hello', lang: 'en' })) === null);
check('not English: never sent', (await assessSounds({ audioBuffer: Buffer.from('x'), target: 'नमस्ते', lang: 'hi' })) === null);
process.env.PRON_PROVIDER = 'bogus';
check('unknown provider name = off', pronProvider() === 'off');
delete process.env.PRON_PROVIDER;
const az = mapAzure({ NBest: [{ PronunciationAssessment: { PronScore: 71.4 }, Words: [
  { Word: 'very', PronunciationAssessment: { AccuracyScore: 40, ErrorType: 'Mispronunciation' }, Phonemes: [{ Phoneme: 'v', PronunciationAssessment: { AccuracyScore: 20 } }, { Phoneme: 'eh', PronunciationAssessment: { AccuracyScore: 90 } }] },
  { Word: 'good', PronunciationAssessment: { AccuracyScore: 95, ErrorType: 'None' }, Phonemes: [] }] }] });
check('Azure answer mapped: score, red word, v sound with the v/w tip', az && az.score === 71 && az.words[0].s === 2 && az.words[0].sounds[0].pair === 'v/w' && !az.words[0].sounds[1].hint && az.words[1].s === 0, az);
const sa = mapSpeechace({ text_score: { speechace_score: { pronunciation: 64 }, word_score_list: [{ word: 'think', quality_score: 55, phone_score_list: [{ phone: 'th', quality_score: 30 }, { phone: 'ih', quality_score: 88 }] }] } });
check('Speechace answer mapped: th sound with the th/t tip', sa && sa.score === 64 && sa.words[0].s === 1 && sa.words[0].sounds[0].pair === 'th/t', sa);
check('bad provider answers map to null', mapAzure({}) === null && mapSpeechace({ text_score: {} }) === null && mapAzure(null) === null);
check('hints cover v/w, z/j, th', ['v', 'w', 'z', 'θ', 'ð', 'th'].every((p) => hintFor(p)));
const merged = mergeSounds(g1.words, [{ w: 'think', s: 2, score: 30, sounds: [{ ph: 'θ', score: 30 }] }]);
check('provider detail merged onto the right word', merged[1].s === 2 && merged[1].sounds.length === 1 && merged[0].s === 0, merged.slice(0, 2));

// ---------------------------------------------------------------- 2. API with a fake STT provider
section('API: /api/stt and /api/analyze (fake provider)');
let fakeMode = 'mumbled'; const seen = [];
const fake = http.createServer((req, res) => {
  const chunks = []; req.on('data', (d) => chunks.push(d)); req.on('end', () => {
    const body = Buffer.concat(chunks).toString('latin1');
    const field = (n) => { const m = body.match(new RegExp(`name="${n.replace(/[[\]]/g, '\\$&')}"\\r\\n\\r\\n([^\\r]*)`)); return m ? m[1] : null; };
    seen.push({ format: field('response_format'), prompt: field('prompt'), gran: (body.match(/timestamp_granularities/g) || []).length });
    if (fakeMode === 'refuse' && field('response_format') === 'verbose_json') { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"verbose_json not supported"}}'); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (field('response_format') !== 'verbose_json') return res.end(JSON.stringify({ text: 'I think this is the best' }));
    res.end(JSON.stringify(mumbled));
  });
}).listen(FAKE_PORT, '127.0.0.1');
const kids = [];
const dir = path.join(tmp, 'data'); fs.mkdirSync(dir);
const testEnv = { ...process.env, PORT: String(API_PORT), DATA_DIR: dir, NODE_ENV: '', BOLO_TEST_LLM: 'stub', AGE_GATE: '0', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '',
  AI_STT_PROVIDERS: 'fakestt', AI_PROVIDER_FAKESTT_BASE_URL: `http://127.0.0.1:${FAKE_PORT}/v1`, AI_PROVIDER_FAKESTT_KEY_ENV: 'FAKESTT_TEST_KEY', FAKESTT_TEST_KEY: 'local-test-not-a-real-key', AI_PROVIDER_FAKESTT_STT_MODEL: 'whisper-test', PRON_PROVIDER: '', AI_STT_VERBOSE_RETRY_MS: '2500' };
kids.push(spawn(process.execPath, ['server/index.js'], { cwd: APP, env: testEnv, stdio: 'ignore' }));
const stop = () => { for (const k of kids) { try { k.kill(); } catch { /* gone */ } } try { fake.close(); } catch { /* closed */ } };
process.on('exit', stop);
for (let i = 0; i < 80; i++) { try { if ((await fetch(`${API}/api/health`)).status < 500) break; } catch { /* not yet */ } await sleep(300); }
const json = (r) => r.json();
async function signIn(mobile) {
  const s = await fetch(`${API}/api/auth/otp/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) }).then(json);
  const v = await fetch(`${API}/api/auth/otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then(json);
  return v.token;
}
const token = await signIn('9000081001');
check('signed in (test number)', !!token);
const stt = (fields) => { const fd = new FormData(); fd.append('audio', new Blob([Buffer.alloc(2000, 1)], { type: 'audio/webm' }), 'speech.webm'); for (const [k, v] of Object.entries(fields)) fd.append(k, v); return fetch(`${API}/api/stt`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd }).then(json); };
const a1 = await stt({ lang: 'en' });
check('plain /api/stt still answers { text } only (old app)', a1.text === 'I think this is the best' && a1.words === undefined && a1.pron === undefined, a1);
check('plain call asked the provider for plain json', seen.at(-1)?.format === 'json', seen.at(-1));
const a2 = await stt({ lang: 'en', target: 'I think this is the best' });
check('with a target: verbose_json with word + segment timings was asked', seen.at(-1)?.format === 'verbose_json' && seen.at(-1)?.gran === 2, seen.at(-1));
check('the target was NOT sent to the provider as a prompt', seen.at(-1)?.prompt === null, seen.at(-1));
check('with a target: words + pron come back', Array.isArray(a2.words) && a2.words.length === 6 && a2.pron && a2.pron.measured === true, a2);
check('mumbled "think" is amber (s=1) although the text matched', a2.pron?.words?.[1]?.w === 'think' && a2.pron.words[1].s === 1 && a2.pron.words.filter((w) => w.s === 0).length === 5, a2.pron?.words);
const a3 = await stt({ lang: 'en', detail: '1' });
check('detail=1 without target: words, no pron', a3.words?.length === 6 && a3.pron === undefined, a3);
fakeMode = 'refuse';
const a4 = await stt({ lang: 'en', target: 'I think this is the best' });
check('provider refusing verbose_json: asked again with json, text still comes', a4.text === 'I think this is the best' && seen.at(-1)?.format === 'json', { a4, last: seen.slice(-2) });
check('... and nothing is claimed as measured', a4.pron && a4.pron.measured === false && a4.pron.words.every((w) => w.s === 0), a4.pron);
const before5 = seen.length;
const a5 = await stt({ lang: 'en', target: 'I think this is the best' });
check('the refusal is remembered: the next call asks once, plain json only', a5.text === 'I think this is the best' && seen.length === before5 + 1 && seen.at(-1)?.format === 'json', seen.slice(before5));
await new Promise((r) => setTimeout(r, 2700));                // AI_STT_VERBOSE_RETRY_MS: after it, verbose is tried again
fakeMode = 'mumbled';
const transcript = [{ role: 'assistant', content: 'Hi! How was your day?' }, { role: 'user', content: 'It was good I went to the market today' }, { role: 'assistant', content: 'Nice! What did you buy?' }, { role: 'user', content: 'I bought some vegetables and fruits for home' }];
const analyze = (body) => fetch(`${API}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ transcript, seconds: 60, profile: { learnLang: 'en', explainLang: 'hi' }, ...body }) }).then(json);
const n1 = await analyze({});
check('analyze without measured words: no pronunciation number, measured false', n1.pronunciation === undefined && n1.measured !== true && (n1.heat || []).length === 0, n1);
const n2 = await analyze({ clarity: [[{ w: 'it', p: 0.93 }, { w: 'was', p: 0.9 }, { w: 'good', p: 0.88 }, { w: 'i', p: 0.95 }], [{ w: 'i', p: 0.9 }, { w: 'bought', p: 0.42 }, { w: 'some', p: 0.86 }, { w: 'vegetables', p: 0.55 }]] });
check('analyze with measured words: pronunciation from them, heat from the weakest sentence', n2.measured === true && typeof n2.pronunciation === 'number' && n2.heat?.length === 4 && n2.heat[1].s === 2 && n2.heat[3].s === 1, n2);
const n3 = await analyze({ clarity: 'junk' });
check('analyze with junk clarity: no crash, not measured', n3.measured !== true && n3.pronunciation === undefined, n3);

// ---------------------------------------------------------------- 3. phone: lesson say step colours
section('phone: lesson say step shows the coloured words');
fs.mkdirSync(HARNESS, { recursive: true });
fs.writeFileSync(path.join(HARNESS, 'index.html'), `<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>pron harness</title></head><body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>`);
fs.writeFileSync(path.join(HARNESS, 'main.tsx'), `import '@/index.css';
import { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
const Lesson = lazy(() => import('@/screens/Lesson'));
ReactDOM.createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={['/learn/u01l1']}><div id="stage" className="relative w-full bg-bg page-bg" style={{ height: '100vh' }}><Suspense fallback={null}><Routes><Route path="/learn/:lessonId" element={<Lesson />} /></Routes></Suspense></div></MemoryRouter>);
`);
// a WAV with a loud tone burst (the fake microphone): enough for the loudness check to hear "speech"
const wavFile = path.join(tmp, 'speech.wav');
{
  const sr = 16000, secs = 3.5, n = Math.floor(sr * secs); const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / sr; const on = t > 0.3 && t < 1.5; b.writeInt16LE(on ? Math.round(Math.sin(2 * Math.PI * 220 * t) * 12000 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t))) : 0, 44 + i * 2); }
  fs.writeFileSync(wavFile, b);
}
const cfgFile = path.join(APP, 'node_modules', '.bolo-v8pron-vite.config.mjs');
fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: ${JSON.stringify(API)} } } } });`);
kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) break; } catch { /* not yet */ } await sleep(500); }
let browser;
try {
  browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wavFile}`, '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  let wordOnScreen = '';
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.pathname === '/api/tts') return req.respond({ status: 200, contentType: 'text/html', body: '' }).catch(() => {});
    if (u.pathname === '/api/health') return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, llm: true, stt: true, mithi: false }) }).catch(() => {});
    if (u.pathname === '/api/stt') {
      // the speech service "heard" the right word, but was not sure: amber (the word is read from the screen before the tap)
      const w = wordOnScreen || 'x';
      return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: w, words: [{ w: w.toLowerCase(), p: 0.35 }], pron: { score: 52, measured: true, words: [{ w: w.toLowerCase(), s: 1, p: 0.35, heard: w.toLowerCase() }] } }) }).catch(() => {});
    }
    req.continue().catch(() => {});
  });
  // the multipart body is not visible to request interception: FormData.append tells what the app sent as `target`
  await page.evaluateOnNewDocument(() => { const ap = FormData.prototype.append; FormData.prototype.append = function (k, v, ...r) { if (k === 'target') window.__sttTarget = v; return ap.call(this, k, v, ...r); }; });
  await page.evaluateOnNewDocument((seed) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); } },
    { token, phone: '9000081001', guest: false, onboarded: true, name: 'Tester', learnLang: 'en', explainLang: 'en', xpImported: true, settings: { theme: 'light', haptics: false, speed: 1 } });
  await page.goto(`${WEB}/qa/_v8-pron-harness/index.html`, { waitUntil: 'domcontentloaded' });
  // tap through to the first say step
  let reached = false;
  for (let n = 0; n < 30 && !reached; n++) {
    const s = await page.evaluate(() => { const el = document.querySelector('[data-step]'); return el ? { kind: el.getAttribute('data-step'), item: el.getAttribute('data-item') } : null; });
    if (!s) { await sleep(300); continue; }
    if (s.kind === 'say') { reached = true; break; }
    if (s.kind === 'pick') { await page.click(`[data-choice="${s.item}"]`).catch(() => {}); await page.waitForSelector('[data-step] [data-act="continue"]', { timeout: 5000 }).catch(() => {}); }
    await page.click('[data-step] [data-act="continue"]').catch(() => {}); await sleep(300);
  }
  check('reached a say step', reached);
  wordOnScreen = await page.evaluate(() => document.querySelector('[data-step] p[lang]')?.textContent?.trim() || '');
  const mic = await page.evaluateHandle(() => [...document.querySelectorAll('[data-step] button')].find((b) => /mic|say/i.test(b.getAttribute('aria-label') || b.textContent || '')));
  await mic.click();
  const shown = await page.waitForSelector('[data-pron-words]', { timeout: 20000 }).then(() => true).catch(() => false);
  const sttTarget = await page.evaluate(() => window.__sttTarget || '');
  check('the target was sent with the recording', !!sttTarget && sttTarget === wordOnScreen, { sttTarget, wordOnScreen });
  check('coloured words are shown after speaking', shown);
  const st = await page.evaluate(() => ({ s: [...document.querySelectorAll('[data-pron-s]')].map((b) => b.getAttribute('data-pron-s')), note: !!document.querySelector('[data-not-clear]') }));
  check('the word is amber (heard, not clear) and the "say it once more" note shows', st.s.join() === '1' && st.note, st);
  check('no page errors', errors.length === 0, errors);
} catch (e) { check('phone part ran', false, String(e?.stack || e).slice(0, 500)); }
finally {
  await browser?.close().catch(() => {});
  stop();
  try { fs.rmSync(HARNESS, { recursive: true, force: true }); fs.rmSync(cfgFile, { force: true }); } catch { /* left */ }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
