// Persisted-state cases against the real dev API, and requests that never get an answer.
//  V1  a v3 install (old-shaped zustand state, no v4 fields) is updated to v4
//  V2  broken / odd contents of localStorage 'bolo-v1'
//  V3  signed in but onboarding not finished; signed in, onboarded, no identity
//  H1  requests hang (no answer for 90 s): sign-in, identity save, plan, leaderboard
// usage: node qa/v5-flow-state.mjs [sections]
import { launchVoice, openPage, step, tap, sleep, store, report, until, pathOf, look, go, keypad, http, acct, signedState, textOf } from './v5-flow-lib.mjs';

const only = process.argv[2] || 'V1V2V3H1';
const V = await acct('V1', '9000042205', { name: 'Arjun Mehta' });          // no community identity on the server
const R = await acct('R1', '9000042201', { name: 'Kavya Reddy', identity: { username: 'FlowCalmOtter', gender: 'female', adult: true, avatar: 'a3', level: 'B1' } });
const dna = { level: 'A2', rangeLow: 'A2', rangeHigh: 'B1', confidence: 72, skills: { speaking: 55, listening: 60, grammar: 50, vocabulary: 58, pronunciation: 52 }, strength: 'Clear sentences', focus: 'Past tense', milestone: 'Hold a 5-minute chat', weeks: 8 };
const day = (d) => { const x = new Date(Date.now() - d * 86400000); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
const sess = (i) => ({ id: String(Date.now() - i * 86400000), date: Date.now() - i * 86400000, seconds: 420, companionId: 'kai', topic: 'Weekend plans', kind: 'chat', transcript: [{ role: 'assistant', content: 'Hi!' }, { role: 'user', content: 'I went to market yesterday.', correction: { wrong: 'went to market', right: 'went to the market', note: 'article' } }], scores: { fluency: 70, grammar: 61, pronunciation: 66 }, fixes: [{ wrong: 'went to market', right: 'went to the market', note: 'article' }], words: [{ word: 'market', meaning: 'bazaar' }], heat: [{ w: 'market', s: 1 }], summary: 'Good talk', wpm: 90, xp: 45 });
const v3 = (token, mobile) => ({ onboarded: true, guest: false, name: 'Arjun Mehta', phone: mobile, token, learnLang: 'en', explainLang: 'hi', goals: ['career'], intensity: 10, micGranted: true, dna, companionId: 'kai',
  slots: [{ id: 'morning', on: true, time: '08:00' }, { id: 'lunch', on: false, time: '13:00' }, { id: 'night', on: false, time: '21:30' }], dailyGoal: 10,
  settings: { correctionStyle: 'strict', speed: 0.9, subtitles: true, emotionAdaptive: true, haptics: false, smartReminders: true, theme: 'light' },
  plan: 'free', xp: 1200, streak: 6, lastActiveDay: day(0), minutesToday: 7, todayKey: day(0), sessions: [sess(0), sess(1), sess(2)],
  vocab: [{ id: 'v1', word: 'market', meaning: 'bazaar', example: 'I went to the market.', lang: 'en', box: 1, due: Date.now() - 1000, added: Date.now() - 86400000 }], memory: ['Works in a bank'], mastered: ['Greetings'], storyProgress: 1, pendingCelebration: null });
const ROUTES = ['/home', '/tutor', '/community', '/games', '/profile', '/plan', '/progress', '/voices', '/privacy', '/leaderboard', '/rewards', '/identity', '/vocab', '/timeline', '/galaxy', '/explore', '/story'];
const browser = await launchVoice();
const has = (k) => only.includes(k);
const sweep = async (p, label, routes = ROUTES) => {
  const bad = [];
  for (const r of routes) { await go(p, r, 1700); const l = await look(p); const t = l.text || ''; const ok = l.mains === 1 && t.length > 25 && !l.noStage; if (!ok) { bad.push(r); await step(p, `state-${label}${r.replace(/\//g, '-')}`); } console.log(`  ${label} ${r} -> ${l.path} mains=${l.mains} len=${t.length}${ok ? '' : '  <<<<< BROKEN'} :: ${t.slice(0, 70)}`); }
  return bad;
};
try {
  if (has('V1')) {
    console.log('\n===== V1. v3 install updated to v4 (real API) =====');
    console.log('server before:', JSON.stringify((await http(V.token, 'GET', '/api/progress')).json).slice(0, 90));
    const p = await openPage(browser, { mode: 'real', to: '/', raw: JSON.stringify({ state: v3(V.token, V.mobile), version: 0 }), wait: 4500 });
    await step(p, 'state-V1-1-first-launch-after-update');
    let st = await store(p); console.log('store:', JSON.stringify({ xp: st.xp, streak: st.streak, xpImported: st.xpImported, username: st.username, uid: !!st.uid, privacy: st.privacy, correctionMode: st.settings?.correctionMode, theme: st.settings?.theme, tutorVoice: st.tutorVoice, sessions: st.sessions?.length, vocab: st.vocab?.length, progress: st.progress && { xp: st.progress.xp, streak: st.progress.streak } }));
    console.log('server after:', JSON.stringify((await http(V.token, 'GET', '/api/progress')).json).slice(0, 90));
    console.log('html data-theme:', await p.evaluate(() => document.documentElement.getAttribute('data-theme')));
    const bad = await sweep(p, 'V1'); console.log('broken routes:', bad);
    await go(p, '/recap/' + (await store(p)).sessions[0].id, 2500); await step(p, 'state-V1-2-old-recap');
    await go(p, '/progress', 2500); await step(p, 'state-V1-3-progress');
    await go(p, '/community', 2000); await step(p, 'state-V1-4-call-tab');
    await go(p, '/profile', 2000); await step(p, 'state-V1-5-profile-light');
    report(p, 'V1'); await p.qa.ctx.close();
  }
  if (has('V2')) {
    console.log('\n===== V2. Odd contents of bolo-v1 =====');
    const base = v3(V.token, V.mobile);
    const cases = {
      'not-json': 'this is not json {',
      'empty-object': '{}',
      'json-null': 'null',
      'state-null': JSON.stringify({ state: null, version: 0 }),
      'newer-version': JSON.stringify({ state: base, version: 3 }),
      'nulls (hypothetical)': JSON.stringify({ state: { ...base, sessions: null, vocab: null, memory: null, goals: null, slots: null, settings: null, dna: null, mastered: null }, version: 0 }),
      'old minimal shapes (hypothetical)': JSON.stringify({ state: { onboarded: true, token: V.token, name: 'Arjun', xp: 300, streak: 2, companionId: 'gone', learnLang: 'xx', dna: { level: 'B1' }, sessions: [{ id: '1', date: Date.now(), seconds: 60, companionId: 'gone', xp: 10 }], vocab: [{ id: 'a', word: 'tea' }], settings: { theme: 'dark' } }, version: 0 }),
    };
    for (const [name, raw] of Object.entries(cases)) {
      const p = await openPage(browser, { mode: 'real', to: '/', raw, wait: 4000 });
      const l = await look(p); console.log(`\n-- ${name}: launch -> ${l.path} mains=${l.mains} noStage=${!!l.noStage} :: ${String(l.text).slice(0, 90)}`);
      const tagn = name.replace(/[^a-z]+/gi, '-');
      if (l.noStage || l.mains !== 1) await step(p, `state-V2-${tagn}-launch`);
      const st = await store(p); console.log('   store token', !!st.token, 'onboarded', st.onboarded, 'xp', st.xp);
      if (st.token && st.onboarded) { const bad = await sweep(p, name.slice(0, 8)); console.log('   broken routes:', bad); if (name.startsWith('old')) { await go(p, '/recap/1', 2000); await step(p, `state-V2-${tagn}-recap`); await go(p, '/live', 2000); await step(p, `state-V2-${tagn}-live`); } }
      console.log('   errors:', [...new Set(p.qa.errors)].filter((e) => !/404|401/.test(e)).slice(0, 6));
      await p.qa.ctx.close();
    }
  }
  if (has('V3')) {
    console.log('\n===== V3. Half-finished installs =====');
    // signed in, onboarding stopped at the rhythm step, app closed and opened again
    let p = await openPage(browser, { mode: 'real', to: '/', wait: 3500, state: { token: V.token, onboarded: false, guest: false, name: 'Arjun Mehta', phone: V.mobile, learnLang: 'hi', goals: ['career', 'travel'], dna, companionId: 'ada', micGranted: true } });
    await step(p, 'state-V3-1-reopen-mid-onboarding');
    await tap(p, /^Begin/); await sleep(1200); await step(p, 'state-V3-2-after-begin');
    for (const r of ['/home', '/tutor', '/live', '/community', '/games', '/quiz/grammar', '/profile', '/plan', '/voices', '/identity', '/rhythm']) { await go(p, r, 1400); const l = await look(p); console.log(`  not onboarded ${r} -> ${l.path} mains=${l.mains} :: ${l.text.slice(0, 60)}`); }
    await p.qa.ctx.close();
    // onboarded, username on the server but the phone has none yet (reinstall): every route by reload
    p = await openPage(browser, { mode: 'real', to: '/community/call', wait: 3500, state: signedState(R, { dna }) });
    console.log('deep link /community/call ->', pathOf(p), (await look(p)).text.slice(0, 80));
    for (const r of ['/recap/nope', '/quiz/nope', '/scenario/nope', '/companion/nope', '/game/nope', '/live?scenario=nope&mode=scenario', '/identity?from=community', '/login', '/welcome', '/language', '/account']) {
      await p.goto(`http://127.0.0.1:5199${r}`, { waitUntil: 'domcontentloaded' }); await sleep(2600); const l = await look(p);
      console.log(`  signed-in deep link ${r} -> ${l.path} mains=${l.mains} :: ${String(l.text).slice(0, 90)}`);
      if (l.mains !== 1 || String(l.text).length < 20) await step(p, `state-V3-deeplink${r.replace(/[/?=&]/g, '-')}`);
    }
    report(p, 'V3'); await p.qa.ctx.close();
  }
  if (has('W1')) {
    console.log('\n===== W1. v4 endpoints answer 200 {} (not the promised shape) =====');
    const p = await openPage(browser, { mode: 'weird', to: '/home', wait: 4000, state: signedState(R, { dna, username: 'FlowCalmOtter', gender: 'female', adult: true, xpImported: true }) });
    let l = await look(p); console.log('launch ->', l.path, 'mains', l.mains, 'noStage', !!l.noStage, String(l.text).slice(0, 80));
    await step(p, 'state-W1-1-launch');
    let st = await store(p); console.log('store: progress', JSON.stringify(st.progress), 'xp', st.xp, 'streak', st.streak, 'privacy', JSON.stringify(st.privacy), 'username', JSON.stringify(st.username), 'uid', st.uid);
    for (const r of ROUTES) {
      await p.goto('http://127.0.0.1:5199' + r, { waitUntil: 'domcontentloaded' }); await sleep(2600); l = await look(p);
      const ok = l.mains === 1 && String(l.text).length > 25; console.log('  weird ' + r + ' -> ' + l.path + ' mains=' + l.mains + (ok ? '' : '  <<<<< BROKEN') + ' :: ' + String(l.text).slice(0, 70));
      if (!ok) await step(p, 'state-W1' + r.replace(/\//g, '-'), { quiet: true });
    }
    console.log('errors:', [...new Set(p.qa.errors)].filter((e) => /pageerror/.test(e)).slice(0, 12));
    // the server is fine again, the app is opened again
    p.qa.mode = 'real'; p.qa.errors.length = 0;
    await p.goto('http://127.0.0.1:5199/', { waitUntil: 'domcontentloaded' }); await sleep(5000); l = await look(p);
    console.log('after the server is fine again: launch ->', l.path, 'mains', l.mains, String(l.text).slice(0, 80), '| errors', [...new Set(p.qa.errors)].filter((e) => /pageerror/.test(e)).slice(0, 3));
    await step(p, 'state-W1-9-after-recovery');
    await p.qa.ctx.close();
  }
  if (has('H1')) {
    console.log('\n===== H1. Requests that get no answer for 90 s =====');
    let p = await openPage(browser, { mode: 'hang', to: '/login', wait: 1500 });
    await keypad(p, '9000042248'); await tap(p, /Send code/);
    await sleep(20000);
    const l = await step(p, 'hang-H1-1-login-20s');
    const k = await tap(p, /^5$/); const del = await tap(p, /Delete last digit/); console.log('keypad usable while sending:', k, del, '| buttons disabled:', await p.evaluate(() => [...document.querySelectorAll('#stage [aria-label="Number pad"] button')].filter((b) => b.disabled).length));
    await p.goBack().catch(() => {}); await sleep(800); console.log('back while sending ->', pathOf(p));
    await p.qa.ctx.close();
    p = await openPage(browser, { mode: 'real', to: '/profile', wait: 3500, state: signedState(R, { dna }) });
    await tap(p, /^Community identity/); await sleep(2500);
    await tap(p, /^Continue/); await sleep(500); await tap(p, /^Continue/); await sleep(500);
    p.qa.mode = 'hang';
    await tap(p, /Save and finish/); await sleep(20000);
    await step(p, 'hang-H1-2-identity-saving-20s');
    console.log('Back tap ->', await tap(p, /^Back$/)); await sleep(700); console.log('  still:', (await look(p)).text.slice(-80), '| path', pathOf(p));
    for (const r of ['/plan', '/leaderboard', '/voices', '/rewards', '/games', '/privacy']) { await go(p, r, 20000); const x = await look(p); console.log(`  hang 20 s ${r}: skel=${x.skeletons} :: ${x.text.slice(0, 150)}`); await step(p, `hang-H1-3${r.replace(/\//g, '-')}-20s`, { quiet: true }); }
    await go(p, '/community', 3000); await tap(p, /Start matching/); await sleep(12000); await step(p, 'hang-H1-4-call-start-12s');
    report(p, 'H1'); await p.qa.ctx.close();
  }
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
