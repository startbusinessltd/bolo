// Rules and program configs (G8): thresholds, caps, weights come from content/rules/adaptation.rules.json and content/programs/*.json,
// then admin overrides (table rule_overrides). Code never holds a literal threshold. Admin may set only ADMIN_EDITABLE keys, inside their range.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '../db/pool.js';
import { RULE_RANGES } from './tools/lib/rules-schema.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONTENT_DIR = process.env.LEARNING_CONTENT_DIR ? path.resolve(process.env.LEARNING_CONTENT_DIR) : path.join(HERE, 'content');
const PROGRAMS = ['p20', 'p30', 'p45'];

/** Keys the admin may change: every numeric rule that has a range, and the numeric targets of a program (prefix pXX:targets.*). */
export const ADMIN_EDITABLE = Object.freeze(Object.keys(RULE_RANGES).filter((k) => !/^scoring\.(overallWeights|bands)/.test(k)));
const TARGET_RE = /^p(20|30|45):targets\.[a-z_]{1,24}\.[a-z_]{1,24}$/;

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
let files = null;
/** The seeded-file defaults: { rules, programs: { p20, p30, p45 } }. Read once; forgetFiles() for tests. */
export function loadFiles() {
  if (files) return files;
  files = { rules: readJson(path.join(CONTENT_DIR, 'rules', 'adaptation.rules.json')), programs: {} };
  for (const p of PROGRAMS) { const f = path.join(CONTENT_DIR, 'programs', `${p}.json`); if (fs.existsSync(f)) files.programs[p] = readJson(f); }
  return files;
}
export const forgetFiles = () => { files = null; cache = { at: 0, value: null }; };

const clone = (v) => JSON.parse(JSON.stringify(v));
function setPath(obj, dotted, value) {
  const parts = dotted.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) { if (o === null || typeof o !== 'object') return false; o = o[parts[i]]; }
  if (o === null || typeof o !== 'object' || !Object.hasOwn(o, parts[parts.length - 1])) return false;
  o[parts[parts.length - 1]] = value;
  return true;
}

/** Validates one override. Returns { ok, error? } (error: NOT_EDITABLE | BAD_VALUE). */
export function checkOverride(key, value) {
  if (typeof key !== 'string') return { ok: false, error: 'NOT_EDITABLE' };
  if (ADMIN_EDITABLE.includes(key)) {
    const [lo, hi] = RULE_RANGES[key];
    return typeof value === 'number' && Number.isFinite(value) && value >= lo && value <= hi ? { ok: true } : { ok: false, error: 'BAD_VALUE' };
  }
  if (TARGET_RE.test(key)) return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? { ok: true } : { ok: false, error: 'BAD_VALUE' };
  return { ok: false, error: 'NOT_EDITABLE' };
}

/** Pure merge: file value, then each override ({ rule_key, value }). Unknown or bad keys are ignored. Returns { rules, programs }. */
export function applyOverrides(base, overrides) {
  const out = { rules: clone(base.rules), programs: clone(base.programs) };
  for (const o of overrides || []) {
    if (!checkOverride(o.rule_key, o.value).ok) continue;
    const m = /^(p\d\d):(.*)$/.exec(o.rule_key);
    if (m) { if (out.programs[m[1]]) setPath(out.programs[m[1]], m[2], o.value); }
    else setPath(out.rules, o.rule_key, o.value);
  }
  return out;
}

let cache = { at: 0, value: null };
/**
 * The merged rules and programs. Overrides are read from MySQL (cached 10 s); when MySQL cannot be read, the file defaults are used
 * (and the answer says `overrides: false`), so a database problem never stops a lesson from using safe numbers.
 */
export async function getRules({ fresh = false } = {}) {
  const t = Date.now();
  if (!fresh && cache.value && t - cache.at < 10000) return cache.value;
  const base = loadFiles();
  let rows = []; let overrides = true;
  try { [rows] = await query('SELECT rule_key, value FROM rule_overrides'); } catch { overrides = false; }
  const merged = applyOverrides(base, rows.map((r) => ({ rule_key: r.rule_key, value: typeof r.value === 'string' ? JSON.parse(r.value) : r.value })));
  cache = { at: t, value: { ...merged, overrides } };
  return cache.value;
}
