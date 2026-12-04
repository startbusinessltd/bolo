// Speech for Bolo: Mithi v2 Flash behind a cache, with in-flight sharing so the same piece is never synthesised twice.
// A reply is cut into small speakable pieces; the first one is kept very short so sound starts almost at once, and
// because Mithi is faster than real time the later pieces are ready before the earlier ones finish playing.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { mp3Stats, wavToMp3 } from './mp3.js';

// Primary speech server (e.g. the fast Mithi box behind https://tts.bsoft.ltd, which needs MITHI_KEY) and an optional
// fallback (e.g. the local engine on this machine). Cloned voices exist only on the primary; on the fallback they are
// spoken with the built-in voice they were trained from.
const MITHI = process.env.MITHI_URL || 'http://127.0.0.1:8765';
const MITHI_KEY = process.env.MITHI_KEY || '';
const FALLBACK = process.env.MITHI_FALLBACK_URL || '';
export const MITHI_LANGS = new Set(['hi', 'en', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te']);
export const CLONE_BASE = { ammu: 'jahnavi', rahul: 'satvik', sandeep: 'nakul', savita: 'charvi', nova: 'charvi', abhijeet: 'satvik', anil: 'siddhant', supernova: 'ahana' };
export const MITHI_VOICES = new Set(['satvik', 'charvi', 'ahana', 'vaidehi', 'malini', 'jahnavi', 'anirban', 'nakul', 'vasant', 'siddhant', ...Object.keys(CLONE_BASE)]);
const auth = (url) => (MITHI_KEY && url === MITHI ? { Authorization: `Bearer ${MITHI_KEY}` } : {});

const DIR = process.env.TTS_CACHE_DIR || path.resolve('data', 'tts-cache');
const DISK_MAX_MB = Number(process.env.TTS_CACHE_MB || 150);
const MEM_MAX = 400;
fs.mkdirSync(DIR, { recursive: true });

const mem = new Map();        // key -> Buffer (most recent last)
const flying = new Map();     // key -> Promise<Buffer>
export const stats = { hits: 0, disk: 0, synth: 0, joined: 0, failed: 0, lastSynthMs: 0 };

// Cloned voices carry a revision: bump it when the clones are retrained so cached audio of the old voice is not reused.
const CLONE_REV = 'r2';
const keyOf = (text, lang, voice) => crypto.createHash('sha1').update(`${lang}|${voice}${CLONE_BASE[voice] ? '@' + CLONE_REV : ''}|${text}`).digest('hex');
const fileOf = (k, ext = 'wav') => path.join(DIR, `${k}.${ext}`);
function remember(k, buf) { mem.delete(k); mem.set(k, buf); if (mem.size > MEM_MAX) mem.delete(mem.keys().next().value); }

const words = (s) => s.split(' ').length;

/** Cut text into speakable pieces. Must stay identical to chunkSpeech() in src/lib/voice.ts. */
export function chunkSpeech(text) {
  const clean = String(text || '').replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?।॥。！？])\s+/).filter(Boolean);
  const out = [];
  for (const s of sentences) {
    // clauses of a long sentence are spoken one by one (cut after , ; : —) so no single piece takes long to make
    const clauses = words(s) > 9 ? s.split(/(?<=[,;:—])\s+/).filter(Boolean) : [s];
    let cur = '';
    for (const c of clauses) {
      if (!cur) cur = c;
      else if (words(cur) < 4 || words(cur) + words(c) <= 9) cur = `${cur} ${c}`;
      else { out.push(cur); cur = c; }
    }
    if (cur) out.push(cur);
  }
  // a short opening reaction ("Nice!", "Oh, I see.") stays a piece of its own: it is ready in a blink and often cached
  if (out.length > 1 && words(out[0]) <= 4) return out;
  const m = out[0].match(/^(.{1,28}?[,!?.])\s+(.+)$/);
  if (m && words(m[1]) <= 4 && words(m[2]) >= 3) out.splice(0, 1, m[1], m[2]);
  return out;
}

async function synthAt(url, text, lang, voice, ms) {
  const r = await fetch(`${url}/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth(url) }, body: JSON.stringify({ text, lang, voice }), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`mithi ${r.status} ${(await r.text()).slice(0, 160)}`);
  return Buffer.from(await r.arrayBuffer());
}

async function synth(text, lang, voice) {
  const t = Date.now();
  let buf;
  try {
    buf = await synthAt(MITHI, text, lang, voice, FALLBACK ? 20000 : 60000);
  } catch (e) {
    if (!FALLBACK) throw e;
    stats.fallback = (stats.fallback || 0) + 1;
    buf = await synthAt(FALLBACK, text, lang, CLONE_BASE[voice] || voice, 60000);
    stats.synth++; stats.lastSynthMs = Date.now() - t;
    const err = new Error('fallback'); err.buf = buf; throw err;     // not cached: the real voice comes back later
  }
  stats.synth++; stats.lastSynthMs = Date.now() - t;
  return buf;
}

/** WAV bytes for one piece (speechMp3 below gives the small MP3 form). `how` tells where it came from: memory | disk | joined | synth. */
export async function speech(text, lang, voice) {
  const clean = String(text || '').trim().slice(0, 600);
  const v = MITHI_VOICES.has(voice) ? voice : 'anirban';
  const k = keyOf(clean, lang, v);
  const hit = mem.get(k);
  if (hit) { stats.hits++; remember(k, hit); return { buf: hit, how: 'memory' }; }
  const f = fileOf(k);
  try {
    const buf = await fs.promises.readFile(f);
    remember(k, buf); stats.disk++;
    void fs.promises.utimes(f, new Date(), new Date()).catch(() => {});
    return { buf, how: 'disk' };
  } catch { /* not on disk */ }
  const going = flying.get(k);
  if (going) {
    stats.joined++;
    try { return { buf: await going, how: 'joined' }; } catch (e) { if (e.buf) return { buf: e.buf, how: 'fallback' }; throw e; }
  }
  const p = synth(clean, lang, v).then((buf) => {
    remember(k, buf);
    if (clean.length <= 220) void fs.promises.writeFile(f, buf).catch(() => {});   // long one-off pieces are not worth keeping
    return buf;
  }).finally(() => flying.delete(k));
  flying.set(k, p);
  try { return { buf: await p, how: 'synth' }; } catch (e) {
    if (e.buf) return { buf: e.buf, how: 'fallback' };
    stats.failed++; throw e;
  }
}

const memMp3 = new Map();     // key -> MP3 Buffer (most recent last)
const flyingMp3 = new Map();  // key -> Promise<Buffer|null>
function rememberMp3(k, buf) { memMp3.delete(k); memMp3.set(k, buf); if (memMp3.size > MEM_MAX) memMp3.delete(memMp3.keys().next().value); }
export { mp3Stats };

/** MP3 bytes for one piece (Phase 2: ~10x smaller than WAV). Made from the cached WAV once, then cached itself
 *  (memory + disk, same key). Falls back to the WAV ({ wav: true }) when encoding is not possible. */
export async function speechMp3(text, lang, voice) {
  const clean = String(text || '').trim().slice(0, 600);
  const v = MITHI_VOICES.has(voice) ? voice : 'anirban';
  const k = keyOf(clean, lang, v);
  const hit = memMp3.get(k);
  if (hit) { stats.hits++; rememberMp3(k, hit); return { buf: hit, how: 'memory' }; }
  const f = fileOf(k, 'mp3');
  try {
    const buf = await fs.promises.readFile(f);
    if (buf.length > 64) { rememberMp3(k, buf); stats.disk++; void fs.promises.utimes(f, new Date(), new Date()).catch(() => {}); return { buf, how: 'disk' }; }
  } catch { /* not on disk */ }
  const w = await speech(clean, lang, v);              // the WAV (its own cache, in-flight sharing and fallback)
  if (w.how === 'fallback') return { ...w, wav: true }; // the stand-in voice is never cached, so not encoded either
  let going = flyingMp3.get(k);
  if (!going) {
    going = wavToMp3(w.buf).then((mp3) => {
      if (mp3) { rememberMp3(k, mp3); if (clean.length <= 220) void fs.promises.writeFile(f, mp3).catch(() => {}); }
      return mp3;
    }).finally(() => flyingMp3.delete(k));
    flyingMp3.set(k, going);
  }
  const mp3 = await going;
  return mp3 ? { buf: mp3, how: w.how } : { ...w, wav: true };
}

/** Start making the first pieces of a reply before the app asks for them. Never throws. */
export function prewarm(chunks, lang, voice, n = 2) {
  if (!MITHI_LANGS.has(lang)) return;
  (async () => { for (const c of chunks.slice(0, n)) { try { await speech(c, lang, voice); } catch { return; } } })();
}

/** Keep the disk cache under its size cap by dropping the least recently used files. */
export async function trimCache() {
  try {
    const names = (await fs.promises.readdir(DIR)).filter((n) => n.endsWith('.wav') || n.endsWith('.mp3'));
    const files = await Promise.all(names.map(async (n) => { const s = await fs.promises.stat(path.join(DIR, n)); return { n, size: s.size, t: s.mtimeMs }; }));
    let total = files.reduce((a, f) => a + f.size, 0);
    if (total <= DISK_MAX_MB * 1048576) return;
    for (const f of files.sort((a, b) => a.t - b.t)) {
      if (total <= DISK_MAX_MB * 0.8 * 1048576) break;
      await fs.promises.unlink(path.join(DIR, f.n)).catch(() => {});
      total -= f.size;
    }
  } catch { /* cache dir unreadable: nothing to trim */ }
}
setInterval(trimCache, 30 * 60 * 1000).unref();

export async function mithiUp() {
  for (const url of [MITHI, FALLBACK].filter(Boolean)) {
    try { if ((await fetch(`${url}/api/info`, { headers: auth(url), signal: AbortSignal.timeout(3000) })).ok) return true; } catch { /* try the next */ }
  }
  return false;
}

/** Short opening reactions the tutor is asked to start with. Made once per voice in the background, so they play at once. */
export const REACTIONS = ['Nice!', 'Got it!', 'Oh, I see.', 'Great!', 'Hmm, okay.', 'Interesting!', 'I see.', 'Okay!', 'Wow!', "That's great!", 'Good one!', 'Right.', 'Sure!', 'Oh no!', 'Well done!', 'Good try!', 'Sounds good!', 'Really?', 'Of course!', 'Thank you!'];
const WARM_VOICES = ['anirban', 'ahana', 'vasant', 'charvi', 'siddhant', 'ammu', 'rahul', 'sandeep', 'savita', 'nova', 'abhijeet', 'anil', 'supernova'];      // the companions
export async function warmCommon() {
  if (!(await mithiUp())) return;
  let made = 0;
  for (const voice of WARM_VOICES) for (const text of REACTIONS) {
    while (flying.size) await new Promise((r) => setTimeout(r, 1500));       // a learner is waiting for speech: they go first
    try { if ((await speech(text, 'en', voice)).how === 'synth') made++; } catch { return; }
  }
  console.log(`speech warm-up done: ${made} new pieces`);
}
