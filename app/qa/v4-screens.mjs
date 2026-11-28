// Bolo v4 — tutor / plan / voices / privacy / identity / profile / session handling, in a real browser.
// Needs the dev stack. Run from the app folder:  node qa/v4-screens.mjs
// Account T does the tutor + profile work and is signed out at the end (its cached token is dropped);
// account D then signs in on the SAME browser through the real keypad and walks the /identity screen.
import fs from 'node:fs';
import { PEOPLE, Tally, WEB, account, audit, buttons, forget, go, http, launch, openUser, pathOf, shot, sleep, signOutTap, tap, textOf, until } from './v4-lib.mjs';

const T = Tally('v4-screens');
const browser = await launch();
const U = await account('T'); const D = await account('D'); const C = await account('C'); const L = await account('L');
const me = async (u = U) => (await http(u.token, 'GET', '/api/me')).json;
const prog = async (u = U) => (await http(u.token, 'GET', '/api/progress')).json;
const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}').state || {});
const dialog = (p) => p.evaluate(() => { const d = document.querySelector('#stage [role=dialog]'); return d ? d.innerText.replace(/\s+/g, ' ').trim() : ''; });
const page = await openUser(browser, U, { width: 360, height: 740, to: '/tutor' });
const since = (arr, n) => arr.slice(n);

try {
  // =============================================================== /tutor
  {
    const t = await textOf(page);
    T.ok('/tutor: shows the tutor, Start talking, starters and the three settings rows', /Start talking/.test(t) && /Voice/.test(t) && /When I help you/.test(t) && /Language you are practising/.test(t), t.slice(0, 200));
    await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400); await shot(page, 'tutor-bottom-360');
    await tap(page, /When I help you/); await sleep(600); const d = await dialog(page); await shot(page, 'tutor-correction-sheet-360');
    T.ok('/tutor: correction-mode sheet opens with the four modes', /Correction|help/i.test(d) && (d.match(/Right away|immediately|After|important|summary|end/gi) || []).length >= 3, d.slice(0, 260));
    T.info('correction sheet: ' + d.slice(0, 300)); T.info('correction sheet audit: ' + JSON.stringify(await audit(page)));
    const before = (await store(page)).settings.correctionMode;
    const radios = await page.evaluate(() => [...document.querySelectorAll('#stage [role=dialog] [role=radio]')].map((r) => ({ label: r.innerText.replace(/\s+/g, ' ').slice(0, 40), on: r.getAttribute('aria-checked') })));
    const pickIx = radios.findIndex((r) => r.on !== 'true');
    await page.evaluate((i) => [...document.querySelectorAll('#stage [role=dialog] [role=radio]')][i].click(), pickIx); await sleep(400);
    const after = (await store(page)).settings.correctionMode;
    T.ok('/tutor: picking another correction mode changes the setting', after !== before && ['immediate', 'after', 'important', 'summary'].includes(after), { before, after, radios });
    await page.keyboard.press('Escape'); await sleep(200); await tap(page, /^(Done|Close|Got it)$/); await sleep(500);
    await page.reload({ waitUntil: 'networkidle2' }); await sleep(1200);
    T.ok('/tutor: the correction mode survives a reload', (await store(page)).settings.correctionMode === after);
    await tap(page, /Language you are practising/); await sleep(600); T.info('language sheet: ' + (await dialog(page)).slice(0, 200)); await shot(page, 'tutor-language-sheet-360');
    await page.evaluate(() => document.querySelector('#stage [role=dialog]')?.parentElement?.querySelector('[aria-hidden], .absolute.inset-0')?.click()); await sleep(300); await page.reload({ waitUntil: 'networkidle2' }); await sleep(1000);
  }

  // =============================================================== /voices
  {
    await go(page, '/voices', 2500);
    const t = await textOf(page); const count = await page.evaluate(() => document.querySelectorAll('#stage main:not([aria-hidden]) button[aria-label^="Select "]').length + document.querySelectorAll('#stage main:not([aria-hidden]) button[aria-label^="Preview "]').length);
    const api = (await http(U.token, 'GET', '/api/voices')).json.voices;
    T.ok(`/voices: lists the ${api.length} voices from GET /api/voices`, api.slice(0, 18).every((v) => t.includes(v.name)), { apiCount: api.length, buttons: count });
    const b0 = page.qa.bodies.length; const e0 = page.qa.bad.length;
    const first = api[0].name;
    await tap(page, new RegExp(`^Preview ${first}$`)); await sleep(700); const t1 = await textOf(page); await sleep(5000); const t2 = await textOf(page);
    await shot(page, 'voices-preview-failed-360');
    const ttsCalls = since(page.qa.bodies, b0).filter((b) => b.url.includes('/api/tts'));
    T.info(`/voices preview: /api/tts -> ${ttsCalls.map((b) => b.status + ' ' + b.body.slice(0, 80)).join(' | ')}`);
    const failMsg = (t2.match(/[^.]*(not available|could not|unavailable|try again|offline|cannot play|no preview)[^.]*\./i) || [''])[0];
    T.ok('/voices: without Mithi the preview failure is stated clearly on screen', !!failMsg, `after tapping Preview ${first}: "${t2.replace(t, '').slice(0, 200) || t2.slice(0, 200)}"`);
    T.info('/voices failure text: ' + failMsg);
    T.na('/voices: the preview really plays the chosen voice', 'no Mithi TTS server locally (/api/tts answers 503)');
    const second = api[1];
    await tap(page, new RegExp(`^Select ${second.name}$`)); await sleep(600);
    T.ok('/voices: Select stores the voice id', (await store(page)).tutorVoice === second.id, (await store(page)).tutorVoice);
    await page.reload({ waitUntil: 'networkidle2' }); await sleep(2000);
    const t3 = await textOf(page);
    T.ok('/voices: the selection persists after a reload and is marked Selected', (await store(page)).tutorVoice === second.id && /Selected/.test(t3), t3.slice(0, 160));
    await shot(page, 'voices-selected-360');
    await go(page, '/tutor', 1200); T.ok('/tutor: the Voice row shows the selected voice', (await textOf(page)).includes(second.name), (await textOf(page)).match(/Voice .{0,40}/)?.[0]);
    // filters
    await go(page, '/voices', 2000); await tap(page, /^Female$/); await sleep(500);
    const shownF = await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) button[aria-label^="Select "], #stage main:not([aria-hidden]) button[aria-label^="Preview "]')].map((b) => b.getAttribute('aria-label').replace(/^(Select|Preview) /, '')));
    const males = api.filter((v) => v.gender === 'male').map((v) => v.name);
    T.ok('/voices: the Female filter hides male voices', shownF.length > 0 && !shownF.some((n) => males.includes(n)), shownF.slice(0, 8));
    await tap(page, /^About voice cloning$/); await sleep(500); T.info('about sheet: ' + (await dialog(page)).slice(0, 220)); await shot(page, 'voices-about-sheet-360'); await tap(page, /^Got it$/); await sleep(400);
    // back to the companion's own voice so later runs start clean
    await tap(page, /^All$/); await sleep(300); await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 0)); await tap(page, /^Select Companion|^Select .*own voice/); await sleep(300);
  }

  // =============================================================== /live -> /recap/:id
  let recapId = '';
  {
    const p0 = await prog(); const b0 = page.qa.bodies.length;
    await go(page, '/tutor', 1000); await tap(page, /^Start talking$/); await sleep(1500);
    T.ok('/tutor: Start talking opens /live', pathOf(page) === '/live', pathOf(page));
    await shot(page, 'live-01-before-start-360'); T.info('/live before start: ' + (await textOf(page)).slice(0, 200)); T.info('/live before-start audit: ' + JSON.stringify(await audit(page)));
    await tap(page, /^Start talking$/); await sleep(7000);
    const t1 = await textOf(page); await shot(page, 'live-02-started-360');
    T.info('/live 7 s after start: ' + t1.slice(0, 320));
    const chat = since(page.qa.bodies, b0).filter((b) => b.url.includes('/api/chat'));
    T.info('/api/chat answers: ' + chat.map((b) => b.status + ' ' + b.body.slice(0, 200)).join(' | '));
    const degraded = chat.some((b) => /"degraded":true/.test(b.body));
    T.ok('/live without an LLM: the server marks the reply degraded', degraded, chat.map((b) => b.body.slice(0, 120)));
    T.ok('/live without an LLM: the screen tells the learner the tutor is not fully available (no pretend conversation)', /trouble|offline|not available|unavailable|limited|could not|try again|connection/i.test(t1), t1.slice(0, 320));
    T.info('/live started audit: ' + JSON.stringify(await audit(page)));
    await tap(page, /^Correction preference$/); await sleep(600); const d = await dialog(page); await shot(page, 'live-03-correction-sheet-360');
    T.ok('/live: the correction-mode sheet opens during a session', d.length > 20 && /correct|help|mistake/i.test(d), d.slice(0, 200));
    await page.evaluate(() => { const r = [...document.querySelectorAll('#stage [role=dialog] [role=radio]')]; r[0]?.click(); }); await sleep(300); await tap(page, /^(Done|Close|Got it)$/); await sleep(600);
    if (await dialog(page)) { await page.mouse.click(180, 60); await sleep(500); }
    // say something without a keyboard and without STT: the Hint control offers a line to say
    await tap(page, /^Hint$/); await sleep(1500); await shot(page, 'live-04-hint-360');
    const hintChip = await page.evaluate(() => { const row = [...document.querySelectorAll('#stage main:not([aria-hidden]) .overflow-x-auto')].find((r) => r.querySelector('button.whitespace-nowrap, button')); const b = row?.querySelector('button'); if (b) { b.click(); return b.innerText; } return null; });
    T.info('/live hint chip used: ' + hintChip);
    await sleep(9000); const t2 = await textOf(page); await shot(page, 'live-05-after-turn-360'); T.info('/live after one learner turn: ' + t2.slice(0, 320));
    const secsShown = await page.evaluate(() => document.querySelector('#stage [role=timer]')?.getAttribute('aria-label') || '');
    await tap(page, /^End call$/); await sleep(2500);
    const path = pathOf(page); recapId = path.startsWith('/recap/') ? path.slice(7) : '';
    T.ok('/live: End call creates a recap (/recap/:id)', !!recapId, `${path} (timer said "${secsShown}", hint ${hintChip ? 'used' : 'NOT available'})`);
    await sleep(6000); const tr = await textOf(page); await shot(page, 'recap-360');
    await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400); await shot(page, 'recap-end-360');
    T.info('/recap text: ' + tr.slice(0, 420)); T.info('/recap audit: ' + JSON.stringify(await audit(page)));
    const analyze = since(page.qa.bodies, b0).filter((b) => b.url.includes('/api/analyze'));
    T.info('/api/analyze: ' + analyze.map((b) => b.status + ' ' + b.body.slice(0, 160)).join(' | '));
    if (recapId) {
      const sess = (await store(page)).sessions.find((s) => s.id === recapId); const p1 = await prog();
      const ev = since(page.qa.bodies, b0).filter((b) => b.url.includes('/api/progress/event')).map((b) => { try { return JSON.parse(b.body); } catch { return {}; } });
      // v5 rule (CONTRACT-V4): a talk under 30 s is not a session: 0 XP and it is not counted; from 30 s on it is 5 XP/min + 10
      const counts = Math.round(sess.seconds) >= 30;
      const serverGain = p1.xp - p0.xp; const expected = counts ? Math.floor(sess.seconds / 60 * 5) + 10 : 0;
      T.ok(`/live: a talk of ${Math.round(sess.seconds)} s earns server XP ${counts ? `floor(s / 60 x 5) + 10 = ${expected} and counts as 1 session` : '0 and is not counted as a session (under 30 s)'}`, serverGain === Math.min(expected, 600 - p0.todayXp) && p1.stats.sessions - p0.stats.sessions === (counts ? 1 : 0), { serverGain, gainedInAnswers: ev.map((e) => e.gained), sessions: p1.stats.sessions - p0.stats.sessions });
      const shownXp = (tr.match(/\+\s?(\d+)\s?XP/) || tr.match(/(\d+)\s?XP/) || [])[1];
      T.ok('/recap: the XP shown equals what the server granted', shownXp === undefined ? false : Number(shownXp) === serverGain, { shownOnRecap: shownXp, storedOnSession: sess.xp, serverGranted: serverGain });
      T.ok('/recap without an LLM: scores are not invented (honest "could not analyse" state or the server fallback is labelled)', /could not|not available|unavailable|try again|limited|estimate/i.test(tr) || !/Fluency/.test(tr), tr.slice(0, 300));
      const local = (await store(page)).xp; T.ok('/recap: local XP equals the server total after the session', local === p1.xp, { local, server: p1.xp });
    }
    T.na('/live: quality of the tutor answers, corrections, teach cards', 'no LLM key locally: /api/chat only returns its fallback line');
    T.na('/live: the tutor voice (TTS) and understanding the learner (STT)', 'no Mithi TTS server and no speech-to-text key locally');
    await go(page, '/recap/does-not-exist', 1200); T.ok('/recap/:id with an unknown id: empty state with a way home', /no longer saved/.test(await textOf(page)) && (await buttons(page)).some((b) => /Back home/.test(b)), (await textOf(page)).slice(0, 100));
    await shot(page, 'recap-unknown-360');
    await go(page, '/tutor', 1200); if (recapId) T.ok('/tutor: the finished session is listed under recent sessions', /Recent|Last|sessions?/i.test(await textOf(page)), (await textOf(page)).slice(-260));
  }

  // =============================================================== /plan
  {
    await go(page, '/plan', 2500);
    const apiPlan = (await http(U.token, 'GET', '/api/plan')).json.plan; const t = await textOf(page);
    T.ok('/plan: shows the 7 days of the server plan', apiPlan.days.every((d) => t.includes(d.title)), { titles: apiPlan.days.map((d) => d.title), text: t.slice(0, 200) });
    T.info('/plan audit: ' + JSON.stringify(await audit(page)));
    const next = apiPlan.days.find((d) => !d.done);
    await tap(page, /^Mark done$/); await sleep(1500);
    const after = (await http(U.token, 'GET', '/api/plan')).json.plan;
    T.ok(`/plan: "Mark done" marks day ${next.day} done on the server`, after.days[next.day - 1].done === true && after.days.filter((d) => d.done).length === apiPlan.days.filter((d) => d.done).length + 1, after.days.map((d) => d.done));
    await page.reload({ waitUntil: 'networkidle2' }); await sleep(2000); const t2 = await textOf(page); await shot(page, 'plan-after-done-360');
    T.ok('/plan: done state survives a reload and the counter moves', new RegExp(`${after.days.filter((d) => d.done).length} of 7 days done`).test(t2), (t2.match(/\d of 7 days done/) || [''])[0]);
    const startLabel = await tap(page, /^Start: /); await sleep(1800);
    const nxt = after.days.find((d) => !d.done);
    T.ok(`/plan: "Start: ${nxt?.title}" opens the activity for a ${nxt?.kind} day`, pathOf(page) !== '/plan', `${startLabel} -> ${pathOf(page)}${await page.evaluate(() => location.search)}`);
    T.info(`/plan start (${nxt?.kind}, ref ${nxt?.ref}) -> ${pathOf(page)}${await page.evaluate(() => location.search)} : ${(await textOf(page)).slice(0, 120)}`);
    await shot(page, 'plan-start-target-360');
    await go(page, '/plan', 2000);
    await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400); await shot(page, 'plan-end-360');
    await tap(page, /^Adjust my plan$/); const adj = await until(async () => (await http(U.token, 'GET', '/api/plan')).json.plan.week === after.week + 1, 20000, 500);
    await sleep(800); const t3 = await textOf(page); await shot(page, 'plan-adjusted-360');
    T.ok('/plan: "Adjust my plan" builds a new week (server week +1) and the screen shows it', !!adj && new RegExp(`Week ${after.week + 1}`).test(t3) && /0 of 7 days done/.test(t3), (t3.match(/Week \d+.{0,60}/) || [''])[0]);
    // each day kind leads somewhere real
    const plan = (await http(U.token, 'GET', '/api/plan')).json.plan; const targets = [];
    for (const d of plan.days) {
      await go(page, '/plan', 1500);
      // a day card opens first (it shows "Start" and "Mark done"); the next unfinished day is started from the footer button instead
      const startIn = (title) => { const card = [...document.querySelectorAll('#stage main:not([aria-hidden]) *')].find((e) => e.children.length === 0 && e.textContent.trim() === title)?.closest('[aria-expanded]'); const b = card && [...card.querySelectorAll('button')].find((x) => /^Start$/.test(x.innerText.trim())); if (b) { b.click(); return 'chip'; } if (card?.getAttribute('aria-expanded') === 'true') { const f = [...document.querySelectorAll('#stage main:not([aria-hidden]) button')].find((x) => x.innerText.trim().replace(/\s+/g, ' ').startsWith('Start: ' + title)); if (f) { f.click(); return 'footer'; } } card?.click(); return card ? 'card' : null; };
      let ok = await page.evaluate(startIn, d.title);
      if (ok === 'card') { await sleep(500); ok = await page.evaluate(startIn, d.title); }
      await sleep(1500); targets.push(`day ${d.day} ${d.kind}(${d.ref}) [${ok}] -> ${pathOf(page)}${await page.evaluate(() => location.search)}`);
    }
    T.info('/plan day targets: ' + targets.join(' ; '));
    T.ok('/plan: every day opens an activity (none stays on /plan or lands on a blank / unknown screen)', targets.every((x) => !/-> \/plan$/.test(x) && !/-> \/$/.test(x)), targets.filter((x) => /-> \/plan$|-> \/$/.test(x)));
  }

  // =============================================================== /home + /progress numbers
  {
    const p = await prog();
    await go(page, '/home', 2000); const th = await textOf(page); await shot(page, 'home-with-data-360');
    await go(page, '/progress', 2500); const tp = await textOf(page); await shot(page, 'progress-with-data-360');
    await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(500); await shot(page, 'progress-end-360');
    T.info(`/home text: ${th.slice(0, 300)}`); T.info(`/progress text: ${tp.slice(0, 500)}`); T.info(`server: xp ${p.xp} todayXp ${p.todayXp} streak ${p.streak} level ${p.level} into ${p.into}`);
    T.ok('/progress: level / XP line equals the server (Level N · into / 500 XP)', tp.includes(`Level ${p.level} · ${p.into} / ${p.need} XP`), (tp.match(/Level \d+ · \d+ \/ \d+ XP/) || [''])[0]);
    T.ok('/home: the XP tile equals today\'s server XP or the server total', new RegExp(`XP ${p.todayXp}\\b|XP ${p.xp}\\b`).test(th), (th.match(/XP \d+/) || [''])[0] + ` (server today ${p.todayXp}, total ${p.xp})`);
    await go(page, '/progress', 1500); await tap(page, /^Month$/); await sleep(800); await shot(page, 'progress-month-360');
  }

  // =============================================================== /privacy
  {
    await http(U.token, 'POST', '/api/blocks', { uid: C.uid });
    await go(page, '/privacy', 2500); const t = await textOf(page);
    T.ok('/privacy: shows what others see (username + level) and the three switches', t.includes(U.username) && /Show my level/.test(t) && /Allow community calls/.test(t) && /Appear on the leaderboard/.test(t), t.slice(0, 200));
    const m0 = await me();
    for (const [label, key] of [['Show my level', 'showLevel'], ['Allow community calls', 'allowCalls'], ['Appear on the leaderboard', 'onLeaderboard']]) { await tap(page, new RegExp(`^${label}$`)); await sleep(900); }
    const m1 = await me();
    T.ok('/privacy: each switch changes the server value', ['showLevel', 'allowCalls', 'onLeaderboard'].every((k) => m1.privacy[k] === !m0.privacy[k]), { before: m0.privacy, after: m1.privacy });
    await page.reload({ waitUntil: 'networkidle2' }); await sleep(2000);
    const sw = await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) [role=switch]')].map((s) => `${s.getAttribute('aria-label')}=${s.getAttribute('aria-checked')}`));
    T.ok('/privacy: the switches keep their new state after a reload', sw.join() === `Show my level=${m1.privacy.showLevel},Allow community calls=${m1.privacy.allowCalls},Appear on the leaderboard=${m1.privacy.onLeaderboard}`, sw);
    await shot(page, 'privacy-toggled-360');
    T.ok('/privacy: "Level hidden" is shown when the level switch is off', m1.privacy.showLevel || /Level hidden/.test(await textOf(page)));
    // calls off -> the lobby explains it
    await go(page, '/community', 2000); const tc = await textOf(page); await shot(page, 'call-calls-off-360');
    T.ok('/community with "Allow community calls" off: explains and links to Privacy, no Start matching', m1.privacy.allowCalls || (/Calls are switched off/.test(tc) && !/Start matching/.test((await buttons(page)).join())), tc.slice(0, 160));
    await go(page, '/privacy', 2000);
    for (const label of ['Show my level', 'Allow community calls', 'Appear on the leaderboard']) { await tap(page, new RegExp(`^${label}$`)); await sleep(900); }
    T.ok('/privacy: switching back restores the server values', JSON.stringify((await me()).privacy) === JSON.stringify(m0.privacy), (await me()).privacy);
    // blocked list
    await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(500); await shot(page, 'privacy-blocked-list-360');
    const tb = await textOf(page);
    T.ok('/privacy: the blocked list shows the blocked username (and nothing else about them)', tb.includes(C.username) && !tb.includes(C.mobile) && !/Devendra|Chauhan/i.test(tb), tb.slice(-200));
    T.info('/privacy end audit: ' + JSON.stringify(await audit(page)));
    await tap(page, /^Unblock/); await sleep(1500);
    const bl = (await http(U.token, 'GET', '/api/blocks')).json.blocked; const tu = await textOf(page);
    T.ok('/privacy: Unblock removes the person on the server and from the list', bl.length === 0 && !tu.includes(C.username), { server: bl, text: tu.slice(-160) });
    await shot(page, 'privacy-blocked-empty-360');
  }

  // =============================================================== invalid / missing token
  {
    const bad = await openUser(browser, { token: 'bm90LWEtdG9rZW4.bm9wZQ', name: 'Nobody', mobile: '9000000000' }, { width: 360, height: 740, to: '/home' });
    await sleep(2500);
    T.ok('invalid token: the app signs out locally and lands on /login', pathOf(bad) === '/login' && !(await store(bad)).token, `${pathOf(bad)} token=${JSON.stringify((await store(bad)).token)}`);
    await shot(bad, 'login-after-invalid-token-360'); T.info('/login audit: ' + JSON.stringify(await audit(bad)));
    for (const r of ['/community', '/games', '/privacy', '/plan', '/tutor', '/leaderboard', '/rewards', '/voices', '/identity', '/quiz/grammar', '/community/call', '/profile', '/progress', '/live', '/recap/1']) { await go(bad, r, 500); if (pathOf(bad) !== '/login') T.ok(`no token: ${r} redirects to /login`, false, pathOf(bad)); }
    T.ok('no token: all 15 protected routes redirect to /login', true);
    await bad.qa.ctx.close();
  }

  // =============================================================== /profile, sign-out, then another person signs in on the same phone
  {
    await go(page, '/profile', 2000); await shot(page, 'profile-360'); const t = await textOf(page);
    T.ok('/profile: shows identity, privacy, voice, correction, achievements, progress rows and Sign out', ['Community identity', 'Privacy and blocked users', 'Tutor voice', 'Correction preference', 'Achievements', 'Progress', 'Sign out'].every((x) => t.includes(x)), t.slice(0, 200));
    for (const [label, to] of [['Privacy and blocked users', '/privacy'], ['Tutor voice', '/voices'], ['Achievements', '/rewards'], ['Progress', '/progress'], ['Community identity', '/identity']]) { await go(page, '/profile', 900); await tap(page, new RegExp(`^${label}`)); await sleep(1100); if (pathOf(page) !== to) T.ok(`/profile: "${label}" opens ${to}`, false, pathOf(page)); }
    T.ok('/profile: the five v4 rows open their screens', true);
    await go(page, '/profile', 1000); await tap(page, /^Correction preference/); await sleep(600); await shot(page, 'profile-correction-sheet-360'); T.ok('/profile: correction preference sheet opens', (await dialog(page)).length > 20, (await dialog(page)).slice(0, 120)); await tap(page, /^Done$/); await sleep(400);
    const before = await store(page);
    await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400); await shot(page, 'profile-end-360');
    await signOutTap(page); await sleep(1500);
    T.ok('sign out: lands on /login', pathOf(page) === '/login', pathOf(page));
    T.ok('sign out: the old token no longer works on the server', (await http(U.token, 'GET', '/api/me')).status === 401);
    forget('T');
    for (const r of ['/home', '/community', '/games', '/privacy', '/plan', '/tutor', '/leaderboard']) { await go(page, r, 500); if (pathOf(page) !== '/login') T.ok(`after sign out: ${r} redirects to /login`, false, pathOf(page)); }
    T.ok('after sign out: protected routes redirect to /login', true);
    const left = await store(page);
    const kept = ['name', 'phone', 'username', 'uid', 'gender', 'adult', 'sessions', 'memory', 'vocab', 'progress', 'xp'].filter((k) => { const v = left[k]; return Array.isArray(v) ? v.length > 0 : v !== '' && v !== null && v !== false && v !== 0 && v !== undefined; });
    T.ok('sign out: the previous person\'s data is cleared from the phone (name, mobile, username, sessions, progress)', kept.length === 0, `still in localStorage after sign-out: ${kept.map((k) => `${k}=${JSON.stringify(left[k]).slice(0, 40)}`).join(', ')}`);

    // a different person signs in on the same phone, through the real keypad
    await go(page, '/login', 800);
    for (const d of D.mobile) { if (!(await tap(page, new RegExp(`^${d}$`)))) await page.keyboard.press(d); await sleep(70); }
    await shot(page, 'login-number-entered-360');
    T.info('send: ' + await tap(page, /send code/i)); await sleep(2500);
    if (pathOf(page) === '/login') T.info('verify: ' + await tap(page, /verify|continue|sign in/i));
    await sleep(3000);
    const now = await store(page);
    T.ok('second person signs in on the same phone (keypad + dev code)', !!now.token && now.token !== before.token && now.phone === D.mobile, { path: pathOf(page), phone: now.phone });
    await go(page, '/privacy', 2500); const tp = await textOf(page); await shot(page, 'shared-phone-privacy-360');
    await go(page, '/tutor', 1500); const tt = await textOf(page); await shot(page, 'shared-phone-tutor-360');
    await go(page, '/home', 1500); const th = await textOf(page); await shot(page, 'shared-phone-home-360');
    const dMe = await me(D);
    const bleed = [];
    if (now.username && now.username !== dMe.username) bleed.push(`store.username="${now.username}" (server says "${dMe.username}")`);
    if (tp.includes(before.username) && before.username !== dMe.username) bleed.push(`/privacy shows "${before.username}" as what others see`);
    if ((now.sessions || []).length) bleed.push(`${now.sessions.length} tutor session(s) of the previous person, listed on /tutor: ${/recap|min|sec/i.test(tt)}`);
    if (now.name === before.name) bleed.push(`name="${now.name}"`);
    if (th.includes(before.name.split(' ')[0])) bleed.push(`/home greets "${before.name}"`);
    T.ok('shared phone: the second account sees nothing of the first (username, sessions, name)', bleed.length === 0, bleed.join(' ; '));

    // ---------------------------------------------------------- /identity for real (account D)
    await go(page, '/identity', 2500); await shot(page, 'identity-step1-360');
    const t1 = await textOf(page); T.info('/identity step 1: ' + t1.slice(0, 260)); T.info('/identity step 1 audit: ' + JSON.stringify(await audit(page)));
    const names = await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) [aria-label="Name suggestions"] button')].map((b) => b.innerText.trim()));
    T.ok('/identity: six server suggestions load (plus the current name, if any)', names.length >= 6 && names.every((n) => /^[A-Za-z][A-Za-z0-9_]{2,15}$/.test(n)), names);
    T.ok('/identity: suggestions do not contain the real name', !names.some((n) => /lakshmi|narayanan/i.test(n)), names);
    await tap(page, /^More names$/); await sleep(1500);
    const names2 = await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) [aria-label="Name suggestions"] button')].map((b) => b.innerText.trim()));
    T.ok('/identity: "More names" gives a different set', names2.join() !== names.join(), names2);
    const fresh = names2.find((n) => n !== now.username && n !== dMe.username) || names2[0];
    // username-taken path: another account takes the picked name before Save
    await page.evaluate((n) => [...document.querySelectorAll('#stage main:not([aria-hidden]) [aria-label="Name suggestions"] button')].find((b) => b.innerText.trim() === n)?.click(), fresh); await sleep(300);
    await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) [role=radio][aria-label="Avatar 3"]')?.click());
    const oldL = (await me(L)).username; await http(L.token, 'POST', '/api/me', { username: fresh });
    await tap(page, /^Continue$/); await sleep(800); await shot(page, 'identity-step2-360'); T.info('/identity step 2 audit: ' + JSON.stringify(await audit(page)));
    T.ok('/identity step 2: Continue is disabled until a gender is picked', (await buttons(page)).some((b) => /^Continue \[disabled\]$/.test(b)) || !!dMe.gender, (await buttons(page)).filter((b) => /Continue/.test(b)));
    await tap(page, /^Man$/); await sleep(300);
    const adultOn = await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) [role=switch]')?.getAttribute('aria-checked'));
    if (adultOn === 'true') { await tap(page, /^I am 18 or older$/); await sleep(300); }
    T.ok('/identity step 2: with 18+ off the screen says community calls stay locked', /Community calls stay locked/.test(await textOf(page)), (await textOf(page)).slice(0, 200));
    await tap(page, /^Continue$/); await sleep(800); await shot(page, 'identity-step3-360'); T.info('/identity step 3 audit: ' + JSON.stringify(await audit(page)));
    for (const n of ['Cricket', 'Movies', 'Music', 'Food', 'Travel', 'Technology', 'Books', 'Sports']) { await tap(page, new RegExp(`^${n}$`)); await sleep(80); }
    const cnt = (await textOf(page)).match(/(\d) \/ 6/)?.[1]; T.ok('/identity step 3: at most 6 interests can be picked', Number(cnt) <= 6, cnt);
    await tap(page, /^Save and finish$/); await sleep(2000);
    const tTaken = await textOf(page); await shot(page, 'identity-username-taken-360');
    T.ok('/identity: a name taken in the meantime sends the learner back to step 1 with a clear notice and fresh names', /Someone just took that name/.test(tTaken) && pathOf(page) === '/identity', tTaken.slice(0, 240));
    await http(L.token, 'POST', '/api/me', { username: oldL });
    const names3 = await until(async () => { const n = await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) [aria-label="Name suggestions"] button')].map((b) => b.innerText.trim())); return n.length ? n : null; }, 6000);
    const pick = (names3 || []).find((n) => n !== fresh && n !== now.username) || '';
    await page.evaluate((n) => [...document.querySelectorAll('#stage main:not([aria-hidden]) [aria-label="Name suggestions"] button')].find((b) => b.innerText.trim() === n)?.click(), pick); await sleep(300);
    await tap(page, /^Continue$/); await sleep(700); await tap(page, /^Continue$/); await sleep(700); await tap(page, /^Save and finish$/); await sleep(2500);
    const dAfter = await me(D);
    T.ok('/identity: Save stores username, avatar, gender, interests on the server; adult stays false; callReady false', dAfter.username === pick && dAfter.avatar === 'a3' && dAfter.gender === 'male' && dAfter.adult === false && dAfter.callReady === false && dAfter.interests.length > 0, dAfter);
    T.info(`/identity after save -> ${pathOf(page)}`);
    await go(page, '/community', 2000); const tl = await textOf(page); await shot(page, 'call-gate-18-off-360');
    T.ok('18+ off keeps calls locked: the lobby lists "Confirm you are 18 or older" as missing and offers no Start matching', /Three quick things first/.test(tl) && /Confirm you are 18 or older/.test(tl) && !/Start matching/.test((await buttons(page)).join()), tl.slice(0, 200));
    const missing = await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) li')].map((li) => `${li.querySelector('[aria-label]')?.getAttribute('aria-label')}: ${li.innerText.trim()}`));
    T.ok('18+ off: only the 18+ line is marked Missing', missing.filter((m) => m.startsWith('Missing')).length === 1 && /18/.test(missing.find((m) => m.startsWith('Missing')) || ''), missing);
  }
  const q = page.qa; T.info(`console errors ${q.errors.length}, warnings ${q.warnings.length}, failed/4xx requests ${q.bad.length}`);
  [...new Set(q.errors)].slice(0, 12).forEach((e) => T.info('   ' + e)); [...new Set(q.bad)].slice(0, 14).forEach((e) => T.info('   ' + e));
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 800)); }

const res = T.done();
fs.writeFileSync('qa/shots-v4/screens-result.json', JSON.stringify({ at: new Date().toISOString(), rows: res.rows }, null, 1));
await browser.close();
process.exit(res.fail ? 1 : 0);
