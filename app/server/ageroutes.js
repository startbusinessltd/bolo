// FEAT-007 age gate: routes and the server guard (docs/features/FEAT-007-PLAN.md, section 3). The rules live in age.js.
//
//   POST /api/me/age            { year, month 1-12 }  -> { age: AgeInfo }, or under 13: { band: 'under13', erased: true } (the account is erased)
//   GET  /api/admin/age         admin key -> { gate, counts: { '18+', '13-17', unknown }, consent: { given, pending } }   counts only, never a list
//   POST /api/admin/age/reset   admin key, { mobile } -> { ok }   the answer and any consent go, the app asks again (audit log, number masked)
//
// With AGE_GATE off every one of them answers 404 NOT_FOUND (as if it did not exist), the guard does nothing and /api/me is unchanged.
// With it on:
//   - the guard refuses the guarded routes (GUARDED below) for an account that is 13-17 without a parent's consent (403 CONSENT_REQUIRED),
//     stored as under 13 while its erase has not finished (403 AGE_BLOCKED), or has no answer while AGE_REQUIRE_KNOWN=1 (403 AGE_REQUIRED);
//     everything else is allowed (sign-in, GET /api/me, the age and consent routes, export and delete, /api/log, /api/health, the events
//     opt-out, and GET requests that only read);
//   - GET and POST /api/me answer with an `age` field (AgeInfo), and their `adult` and `callReady` come from the band, not from the old tick;
//   - an `adult` value a client sends to POST /api/me is replaced by the server's answer (18+ -> true, under 18 -> false, no band -> ignored).
import { limit, requireAuth, verifyToken, national, userRecord } from './auth.js';
import { ageCounts, ageSettings, bandOf, gateOn, getAgeInfo, guardCode, resetAge, setAge } from './age.js';
import { deleteAccount } from './account.js';
import { adminGate, maskMobile } from './admin.js';
import { auditLog } from './modcore.js';
import { GENDERS, onAgeSet } from './community.js';
import { consentSmsToday, mountConsent } from './consent.js';
import { mountParent } from './parent.js';
import { eventStats } from './events.js';

let under13Erased = 0;                                                         // since the server started: an erased account leaves nothing else to count

/** Paths as Express routes them: case does not matter and one trailing slash is ignored. */
const norm = (p) => String(p || '').toLowerCase().replace(/\/+$/, '') || '/';
// Guarded on every method (the contract lists them without a method).
const GUARDED_ANY = [
  /^\/api\/chat(\/stream)?$/,
  /^\/api\/(stt|tts|assess|analyze|explain|generate)$/,
  /^\/api\/blocks(\/.*)?$/,
  /^\/api\/reports$/,
  /^\/api\/calls\/feedback$/,
  /^\/api\/rtc\/config$/,
  /^\/api\/course(\/.*)?$/,                 // FEAT-021 (added later; guarded from the start)
];
// Guarded only for the method named in the contract (a GET of the same path only reads, so it stays allowed).
const GUARDED_METHOD = [
  ['POST', /^\/api\/plan\/.+$/],
  ['POST', /^\/api\/progress\/.+$/],
  ['PUT', /^\/api\/me\/data$/],
  ['POST', /^\/api\/me$/],
];
/** Whether the age guard looks at this request at all. */
export function guarded(method, path) {
  const p = norm(path);
  if (GUARDED_ANY.some((re) => re.test(p))) return true;
  return GUARDED_METHOD.some(([m, re]) => m === method && re.test(p));
}

const userOf = (req) => { const h = req.headers.authorization || ''; return h.startsWith('Bearer ') ? verifyToken(h.slice(7)) : null; };

/** /api/me with the switch on: `age` is added, `adult` and `callReady` come from the band (D7). */
function withAge(mobile, me) {
  const age = getAgeInfo(mobile);
  const adult = age.band === '18+';
  const callReady = adult && !!me.username && me.needsUsername !== true && GENDERS.includes(me.gender) && me.banned !== true && !(me.suspendedUntil > 0);
  return { ...me, adult, callReady, age };
}

/** The guard, the /api/me additions and the `adult` override. Mounted after body parsing, before every other route. */
export function ageGuard(req, res, next) {
  if (!gateOn()) return next();
  const p = norm(req.path);
  const isMe = p === '/api/me' && (req.method === 'GET' || req.method === 'POST');
  if (!isMe && !guarded(req.method, req.path)) return next();
  const user = userOf(req);
  if (!user) return next();                                     // the route's own sign-in check answers
  const mobile = user.mobile;
  if (guarded(req.method, req.path)) {
    const why = guardCode(mobile);
    if (why) return res.status(403).json({ error: why, ...(why === 'AGE_BLOCKED' ? { minAge: ageSettings().minYears } : {}) });
  }
  if (isMe) {
    if (req.method === 'POST' && req.body && typeof req.body === 'object' && req.body.adult !== undefined) {
      const band = bandOf(mobile);
      if (band === '') delete req.body.adult;                   // no answer yet: the stored tick is left as it is
      else req.body.adult = band === '18+';                     // the band decides, never the client
    }
    const json = res.json.bind(res);
    res.json = (body) => json(res.statusCode < 400 && body && typeof body === 'object' && typeof body.uid === 'string' ? withAge(mobile, body) : body);
  }
  next();
}

/** Under 13: the account is erased through the normal delete path. On failure it stays stored as under 13 (AGE_BLOCKED) and the app sends again. */
async function eraseUnder13(res, mobile) {
  const d = await deleteAccount(mobile);
  if (d.ok) { under13Erased++; return res.json({ band: 'under13', erased: true, minAge: ageSettings().minYears }); }
  if (d.error === 'SIGN_IN') return res.status(401).json({ error: 'SIGN_IN' });
  return res.status(500).json({ error: 'SERVER' });
}

export function mountAge(app) {
  app.use(ageGuard);
  const on = (_req, _res, next) => (gateOn() ? next() : next('route'));      // off: falls through to the 404 at the end
  const auth = requireAuth(true);
  const noStore = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex'); next(); };

  app.post('/api/me/age', on, auth, limit('age', 5, 3600000), async (req, res) => {
    const mobile = req.user.mobile;
    if (bandOf(mobile) === 'under13') return eraseUnder13(res, mobile);       // a retry of an erase that failed: the body is not read
    let r;
    try { r = await setAge(mobile, req.body.year, req.body.month); } catch (e) {
      console.error('age: users.json was not written', e.message);
      return res.status(500).json({ error: 'SERVER' });
    }
    if (!r.ok) {
      if (r.error === 'BAD_DATE') return res.status(400).json({ error: 'BAD_DATE' });
      if (r.error === 'ALREADY_SET') return res.status(409).json({ error: 'ALREADY_SET' });
      return res.status(401).json({ error: 'SIGN_IN' });
    }
    if (r.band === 'under13') return eraseUnder13(res, mobile);
    await onAgeSet(mobile, r.band);                                            // FEAT-007 M3: a 13-17 answer frees the username, leaves the leaderboard and calls, forgets old events
    res.json({ age: getAgeInfo(mobile) });
  });

  app.get('/api/admin/age', on, noStore, adminGate, (_req, res) => res.json({ ...ageCounts(), under13Erased, consentSmsToday: consentSmsToday(), minorEventsDropped: eventStats().minor ?? 0 }));

  app.post('/api/admin/age/reset', on, noStore, adminGate, async (req, res) => {
    const mobile = national(req.body.mobile);
    if (!mobile) return res.status(400).json({ error: 'BAD_NUMBER' });
    if (!userRecord(mobile)) return res.status(404).json({ error: 'NO_USER' });
    try { await resetAge(mobile); } catch (e) { console.error('age reset: users.json was not written', e.message); return res.status(500).json({ error: 'SERVER' }); }
    // the audit line has the number masked only (no uid or username: they would outlive a later account deletion)
    await auditLog({ action: 'age_reset', note: `account ${maskMobile(mobile)}` }).catch((e) => console.error('age reset: audit log failed', e.message));
    res.json({ ok: true });
  });

  mountConsent(app);                                            // FEAT-007 M2 (server/consent.js); a 404 stub until then
  mountParent(app);                                             // DPDP: GET /parent, the parent's own page to withdraw consent (server/parent.js), gate on or off
}
