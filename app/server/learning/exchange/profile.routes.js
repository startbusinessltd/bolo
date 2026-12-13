// Exchange profile, availability, reciprocal matches, topic cards (contract 8.6). Mounted only when EXCHANGE_ON, MySQL and the 18+ gate are on.
// Every route reads the account from the token only; a mobile number in a body or URL is ignored and no mobile number is ever sent out.
import { blockedEitherWay, exchangeGate, isOnline, peekProfile, publicOf } from '../../community.js';
import { now } from '../clock.js';
import { learnerLangs } from '../../applang.js';
import { CALL_PREFS, GOALS, HINTS_PREFS, LANGS, bad, eligibility, iso } from './core.js';
import { LEVELS, rank } from './matching.js';
import { SESSION_MINUTES, buildPlan } from './plan.js';
import { bandOfLevel, cardFor, cards, topicCodes, topicOf } from './library.js';
import * as repo from './repo.js';

const MAX_SLOTS = 21;
const MAX_PAUSE_MS = 90 * 86400000;
const EDITABLE = ['enabled', 'nativeLang', 'targetLang', 'selfLevel', 'goal', 'callPref', 'sessionMin', 'topics', 'hintsPref', 'pausedUntil', 'availability'];

const EMPTY = { enabled: false, nativeLang: '', targetLang: '', selfLevel: null, goal: 'daily', callPref: 'voice', sessionMin: 25, topics: [], hintsPref: 'private', pausedUntil: null };

/** Merge the request into the stored profile and check every field. Returns { error } or { profile, availability }. */
export function parseProfile(body, current) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'BAD_REQUEST' };
  const p = { ...EMPTY, ...(current || {}) };
  let availability;
  if (body.enabled !== undefined) { if (typeof body.enabled !== 'boolean') return { error: 'BAD_REQUEST' }; p.enabled = body.enabled; }
  for (const k of ['nativeLang', 'targetLang']) if (body[k] !== undefined) { if (typeof body[k] !== 'string' || !LANGS.has(body[k])) return { error: 'BAD_REQUEST' }; p[k] = body[k]; }
  if (body.selfLevel !== undefined) { if (body.selfLevel !== null && !LEVELS.includes(body.selfLevel)) return { error: 'BAD_REQUEST' }; p.selfLevel = body.selfLevel; }
  if (body.goal !== undefined) { if (!GOALS.includes(body.goal)) return { error: 'BAD_REQUEST' }; p.goal = body.goal; }
  if (body.callPref !== undefined) { if (!CALL_PREFS.includes(body.callPref)) return { error: 'BAD_REQUEST' }; p.callPref = body.callPref; }
  if (body.sessionMin !== undefined) { if (!SESSION_MINUTES.includes(body.sessionMin)) return { error: 'BAD_REQUEST' }; p.sessionMin = body.sessionMin; }
  if (body.hintsPref !== undefined) { if (!HINTS_PREFS.includes(body.hintsPref)) return { error: 'BAD_REQUEST' }; p.hintsPref = body.hintsPref; }
  if (body.topics !== undefined) {
    if (!Array.isArray(body.topics) || body.topics.length > 5 || body.topics.some((t) => typeof t !== 'string' || !topicCodes().includes(t)) || new Set(body.topics).size !== body.topics.length) return { error: 'BAD_REQUEST' };
    p.topics = body.topics;
  }
  if (body.pausedUntil !== undefined) {
    if (body.pausedUntil === null) p.pausedUntil = null;
    else {
      const t = typeof body.pausedUntil === 'number' ? body.pausedUntil : typeof body.pausedUntil === 'string' ? Date.parse(body.pausedUntil) : NaN;
      if (!Number.isFinite(t) || t < now() - 60000 || t > now() + MAX_PAUSE_MS) return { error: 'BAD_REQUEST' };
      p.pausedUntil = Math.round(t);
    }
  }
  if (body.availability !== undefined) {
    const a = body.availability;
    if (!Array.isArray(a) || a.length > MAX_SLOTS) return { error: 'BAD_REQUEST' };
    const seen = new Set();
    for (const s of a) {
      if (!s || typeof s !== 'object' || !Number.isInteger(s.dow) || s.dow < 0 || s.dow > 6 || !Number.isInteger(s.startMin) || !Number.isInteger(s.endMin)
        || s.startMin < 0 || s.startMin > 1410 || s.startMin % 30 !== 0 || s.endMin % 30 !== 0 || s.endMin <= s.startMin || s.endMin > 1440 || seen.has(`${s.dow}:${s.startMin}`)) return { error: 'BAD_REQUEST' };
      seen.add(`${s.dow}:${s.startMin}`);
    }
    availability = a.map((s) => ({ dow: s.dow, startMin: s.startMin, endMin: s.endMin }));
  }
  if (p.nativeLang && p.targetLang && p.nativeLang === p.targetLang) return { error: 'LANG_SAME', status: 422 };
  if (p.enabled && (!p.nativeLang || !p.targetLang)) return { error: 'LANGS_REQUIRED', status: 422 };
  return { profile: p, availability };
}

const shape = (p, aiLevel) => ({ enabled: p.enabled, nativeLang: p.nativeLang, targetLang: p.targetLang, selfLevel: p.selfLevel, aiLevel: aiLevel || null, goal: p.goal, callPref: p.callPref, sessionMin: p.sessionMin, topics: p.topics, hintsPref: p.hintsPref, pausedUntil: iso(p.pausedUntil) });

export function mount(router, d) {
  const { auth, adultsOnly, limit, track } = d;
  const guard = [auth, adultsOnly];

  async function profileBody(mobile) {
    const [p, availability, ai] = await Promise.all([repo.getProfile(mobile), repo.getAvailability(mobile), repo.aiLevelOf(mobile)]);
    return { profile: shape(p || EMPTY, ai), availability, eligible: eligibility(mobile) };
  }

  router.get('/exchange/profile', ...guard, limit('xprofget', 120), async (req, res) => { res.json(await profileBody(req.user.mobile)); });

  router.put('/exchange/profile', ...guard, limit('xprofput', 30), async (req, res) => {
    const mobile = req.user.mobile;
    const el = eligibility(mobile);
    if (!el.ok && el.why === 'NO_COMMUNITY_PROFILE') return bad(res, 'NO_COMMUNITY_PROFILE', 422);
    const cur = await repo.getProfile(mobile);
    const r = parseProfile(req.body, cur);
    if (r.error) return bad(res, r.error, r.status || 400);
    await repo.saveProfile(mobile, r.profile, r.availability);
    if (r.profile.enabled && !cur?.enabled) track('exchange_profile_on', {}, { mobile });
    res.json(await profileBody(mobile));
  });

  router.get('/exchange/matches', ...guard, limit('xmatches', 30), async (req, res) => {
    const mobile = req.user.mobile;
    const me = await repo.getProfile(mobile);
    if (!me || !me.enabled) return bad(res, 'PROFILE_OFF', 409);
    const el = eligibility(mobile);
    if (!el.ok) return res.status(403).json({ error: el.why });
    const lim = Math.max(1, Math.min(10, Number.parseInt(req.query.limit, 10) || 10));
    const raw = await repo.candidates(me.targetLang, me.nativeLang, mobile);
    // block either way, under-age, suspended, banned, calls off, no nickname: gone before scoring. Nobody learns why a person is missing.
    const ok = raw.filter((c) => c.mobile !== mobile && !exchangeGate(c.mobile) && !blockedEitherWay(mobile, c.mobile) && peekProfile(c.mobile));
    const avail = await repo.availabilityOf([mobile, ...ok.map((c) => c.mobile)]);
    const mine = { ...me, availability: avail.get(mobile) || [] };
    const list = ok.map((c) => ({ mobile: c.mobile, uid: publicOf(c.mobile).uid, pub: publicOf(c.mobile), profile: { ...c, availability: avail.get(c.mobile) || [] } }));
    const ranked = rank(mine, list, now(), lim);
    res.json({
      matches: ranked.map((x) => ({
        uid: x.uid, nickname: x.pub.username, avatar: x.pub.avatar, nativeLang: x.profile.nativeLang, targetLang: x.profile.targetLang,
        level: x.pub.showLevel ? x.profile.selfLevel || '' : '', topicsShared: x.topicsShared, overlap: x.overlap, reasons: x.reasons, onlineNow: isOnline(x.mobile),
      })),
      cursor: null,
    });
  });

  router.get('/exchange/topic-cards', ...guard, limit('xcards', 60), async (req, res) => {
    const topic = typeof req.query.topic === 'string' ? req.query.topic : '';
    const level = typeof req.query.level === 'string' ? req.query.level : '';
    if (level && !LEVELS.includes(level)) return bad(res);
    const min = Number.parseInt(req.query.min, 10) || 25;
    if (!topic) return res.json({ lang: cards().lang, topics: cards().topics.map((t) => ({ code: t.code, title: t.title })) });
    const card = topicOf(topic) ? cardFor(topic, level) : null;
    if (!card) return bad(res, 'NO_TOPIC', 404);
    // the meanings in the cards are Hindi: sent only to a learner who reads Hindi (else '', same shape)
    const l = await learnerLangs(req.user.mobile, req.query);
    const explain = l.explain || (await repo.getProfile(req.user.mobile))?.nativeLang;
    if (l.ui !== 'hi' && explain !== 'hi') card.vocab = card.vocab.map((v) => ({ text: v.text, meaning: '' }));
    res.json({ lang: cards().lang, level: level || null, band: bandOfLevel(level), ...card, roleSwap: buildPlan(SESSION_MINUTES.includes(min) ? min : 25).segments });
  });
}
