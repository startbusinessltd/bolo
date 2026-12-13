// Learner signals (contract 8.8): small facts the engine and the recommendations use. Never the learner's text.
import { query } from '../db/pool.js';
import { now } from './clock.js';

/** Allowed signal keys and their module. An unknown key is ignored with a log line. */
export const SIGNAL_KEYS = {
  day_completed: 'program', milestone_result: 'program', pattern_flagged: 'program', catchup_chosen: 'program', path_switched: 'program',
  vision_scan: 'vision', exchange_session: 'exchange', exchange_report_filed: 'exchange', tutor_degraded: 'tutor',
};
// a value may hold only these small things: whole numbers, booleans, short codes
const clean = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  for (const [k, x] of Object.entries(v).slice(0, 8)) {
    if (!/^[a-zA-Z_]{1,20}$/.test(k)) continue;
    if (typeof x === 'boolean') out[k] = x;
    else if (Number.isFinite(x) && Math.abs(x) <= 1e9) out[k] = Math.round(x);
    else if (typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,24}$/.test(x)) out[k] = x;
  }
  return Object.keys(out).length ? out : null;
};

const listeners = [];
/** Registration hook (M11): fn(mobile, module, key, value) runs after a signal is stored. A listener's failure is never seen by the caller. */
export const onSignal = (fn) => { if (typeof fn === 'function' && !listeners.includes(fn)) listeners.push(fn); };
/** The learner's own switch: prefs.intelligence === false stops signals (and recommendations). Default on. */
export async function consentOn(mobile) {
  const [rows] = await query("SELECT JSON_EXTRACT(prefs, '$.intelligence') AS c FROM learner_profiles WHERE mobile = ?", [mobile]);
  return !(rows[0] && (rows[0].c === false || rows[0].c === 0 || rows[0].c === 'false'));
}

/** Writes one signal. Never throws (a signal must never break a learner's request). Returns true when written. */
export async function record(mobile, module, key, value = null) {
  if (!SIGNAL_KEYS[key]) { console.error(`learning: signal ${String(key).slice(0, 30)} ignored (not allowed)`); return false; }
  if (module !== SIGNAL_KEYS[key]) { console.error(`learning: signal ${key} ignored (wrong module)`); return false; }
  try {
    const v = clean(value);
    if (!(await consentOn(mobile))) return false;
    await query('INSERT INTO learner_signals (mobile, module, signal_key, value, at) VALUES (?,?,?,?,?)', [mobile, module, key, v === null ? null : JSON.stringify(v), new Date(now())]);
    for (const fn of listeners) { try { Promise.resolve(fn(mobile, module, key, v)).catch(() => {}); } catch { /* a listener never breaks a request */ } }
    return true;
  } catch (e) { console.error('learning: signal not saved', e?.code || e?.message); return false; }
}
