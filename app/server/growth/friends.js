// FEAT-032: friends, shared streaks and the weekly joint quest. docs/features/FEAT-032-friends-shared-streaks.md
//
// Store friends.json:
//   invites[CODE] = { m: mobile, at, exp }                      a link/QR anyone may accept until it expires (7 days)
//   pairs['mA|mB'] = { a, b, since, streak, last, best, quests: ['YYYY-MM-DD' week starts] }   a < b
//   removed['mA|mB'] = { by: mobile, at }   a removed (or blocked) pair: only the one who removed it can bring it back
//                                           (by accepting the other's link); the other can never re-accept on their own.
// Shared streak: days in a row (India days) on which BOTH earned XP. Worked out from progress.js daily XP, moved on when
// either friend earns XP (onXpCredited) and when the list is read. Weekly quest (Monday-Sunday): both practised on 4 days
// and earned 300 XP together.
// Safety (FEAT-007, checked at accept AND on every read: a pair that breaks a rule later is removed):
//   - a 13-17 account (with consent) only with another 13-17 account with consent, or with its own consenting parent
//     (an 18+ account whose number's fingerprint is the consent record's parentMobileHash);
//   - an account the age guard blocks (no consent, under 13, unknown when required) has no friends at all;
//   - with the gate on, an account whose age is not answered yet has no friends at all (FRIENDS_AGE) - and friends
//     never run without the gate (common.js switchOn);
//   - a banned or suspended community account cannot add friends (UNAVAILABLE);
//   - a block in either direction removes the pair; nothing about a person is returned except a public name (adults with
//     a username only), an avatar id, their own streak and week XP.
// Routes (switch FRIENDS=1, else 404): see mountFriends.
import crypto from 'node:crypto';
import { pageLang } from '../applang.js';
import { fingerprint, limit, requireAuth, userRecord } from '../auth.js';
import { bandOf, gateOn, guardCode } from '../age.js';
import { avatarOf, peekProfile, profileOf } from '../community.js';
import { dailyXpOf, dayOf, onXpCredited, progressOf } from '../progress.js';
import { jsonStore } from '../store.js';
import { CODE_RE, escapeHtml, needSwitch, normCode, publicUrl, randomCode } from './common.js';

const DAY = 86400000;
const INVITE_DAYS = 7;
const INVITES_OPEN = 5;
const FRIENDS_MAX = 100;
const CODE_LEN = 10;
export const QUEST = { days: 4, xp: 300 };

const db = jsonStore('friends.json', { invites: {}, pairs: {}, removed: {} });
db.data.invites ||= {}; db.data.pairs ||= {}; db.data.removed ||= {};
const byMobile = new Map();                                  // mobile -> Set(pair keys)
const index = (k, p) => { for (const m of [p.a, p.b]) { if (!byMobile.has(m)) byMobile.set(m, new Set()); byMobile.get(m).add(k); } };
for (const [k, p] of Object.entries(db.data.pairs)) index(k, p);

const dayAdd = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekStart = (d) => dayAdd(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
const keyOf = (x, y) => (x < y ? `${x}|${y}` : `${y}|${x}`);
const other = (p, m) => (p.a === m ? p.b : p.a);

// ---------------------------------------------------------------- rules
const isTeen = (m) => gateOn() && bandOf(m) === '13-17';
const isParentOf = (adult, teen) => {
  if (bandOf(adult) !== '18+') return false;
  const h = userRecord(teen)?.consent?.parentMobileHash;
  return typeof h === 'string' && h === fingerprint(`parent:${adult}`);
};
/** null when x and y may be friends, else the error code. */
export function pairProblem(x, y) {
  if (x === y) return 'SELF';
  for (const m of [x, y]) { const why = guardCode(m); if (why) return m === x ? why : 'FRIENDS_AGE'; }
  if (!gateOn()) return null;
  for (const m of [x, y]) if (bandOf(m) === '') return 'FRIENDS_AGE';   // age not answered yet: nobody
  const tx = isTeen(x), ty = isTeen(y);
  if (tx && ty) return null;
  if (tx || ty) {
    const teen = tx ? x : y, adult = tx ? y : x;
    return isParentOf(adult, teen) ? null : 'FRIENDS_AGE';
  }
  return null;
}
/** A banned or (now) suspended community account. */
const barred = (m, now = Date.now()) => { const p = peekProfile(m); return !!(p && (p.banned === true || (p.suspendedUntil || 0) > now)); };
/** Who blocked whom (x when x blocked y). */
const blockerOf = (x, y) => (Array.isArray(peekProfile(x)?.blocked) && peekProfile(x).blocked.includes(peekProfile(y)?.uid) ? x : y);
const blockedEither = (x, y) => {
  const px = peekProfile(x), py = peekProfile(y);
  return !!(px && py && ((Array.isArray(px.blocked) && px.blocked.includes(py.uid)) || (Array.isArray(py.blocked) && py.blocked.includes(px.uid))));
};
/** What a friend may see of this account: an adult's username (never a minor's, never one under review), and an avatar id. */
function publicOf(m) {
  const p = peekProfile(m);
  const name = p && p.username && !p.usernameReview && !isTeen(m) ? p.username : '';
  return { name, avatar: p ? avatarOf(p) : '' };
}

// ---------------------------------------------------------------- shared streak and quest
/** Moves the pair's shared streak on to `today`. true when it changed. */
export function settlePair(p, today = dayOf()) {
  const xa = dailyXpOf(p.a), xb = dailyXpOf(p.b);
  const sinceDay = dayOf(p.since);
  let d = p.last ? dayAdd(p.last, 1) : sinceDay;
  if (d < dayAdd(today, -19)) d = dayAdd(today, -19);        // progress keeps 20 days
  if (d < sinceDay) d = sinceDay;
  let changed = false;
  for (; d <= today; d = dayAdd(d, 1)) {
    if (!(xa[d] > 0 && xb[d] > 0)) continue;
    p.streak = p.last === dayAdd(d, -1) ? p.streak + 1 : 1;
    p.last = d; p.best = Math.max(p.best || 0, p.streak); changed = true;
  }
  const q = questOf(p, today, xa, xb);
  if (q.done && !p.quests.includes(q.week)) { p.quests = [...p.quests, q.week].slice(-52); changed = true; }
  return changed;
}
function questOf(p, today, xa = dailyXpOf(p.a), xb = dailyXpOf(p.b)) {
  const week = weekStart(today);
  let days = 0, xp = 0;
  for (let d = week; d <= today; d = dayAdd(d, 1)) {
    if (d < dayOf(p.since)) continue;                        // only practice since they became friends counts
    if (xa[d] > 0 && xb[d] > 0) days++;
    xp += (xa[d] || 0) + (xb[d] || 0);
  }
  return { week, days: Math.min(days, QUEST.days), daysGoal: QUEST.days, xp: Math.min(xp, QUEST.xp), xpGoal: QUEST.xp, done: days >= QUEST.days && xp >= QUEST.xp, endsIn: 7 - Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${week}T00:00:00Z`)) / DAY) };
}
const weekXp = (m, today) => { const x = dailyXpOf(m); let s = 0; for (let d = weekStart(today); d <= today; d = dayAdd(d, 1)) s += x[d] || 0; return s; };

onXpCredited((mobile, today) => {
  let changed = false;
  for (const k of byMobile.get(mobile) || []) { const p = db.data.pairs[k]; if (p && settlePair(p, today)) changed = true; }
  if (changed) db.save();
});

function dropPair(k) {
  const p = db.data.pairs[k];
  if (!p) return;
  delete db.data.pairs[k];
  for (const m of [p.a, p.b]) byMobile.get(m)?.delete(k);
}
/** Remove by one friend: the pair goes, the remover's open links are cancelled, and the other person cannot come back on their own. */
export function removePair(k, by, now = Date.now()) {
  if (!db.data.pairs[k]) return false;
  dropPair(k);
  db.data.removed[k] = { by, at: now };
  for (const [c, v] of Object.entries(db.data.invites)) if (v.m === by) delete db.data.invites[c];
  db.save();
  return true;
}
const pairsOf = (m) => [...(byMobile.get(m) || [])].map((k) => [k, db.data.pairs[k]]).filter(([, p]) => p);

/** The friends list of one account, after removing pairs that break a rule now. */
export function friendsOf(mobile, now = Date.now()) {
  const today = dayOf(now);
  let changed = false;
  const out = [];
  for (const [k, p] of pairsOf(mobile)) {
    const o = other(p, mobile);
    if (blockedEither(mobile, o)) { removePair(k, blockerOf(mobile, o)); changed = true; continue; }   // a block (Community too) = a removal the blocked one cannot undo
    if (!userRecord(o) || pairProblem(mobile, o)) { dropPair(k); changed = true; continue; }
    if (settlePair(p, today)) changed = true;
    const xa = dailyXpOf(mobile), xo = dailyXpOf(o);
    const alive = p.last === today || p.last === dayAdd(today, -1);
    out.push({ id: profileOf(o).uid, ...publicOf(o), streak: progressOf(o, now).streak, weekXp: weekXp(o, today), since: p.since,
      shared: { streak: alive ? p.streak : 0, best: p.best || 0, todayMe: (xa[today] || 0) > 0, todayThem: (xo[today] || 0) > 0 },
      quest: questOf(p, today), questsDone: p.quests.length });
  }
  if (changed) db.save();
  out.sort((x, y) => y.shared.streak - x.shared.streak || y.weekXp - x.weekXp);
  return out;
}

// ---------------------------------------------------------------- invites
export function makeInvite(mobile, now = Date.now(), rand = crypto.randomBytes) {
  const mine = Object.entries(db.data.invites).filter(([, v]) => v.m === mobile).sort((a, b) => b[1].at - a[1].at);
  for (const [c, v] of mine) if (v.exp <= now) delete db.data.invites[c];
  const open = mine.filter(([, v]) => v.exp > now);
  // the newest open invite with more than a day left is reused, so tapping Invite twice gives the same link
  if (open[0] && open[0][1].exp - now > DAY) return { code: open[0][0], exp: open[0][1].exp };
  for (const [c] of open.slice(INVITES_OPEN - 1)) delete db.data.invites[c];
  let code;
  do { code = randomCode(CODE_LEN, rand); } while (db.data.invites[code]);
  db.data.invites[code] = { m: mobile, at: now, exp: now + INVITE_DAYS * DAY };
  db.save();
  return { code, exp: db.data.invites[code].exp };
}
const inviteLink = (code) => `${publicUrl()}/f/${code}`;
function findInvite(raw, now = Date.now()) {
  const code = normCode(raw);
  if (code.length !== CODE_LEN || !CODE_RE.test(code) || !Object.hasOwn(db.data.invites, code)) return { error: 'NOT_FOUND' };
  const v = db.data.invites[code];
  if (v.exp <= now || !userRecord(v.m)) return { error: 'EXPIRED' };
  return { code, owner: v.m };
}

/** Accept: null on success (or already friends), else an error code. */
export function acceptInvite(mobile, raw, now = Date.now()) {
  const f = findInvite(raw, now);
  if (f.error) return { error: f.error };
  const o = f.owner;
  if (o === mobile) return { error: 'SELF' };
  if (blockedEither(mobile, o)) return { error: 'BLOCKED' };
  const why = pairProblem(mobile, o);
  if (why) return { error: why };
  if (barred(mobile, now) || barred(o, now)) return { error: 'UNAVAILABLE' };
  const k = keyOf(mobile, o);
  if (db.data.pairs[k]) return { ok: true, already: true, id: profileOf(o).uid };
  const gone = db.data.removed[k];
  if (gone && gone.by !== mobile) return { error: 'REMOVED' };   // removed by the other person: their old (or new) link does not bring it back
  delete db.data.removed[k];
  if (pairsOf(mobile).length >= FRIENDS_MAX || pairsOf(o).length >= FRIENDS_MAX) return { error: 'FRIENDS_FULL' };
  const [a, b] = mobile < o ? [mobile, o] : [o, mobile];
  db.data.pairs[k] = { a, b, since: now, streak: 0, last: '', best: 0, quests: [] };
  index(k, db.data.pairs[k]);
  settlePair(db.data.pairs[k], dayOf(now));
  db.save();
  return { ok: true, id: profileOf(o).uid };
}

// ---------------------------------------------------------------- account deletion / export
export async function eraseFriends(mobile) {
  for (const [k] of pairsOf(mobile)) dropPair(k);
  byMobile.delete(mobile);
  for (const [c, v] of Object.entries(db.data.invites)) if (v.m === mobile) delete db.data.invites[c];
  for (const k of Object.keys(db.data.removed)) if (k.split('|').includes(mobile)) delete db.data.removed[k];
  db.scrubBak((v) => {
    for (const k of Object.keys(v.removed || {})) if (k.split('|').includes(mobile)) delete v.removed[k];
    for (const [k, p] of Object.entries(v.pairs || {})) if (p?.a === mobile || p?.b === mobile) delete v.pairs[k];
    for (const [c, i] of Object.entries(v.invites || {})) if (i?.m === mobile) delete v.invites[c];
  });
  await db.flush();
}
export function exportFriends(mobile) {
  const list = pairsOf(mobile).map(([, p]) => ({ friend: peekProfile(other(p, mobile))?.uid || 'deleted', since: new Date(p.since).toISOString(), sharedStreak: p.streak, best: p.best || 0, questsDone: p.quests.length }));
  const invites = Object.entries(db.data.invites).filter(([, v]) => v.m === mobile).map(([code, v]) => ({ code, expires: new Date(v.exp).toISOString() }));
  return list.length || invites.length ? { friends: list, invites } : null;
}

// ---------------------------------------------------------------- the link page (opened without the app)
const LINK_TEXT = {
  en: { title: 'Practise with me on Bolo', okHead: 'A friend invited you to practise on Bolo', open: 'Open this link on your phone with the Bolo app installed, then tap <b>Accept</b>.', get: 'No Bolo yet? Get it from Google Play, sign in, then open this link again.', oldHead: 'This invite has expired', old: 'Ask your friend to send a new link from Bolo.' },
  hi: { title: 'Bolo पर मेरे साथ प्रैक्टिस करें', okHead: 'आपके दोस्त ने आपको Bolo पर साथ प्रैक्टिस करने बुलाया है', open: 'जिस फ़ोन में Bolo ऐप है, उसमें यह लिंक खोलिए और <b>स्वीकार करें</b> दबाइए।', get: 'Bolo अभी नहीं है? Google Play से लीजिए, साइन इन कीजिए, फिर यह लिंक दोबारा खोलिए।', oldHead: 'यह न्योता अब काम नहीं करता', old: 'अपने दोस्त से कहिए कि Bolo से नया लिंक भेजें।' },
};
function linkPage(ok, lang = 'en') {
  const t = LINK_TEXT[lang];
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${t.title}</title>
<style>body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b1430;color:#eef3ff;display:grid;place-items:center;min-height:100vh}main{max-width:400px;margin:16px;padding:28px 22px;border-radius:24px;background:linear-gradient(160deg,#5b4bff,#8b74ff);text-align:center}h1{font-size:24px;margin:0 0 10px}p{line-height:1.45;margin:8px 0}</style></head>
<body><main>${ok ? `<h1>${escapeHtml(t.okHead)}</h1><p>${t.open}</p><p>${t.get}</p>` : `<h1>${t.oldHead}</h1><p>${t.old}</p>`}</main></body></html>`;
}

// ---------------------------------------------------------------- routes
export function mountFriends(app) {
  const on = needSwitch('FRIENDS');
  const auth = requireAuth(true);
  // an account the age guard blocks never gets this far
  // an age not answered yet (gate on) gets FRIENDS_AGE on every friends route: no invites, no previews, no list
  const guard = (req, res, next) => { const why = guardCode(req.user.mobile) || (gateOn() && bandOf(req.user.mobile) === '' ? 'FRIENDS_AGE' : null); return why ? res.status(403).json({ error: why }) : next(); };

  app.post('/api/friends/invite', on, auth, guard, limit('finvite', 20, DAY), (req, res) => {
    const { code, exp } = makeInvite(req.user.mobile);
    res.json({ code, url: inviteLink(code), expiresAt: exp });
  });
  app.get('/api/friends/invite/:code', on, auth, guard, limit('fpreview', 60, 3600000), (req, res) => {
    const f = findInvite(req.params.code);
    if (f.error) return res.status(f.error === 'EXPIRED' ? 410 : 404).json({ error: f.error });
    const me = req.user.mobile;
    const gone = db.data.removed[keyOf(me, f.owner)];
    const problem = f.owner === me ? 'SELF' : blockedEither(me, f.owner) ? 'BLOCKED' : pairProblem(me, f.owner) || (barred(me) || barred(f.owner) ? 'UNAVAILABLE' : gone && gone.by !== me ? 'REMOVED' : null);
    // a refused pair learns nothing about the other person
    res.json({ from: problem ? { name: '', avatar: '' } : publicOf(f.owner), already: !!db.data.pairs[keyOf(me, f.owner)], ...(problem ? { problem } : {}) });
  });
  app.post('/api/friends/accept', on, auth, guard, limit('faccept', 20, 3600000), async (req, res) => {
    const r = acceptInvite(req.user.mobile, req.body?.code);
    if (r.error) {
      const status = { NOT_FOUND: 404, EXPIRED: 410, SELF: 400, FRIENDS_FULL: 409 }[r.error] || 403;
      return res.status(status).json({ error: r.error });
    }
    try { await db.flush(); } catch { return res.status(503).json({ error: 'SERVER' }); }
    res.json({ ok: true, already: !!r.already, friends: friendsOf(req.user.mobile) });
  });
  app.get('/api/friends', on, auth, guard, limit('fget', 60), (req, res) => res.json({ friends: friendsOf(req.user.mobile), max: FRIENDS_MAX, quest: QUEST }));
  app.post('/api/friends/remove', on, auth, guard, limit('fremove', 30), async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const hit = pairsOf(req.user.mobile).find(([, p]) => peekProfile(other(p, req.user.mobile))?.uid === id);
    if (hit) { removePair(hit[0], req.user.mobile); try { await db.flush(); } catch { return res.status(503).json({ error: 'SERVER' }); } }
    res.json({ ok: true, friends: friendsOf(req.user.mobile) });
  });
  app.get('/f/:code', on, limit('fpage', 60), (req, res) => {
    const f = findInvite(req.params.code);
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Vary', 'Accept-Language');
    res.status(f.error ? 404 : 200).type('html').send(linkPage(!f.error, pageLang(req)));
  });
}
