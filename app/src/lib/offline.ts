// FEAT-022 Part 5: "Save for offline" for the first units of the beginner path (docs/features/FEAT-022-phase3-advanced.md).
// Saves units 1-2 (8 lessons): every lesson fill (a non-English target comes from the server and is pinned in the
// loader's phone cache, so it is never pushed out) and the speech audio of every word and phrase those lessons speak,
// plus the unit goals the path reads out, in Kai's voice (the learner's chosen tutor voice) - see audioCache.ts.
// Before anything is downloaded: the phone must report 200 MB free, and the saved audio must stay under 40 MB.
// Downloads 2 clips at a time, can be cancelled, and a second tap resumes (what is already saved is skipped).
// The manifest ('bolo-offline-v1') says what is saved; it no longer counts when the learning language, the explain
// language or the voice changes (the old audio is then removed).
import { builtInEnglish, getLesson, pinLessons, SKELETON } from './course/loader';
import type { LessonFill } from './course/types';
import { timedFetch } from './api';
import { authHeaders } from './config';
import { companionById, langByCode } from './data';
import { useStore, voiceOf } from './store';
import { chunkSpeech } from './voice';
import { AUDIO_CAP, audioKey, audioPut, audioStoreAvailable, audioUsage, clearAudio, readManifest, trimAudio, writeManifest, type OfflineManifest } from './audioCache';

/** How many units are offered offline (owner's default: 2). */
export const OFFLINE_UNITS = 2;
export const OFFLINE_LESSONS: string[] = SKELETON.units.slice(0, OFFLINE_UNITS).flatMap((u) => u.lessons.map((l) => l.id));
/** Refuse to save when the phone reports less free space than this. */
export const MIN_FREE = 200 * 1024 * 1024;
/** Size of one clip before any was measured (a word or a short phrase of WAV). */
const AVG_CLIP = 60 * 1024;
const CONCURRENCY = 2;

/** Who the saved lessons are for: the learner's languages and Kai's voice, exactly as the lesson uses them. */
export function offlineTarget() {
  const s = useStore.getState();
  return { lang: s.learnLang as string, explain: s.explainLang as string, voice: voiceOf(companionById('kai')) };
}
const same = (m: OfflineManifest, t: ReturnType<typeof offlineTarget>) => m.lang === t.lang && m.explain === t.explain && m.voice === t.voice;

/** The saved lessons for the current learner, or null. A save for another language or voice is dropped here. */
export function savedOffline(): OfflineManifest | null {
  const m = readManifest();
  if (!m) return null;
  if (same(m, offlineTarget())) return m;
  void removeOffline();
  return null;
}

/** Speech pieces exactly as speak() asks for them (same clean-up and same cut). */
const pieces = (text: string) => chunkSpeech(text.replace(/[*_#`]/g, '').trim());
/** Every clip key a lesson speaks: its words and phrases (phrase = the tiles joined, as phraseText in LessonSteps). */
function lessonKeys(fill: LessonFill, lang: string, voice: string): string[] {
  const texts = [...fill.words.map((w) => w.text), ...fill.phrases.map((p) => p.tiles.join(' '))];
  return texts.flatMap(pieces).map((t) => audioKey(lang, voice, t));
}
/** The unit goals the path reads out (always English, see LearnPath onSpeak). */
const goalKeys = (voice: string) => SKELETON.units.slice(0, OFFLINE_UNITS).flatMap((u) => pieces(u.canDoGloss)).map((t) => audioKey('en', voice, t));
/** Speech the server can make (Mithi); other languages use the phone's own voice, so nothing is downloaded for them. */
const serverSpeaks = (lang: string) => langByCode(lang).code === lang && langByCode(lang).mithi;

/** About how many bytes a save will take, before anything is downloaded (counted on the built-in English lessons). */
export async function estimateBytes(): Promise<number> {
  return estimateKeys(offlineTarget()).size * (await avgClip());
}
function estimateKeys(t: ReturnType<typeof offlineTarget>): Set<string> {
  const keys = new Set(goalKeys(t.voice));
  if (serverSpeaks(t.lang)) for (const id of OFFLINE_LESSONS) { const f = builtInEnglish(id); if (f) lessonKeys(f, t.lang, t.voice).forEach((k) => keys.add(k)); }
  return keys;
}
/** The measured average clip size, or the default until there are a few. */
async function avgClip(): Promise<number> {
  const u = await audioUsage();
  return u.keys.size >= 3 ? Math.max(4096, Math.round(u.bytes / u.keys.size)) : AVG_CLIP;
}

// ---------------------------------------------------------------- the one download that may run
export type OfflineError = 'OFFLINE' | 'QUOTA' | 'CAP' | 'LESSONS' | 'AUDIO' | 'NO_STORAGE' | 'CANCELLED';
export interface OfflineState { running: boolean; done: number; total: number; error: OfflineError | null; saved: OfflineManifest | null }
let state: OfflineState = { running: false, done: 0, total: 0, error: null, saved: null };
let cancelled = false;
const listeners = new Set<() => void>();
const set = (patch: Partial<OfflineState>) => { state = { ...state, ...patch }; listeners.forEach((fn) => fn()); };
/** For useSyncExternalStore: the card follows a download even after it was left and opened again. */
export const offlineSubscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const offlineState = () => state;
/** Read the saved manifest into the state (on mount, and after a change of language or voice). */
export function refreshOffline() { const saved = savedOffline(); if (saved !== state.saved) set({ saved }); }

/** Stop the download; what was saved stays, and the next Save goes on from there. */
export function cancelOffline() { if (state.running) cancelled = true; }

/** One clip from the server. 'skip' = the server cannot speak this language (the phone's voice is used instead). */
async function fetchClip(k: string): Promise<ArrayBuffer | 'skip' | null> {
  const [lang, voice, ...rest] = k.split('|');
  const text = rest.join('|');
  try {
    const r = await timedFetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ text, lang, voice }) });
    if (r.status === 422) return 'skip';
    if (!r.ok) return null;
    const buf = await r.arrayBuffer();
    return buf.byteLength > 44 ? buf : null;
  } catch { return null; }
}

/** Save units 1-2 for offline. Resolves when finished, refused, failed or cancelled (see `offlineState().error`). */
export async function saveOffline(): Promise<OfflineState> {
  if (state.running) return state;
  cancelled = false;
  const t = offlineTarget();
  set({ running: true, done: 0, total: OFFLINE_LESSONS.length + estimateKeys(t).size, error: null });   // the real clip count is known after the lessons
  const stop = (error: OfflineError | null) => { set({ running: false, error }); return state; };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) return stop('OFFLINE');
  if (!audioStoreAvailable()) return stop('NO_STORAGE');
  // room on the phone: refuse under 200 MB free
  try {
    const est = await navigator.storage?.estimate?.();
    if (est && typeof est.quota === 'number' && est.quota - (est.usage ?? 0) < MIN_FREE) return stop('QUOTA');
  } catch { /* no estimate: go on, the 40 MB cap still holds */ }

  // 1. the lessons (pinned first, so a lesson that arrives can never be pushed out of the cache)
  pinLessons(t.lang, t.explain, OFFLINE_LESSONS);
  const fills: LessonFill[] = []; let bad = 0; let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < OFFLINE_LESSONS.length && !cancelled) {
      const id = OFFLINE_LESSONS[next++];
      const r = await getLesson(t.lang, t.explain, id);
      if (r.status === 'ok') fills.push(r.fill); else bad++;
      set({ done: state.done + 1 });
    }
  }));
  if (cancelled) return stop('CANCELLED');
  if (bad) return stop('LESSONS');

  // 2. which clips: every spoken word and phrase (when the server speaks this language) and the unit goals
  const keys = new Set(goalKeys(t.voice));
  if (serverSpeaks(t.lang)) for (const f of fills) lessonKeys(f, t.lang, t.voice).forEach((k) => keys.add(k));
  // audio of an older save (another voice or language) goes first, then the size is checked against the cap
  const have = await audioUsage();
  const stale = [...have.keys].some((k) => !keys.has(k));
  const usedNow = stale ? await trimAudio(AUDIO_CAP, keys) : have.bytes;
  const missing = [...keys].filter((k) => !have.keys.has(k));
  if (usedNow + missing.length * (await avgClip()) > AUDIO_CAP) return stop('CAP');
  try { await navigator.storage?.persist?.(); } catch { /* the browser may say no: the cache still works */ }

  // 3. download, 2 at a time; what is already saved was skipped above (resume)
  const lessonsDone = OFFLINE_LESSONS.length;
  set({ done: lessonsDone + (keys.size - missing.length), total: lessonsDone + keys.size });
  const skipped = new Set<string>(); let failed = 0; let at = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (at < missing.length && !cancelled) {
      const k = missing[at++];
      const got = await fetchClip(k);
      if (got === 'skip') skipped.add(k);
      else if (!got || !(await audioPut(k, got))) failed++;
      set({ done: state.done + 1 });
    }
  }));
  if (cancelled) return stop('CANCELLED');
  if (failed) return stop('AUDIO');

  const bytes = await trimAudio(AUDIO_CAP, keys);
  const m: OfflineManifest = { lang: t.lang, explain: t.explain, voice: t.voice, lessons: OFFLINE_LESSONS, keys: [...keys].filter((k) => !skipped.has(k)), bytes, savedAt: Date.now() };
  writeManifest(m);
  set({ saved: m });
  return stop(null);
}

/** "Remove offline lessons": the audio, the manifest and the pins go (the lessons stay in the normal cache until pushed out). */
export async function removeOffline() {
  cancelOffline();
  writeManifest(null);
  pinLessons('', '', null);
  await clearAudio();
  set({ saved: null, done: 0, total: 0, error: null });
}

// a change of learning language, explain language or voice makes the saved set useless: drop it
if (typeof window !== 'undefined') {
  useStore.subscribe((now, before) => {
    if (now.learnLang !== before.learnLang || now.explainLang !== before.explainLang || now.tutorVoice !== before.tutorVoice) refreshOffline();
  });
}
