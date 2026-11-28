// Released APK against the OLD API, part 4.
//  P1  XP earned while the server is old, then the server is upgraded (mode switched to the real dev API)
//  P2  sign out and sign in again on the old API
//  P3  microphone refused during onboarding ("Continue in tap mode")
// usage: node qa/v5-flow-prod-more.mjs [sections]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { launchVoice, openPage, step, tap, signOutTap, sleep, store, report, until, pathOf, look, go, setMode, keypad, http, remember } from './v5-flow-lib.mjs';

const only = process.argv[2] || 'P1P2P3';
const mobile = '9000042200';
const cachePath = path.join(os.tmpdir(), 'bolo-qa-v5-flow-accounts.json');
const u = JSON.parse(fs.readFileSync(cachePath, 'utf8'))[`ui-${mobile}`];
const browser = await launchVoice();
try {
  if (only.includes('P1')) {
    console.log('\n===== P1. XP earned on the old API, then the API is upgraded =====');
    console.log('server progress before:', JSON.stringify((await http(u.token, 'GET', '/api/progress')).json).slice(0, 120));
    // exactly what the phone holds right after sign-in + onboarding on the old API (nothing seeded about XP)
    const p = await openPage(browser, { mode: 'prod', to: '/home', wait: 3500, state: { token: u.token, onboarded: true, guest: false, name: 'Meera', phone: mobile, micGranted: true, learnLang: 'en', goals: ['career'] } });
    let st = await store(p); console.log('after first sync on old API: xp', st.xp, 'xpImported', st.xpImported, 'progress', st.progress);
    await go(p, '/live', 1500); await tap(p, /^Start talking$/); await sleep(24000);
    await tap(p, /^End call$/); await until(async () => pathOf(p).startsWith('/recap'), 8000); await sleep(3000);
    await step(p, 'prod-P1-1-recap-on-old-api');
    await tap(p, /^(Back home|Home)$/); await sleep(2000);
    await step(p, 'prod-P1-2-home-on-old-api');
    st = await store(p); console.log('after one talk on old API: xp', st.xp, 'streak', st.streak, 'xpImported', st.xpImported, 'sessions', st.sessions?.length);
    // the server gets its v4 update; the user opens the app again
    await setMode(p, 'real');
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(4000);
    await go(p, '/home', 2500);
    await step(p, 'prod-P1-3-home-after-server-upgrade');
    st = await store(p); console.log('after server upgrade + app restart: xp', st.xp, 'streak', st.streak, 'xpImported', st.xpImported, 'progress.xp', st.progress?.xp, 'sessions', st.sessions?.length);
    console.log('server progress after:', JSON.stringify((await http(u.token, 'GET', '/api/progress')).json).slice(0, 120));
    await go(p, '/tutor', 2000); await step(p, 'prod-P1-4-tutor-after-upgrade');
    report(p, 'P1'); await p.qa.ctx.close();
  }
  if (only.includes('P3')) {
    console.log('\n===== P3. Microphone refused during onboarding =====');
    const p = await openPage(browser, { mode: 'prod', to: '/permission', mic: 'deny', wait: 2000, state: { token: u.token, onboarded: false, guest: false, name: '', phone: mobile, learnLang: 'en', goals: ['career'] } });
    await tap(p, /Enable microphone/); await sleep(1500);
    await step(p, 'prod-P3-1-permission-denied');
    await tap(p, /Continue in tap mode/); await sleep(1500);
    await step(p, 'prod-P3-2-assessment-intro');
    await tap(p, /Start level check/); await sleep(5000);
    await step(p, 'prod-P3-3-assessment-tap-mode');
    for (let i = 0; i < 6 && pathOf(p) === '/assessment'; i++) {
      const chip = await tap(p, /^(I am a student|I watch movies|I cook dinner)/); if (chip) console.log('  tapped', chip);
      await sleep(3500);
      if (await tap(p, /I.m done/)) break;
    }
    await until(async () => pathOf(p) !== '/assessment', 15000); await sleep(1200);
    await step(p, 'prod-P3-4-after-assessment');
    await tap(p, /Save my progress/); await sleep(1500);
    await step(p, 'prod-P3-5-account');
    await tap(p, /Say your name/); await sleep(2000);
    await step(p, 'prod-P3-6-account-mic-refused');
    const tried = [];
    for (const re of [/^Continue/, /Try again/, /Say your name/]) { tried.push(`${re} -> ${await tap(p, re)}`); await sleep(900); }
    console.log('taps:', tried.join(' | '), '-> still at', pathOf(p));
    // every way out
    await p.goBack(); await sleep(1200); console.log('browser back ->', pathOf(p));
    for (const r of ['/home', '/tutor', '/companion', '/rhythm', '/identity']) { await go(p, r, 1500); console.log(`deep link ${r} ->`, pathOf(p)); }
    await step(p, 'prod-P3-7-where-the-user-ends-up');
    report(p, 'P3'); await p.qa.ctx.close();
  }
  if (only.includes('P2')) {
    console.log('\n===== P2. Sign out, sign in again on the old API (a returning learner) =====');
    const dna = { level: 'A2', rangeLow: 'A2', rangeHigh: 'B1', confidence: 72, skills: { speaking: 55, listening: 60, grammar: 50, vocabulary: 58, pronunciation: 52 }, strength: 's', focus: 'f', milestone: 'm', weeks: 8 };
    const sess = { id: String(Date.now() - 86400000), date: Date.now() - 86400000, seconds: 420, companionId: 'kai', topic: 'Weekend plans', kind: 'chat', transcript: [{ role: 'assistant', content: 'Hi!' }, { role: 'user', content: 'I went to market yesterday.' }], scores: { fluency: 70, grammar: 61, pronunciation: 66 }, fixes: [], words: [], summary: 'Good talk', wpm: 90, xp: 45 };
    const p = await openPage(browser, { mode: 'prod', to: '/profile', wait: 3000, state: { token: u.token, onboarded: true, guest: false, name: 'Meera', phone: mobile, micGranted: true, learnLang: 'hi', goals: ['career'], xpImported: true, username: 'WordPilot50', gender: 'female', adult: true, pendingIdentity: true, dna, xp: 645, streak: 9, sessions: [sess], companionId: 'ada', vocab: [{ id: 'v1', word: 'market', meaning: 'bazaar', example: '', lang: 'en', box: 1, due: Date.now(), added: Date.now() }] } });
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400);
    await step(p, 'prod-P2-1-profile-bottom');
    const out = await signOutTap(p); await sleep(1500);
    console.log('tapped', out); await step(p, 'prod-P2-2-after-sign-out');
    let st = await store(p); console.log('store after sign-out: token', !!st.token, 'onboarded', st.onboarded, 'xp', st.xp, 'streak', st.streak, 'sessions', st.sessions?.length, 'vocab', st.vocab?.length, 'dna', st.dna?.level, 'name', JSON.stringify(st.name));
        if (pathOf(p) !== '/login') await go(p, '/login', 1000);
    await keypad(p, mobile); await tap(p, /Send code/);
    await until(async () => pathOf(p) !== '/login' || /wrong|Too many|Wait/i.test((await look(p)).text), 20000); await sleep(1500);
    await step(p, 'prod-P2-3-after-sign-in-again');
    st = await store(p); console.log('store after sign-in: token', !!st.token, 'onboarded', st.onboarded, 'xp', st.xp, 'streak', st.streak, 'sessions', st.sessions?.length, 'learnLang', st.learnLang, 'dna', st.dna?.level, 'companion', st.companionId, 'name', JSON.stringify(st.name), 'username', JSON.stringify(st.username));
    if (st.token) { remember(`ui-${mobile}`, { key: `ui-${mobile}`, mobile, name: '', token: st.token }); }
    for (const r of ['/home', '/tutor', '/live']) { await go(p, r, 1200); console.log(`signed in, not onboarded: ${r} ->`, pathOf(p)); }
    await step(p, 'prod-P2-4-returning-learner-lands-on');
    report(p, 'P2'); await p.qa.ctx.close();
  }
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
