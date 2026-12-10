// Voice engine: microphone capture with silence detection, Mithi v2 Flash playback
// (browser speech synthesis as fallback), and a ready-made conversation loop hook.
import { useCallback, useEffect, useRef, useState } from 'react';
import { motionValue } from 'framer-motion';
import { ApiError, api, timedFetch, type ChatReply } from './api';
import { apiUrl, authHeaders, sessionExpired } from './config';
import { audioGet, audioKeep } from './audioCache';
import { createWaits } from './callTime';
import { DegradedReply, END_WAIT_MIN, RetryStopped, patientWait, shouldAutoResume, troubleKind, withRetry, type Trouble } from './retry';
import { logEvent, type EventProps } from './events';
import { tutorProfile, useStore, voiceOf, type Correction, type Turn } from './store';
import type { Companion } from './data';
import { bargeDetector, startVad, vadSupported, type VadHandle } from './vad';

/** 0..1 live levels. Use with framer-motion (`useTransform`, `style`) — they never trigger re-renders. */
export const micLevel = motionValue(0);
export const outLevel = motionValue(0);

const BCP47: Record<string, string> = { en: 'en-IN', hi: 'hi-IN', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', ja: 'ja-JP', ko: 'ko-KR', ar: 'ar-SA', ta: 'ta-IN', te: 'te-IN', bn: 'bn-IN', mr: 'mr-IN', kn: 'kn-IN', gu: 'gu-IN', ml: 'ml-IN', pa: 'pa-IN' };

let ctx: AudioContext | null = null;
export function audioCtx(): AudioContext {
  if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// ------------------------------------------------------------------ playback
let currentStop: (() => void) | null = null;
const ttsCache = new Map<string, Promise<ArrayBuffer | null>>();

let speakSeq = 0;
let wakeQueue: (() => void) | null = null;        // a speech queue (streamed reply) waiting for its next piece
/** Answers the learner is waiting for right now: a long dead wait does not count as call time (callTime.ts). */
const waits = createWaits();
const awaitSpeech = async <T,>(p: T): Promise<Awaited<T>> => { const done = waits.begin('tts'); try { return await p; } finally { done(); } };
/** Stop whatever is being spoken right now. */
export function stopSpeaking() { waits.clear('tts'); speakSeq++; currentStop?.(); currentStop = null; wakeQueue?.(); outLevel.set(0); }

/** Compressed voice (Phase 2): the server sends MP3 (~5 KB/s instead of ~48 KB/s WAV) when the app asks for it.
 *  The first MP3 is test-decoded once; a WebView that cannot decode it gets WAV from then on (and for that piece). */
let mp3State: 'unknown' | 'ok' | 'bad' = (() => {
  try { return typeof Audio !== 'undefined' && new Audio().canPlayType('audio/mpeg') ? 'unknown' : 'bad'; } catch { return 'bad'; }
})();
const isMp3 = (b: ArrayBuffer) => { const u = new Uint8Array(b, 0, Math.min(3, b.byteLength)); return (u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) || (u[0] === 0xff && (u[1] & 0xe0) === 0xe0); };
async function mp3Decodes(b: ArrayBuffer): Promise<boolean> { try { await audioCtx().decodeAudioData(b.slice(0)); return true; } catch { return false; } }

/**
 * FEAT-022 Part 5: speech for one piece, from the audio saved for the offline lessons when it is there (no network needed),
 * else fetchTts(); audio that belongs to the saved lessons is kept. Kept outside fetchTts() on purpose (that function is
 * also changed by other work).
 */
async function speechBytes(text: string, lang: string, voice: string): Promise<ArrayBuffer | null> {
  const saved = await audioGet(lang, voice, text).catch(() => null);
  if (saved) return saved;
  const buf = await fetchTts(text, lang, voice);
  if (buf) audioKeep(lang, voice, text, buf);   // kept only when it belongs to the saved lessons
  return buf;
}
/** Audio bytes (MP3 or WAV) for one piece of speech (null = Mithi cannot do it, use the device voice). Same request twice shares one download. */
function fetchTts(text: string, lang: string, voice: string): Promise<ArrayBuffer | null> {
  const key = `${lang}|${voice}|${text}`;
  const hit = ttsCache.get(key); if (hit) return hit;
  const get = async (mp3: boolean): Promise<ArrayBuffer | null> => {
    const r = await timedFetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(mp3 ? { Accept: 'audio/mpeg, audio/wav;q=0.5' } : { Accept: 'audio/wav' }), ...authHeaders() }, body: JSON.stringify({ text, lang, voice }) });
    if (!r.ok) return null;
    const buf = await r.arrayBuffer();
    return buf.byteLength > 44 ? buf : null;
  };
  const p = (async () => {
    try {
      const buf = await get(mp3State !== 'bad');
      if (buf && mp3State === 'unknown' && isMp3(buf)) {
        mp3State = (await mp3Decodes(buf)) ? 'ok' : 'bad';
        if (mp3State === 'bad') return await get(false);
      }
      return buf;
    } catch { return null; }
  })();
  ttsCache.set(key, p);
  void p.then((b) => { if (!b) ttsCache.delete(key); });
  if (ttsCache.size > 80) ttsCache.delete(ttsCache.keys().next().value as string);
  return p;
}

const wordCount = (x: string) => x.split(' ').length;
/**
 * Cut text into small speakable pieces so sound starts almost at once: a short opening reaction on its own, then
 * sentences, with long sentences cut at their commas. Must stay identical to chunkSpeech() in server/tts.js
 * (the server starts synthesising the same pieces before the app asks for them).
 */
export function chunkSpeech(text: string): string[] {
  const clean = text.replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?।॥。！？])\s+/).filter(Boolean);
  const out: string[] = [];
  for (const sn of sentences) {
    const clauses = wordCount(sn) > 9 ? sn.split(/(?<=[,;:—])\s+/).filter(Boolean) : [sn];
    let cur = '';
    for (const c of clauses) {
      if (!cur) cur = c;
      else if (wordCount(cur) < 4 || wordCount(cur) + wordCount(c) <= 9) cur = `${cur} ${c}`;
      else { out.push(cur); cur = c; }
    }
    if (cur) out.push(cur);
  }
  if (out.length > 1 && wordCount(out[0]) <= 4) return out;
  const m = out[0].match(/^(.{1,28}?[,!?.])\s+(.+)$/);
  if (m && wordCount(m[1]) <= 4 && wordCount(m[2]) >= 3) out.splice(0, 1, m[1], m[2]);
  return out;
}

/**
 * Speak text aloud. Uses Mithi v2 Flash (English + 10 Indian languages); other languages fall back to
 * the device voice. Long text is synthesised sentence by sentence so the first words play quickly.
 * Resolves when playback ends or is stopped. Must first be called after a user tap.
 * `onStart` fires when audio actually begins (never when nothing can be played).
 * `deviceFallback: false` never uses the phone's own voice (a preview of a named voice must not play another voice).
 * Resolves `false` only when no audio at all could be produced (speech server unreachable and no usable device
 * voice); `true` otherwise, also when playback was stopped early. Callers that do not care can ignore the value.
 */
export async function speak(text: string, opts: { lang?: string; voice?: string; rate?: number; onStart?: () => void; chunks?: string[]; deviceFallback?: boolean; onTiming?: (t: { ttsMs: number }) => void } = {}): Promise<boolean> {
  stopSpeaking();
  const my = speakSeq;
  const clean = text.replace(/[*_#`]/g, '').trim();
  if (!clean) return true;
  const lang = opts.lang || 'en';
  const voice = opts.voice || 'anirban';
  const rate = opts.rate ?? useStore.getState().settings.speed;
  const chunks = opts.chunks?.length ? opts.chunks : chunkSpeech(clean);
  // ask for the first two pieces at once: the server makes them one after the other, so the second is
  // usually ready by the time the first has played
  const want = (i: number) => (i < chunks.length ? speechBytes(chunks[i], lang, voice) : null);
  const asked0 = performance.now();
  let next = want(0); let after = want(1);
  let started = false;
  const onStart = () => { if (!started && my === speakSeq) { started = true; opts.onStart?.(); } };
  for (let i = 0; i < chunks.length; i++) {
    const wav = await awaitSpeech(next);
    if (i === 0) opts.onTiming?.({ ttsMs: Math.round(performance.now() - asked0) });
    if (my !== speakSeq) return true;
    next = after; after = want(i + 2);
    // a piece the speech server could not make (or whose audio cannot be decoded) is read by the device voice, if allowed
    const played = (wav ? await playWav(wav, rate, onStart) : false) || (my === speakSeq && opts.deviceFallback !== false && await speakDevice(chunks[i], lang, rate, onStart));
    if (my !== speakSeq) return true;
    // nothing audible for the very first piece: the rest would fail the same way, so say so now instead of staying silent
    if (!played && !started) return false;
  }
  return started;
}

interface SpeechQueue { push: (text: string) => void; end: () => void; done: Promise<boolean>; }
/**
 * speak() for a reply that is still arriving (FEAT-001 streaming): pieces are spoken in order as they are pushed, the next two are fetched
 * while one plays, end() says no more will come. stopSpeaking() ends it like any other speech. `done` resolves like speak().
 */
function speechQueue(opts: { lang: string; voice: string; rate?: number; onStart?: () => void; onTiming?: (t: { ttsMs: number }) => void }): SpeechQueue {
  stopSpeaking();
  const my = speakSeq;
  const rate = opts.rate ?? useStore.getState().settings.speed;
  const pieces: string[] = []; const wavs: Promise<ArrayBuffer | null>[] = [];
  let ended = false; let wake: (() => void) | null = null; let at = 0; let asked0 = 0; let started = false;
  const want = (i: number) => { if (i < pieces.length && !wavs[i]) { if (i === 0) asked0 = performance.now(); wavs[i] = speechBytes(pieces[i], opts.lang, opts.voice); } };
  const poke = () => { const w = wake; wake = null; w?.(); };
  const onStart = () => { if (!started && my === speakSeq) { started = true; opts.onStart?.(); } };
  const done = (async () => {
    for (let i = 0; ; i++) {
      while (i >= pieces.length) {
        if (ended || my !== speakSeq) return started;
        await new Promise<void>((r) => { wake = r; wakeQueue = poke; });
      }
      if (my !== speakSeq) return true;
      at = i; want(i); want(i + 1);
      const wav = await awaitSpeech(wavs[i]);
      if (i === 0) opts.onTiming?.({ ttsMs: Math.round(performance.now() - asked0) });
      if (my !== speakSeq) return true;
      want(i + 2);
      const played = (wav ? await playWav(wav, rate, onStart) : false) || (my === speakSeq && await speakDevice(pieces[i], opts.lang, rate, onStart));
      if (my !== speakSeq) return true;
      if (!played && !started) return false;
    }
  })();
  return {
    push: (t) => { if (ended || my !== speakSeq || !t.trim()) return; pieces.push(t); if (pieces.length - 1 <= at + 1) want(pieces.length - 1); poke(); },
    end: () => { ended = true; poke(); },
    done,
  };
}

/** Resolves true when the clip was played (or stopped while playing), false when it could not be decoded. */
function playWav(wav: ArrayBuffer, rate: number, onStart: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    const ac = audioCtx();
    ac.decodeAudioData(wav.slice(0)).then((buf) => {
      const src = ac.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
      const an = ac.createAnalyser(); an.fftSize = 512;
      src.connect(an); an.connect(ac.destination);
      const data = new Uint8Array(an.fftSize);
      let raf = 0; let done = false;
      const tick = () => { an.getByteTimeDomainData(data); let s = 0; for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; s += v * v; } outLevel.set(Math.min(1, Math.sqrt(s / data.length) * 4)); raf = requestAnimationFrame(tick); };
      const finish = () => { if (done) return; done = true; cancelAnimationFrame(raf); outLevel.set(0); try { src.stop(); } catch { /* already stopped */ } if (currentStop === finish) currentStop = null; resolve(true); };
      src.onended = finish; currentStop = finish; src.start(); onStart(); tick();
    }).catch(() => resolve(false));
  });
}

/** The phone's own voice. Resolves true when it really started speaking, false when the device has no usable voice. */
function speakDevice(text: string, lang: string, rate: number, onStart: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return resolve(false);
    const u = new SpeechSynthesisUtterance(text); u.lang = BCP47[lang] || lang; u.rate = rate;
    const v = synth.getVoices().find((x) => x.lang.toLowerCase().startsWith(lang)); if (v) u.voice = v;
    let t = 0; let pulse = 0;
    let done = false; let began = false;
    // stopped by the app (stopSpeaking): that is not a device failure
    const stop = () => { began = true; finish(); };
    const finish = () => { if (done) return; done = true; clearTimeout(silent); clearInterval(pulse); outLevel.set(0); synth.cancel(); if (currentStop === stop) currentStop = null; resolve(began); };
    // some WebViews accept the utterance and then never speak nor report an error: do not wait for ever
    const silent = window.setTimeout(() => { if (!began) finish(); }, 4000);
    u.onstart = () => { if (done || began) return; began = true; onStart(); pulse = window.setInterval(() => { t += 0.35; outLevel.set(0.35 + Math.abs(Math.sin(t)) * 0.4); }, 90); };
    u.onend = finish; u.onerror = finish; currentStop = stop;
    try { synth.speak(u); } catch { finish(); }
  });
}

// ---------------------------------------------------------------- microphone
let stream: MediaStream | null = null;
let analyser: AnalyserNode | null = null;

export type MicProblem = 'denied' | 'busy' | 'missing' | 'other';
let lastMicProblem: MicProblem | null = null;
/** Why the last microphone request failed (null = it did not fail). denied = switched off for the app, busy = another app holds it, missing = no microphone. */
export const micProblem = (): MicProblem | null => lastMicProblem;
const micProblemOf = (e: unknown): MicProblem => {
  const n = (e as { name?: string } | null)?.name;
  return n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError' ? 'denied'
    : n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError' ? 'busy'
    : n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError' ? 'missing' : 'other';
};

/** Ask for the microphone (call from a tap). Returns false if denied/unavailable; `micProblem()` then says why. */
export async function ensureMic(): Promise<boolean> {
  if (stream && stream.active) return true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) { lastMicProblem = 'other'; useStore.getState().set({ micGranted: false }); return false; }
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const ac = audioCtx(); const src = ac.createMediaStreamSource(stream);
    analyser = ac.createAnalyser(); analyser.fftSize = 1024; src.connect(analyser);
    useStore.getState().set({ micGranted: true });
    lastMicProblem = null;
    return true;
  } catch (e) { lastMicProblem = micProblemOf(e); useStore.getState().set({ micGranted: false }); return false; }
}
export function releaseMic() { dropBarge(); stream?.getTracks().forEach((t) => t.stop()); stream = null; analyser = null; micLevel.set(0); }

const recMime = () => (MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '');

// FEAT-022 Part 3: the recording started the moment the learner talked over Kai. It begins with the last ~0.6 s heard before the
// barge-in was decided (the pre-roll) followed by the live microphone delayed by the same time, so the first words are kept;
// listenOnce() takes it over and stops it `tailMs` after the end of speech (that delay) so the last words are kept too.
interface BargeRec { rec: MediaRecorder; chunks: BlobPart[]; tailMs: number; at: number; done: () => void; }
let barge: BargeRec | null = null;
function dropBarge() { const b = barge; barge = null; if (!b) return; b.rec.onstop = null; try { b.rec.stop(); } catch { /* not recording */ } b.done(); }
function startBargeRec(pre: { samples: Float32Array; rate: number } | null) {
  dropBarge();
  if (!stream || typeof MediaRecorder === 'undefined') return;
  const mime = recMime(); const opts = mime ? { mimeType: mime } : undefined;
  const nodes: AudioNode[] = []; const done = () => { for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } } };
  let rec: MediaRecorder; let tailMs = 0;
  try {
    const ac = audioCtx();
    if (!pre || !pre.samples.length || typeof ac.createMediaStreamDestination !== 'function') throw new Error('no pre-roll');
    const dest = ac.createMediaStreamDestination();
    const buf = ac.createBuffer(1, pre.samples.length, pre.rate); buf.getChannelData(0).set(pre.samples);
    const old = ac.createBufferSource(); old.buffer = buf;
    const live = ac.createMediaStreamSource(stream); const delay = ac.createDelay(2);
    tailMs = Math.round((pre.samples.length / pre.rate) * 1000); delay.delayTime.value = tailMs / 1000;
    old.connect(dest); live.connect(delay); delay.connect(dest); nodes.push(old, live, delay);
    rec = new MediaRecorder(dest.stream, opts); old.start();
  } catch {
    done(); nodes.length = 0; tailMs = 0;
    try { rec = new MediaRecorder(stream, opts); } catch { return; }   // no pre-roll: record from now on
  }
  const b: BargeRec = { rec, chunks: [], tailMs, at: performance.now(), done };
  rec.ondataavailable = (e) => { if (e.data.size) b.chunks.push(e.data); };
  try { rec.start(250); } catch { done(); return; }
  barge = b;
  // nobody took it over (the call ended, the loop stopped): throw it away
  window.setTimeout(() => { if (barge === b) dropBarge(); }, 4000);
}
const takeBarge = (): BargeRec | null => { const b = barge; barge = null; return b && b.rec.state === 'recording' ? b : (b?.done(), null); };

function rms(): number {
  if (!analyser) return 0;
  const d = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(d);
  let s = 0; for (let i = 0; i < d.length; i++) { const v = (d[i] - 128) / 128; s += v * v; }
  return Math.sqrt(s / d.length);
}

export interface ListenResult {
  blob: Blob | null; reason: 'speech' | 'silence' | 'cancel' | 'max';
  /** performance.now() when the learner's voice last stopped (or when the turn was ended by a tap / the time limit) */
  speechEndAt?: number;
  /** performance.now() when the end of the turn was decided */
  detectedAt?: number;
}
/** FEAT-001 adaptive end of speech: wait `fastMs` after clear speech, `slowMs` after a hesitation, never less than `floorMs`. */
export interface AdaptiveSilence { fastMs: number; slowMs: number; floorMs: number; }
/**
 * How long to wait for more speech. Clear speech = at least 0.9 s of voice in total and a last sound of at least 0.35 s: then `fastMs`
 * (halfway to `slowMs` when this speaker already paused for over 0.4 s mid-turn). A very short last sound ("umm", one word) or very
 * little speech so far counts as a hesitation: `slowMs`.
 */
export function endWait(a: AdaptiveSilence, voicedMs: number, lastRunMs: number, longGaps: number): number {
  const clear = voicedMs >= 900 && lastRunMs >= 350;
  const w = clear ? (longGaps > 0 ? (a.fastMs + a.slowMs) / 2 : a.fastMs) : a.slowMs;
  return Math.max(a.floorMs, Math.round(w));
}
let cancelListen: ((keep: boolean) => void) | null = null;
/** Stop the current recording early. `keep` = true sends what was recorded so far. */
export function stopListening(keep = true) { cancelListen?.(keep); }

/**
 * Record one utterance. Ends automatically ~1.8 s after the speaker stops,
 * after `noSpeechMs` if nothing was said (reason 'silence'), or at `maxMs`.
 */
export function listenOnce(opts: { noSpeechMs?: number; endSilenceMs?: number; maxMs?: number; adaptive?: AdaptiveSilence } = {}): Promise<ListenResult> {
  const noSpeechMs = opts.noSpeechMs ?? 9000, endSilenceMs = opts.endSilenceMs ?? END_WAIT_MIN.slowMs, maxMs = opts.maxMs ?? 30000;
  return new Promise((resolve) => {
    if (!stream) return resolve({ blob: null, reason: 'cancel' });
    // FEAT-022: the learner already started talking over Kai: carry on with that recording (it holds the first words)
    const b = takeBarge();
    const mime = recMime();
    const rec = b ? b.rec : new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: BlobPart[] = b ? b.chunks : [];
    let spoke = !!b, loudMs = 0, quietMs = 0, reason: ListenResult['reason'] = 'speech', keepAudio = true, ended = false;
    // FEAT-001: voice so far, start of the current stretch of voice (dips under 200 ms between syllables do not end it), long pauses
    let voiced = b ? 300 : 0, runStart = b ? b.at - 300 : 0, lastLoud = b ? performance.now() : 0, gaps = 0, endAt = 0, decidedAt = 0;
    const t0 = performance.now(); let last = t0; let raf = 0; let floor = 0.012;
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => { b?.done(); cancelAnimationFrame(raf); micLevel.set(0); cancelListen = null; resolve({ blob: keepAudio && spoke && chunks.length ? new Blob(chunks, { type: rec.mimeType || 'audio/webm' }) : null, reason, speechEndAt: endAt, detectedAt: decidedAt }); };
    // a barge-in recording runs `tailMs` behind the microphone: stop it that much later so the last words are in it
    const end = (r: ListenResult['reason'], keep = true) => { if (ended) return; ended = true; cancelAnimationFrame(raf); reason = r; keepAudio = keep; decidedAt = performance.now(); endAt = endAt || decidedAt; const halt = () => { try { rec.stop(); } catch { resolve({ blob: null, reason: r }); } }; if (b?.tailMs && keep) window.setTimeout(halt, b.tailMs); else halt(); };
    cancelListen = (keep: boolean) => { if (keep) spoke = spoke || chunks.length > 0 || true; end(keep ? 'speech' : 'cancel', keep); };
    const tick = () => {
      const now = performance.now(); const dt = now - last; last = now;
      const level = rms(); micLevel.set(Math.min(1, level * 6));
      if (!spoke) floor = floor * 0.95 + Math.min(level, 0.03) * 0.05;
      const thr = Math.max(0.022, floor * 2.6);
      if (level > thr) {
        if (!runStart || quietMs > 200) { if (spoke && quietMs > 400) gaps++; runStart = now; } else voiced += quietMs;
        voiced += dt; lastLoud = now;
        loudMs += dt; quietMs = 0; if (loudMs > 140) spoke = true;
      } else { quietMs += dt; if (!spoke) loudMs = Math.max(0, loudMs - dt); }
      const wait = opts.adaptive ? endWait(opts.adaptive, voiced, lastLoud - runStart, gaps) : endSilenceMs;
      if (spoke && quietMs > wait) { endAt = now - quietMs; return end('speech'); }
      if (!spoke && now - t0 > noSpeechMs) return end('silence', false);
      if (now - t0 > maxMs) return end('max');
      raf = requestAnimationFrame(tick);
    };
    if (!b) rec.start(250);
    tick();
  });
}

// --------------------------------------------------------- conversation hook
export type { Trouble };
export const DAILY_LIMIT_TEXT = 'You have used today’s free talk time. It comes back tomorrow.';
const troubleOf = (e: unknown): Trouble => troubleKind(e, typeof navigator === 'undefined' || navigator.onLine !== false);
/** The tutor answered, but only with its "I cannot think right now" stand-in line: that is a failure, not a turn. */
const unusable = (r: ChatReply | null | undefined) => !r || typeof r.reply !== 'string' || !r.reply.trim() || r.degraded === true;
export type Phase ='idle' | 'speaking' | 'listening' | 'thinking' | 'paused';
/**
 * The speech-to-text language for free talk. An English learner often answers in Hindi or Hinglish, so the language is not
 * forced then ('auto'). Pronunciation checks and word drills do not use this: they name the language they expect.
 */
export const talkSttLang = (learn: string) => (learn === 'en' ? 'auto' : learn);
/** A step that was waiting to be retried when the call was paused: done again on resume. */
type Owed = { at: 'greet' } | { at: 'reply' } | { at: 'listen'; blob: Blob; marks: TurnMarks };

// ------------------------------------------------- FEAT-001: streaming switch and timing of one voice turn
/** What the server offers: streaming on/off and the adaptive end-of-speech wait. Older server or any failure = off (the old loop). */
export interface VoiceCaps { stream: boolean; endSilence?: AdaptiveSilence; }
let capsP: Promise<VoiceCaps> | null = null;
const OFF: VoiceCaps = { stream: false };
/**
 * Asked once per app start (GET /api/chat/stream). The server switch VOICE_STREAMING decides; on this phone
 * localStorage 'bolo-voice-stream' = 'off' forces the old loop. A failed check is asked again next time.
 */
export function voiceCaps(): Promise<VoiceCaps> {
  if (!capsP) {
    capsP = (async (): Promise<VoiceCaps> => {
      try { if (localStorage.getItem('bolo-voice-stream') === 'off') return OFF; } catch { /* no storage */ }
      const r = await timedFetch('/api/chat/stream', { headers: authHeaders() }, 5000);
      if (r.status === 404) return OFF;                                  // an older server: no streaming
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json() as { stream?: unknown; endSilence?: Partial<AdaptiveSilence> };
      const es = j.endSilence; const n = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 300 && v <= 4000;
      if (j.stream !== true) return OFF;
      return es && n(es.fastMs) && n(es.slowMs) && n(es.floorMs) ? { stream: true, endSilence: patientWait({ fastMs: es.fastMs, slowMs: es.slowMs, floorMs: es.floorMs }) } : { stream: true };
    })().catch(() => { capsP = null; return OFF; });
  }
  return capsP;
}
const streamOff = () => { capsP = Promise.resolve(OFF); };

/** performance.now() marks of one spoken turn. Only numbers leave the phone (event voice_turn), never text or audio. */
interface TurnMarks { stream: boolean; speechEndAt: number; detectedAt: number; sttAt?: number; sttDone?: number; askAt?: number; replyAt?: number; ttsMs?: number; audioAt?: number; meta?: StreamMeta | null; degraded?: boolean; cut?: boolean; cutBy?: 'voice' | 'tap'; }
interface StreamMeta { ttftMs?: number | null; llmMs?: number; provider?: string | null; model?: string | null; }
function reportTurn(m: TurnMarks) {
  const props: EventProps = { stream: m.stream };
  const put = (k: string, v: unknown) => { if (typeof v === 'number' && Number.isFinite(v) && v >= 0) props[k] = Math.round(v); else if (typeof v === 'string' && v) props[k] = v; };
  const ms = (a?: number, b?: number) => (a !== undefined && b !== undefined && b >= a ? b - a : undefined);
  put('silenceMs', ms(m.speechEndAt, m.detectedAt)); put('sttMs', ms(m.sttAt, m.sttDone)); put('replyMs', ms(m.askAt, m.replyAt));
  put('ttsMs', m.ttsMs); put('firstAudioMs', ms(m.speechEndAt, m.audioAt));
  if (m.meta) { put('ttftMs', m.meta.ttftMs); put('llmMs', m.meta.llmMs); put('provider', m.meta.provider); put('model', m.meta.model); }
  if (m.degraded) props.degraded = true;
  if (m.cut) props.cut = true;
  if (m.cut && m.cutBy) props.cutBy = m.cutBy;        // FEAT-022: the learner talked over Kai ('voice') or tapped ('tap')
  // 'voice_turn' is on the server allow-list (server/events.js); logEvent honours the learner's analytics opt-out
  logEvent('voice_turn', props);
}

class StreamOff extends Error {}
/** The tutor body, exactly as api.chat sends it. */
const chatBody = (messages: Turn[], companion: Companion, opts: { mode?: string; context?: string; missions?: string[]; missionsDone?: boolean[] }) => ({
  messages: messages.map((m) => ({ role: m.role, content: m.content })), companion: { name: companion.name, role: companion.role, personality: companion.personality },
  voice: voiceOf(companion), profile: tutorProfile(), mode: opts.mode || 'chat', context: opts.context || '', ...(opts.missions?.length ? { missions: opts.missions, missionsDone: opts.missionsDone } : {}),
});
/**
 * POST /api/chat/stream: onPiece(text) for each speakable piece as soon as the server sends it, then the same answer api.chat gives.
 * Throws StreamOff when the server has streaming switched off (404 / 503), ApiError otherwise (429 DAILY_LIMIT, status 0 = no answer).
 */
async function chatStreamed(body: unknown, onPiece: (t: string) => void, signal: AbortSignal): Promise<{ reply: ChatReply; meta: StreamMeta | null }> {
  const auth = authHeaders();
  const ac = new AbortController(); const stop = () => ac.abort(); signal.addEventListener('abort', stop);
  const timer = setTimeout(stop, 45000);
  const lost = () => new ApiError('/api/chat', 0, { error: ac.signal.aborted && !signal.aborted ? 'TIMEOUT' : 'NETWORK' });
  try {
    let r: Response;
    try { r = await fetch(apiUrl('/api/chat/stream'), { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body), signal: ac.signal }); } catch { throw lost(); }
    if (r.status === 404 || r.status === 503) throw new StreamOff();
    if (!r.ok || !r.body) {
      const j = await r.json().catch(() => null) as { error?: string; retryIn?: number } | null;
      if (r.status === 401 && auth.Authorization && auth.Authorization === authHeaders().Authorization) sessionExpired();
      throw new ApiError('/api/chat', r.status, j);
    }
    const reader = r.body.getReader(); const dec = new TextDecoder();
    let buf = ''; let reply: ChatReply | null = null; let meta: StreamMeta | null = null;
    for (;;) {
      let part: ReadableStreamReadResult<Uint8Array>;
      try { part = await reader.read(); } catch { throw lost(); }
      if (part.done) break;
      buf += dec.decode(part.value, { stream: true });
      for (let k = buf.indexOf('\n\n'); k >= 0; k = buf.indexOf('\n\n')) {
        const block = buf.slice(0, k); buf = buf.slice(k + 2);
        let ev = 'message'; let data = '';
        for (const line of block.split('\n')) { if (line.startsWith('event:')) ev = line.slice(6).trim(); else if (line.startsWith('data:')) data += line.slice(5).trim(); }
        let j: unknown; try { j = JSON.parse(data); } catch { continue; }
        const o = j && typeof j === 'object' ? j as Record<string, unknown> : null;
        if (!o) continue;
        if (ev === 'piece' && typeof o.text === 'string') onPiece(o.text);
        else if (ev === 'meta') meta = o as StreamMeta;
        else if (ev === 'done') reply = o as unknown as ChatReply;
      }
    }
    if (!reply) throw lost();
    return { reply, meta };
  } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); }
}

export interface ConversationOptions {
  companion: Companion;
  /** language being practised (defaults to the learner's target language) */
  lang?: string;
  mode?: string;
  /** extra instruction for the tutor in this mode (scenario brief, story state, game rules…) */
  context?: string;
  /** first line the companion says. If omitted the tutor generates one. */
  opener?: string;
  /** scenario missions, sent with each tutor turn so the tutor can judge them */
  missions?: string[];
  /** the missions already done (read fresh on every turn) */
  getMissionsDone?: () => boolean[];
  /** called after every tutor reply */
  onReply?: (reply: ChatReply, turns: Turn[]) => void;
  /** called with each transcribed learner utterance */
  onUser?: (text: string) => void;
}

/**
 * Full voice loop: companion speaks → mic listens → speech-to-text → tutor replies → repeat.
 * Call `start()` from a tap. Use `say(text)` for suggestion chips (zero typing fallback).
 */
export function useConversation(opts: ConversationOptions) {
  const o = useRef(opts); o.current = opts;
  const [phase, setPhase] = useState<Phase>('idle');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [correction, setCorrection] = useState<Correction | null>(null);
  const [misses, setMisses] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [micOk, setMicOk] = useState(true);
  // FEAT-022 Part 3: the voice detector runs, so talking over Kai interrupts him (false = tap only)
  const [bargeIn, setBargeIn] = useState(false);
  const vad = useRef<VadHandle | null>(null); const vadStream = useRef<MediaStream | null>(null);
  const phaseRef = useRef<Phase>('idle'); phaseRef.current = phase;
  const cutBy = useRef<'voice' | 'tap' | null>(null);
  // The tutor or the speech service could not be reached. The loop stops and says so: it never pretends to listen
  // and never makes up a reply. `retry()` picks up exactly where it stopped.
  // 'limit' = today's free AI allowance is used up: retrying cannot work, so the screen offers Close instead.
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const stuckAt = useRef<'greet' | 'reply' | 'listen' | null>(null);
  // for the automatic retry when the connection comes back (see the effect after `retry`)
  const stuckWhy = useRef<Trouble | null>(null); const userPaused = useRef(false); const autoUsed = useRef(false);
  const micRef = useRef(true);
  const turnsRef = useRef<Turn[]>([]); const alive = useRef(false); const paused = useRef(false); const busy = useRef(false);
  // FEAT-001: the streamed reply in flight; 'cut' = the learner tapped to interrupt (keep what was said), 'drop' = forget it quietly
  const streamAbort = useRef<AbortController | null>(null); const streamEnd = useRef<'cut' | 'drop' | null>(null);
  const endStream = (why: 'cut' | 'drop') => { if (streamAbort.current) { streamEnd.current = why; streamAbort.current.abort(); streamAbort.current = null; } };
  // Automatic retry. `reconnecting` = a request failed and is being tried again. `epoch` moves on when the current step and
  // loop are abandoned (a tapped reply, replay, end of call), so nothing old carries on beside the new one.
  const [reconnecting, setReconnecting] = useState(false);
  const epoch = useRef(0); const flight = useRef<symbol | null>(null); const wake = useRef<(() => void) | null>(null);
  const owed = useRef<Owed | null>(null);
  const attempt = async <T,>(fn: (answered: () => void) => Promise<T>, delivered?: () => boolean): Promise<T> => {
    const ep = epoch.current; const me = Symbol(); flight.current = me;
    try {
      const value = await withRetry(async () => { const answered = waits.begin(); try { return await fn(answered); } finally { answered(); } }, {
        delivered,
        stop: () => !alive.current || paused.current || ep !== epoch.current,
        onRetry: () => setReconnecting(true),
        sleep: (ms) => new Promise<void>((done) => { const t = window.setTimeout(done, ms); wake.current = () => { clearTimeout(t); done(); }; }),
      });
      autoUsed.current = false;                                     // it works again: the next outage gets its own automatic retry
      return value;
    } finally { if (flight.current === me) { flight.current = null; wake.current = null; setReconnecting(false); } }
  };
  /** A step failed for good (the failure screen), or its retry was stopped by a pause (kept for resume). */
  const failed = (step: Owed, why: unknown, ep: number) => {
    if (!alive.current || ep !== epoch.current) return;
    if (why instanceof RetryStopped) owed.current = step;
    else if (step.at !== 'listen' || !paused.current) halt(step.at, why);
  };

  const lang = () => o.current.lang || useStore.getState().learnLang;
  const push = (t: Turn) => { turnsRef.current = [...turnsRef.current, t]; setTurns(turnsRef.current); };

  useEffect(() => () => { alive.current = false; wake.current?.(); endStream('drop'); stopSpeaking(); stopListening(false); stopVad(); }, []);

  const stopVad = () => { vad.current?.stop(); vad.current = null; setBargeIn(false); };
  /** FEAT-022: talking over Kai = what a tap does, then listening at once with the words already heard kept. */
  const bargeNow = () => {
    if (phaseRef.current !== 'speaking' || !alive.current) return;
    startBargeRec(vad.current?.preroll(600) ?? null);
    cutBy.current = 'voice'; endStream('cut'); stopSpeaking();
    phaseRef.current = 'listening'; setPhase('listening');
  };
  /** Start the voice detector on the call's microphone (only when this phone can; it loads its files now, not at app start). */
  const armVad = () => {
    if (vad.current && vadStream.current === stream) return;
    if (vad.current) stopVad();                                     // the microphone was opened again: follow the new one
    if (!stream || !vadSupported()) return;
    vadStream.current = stream;
    const det = bargeDetector(); let was: Phase = 'idle';
    const h = startVad(stream, {
      ctx: audioCtx(),
      active: () => phaseRef.current === 'speaking',                // the model runs only while Kai speaks (saves battery)
      onFrame: (prob, level) => {
        const ph = phaseRef.current;
        if (ph !== was) { was = ph; det.reset(); }
        if (ph === 'speaking' && det.feed({ prob, rms: level, out: outLevel.get() })) { det.reset(); bargeNow(); }
      },
      onFail: () => { if (vad.current === h) { vad.current = null; setBargeIn(false); } },
    });
    vad.current = h;
    void h.ready.then((ok) => { if (vad.current === h) setBargeIn(ok); });
  };

  const pendingSay = useRef<string | null>(null);
  const tutorSay = useCallback(async (text: string, m?: TurnMarks) => {
    if (paused.current) { pendingSay.current = text; return; }   // reply arrived while paused: speak it on resume
    setPhase('thinking');                                         // voice is being synthesised
    await speak(text, { lang: lang(), voice: voiceOf(o.current.companion), onStart: () => { if (m && !m.audioAt) m.audioAt = performance.now(); if (alive.current && !paused.current) setPhase('speaking'); }, onTiming: (t) => { if (m) m.ttsMs = t.ttsMs; } });
  }, []);

  const halt = useCallback((at: 'greet' | 'reply' | 'listen', why: unknown) => {
    stuckAt.current = at; paused.current = true; stopListening(false); stopSpeaking();
    stuckWhy.current = troubleOf(why); setTrouble(stuckWhy.current); setPhase('paused');
  }, []);
  // the call time does not run while the talk is paused, reconnecting or in trouble, nor during a long wait for an answer
  useEffect(() => { if (phase === 'idle' || phase === 'paused' || reconnecting || trouble) return; const id = window.setInterval(() => { if (!waits.stalled()) setSeconds((s) => s + 1); }, 1000); return () => clearInterval(id); }, [phase, reconnecting, trouble]);

  /** The tutor's answer arrived: correction, memory, the turn itself, suggestions. */
  const take = useCallback((reply: ChatReply) => {
    if (reply.correction) { const last = turnsRef.current[turnsRef.current.length - 1]; if (last?.role === 'user') last.correction = reply.correction; setCorrection(reply.correction); }
    if (reply.memory && useStore.getState().settings.remember === true) useStore.getState().addMemory(reply.memory);
    push({ role: 'assistant', content: reply.reply }); setSuggestions(Array.isArray(reply.suggestions) ? reply.suggestions : []);
    o.current.onReply?.(reply, turnsRef.current);
  }, []);

  /** The old loop (streaming off): one whole answer, then speech. */
  const askWhole = useCallback(async (m?: TurnMarks) => {
    let reply: ChatReply; const ep = epoch.current;
    try {
      if (m) m.askAt = performance.now();
      reply = await attempt(async () => {
        const r = await api.chat(turnsRef.current, o.current.companion, { mode: o.current.mode, context: o.current.context, missions: o.current.missions, missionsDone: o.current.getMissionsDone?.() });
        if (unusable(r)) throw new DegradedReply();
        return r;
      });
      if (m) m.replyAt = performance.now();
    } catch (e) { if (m) m.degraded = true; failed({ at: 'reply' }, e, ep); return; }
    if (!alive.current || ep !== epoch.current) return;
    take(reply);
    await tutorSay(reply.reply, m);
  }, [tutorSay, halt, take]);

  /**
   * FEAT-001 streaming: the first piece is spoken as soon as it arrives while the model is still writing; the correction card and suggestions
   * come with the final answer. A tap while Kai speaks stops the voice and the model (what was said stays in the talk). Anything unusable
   * (degraded, unsafe, failed) stops like the old loop does.
   */
  const askStream = useCallback(async (m?: TurnMarks) => {
    const lng = lang(); const voice = voiceOf(o.current.companion);
    const ac = new AbortController(); streamAbort.current = ac; streamEnd.current = null;
    const heard: string[] = [];
    let q: SpeechQueue | null = null;
    const queue = () => (q ||= speechQueue({ lang: lng, voice, onStart: () => { if (m && !m.audioAt) m.audioAt = performance.now(); if (alive.current && !paused.current) setPhase('speaking'); }, onTiming: (t) => { if (m) m.ttsMs = t.ttsMs; } }));
    let reply: ChatReply; const ep = epoch.current;
    let got = false;                                  // a piece arrived: this turn is never asked again
    try {
      if (m) m.askAt = performance.now();
      const body = chatBody(turnsRef.current, o.current.companion, { mode: o.current.mode, context: o.current.context, missions: o.current.missions, missionsDone: o.current.getMissionsDone?.() });
      const r = await attempt(async (answered) => {
        const a = await chatStreamed(body, (piece) => {
          answered(); got = true; setReconnecting(false);
          if (m && !m.replyAt) m.replyAt = performance.now();
          if (!alive.current || paused.current || ac.signal.aborted || ep !== epoch.current) return;
          heard.push(piece); queue().push(piece);
        }, ac.signal);
        if (unusable(a.reply)) throw new DegradedReply();
        return a;
      }, () => got);
      if (m) { m.meta = r.meta; if (!m.replyAt) m.replyAt = performance.now(); }
      reply = r.reply;
    } catch (e) {
      if (streamAbort.current === ac) streamAbort.current = null;
      (q as SpeechQueue | null)?.end();
      const why = streamEnd.current; streamEnd.current = null;
      if (why === 'cut') { if (m) m.cut = true; if (heard.length) push({ role: 'assistant', content: heard.join(' ') }); return; }
      if (why === 'drop' || !alive.current || ep !== epoch.current) return;
      if (e instanceof StreamOff && !heard.length) { streamOff(); if (m) m.stream = false; return askWhole(m); }
      if (m) m.degraded = true;
      stopSpeaking(); failed({ at: 'reply' }, e, ep); return;
    }
    if (streamAbort.current === ac) streamAbort.current = null;
    if (!alive.current || ep !== epoch.current) { (q as SpeechQueue | null)?.end(); return; }
    take(reply);
    if (paused.current) { (q as SpeechQueue | null)?.end(); pendingSay.current = reply.reply; return; }      // paused while it arrived: said on resume
    if (!heard.length) { setPhase('thinking'); for (const c of reply.chunks?.length ? reply.chunks : chunkSpeech(reply.reply)) queue().push(c); }
    const sq = queue(); sq.end(); await sq.done;
  }, [halt, take, askWhole]);

  /** Ask the tutor for its reply to the conversation so far (the last turn is the learner's). `m` = timing marks of a spoken turn. */
  const ask = useCallback(async (m?: TurnMarks) => {
    if (!alive.current) return;
    setPhase('thinking'); setSuggestions([]); cutBy.current = null;
    const caps = await voiceCaps();
    if (caps.stream) await askStream(m); else await askWhole(m);
    if (m && cutBy.current) { m.cut = true; m.cutBy = cutBy.current; }
    if (m) reportTurn(m);
  }, [askStream, askWhole]);

  const respond = useCallback(async (userText: string, m?: TurnMarks) => {
    if (!alive.current) return;
    setMisses(0); push({ role: 'user', content: userText }); o.current.onUser?.(userText);
    await ask(m);
  }, [ask]);

  /** One recorded utterance: text, then the reply. The same recording is sent again on a retry. False = stop listening. */
  const hear = useCallback(async (blob: Blob, marks: TurnMarks): Promise<boolean> => {
    const ep = epoch.current; let text = '';
    // a recording that could not be sent is not "we did not catch that": the learner did nothing wrong
    try { text = await attempt(() => api.sttStrict(blob, talkSttLang(lang()))); } catch (e) { failed({ at: 'listen', blob, marks }, e, ep); return false; }
    marks.sttDone = performance.now();
    if (!alive.current || ep !== epoch.current) return false;
    if (!text || text.length < 2) { setMisses((m) => m + 1); return true; }
    await respond(text, marks);
    return true;
  }, [respond]);

  const loop = useCallback(async () => {
    if (busy.current) return; busy.current = true;
    const ep = epoch.current;
    while (alive.current && !paused.current && ep === epoch.current) {
      if (!(await ensureMic())) { setMicOk(false); micRef.current = false; setPhase('idle'); break; }
      armVad();
      setPhase('listening');
      const caps = await voiceCaps();
      // streaming on: the adaptive end-of-speech wait from the server; off: the fixed 1.8 s
      const res = await listenOnce(caps.stream && caps.endSilence ? { adaptive: caps.endSilence } : {});
      if (!alive.current || paused.current || ep !== epoch.current) break;
      if (res.reason === 'cancel') continue;
      if (!res.blob) { setMisses((m) => m + 1); continue; }
      setPhase('thinking');
      const now = performance.now();
      const marks: TurnMarks = { stream: caps.stream, speechEndAt: res.speechEndAt || now, detectedAt: res.detectedAt || now, sttAt: now };
      if (!(await hear(res.blob, marks))) break;
    }
    if (ep === epoch.current) busy.current = false;
  }, [hear]);

  /** The tutor's first line. False when the tutor could not be reached (nothing is said then). */
  const greet = useCallback(async (): Promise<boolean> => {
    let opener = o.current.opener;
    if (!opener) {
      setPhase('thinking');
      const ep = epoch.current;
      try {
        const r = await attempt(async () => {
          const a = await api.chat([{ role: 'user', content: '(The session just started. Greet me and ask your first question.)' }], o.current.companion, { mode: o.current.mode, context: o.current.context });
          if (unusable(a)) throw new DegradedReply();
          return a;
        });
        if (ep !== epoch.current) return false;
        opener = r.reply; setSuggestions(Array.isArray(r.suggestions) ? r.suggestions : []);
      } catch (e) { failed({ at: 'greet' }, e, ep); return false; }
    }
    if (!alive.current) return false;
    push({ role: 'assistant', content: opener }); await tutorSay(opener);
    return true;
  }, [tutorSay, halt]);

  /** Begin the session (call from a tap so audio is allowed). */
  const start = useCallback(async () => {
    if (alive.current) return; alive.current = true; waits.clear(); paused.current = false; userPaused.current = false; autoUsed.current = false; audioCtx();
    void voiceCaps();                                             // FEAT-001: find out early whether this server streams
    const ok = await ensureMic(); setMicOk(ok); micRef.current = ok;
    if (ok) armVad();
    if (!(await greet()) || !alive.current) return;
    if (ok) void loop(); else setPhase('idle');
  }, [loop, greet]);

  /** After `trouble`: try the step that failed once more (the greeting, the tutor's reply, or listening again). */
  const retry = useCallback(async () => {
    if (!alive.current || !stuckAt.current) return;
    const at = stuckAt.current; stuckAt.current = null; owed.current = null;
    setTrouble(null); paused.current = false; userPaused.current = false; busy.current = false;
    if (at === 'greet') { if (!(await greet())) return; }
    else if (at === 'reply' && turnsRef.current[turnsRef.current.length - 1]?.role === 'user') await ask();
    if (!alive.current || paused.current) return;
    if (micRef.current) void loop(); else setPhase('idle');
  }, [greet, ask, loop]);

  // Stuck for lack of a connection: when the phone is online again, or the app comes back to the screen, try once by itself.
  // `retry()` clears `stuckAt` at once, so two events together cannot start two loops.
  useEffect(() => {
    const back = () => {
      if (!shouldAutoResume({ trouble: stuckWhy.current, stuck: alive.current && !!stuckAt.current, userPaused: userPaused.current, online: navigator.onLine !== false, visible: document.visibilityState !== 'hidden', used: autoUsed.current })) return;
      autoUsed.current = true; void retry();
    };
    const lost = () => { autoUsed.current = false; };             // a new outage
    window.addEventListener('online', back); window.addEventListener('offline', lost); document.addEventListener('visibilitychange', back);
    return () => { window.removeEventListener('online', back); window.removeEventListener('offline', lost); document.removeEventListener('visibilitychange', back); };
  }, [retry]);

  /** Send a learner line without speaking (suggestion chip / tap mode). */
  const say = useCallback(async (text: string) => {
    if (!alive.current) return; userPaused.current = false; endStream('drop'); stopSpeaking(); paused.current = true; stopListening(false);
    epoch.current++; owed.current = null; flight.current = null; wake.current?.(); setReconnecting(false); waits.clear();
    stuckAt.current = null; setTrouble(null);
    // a line that never got its answer is not sent twice
    const last = turnsRef.current[turnsRef.current.length - 1];
    if (last?.role === 'user') { turnsRef.current = turnsRef.current.slice(0, -1); setTurns(turnsRef.current); }
    await new Promise((r) => setTimeout(r, 60)); busy.current = false; paused.current = false;
    await respond(text); if (alive.current && micRef.current && !paused.current) void loop();
  }, [loop, respond]);

  /** Tap while the companion talks to interrupt it; tap while listening to finish your turn now. */
  const interrupt = useCallback(() => { if (phase === 'speaking') { cutBy.current = 'tap'; endStream('cut'); stopSpeaking(); } else if (phase === 'listening') stopListening(true); }, [phase]);

  const pause = useCallback(() => { userPaused.current = true; paused.current = true; wake.current?.(); setReconnecting(false); stopSpeaking(); stopListening(false); setPhase('paused'); }, []);
  const resume = useCallback(async () => {
    userPaused.current = false;
    if (!alive.current || stuckAt.current) return; paused.current = false;
    // a request is still on its way: whoever sent it carries on (and listens again), so no second loop is started
    if (flight.current) { setPhase('thinking'); return; }
    busy.current = false;
    const step = owed.current; owed.current = null;
    if (step?.at === 'greet') { if (!(await greet())) return; }
    else if (step?.at === 'reply') await ask();
    else if (step?.at === 'listen') { setPhase('thinking'); if (!(await hear(step.blob, step.marks))) return; }
    else { const p = pendingSay.current; pendingSay.current = null; if (p) await tutorSay(p); }
    if (alive.current && !paused.current) void loop();
  }, [loop, tutorSay, greet, ask, hear]);
  const stop = useCallback(() => { alive.current = false; paused.current = false; busy.current = false; stuckAt.current = null; epoch.current++; owed.current = null; flight.current = null; wake.current?.(); setReconnecting(false); waits.clear(); endStream('drop'); stopSpeaking(); stopListening(false); stopVad(); dropBarge(); setTrouble(null); setPhase('idle'); return turnsRef.current; }, []);
  /** Repeat the companion's last line slowly; the mic waits until it finishes. */
  const replay = useCallback(async () => {
    const last = [...turnsRef.current].reverse().find((t) => t.role === 'assistant');
    if (!last || !alive.current || flight.current) return;
    epoch.current++; owed.current = null; waits.clear();
    paused.current = true; stopListening(false); setPhase('speaking');
    await speak(last.content, { lang: lang(), voice: voiceOf(o.current.companion), rate: 0.8 });
    if (!alive.current) return;
    paused.current = false; busy.current = false; void loop();
  }, [loop]);

  return { phase, turns, suggestions, correction, clearCorrection: () => setCorrection(null), misses, seconds, micOk, bargeIn, trouble, reconnecting, retry, start, stop, say, interrupt, pause, resume, replay };
}
