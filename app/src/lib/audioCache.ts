// FEAT-022 Part 5: the speech audio kept on this phone for the offline lessons (docs/features/FEAT-022-phase3-advanced.md).
// Clips live in Cache Storage 'bolo-audio-v1' (IndexedDB only where Cache Storage is missing), one per spoken piece,
// keyed by a made-up URL from lang|voice|text. Never sent anywhere; nothing here talks to the server.
// A small index in localStorage ('bolo-audio-lru-v1': key -> [bytes, last used]) keeps the total under AUDIO_CAP:
// the least recently used clips go first. Only texts of the saved lessons are kept (the manifest 'bolo-offline-v1').
// Used by voice.ts (fetchTts reads here first) and offline.ts (download, remove).

export const AUDIO_CACHE = 'bolo-audio-v1';
/** The most saved audio this phone keeps (low-end phones). */
export const AUDIO_CAP = 40 * 1024 * 1024;
const LRU_KEY = 'bolo-audio-lru-v1';
export const MANIFEST_KEY = 'bolo-offline-v1';
const PREFIX = 'https://audio.bolo.invalid/v1/';

/** One spoken piece: the same key fetchTts uses for its memory cache. */
export const audioKey = (lang: string, voice: string, text: string) => `${lang}|${voice}|${text}`;

/** What "Save for offline" saved (offline.ts writes it; `keys` = the audio clips that belong to it). */
export interface OfflineManifest { lang: string; explain: string; voice: string; lessons: string[]; keys: string[]; bytes: number; savedAt: number }

export function readManifest(): OfflineManifest | null {
  try {
    const m = JSON.parse(localStorage.getItem(MANIFEST_KEY) || 'null') as OfflineManifest | null;
    return m && typeof m === 'object' && typeof m.lang === 'string' && typeof m.voice === 'string' && Array.isArray(m.lessons) && Array.isArray(m.keys) ? m : null;
  } catch { return null; }
}
export function writeManifest(m: OfflineManifest | null) {
  try { if (m) localStorage.setItem(MANIFEST_KEY, JSON.stringify(m)); else localStorage.removeItem(MANIFEST_KEY); } catch { /* storage full or off */ }
  wantedMemo = null;
}
let wantedMemo: { raw: string | null; keys: Set<string> } | null = null;
/** The clip keys of the saved lessons (empty when nothing is saved). */
function wanted(): Set<string> {
  let raw: string | null = null;
  try { raw = localStorage.getItem(MANIFEST_KEY); } catch { /* off */ }
  if (wantedMemo && wantedMemo.raw === raw) return wantedMemo.keys;
  wantedMemo = { raw, keys: new Set(readManifest()?.keys ?? []) };
  return wantedMemo.keys;
}

// ---------------------------------------------------------------- the store: Cache Storage, else IndexedDB
interface Backend { get(k: string): Promise<ArrayBuffer | null>; put(k: string, buf: ArrayBuffer): Promise<void>; del(k: string): Promise<void>; keys(): Promise<string[]>; clear(): Promise<void> }

/** The saved bytes are MP3 (Phase 2 voice) or WAV (fallback): label them by what they are. */
const audioType = (b: ArrayBuffer) => { const u = new Uint8Array(b, 0, Math.min(3, b.byteLength)); return (u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) || (u[0] === 0xff && (u[1] & 0xe0) === 0xe0) ? 'audio/mpeg' : 'audio/wav'; };
const cacheBackend: Backend = {
  async get(k) { const c = await caches.open(AUDIO_CACHE); const r = await c.match(PREFIX + encodeURIComponent(k)); return r ? r.arrayBuffer() : null; },
  async put(k, buf) { const c = await caches.open(AUDIO_CACHE); await c.put(PREFIX + encodeURIComponent(k), new Response(buf, { headers: { 'Content-Type': audioType(buf), 'Content-Length': String(buf.byteLength) } })); },
  async del(k) { const c = await caches.open(AUDIO_CACHE); await c.delete(PREFIX + encodeURIComponent(k)); },
  async keys() { const c = await caches.open(AUDIO_CACHE); return (await c.keys()).map((r) => r.url).filter((u) => u.startsWith(PREFIX)).map((u) => decodeURIComponent(u.slice(PREFIX.length))); },
  async clear() { await caches.delete(AUDIO_CACHE); },
};

let idb: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  idb ??= new Promise((ok, no) => {
    const rq = indexedDB.open(AUDIO_CACHE, 1);
    rq.onupgradeneeded = () => { rq.result.createObjectStore('clips'); };
    rq.onsuccess = () => ok(rq.result); rq.onerror = () => { idb = null; no(rq.error); };
  });
  return idb;
}
function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((ok, no) => { const rq = run(d.transaction('clips', mode).objectStore('clips')); rq.onsuccess = () => ok(rq.result); rq.onerror = () => no(rq.error); }));
}
const idbBackend: Backend = {
  async get(k) { const v = await tx<unknown>('readonly', (s) => s.get(k)); return v instanceof ArrayBuffer ? v : null; },
  async put(k, buf) { await tx('readwrite', (s) => s.put(buf, k)); },
  async del(k) { await tx('readwrite', (s) => s.delete(k)); },
  async keys() { return (await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys())).map(String); },
  async clear() { await tx('readwrite', (s) => s.clear()); },
};

/** Where clips are kept on this phone, or null when it has neither store (then nothing is saved). */
function backend(): Backend | null {
  if (typeof window === 'undefined') return null;
  if ('caches' in window && window.caches) return cacheBackend;
  if ('indexedDB' in window && window.indexedDB) return idbBackend;
  return null;
}
export const audioStoreAvailable = () => backend() !== null;

// ---------------------------------------------------------------- the LRU index
type Index = Record<string, [number, number]>;   // key -> [bytes, last used]
function readIndex(): Index {
  try { const x = JSON.parse(localStorage.getItem(LRU_KEY) || '{}') as unknown; return x && typeof x === 'object' && !Array.isArray(x) ? x as Index : {}; } catch { return {}; }
}
function writeIndex(ix: Index) { try { localStorage.setItem(LRU_KEY, JSON.stringify(ix)); } catch { /* full: sizes are measured again when needed */ } }

/** A saved clip, or null. Never throws. */
export async function audioGet(lang: string, voice: string, text: string): Promise<ArrayBuffer | null> {
  const b = backend(); if (!b) return null;
  const k = audioKey(lang, voice, text);
  // fast way out for speech that was never saved (most of the app): no store is opened
  const ix = readIndex();
  if (!ix[k] && !wanted().has(k)) return null;
  try {
    const buf = await b.get(k);
    if (!buf || buf.byteLength <= 44) return null;
    ix[k] = [buf.byteLength, Date.now()]; writeIndex(ix);
    return buf;
  } catch { return null; }
}

/** Keep one clip (a copy). Never throws; false when it could not be written (storage full or missing). */
export async function audioPut(k: string, buf: ArrayBuffer): Promise<boolean> {
  const b = backend(); if (!b || buf.byteLength <= 44) return false;
  try {
    await b.put(k, buf.slice(0));
    const ix = readIndex(); ix[k] = [buf.byteLength, Date.now()]; writeIndex(ix);
    return true;
  } catch { return false; }
}

/** Audio fetched while online is kept too, but only when it is part of the saved lessons (so this never grows beyond them). */
export function audioKeep(lang: string, voice: string, text: string, buf: ArrayBuffer) {
  const k = audioKey(lang, voice, text);
  if (!wanted().has(k) || readIndex()[k]) return;
  void audioPut(k, buf).then((ok) => { if (ok) void trimAudio(); });
}

/** Every saved clip with its size (sizes the index forgot are measured again). */
export async function audioUsage(): Promise<{ keys: Set<string>; bytes: number }> {
  const b = backend(); if (!b) return { keys: new Set(), bytes: 0 };
  try {
    const keys = await b.keys(); const ix = readIndex(); const fresh: Index = {};
    let bytes = 0;
    for (const k of keys) {
      let e = ix[k];
      if (!e) { const buf = await b.get(k).catch(() => null); e = [buf?.byteLength ?? 0, 0]; }
      fresh[k] = e; bytes += e[0];
    }
    writeIndex(fresh);
    return { keys: new Set(keys), bytes };
  } catch { return { keys: new Set(), bytes: 0 }; }
}

/** Remove clips: first those that are not part of `keep` (when given), then the least recently used until `cap` holds. */
export async function trimAudio(cap = AUDIO_CAP, keep?: Set<string>): Promise<number> {
  const b = backend(); if (!b) return 0;
  const { keys } = await audioUsage();
  const ix = readIndex();
  let total = 0;
  for (const k of keys) {
    if (keep && !keep.has(k)) { await b.del(k).catch(() => undefined); delete ix[k]; } else total += ix[k]?.[0] ?? 0;
  }
  const oldest = Object.entries(ix).sort((x, y) => x[1][1] - y[1][1]);
  for (const [k, [bytes]] of oldest) {
    if (total <= cap) break;
    await b.del(k).catch(() => undefined); delete ix[k]; total -= bytes;
  }
  writeIndex(ix);
  return total;
}

/** Remove every saved clip. */
export async function clearAudio() {
  const b = backend();
  try { await b?.clear(); } catch { /* nothing to clear */ }
  try { localStorage.removeItem(LRU_KEY); } catch { /* off */ }
}
