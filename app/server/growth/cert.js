// FEAT-030: the level certificate. docs/features/FEAT-030-level-certificate.md
//
// The phone never says what level to print: /api/assess (server/index.js) hands every real result to noteAssessment(),
// and a certificate is made only from that stored result. Store: certs.json
//   results[mobile] = { level, rangeLow, rangeHigh, confidence, skills{5}, lang, at }     the newest real level check
//   certs[ID]       = { m: mobile, level, score, skills, lang, confidence, date, at, resultAt }
// Routes (switch CERTS=1, else 404):
//   POST /api/cert/issue        signed in, age ok      -> { cert }           409 NO_LEVEL when there is no stored level check
//   GET  /api/cert              signed in              -> { cert | null, name }
//   GET  /api/cert/check/:id    public                 -> { id, level, levelName, score, lang, date, newer }   404 NOT_FOUND
//   GET  /c/:id                 public HTML check page (no name, no number, noindex)
import crypto from 'node:crypto';
import { pageLang } from '../applang.js';
import { limit, requireAuth, userRecord } from '../auth.js';
import { jsonStore } from '../store.js';
import { ageOk, CODE_RE, escapeHtml, needSwitch, normCode, publicUrl, randomCode } from './common.js';

const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const LEVEL_NAME = { A1: 'Beginner', A2: 'Elementary', B1: 'Independent speaker', B2: 'Upper intermediate', C1: 'Advanced speaker', C2: 'Proficient speaker' };
const SKILLS = ['speaking', 'listening', 'grammar', 'vocabulary', 'pronunciation'];
const MIN_ANSWERS = 3;              // a level check with fewer learner answers is not certificate material
const CERTS_PER_ACCOUNT = 20;
const ID_LEN = 8;
const IST = 5.5 * 3600000;
const LANG_RE = /^[a-z]{2,3}$/;

const db = jsonStore('certs.json', { results: {}, certs: {} });
db.data.results ||= {}; db.data.certs ||= {};

const clamp = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null);

/**
 * The Bolo score, 10-160: each CEFR step is a band of 25 points (A1 10-34, A2 35-59, B1 60-84, B2 85-109, C1 110-134,
 * C2 135-160); the mean of the five skill scores places it inside the band. A "+" level never scores below the middle.
 */
export function boloScore(level, skills) {
  const i = CEFR.indexOf(String(level).slice(0, 2).toUpperCase());
  if (i < 0) return null;
  const vals = SKILLS.map((k) => clamp(skills?.[k]) ?? 0);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const width = i === CEFR.length - 1 ? 25 : 24;
  let off = Math.round((avg / 100) * width);
  if (String(level).includes('+')) off = Math.max(off, 12);
  return Math.min(160, 10 + 25 * i + off);
}

/**
 * Called by /api/assess with a result that passed its checks (level in A1-C2, skills present). Stores it as the account's
 * newest level check when the learner gave at least 3 answers. Never throws.
 */
export function noteAssessment(mobile, result, transcript, learnLang) {
  try {
    if (!mobile || !result || !CEFR.includes(result.level)) return;
    const answers = (Array.isArray(transcript) ? transcript : []).filter((t) => t.role === 'user' && String(t.content || '').trim().split(/\s+/).length >= 2).length;
    if (answers < MIN_ANSWERS) return;
    const skills = {};
    for (const k of SKILLS) skills[k] = clamp(result.skills?.[k]) ?? 0;
    const conf = clamp(result.confidence) ?? 40;
    const range = (v) => (typeof v === 'string' && /^[ABC][12]\+?$/.test(v.trim()) ? v.trim() : result.level);
    db.data.results[mobile] = { level: result.level, rangeLow: range(result.rangeLow), rangeHigh: range(result.rangeHigh), confidence: conf, skills, lang: LANG_RE.test(learnLang || '') ? learnLang : 'en', at: Date.now() };
    db.save();
  } catch (e) { console.error('cert: level check not kept', e.message); }
}

const dayOf = (t) => new Date(t + IST).toISOString().slice(0, 10);
const certsOf = (mobile) => Object.entries(db.data.certs).filter(([, c]) => c.m === mobile).sort((a, b) => b[1].at - a[1].at);
const publicCert = (id, c) => ({ id, level: c.level, levelName: LEVEL_NAME[c.level] || '', score: c.score, skills: { ...c.skills }, lang: c.lang, confidence: c.confidence, date: c.date, url: `${publicUrl()}/c/${id}` });

/** Issue (or return, when the newest level check already has one) the certificate. null when there is no stored level check. */
export function issueCert(mobile, now = Date.now(), rand = crypto.randomBytes) {
  const r = db.data.results[mobile];
  if (!r) return null;
  const mine = certsOf(mobile);
  if (mine[0] && mine[0][1].resultAt === r.at) return publicCert(mine[0][0], mine[0][1]);
  let id;
  do { id = randomCode(ID_LEN, rand); } while (db.data.certs[id]);
  db.data.certs[id] = { m: mobile, level: r.level, score: boloScore(r.level, r.skills), skills: { ...r.skills }, lang: r.lang, confidence: r.confidence, date: dayOf(now), at: now, resultAt: r.at };
  for (const [old] of mine.slice(CERTS_PER_ACCOUNT - 1)) delete db.data.certs[old];
  db.save();
  return publicCert(id, db.data.certs[id]);
}

/** The public facts of one certificate, or null. `newer` = the same learner has a newer certificate. */
export function checkCert(rawId) {
  const id = normCode(rawId);
  if (id.length !== ID_LEN || !CODE_RE.test(id) || !Object.hasOwn(db.data.certs, id)) return null;
  const c = db.data.certs[id];
  const newer = certsOf(c.m)[0]?.[0] !== id;
  const { skills, url, ...pub } = publicCert(id, c);
  return { ...pub, skills, newer };
}

// ---------------------------------------------------------------- account deletion / export
export async function eraseCerts(mobile) {
  delete db.data.results[mobile];
  for (const [id, c] of Object.entries(db.data.certs)) if (c.m === mobile) delete db.data.certs[id];
  db.scrubBak((v) => { if (v.results) delete v.results[mobile]; if (v.certs) for (const [id, c] of Object.entries(v.certs)) if (c?.m === mobile) delete v.certs[id]; });
  await db.flush();
}
export function exportCerts(mobile) {
  const r = db.data.results[mobile] || null;
  const certs = certsOf(mobile).map(([id, c]) => publicCert(id, c));
  return r || certs.length ? { levelCheck: r, certificates: certs } : null;
}

// ---------------------------------------------------------------- the public check page
const LANG_NAMES = { en: 'English', hi: 'Hindi', es: 'Spanish', fr: 'French', de: 'German', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', ar: 'Arabic', ta: 'Tamil', te: 'Telugu', bn: 'Bengali', mr: 'Marathi', kn: 'Kannada', gu: 'Gujarati', pa: 'Punjabi', ml: 'Malayalam', it: 'Italian', pt: 'Portuguese', ru: 'Russian' };
export const langLabel = (c) => LANG_NAMES[c] || c;
const PAGE_TEXT = {
  en: {
    title: 'Bolo certificate check', head: 'Bolo speaking level', score: 'Bolo score', issued: 'Issued', newer: 'This learner has a newer certificate.',
    note: 'This is a Bolo practice level from a short AI speaking check in the Bolo app. It is not an official exam result and not an official CEFR certificate.',
    missing: 'Certificate not found', missingNote: 'Check the ID, or the certificate was removed when its owner deleted their account.',
    level: (c) => c.levelName, lang: (c) => langLabel(c.lang),
  },
  hi: {
    title: 'Bolo सर्टिफ़िकेट की जाँच', head: 'Bolo स्पीकिंग लेवल', score: 'Bolo स्कोर', issued: 'जारी होने की तारीख़', newer: 'इस सीखने वाले के पास इससे नया सर्टिफ़िकेट है।',
    note: 'यह Bolo ऐप में हुई एक छोटी AI स्पीकिंग जाँच से मिला Bolo का प्रैक्टिस लेवल है। यह किसी परीक्षा का आधिकारिक नतीजा या आधिकारिक CEFR सर्टिफ़िकेट नहीं है।',
    missing: 'सर्टिफ़िकेट नहीं मिला', missingNote: 'ID जाँचिए। हो सकता है कि अकाउंट हटाए जाने के साथ यह सर्टिफ़िकेट भी हटा दिया गया हो।',
    level: (c) => LEVEL_NAME_HI[c.level] || c.level, lang: (c) => LANG_NAMES_HI[c.lang] || c.lang,
  },
};
const LEVEL_NAME_HI = { A1: 'शुरुआती', A2: 'बुनियादी', B1: 'अपने दम पर बोलने वाले', B2: 'मध्यम से ऊपर', C1: 'एडवांस वक्ता', C2: 'निपुण वक्ता' };
const LANG_NAMES_HI = { en: 'अंग्रेज़ी', hi: 'हिन्दी', es: 'स्पेनिश', fr: 'फ़्रेंच', de: 'जर्मन', ja: 'जापानी', ko: 'कोरियाई', zh: 'चीनी', ar: 'अरबी', ta: 'तमिल', te: 'तेलुगु', bn: 'बांग्ला', mr: 'मराठी', kn: 'कन्नड़', gu: 'गुजराती', pa: 'पंजाबी', ml: 'मलयालम', it: 'इतालवी', pt: 'पुर्तगाली', ru: 'रूसी' };
function page(c, lang = 'en') {
  const t = PAGE_TEXT[lang];
  const body = c ? `
  <p class="k">${t.head}</p>
  <div class="lv">${escapeHtml(c.level)}</div>
  <p class="nm">${escapeHtml(t.level(c))}</p>
  <p class="sc">${t.score} <b>${c.score}</b> / 160 · ${escapeHtml(t.lang(c))}</p>
  <p class="dt">${t.issued} ${escapeHtml(c.date)} · ID ${escapeHtml(c.id)}</p>
  ${c.newer ? `<p class="nw">${t.newer}</p>` : ''}
  <p class="note">${t.note}</p>`
    : `<p class="k">${t.missing}</p><p class="note">${t.missingNote}</p>`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${t.title}</title><style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b1430;color:#eef3ff;display:grid;place-items:center;min-height:100vh}
main{max-width:420px;margin:16px;padding:28px 22px;border-radius:24px;background:linear-gradient(160deg,#5b4bff,#8b74ff);text-align:center}
.k{letter-spacing:.12em;text-transform:uppercase;font-size:12px;font-weight:800;color:#ffd166;margin:0}.lv{font-size:72px;font-weight:900;line-height:1;margin:14px 0 4px}
.nm{font-size:20px;font-weight:800;margin:0}.sc{margin:14px 0 4px}.dt{opacity:.8;font-size:14px;margin:0}.nw{background:#ffd16633;border-radius:12px;padding:8px;margin:14px 0 0}
.note{font-size:13px;opacity:.85;margin:18px 0 0;line-height:1.4}</style></head><body><main>${body}</main></body></html>`;
}

// ---------------------------------------------------------------- routes
export function mountCerts(app) {
  const on = needSwitch('CERTS');
  const auth = requireAuth(true);
  app.post('/api/cert/issue', on, auth, ageOk, limit('certissue', 10, 3600000), async (req, res) => {
    const cert = issueCert(req.user.mobile);
    if (!cert) return res.status(409).json({ error: 'NO_LEVEL' });
    try { await db.flush(); } catch { return res.status(503).json({ error: 'SERVER' }); }
    res.json({ cert });
  });
  app.get('/api/cert', on, auth, limit('certget', 60), (req, res) => {
    const mine = certsOf(req.user.mobile)[0];
    const r = db.data.results[req.user.mobile];
    res.json({ cert: mine ? publicCert(mine[0], mine[1]) : null, name: String(userRecord(req.user.mobile)?.name || '').slice(0, 40), canIssue: !!r && (!mine || mine[1].resultAt !== r.at) });
  });
  app.get('/api/cert/check/:id', on, limit('certcheck', 60), (req, res) => {
    const c = checkCert(req.params.id);
    if (!c) return res.status(404).json({ error: 'NOT_FOUND' });
    res.json(c);
  });
  app.get('/c/:id', on, limit('certpage', 60), (req, res) => {
    const c = checkCert(req.params.id);
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Vary', 'Accept-Language');
    res.status(c ? 200 : 404).type('html').send(page(c, pageLang(req)));
  });
}
