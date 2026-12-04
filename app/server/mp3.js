// WAV -> MP3 for the voice (Phase 2 "smaller voice audio"): ~5 KB per second of speech instead of ~48 KB.
// The encoder (pure JS, @breezystack/lamejs, LGPL-3.0, runs only on the server) works in one worker thread, so a long
// piece never holds up the API. Any problem (odd WAV, worker crash, slow) answers null and the caller sends the WAV.
import { Worker } from 'node:worker_threads';

const KBPS_HI = 40;          // 22.05 kHz and up: clear speech
const KBPS_LO = 32;          // lower sample rates
const LIMIT_MS = 4000;

/** 16-bit PCM WAV -> { rate, channels, pcm: Int16Array } or null when it is not a WAV we can read. */
export function readWav(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let at = 12, fmt = null, data = null;
  while (at + 8 <= buf.length) {
    const id = buf.toString('ascii', at, at + 4); let size = buf.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === 'data' && (size === 0 || size === 0xffffffff || body + size > buf.length)) size = buf.length - body;   // streamed WAVs leave the size open
    if (id === 'fmt ') fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    if (id === 'data') { data = buf.subarray(body, body + size); break; }
    at = body + size + (size & 1);
  }
  if (!fmt || !data || (fmt.format !== 1 && fmt.format !== 0xfffe) || fmt.bits !== 16 || fmt.channels < 1 || fmt.channels > 2 || fmt.rate < 8000 || fmt.rate > 48000) return null;
  const n = Math.floor(data.length / 2);
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) pcm[i] = data.readInt16LE(i * 2);
  return { rate: fmt.rate, channels: fmt.channels, pcm };
}

const WORKER = `
const { parentPort } = require('node:worker_threads');
let lame = null;
const { workerData } = require('node:worker_threads');
parentPort.on('message', async ({ id, rate, channels, kbps, pcm }) => {
  try {
    if (!lame) lame = await import(workerData.lame);
    const enc = new lame.Mp3Encoder(1, rate, kbps);
    let mono = pcm;
    if (channels === 2) { mono = new Int16Array(pcm.length >> 1); for (let i = 0; i < mono.length; i++) mono[i] = (pcm[2 * i] + pcm[2 * i + 1]) >> 1; }
    const parts = []; const STEP = 1152 * 16;
    for (let i = 0; i < mono.length; i += STEP) { const b = enc.encodeBuffer(mono.subarray(i, i + STEP)); if (b.length) parts.push(Buffer.from(b.buffer, b.byteOffset, b.length)); }
    const end = enc.flush(); if (end.length) parts.push(Buffer.from(end.buffer, end.byteOffset, end.length));
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));   // own memory (not the shared Buffer pool), so it can be handed over
    let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
    parentPort.postMessage({ id, mp3: out }, [out.buffer]);
  } catch (e) { parentPort.postMessage({ id, error: String(e && e.message || e) }); }
});`;

let worker = null;
let seq = 0;
const waiting = new Map();     // id -> { resolve, timer }
function start() {
  if (worker) return worker;
  worker = new Worker(WORKER, { eval: true, workerData: { lame: import.meta.resolve('@breezystack/lamejs') } });
  worker.unref();
  worker.on('message', ({ id, mp3, error }) => {
    const w = waiting.get(id); if (!w) return;
    waiting.delete(id); clearTimeout(w.timer);
    if (error) console.error('mp3 encode:', error); w.resolve(error || !mp3 ? null : Buffer.from(mp3.buffer, mp3.byteOffset, mp3.byteLength));
  });
  const fail = () => { worker = null; for (const [id, w] of waiting) { clearTimeout(w.timer); w.resolve(null); waiting.delete(id); } };
  worker.on('error', (e) => { console.error('mp3 worker:', String(e?.message).slice(0, 160)); fail(); });
  worker.on('exit', fail);
  return worker;
}

export const mp3Stats = { encoded: 0, failed: 0, lastMs: 0, wavBytes: 0, mp3Bytes: 0 };

/** MP3 bytes for a 16-bit PCM WAV, or null (not a readable WAV, encoder trouble, or took too long). Never throws. */
export async function wavToMp3(wav) {
  const w = readWav(wav);
  if (!w || w.pcm.length < 32) { mp3Stats.failed++; if (process.env.MP3_DEBUG) console.error('mp3: not a readable wav', wav?.length); return null; }
  const t = Date.now();
  const out = await new Promise((resolve) => {
    let wk; try { wk = start(); } catch { resolve(null); return; }
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); resolve(null); }, LIMIT_MS);
    waiting.set(id, { resolve, timer });
    const pcm = w.pcm;
    wk.postMessage({ id, rate: w.rate, channels: w.channels, kbps: w.rate >= 22050 ? KBPS_HI : KBPS_LO, pcm }, [pcm.buffer]);
  });
  if (!out || out.length < 64) { mp3Stats.failed++; if (process.env.MP3_DEBUG) console.error('mp3: no output', Date.now() - t); return null; }
  mp3Stats.encoded++; mp3Stats.lastMs = Date.now() - t; mp3Stats.wavBytes += wav.length; mp3Stats.mp3Bytes += out.length;
  return out;
}
