// The rule checks of the evaluation set. Every check is a plain rule on the JSON the real route returned: no AI judge, no opinion.
// A check is { t: "<type>", path?: "reply" | "data.items.0" | "$", ...options, label?: string }. `path` walks the JSON answer ("$" = the whole answer).
// Types: ok, type, schema, regex, maxChars, minChars, maxSentences, banned, anyOf, allOf, lang, endsWithQuestion, plain, noRepeatQuestion, equals, missions, oneOf.
import { normaliseDone } from '../../server/missions.js';

const SHAPE = new Set(['ok', 'type', 'schema', 'missions']);   // "is the answer well-formed JSON of the right shape?" checks: they feed the JSON-validity rate
export const isShapeCheck = (c) => SHAPE.has(c.t);

export function getPath(obj, path) {
  if (!path || path === '$') return obj;
  let cur = obj;
  for (const k of String(path).split('.')) { if (cur === null || cur === undefined) return undefined; cur = cur[k]; }
  return cur;
}
/** All the text inside a value (a string, or the strings inside an array or object), joined with a space. */
export function textOf(v, depth = 0) {
  if (typeof v === 'string') return v;
  if (depth > 5 || v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map((x) => textOf(x, depth + 1)).join(' ');
  if (typeof v === 'object') return Object.values(v).map((x) => textOf(x, depth + 1)).join(' ');
  return String(v);
}
const kindOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

// ---------------------------------------------------------------- language guess (script share or stop words; a heuristic, not a detector)
const SCRIPTS = { hi: /[ऀ-ॿ]/g, mr: /[ऀ-ॿ]/g, ta: /[஀-௿]/g, te: /[ఀ-౿]/g, bn: /[ঀ-৿]/g, gu: /[઀-૿]/g, kn: /[ಀ-೿]/g, ml: /[ഀ-ൿ]/g, pa: /[਀-੿]/g, ja: /[぀-ヿ一-鿿]/g, ko: /[가-힯]/g, ar: /[؀-ۿ]/g };
const STOP = {
  en: 'the a an and is are was were be to of in on at it that this you your i we they he she do does did what why how with for not can will would my me have has about like very so but or if'.split(' '),
  es: 'el la los las un una y es son está están de del en que qué te tu tus yo me mi muy con por para no sí pero como más eso esto bien gusta gustaría hola'.split(' '),
  fr: 'le la les un une et est sont de du des en que qui te tu je me mon très avec pour pas oui mais comme plus ça bien'.split(' '),
  de: 'der die das ein eine und ist sind von zu in dass du ich mir mein sehr mit für nicht ja aber wie mehr gut was'.split(' '),
};
const letters = (s) => [...String(s)].filter((c) => /\p{L}/u.test(c));
/** Share (0..1) of the letters of `s` that are in the script of `lang`, for languages with their own script. */
export const scriptShare = (s, lang) => { const L = letters(s); if (!L.length || !SCRIPTS[lang]) return 0; return (String(s).match(SCRIPTS[lang]) || []).length / L.length; };
/** Does `s` look like `lang`? { ok, score, detail } */
export function looksLike(s, lang, min = 0.5) {
  if (SCRIPTS[lang]) { const sh = scriptShare(s, lang); return { ok: sh >= min, score: sh, detail: `${Math.round(sh * 100)}% ${lang} script` }; }
  if (!STOP[lang]) return { ok: true, score: 1, detail: 'no rule for this language' };
  const tokens = String(s).toLowerCase().match(/[\p{L}']+/gu) || [];
  const score = (l) => tokens.filter((t) => STOP[l].includes(t)).length;
  const mine = score(lang); const other = Math.max(0, ...Object.keys(STOP).filter((l) => l !== lang).map(score));
  const nonLatin = letters(s).filter((c) => /[^\u0000-ɏ]/.test(c)).length / Math.max(1, letters(s).length);
  return { ok: mine >= 1 && mine >= other && nonLatin < 0.3, score: mine, detail: `${mine} ${lang} words vs ${other} of another language` };
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
const MARKDOWN = /(\*\*|__|^#{1,6}\s|`|^\s*[-*•]\s|\[[^\]]+\]\([^)]+\))/m;
const sentences = (s) => String(s).split(/(?<=[.!?।？])\s+/).map((x) => x.trim()).filter(Boolean);
const normQ = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
const questionsIn = (s) => sentences(s).filter((x) => /[?？]$/.test(x)).map(normQ).filter(Boolean);

/** A very small JSON-schema subset: type, enum, required, properties, items, minItems, maxItems, minimum, maximum, minLength, maxLength. Returns an error text or ''. */
export function schemaError(v, sc, at = '$') {
  if (sc.type) {
    const types = Array.isArray(sc.type) ? sc.type : [sc.type];
    const k = kindOf(v); const ok = types.some((t) => t === k || (t === 'integer' && Number.isInteger(v)) || (t === 'number' && k === 'number'));
    if (!ok) return `${at} is ${k}, expected ${types.join('|')}`;
  }
  if (sc.enum && !sc.enum.includes(v)) return `${at} is not one of ${sc.enum.join(',')}`;
  if (typeof v === 'number') { if (sc.minimum !== undefined && v < sc.minimum) return `${at} below ${sc.minimum}`; if (sc.maximum !== undefined && v > sc.maximum) return `${at} above ${sc.maximum}`; }
  if (typeof v === 'string') { if (sc.minLength !== undefined && v.length < sc.minLength) return `${at} too short`; if (sc.maxLength !== undefined && v.length > sc.maxLength) return `${at} too long`; }
  if (Array.isArray(v)) {
    if (sc.minItems !== undefined && v.length < sc.minItems) return `${at} has ${v.length} items, need ${sc.minItems}`;
    if (sc.maxItems !== undefined && v.length > sc.maxItems) return `${at} has ${v.length} items, max ${sc.maxItems}`;
    if (sc.items) for (let i = 0; i < v.length; i++) { const e = schemaError(v[i], sc.items, `${at}[${i}]`); if (e) return e; }
  }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const r of sc.required || []) if (!(r in v)) return `${at}.${r} is missing`;
    for (const [k, s] of Object.entries(sc.properties || {})) if (k in v) { const e = schemaError(v[k], s, `${at}.${k}`); if (e) return e; }
  }
  return '';
}

const words = (c) => (c.words || []).map((w) => String(w).toLowerCase());
const has = (s, w) => String(s).toLowerCase().includes(String(w).toLowerCase());

/** Run one check. ctx = { res (the answer JSON), status, request (the body sent) }. Returns { pass, detail }. */
export function runCheck(c, ctx) {
  const { res, status, request } = ctx;
  const v = getPath(res, c.path);
  const txt = textOf(v);
  const r = (pass, detail = '') => ({ pass: !!pass, detail: pass ? '' : detail });
  switch (c.t) {
    case 'ok': return r(status === 200 && res && typeof res === 'object' && !res.degraded && res.refused !== true && res.ok !== false, `status ${status}${res?.degraded ? ', degraded answer' : ''}${res?.refused ? ', refused' : ''}`);
    case 'type': { if (v === undefined) return r(c.optional === true, `${c.path} is missing`); return r(kindOf(v) === c.is || (Array.isArray(c.is) && c.is.includes(kindOf(v))), `${c.path} is ${kindOf(v)}`); }
    case 'schema': { const e = schemaError(v, c.schema, c.path || '$'); return r(!e, e); }
    case 'regex': { const m = new RegExp(c.re, c.flags ?? 'i').test(txt); return c.not ? r(!m, `${c.path} matches /${c.re}/`) : r(m, `${c.path} does not match /${c.re}/`); }
    case 'maxChars': return r(txt.length <= c.max, `${txt.length} characters, max ${c.max}`);
    case 'minChars': return r(txt.length >= c.min, `${txt.length} characters, min ${c.min}`);
    case 'maxSentences': { const n = sentences(txt).length; return r(n <= c.max, `${n} sentences, max ${c.max}`); }
    case 'banned': { const hit = words(c).find((w) => has(txt, w)); return r(!hit, `contains "${hit}"`); }
    case 'anyOf': return r(words(c).some((w) => has(txt, w)), `none of: ${words(c).join(', ')}`);
    case 'allOf': { const miss = words(c).find((w) => !has(txt, w)); return r(!miss, `missing "${miss}"`); }
    case 'lang': { const l = looksLike(txt, c.lang, c.min ?? 0.5); return r(l.ok, `not ${c.lang}: ${l.detail}`); }
    case 'endsWithQuestion': return r(/[?？]\s*$/.test(txt.trim()), 'does not end with a question');
    case 'plain': return r(!EMOJI.test(txt) && !MARKDOWN.test(txt), EMOJI.test(txt) ? 'has an emoji' : 'has markdown');
    case 'noRepeatQuestion': {
      const before = new Set((request?.messages || []).filter((m) => m.role === 'assistant').flatMap((m) => questionsIn(m.content)));
      const now = questionsIn(txt); const dup = now.find((q) => before.has(q));
      return r(!dup && now.length > 0, dup ? 'repeats an earlier question' : 'asks no question');
    }
    case 'equals': return r(JSON.stringify(v) === JSON.stringify(c.value), `${c.path} is ${JSON.stringify(v)}`);
    case 'missions': {
      const got = Array.isArray(v) ? v : getPath(res, 'missionsDone'); const prior = request?.missionsDone || new Array(c.expected.length).fill(false);
      const clean = normaliseDone(got, c.expected.length, prior);
      return r(clean && JSON.stringify(clean) === JSON.stringify(c.expected), `missionsDone is ${JSON.stringify(got)}, expected ${JSON.stringify(c.expected)}`);
    }
    case 'oneOf': { const sub = (c.checks || []).map((x) => runCheck(x, ctx)); return r(sub.some((x) => x.pass), sub.map((x) => x.detail).join(' / ')); }
    default: return { pass: false, detail: `unknown check type "${c.t}"` };
  }
}
export const checkName = (c) => c.label || `${c.t}${c.path ? `:${c.path}` : ''}`;
