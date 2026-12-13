// The language of text the SERVER writes for the learner's screen: the app language `uiLang` ('en' | 'hi'). It is not the
// tutor's conversation language (learnLang) and not the language explanations are written in (explainLang).
// Order: the request's uiLang, else the saved uiLang, else 'hi' when the explain language (request, then saved) is Hindi, else 'en'.
// userdata.js hands in the reader of the saved document, so this file imports nothing (no cycles, no data files).
let readDoc = async () => null;
export const setDocReader = (fn) => { readDoc = fn; };

export const uiValue = (v) => (v === 'en' || v === 'hi' ? v : null);
const code = (v) => (typeof v === 'string' && /^[a-z]{2,3}$/.test(v) ? v : '');

/** { ui: 'en' | 'hi', explain: language code or '' } for one account. `req` = whatever the client sent (may be anything). Never throws. */
export async function learnerLangs(mobile, req) {
  const r = req && typeof req === 'object' ? req : {};
  let doc = null;
  if (mobile && !(uiValue(r.uiLang) && code(r.explainLang))) { try { doc = await readDoc(mobile); } catch { /* database away: the request decides */ } }
  const explain = code(r.explainLang) || code(doc?.explainLang);
  return { ui: uiValue(r.uiLang) || uiValue(doc?.uiLang) || (explain === 'hi' ? 'hi' : 'en'), explain };
}

/** Server-rendered pages (opened in a browser, no account): ?lang=en|hi, else an Accept-Language that starts with Hindi, else 'en'. */
export const pageLang = (req) => uiValue(req.query?.lang) || (/^\s*hi\b/i.test(String(req.headers?.['accept-language'] || '')) ? 'hi' : 'en');
