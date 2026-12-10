// AI token cost: ONE place for the size caps of what is sent to the model, and the shared answer cache.
//   History of a tutor turn   : the last HISTORY_TURNS turns, each cut to HISTORY_CHARS characters (/api/chat, /api/chat/stream).
//   Transcripts (analyze, assess, track band): at most TRANSCRIPT_TURNS turns of TRANSCRIPT_CHARS characters; a longer one keeps its
//   first TRANSCRIPT_HEAD turns (the opening context) and the newest ones.
//   Answer cache (/api/explain, dictionary lookups of /api/generate): small files, oldest-first eviction, written atomically.
//   A file holds ONLY the answer: no user id, no mobile number, no request text (the file name is a hash of the question).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { list } from './safe.js';
import { DATA } from './store.js';

export const HISTORY_TURNS = 10;
export const HISTORY_CHARS = 600;
export const TRANSCRIPT_TURNS = 40;
export const TRANSCRIPT_CHARS = 500;
export const TRANSCRIPT_HEAD = 4;
export const CACHE_MAX_ENTRIES = 5000;

const turnOf = (t, n) => ({ role: t.role === 'assistant' ? 'assistant' : 'user', content: t.content.slice(0, n) });
const isTurn = (t) => t && typeof t === 'object' && typeof t.content === 'string';

/** Tutor history: only { role, content: string } turns survive, the newest HISTORY_TURNS, each cut to HISTORY_CHARS. */
export const capHistory = (v) => list(v).filter(isTurn).slice(-HISTORY_TURNS).map((t) => turnOf(t, HISTORY_CHARS));

/** A transcript for analyze / assess / band: first TRANSCRIPT_HEAD + newest (TRANSCRIPT_TURNS - TRANSCRIPT_HEAD) turns when too long. */
export function capTranscript(v) {
  const all = list(v).filter(isTurn);
  const kept = all.length <= TRANSCRIPT_TURNS ? all : [...all.slice(0, TRANSCRIPT_HEAD), ...all.slice(-(TRANSCRIPT_TURNS - TRANSCRIPT_HEAD))];
  return kept.map((t) => turnOf(t, TRANSCRIPT_CHARS));
}

export const hashKey = (parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40);

async function writeAtomic(file, body) {
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const fh = await fs.promises.open(tmp, 'w', 0o600);
  try { await fh.writeFile(body); await fh.sync(); } finally { await fh.close(); }
  for (let i = 0; ; i++) {
    try { return await fs.promises.rename(tmp, file); } catch (e) {
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { await fs.promises.rm(tmp, { force: true }).catch(() => {}); throw e; }
      await new Promise((r) => setTimeout(r, 25 * (i + 1)));
    }
  }
}

/**
 * A bounded file cache: get(key) -> value | null, set(key, value). At most `max` entries; when full, the oldest 5 % (by last use,
 * a hit renews it) are removed first. Any file error means a miss, never an exception. `dir` is created on first write.
 */
export function createCache(name, { max = CACHE_MAX_ENTRIES, dir } = {}) {
  const folder = path.resolve(dir || path.join(DATA, 'ai-cache'), name);
  let count = null; let evicting = null;
  const fileOf = (key) => {
    if (!/^[0-9a-f]{16,64}$/.test(key)) throw new Error('cache: bad key');
    return path.join(folder, `${key}.json`);
  };
  async function evict() {
    const names = (await fs.promises.readdir(folder)).filter((n) => n.endsWith('.json'));
    const stamped = [];
    for (const n of names) { try { stamped.push([n, (await fs.promises.stat(path.join(folder, n))).mtimeMs]); } catch { /* gone */ } }
    stamped.sort((a, b) => a[1] - b[1]);
    const drop = Math.max(1, Math.ceil(max * 0.05), stamped.length - max + 1);
    for (const [n] of stamped.slice(0, drop)) await fs.promises.rm(path.join(folder, n), { force: true }).catch(() => {});
    count = stamped.length - Math.min(drop, stamped.length);
  }
  return {
    folder,
    async get(key) {
      try {
        const file = fileOf(key);
        const v = JSON.parse(await fs.promises.readFile(file, 'utf8'));
        const now = new Date(); fs.promises.utimes(file, now, now).catch(() => {});      // used now: last to be evicted
        return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
      } catch { return null; }
    },
    async set(key, value) {
      try {
        await fs.promises.mkdir(folder, { recursive: true, mode: 0o700 });
        if (count === null) count = (await fs.promises.readdir(folder)).filter((n) => n.endsWith('.json')).length;
        const file = fileOf(key);
        const exists = await fs.promises.access(file).then(() => true, () => false);
        if (!exists && count >= max) { evicting = evicting || evict().finally(() => { evicting = null; }); await evicting; }
        await writeAtomic(file, JSON.stringify(value));
        if (!exists) count++;
      } catch (e) { console.error('ai-cache: write failed', e?.code || e?.message); }
    },
  };
}
