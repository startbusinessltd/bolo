// The JSON files in DATA_DIR. One rule above all: a file that exists but cannot be read is never treated as "first
// run" and never overwritten. The server keeps a copy of it, says so loudly and refuses to start.
import fs from 'node:fs';
import path from 'node:path';

export const DATA = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA, { recursive: true });

const stores = [];
const sameKind = (v, initial) => v !== null && typeof v === 'object' && Array.isArray(v) === Array.isArray(initial);

/** The parsed file, or `initial` when there is no such file yet. Anything else stops the start. */
function load(file, name, initial) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return initial;                   // first run
    console.error(`DATA FILE UNREADABLE: ${file} (${e.code || e.message}). Not starting.`);
    throw new Error(`${name} cannot be read (${e.code || e.message})`);
  }
  try { const v = JSON.parse(raw); if (sameKind(v, initial)) return v; } catch { /* handled below */ }
  // the copy is named after the file's own change time, so a restart loop does not pile up copies
  let copy = '';
  try {
    const stamp = new Date(fs.statSync(file).mtimeMs).toISOString().replace(/[:.]/g, '-');
    copy = `${file}.corrupt-${stamp}`;
    if (!fs.existsSync(copy)) fs.copyFileSync(file, copy);
  } catch (e) { console.error(`could not copy the damaged ${name}: ${e.message}`); copy = ''; }
  const bak = fs.existsSync(`${file}.bak`) ? ` The copy made at the last good start is ${file}.bak.` : '';
  console.error(`DATA FILE DAMAGED: ${file} is not valid JSON (${raw.length} bytes). It was NOT changed${copy ? `; a copy is at ${copy}` : ''}.${bak} Restore the file (or move it away to start empty), then start again. Not starting.`);
  throw new Error(`${name} is damaged; refusing to start so it is not overwritten`);
}

async function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  const fh = await fs.promises.open(tmp, 'w', 0o600);
  try { await fh.writeFile(text); await fh.sync(); } finally { await fh.close(); }       // on disk before it replaces the old file
  for (let i = 0; ; i++) {
    try { return await fs.promises.rename(tmp, file); } catch (e) {
      // Windows: a reader (backup, virus scanner) may hold the old file for a moment
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await new Promise((r) => setTimeout(r, 25 * (i + 1)));
    }
  }
}

/**
 * Tiny JSON store, written atomically (tmp + fsync + rename); saves that pile up while one is waiting are merged.
 * `save()` never rejects (a failure is logged); `await flush()` is for a route that must not answer before its change
 * is on disk: it throws when the write failed.
 */
export function jsonStore(name, initial) {
  const file = path.join(DATA, name);
  const data = load(file, name, initial);
  if (data !== initial) { try { fs.copyFileSync(file, `${file}.bak`); } catch (e) { console.error(`${name} backup failed`, e.message); } }
  let saving = Promise.resolve(true);
  let queued = false;
  const save = () => {
    if (queued) return saving;
    queued = true;
    saving = saving.then(async () => {
      queued = false;
      try { await writeAtomic(file, JSON.stringify(data)); return true; } catch (e) { console.error(`${name} SAVE FAILED`, e.message); return false; }
    });
    return saving;
  };
  const flush = async () => { if (!(await save())) throw new Error(`${name} was not saved`); };
  const flushSync = () => { const tmp = `${file}.tmp-exit`; fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 }); fs.renameSync(tmp, file); };
  /** The copy of this file made at the last start (`<name>.bak`) holds the same people: account deletion rewrites it too. Best effort, never throws. */
  const scrubBak = (fn) => {
    const bak = `${file}.bak`;
    try { const v = JSON.parse(fs.readFileSync(bak, 'utf8')); fn(v); fs.writeFileSync(bak, JSON.stringify(v), { mode: 0o600 }); } catch (e) { if (e.code !== 'ENOENT') console.error(`${name} backup copy not cleaned`, e.message); }
  };
  const store = { name, data, save, flush, flushSync, scrubBak };
  stores.push(store);
  return store;
}

/** Last thing before the process ends on purpose (SIGTERM / SIGINT): every store is written synchronously. */
export function flushAllSync() {
  for (const s of stores) { try { s.flushSync(); } catch (e) { console.error(`${s.name} final save failed`, e.message); } }
}

/**
 * A wanted stop, after the running requests have finished: waits for every store's pending write, then writes again,
 * synchronously, any store whose write failed. Never throws.
 */
export async function flushAll() {
  const ok = await Promise.all(stores.map((s) => s.save()));
  stores.forEach((s, i) => { if (!ok[i]) { try { s.flushSync(); } catch (e) { console.error(`${s.name} final save failed`, e.message); } } });
}
