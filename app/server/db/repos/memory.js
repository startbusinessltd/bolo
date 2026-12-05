// Repository for learner memory (FEAT-022 Part 4, server/memory.js). One async interface, three adapters (like userdata.js).
//
//   get(mobile)        -> { updatedAt, facts: [...], forgotten: [...], migrated } | null   (forgotten: fingerprints, see server/memory.js)
//   put(mobile, doc)   -> void   the whole document (last write wins: only the server changes it)
//   erase(mobile)      -> void   safe to call twice
//   list({ after, limit }) -> [[mobile, doc], ...] sorted by mobile (tools)
import { storeMode, dbConfig } from '../config.js';
import { query } from '../pool.js';
import { canonical } from '../canon.js';
import { mirrorRepo, noteMismatch } from '../mirror.js';

const has = (o, k) => Object.hasOwn(o, k);

/** The JSON file memory.json through jsonStore (store = jsonStore('memory.json', {})). */
export function jsonMemoryRepo(store) {
  return {
    kind: 'json',
    async get(mobile) { return has(store.data, mobile) ? store.data[mobile] : null; },
    async put(mobile, doc) { store.data[mobile] = { updatedAt: doc.updatedAt, facts: doc.facts, forgotten: doc.forgotten || [], migrated: doc.migrated === true, ...(doc.off === true ? { off: true } : {}) }; await store.flush(); },
    async erase(mobile) { delete store.data[mobile]; store.scrubBak((v) => { delete v[mobile]; }); await store.flush(); },
    async list({ after = '', limit = 500 } = {}) { return Object.keys(store.data).filter((k) => k > after).sort().slice(0, limit).map((k) => [k, store.data[k]]); },
  };
}

const fromRow = (r) => { const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; return { updatedAt: r.updated_at instanceof Date ? r.updated_at.getTime() : Date.parse(`${r.updated_at}Z`), facts: Array.isArray(d?.facts) ? d.facts : [], forgotten: Array.isArray(d?.forgotten) ? d.forgotten : [], migrated: d?.migrated === true, ...(d?.off === true ? { off: true } : {}) }; };

/** MySQL table learner_memory (migration 004). */
export function mysqlMemoryRepo() {
  return {
    kind: 'mysql',
    async get(mobile) { const [rows] = await query('SELECT updated_at, data FROM learner_memory WHERE mobile = ?', [mobile]); return rows.length ? fromRow(rows[0]) : null; },
    async put(mobile, doc) {
      const text = JSON.stringify({ facts: doc.facts, forgotten: doc.forgotten || [], migrated: doc.migrated === true, ...(doc.off === true ? { off: true } : {}) });
      await query('INSERT INTO learner_memory (mobile, updated_at, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at), data = VALUES(data)', [mobile, new Date(doc.updatedAt), text]);
    },
    async erase(mobile) { await query('DELETE FROM learner_memory WHERE mobile = ?', [mobile]); },
    async list({ after = '', limit = 500 } = {}) {
      const [rows] = await query('SELECT mobile, updated_at, data FROM learner_memory WHERE mobile > ? ORDER BY mobile LIMIT ?', [after, limit]);
      return rows.map((r) => [r.mobile, fromRow(r)]);
    },
  };
}

const same = (a, b) => (!a && !b) || (!!a && !!b && a.updatedAt === b.updatedAt && canonical(a.facts) === canonical(b.facts) && canonical(a.forgotten || []) === canonical(b.forgotten || []) && !!a.migrated === !!b.migrated && !!a.off === !!b.off);

/** The repository for the mode of the "memory" store (DB_MODE / DB_STORES / DB_MODE_MEMORY). */
export function createMemoryRepo(store, mode = storeMode('memory')) {
  const json = jsonMemoryRepo(store);
  if (mode === 'json') return json;
  const mysql = mysqlMemoryRepo();
  const writes = { put: (_r, [mobile, doc], other) => other.put(mobile, doc) };
  if (mode === 'dual') {
    return mirrorRepo({ store: 'memory', primary: json, secondary: mysql, secondaryRole: 'mysql', compare: true,
      spec: { writes, compare: { get: async (doc, [mobile], other) => { const m = await other.get(mobile); if (!same(doc, m)) noteMismatch('memory', mobile, !doc ? 'only in mysql' : !m ? 'only in json' : 'content differs'); } } } });
  }
  if (!dbConfig().jsonShadow) return mysql;
  return mirrorRepo({ store: 'memory', primary: mysql, secondary: json, secondaryRole: 'json-shadow', compare: false, spec: { writes } });
}
