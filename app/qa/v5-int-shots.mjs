// Bolo v5 integration — a last look at the main screens at 360x740 on the merged tree.
// Screenshots go to qa/shots-v5/int-*.png; each screen is also checked by rule: one screen drawn, at most one
// primary (gradient) button, no text input, no touch target under 44 px, nothing clipped, off screen or scrolling sideways.
//   node qa/v5-int-shots.mjs [mobileA] [mobileB] [mobileNew]      (defaults 9000042440 / 41 / 42; QA_WEB / QA_API as usual)
// The tutor talk is answered by the test (no AI or speech key on this PC): /api/stt, /api/chat, /api/analyze, /api/tts.
import path from 'node:path';
import { Tally } from './v4-lib.mjs';
import { launchVoice, openPage, acct, signedState, sleep, tap, go, look, keypad, http, until, audit, textOf, buttons, pathOf, SHOTS5 } from './v5-flow-lib.mjs';

const [mA = '9000042440', mB = '9000042441', mNew = '9000042442'] = process.argv.slice(2);
const T = Tally('v5-int-shots');
const size = { width: 360, height: 740 };
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS5, `int-${name}.png`) });
// text that is cut on a leaf element (an ellipsis or a clipped box), outside the sideways chip rows
const cut = (p) => p.evaluate(() => {
  const out = []; const stage = document.getElementById('stage');
  for (const el of stage.querySelectorAll('main:not([aria-hidden=true]) *, [role=dialog] *')) {
    if (el.children.length || !el.innerText?.trim()) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 1 && (cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && !el.closest('.overflow-x-auto')) out.push(`CUT "${el.innerText.trim().slice(0, 50)}" ${el.scrollWidth}>${el.clientWidth}`);
    if (parseFloat(cs.fontSize) < 12) out.push(`TINY ${cs.fontSize} "${el.innerText.trim().slice(0, 30)}"`);
  }
  return [...new Set(out)];
});
/** Screenshot (top, and the end of the page when it scrolls) + the rule checks. `allow` = known, accepted exceptions (regexes on the finding). */
async function see(p, name, { must = null, allow = [], sheet = false } = {}) {
  await sleep(600);
  await shot(p, name);
  const l = await look(p); const a = await audit(p).catch(() => null); const c = await cut(p);
  const ok = (x) => !allow.some((re) => re.test(x));
  const bad = {};
  if (l.mains !== 1) bad.screens = l.mains;
  const primary = sheet ? await p.evaluate(() => [...document.querySelectorAll('#stage [role=dialog] button')].filter((b) => /grad-btn/.test(b.className)).map((b) => b.innerText.trim())) : l.primary;
  if (primary.length > 1) bad.primary = primary;
  if (a) {
    for (const k of ['small', 'inputs', 'clipped', 'offscreen', 'underNav']) { const v = [...new Set(a[k] || [])].filter(ok); if (v.length) bad[k] = v.slice(0, 8); }
    const hs = (a.hscroll || []).filter((x) => !/overflow-x-auto/.test(x)).filter(ok); if (hs.length) bad.hscroll = hs;
  }
  const cc = c.filter(ok); if (cc.length) bad.cut = cc.slice(0, 8);
  const t = sheet ? (l.dialogs || []).join(' ') : l.text;
  if (must && !must.test(t)) bad.wording = `expected ${must}`;
  T.ok(`${name}: one screen, ${primary.length} primary button${primary.length === 1 ? '' : 's'} (${primary.join(' | ') || 'none'}), nothing clipped or off screen${must ? ', wording there' : ''}`, Object.keys(bad).length === 0, `${JSON.stringify(bad)} "${String(t).slice(0, 200)}"`);
  // the end of a scrolling page
  const more = await p.evaluate(() => { const s = document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto'); return s ? s.scrollHeight - s.clientHeight > 40 : false; });
  if (more && !sheet) {
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(450);
    await shot(p, `${name}-end`);
    const c2 = (await cut(p)).filter(ok).filter((x) => !c.includes(x)); const a2 = await audit(p).catch(() => null);
    const b2 = {}; if (c2.length) b2.cut = c2.slice(0, 8);
    if (a2) for (const k of ['small', 'clipped', 'offscreen', 'underNav']) { const v = [...new Set(a2[k] || [])].filter(ok).filter((x) => !(a?.[k] || []).includes(x)); if (v.length) b2[k] = v.slice(0, 8); }
    T.ok(`${name} (scrolled to the end): nothing clipped or off screen`, Object.keys(b2).length === 0, JSON.stringify(b2));
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 0)); await sleep(200);
  }
  return l;
}
const item = (p) => p.evaluate(() => {
  const el = document.querySelector('#stage main:not([aria-hidden]) h2, #stage main:not([aria-hidden]) [aria-label="Letters to use"]'); if (!el) return null;
  let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))];
  while (f && !(f.memoizedProps && f.memoizedProps.item && f.memoizedProps.onDone)) f = f.return;
  return f ? JSON.parse(JSON.stringify(f.memoizedProps.item)) : null;
});
const clickIn = (p, sel, n) => p.evaluate((s, i) => { const b = [...document.querySelectorAll(`#stage main:not([aria-hidden]) ${s}`)][i]; if (b && !b.disabled) { b.click(); return true; } return false; }, sel, n);
const closeOverlay = async (p) => { if (await p.evaluate(() => [...document.querySelectorAll('#stage button')].some((b) => b.innerText.trim() === 'Continue' && !b.closest('main')))) { await tap(p, /^Continue$/); await sleep(600); } };

const browser = await launchVoice();
const dna = { level: 'A2', rangeLow: 'A2', rangeHigh: 'B1', confidence: 72, skills: { speaking: 55, listening: 60, grammar: 50, vocabulary: 58, pronunciation: 52 }, strength: 'You answer in full sentences.', focus: 'Past tense verbs.', milestone: 'Hold a 5-minute chat', weeks: 8 };
try {
  const A = await acct('intA', mA, { name: 'Meera Krishnan', identity: { username: 'IntCalmOtter', gender: 'female', adult: true, avatar: 'a3', interests: ['movies', 'travel'] } });
  const B = await acct('intB', mB, { name: 'Arjun Mehta', identity: { username: 'IntBraveKite', gender: 'male', adult: true, avatar: 'a2', interests: ['cricket'] } });
  const full = (u, extra = {}) => signedState(u, { learnLang: 'en', goals: ['career'], dna, xpImported: true, memory: ['Lives in Hyderabad'], ...extra });
  T.info(`accounts: ${A.mobile} IntCalmOtter (level check done: A2), ${B.mobile} IntBraveKite (no level check); sign-in screens use ${mNew}`);

  // ---------------------------------------------------------------- sign-in (signed out), then the code step
  {
    const p = await openPage(browser, { ...size, mode: 'real', to: '/login', wait: 2500 });
    await see(p, '01-sign-in', { must: /mobile|number/i });
    await keypad(p, mNew); await sleep(300); await shot(p, '01b-sign-in-number-entered');
    // on a dev server the code comes back with the answer and is filled in, so the code step is on screen only for a moment
    const sent = await tap(p, /send code/i); await sleep(450); await shot(p, '02-sign-in-code-step');
    T.info('code step (dev server fills the code in): ' + (await look(p)).text.slice(0, 140));
    await sleep(2500);
    if (sent) await see(p, '02b-after-sign-in-language', { must: /Your language/ });
    await p.qa.ctx.close();
  }
  // ---------------------------------------------------------------- the name step and the identity step of onboarding
  {
    const p = await openPage(browser, { ...size, mode: 'real', to: '/account', state: { ...full(B), onboarded: false, name: '' }, wait: 2500, canned: ['/api/stt'] });
    await see(p, '03-name-step', { must: /name/i });
    await p.qa.ctx.close();
    const q = await openPage(browser, { ...size, mode: 'real', to: '/identity', state: { ...full(B, { dna: null }), onboarded: false }, wait: 3000 });
    await see(q, '04-identity-step-1', { must: /username|name/i });
    await tap(q, /^Continue/); await sleep(900); await see(q, '04b-identity-step-2');
    await q.qa.ctx.close();
  }
  // ---------------------------------------------------------------- Home, Tutor, a live talk, its recap
  {
    const p = await openPage(browser, { ...size, mode: 'real', to: '/home', state: full(A, { sessions: [] }), wait: 3500, canned: ['/api/stt', '/api/chat', '/api/analyze', '/api/tts'] });
    await see(p, '05-home');
    await tap(p, /^Tutor$/); await sleep(1500); await see(p, '06-tutor');
    await tap(p, /^Start talking$/); await sleep(1500); await see(p, '07-live-ready');
    await tap(p, /^Start talking$/); await sleep(34000);
    await see(p, '08-live-talk', { must: /My name is Meera|Nice to meet you/ });
    T.info('live buttons: ' + (await buttons(p)).join(' · '));
    await tap(p, /^End call$|^End$|End talk|Finish/i); await sleep(900);
    if (pathOf(p).startsWith('/live')) { await tap(p, /^End call$|^End|Finish|Yes/i); await sleep(900); }
    await until(async () => pathOf(p).startsWith('/recap'), 8000); await sleep(4500);
    await see(p, '09-recap', { must: /XP|fluency|talk/i });
    await p.qa.ctx.close();
  }
  // ---------------------------------------------------------------- Call lobby: this server, an unmeasured learner, the old server, offline
  {
    const p = await openPage(browser, { ...size, mode: 'real', to: '/community', state: full(A), wait: 3500 });
    await see(p, '10-call-lobby', { must: /Start matching/ });
    T.ok('call lobby, level check done (A2): A2 is preselected, "Any level" is offered', await p.evaluate(() => document.querySelector('#stage [role=radio][aria-checked=true]')?.innerText.trim() === 'A2') && /Any level/.test((await buttons(p)).join('|')));
    await p.qa.ctx.close();
    const u = await openPage(browser, { ...size, mode: 'real', to: '/community', state: full(B, { dna: null }), wait: 3500 });
    await see(u, '10b-call-lobby-level-not-measured', { must: /not measured yet/ });
    T.ok('call lobby, no level check: no CEFR level is preselected (no "B1"), "Any level" is on', await u.evaluate(() => ![...document.querySelectorAll('#stage [role=radiogroup] [role=radio][aria-checked=true]')].some((x) => /^[ABC][12]$/.test(x.innerText.trim())) && [...document.querySelectorAll('#stage button[aria-pressed=true]')].some((x) => x.innerText.trim() === 'Any level')));
    await u.qa.ctx.close();
    const o = await openPage(browser, { ...size, mode: 'prod', to: '/community', state: full(A), wait: 4500 });
    const lo = await see(o, '11-call-lobby-old-server', { must: /not available yet.*Your internet is fine/ });
    T.ok('call lobby on the old server: no "Start matching", nothing blames the connection', !/Start matching/.test(lo.buttons?.join('|') || (await buttons(o)).join('|')) && !/check your (connection|internet)|No connection|offline/i.test(lo.text), lo.text.slice(0, 200));
    await tap(o, /^Check again$/); await sleep(2500); await see(o, '11b-call-lobby-old-server-checked-again', { must: /Still not available/ });
    await o.qa.ctx.close();
    const f = await openPage(browser, { ...size, mode: 'real', to: '/community', state: full(A), wait: 3500 });
    await f.setOfflineMode(true); await sleep(900);
    const lf = await see(f, '12-call-lobby-phone-offline', { must: /Your phone is offline/ });
    T.ok('call lobby with the phone offline: "Start matching" is there but disabled', /Start matching \[disabled\]/.test((await buttons(f)).join('|')), lf.text.slice(0, 160));
    await f.setOfflineMode(false); await f.qa.ctx.close();
  }
  // ---------------------------------------------------------------- one real call (A + B) and its summary
  {
    for (const [x, y] of [[A, B], [B, A]]) { const me = (await http(y.token, 'GET', '/api/me')).json; await http(x.token, 'POST', '/api/blocks/remove', { uid: me.uid }); }
    const pa = await openPage(browser, { ...size, mode: 'real', to: '/community', state: full(A), wait: 3000 });
    const pb = await openPage(browser, { ...size, mode: 'real', to: '/community', state: full(B, { dna: null }), wait: 3000 });
    for (const q of [pa, pb]) { await tap(q, /^German$/); await tap(q, /^Anyone$/); await sleep(150); await tap(q, /^Start matching$/); await sleep(400); }
    await sleep(1200); await shot(pb, '13-call-searching');
    const m = await until(async () => /Partner found/.test(await textOf(pa)) && /Partner found/.test(await textOf(pb)), 60000);
    if (T.ok('call: the two test accounts are matched', !!m, (await textOf(pa)).slice(0, 120))) {
      const tb = await textOf(pb); const ta = await textOf(pa);
      await see(pb, '14-call-partner-found', { must: /Partner found/ });
      T.ok('partner found: the learner with a level check is shown with it (A2); the one without is shown with no level, never "B1"', /Level A2/.test(tb) && !/Level [ABC][12]/.test(ta), `B sees: ${tb.slice(0, 90)} | A sees: ${ta.slice(0, 90)}`);
      await tap(pa, /^Accept$/); await sleep(200); await tap(pb, /^Accept$/);
      await until(async () => /Live/.test(await textOf(pa)) && /Live/.test(await textOf(pb)), 20000); await sleep(4000);
      await see(pa, '15-call-live', { must: /Live/ });
      await tap(pa, /^End call$/);
      await until(async () => /Call ended/.test(await textOf(pa)) && /Call ended/.test(await textOf(pb)), 8000); await sleep(3000);
      await see(pa, '16-call-summary', { must: /You ended the call.*(Call saved|\+\d+ XP)/ });
      await see(pb, '16b-call-summary-other-side', { must: /They left the call/ });
      await tap(pa, /^Done$/); await tap(pb, /^Done$/); await sleep(800);
    }
    await pa.qa.ctx.close(); await pb.qa.ctx.close();
  }
  // ---------------------------------------------------------------- Games hub, one game and its result, leaderboard, rewards
  {
    const p = await openPage(browser, { ...size, mode: 'real', to: '/games', state: full(A), wait: 3500 });
    await see(p, '17-games-hub', { must: /Your games/ });
    await go(p, '/quiz/grammar', 1200); await see(p, '18-game-start');
    await tap(p, /^Easy/i); await sleep(200); await tap(p, /^Start$/); await until(async () => !!(await item(p)), 15000);
    await see(p, '19-game-round');
    for (let i = 0; i < 40; i++) { const it = await item(p); if (!it) break; await clickIn(p, '[aria-label="Answers"] button', i === 2 ? (it.answer + 1) % 4 : it.answer); await sleep(250); const mm = await tap(p, /^(Next|See results)$/); await sleep(300); if (mm === 'See results') break; }
    await until(async () => /XP earned|Saved on this phone|Score not saved|Nothing to save/.test(await textOf(p)), 9000); await sleep(2600); await closeOverlay(p); await sleep(500);
    await see(p, '20-game-result', { must: /XP earned/ });
    await go(p, '/leaderboard', 2500); await see(p, '21-leaderboard', { must: /Top learners/ });
    await go(p, '/rewards', 2500); await see(p, '22-rewards', { must: /Your rewards/ });
    await go(p, '/plan', 3000); await see(p, '23-plan', { must: /Your plan/ });
    await go(p, '/privacy', 2500); await see(p, '24-privacy', { must: /Level A2/ });
    await go(p, '/profile', 2500); await see(p, '25-profile', { must: /Version 1\.0\.4/ });
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300);
    await tap(p, /^Sign out$/); await sleep(900);
    await see(p, '26-sign-out-sheet', { must: /Sign out of this phone\?/, sheet: true });
    await tap(p, /^Stay$/); await sleep(500);
    await p.qa.ctx.close();
    // the same three data screens on the old server: honest, with no retry that cannot work
    const o = await openPage(browser, { ...size, mode: 'prod', to: '/games', state: full(A, { progress: null }), wait: 4000 });
    const g = await see(o, '27-games-hub-old-server', { must: /not available on this server yet\. Your internet is fine/ });
    T.ok('games hub on the old server: Leaderboard, Rewards and the multiplayer duel are not offered', !/Leaderboard|Rewards|Multiplayer/.test(g.text), g.text.slice(0, 200));
    await go(o, '/leaderboard', 3000); const lb = await see(o, '28-leaderboard-old-server', { must: /Not available yet.*Your internet is fine/ });
    T.ok('leaderboard on the old server: no "Try again", nothing blames the connection', !/Try again/.test((await buttons(o)).join('|')) && !/check your (connection|internet)/i.test(lb.text));
    await go(o, '/rewards', 3000); await see(o, '29-rewards-old-server', { must: /Not available yet.*Your internet is fine/ });
    await o.qa.ctx.close();
  }
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 700)); }
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
