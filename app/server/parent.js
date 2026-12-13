// Parent self-service (DPDP): a parent who gave consent for a 13-17 account can withdraw it on the web, without the child's phone
// and without writing to support. Withdrawing erases the child's account through the normal delete path (account.js deleteAccount).
//
//   GET  /parent                 a small page (no sign-in, noindex): number -> SMS code -> the linked accounts -> withdraw
//   POST /api/parent/send        { mobile } -> { ok, resendIn, devCode? }   always the same answer whether or not the number is linked
//        400 BAD_NUMBER, 429 TOO_MANY { retryIn }, 502/503 SMS_FAILED
//        limits: per number 30 s between codes, 3 per 15 min, 5 per day; per IP 20 per hour
//   POST /api/parent/verify      { mobile, code } -> { session, children: [{ id, number: '98xxxxxx10', since }] }
//        400 EXPIRED | WRONG_CODE, 429 TOO_MANY (5 wrong tries per code, 20 checks per IP per hour)
//   POST /api/parent/withdraw    { session, id } -> { ok: true, erased: true }
//        401 SESSION (expired or unknown, 15 minutes), 404 NOT_FOUND (no such child for this parent any more), 500 SERVER (retry)
//
// Nothing is written to disk here. The parent's number is only used to send the code and to compute the same keyed fingerprint
// consent.js stored ('parent:' + number); codes and sessions live in memory as keyed hashes / random ids and expire on their own.
// The child's number is never sent to the page: only a masked form and a random id that is valid inside one session.
import crypto from 'node:crypto';
import { deliverCode, fingerprint, limit, national, otpTestCode } from './auth.js';
import { childrenOfParent } from './age.js';
import { deleteAccount } from './account.js';
import { auditLog } from './modcore.js';
import { pageLang } from './applang.js';

const MIN = 60 * 1000;
const RESEND_S = 30;
const WINDOW_MS = 15 * MIN;
const DAY_MS = 24 * 60 * MIN;
const NUMBER_WINDOW_MAX = 3;
const NUMBER_DAY_MAX = 5;
const MAX_TRIES = 5;
const CODE_MS = 5 * MIN;
const SESSION_MS = 15 * MIN;

const codes = new Map();      // parent fingerprint -> { hash, exp, tries }
const sends = new Map();      // parent fingerprint -> [timestamps] (last day)
const sessions = new Map();   // session id -> { parentHash, exp, kids: Map(id -> child mobile) }
setInterval(() => {
  const now = Date.now();
  for (const [k, c] of codes) if (c.exp < now) codes.delete(k);
  for (const [k, s] of sessions) if (s.exp < now) sessions.delete(k);
  for (const [k, a] of sends) { const b = a.filter((t) => now - t < DAY_MS); if (b.length) sends.set(k, b); else sends.delete(k); }
}, 60000).unref();

const codeHash = (parentHash, code) => fingerprint(`parent-page:${parentHash}:${code}`);
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const tooMany = (res, ms) => res.status(429).json({ error: 'TOO_MANY', retryIn: Math.max(1, Math.ceil(ms / 1000)) });
const masked = (m) => `${m.slice(0, 2)}xxxxxx${m.slice(-2)}`;
const noStore = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex'); next(); };

/** The linked accounts of a session, as the page may see them (never the child's number). */
function listFor(s) {
  s.kids = new Map();
  return childrenOfParent(s.parentHash).map((c) => {
    const id = crypto.randomBytes(9).toString('base64url');
    s.kids.set(id, c.mobile);
    return { id, number: masked(c.mobile), since: c.at };
  });
}

export function mountParent(app) {
  app.get('/parent', limit('parentpage', 60, 3600000), (req, res) => {
    res.setHeader('Vary', 'Accept-Language');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
    res.send(PAGES[pageLang(req)]);
  });

  app.post('/api/parent/send', noStore, limit('parentsend', 20, 3600000), async (req, res) => {
    const parent = national(req.body?.mobile);
    if (!parent) return res.status(400).json({ error: 'BAD_NUMBER' });
    const parentHash = fingerprint(`parent:${parent}`);
    const now = Date.now();
    const list = (sends.get(parentHash) || []).filter((t) => now - t < DAY_MS);
    const last = list.at(-1) || 0;
    if (last && now - last < RESEND_S * 1000) return tooMany(res, RESEND_S * 1000 - (now - last));
    const recent = list.filter((t) => now - t < WINDOW_MS);
    if (recent.length >= NUMBER_WINDOW_MAX) return tooMany(res, WINDOW_MS - (now - recent[0]));
    if (list.length >= NUMBER_DAY_MAX) return tooMany(res, DAY_MS - (now - list[0]));
    sends.set(parentHash, [...list, now]);
    // A code is sent whether or not the number is linked to a child: the answer must not tell a stranger who is a parent here.
    const code = otpTestCode(parent) || String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    let sent;
    try { sent = await deliverCode(parent, code, 'consent'); } catch { sent = { ok: false, status: 502, error: 'SMS_FAILED' }; }
    if (!sent.ok) { sends.set(parentHash, list); return res.status(sent.status || 502).json({ error: sent.error || 'SMS_FAILED' }); }
    codes.set(parentHash, { hash: codeHash(parentHash, code), exp: now + CODE_MS, tries: 0 });
    res.json({ ok: true, resendIn: RESEND_S, ...(sent.devCode ? { devCode: sent.devCode } : {}) });
  });

  app.post('/api/parent/verify', noStore, limit('parentverify', 20, 3600000), (req, res) => {
    const parent = national(req.body?.mobile);
    if (!parent) return res.status(400).json({ error: 'BAD_NUMBER' });
    const parentHash = fingerprint(`parent:${parent}`);
    const c = codes.get(parentHash);
    if (!c || c.exp <= Date.now()) { codes.delete(parentHash); return res.status(400).json({ error: 'EXPIRED' }); }
    if (c.tries >= MAX_TRIES) return tooMany(res, RESEND_S * 1000);
    c.tries++;
    const code = String(typeof req.body?.code === 'string' || typeof req.body?.code === 'number' ? req.body.code : '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6 || !safeEq(c.hash, codeHash(parentHash, code))) return res.status(400).json({ error: 'WRONG_CODE' });
    codes.delete(parentHash);                                    // one use only
    const session = crypto.randomBytes(18).toString('base64url');
    const s = { parentHash, exp: Date.now() + SESSION_MS, kids: new Map() };
    sessions.set(session, s);
    res.json({ session, children: listFor(s) });
  });

  app.post('/api/parent/withdraw', noStore, limit('parentwithdraw', 20, 3600000), async (req, res) => {
    const s = sessions.get(String(req.body?.session || ''));
    if (!s || s.exp <= Date.now()) return res.status(401).json({ error: 'SESSION' });
    const child = s.kids.get(String(req.body?.id || ''));
    // still linked to this parent right now (the record could have changed since the list was shown)
    if (!child || !childrenOfParent(s.parentHash).some((c) => c.mobile === child)) return res.status(404).json({ error: 'NOT_FOUND' });
    const d = await deleteAccount(child);
    if (!d.ok && d.error !== 'SIGN_IN') return res.status(500).json({ error: 'SERVER' });
    s.kids.delete(String(req.body.id));
    await auditLog({ action: 'parent_withdrawal', note: `account ${masked(child)} erased at the parent's request` }).catch((e) => console.error('parent: audit log failed', e.message));
    res.json({ ok: true, erased: true });
  });
}

// ---------------------------------------------------------------- the page (one file, no outside resources)
// One page per language, so each page is in one language only; the link at the top opens the other one.
const PARENT_STYLE = `<style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,"Noto Sans Devanagari",sans-serif;background:#f4f6fb;color:#10162f;line-height:1.5}
main{max-width:440px;margin:0 auto;padding:24px 18px 48px}h1{font-size:24px;margin:8px 0 4px}h2{font-size:17px;margin:20px 0 6px}
p{margin:6px 0}.other{float:right;font-size:15px}.card{background:#fff;border-radius:18px;padding:18px;margin-top:16px;box-shadow:0 2px 10px rgb(16 22 47/.06)}
label{display:block;font-weight:700;margin-bottom:6px}input{width:100%;box-sizing:border-box;font-size:20px;padding:12px 14px;border:2px solid #cfd5e6;border-radius:14px;letter-spacing:.04em}
button{width:100%;min-height:48px;margin-top:12px;font-size:16px;font-weight:700;border:0;border-radius:14px;background:#3a4cff;color:#fff;cursor:pointer}
button.danger{background:#c62a47}button:disabled{opacity:.5;cursor:default}.msg{min-height:22px;margin-top:10px;color:#b45309;font-weight:600}
.kid{border:2px solid #e3e7f2;border-radius:14px;padding:12px 14px;margin-top:10px}.kid b{font-size:18px}.muted{color:#5b6385;font-size:14px}[hidden]{display:none}
</style>`;
const PARENT_SCRIPT = `<script>
(function(){
var $=function(i){return document.getElementById(i)};var session='';
var say=function(t){$('msg').textContent=t||''};
var T=__T__;var errors=T.errors;var fill=function(t,n){return t.replace('{n}',n)};
function post(path,body){return fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok){var e=new Error(j.error||'SERVER');e.code=j.error;e.retryIn=j.retryIn;throw e}return j})})}
function fail(e){var t=errors[e.code]||T.fail;if(e.code==='TOO_MANY'&&e.retryIn)t=fill(T.wait,e.retryIn);say(t)}
function digits(v){var d=String(v).replace(/\\D/g,'');return d.length>10?d.slice(-10):d}
$('send').onclick=function(){var b=this;b.disabled=true;say('');post('/api/parent/send',{mobile:digits($('m').value)}).then(function(j){$('s2').hidden=false;$('dev').textContent=j.devCode?(T.testCode+j.devCode):'';$('c').focus();say(T.sent)}).catch(fail).then(function(){setTimeout(function(){b.disabled=false},3000)})};
$('check').onclick=function(){var b=this;b.disabled=true;say('');post('/api/parent/verify',{mobile:digits($('m').value),code:$('c').value}).then(function(j){session=j.session;$('s1').hidden=true;$('s2').hidden=true;$('s3').hidden=false;show(j.children||[])}).catch(fail).then(function(){b.disabled=false})};
function show(list){var box=$('kids');box.textContent='';if(!list.length){var p=document.createElement('p');p.textContent=T.none;box.appendChild(p);return}
list.forEach(function(k){var d=document.createElement('div');d.className='kid';var n=document.createElement('b');n.textContent=T.account+k.number;var s=document.createElement('p');s.className='muted';s.textContent=T.since+(k.since?new Date(k.since).toLocaleDateString(T.locale):'');var w=document.createElement('button');w.className='danger';w.textContent=T.withdraw;
w.onclick=function(){if(!confirm(fill(T.confirm,k.number)))return;w.disabled=true;say('');post('/api/parent/withdraw',{session:session,id:k.id}).then(function(){d.textContent='';var ok=document.createElement('p');ok.textContent=fill(T.done,k.number);d.appendChild(ok)}).catch(function(e){w.disabled=false;fail(e)})};
d.appendChild(n);d.appendChild(s);d.appendChild(w);box.appendChild(d)})}
})();
</script>`;
const PARENT_TEXT = {
  en: {
    lang: 'en', title: 'Bolo for parents: withdraw consent', other: 'hi', otherName: 'हिन्दी', h1: 'Withdraw consent for your child',
    intro: "If you said yes to your child (13 to 17) using Bolo, you can take that back here. Your child's account and everything saved in it is then deleted for good.",
    mobile: 'Your mobile number', mobileNote: 'The number that got the consent code. We send a 6-digit code to it.', send: 'Send code', codeLabel: '6-digit code', check: 'Check code',
    listHead: 'Accounts you said yes for', help: 'Questions? Contact Bolo support at bolo.bsoft.ltd/support.',
    js: {
      errors: { BAD_NUMBER: 'Please enter a valid 10-digit mobile number.', TOO_MANY: 'Too many tries. Please wait a while, then try again.', SMS_FAILED: 'We could not send the SMS right now. Please try again later.', EXPIRED: 'That code has expired. Please ask for a new one.', WRONG_CODE: 'That code is not right. Please check it and try again.', SESSION: 'This page timed out. Please start again.', NOT_FOUND: 'That account is no longer linked to your number.', SERVER: 'Something went wrong on our side. Please try again.' },
      fail: 'Something went wrong. Please check your internet and try again.', wait: 'Too many tries. Please wait {n} seconds, then try again.', testCode: 'Test server code: ', sent: 'Code sent. It works for 5 minutes.',
      none: 'No Bolo account has a consent from this number. Nothing to do.', account: 'Account ', since: 'Consent given ', locale: 'en-IN', withdraw: 'Withdraw consent and delete this account',
      confirm: 'Delete account {n} and everything saved in it? This cannot be undone.', done: 'Done. Consent withdrawn and account {n} deleted.',
    },
  },
  hi: {
    lang: 'hi', title: 'माता-पिता के लिए Bolo: सहमति वापस लें', other: 'en', otherName: 'English', h1: 'अपने बच्चे के लिए दी गई सहमति वापस लें',
    intro: 'अगर आपने अपने बच्चे (13 से 17 साल) को Bolo इस्तेमाल करने की सहमति दी थी, तो आप उसे यहाँ वापस ले सकते हैं। इसके बाद बच्चे का अकाउंट और उसमें सेव सब कुछ हमेशा के लिए हटा दिया जाता है।',
    mobile: 'आपका मोबाइल नंबर', mobileNote: 'वही नंबर जिस पर सहमति का कोड आया था। हम उस पर 6 अंकों का कोड भेजेंगे।', send: 'कोड भेजें', codeLabel: '6 अंकों का कोड', check: 'कोड जाँचें',
    listHead: 'जिन अकाउंट के लिए आपने सहमति दी', help: 'कोई सवाल? Bolo सपोर्ट से संपर्क करें: bolo.bsoft.ltd/support।',
    js: {
      errors: { BAD_NUMBER: 'कृपया सही 10 अंकों का मोबाइल नंबर डालें।', TOO_MANY: 'बहुत बार कोशिश हो गई। थोड़ा रुककर फिर से कोशिश करें।', SMS_FAILED: 'अभी SMS नहीं भेज पाए। कृपया बाद में कोशिश करें।', EXPIRED: 'इस कोड का समय खत्म हो गया है। कृपया नया कोड मँगाएँ।', WRONG_CODE: 'यह कोड सही नहीं है। कृपया जाँचकर फिर से डालें।', SESSION: 'इस पेज का समय खत्म हो गया। कृपया फिर से शुरू करें।', NOT_FOUND: 'यह अकाउंट अब आपके नंबर से जुड़ा नहीं है।', SERVER: 'हमारी तरफ़ से कुछ गड़बड़ हुई। कृपया फिर से कोशिश करें।' },
      fail: 'कुछ गड़बड़ हुई। कृपया अपना इंटरनेट जाँचें और फिर से कोशिश करें।', wait: 'बहुत बार कोशिश हो गई। {n} सेकंड रुककर फिर से कोशिश करें।', testCode: 'टेस्ट सर्वर कोड: ', sent: 'कोड भेज दिया गया है। यह 5 मिनट तक चलेगा।',
      none: 'इस नंबर से किसी Bolo अकाउंट को सहमति नहीं दी गई है। कुछ करने की ज़रूरत नहीं।', account: 'अकाउंट ', since: 'सहमति दी गई: ', locale: 'hi-IN', withdraw: 'सहमति वापस लें और यह अकाउंट हटाएँ',
      confirm: 'अकाउंट {n} और उसमें सेव सब कुछ हटाएँ? इसे वापस नहीं लाया जा सकता।', done: 'हो गया। सहमति वापस ले ली गई और अकाउंट {n} हटा दिया गया।',
    },
  },
};
function parentPage(t) {
  return `<!doctype html><html lang="${t.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${t.title}</title>
${PARENT_STYLE}</head><body><main>
<a class="other" href="/parent?lang=${t.other}" lang="${t.other}">${t.otherName}</a>
<p style="font-weight:800;font-size:22px;margin:0">bolo<span style="color:#f59e0b">.</span></p>
<h1>${t.h1}</h1>
<p>${t.intro}</p>
<div class="card" id="s1">
  <label for="m">${t.mobile}</label>
  <input id="m" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="14" placeholder="98765 43210">
  <p class="muted">${t.mobileNote}</p>
  <button id="send">${t.send}</button>
</div>
<div class="card" id="s2" hidden>
  <label for="c">${t.codeLabel}</label>
  <input id="c" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6">
  <p class="muted" id="dev"></p>
  <button id="check">${t.check}</button>
</div>
<div class="card" id="s3" hidden>
  <h2>${t.listHead}</h2>
  <div id="kids"></div>
</div>
<p class="msg" id="msg" role="status" aria-live="polite"></p>
<p class="muted">${t.help}</p>
</main>
${PARENT_SCRIPT.replace('__T__', () => JSON.stringify(t.js))}</body></html>`;
}
const PAGES = { en: parentPage(PARENT_TEXT.en), hi: parentPage(PARENT_TEXT.hi) };
