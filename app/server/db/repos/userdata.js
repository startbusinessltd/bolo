// Repository for the saved learner document (cloud saving, userdata.js). One async interface, three adapters.
//
//   get(mobile)                          -> { rev, updatedAt, data } | null
//   update(mobile, baseRev, data, now)   -> { ok: true, doc } | { ok: false, current }      optimistic revision check
//   put(mobile, doc, { force })          -> void   copy a document as it is (dual mirror, JSON shadow, backfill);
//                                                  without force a document with a LOWER rev than the stored one is ignored
//   erase(mobile)                        -> void   safe to call twice
//   list({ after, limit })               -> [[mobile, doc], ...] sorted by mobile (tools)
//   peek(mobile)                         -> doc | null, synchronous; JSON adapter only (the data export in json/dual mode)
import { storeMode, dbConfig } from '../config.js';
import { query } from '../pool.js';
import { canonical } from '../canon.js';
import { mirrorRepo, noteMismatch } from '../mirror.js';

const has = (o, k) => Object.hasOwn(o, k);
export const EMPTY_DOC = Object.freeze({ rev: 0, updatedAt: 0, data: null });
const failed = (msg, cause) => Object.assign(new Error(msg), { code: 'SAVE_FAILED', cause });

/** Today's behaviour, unchanged: the JSON file through jsonStore (store = jsonStore('userdata.json', {})). */
export function jsonUserdataRepo(store) {
  return {
    kind: 'json',
    peek: (mobile) => (has(store.data, mobile) ? store.data[mobile] : null),
    async get(mobile) { return has(store.data, mobile) ? store.data[mobile] : null; },
    async update(mobile, baseRev, data, now = Date.now()) {
      // from the read to the assignment there is no await: a second request for the same account sees either the old or the new revision
      const cur = has(store.data, mobile) ? store.data[mobile] : EMPTY_DOC;
      if (baseRev !== cur.rev) return { ok: false, current: cur };
      const doc = { rev: cur.rev + 1, updatedAt: now, data };
      const had = has(store.data, mobile) ? store.data[mobile] : undefined;
      store.data[mobile] = doc;
      try { await store.flush(); } catch (e) {
        if (store.data[mobile] === doc) { if (had) store.data[mobile] = had; else delete store.data[mobile]; }   // not on disk: do not pretend it was saved
        throw failed('userdata: not saved', e);
      }
      return { ok: true, doc };
    },
    async put(mobile, doc, { force = false } = {}) {
      const cur = has(store.data, mobile) ? store.data[mobile] : null;
      if (!force && cur && cur.rev > doc.rev) return;
      store.data[mobile] = { rev: doc.rev, updatedAt: doc.updatedAt, data: doc.data };
      await store.flush();
    },
    async erase(mobile) {
      delete store.data[mobile];
      store.scrubBak((v) => { delete v[mobile]; });
      await store.flush();
    },
    async list({ after = '', limit = 500 } = {}) {
      return Object.keys(store.data).filter((k) => k > after).sort().slice(0, limit).map((k) => [k, store.data[k]]);
    },
  };
}

const fromRow = (r) => ({ rev: Number(r.rev), updatedAt: r.updated_at instanceof Date ? r.updated_at.getTime() : Date.parse(`${r.updated_at}Z`), data: typeof r.data === 'string' ? JSON.parse(r.data) : r.data });

/** MySQL table user_data (migration 003). The revision check is one atomic statement. The document is stored as its exact JSON text. */
export function mysqlUserdataRepo() {
  const get = async (mobile) => {
    const [rows] = await query('SELECT rev, updated_at, data FROM user_data WHERE mobile = ?', [mobile]);
    return rows.length ? fromRow(rows[0]) : null;
  };
  return {
    kind: 'mysql',
    get,
    async update(mobile, baseRev, data, now = Date.now()) {
      const text = JSON.stringify(data);
      const bytes = Buffer.byteLength(text);
      const at = new Date(now);
      if (baseRev === 0) {
        try {
          await query('INSERT INTO user_data (mobile, rev, updated_at, data, data_bytes) VALUES (?, 1, ?, ?, ?)', [mobile, at, text, bytes]);
          return { ok: true, doc: { rev: 1, updatedAt: now, data } };
        } catch (e) { if (e?.code !== 'ER_DUP_ENTRY') throw e; }               // a document exists already: conflict
      } else {
        const [r] = await query('UPDATE user_data SET data = ?, data_bytes = ?, updated_at = ?, rev = rev + 1 WHERE mobile = ? AND rev = ?', [text, bytes, at, mobile, baseRev]);
        if (r.affectedRows === 1) return { ok: true, doc: { rev: baseRev + 1, updatedAt: now, data } };
      }
      return { ok: false, current: (await get(mobile)) || EMPTY_DOC };
    },
    async put(mobile, doc, { force = false } = {}) {
      const text = JSON.stringify(doc.data);
      const vals = [mobile, doc.rev, new Date(doc.updatedAt), text, Buffer.byteLength(text)];
      if (force) {
        await query('INSERT INTO user_data (mobile, rev, updated_at, data, data_bytes) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), data_bytes = VALUES(data_bytes), updated_at = VALUES(updated_at), rev = VALUES(rev)', vals);
      } else {
        // rev is assigned last: the IF()s before it still see the stored rev
        await query(`INSERT INTO user_data (mobile, rev, updated_at, data, data_bytes) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE
          data = IF(VALUES(rev) >= rev, VALUES(data), data), data_bytes = IF(VALUES(rev) >= rev, VALUES(data_bytes), data_bytes),
          updated_at = IF(VALUES(rev) >= rev, VALUES(updated_at), updated_at), rev = IF(VALUES(rev) >= rev, VALUES(rev), rev)`, vals);
      }
    },
    async erase(mobile) { await query('DELETE FROM user_data WHERE mobile = ?', [mobile]); },
    async list({ after = '', limit = 500 } = {}) {
      const [rows] = await query('SELECT mobile, rev, updated_at, data FROM user_data WHERE mobile > ? ORDER BY mobile LIMIT ?', [after, limit]);
      return rows.map((r) => [r.mobile, fromRow(r)]);
    },
  };
}

/** True when two stored documents are the same (rev, time, content; key order and half-emoji ignored). */
export const sameDoc = (a, b) => (!a && !b) || (!!a && !!b && a.rev === b.rev && a.updatedAt === b.updatedAt && canonical(a.data) === canonical(b.data));
const diffOf = (j, m) => (!j ? 'only in mysql' : !m ? 'only in json' : j.rev !== m.rev ? `rev json=${j.rev} mysql=${m.rev}` : j.updatedAt !== m.updatedAt ? 'updatedAt differs' : 'content differs');

/** The repository for the mode of the "userdata" store (DB_MODE / DB_STORES). */
export function createUserdataRepo(store, mode = storeMode('userdata')) {
  const json = jsonUserdataRepo(store);
  if (mode === 'json') return json;
  const mysql = mysqlUserdataRepo();
  const writes = {
    update: (r, [mobile], other) => (r.ok ? other.put(mobile, r.doc) : null),
    put: (_r, [mobile, doc, opts], other) => other.put(mobile, doc, opts),
  };
  if (mode === 'dual') {
    return mirrorRepo({
      store: 'userdata', primary: json, secondary: mysql, secondaryRole: 'mysql', compare: true,
      spec: { writes, compare: { get: async (doc, [mobile], other) => { const m = await other.get(mobile); if (!sameDoc(doc, m)) noteMismatch('userdata', mobile, diffOf(doc, m)); } } },
    });
  }
  // mysql: MySQL is the truth; the JSON file is still written while DB_JSON_SHADOW=1 (lossless rollback to json)
  const primary = { ...mysql, peek: undefined };
  if (!dbConfig().jsonShadow) return primary;
  return mirrorRepo({ store: 'userdata', primary, secondary: json, secondaryRole: 'json-shadow', compare: false, spec: { writes } });
}
