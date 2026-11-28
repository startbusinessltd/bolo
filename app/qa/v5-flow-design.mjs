// Design-rule sweep (360x740 and 412x880) and a few flow checks on the real dev API.
//  D1  every screen: text inputs, touch targets < 44 px, truncated / clipped text, sideways scroll, >1 primary button
//  D2  Android/browser Back during a tutor talk that already has learner turns
//  D3  a real double tap (120 ms apart) on Save and finish / Mark done / Sign out
//  D4  a learner with a long name
//  D5  the same person signs in again after sign-out (what comes back)
// usage: node qa/v5-flow-design.mjs [sections] [mobile for D5]
import { launchVoice, openPage, step, tap, sleep, store, report, until, pathOf, look, go, keypad, http, acct, signedState, audit, shot5, remember } from './v5-flow-lib.mjs';

const only = process.argv[2] || 'D1D2D3D4D5';
const R = await acct('R1', '9000042201', { name: 'Kavya Reddy', identity: { username: 'FlowCalmOtter', gender: 'female', adult: true, avatar: 'a3', level: 'B1' } });
const dna = { level: 'A2', rangeLow: 'A2', rangeHigh: 'B1', confidence: 72, skills: { speaking: 55, listening: 60, grammar: 50, vocabulary: 58, pronunciation: 52 }, strength: 'You answer in full sentences and keep going.', focus: 'Past tense verbs and articles.', milestone: 'Hold a 5-minute chat', weeks: 8 };
const sess = (i) => ({ id: String(1795000000000 - i * 86400000), date: Date.now() - i * 86400000, seconds: 420, companionId: 'kai', topic: 'Weekend plans with the family', kind: 'chat', transcript: [{ role: 'assistant', content: 'Hi! What did you do last weekend?' }, { role: 'user', content: 'I went to market yesterday with my mother and we buyed vegetables.', correction: { wrong: 'buyed', right: 'bought', note: 'irregular past' } }], scores: { fluency: 70, grammar: 61, pronunciation: 66 }, fixes: [{ wrong: 'buyed', right: 'bought', note: 'Buy is irregular: buy, bought.' }], words: [{ word: 'vegetables', meaning: 'sabzi', example: 'We bought vegetables.' }], heat: [{ w: 'vegetables', s: 1 }, { w: 'market', s: 2 }], summary: 'A clear story about your weekend.', wpm: 90, xp: 45 });
const full = (extra = {}) => signedState(R, { learnLang: 'en', goals: ['career'], dna, xpImported: true, sessions: [sess(0), sess(1)], vocab: [{ id: 'v1', word: 'vegetables', meaning: 'sabzi', example: 'We bought vegetables.', lang: 'en', box: 1, due: Date.now() - 1000, added: Date.now() - 86400000 }], memory: ['Lives in Hyderabad'], ...extra });
const ROUTES = ['/home', '/tutor', '/community', '/games', '/profile', '/plan', '/progress', '/voices', '/privacy', '/leaderboard', '/rewards', '/identity?from=profile', '/explore', '/vocab', '/timeline', '/galaxy', '/membership', '/story', '/call', '/quiz/grammar', '/quiz/rearrange', '/scenario/interview', '/companion/kai', '/game/wordchain', '/recap/1795000000000', '/live', '/companion', '/rhythm', '/account', '/goal', '/language', '/permission', '/assessment', '/dna'];
// text that is cut: an ellipsis, or a clipped box, on a leaf element
const cut = (p) => p.evaluate(() => {
  const out = []; const stage = document.getElementById('stage');
  for (const el of stage.querySelectorAll('main:not([aria-hidden=true]) *')) {
    if (el.children.length || !el.innerText?.trim()) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 1 && (cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && !el.closest('.overflow-x-auto')) out.push(`CUT "${el.innerText.trim().slice(0, 50)}" ${el.scrollWidth}>${el.clientWidth}${cs.textOverflow === 'ellipsis' ? ' (ellipsis)' : ''}`);
    if (parseFloat(cs.fontSize) < 12) out.push(`TINY ${cs.fontSize} "${el.innerText.trim().slice(0, 30)}"`);
  }
  return [...new Set(out)];
});
const scrollAll = async (p) => { const n = await p.evaluate(() => { const s = document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto'); return s ? Math.ceil(s.scrollHeight / s.clientHeight) : 1; }); return Math.min(n, 6); };
const browser = await launchVoice();
const has = (k) => only.includes(k);
try {
  if (has('D1')) {
    for (const [w, h] of [[360, 740], [412, 880]]) {
      console.log(`\n===== D1. Design sweep at ${w}x${h} =====`);
      const p = await openPage(browser, { width: w, height: h, mode: 'real', to: '/home', state: full(), wait: 3500, canned: ['/api/stt'] });
      for (const r of ROUTES) {
        await go(p, r, 2300);
        const a = await audit(p).catch(() => null); const l = await look(p); const c = await cut(p);
        const pages = await scrollAll(p);
        const o = {};
        if (a) for (const k of ['small', 'inputs', 'clipped', 'offscreen', 'underNav']) if (a[k]?.length) o[k] = [...new Set(a[k])].slice(0, 10);
        if (a?.hscroll?.some((x) => !/overflow-x-auto/.test(x))) o.hscroll = a.hscroll.filter((x) => !/overflow-x-auto/.test(x));
        if (l.primary.length > 1) o.primary = l.primary;
        if (c.length) o.cut = c.slice(0, 10);
        if (l.mains !== 1) o.mains = l.mains;
        console.log(`${r} -> ${l.path}${Object.keys(o).length ? '\n   ' + JSON.stringify(o) : '  ok'}`);
        await shot5(p, `design-${w}${r.replace(/[/?=]/g, '-')}`);
        if (pages > 1) { await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(350); await shot5(p, `design-${w}${r.replace(/[/?=]/g, '-')}-bottom`); const c2 = await cut(p); const extra = c2.filter((x) => !c.includes(x)); if (extra.length) console.log('   bottom:', JSON.stringify(extra.slice(0, 8))); }
      }
      report(p, `D1-${w}`); await p.qa.ctx.close();
    }
  }
  if (has('D2')) {
    console.log('\n===== D2. Back during a talk with learner turns =====');
    const p = await openPage(browser, { mode: 'real', to: '/home', state: full({ sessions: [] }), wait: 3500, canned: ['/api/stt'] });
    const before = (await http(R.token, 'GET', '/api/progress')).json;
    await tap(p, /^Tutor$/); await sleep(1200); await tap(p, /^Start talking$/); await sleep(1200); await tap(p, /^Start talking$/);
    await sleep(32000);
    const l = await step(p, 'design-D2-1-live-with-turns');
    const turns = await p.evaluate(() => document.body.innerText.includes('My name is Meera'));
    await p.goBack(); await sleep(1500);
    await step(p, 'design-D2-2-after-back');
    const st = await store(p); const after = (await http(R.token, 'GET', '/api/progress')).json;
    console.log(`talk ran ~32 s, learner turn on screen: ${turns}; after Back -> ${pathOf(p)}; sessions saved: ${st.sessions?.length}; server xp ${before.xp} -> ${after.xp}; server sessions ${before.stats?.sessions} -> ${after.stats?.sessions}`);
    // the in-app close (X) button of the talk screen
    await go(p, '/live', 1200); await tap(p, /^Start talking$/); await sleep(20000);
    const b = (await step(p, 'design-D2-3', { shot: false, quiet: true })).buttons; console.log('live buttons:', b.join(' · '));
    report(p, 'D2'); await p.qa.ctx.close();
  }
  if (has('D3')) {
    console.log('\n===== D3. Real double taps (120 ms apart) =====');
    const p = await openPage(browser, { mode: 'real', to: '/profile', state: full(), wait: 3500 }); await tap(p, /^Community identity/); await sleep(2500);
    const dbl = async (re) => { const a = await tap(p, re); await sleep(120); const b = await tap(p, re); return `${a} / ${b}`; };
    await tap(p, /^Continue/); await sleep(500); await tap(p, /^Continue/); await sleep(500);
    let n = p.qa.api.length; console.log('Save and finish x2:', await dbl(/Save and finish|Saving/)); await sleep(2500);
    console.log('   calls:', p.qa.api.slice(n).filter((c) => c.method === 'POST').map((c) => `${c.path} ${c.status}`).join(' | '), '->', pathOf(p));
    await go(p, '/plan', 3000); n = p.qa.api.length;
    const pt = await p.evaluate(() => { const b = [...document.querySelectorAll('#stage main:not([aria-hidden=true]) button')].find((x) => /Mark done/.test(x.innerText)); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    if (pt) { await p.touchscreen.tap(pt.x, pt.y); await sleep(150); await p.touchscreen.tap(pt.x, pt.y); await sleep(350); await p.touchscreen.tap(pt.x, pt.y); } console.log('Mark done: three finger taps on the same spot (150 / 350 ms apart) at', JSON.stringify(pt)); await sleep(2500);
    console.log('   calls:', p.qa.api.slice(n).filter((c) => c.method === 'POST').map((c) => `${c.path} ${c.status}`).join(' | '));
    await step(p, 'design-D3-1-plan-after-double-mark');
    await go(p, '/privacy', 2500); n = p.qa.api.length; console.log('privacy switch x2:', await dbl(/^Show my level$/)); await sleep(2500);
    console.log('   calls:', p.qa.api.slice(n).filter((c) => c.method === 'POST').map((c) => `${c.path} ${c.status}`).join(' | '), 'server', JSON.stringify((await http(R.token, 'GET', '/api/me')).json.privacy), 'local', JSON.stringify((await store(p)).privacy));
    if (!(await store(p)).privacy.showLevel) { await tap(p, /^Show my level$/); await sleep(1500); }
    await go(p, '/quiz/grammar', 2000); n = p.qa.api.length; console.log('quiz Start x2:', await dbl(/^Start$/)); await sleep(2500);
    console.log('   calls:', p.qa.api.slice(n).filter((c) => c.method === 'POST').map((c) => `${c.path} ${c.status}`).join(' | '), (await look(p)).text.slice(0, 60));
    await go(p, '/home', 1500); console.log('Talk to Kai x2:', await dbl(/^Talk to Kai$/)); await sleep(1500); console.log('   ->', pathOf(p), 'history', (await look(p)).hist);
    await p.goBack(); await sleep(1000); console.log('   one Back ->', pathOf(p));
    report(p, 'D3'); await p.qa.ctx.close();
  }
  if (has('D4')) {
    console.log('\n===== D4. Long real name at 360 =====');
    const p = await openPage(browser, { width: 360, height: 740, mode: 'real', to: '/home', state: full({ name: 'Venkatanarasimharaju Subrahmanyeswara' }), wait: 3500 });
    await step(p, 'design-D4-1-home-long-name'); console.log('  cut:', JSON.stringify(await cut(p)));
    await go(p, '/profile', 2000); await step(p, 'design-D4-2-profile-long-name'); console.log('  cut:', JSON.stringify(await cut(p)));
    await go(p, '/call', 2000); await step(p, 'design-D4-3-call-long-name'); console.log('  cut:', JSON.stringify(await cut(p)));
    await p.qa.ctx.close();
  }
  if (has('D5')) {
    const mobile = process.argv[3] || '9000042203';
    console.log(`\n===== D5. ${mobile} (finished onboarding earlier, has a username, one talk, level check) signs in again =====`);
    const p = await openPage(browser, { mode: 'real', to: '/login', wait: 1500 });
    await keypad(p, mobile); await tap(p, /Send code/);
    await until(async () => pathOf(p) !== '/login', 20000); await sleep(3500);
    await step(p, 'design-D5-1-returning-learner');
    const st = await store(p); if (st.token) remember(`ui-${mobile}`, { key: `ui-${mobile}`, mobile, name: st.name, token: st.token });
    console.log('store:', JSON.stringify({ onboarded: st.onboarded, name: st.name, username: st.username, gender: st.gender, adult: st.adult, interests: st.interests, xp: st.xp, progressXp: st.progress?.xp, sessions: st.sessions?.length, dna: st.dna, goals: st.goals, companionId: st.companionId, dailyGoal: st.dailyGoal, slots: st.slots?.map((s) => s.on), micGranted: st.micGranted, correctionMode: st.settings?.correctionMode }));
    console.log('server me:', JSON.stringify((await http(st.token, 'GET', '/api/me')).json).slice(0, 200));
    for (const r of ['/tutor', '/progress', '/community', '/timeline', '/profile']) { await go(p, r, 2500); await step(p, `design-D5-2${r.replace(/\//g, '-')}`); }
    report(p, 'D5'); await p.qa.ctx.close();
  }
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
