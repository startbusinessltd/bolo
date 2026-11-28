// Released APK against the OLD API, part 3: what happens when the user actually USES each screen.
// usage: node qa/v5-flow-prod-deep.mjs [mode] [sections e.g. ABCDEFG]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { launchVoice, openPage, step, tap, sleep, store, report, until, pathOf, look, go, textOf } from './v5-flow-lib.mjs';

const mode = process.argv[2] || 'prod';
const only = process.argv[3] || 'ABCDEFGH';
const mobile = '9000042200';
const tag = `${mode}-deep`;
const cache = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'bolo-qa-v5-flow-accounts.json'), 'utf8'));
const u = cache[`ui-${mobile}`]; if (!u) throw new Error('run v5-flow-prod-onboard.mjs first');
const dna = { level: 'A2', rangeLow: 'A2', rangeHigh: 'B1', confidence: 72, skills: { speaking: 55, listening: 60, grammar: 50, vocabulary: 58, pronunciation: 52 }, strength: 's', focus: 'f', milestone: 'm', weeks: 8 };
// what the phone holds after the onboarding walk on the old API ("Finish later" on the identity step)
const after = { token: u.token, onboarded: true, guest: false, name: 'Meera', phone: mobile, micGranted: true, learnLang: 'en', goals: ['career'], xpImported: true, username: 'WordPilot50', gender: 'female', adult: true, pendingIdentity: true, interests: ['Cricket'], dna };
const browser = await launchVoice();
const open = (to, extra = {}) => openPage(browser, { width: 360, height: 740, mode, to, state: { ...after, ...extra }, wait: 2500 });
const sec = (k) => only.includes(k);
try {
  if (sec('A')) {
    console.log('\n===== A. Call tab: Start matching with no /api/ws =====');
    const p = await open('/community');
    await step(p, `${tag}-A1-lobby`);
    const t0 = Date.now();
    await tap(p, /Start matching/);
    await sleep(1500); await step(p, `${tag}-A2-after-tap-1.5s`);
    const ok = await until(async () => !/Looking|Connecting|Finding|Searching/i.test((await look(p)).text) || /could not|offline|connection|Try again/i.test((await look(p)).text), 30000, 300);
    console.log(`left the searching state after ${Date.now() - t0} ms (${!!ok})`);
    await step(p, `${tag}-A3-result`);
    await tap(p, /^Try again$/); await sleep(1200); await step(p, `${tag}-A4-try-again-1.2s`); await sleep(9000); await step(p, `${tag}-A5-try-again-10s`);
    await tap(p, /^Back$/); await sleep(800); await step(p, `${tag}-A6-back`);
    console.log('ws tries', await p.evaluate(() => window.__wsTried), 'mic tracks', await p.evaluate(() => navigator.mediaDevices.enumerateDevices().then((d) => d.length)));
    report(p, 'A'); await p.qa.ctx.close();
  }
  if (sec('B')) {
    console.log('\n===== B. Privacy switches, blocked list =====');
    const p = await open('/privacy');
    await step(p, `${tag}-B1-privacy`);
    await tap(p, /^Allow community calls$/); await sleep(200); await step(p, `${tag}-B2-toggle-200ms`, { shot: false }); await sleep(1500);
    await step(p, `${tag}-B3-toggle-after`);
    console.log('privacy in store', JSON.stringify((await store(p)).privacy));
    await tap(p, /^Refresh$/); await sleep(1500); await step(p, `${tag}-B4-blocked-refresh`);
    report(p, 'B'); await p.qa.ctx.close();
  }
  if (sec('C')) {
    console.log('\n===== C. A full quiz =====');
    const p = await open('/quiz/grammar');
    await tap(p, /^Easy/); await tap(p, /^Start$/); await sleep(1500);
    await step(p, `${tag}-C1-quiz-first`);
    for (let i = 0; i < 10; i++) {
      await p.evaluate(() => document.querySelector('#stage [aria-label="Answers"] button')?.click()); await sleep(400);
      const more = await tap(p, /^(Next|See results)$/); await sleep(500); if (more === 'See results') break;
    }
    await sleep(3000);
    await step(p, `${tag}-C2-quiz-result`);
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300);
    await step(p, `${tag}-C3-quiz-result-bottom`);
    const st = await store(p); console.log('store xp', st.xp, 'progress', JSON.stringify(st.progress));
    await tap(p, /Back to games/); await sleep(2500); await step(p, `${tag}-C4-games-after`);
    report(p, 'C'); await p.qa.ctx.close();
  }
  if (sec('D')) {
    console.log('\n===== D. Tutor: Start talking -> live -> recap -> home / progress =====');
    const p = await open('/tutor');
    await tap(p, /^Start talking$/); await sleep(1800);
    await step(p, `${tag}-D1-live-intro`);
    await tap(p, /^Start talking$/); await sleep(6000);
    await step(p, `${tag}-D2-live-started`);
    for (let i = 0; i < 6; i++) { await sleep(5000); const l = await look(p); console.log(`  live t+${6 + (i + 1) * 5}s: ${l.text.slice(0, 260)}`); }
    await step(p, `${tag}-D3-live-35s`);
    const b = await step(p, `${tag}-D3b`, { shot: false, quiet: true }); console.log('  live buttons:', b.buttons.join(' · '));
    await tap(p, /^End call$/) || await tap(p, /End/);
    await until(async () => pathOf(p).startsWith('/recap'), 8000);
    await sleep(3500);
    await step(p, `${tag}-D4-recap`);
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300);
    await step(p, `${tag}-D5-recap-bottom`);
    let st = await store(p); console.log('store: xp', st.xp, 'streak', st.streak, 'sessions', st.sessions?.length, 'session xp', st.sessions?.[0]?.xp, 'scores', JSON.stringify(st.sessions?.[0]?.scores), 'progress', JSON.stringify(st.progress));
    await tap(p, /^(Back home|Home)$/); await sleep(2500);
    await step(p, `${tag}-D6-home-after-session`);
    await go(p, '/progress', 3000); await step(p, `${tag}-D7-progress-after-session`);
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300); await step(p, `${tag}-D7b-progress-bottom`);
    await go(p, '/games', 3000); await step(p, `${tag}-D8-games-after-session`);
    await go(p, '/profile', 2500); await step(p, `${tag}-D9-profile-after-session`);
    // app restart: what survives
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(3500);
    await go(p, '/home', 2500); await step(p, `${tag}-D10-home-after-restart`);
    st = await store(p); console.log('store after restart: xp', st.xp, 'streak', st.streak, 'xpImported', st.xpImported);
    report(p, 'D'); await p.qa.ctx.close();
  }
  if (sec('E')) {
    console.log('\n===== E. Plan =====');
    const p = await open('/plan');
    await step(p, `${tag}-E1-plan`);
    await tap(p, /^Retry$/); await sleep(300); await step(p, `${tag}-E2-plan-retry-300ms`, { shot: false }); await sleep(2000); await step(p, `${tag}-E3-plan-retry-after`);
    const days = await p.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden=true]) button')].map((b) => (b.getAttribute('aria-label') || b.innerText).trim().replace(/\s+/g, ' ').slice(0, 60)));
    console.log('plan buttons', days.join(' | '));
    await tap(p, /^Start: /); await sleep(2500); await step(p, `${tag}-E4-plan-start-target`);
    report(p, 'E'); await p.qa.ctx.close();
  }
  if (sec('F')) {
    console.log('\n===== F. Voices + identity edit from profile =====');
    const p = await open('/profile');
    await tap(p, /^Tutor voice/); await sleep(2500);
    await step(p, `${tag}-F1-voices`);
    await tap(p, /Preview the companion/); await sleep(2500); await step(p, `${tag}-F2-voices-preview`);
    await tap(p, /^Try again$/); await sleep(2500); await step(p, `${tag}-F3-voices-try-again`);
    await tap(p, /^Back$/); await sleep(1200);
    console.log('back from voices ->', pathOf(p));
    await tap(p, /^Community identity/); await sleep(2500);
    await tap(p, /^Continue/); await sleep(600); await tap(p, /^Continue/); await sleep(600);
    await tap(p, /Save and finish/); await sleep(2500);
    await step(p, `${tag}-F4-identity-edit-save`);
    await tap(p, /Finish later/); await sleep(1500);
    console.log('after Finish later ->', pathOf(p)); await step(p, `${tag}-F5-after-finish-later`);
    report(p, 'F'); await p.qa.ctx.close();
  }
  if (sec('G')) {
    console.log('\n===== G. A v3 learner who just UPDATED the app (old persisted store, 1200 XP, 6-day streak, 3 talks) =====');
    const day = (d) => { const x = new Date(Date.now() - d * 86400000); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
    const sess = (i) => ({ id: String(Date.now() - i * 86400000), date: Date.now() - i * 86400000, seconds: 420, companionId: 'kai', topic: 'Weekend plans', kind: 'chat', transcript: [{ role: 'assistant', content: 'Hi!' }, { role: 'user', content: 'I went to market yesterday.' }], scores: { fluency: 70, grammar: 61, pronunciation: 66 }, fixes: [], words: [], summary: 'Good talk', wpm: 90, xp: 45 });
    const v3 = { onboarded: true, guest: false, name: 'Meera', phone: mobile, token: u.token, learnLang: 'en', explainLang: 'hi', goals: ['career'], intensity: 10, micGranted: true, dna, companionId: 'kai',
      slots: [{ id: 'morning', on: true, time: '08:00' }], dailyGoal: 10, settings: { correctionStyle: 'balanced', speed: 1, subtitles: true, emotionAdaptive: true, haptics: true, smartReminders: true, theme: 'dark' },
      plan: 'free', xp: 1200, streak: 6, lastActiveDay: day(0), minutesToday: 7, todayKey: day(0), sessions: [sess(0), sess(1), sess(2)], vocab: [{ id: 'v1', word: 'market', meaning: 'bazaar', example: 'I went to the market.', lang: 'en', box: 1, due: Date.now() - 1000, added: Date.now() - 86400000 }], memory: ['Works in a bank'], mastered: [], storyProgress: 1, pendingCelebration: null };
    const p = await openPage(browser, { width: 360, height: 740, mode, to: '/', raw: JSON.stringify({ state: v3, version: 0 }), wait: 3500 });
    await step(p, `${tag}-G1-v3-launch`);
    await sleep(1500); await step(p, `${tag}-G2-v3-home`);
    let st = await store(p); console.log('store: xp', st.xp, 'streak', st.streak, 'xpImported', st.xpImported, 'username', JSON.stringify(st.username), 'privacy', JSON.stringify(st.privacy), 'correctionMode', st.settings?.correctionMode, 'progress', JSON.stringify(st.progress));
    for (const r of ['/tutor', '/community', '/games', '/profile', '/progress', '/rewards', '/leaderboard', '/privacy', '/plan', '/voices']) { await go(p, r, 2800); await step(p, `${tag}-G3-v3${r.replace(/\//g, '-')}`); }
    await go(p, '/community', 2000); await tap(p, /Set up my call profile/); await sleep(2500); await step(p, `${tag}-G4-v3-identity`);
    report(p, 'G'); await p.qa.ctx.close();
  }
  if (sec('H')) {
    console.log('\n===== H. Reload (cold start) on every route =====');
    const p = await open('/home');
    for (const r of ['/home', '/tutor', '/community', '/games', '/profile', '/plan', '/progress', '/voices', '/privacy', '/leaderboard', '/rewards', '/identity', '/quiz/grammar', '/live', '/recap/123', '/community/call', '/vocab', '/explore']) {
      await p.goto(`http://127.0.0.1:5199${r}`, { waitUntil: 'domcontentloaded' }); await sleep(3200);
      const l = await look(p); const t = await textOf(p);
      console.log(`reload ${r} -> ${l.path} mains=${l.mains} skel=${l.skeletons} len=${t.length} :: ${t.slice(0, 110)}`);
      if (l.mains !== 1 || t.length < 20 || l.skeletons) await step(p, `${tag}-H-reload${r.replace(/\//g, '-')}`, { quiet: true });
    }
    report(p, 'H'); await p.qa.ctx.close();
  }
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
