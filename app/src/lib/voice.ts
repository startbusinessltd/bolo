// Voice engine: microphone capture with silence detection, Mithi v2 Flash playback
// (browser speech synthesis as fallback), and a ready-made conversation loop hook.
import { useCallback, useEffect, useRef, useState } from 'react';
import { motionValue } from 'framer-motion';
import { api, isDailyLimit, timedFetch, whyFailed, type ChatReply, type FailKind } from './api';
import { authHeaders } from './config';
import { useStore, voiceOf, type Correction, type Turn } from './store';
import type { Companion } from './data';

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
/** Stop whatever is being spoken right now. */
export function stopSpeaking() { speakSeq++; currentStop?.(); currentStop = null; outLevel.set(0); }

/** WAV bytes for one piece of speech (null = Mithi cannot do it, use the device voice). Same request twice shares one download. */
function fetchTts(text: string, lang: string, voice: string): Promise<ArrayBuffer | null> {
  const key = `${lang}|${voice}|${text}`;
  const hit = ttsCache.get(key); if (hit) return hit;
  const p = (async () => {
    try {
      const r = await timedFetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ text, lang, voice }) });
      if (!r.ok) return null;
      const buf = await r.arrayBuffer();
      return buf.byteLength > 44 ? buf : null;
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
export async function speak(text: string, opts: { lang?: string; voice?: string; rate?: number; onStart?: () => void; chunks?: string[]; deviceFallback?: boolean } = {}): Promise<boolean> {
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
  const want = (i: number) => (i < chunks.length ? fetchTts(chunks[i], lang, voice) : null);
  let next = want(0); let after = want(1);
  let started = false;
  const onStart = () => { if (!started && my === speakSeq) { started = true; opts.onStart?.(); } };
  for (let i = 0; i < chunks.length; i++) {
    const wav = await next;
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
export function releaseMic() { stream?.getTracks().forEach((t) => t.stop()); stream = null; analyser = null; micLevel.set(0); }

function rms(): number {
  if (!analyser) return 0;
  const d = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(d);
  let s = 0; for (let i = 0; i < d.length; i++) { const v = (d[i] - 128) / 128; s += v * v; }
  return Math.sqrt(s / d.length);
}

export interface ListenResult { blob: Blob | null; reason: 'speech' | 'silence' | 'cancel' | 'max'; }
let cancelListen: ((keep: boolean) => void) | null = null;
/** Stop the current recording early. `keep` = true sends what was recorded so far. */
export function stopListening(keep = true) { cancelListen?.(keep); }

/**
 * Record one utterance. Ends automatically ~1.3 s after the speaker stops,
 * after `noSpeechMs` if nothing was said (reason 'silence'), or at `maxMs`.
 */
export function listenOnce(opts: { noSpeechMs?: number; endSilenceMs?: number; maxMs?: number } = {}): Promise<ListenResult> {
  const noSpeechMs = opts.noSpeechMs ?? 9000, endSilenceMs = opts.endSilenceMs ?? 1300, maxMs = opts.maxMs ?? 30000;
  return new Promise((resolve) => {
    if (!stream) return resolve({ blob: null, reason: 'cancel' });
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: BlobPart[] = [];
    let spoke = false, loudMs = 0, quietMs = 0, reason: ListenResult['reason'] = 'speech', keepAudio = true, ended = false;
    const t0 = performance.now(); let last = t0; let raf = 0; let floor = 0.012;
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => { cancelAnimationFrame(raf); micLevel.set(0); cancelListen = null; resolve({ blob: keepAudio && spoke && chunks.length ? new Blob(chunks, { type: rec.mimeType || 'audio/webm' }) : null, reason }); };
    const end = (r: ListenResult['reason'], keep = true) => { if (ended) return; ended = true; reason = r; keepAudio = keep; try { rec.stop(); } catch { resolve({ blob: null, reason: r }); } };
    cancelListen = (keep: boolean) => { if (keep) spoke = spoke || chunks.length > 0 || true; end(keep ? 'speech' : 'cancel', keep); };
    const tick = () => {
      const now = performance.now(); const dt = now - last; last = now;
      const level = rms(); micLevel.set(Math.min(1, level * 6));
      if (!spoke) floor = floor * 0.95 + Math.min(level, 0.03) * 0.05;
      const thr = Math.max(0.022, floor * 2.6);
      if (level > thr) { loudMs += dt; quietMs = 0; if (loudMs > 140) spoke = true; } else { quietMs += dt; if (!spoke) loudMs = Math.max(0, loudMs - dt); }
      if (spoke && quietMs > endSilenceMs) return end('speech');
      if (!spoke && now - t0 > noSpeechMs) return end('silence', false);
      if (now - t0 > maxMs) return end('max');
      raf = requestAnimationFrame(tick);
    };
    rec.start(250); tick();
  });
}

// --------------------------------------------------------- conversation hook
export type Trouble = FailKind | 'limit';
export const DAILY_LIMIT_TEXT = 'You have used today’s free talk time. It comes back tomorrow.';
const troubleOf = (e: unknown): Trouble => (isDailyLimit(e) ? 'limit' : whyFailed(e));
/** The tutor answered, but only with its "I cannot think right now" stand-in line: that is a failure, not a turn. */
const unusable = (r: ChatReply | null | undefined) => !r || typeof r.reply !== 'string' || !r.reply.trim() || r.degraded === true;
export type Phase ='idle' | 'speaking' | 'listening' | 'thinking' | 'paused';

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
  // The tutor or the speech service could not be reached. The loop stops and says so: it never pretends to listen
  // and never makes up a reply. `retry()` picks up exactly where it stopped.
  // 'limit' = today's free AI allowance is used up: retrying cannot work, so the screen offers Close instead.
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const stuckAt = useRef<'greet' | 'reply' | 'listen' | null>(null);
  const micRef = useRef(true);
  const turnsRef = useRef<Turn[]>([]); const alive = useRef(false); const paused = useRef(false); const busy = useRef(false);

  const lang = () => o.current.lang || useStore.getState().learnLang;
  const push = (t: Turn) => { turnsRef.current = [...turnsRef.current, t]; setTurns(turnsRef.current); };

  useEffect(() => { if (phase === 'idle' || phase === 'paused') return; const id = window.setInterval(() => setSeconds((s) => s + 1), 1000); return () => clearInterval(id); }, [phase]);
  useEffect(() => () => { alive.current = false; stopSpeaking(); stopListening(false); }, []);

  const pendingSay = useRef<string | null>(null);
  const tutorSay = useCallback(async (text: string) => {
    if (paused.current) { pendingSay.current = text; return; }   // reply arrived while paused: speak it on resume
    setPhase('thinking');                                         // voice is being synthesised
    await speak(text, { lang: lang(), voice: voiceOf(o.current.companion), onStart: () => { if (alive.current && !paused.current) setPhase('speaking'); } });
  }, []);

  const halt = useCallback((at: 'greet' | 'reply' | 'listen', why: unknown) => {
    stuckAt.current = at; paused.current = true; stopListening(false); stopSpeaking();
    setTrouble(troubleOf(why)); setPhase('paused');
  }, []);

  /** Ask the tutor for its reply to the conversation so far (the last turn is the learner's). */
  const ask = useCallback(async () => {
    if (!alive.current) return;
    setPhase('thinking'); setSuggestions([]);
    let reply: ChatReply;
    try {
      reply = await api.chat(turnsRef.current, o.current.companion, { mode: o.current.mode, context: o.current.context, missions: o.current.missions, missionsDone: o.current.getMissionsDone?.() });
      if (unusable(reply)) throw new Error('empty or degraded reply');
    } catch (e) { if (alive.current) halt('reply', e); return; }
    if (!alive.current) return;
    if (reply.correction) { const last = turnsRef.current[turnsRef.current.length - 1]; if (last?.role === 'user') last.correction = reply.correction; setCorrection(reply.correction); }
    if (reply.memory) useStore.getState().addMemory(reply.memory);
    push({ role: 'assistant', content: reply.reply }); setSuggestions(Array.isArray(reply.suggestions) ? reply.suggestions : []);
    o.current.onReply?.(reply, turnsRef.current);
    await tutorSay(reply.reply);
  }, [tutorSay, halt]);

  const respond = useCallback(async (userText: string) => {
    if (!alive.current) return;
    setMisses(0); push({ role: 'user', content: userText }); o.current.onUser?.(userText);
    await ask();
  }, [ask]);

  const loop = useCallback(async () => {
    if (busy.current) return; busy.current = true;
    while (alive.current && !paused.current) {
      if (!(await ensureMic())) { setMicOk(false); micRef.current = false; setPhase('idle'); break; }
      setPhase('listening');
      const res = await listenOnce();
      if (!alive.current || paused.current) break;
      if (res.reason === 'cancel') continue;
      if (!res.blob) { setMisses((m) => m + 1); continue; }
      setPhase('thinking');
      let text = '';
      // a recording that could not be sent is not "we did not catch that": the learner did nothing wrong
      try { text = await api.sttStrict(res.blob, lang()); } catch (e) { if (alive.current && !paused.current) halt('listen', e); break; }
      if (!alive.current) break;
      if (!text || text.length < 2) { setMisses((m) => m + 1); continue; }
      await respond(text);
    }
    busy.current = false;
  }, [respond, halt]);

  /** The tutor's first line. False when the tutor could not be reached (nothing is said then). */
  const greet = useCallback(async (): Promise<boolean> => {
    let opener = o.current.opener;
    if (!opener) {
      setPhase('thinking');
      try {
        const r = await api.chat([{ role: 'user', content: '(The session just started. Greet me and ask your first question.)' }], o.current.companion, { mode: o.current.mode, context: o.current.context });
        if (unusable(r)) throw new Error('empty or degraded reply');
        opener = r.reply; setSuggestions(Array.isArray(r.suggestions) ? r.suggestions : []);
      } catch (e) { if (alive.current) halt('greet', e); return false; }
    }
    if (!alive.current) return false;
    push({ role: 'assistant', content: opener }); await tutorSay(opener);
    return true;
  }, [tutorSay, halt]);

  /** Begin the session (call from a tap so audio is allowed). */
  const start = useCallback(async () => {
    if (alive.current) return; alive.current = true; paused.current = false; audioCtx();
    const ok = await ensureMic(); setMicOk(ok); micRef.current = ok;
    if (!(await greet()) || !alive.current) return;
    if (ok) void loop(); else setPhase('idle');
  }, [loop, greet]);

  /** After `trouble`: try the step that failed once more (the greeting, the tutor's reply, or listening again). */
  const retry = useCallback(async () => {
    if (!alive.current || !stuckAt.current) return;
    const at = stuckAt.current; stuckAt.current = null;
    setTrouble(null); paused.current = false; busy.current = false;
    if (at === 'greet') { if (!(await greet())) return; }
    else if (at === 'reply' && turnsRef.current[turnsRef.current.length - 1]?.role === 'user') await ask();
    if (!alive.current || paused.current) return;
    if (micRef.current) void loop(); else setPhase('idle');
  }, [greet, ask, loop]);

  /** Send a learner line without speaking (suggestion chip / tap mode). */
  const say = useCallback(async (text: string) => {
    if (!alive.current) return; stopSpeaking(); paused.current = true; stopListening(false);
    stuckAt.current = null; setTrouble(null);
    // a line that never got its answer is not sent twice
    const last = turnsRef.current[turnsRef.current.length - 1];
    if (last?.role === 'user') { turnsRef.current = turnsRef.current.slice(0, -1); setTurns(turnsRef.current); }
    await new Promise((r) => setTimeout(r, 60)); busy.current = false; paused.current = false;
    await respond(text); if (alive.current && micRef.current && !paused.current) void loop();
  }, [loop, respond]);

  /** Tap while the companion talks to interrupt it; tap while listening to finish your turn now. */
  const interrupt = useCallback(() => { if (phase === 'speaking') stopSpeaking(); else if (phase === 'listening') stopListening(true); }, [phase]);

  const pause = useCallback(() => { paused.current = true; stopSpeaking(); stopListening(false); setPhase('paused'); }, []);
  const resume = useCallback(async () => {
    if (!alive.current || stuckAt.current) return; paused.current = false; busy.current = false;
    const p = pendingSay.current; pendingSay.current = null;
    if (p) await tutorSay(p);
    if (alive.current && !paused.current) void loop();
  }, [loop, tutorSay]);
  const stop = useCallback(() => { alive.current = false; paused.current = false; busy.current = false; stuckAt.current = null; stopSpeaking(); stopListening(false); setTrouble(null); setPhase('idle'); return turnsRef.current; }, []);
  /** Repeat the companion's last line slowly; the mic waits until it finishes. */
  const replay = useCallback(async () => {
    const last = [...turnsRef.current].reverse().find((t) => t.role === 'assistant');
    if (!last || !alive.current) return;
    paused.current = true; stopListening(false); setPhase('speaking');
    await speak(last.content, { lang: lang(), voice: voiceOf(o.current.companion), rate: 0.8 });
    if (!alive.current) return;
    paused.current = false; busy.current = false; void loop();
  }, [loop]);

  return { phase, turns, suggestions, correction, clearCorrection: () => setCorrection(null), misses, seconds, micOk, trouble, retry, start, stop, say, interrupt, pause, resume, replay };
}
