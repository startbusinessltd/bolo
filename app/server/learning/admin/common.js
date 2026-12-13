// Small helpers of the learning admin routes. No route is defined here.
import { query } from '../repo/db.js';
import { audit } from '../repo/assessment.js';
import { HttpError } from '../programs/common.js';

export { HttpError, audit };
/** One line of plain text, cut to n (an admin note is never HTML and never holds control characters). */
export const oneLine = (s, n) => String(typeof s === 'string' ? s : '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const isoOrNull = (d) => (d ? new Date(d).toISOString() : null);
export const q = async (sql, params = []) => (await query(sql, params))[0];
export const MIN_GROUP = 5;
/** Privacy (D-31): a group of fewer than 5 learners is shown as "<5". */
export const small = (n) => Number(n) < MIN_GROUP;
