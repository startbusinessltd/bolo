// The one place the learning repositories talk to MySQL (server/db/pool.js). Every value goes in as a `?` parameter, never in the SQL text.
import { query, tx } from '../../db/pool.js';

export { query, tx };
/** mysql2 returns JSON columns parsed; this also accepts the text form (older drivers, dumps). */
export const fromJson = (v) => { if (v === null || v === undefined) return null; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
export const toJson = (v) => (v === null || v === undefined ? null : JSON.stringify(v));
/** First row or null. */
export async function one(sql, params = []) { const [rows] = await query(sql, params); return rows[0] || null; }
export async function all(sql, params = []) { const [rows] = await query(sql, params); return rows; }
