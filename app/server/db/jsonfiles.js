// Read-only access to the JSON files for the backfill and verify tools. Never writes, never makes a .bak copy
// (jsonStore would), so the tools are safe to run next to a live server.
import fs from 'node:fs';
import path from 'node:path';
import { istDay } from './canon.js';

export const dataDir = () => process.env.DATA_DIR || path.resolve('data');

function readJson(name, initial) {
  const file = path.join(dataDir(), name);
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return initial; throw new Error(`${file} cannot be read (${e.code})`); }
  try { return JSON.parse(raw); } catch { throw new Error(`${file} is not valid JSON; fix it before copying`); }
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const KINDS = ['chat', 'stt', 'tts', 'other'];
const n = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** userdata.json as [[mobile, { rev, updatedAt, data }]], sorted; malformed entries are listed in `skipped`. */
export function readUserdata() {
  const all = readJson('userdata.json', {});
  if (!isObj(all)) throw new Error('userdata.json is not an object');
  const rows = []; const skipped = [];
  for (const k of Object.keys(all).sort()) {
    const d = all[k];
    if (isObj(d) && Number.isInteger(d.rev) && d.rev > 0 && Number.isFinite(d.updatedAt) && isObj(d.data)) rows.push([k, { rev: d.rev, updatedAt: d.updatedAt, data: d.data }]);
    else skipped.push(k);
  }
  return { rows, skipped };
}

/** usage.json (today's rows only: an older day there is already void) and usage-history.json (the last 90 India days). */
export function readUsage() {
  const today = istDay();
  const u = readJson('usage.json', {});
  const rows = [];
  if (isObj(u) && u.day === today && isObj(u.c)) {
    for (const k of Object.keys(u.c).sort()) { const r = u.c[k]; if (isObj(r)) rows.push([k, Object.fromEntries(KINDS.map((x) => [x, n(r[x])]))]); }
  }
  const h = readJson('usage-history.json', {});
  const cut = istDay(Date.now() - 89 * 86400000);
  const days = {};
  if (isObj(h) && isObj(h.days)) {
    for (const d of Object.keys(h.days).sort()) {
      const r = h.days[d];
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= cut && isObj(r)) days[d] = { ...Object.fromEntries(KINDS.map((x) => [x, n(r[x])])), people: n(r.people) };
    }
  }
  return { today, cut, rows, days, alerted: isObj(h) && typeof h.alerted === 'string' ? h.alerted : '' };
}
