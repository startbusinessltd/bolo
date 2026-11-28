// Offline, very slow (9 s) and 500-on-v4 walks against the dev API.
// usage: node qa/v5-flow-resilience.mjs [sections: O1 O2 O3 O4 S1 S2 E1]
import { launchVoice, openPage, step, tap, sleep, store, report, until, pathOf, look, go, setMode, keypad, http, acct, signedState, textOf } from './v5-flow-lib.mjs';

const only = process.argv[2] || 'O1O2O3O4S1S2E1';
const R = await acct('R1', '9000042201', { name: 'Kavya Reddy', identity: { username: 'FlowCalmOtter', gender: 'female', adult: true, avatar: 'a3', level: 'B1' } });
const dna = { level: 'B1', rangeLow: 'A2', rangeHigh: 'B2', confidence: 72, skills: { speaking: 55, listening: 60, grammar: 50, vocabulary: 58, pronunciation: 52 }, strength: 'Clear sentences', focus: 'Past tense', milestone: 'm', weeks: 8 };
const state = signedState(R, { learnLang: 'en', goals: ['career'], dna, xpImported: true });
const ROUTES = ['/home', '/tutor', '/community', '/games', '/profile', '/plan', '/progress', '/voices', '/privacy', '/leaderboard', '/rewards', '/identity?from=profile', '/quiz/grammar', '/vocab', '/explore'];
const nm = (r) => r.replace(/[/?=]/g, '-');
const browser = await launchVoice();
const has = (k) => only.includes(k);
try {
  if (has('O1')) {
    console.log('\n===== O1. First launch with no network =====');
    const p = await openPage(browser, { mode: 'offline', to: '/', wait: 2600 });
    await step(p, 'off-O1-1-after-splash');
    await tap(p, /^Begin/); await sleep(900);
    await keypad(p, '9000042249');
    const t0 = Date.now(); await tap(p, /Send code/);
    await sleep(250); await step(p, 'off-O1-2-send-250ms', { shot: false });
    await until(async () => /wrong|connection|reach|offline|Too many/i.test((await look(p)).text), 15000);
    console.log(`message after ${Date.now() - t0} ms`);
    await step(p, 'off-O1-3-send-code-offline');
    // deep links while signed out
    for (const r of ['/home', '/tutor', '/identity', '/community/call', '/recap/1', '/nope']) { await go(p, r, 1300); console.log(`signed out deep link ${r} ->`, pathOf(p), 'mains', (await look(p)).mains); }
    report(p, 'O1'); await p.qa.ctx.close();
  }
  if (has('O2')) {
    console.log('\n===== O2. Signed-in learner, cold start on every route with no network =====');
    const p = await openPage(browser, { mode: 'offline', to: '/home', state, wait: 3000 });
    for (const r of ROUTES) {
      await p.goto(`http://127.0.0.1:5199${r}`, { waitUntil: 'domcontentloaded' }); await sleep(3500);
      const l = await step(p, `off-O2${nm(r)}`);
      if (l.skeletons) { await sleep(9000); const l2 = await look(p); console.log(`  >> ${r}: ${l2.skeletons} loading markers still there after 12.5 s`); if (l2.skeletons) await step(p, `off-O2${nm(r)}-12s`, { quiet: true }); }
    }
    report(p, 'O2'); await p.qa.ctx.close();
  }
  if (has('O3')) {
    console.log('\n===== O3. Offline: tutor talk, recap, then back online =====');
    const before = (await http(R.token, 'GET', '/api/progress')).json; console.log('server xp before', before.xp, 'sessions', before.stats?.sessions);
    const p = await openPage(browser, { mode: 'real', to: '/home', state, wait: 3500 });
    let st = await store(p); console.log('online: xp', st.xp, 'progress.xp', st.progress?.xp);
    await setMode(p, 'offline');
    await go(p, '/tutor', 1500); await tap(p, /^Start talking$/); await sleep(1500);
    await tap(p, /^Start talking$/);
    for (let i = 0; i < 7; i++) { await sleep(5000); const l = await look(p); console.log(`  live offline t+${(i + 1) * 5}s: ${l.text.slice(0, 300)}`); if (i === 1) await step(p, 'off-O3-1-live-10s'); }
    await step(p, 'off-O3-2-live-35s');
    await tap(p, /^Hint$/); await sleep(1500); await step(p, 'off-O3-3-live-hint');
    await tap(p, /^End call$/); await until(async () => pathOf(p).startsWith('/recap'), 8000); await sleep(4000);
    await step(p, 'off-O3-4-recap-offline');
    await tap(p, /^Try again$/); await sleep(2500); await step(p, 'off-O3-5-recap-try-again', { shot: false });
    await tap(p, /^(Back home|Home)$/); await sleep(2000);
    await step(p, 'off-O3-6-home-offline-after-talk');
    st = await store(p); console.log('offline after talk: xp', st.xp, 'streak', st.streak, 'progress.xp', st.progress?.xp, 'sessions', st.sessions?.length, 'session xp', st.sessions?.[0]?.xp);
    await setMode(p, 'real');
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(4000); await go(p, '/home', 2500);
    await step(p, 'off-O3-7-home-back-online');
    st = await store(p); console.log('back online: xp', st.xp, 'streak', st.streak, 'progress.xp', st.progress?.xp, 'sessions', st.sessions?.length);
    const after = (await http(R.token, 'GET', '/api/progress')).json; console.log('server xp after', after.xp, 'sessions', after.stats?.sessions);
    report(p, 'O3'); await p.qa.ctx.close();
  }
  if (has('O5')) {
    console.log('\n===== O5. Offline talk with tapped replies -> recap -> back online =====');
    const before = (await http(R.token, 'GET', '/api/progress')).json; console.log('server xp before', before.xp, 'streak', before.streak, 'sessions', before.stats?.sessions);
    const p = await openPage(browser, { mode: 'real', to: '/home', state, wait: 3500 });
    await setMode(p, 'offline');
    await go(p, '/live', 1500); await tap(p, /^Start talking$/); await sleep(7000);
    for (let i = 0; i < 3; i++) {
      await tap(p, /^Hint$/); await sleep(700);
      const chip = await tap(p, /^(Could you say that again|Can you speak a little slower|What does that mean)/); await sleep(6000);
      const l = await look(p); console.log(`  tapped "${chip}" -> ${l.text.slice(0, 260)}`);
      if (i === 0) await step(p, 'off-O5-1-live-after-tapped-reply');
    }
    await sleep(12000);
    await step(p, 'off-O5-2-live-before-end');
    await tap(p, /^End call$/); await until(async () => pathOf(p).startsWith('/recap'), 8000); await sleep(4500);
    await step(p, 'off-O5-3-recap-offline');
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300); await step(p, 'off-O5-3b-recap-offline-bottom', { quiet: true });
    await tap(p, /^(Back home|Home)$/); await sleep(2000);
    await step(p, 'off-O5-4-home-offline-after-talk');
    let st = await store(p); console.log('offline after talk: xp', st.xp, 'streak', st.streak, 'progress.xp', st.progress?.xp, 'sessions', st.sessions?.length, 'session xp', st.sessions?.[0]?.xp);
    await setMode(p, 'real');
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(4500); await go(p, '/home', 2500);
    await step(p, 'off-O5-5-home-back-online');
    st = await store(p); console.log('back online: xp', st.xp, 'streak', st.streak, 'progress.xp', st.progress?.xp, 'sessions', st.sessions?.length);
    const after = (await http(R.token, 'GET', '/api/progress')).json; console.log('server xp after', after.xp, 'streak', after.streak, 'sessions', after.stats?.sessions);
    await go(p, '/tutor', 2000); await step(p, 'off-O5-6-tutor-recent-talks');
    report(p, 'O5'); await p.qa.ctx.close();
  }
  if (has('O4')) {
    console.log('\n===== O4. Offline: actions on the other screens =====');
    const p = await openPage(browser, { mode: 'real', to: '/home', state, wait: 3500 });
    await setMode(p, 'offline');
    await go(p, '/community', 2500); await tap(p, /Start matching/); await sleep(3000); await step(p, 'off-O4-1-call-start-offline');
    await tap(p, /^Back$/); await sleep(500);
    await go(p, '/privacy', 2500); await tap(p, /^Show my level$/); await sleep(1500); await step(p, 'off-O4-2-privacy-toggle-offline');
    await go(p, '/plan', 3000); await step(p, 'off-O4-3-plan-offline');
    const md = await tap(p, /Mark done/); await sleep(1500); if (md) await step(p, 'off-O4-3b-plan-mark-done-offline');
    await go(p, '/identity?from=profile', 2500); await tap(p, /^Continue/); await sleep(500); await tap(p, /^Continue/); await sleep(500); await tap(p, /^Movies|^Music/); await tap(p, /Save and finish/); await sleep(2000);
    await step(p, 'off-O4-4-identity-save-offline');
    let st = await store(p); console.log('identity kept locally:', JSON.stringify({ username: st.username, interests: st.interests, pendingIdentity: st.pendingIdentity }));
    await tap(p, /Finish later/); await sleep(1200);
    await go(p, '/community', 2000); await step(p, 'off-O4-5-call-lobby-with-pending-identity');
    await go(p, '/profile', 2000);
    await tap(p, /^Strict$/); await tap(p, /^Haptics$/); await sleep(400);
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400);
    await step(p, 'off-O4-6-profile-bottom-offline');
    // back online: is the pending identity sent, are the choices still there?
    await setMode(p, 'real'); await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(4000);
    st = await store(p); console.log('back online:', JSON.stringify({ username: st.username, interests: st.interests, pendingIdentity: st.pendingIdentity }), 'server interests', JSON.stringify((await http(R.token, 'GET', '/api/me')).json.interests));
    report(p, 'O4'); await p.qa.ctx.close();
  }
  if (has('S1')) {
    console.log('\n===== S1. Every API answer takes 9 s: cold start on every route =====');
    const p = await openPage(browser, { mode: 'slow', to: '/home', state, wait: 1000 });
    for (const r of ROUTES) {
      await p.goto(`http://127.0.0.1:5199${r}`, { waitUntil: 'domcontentloaded' });
      await sleep(1500); const a = await look(p); await step(p, `slow-S1${nm(r)}-1s`, { quiet: true });
      await sleep(4500); const b = await look(p);
      await sleep(7000); const c = await look(p); await step(p, `slow-S1${nm(r)}-13s`, { quiet: true });
      console.log(`\n${r}\n   1.5s skel=${a.skeletons} primary=${JSON.stringify(a.primary)} :: ${a.text.slice(0, 230)}\n   6s   skel=${b.skeletons} :: ${b.text.slice(0, 120)}\n   13s  skel=${c.skeletons} primary=${JSON.stringify(c.primary)} :: ${c.text.slice(0, 230)}`);
    }
    report(p, 'S1'); await p.qa.ctx.close();
  }
  if (has('S2')) {
    console.log('\n===== S2. 9 s answers: taps while waiting =====');
    const p = await openPage(browser, { mode: 'real', to: '/home', state, wait: 3500 });
    await setMode(p, 'slow');
    // privacy: tap a switch, tap it again and another one while "Saving", leave the screen
    await go(p, '/privacy', 1200);
    await tap(p, /^Show my level$/); await sleep(600); await step(p, 'slow-S2-1-privacy-saving');
    const again = await tap(p, /^Show my level$/); const other = await tap(p, /^Appear on the leaderboard$/); await sleep(600);
    console.log('second taps while saving:', again, other); await step(p, 'slow-S2-2-privacy-taps-while-saving');
    await sleep(10000); await step(p, 'slow-S2-3-privacy-after-answer');
    console.log('server privacy', JSON.stringify((await http(R.token, 'GET', '/api/me')).json.privacy), 'local', JSON.stringify((await store(p)).privacy));
    await tap(p, /^Show my level$/); await sleep(10500);   // put it back
    // plan: mark done twice quickly
    await go(p, '/plan', 11000); await step(p, 'slow-S2-4-plan-loaded');
    const before = p.qa.api.length;
    await tap(p, /Mark done/); await tap(p, /Mark done/); await tap(p, /Adjust my plan/); await sleep(700); await step(p, 'slow-S2-5-plan-double-mark');
    await sleep(11000);
    console.log('plan calls after the three taps:', p.qa.api.slice(before).map((c) => `${c.method} ${c.path}`).join(' | '));
    await step(p, 'slow-S2-6-plan-after');
    // identity: Save and finish tapped three times, then Back while saving
    await go(p, '/identity?from=profile', 10500); await tap(p, /^Continue/); await sleep(400); await tap(p, /^Continue/); await sleep(400);
    const b2 = p.qa.api.length;
    await p.evaluate(() => { const b = [...document.querySelectorAll('#stage button')].find((x) => /Save and finish/.test(x.innerText)); b?.click(); b?.click(); b?.click(); });
    await sleep(700); await step(p, 'slow-S2-7-identity-saving');
    await tap(p, /^Back$/); await sleep(500); console.log('Back while saving ->', (await look(p)).text.slice(0, 60));
    await sleep(10500); console.log('identity POSTs:', p.qa.api.slice(b2).filter((c) => c.method === 'POST').map((c) => `${c.path} ${c.status}`).join(' | '), '-> now at', pathOf(p));
    await step(p, 'slow-S2-8-identity-after-save');
    // tutor on a slow line
    await go(p, '/live', 1200); await tap(p, /^Start talking$/);
    for (let i = 0; i < 6; i++) { await sleep(4000); const l = await look(p); console.log(`  live slow t+${(i + 1) * 4}s: ${l.text.slice(0, 200)}`); if (i === 0) await step(p, 'slow-S2-9-live-4s', { quiet: true }); }
    await step(p, 'slow-S2-10-live-24s');
    await tap(p, /^End call$/); await sleep(1500); await step(p, 'slow-S2-11-after-end-1.5s'); await sleep(11000); await step(p, 'slow-S2-12-recap-12s');
    report(p, 'S2'); await p.qa.ctx.close();
  }
  if (has('S3')) {
    console.log('\n===== S3. 9 s answers: sign-in =====');
    const p = await openPage(browser, { mode: 'slow', to: '/login', wait: 1500 });
    await keypad(p, '9000042202');
    const n0 = p.qa.api.length;
    await p.evaluate(() => { const b = [...document.querySelectorAll('#stage button')].find((x) => /Send code/.test(x.innerText)); b?.click(); b?.click(); });
    await sleep(800); await step(p, 'slow-S3-1-sending');
    await keypad(p, '55'); await tap(p, /Delete last digit/); await sleep(300);
    console.log('keys while sending ->', (await look(p)).text.slice(0, 90));
    await until(async () => /Enter the code/.test((await look(p)).text) || pathOf(p) !== '/login', 15000);
    await sleep(600); await step(p, 'slow-S3-2-code-step');
    await until(async () => pathOf(p) !== '/login', 25000); await sleep(1000);
    console.log('calls:', p.qa.api.slice(n0).map((c) => `${c.method} ${c.path} ${c.status}`).join(' | '), '->', pathOf(p));
    await step(p, 'slow-S3-3-after-verify');
    report(p, 'S3'); await p.qa.ctx.close();
  }
  if (has('E1')) {
    console.log('\n===== E1. 500 on every v4 endpoint: cold start on every route + actions =====');
    const p = await openPage(browser, { mode: 'e500', to: '/home', state, wait: 3000 });
    for (const r of ROUTES) {
      await p.goto(`http://127.0.0.1:5199${r}`, { waitUntil: 'domcontentloaded' }); await sleep(3200);
      const l = await step(p, `e500-E1${nm(r)}`);
      if (l.skeletons) { await sleep(8000); console.log(`  >> ${r}: ${(await look(p)).skeletons} loading markers after 11 s`); }
    }
    await go(p, '/community', 2500); await tap(p, /Start matching/); await sleep(4000); await step(p, 'e500-E1-call-start');
    const st = await store(p); console.log('store', JSON.stringify({ token: !!st.token, username: st.username, xp: st.xp }));
    report(p, 'E1'); await p.qa.ctx.close();
  }
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
