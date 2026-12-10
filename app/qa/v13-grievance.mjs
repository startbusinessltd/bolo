// DPDP grievance desk and privacy-notice facts (server/grievance.js). Plain PASS / FAIL lines, exit code 1 when anything failed.
//
// Start your own throwaway API (fresh DATA_DIR; dev mode so the OTP code comes back; no FAST2SMS key), from app/:
//   PORT=18996 DATA_DIR=<fresh temp folder> AUTH_REQUIRED=true ADMIN_KEY=<random 24+ chars> node server/index.js
// then, with the same DATA_DIR and ADMIN_KEY in the environment:
//   BOLO_URL=http://127.0.0.1:18996 node qa/v13-grievance.mjs
// Uses phone numbers 90000132xx only.
import fs from 'node:fs';
import path from 'node:path';

const B = (process.env.BOLO_URL || 'http://127.0.0.1:18996').replace(/\/$/, '');
const KEY = process.env.ADMIN_KEY || '';
const DATA = process.env.DATA_DIR || '';
let ok = 0, bad = 0;
const c = (n, v, x) => { if (v) { ok++; console.log('PASS', n); } else { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x).slice(0, 600)); } };
const J = { 'Content-Type': 'application/json' };
const ADM = { 'X-Admin-Key': KEY, ...J };
const DAY = 86400000;

async function signIn(mobile) {
  const s = await fetch(`${B}/api/auth/otp/send`, { method: 'POST', headers: J, body: JSON.stringify({ mobile }) }).then((r) => r.json());
  const v = await fetch(`${B}/api/auth/otp/verify`, { method: 'POST', headers: J, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then((r) => r.json());
  if (!v.token) throw new Error(`sign-in failed for ${mobile}: ${JSON.stringify(s)} ${JSON.stringify(v)}`);
  return { Authorization: `Bearer ${v.token}`, ...J };
}
const req = (method, p, H, body) => fetch(B + p, { method, headers: H, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
  .then(async (r) => ({ status: r.status, headers: r.headers, json: await r.json().catch(() => ({})) }));
const get = (p, H = J) => req('GET', p, H);
const post = (p, H, body) => req('POST', p, H, body);
const file = (cat, text, H) => post('/api/grievances', H, { category: cat, text });
const ID_RE = /^BOLO-\d{8}-[A-Z2-9]{4}$/;

try {
  if (!KEY) throw new Error('set ADMIN_KEY to the key the server was started with');

  // ---------------------------------------------------------------- /api/legal (public)
  let r = await get('/api/legal');
  const L = r.json;
  c('legal: public 200 without sign-in', r.status === 200, r);
  c('legal: shape', typeof L.org === 'string' && L.org.length > 0 && (L.grievance === null || (typeof L.grievance.name === 'string' && typeof L.grievance.email === 'string'))
    && Number.isInteger(L.slaDays) && L.slaDays >= 1 && L.slaDays <= 90 && L.targetDays === Math.min(7, L.slaDays)
    && typeof L.noticeVersion === 'string' && L.noticeVersion && /^\d{4}-\d{2}-\d{2}$/.test(L.noticeUpdated) && Array.isArray(L.processors), L);
  c('legal: org from ORG_NAME (default BSoft Digital Private Limited)', L.org === (process.env.ORG_NAME?.trim() || 'BSoft Digital Private Limited'), L.org);
  const gEnv = process.env.GRIEVANCE_OFFICER_NAME?.trim() && process.env.GRIEVANCE_EMAIL?.trim();
  c('legal: grievance officer null unless name AND email are set', gEnv ? L.grievance?.email === process.env.GRIEVANCE_EMAIL.trim() : L.grievance === null, L.grievance);
  c('legal: no SMS key -> fast2sms not listed; processors are short strings', !L.processors.includes('fast2sms') && L.processors.every((p) => typeof p === 'string' && p.length <= 40), L.processors);
  c('legal: no secret or number leaks', !/key|secret|token|\d{10}/i.test(JSON.stringify(L)), L);
  c('legal: cacheable', /max-age=\d+/.test(r.headers.get('cache-control') || ''), r.headers.get('cache-control'));

  // ---------------------------------------------------------------- auth required
  r = await post('/api/grievances', J, { category: 'privacy', text: 'Please delete my data now.' });
  c('create: no sign-in -> 401', r.status === 401 && r.json.error === 'SIGN_IN', r);
  r = await get('/api/grievances');
  c('list: no sign-in -> 401', r.status === 401, r);

  const A = await signIn('9000013201'), V = await signIn('9000013202'), E = await signIn('9000013203');

  // ---------------------------------------------------------------- validation (own account, so the per-hour limiter of A is untouched)
  r = await file('nope', 'This is long enough text.', V); c('validate: unknown category -> 400 BAD_CATEGORY', r.status === 400 && r.json.error === 'BAD_CATEGORY', r);
  r = await post('/api/grievances', V, { text: 'This is long enough text.' }); c('validate: missing category -> 400 BAD_CATEGORY', r.status === 400 && r.json.error === 'BAD_CATEGORY', r);
  r = await file('privacy', 'too short', V); c('validate: 9 chars -> 400 TOO_SHORT', r.status === 400 && r.json.error === 'TOO_SHORT' && r.json.min === 10, r);
  r = await file('privacy', '   \n  short   \n ', V); c('validate: spaces do not count -> TOO_SHORT', r.status === 400 && r.json.error === 'TOO_SHORT', r);
  r = await file('privacy', 'x'.repeat(2001), V); c('validate: 2001 chars -> 400 TOO_LONG', r.status === 400 && r.json.error === 'TOO_LONG' && r.json.max === 2000, r);
  r = await post('/api/grievances', V, { category: 'privacy', text: 12345678901 }); c('validate: text not a string -> 400', r.status === 400 && r.json.error === 'BAD_TEXT', r);
  r = await post('/api/grievances', V, '[1,2]'); c('validate: array body -> 400', r.status === 400, r);
  r = await file('other', 'x'.repeat(2000), V); c('validate: exactly 2000 chars is accepted', r.status === 200 && r.json.ticket.text.length === 2000, r.status);
  r = await file('other', 'ten chars!', V); c('validate: exactly 10 chars is accepted', r.status === 200, r);

  // ---------------------------------------------------------------- create and list
  const t0 = Date.now();
  r = await file('data_correction', 'My name is spelled wrong.\nPlease fix it\u0007 thanks.', A);
  const T1 = r.json.ticket;
  c('create: 200 with ticket', r.status === 200 && T1 && ID_RE.test(T1.id), r);
  c('create: status open, dates, 90-day due, target 7', T1.status === 'open' && Math.abs(Date.parse(T1.createdAt) - t0) < 60000 && Math.abs(Date.parse(T1.dueAt) - Date.parse(T1.createdAt) - L.slaDays * DAY) < 1000 && r.json.targetDays === L.targetDays && T1.overdue === false && T1.reply === '', T1);
  c('create: id carries today (India date)', T1.id.slice(5, 13) === new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10).replace(/-/g, ''), T1.id);
  c('create: control characters cleaned, line breaks kept, no account field', T1.text === 'My name is spelled wrong.\nPlease fix it  thanks.' && !('m' in T1) && !('mobile' in T1) && !JSON.stringify(T1).includes('9000013201'), T1);
  await new Promise((res) => setTimeout(res, 15));
  r = await file('privacy', 'Who sees my lesson text?', A); const T2 = r.json.ticket;
  r = await get('/api/grievances', A);
  c('list: mine, newest first', r.status === 200 && r.json.tickets.length === 2 && r.json.tickets[0].id === T2.id && r.json.tickets[1].id === T1.id, r.json);
  c('list: no-store', /no-store/.test(r.headers.get('cache-control') || ''), r.headers.get('cache-control'));
  r = await get('/api/grievances', E);
  c('list: another account sees none of them', r.status === 200 && r.json.tickets.length === 0, r.json);

  // ---------------------------------------------------------------- limits: 5 open, 10 a day
  for (let i = 0; i < 3; i++) await file('other', `Open complaint number ${i + 3}`, A);
  r = await file('other', 'The sixth open complaint', A);
  c('limit: 6th open -> 429 OPEN_LIMIT', r.status === 429 && r.json.error === 'OPEN_LIMIT' && r.json.max === 5, r);

  // ---------------------------------------------------------------- admin
  r = await get('/api/admin/grievances', J); c('admin: no key -> 401', r.status === 401, r);
  r = await get('/api/admin/grievances', { 'X-Admin-Key': 'wrong-key-wrong-key-wrong' }); c('admin: wrong key -> 401', r.status === 401, r);
  r = await get('/api/admin/grievances?status=bogus', ADM); c('admin: bad filter -> 400', r.status === 400, r);
  r = await get('/api/admin/grievances', ADM);
  const mineRows = (r.json.rows || []).filter((x) => x.account === '90xxxx3201');
  c('admin: active list has A\'s 5 open, masked number, oldest due first', r.status === 200 && mineRows.length === 5 && r.json.rows.every((x) => x.status === 'open' || x.status === 'in_progress') && mineRows[0].id === T1.id && !JSON.stringify(r.json).includes('9000013201'), r.json);
  c('admin: counts and settings', r.json.counts?.open >= 5 && r.json.counts.overdue === 0 && r.json.counts.pastTarget === 0 && r.json.slaDays === L.slaDays && r.json.targetDays === 7, r.json.counts);
  r = await post('/api/admin/grievances/BOLO-20000101-XXXX', ADM, { status: 'resolved', reply: 'x' }); c('admin: unknown id -> 404', r.status === 404, r);
  r = await post(`/api/admin/grievances/${T1.id}`, ADM, { status: 'open' }); c('admin: status open -> 400', r.status === 400 && r.json.error === 'BAD_STATUS', r);
  r = await post(`/api/admin/grievances/${T1.id}`, ADM, { status: 'resolved' }); c('admin: resolve without reply -> 400 REPLY_REQUIRED', r.status === 400 && r.json.error === 'REPLY_REQUIRED', r);
  r = await post(`/api/admin/grievances/${T1.id}`, ADM, { status: 'resolved', reply: 'y'.repeat(2001) }); c('admin: reply too long -> 400', r.status === 400 && r.json.error === 'TOO_LONG', r);
  r = await post(`/api/admin/grievances/${T1.id}`, ADM, { status: 'in_progress' });
  c('admin: in_progress without reply', r.status === 200 && r.json.ticket.status === 'in_progress' && r.json.ticket.closedAt === null, r);
  r = await post(`/api/admin/grievances/${T1.id}`, ADM, { status: 'resolved', reply: 'Fixed: your name is now spelled right.' });
  c('admin: resolve with reply', r.status === 200 && r.json.ticket.status === 'resolved' && r.json.ticket.reply.startsWith('Fixed') && r.json.ticket.closedAt, r);
  r = await get('/api/grievances', A);
  const seen = r.json.tickets.find((x) => x.id === T1.id);
  c('user: sees the reply and the new status', seen?.status === 'resolved' && seen.reply === 'Fixed: your name is now spelled right.' && seen.repliedAt && seen.closedAt, seen);
  r = await post(`/api/admin/grievances/${T2.id}`, ADM, { status: 'rejected', reply: 'This is explained in the privacy notice.' });
  c('admin: reject with reason', r.status === 200 && r.json.ticket.status === 'rejected', r);
  r = await get('/api/admin/grievances?status=resolved', ADM);
  c('admin: filter resolved', r.status === 200 && r.json.rows.some((x) => x.id === T1.id) && r.json.rows.every((x) => x.status === 'resolved'), r.json.rows?.map((x) => x.status));
  r = await get('/api/admin/grievances?status=overdue', ADM);
  c('admin: filter overdue (none yet)', r.status === 200 && r.json.rows.length === 0, r.json);

  // two closed -> 3 open; 5 created today. Fill to 5 open (2 more, 7 today), close 3, then 3 more = 10 today, 11th refused.
  for (let i = 0; i < 2; i++) await file('other', `Another open complaint ${i}`, A);
  r = await get('/api/admin/grievances?status=open', ADM);
  for (const x of r.json.rows.filter((y) => y.account === '90xxxx3201').slice(0, 3)) await post(`/api/admin/grievances/${x.id}`, ADM, { status: 'resolved', reply: 'Done.' });
  let last;
  for (let i = 0; i < 3; i++) last = await file('other', `Complaint late in the day ${i}`, A);
  c('limit: 10th of the day accepted', last.status === 200, last);
  await post(`/api/admin/grievances/${last.json.ticket.id}`, ADM, { status: 'resolved', reply: 'Done.' });   // 4 open: the day limit, not the open limit, must refuse
  r = await file('other', 'The eleventh complaint today', A);
  c('limit: 11th of the day -> 429 DAY_LIMIT', r.status === 429 && r.json.error === 'DAY_LIMIT' && r.json.max === 10, r);

  // ---------------------------------------------------------------- export and erase
  const secret = 'My private complaint text 7731';
  r = await file('data_erasure', secret, E); const TE = r.json.ticket;
  await post(`/api/admin/grievances/${TE.id}`, ADM, { status: 'in_progress', reply: 'We are on it.' });
  r = await get('/api/account/export', E);
  c('export: includes grievances with reply', r.status === 200 && Array.isArray(r.json.grievances) && r.json.grievances[0]?.id === TE.id && r.json.grievances[0].text === secret && r.json.grievances[0].reply === 'We are on it.', r.json.grievances);
  r = await get('/api/account/export', await signIn('9000013204'));
  c('export: no grievances field when there are none', r.status === 200 && !('grievances' in r.json), Object.keys(r.json));
  const before = (await get('/api/admin/grievances?status=all', ADM)).json.counts.anonymised;
  r = await post('/api/account/delete', E, {});
  c('erase: account deleted', r.status === 200 && r.json.ok === true, r);
  r = await get('/api/admin/grievances?status=all', ADM);
  c('erase: ticket gone from the admin list, one more anonymised row', !r.json.rows.some((x) => x.id === TE.id) && r.json.counts.anonymised === before + 1, r.json.counts);
  if (DATA) {
    const f = path.join(DATA, 'grievances.json');
    const raw = fs.readFileSync(f, 'utf8'); const j = JSON.parse(raw);
    const row = j.audit.find((a) => a.id === TE.id);
    c('erase: audit row keeps id, category, dates, status only', row && row.category === 'data_erasure' && row.status === 'in_progress' && row.createdAt === TE.createdAt && row.dueAt === TE.dueAt && row.erasedAt
      && Object.keys(row).sort().join() === 'category,closedAt,createdAt,dueAt,erasedAt,id,status', row);
    c('erase: no number, no text, no reply on disk', !raw.includes('9000013203') && !raw.includes(secret) && !raw.includes('We are on it.'), 'leak');
    const bak = fs.existsSync(`${f}.bak`) ? fs.readFileSync(`${f}.bak`, 'utf8') : '';
    c('erase: none in the .bak copy either', !bak.includes('9000013203') && !bak.includes(secret), 'bak leak');
  } else console.log('SKIP disk checks (set DATA_DIR)');
  r = await post('/api/account/delete', A, {});
  r = await get('/api/admin/grievances?status=all', ADM);
  c('erase: second account, all 10 tickets anonymised', r.json.counts.anonymised === before + 11 && !r.json.rows.some((x) => x.account === '90xxxx3201'), r.json.counts);
} catch (e) {
  bad++; console.log('FAIL (crashed)', e.stack || e.message);
}
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
