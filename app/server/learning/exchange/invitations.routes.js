// Invitations (contract 8.6, D-25): inviting counts as accepting; the invitee's accept makes it `ready`; the call starts only when both send xjoin
// inside 10 minutes (that is community.js). One open (pending or ready) invitation per pair is a DATABASE rule (unique key ux_open_pair).
// A blocked, hidden, paused, suspended, disabled or unknown person always answers the same generic 409 NOT_AVAILABLE.
import { blockedEitherWay, exchangeGate, mobileOfUid, peekProfile, publicOf, xRelease } from '../../community.js';
import { now } from '../clock.js';
import { bad, eligibility, iso, notAvailable } from './core.js';
import { reciprocal, score } from './matching.js';
import { topicCodes } from './library.js';
import * as repo from './repo.js';

export const LIMITS = Object.freeze({ perDay: 10, perWeekToOne: 3, pendingMs: 24 * 3600000, joinMs: 10 * 60000 });
const IST = 5.5 * 3600000;
const startOfIstDay = (t) => Math.floor((t + IST) / 86400000) * 86400000 - IST;

export function mount(router, d) {
  const { auth, adultsOnly, limit, track } = d;
  const guard = [auth, adultsOnly];
  const notFound = (res) => bad(res, 'NO_INVITATION', 404);

  router.post('/exchange/invitations', ...guard, limit('xinvite', 30), async (req, res) => {
    const mobile = req.user.mobile;
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (typeof b.toUid !== 'string' || !b.toUid || b.toUid.length > 40) return bad(res);
    if (b.mode !== undefined && b.mode !== 'now' && b.mode !== '24h') return bad(res);
    if (b.topicCode !== undefined && b.topicCode !== null && (typeof b.topicCode !== 'string' || !topicCodes().includes(b.topicCode))) return bad(res);
    const el = eligibility(mobile);
    if (!el.ok) return res.status(403).json({ error: el.why });
    const mine = await repo.getProfile(mobile);
    if (!mine || !mine.enabled) return bad(res, 'PROFILE_OFF', 409);
    const to = mobileOfUid(b.toUid);
    if (to === mobile) return bad(res);
    // everything about the other person that makes them unavailable gives the same answer
    if (!to || !peekProfile(to) || exchangeGate(to) || blockedEitherWay(mobile, to)) return notAvailable(res);
    const theirs = await repo.getProfile(to);
    if (!theirs || !theirs.enabled || (theirs.pausedUntil && theirs.pausedUntil > now())) return notAvailable(res);
    if (!reciprocal(mine, theirs)) return bad(res, 'NOT_RECIPROCAL', 422);
    const t = now();
    if ((await repo.countInvitations(mobile, startOfIstDay(t))) >= LIMITS.perDay || (await repo.countInvitations(mobile, t - 7 * 86400000, to)) >= LIMITS.perWeekToOne) return bad(res, 'RATE', 429);
    await repo.expireFor(mobile); await repo.expireFor(to);
    const avail = await repo.availabilityOf([mobile, to]);
    const why = score({ ...mine, availability: avail.get(mobile) || [] }, { ...theirs, availability: avail.get(to) || [] }, t);
    let id;
    try {
      id = await repo.createInvitation({ a: mobile, b: to, topicCode: b.topicCode || null, langPair: { aTeaches: mine.nativeLang, bTeaches: theirs.nativeLang }, reasons: why.reasons, expiresAt: t + LIMITS.pendingMs });
    } catch (e) {
      if (e?.code === 'ER_DUP_ENTRY') return bad(res, 'OPEN_EXISTS', 409);      // the unique key of the pair: two requests at once leave one row
      throw e;
    }
    track('exchange_invited', {}, { mobile });
    res.json({ invitation: { id, status: 'pending', expiresAt: iso(t + LIMITS.pendingMs) } });
  });

  router.get('/exchange/invitations', ...guard, limit('xinvlist', 60), async (req, res) => {
    const mobile = req.user.mobile;
    const box = req.query.box === 'out' ? 'out' : req.query.box === 'in' || req.query.box === undefined ? 'in' : null;
    if (!box) return bad(res);
    await repo.expireFor(mobile);
    const rows = await repo.listInvitations(mobile, box);
    const out = [];
    for (const r of rows) {
      const other = box === 'in' ? r.a : r.b;
      const pub = publicOf(other);
      if (!pub || blockedEitherWay(mobile, other)) continue;                      // a blocked or deleted person is not listed
      out.push({ id: r.id, otherUid: pub.uid, nickname: pub.username, status: r.status, topicCode: r.topicCode, reasons: r.reasons, expiresAt: iso(r.expiresAt), role: box === 'in' ? 'invitee' : 'inviter' });
    }
    res.json({ invitations: out });
  });

  router.post('/exchange/invitations/:id/accept', ...guard, limit('xinvact', 30), async (req, res) => {
    const mobile = req.user.mobile;
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return notFound(res);
    const el = eligibility(mobile);
    if (!el.ok) return res.status(403).json({ error: el.why });
    let inv = await repo.getInvitation(id);
    if (!inv || inv.b !== mobile) return notFound(res);                           // only the invitee accepts; anyone else sees "no such invitation"
    if (blockedEitherWay(mobile, inv.a)) { await repo.closeInvitation(id, 'cancelled'); xRelease(id); return notAvailable(res); }
    if (inv.status === 'pending' && inv.expiresAt < now()) { await repo.closeInvitation(id, 'expired', ['pending']); return bad(res, 'EXPIRED', 409); }
    if (inv.status === 'expired') return bad(res, 'EXPIRED', 409);
    if (inv.status !== 'pending') return bad(res, 'NOT_PENDING', 409);
    const expiresAt = now() + LIMITS.joinMs;
    if (!(await repo.acceptInvitation(id, expiresAt))) {                          // lost a race with a cancel, a decline or the clock
      inv = await repo.getInvitation(id);
      return bad(res, inv?.status === 'expired' ? 'EXPIRED' : 'NOT_PENDING', 409);
    }
    track('exchange_accepted', {}, { mobile });
    res.json({ invitation: { id, status: 'ready', expiresAt: iso(expiresAt) }, join: { wsFrame: 'xjoin', invitationId: id } });
  });

  const closer = (path, to, who) => router.post(`/exchange/invitations/:id/${path}`, ...guard, limit(`xinv${path}`, 30), async (req, res) => {
    const mobile = req.user.mobile;
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return notFound(res);
    const inv = await repo.getInvitation(id);
    if (!inv || (who === 'invitee' ? inv.b : inv.a) !== mobile) return notFound(res);
    const changed = await repo.closeInvitation(id, to);
    if (changed) xRelease(id);                                                    // a person already waiting in it is let go
    res.json({ ok: true });
  });
  closer('decline', 'declined', 'invitee');
  closer('cancel', 'cancelled', 'inviter');
}
