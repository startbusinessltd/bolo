// Repository for the daily AI counters (usage.js). One async interface, three adapters.
//
//   count(key, day, kind, max, mirror?) -> { ok, first, value }   one use of `kind` unless the account already has `max`;
//                                          first = this was the account's first AI use of the day (for "people");
//                                          mirror = { first } when copying a use the other store already decided
//   refund(key, day, kind, total)       -> true when one use was given back to the account (never below 0);
//                                          total = also take it out of the day's totals (nothing billable was produced)
//   markAlerted(day)                    -> true only for the ONE caller that marks the day's budget alert as sent
//   put(key, day, row) / putTotals(day, row) -> void   copy as it is (backfill)
//   erase(key)                          -> void   the account's counters (totals keep no account id and stay)
//   list(day) / history(fromDay)        -> rows (tools)
//   peekRow(key), peekDay(), peekHistory(), peekAlerted()   synchronous reads for /api/me, the data export and the
//                                          admin AI card (JSON: the file in memory; MySQL: a cache, see below)
import { storeMode, dbConfig } from '../config.js';
import { query } from '../pool.js';
import { istDay } from '../canon.js';
import { mirrorRepo, noteMismatch } from '../mirror.js';

export const KINDS = ['chat', 'stt', 'tts', 'other', 'vision', 'lesson', 'visionask'];
const DAY = 86400000;
const KEEP_DAYS = 90;
const MAX_U32 = 4294967295;
const emptyRow = () => ({ chat: 0, stt: 0, tts: 0, other: 0, vision: 0, lesson: 0, visionask: 0 });
const emptyDay = () => ({ chat: 0, stt: 0, tts: 0, other: 0, vision: 0, lesson: 0, visionask: 0, people: 0 });
const col = (kind) => { if (!KINDS.includes(kind)) throw new Error(`unknown usage kind ${kind}`); return kind; };

/**
 * Today's behaviour, unchanged: usage.json (only today, per account) and usage-history.json (90 days of totals),
 * both through jsonStore, written at most every 2 s (a clean stop writes them too).
 */
export function jsonUsageRepo(db, hist) {
  let prunedOn = '';
  function histDays() {
    if (typeof hist.data.days !== 'object' || hist.data.days === null || Array.isArray(hist.data.days)) hist.data.days = {};
    const now = istDay();
    if (prunedOn !== now) {                                  // old days go once per India day (and at the start)
      prunedOn = now;
      const cut = istDay(Date.now() - (KEEP_DAYS - 1) * DAY);
      for (const d of Object.keys(hist.data.days)) if (d < cut || !/^\d{4}-\d{2}-\d{2}$/.test(d) || typeof hist.data.days[d] !== 'object' || hist.data.days[d] === null) delete hist.data.days[d];
    }
    return hist.data.days;
  }
  const histToday = () => { const days = histDays(); return (days[istDay()] ||= emptyDay()); };
  function today() {
    const d = istDay();
    if (db.data.day !== d || typeof db.data.c !== 'object' || db.data.c === null) { db.data.day = d; db.data.c = {}; }      // old days are dropped here
    return db.data.c;
  }
  // the files are written at most every 2 s; a clean stop writes them too (flushAllSync), a crash loses at most the last 2 s (D12; fixed in mysql mode)
  let timer = null;
  const later = () => { if (!timer) { timer = setTimeout(() => { timer = null; db.save(); hist.save(); }, 2000); timer.unref(); } };
  // first start with this file on a day that already has counters: start today's totals from them
  { const t = histToday(); if (db.data.day === istDay() && db.data.c && !(t.chat + t.stt + t.tts + t.other + t.vision + t.lesson + t.visionask)) for (const r of Object.values(db.data.c)) { for (const k of KINDS) t[k] += r?.[k] || 0; t.people++; } }

  return {
    kind: 'json',
    peekDay: () => { today(); return db.data.day; },
    peekRow: (key) => today()[key] || null,
    peekHistory: () => histDays(),
    peekToday: () => histToday(),
    peekAlerted: () => hist.data.alerted,
    async count(key, _day, kind, max, mirror) {
      const all = today();
      const row = (all[key] ||= emptyRow());
      if (!mirror && (row[kind] || 0) >= max) return { ok: false, first: false, value: row[kind] || 0 };
      const first = mirror ? !!mirror.first : !(row.back || row.chat || row.stt || row.tts || row.other || row.vision || row.lesson || row.visionask);   // back = a refunded use: already counted as a person
      row[kind] = (row[kind] || 0) + 1;
      const h = histToday(); h[kind] = (h[kind] || 0) + 1; if (first) h.people = (h.people || 0) + 1;
      later();
      return { ok: true, first, value: row[kind] };
    },
    async refund(key, day, kind, total) {
      const row = today()[key];
      if (db.data.day !== day || !(row?.[kind] > 0)) return false;
      row[kind]--; row.back = (row.back || 0) + 1;
      if (total) { const h = histToday(); if (h[kind] > 0) h[kind]--; }
      later();
      return true;
    },
    async markAlerted(day) {
      if (hist.data.alerted === day) return false;
      hist.data.alerted = day; hist.save();
      return true;
    },
    async put(key, day, row) { if (today() && db.data.day === day) { db.data.c[key] = { ...emptyRow(), ...row }; await db.flush(); } },
    async putTotals(day, row) { histDays()[day] = { ...emptyDay(), ...row }; await hist.flush(); },
    async erase(key) {
      if (db.data.c) delete db.data.c[key];
      db.scrubBak((v) => { if (v && v.c) delete v.c[key]; });
      await db.flush();
    },
    async list(day) { today(); return db.data.day === day ? Object.entries(db.data.c).map(([k, r]) => [k, { ...emptyRow(), ...r }]) : []; },
    async history(fromDay) { return Object.fromEntries(Object.entries(histDays()).filter(([d]) => d >= fromDay).map(([d, r]) => [d, { ...emptyDay(), ...r }])); },
    async alertedDays() { return hist.data.alerted ? [hist.data.alerted] : []; },
  };
}

/**
 * MySQL tables usage_daily and usage_totals (migrations 001, 002). Counting is atomic in the database: the limit check
 * and the +1 are one UPDATE (... WHERE chat < limit), so a crash cannot lose a use and two server processes cannot both
 * pass the limit. The synchronous peek* reads come from a cache in this process: today's rows it has seen and the
 * 90 days of totals (reloaded every 10 s). With one server process the cache is exact; with several, /api/me can lag
 * a few seconds behind (the limit itself never does).
 */
export function mysqlUsageRepo({ refreshMs = 10000 } = {}) {
  const cache = { day: '', rows: new Map(), days: {}, alerted: '' };
  const roll = () => { const d = istDay(); if (cache.day !== d) { cache.day = d; cache.rows = new Map(); } return d; };
  const bump = (day, kind, first) => {
    const t = (cache.days[day] ||= emptyDay()); t[kind]++; if (first) t.people++;
  };
  let prunedOn = '';
  async function prune() {
    const d = istDay();
    if (prunedOn === d) return;
    prunedOn = d;
    const cut = istDay(Date.now() - (KEEP_DAYS - 1) * DAY);
    for (let i = 0; i < 1000; i++) { const [r] = await query('DELETE FROM usage_daily WHERE day < ? LIMIT 5000', [d]); if (r.affectedRows < 5000) break; }
    await query('DELETE FROM usage_totals WHERE day < ?', [cut]);
  }
  async function loadTotals() {
    const cut = istDay(Date.now() - (KEEP_DAYS - 1) * DAY);
    const [rows] = await query('SELECT day, chat, stt, tts, other, vision, lesson, visionask, people, alerted FROM usage_totals WHERE day >= ? ORDER BY day', [cut]);
    const days = {}; let alerted = '';
    for (const r of rows) { days[r.day] = { chat: r.chat, stt: r.stt, tts: r.tts, other: r.other, vision: r.vision, lesson: r.lesson, visionask: r.visionask, people: r.people }; if (r.alerted) alerted = r.day; }
    cache.days = days; cache.alerted = alerted;
  }
  let timer = null;

  return {
    kind: 'mysql',
    peekDay: () => roll(),
    peekRow: (key) => { roll(); return cache.rows.get(key) || null; },
    peekHistory: () => cache.days,
    peekToday: () => (cache.days[roll()] ||= emptyDay()),
    peekAlerted: () => cache.alerted,
    /** Startup: today's rows and the totals into the cache, old rows out; then the totals every refreshMs. */
    async warm() {
      const d = roll();
      await prune();
      const [rows] = await query('SELECT user_key, chat, stt, tts, other, vision, lesson, visionask FROM usage_daily WHERE day = ?', [d]);
      cache.rows = new Map(rows.map((r) => [r.user_key, { chat: r.chat, stt: r.stt, tts: r.tts, other: r.other, vision: r.vision, lesson: r.lesson, visionask: r.visionask }]));
      await loadTotals();
      if (!timer && refreshMs > 0) {
        timer = setInterval(() => { void loadTotals().then(prune).catch((e) => console.error('db: usage totals refresh failed', e.code || e.message)); }, refreshMs);
        timer.unref();
      }
    },
    stop() { if (timer) clearInterval(timer); timer = null; },
    async count(key, day, kind, max, mirror) {
      const c = col(kind);
      const limit = mirror ? MAX_U32 : Math.min(max, MAX_U32);
      if (limit <= 0) return { ok: false, first: false, value: (await this.get?.(key, day))?.[c] || 0 };
      const now = new Date();
      const inc = () => query(`UPDATE usage_daily SET ${c} = LAST_INSERT_ID(${c} + 1), updated_at = ? WHERE user_key = ? AND day = ? AND ${c} < ?`, [now, key, day, limit]);
      let value = 0; let first = false;
      let [u] = await inc();
      if (u.affectedRows === 1) value = Number(u.insertId);
      else {
        const [ins] = await query(`INSERT IGNORE INTO usage_daily (user_key, day, ${c}, updated_at) VALUES (?, ?, 1, ?)`, [key, day, now]);
        if (ins.affectedRows === 1) { value = 1; first = true; } else {
          [u] = await inc();                                 // another request created the row a moment ago, or the limit is reached
          if (u.affectedRows === 1) value = Number(u.insertId);
          else {
            const [[r]] = await query(`SELECT ${c} AS v FROM usage_daily WHERE user_key = ? AND day = ?`, [key, day]);
            if (day === roll()) cache.rows.set(key, { ...(cache.rows.get(key) || emptyRow()), [c]: r ? r.v : 0 });
            return { ok: false, first: false, value: r ? r.v : 0 };
          }
        }
      }
      if (mirror) first = !!mirror.first;
      await query(`INSERT INTO usage_totals (day, ${c}, people, updated_at) VALUES (?, 1, ?, ?) ON DUPLICATE KEY UPDATE ${c} = ${c} + 1, people = people + VALUES(people), updated_at = VALUES(updated_at)`, [day, first ? 1 : 0, now]);
      if (day === roll()) cache.rows.set(key, { ...(cache.rows.get(key) || emptyRow()), [c]: value });
      bump(day, c, first);
      void prune().catch(() => {});
      return { ok: true, first, value };
    },
    async refund(key, day, kind, total) {
      const c = col(kind); const now = new Date();
      const [u] = await query(`UPDATE usage_daily SET ${c} = ${c} - 1, updated_at = ? WHERE user_key = ? AND day = ? AND ${c} > 0`, [now, key, day]);
      if (u.affectedRows !== 1) return false;
      if (total) await query(`UPDATE usage_totals SET ${c} = ${c} - 1, updated_at = ? WHERE day = ? AND ${c} > 0`, [now, day]);
      if (day === roll()) {
        const row = cache.rows.get(key); if (row?.[c] > 0) row[c]--;
        if (total && cache.days[day]?.[c] > 0) cache.days[day][c]--;
      }
      return true;
    },
    async get(key, day) {
      const [rows] = await query('SELECT chat, stt, tts, other, vision, lesson, visionask FROM usage_daily WHERE user_key = ? AND day = ?', [key, day]);
      return rows[0] ? { chat: rows[0].chat, stt: rows[0].stt, tts: rows[0].tts, other: rows[0].other, vision: rows[0].vision, lesson: rows[0].lesson, visionask: rows[0].visionask } : null;
    },
    async markAlerted(day) {
      const [u] = await query('UPDATE usage_totals SET alerted = 1 WHERE day = ? AND alerted = 0', [day]);
      let won = u.affectedRows === 1;
      if (!won) { const [ins] = await query('INSERT IGNORE INTO usage_totals (day, alerted, updated_at) VALUES (?, 1, ?)', [day, new Date()]); won = ins.affectedRows === 1; }
      if (won) cache.alerted = day;
      return won;
    },
    async put(key, day, row) {
      const r = { ...emptyRow(), ...row };
      await query('INSERT INTO usage_daily (user_key, day, chat, stt, tts, other, vision, lesson, visionask, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE chat = VALUES(chat), stt = VALUES(stt), tts = VALUES(tts), other = VALUES(other), vision = VALUES(vision), lesson = VALUES(lesson), visionask = VALUES(visionask), updated_at = VALUES(updated_at)',
        [key, day, r.chat, r.stt, r.tts, r.other, r.vision, r.lesson, r.visionask, new Date()]);
      if (day === roll()) cache.rows.set(key, { chat: r.chat, stt: r.stt, tts: r.tts, other: r.other, vision: r.vision, lesson: r.lesson, visionask: r.visionask });
    },
    async putTotals(day, row) {
      const r = { ...emptyDay(), ...row };
      await query('INSERT INTO usage_totals (day, chat, stt, tts, other, vision, lesson, visionask, people, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE chat = VALUES(chat), stt = VALUES(stt), tts = VALUES(tts), other = VALUES(other), vision = VALUES(vision), lesson = VALUES(lesson), visionask = VALUES(visionask), people = VALUES(people), updated_at = VALUES(updated_at)',
        [day, r.chat, r.stt, r.tts, r.other, r.vision, r.lesson, r.visionask, r.people, new Date()]);
      cache.days[day] = { chat: r.chat, stt: r.stt, tts: r.tts, other: r.other, vision: r.vision, lesson: r.lesson, visionask: r.visionask, people: r.people };
    },
    async erase(key) {
      cache.rows.delete(key);
      await query('DELETE FROM usage_daily WHERE user_key = ?', [key]);
    },
    async list(day) {
      const [rows] = await query('SELECT user_key, chat, stt, tts, other, vision, lesson, visionask FROM usage_daily WHERE day = ? ORDER BY user_key', [day]);
      return rows.map((r) => [r.user_key, { chat: r.chat, stt: r.stt, tts: r.tts, other: r.other, vision: r.vision, lesson: r.lesson, visionask: r.visionask }]);
    },
    async history(fromDay) {
      const [rows] = await query('SELECT day, chat, stt, tts, other, vision, lesson, visionask, people FROM usage_totals WHERE day >= ? ORDER BY day', [fromDay]);
      return Object.fromEntries(rows.map((r) => [r.day, { chat: r.chat, stt: r.stt, tts: r.tts, other: r.other, vision: r.vision, lesson: r.lesson, visionask: r.visionask, people: r.people }]));
    },
    async alertedDays() { const [rows] = await query('SELECT day FROM usage_totals WHERE alerted = 1 ORDER BY day'); return rows.map((r) => r.day); },
  };
}

/** The repository for the mode of the "usage" store (DB_MODE / DB_STORES). */
export function createUsageRepo(db, hist, mode = storeMode('usage')) {
  const json = jsonUsageRepo(db, hist);
  if (mode === 'json') return json;
  const mysql = mysqlUsageRepo();
  const writes = {
    count: (r, [key, day, kind], other) => (r.ok ? other.count(key, day, kind, MAX_U32, { first: r.first }) : null),
    refund: (done, args, other) => (done ? other.refund(...args) : null),
    markAlerted: (won, [day], other) => (won ? other.markAlerted(day) : null),
    put: (_r, args, other) => other.put(...args),
    putTotals: (_r, args, other) => other.putTotals(...args),
  };
  if (mode === 'dual') {
    // the compare for a count is built into its mirror write: MySQL's new value must equal the JSON one
    writes.count = (r, [key, day, kind], other) => (r.ok ? other.count(key, day, kind, MAX_U32, { first: r.first }).then((m) => {
      if (m.value !== r.value) noteMismatch('usage', key, `${kind} json=${r.value} mysql=${m.value}`);
    }) : null);
    return mirrorRepo({ store: 'usage', primary: json, secondary: mysql, secondaryRole: 'mysql', compare: false, spec: { writes } });
  }
  if (!dbConfig().jsonShadow) return mysql;
  return mirrorRepo({ store: 'usage', primary: mysql, secondary: json, secondaryRole: 'json-shadow', compare: false, spec: { writes } });
}
