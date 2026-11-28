// Bolo v5 QA (games) — the cases around a game: ambiguous word-order answers, quitting and re-entering, replay,
// timers under the quit sheet, the result submit failing (offline), voice games without speech services, the
// grammar badge, Rewards and Leaderboard against the server, layout at 360x740 and 412x880.
//   node qa/v5-cg-games2.mjs [section ...]      account G (CgJollyRobin)
process.env.QA_SET = 'cg';
import fs from 'node:fs';
const { Tally, account, audit, buttons, go, http, launch, openUser, pathOf, shot, sleep, tap, textOf, until } = await import('./v4-lib.mjs');
const only = process.argv.slice(2);
const T = Tally('v5-cg-games2');
const browser = await launch();
const G = await account('G');
const prog = async () => (await http(G.token, 'GET', '/api/progress')).json;
const page = await openUser(browser, G, { width: 412, height: 880, to: '/games' });
const small = await openUser(browser, G, { width: 360, height: 740, to: '/games' });
const item = (p) => p.evaluate(() => {
  const el = document.querySelector('#stage main:not([aria-hidden]) h2, #stage main:not([aria-hidden]) [aria-label="Letters to use"]'); if (!el) return null;
  let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))];
  while (f && !(f.memoizedProps && f.memoizedProps.item && f.memoizedProps.onDone)) f = f.return;
  return f ? JSON.parse(JSON.stringify(f.memoizedProps.item)) : null;
});
const clickIn = (p, sel, n) => p.evaluate((s, i) => { const b = [...document.querySelectorAll(`#stage main:not([aria-hidden]) ${s}`)][i]; if (b && !b.disabled) { b.click(); return true; } return false; }, sel, n);
const overlay = (p) => p.evaluate(() => [...document.querySelectorAll('#stage button')].some((b) => b.innerText.trim() === 'Continue' && !b.closest('main')));
const closeOverlay = async (p) => { if (await overlay(p)) { await tap(p, /^Continue$/); await sleep(600); } };
const events = (p) => p.qa.bodies.filter((b) => b.url.includes('/api/progress/event'));
const round = (p) => p.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) header [aria-label^="Round"]')?.getAttribute('aria-label') || '');
async function begin(p, id, difficulty) { await p.bringToFront(); await closeOverlay(p); await go(p, '/games', 1300); await go(p, `/quiz/${id}`, 1000); await tap(p, new RegExp(`^${difficulty}`, 'i')); await sleep(200); await tap(p, /^Start$/); return until(async () => !!(await item(p)), 15000); }
const bare = (w) => w.toLowerCase().replace(/[.,!?;:"]/g, '');
async function tiles(p, it, order) { const used = new Set(); for (const w of order) { let k = it.tiles.findIndex((x, ix) => x === w && !used.has(ix)); if (k < 0) k = it.tiles.findIndex((x, ix) => bare(x) === bare(w) && !used.has(ix)); if (k < 0) return false; used.add(k); await clickIn(p, '[aria-label="Words to use"] button', k); await sleep(50); } return true; }
async function answer(p, it, right) {
  if (it.kind === 'mcq') await clickIn(p, '[aria-label="Answers"] button', right ? it.answer : (it.answer + 1) % 4);
  else if (it.kind === 'order') { await tiles(p, it, right ? it.target : [...it.target].reverse()); await tap(p, /^Check$/); }
  await sleep(300);
}
/** Finish a whole mcq / order game with every answer right (or wrong). Returns the parsed server answer. */
async function finishGame(p, right = true, hook) {
  for (let i = 0; i < 40; i++) { const it = await item(p); if (!it) break; await answer(p, it, right); if (hook && (await buttons(p)).includes('See results')) await hook(); const m = await tap(p, /^(Next|See results)$/); await sleep(350); if (m === 'See results') break; }
  await until(async () => /XP earned|Score not saved|Saved on this phone|Nothing to save/.test(await textOf(p)), 9000); await sleep(600);
  const e = events(p); try { return JSON.parse(e[e.length - 1].body); } catch { return null; }
}
const S = {};

// ---------------------------------------------------------------- word order: other correct sentences are marked wrong
S.order = async () => {
  const ALT = {
    'Rarely have I seen such a beautiful sunset.': 'I have rarely seen such a beautiful sunset',
    'The meeting has been postponed until next week.': 'until next week the meeting has been postponed',
    'I have never been to London.': 'never have I been to London',
    'Could you tell me where the station is?': 'you could tell me where the station is',
    'Can you open the window?': 'you can open the window',
    'We go to school by bus.': 'we go by bus to school',
    'This is a big house.': 'is this a big house',
    'They are playing in the park.': 'are they playing in the park',
    'She is my best friend.': 'is she my best friend',
    'He has been waiting for an hour.': 'has he been waiting for an hour',
  };
  const seen = {};
  for (const d of ['hard', 'easy', 'medium', 'hard', 'easy', 'medium']) {
    if (Object.keys(seen).length >= 5) break;
    await begin(page, 'rearrange', d);
    for (let i = 0; i < 6; i++) {
      const it = await item(page); if (!it) break;
      const alt = ALT[it.sentence];
      if (alt && !seen[it.sentence]) {
        const ok = await tiles(page, it, alt.split(' ')); await tap(page, /^Check$/); await sleep(350);
        const verdict = await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) [role=status]')?.innerText.replace(/\s+/g, ' ') || '');
        seen[it.sentence] = { alt, tilesFound: ok, verdict: verdict.slice(0, 120), tilesShown: it.tiles.join(' / ') };
        if (Object.keys(seen).length === 1) await shot(page, 'games-order-valid-sentence-marked-wrong-412');
      } else { await tiles(page, it, it.target); await tap(page, /^Check$/); await sleep(300); }
      const m = await tap(page, /^(Next|See results)$/); await sleep(350); if (m === 'See results') break;
    }
    await sleep(2500); await closeOverlay(page);
  }
  // After the C5-09 fix a tile keeps the capital letter and the final mark of its word. So either the other order is
  // still a real sentence with those tiles (it starts with the always-capital "I") and must be accepted, or the tiles
  // themselves rule it out: the first word of the bank sentence is the only tile that can start a sentence and its
  // last word carries the final mark, so the other order is visibly not a sentence ("are They playing in the park.").
  const STILL_VALID = ['Rarely have I seen such a beautiful sunset.'];
  for (const [s, r] of Object.entries(seen)) {
    const shown = r.tilesShown.split(' / '); const words = s.split(' ');
    if (STILL_VALID.includes(s)) T.ok(`word order: "${r.alt}" (also correct English; bank sentence "${s}") is accepted`, /Correct/.test(r.verdict), `[${r.tilesShown}] -> "${r.verdict}"`);
    else T.ok(`word order: "${r.alt}" can no longer be mistaken for the answer to "${s}": the tiles keep the capital letter ("${words[0]}") and the final mark ("${words[words.length - 1]}")`, shown.includes(words[0]) && shown.includes(words[words.length - 1]) && /[.?!]$/.test(words[words.length - 1]), `[${r.tilesShown}] -> "${r.verdict}"`);
  }
  if (!Object.keys(seen).length) T.na('word order: alternative correct sentences', 'none of the watched sentences came up in 6 games');
};

// ---------------------------------------------------------------- quit mid-game (Back), re-enter, replay
S.quit = async () => {
  const b0 = await prog(); const e0 = events(page).length;
  await begin(page, 'vocab', 'easy');
  for (let i = 0; i < 3; i++) { await answer(page, await item(page), true); await tap(page, /^Next$/); await sleep(350); }
  T.ok('mid-game: the header shows round 4 of 8', /Round 4 of 8/.test(await round(page)), await round(page));
  await tap(page, /^Back$/); await sleep(600);
  T.ok('in-app Back mid-game: "Quit this game?" sheet', /Quit this game\?/.test(await textOf(page)));
  await shot(page, 'games-quit-sheet-412');
  await tap(page, /^Keep playing$/); await sleep(500);
  T.ok('Keep playing: still on round 4 with the same question', /Round 4 of 8/.test(await round(page)), await round(page));
  await page.goBack(); await sleep(1300);
  const where = pathOf(page);
  T.info(`browser Back mid-game (no confirm sheet): now on ${where}: "${(await textOf(page)).slice(0, 70)}"`);
  await page.goForward(); await sleep(1300);
  const t = await textOf(page);
  T.ok('browser Back mid-game then Forward (re-enter): a clean setup screen, not a half-played game', /Difficulty/.test(t) && /Start/.test((await buttons(page)).join('|')), t.slice(0, 100));
  await begin(page, 'vocab', 'easy');
  T.ok('re-entered game starts at round 1 of 8', /Round 1 of 8/.test(await round(page)), await round(page));
  const r1 = await finishGame(page, true); const t1 = await textOf(page);
  T.ok('re-entered game: only the new game is scored (8 / 8, one event, +32 XP or what the cap leaves)', /8 \/ 8/.test(t1) && events(page).length - e0 === 1 && r1.gained === Math.min(32, 600 - b0.todayXp), { gained: r1?.gained, events: events(page).length - e0, today: b0.todayXp });
  await sleep(2200); await closeOverlay(page);
  // replay
  const first = await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) ol > li')].map((li) => li.innerText.split('\n')[0]).join('|'));
  const e1 = events(page).length; const b1 = await prog();
  await tap(page, /^Play again$/); const ok = await until(async () => !!(await item(page)), 15000);
  T.ok('Play again: a new game starts at round 1', !!ok && /Round 1 of 8/.test(await round(page)), await round(page));
  const r2 = await finishGame(page, false); await sleep(800);
  const second = await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) ol > li')].map((li) => li.innerText.split('\n')[0]).join('|'));
  const b2 = await prog(); const t2 = await textOf(page);
  T.ok('replay (all wrong): 0 / 8, +0 XP, its own single event, stats +1 game', /0 \/ 8/.test(t2) && r2.gained === 0 && events(page).length - e1 === 1 && b2.stats.quizzes - b1.stats.quizzes === 1 && b2.xp === b1.xp, { gained: r2?.gained, t: t2.slice(0, 120) });
  T.ok('replay: the questions are a new draw (not the same 8 in the same order)', first !== second, second.slice(0, 80));
  await shot(page, 'games-result-all-wrong-412'); T.info('result (all wrong) audit 412: ' + JSON.stringify(await audit(page)));
};

// ---------------------------------------------------------------- timer under the quit sheet
S.timer = async () => {
  await begin(small, 'rapid', 'easy'); const t0 = Date.now();
  await sleep(1500); await tap(small, /^Back$/); await sleep(500);
  const sheetOpen = /Quit this game\?/.test(await textOf(small));
  await sleep(8500);
  await shot(small, 'games-timer-ran-out-under-quit-sheet-360');
  await tap(small, /^Keep playing$/); await sleep(600);
  const t = await textOf(small);
  T.ok('rapid fire: the 8 s countdown waits while the "Quit this game?" sheet is open (deciding to keep playing must not cost the question)', sheetOpen && !/Out of time/.test(t), `sheet open ${sheetOpen}; ${((Date.now() - t0) / 1000).toFixed(1)} s after the round began the round shows: "${t.slice(0, 140)}"`);
  await tap(small, /^Back$/); await sleep(400); await tap(small, /^Quit$/); await sleep(900);
};

// ---------------------------------------------------------------- the result submit fails (offline at the last question)
S.offline = async () => {
  const b0 = await prog(); const e0 = events(page).length;
  await begin(page, 'grammar', 'easy');
  const r = await finishGame(page, true, async () => { await page.setOfflineMode(true); });
  await sleep(1500);
  const t = await textOf(page); const btn = await buttons(page);
  await shot(page, 'games-offline-result-412'); T.info('offline result audit 412: ' + JSON.stringify(await audit(page)));
  T.ok('offline at the last question: the result says the score is saved on this phone and will be sent later; no XP is shown (nothing invented)', /Saved on this phone/.test(t) && /8 \/ 8/.test(t) && !/XP earned/.test(t), t.slice(0, 260));
  await page.setOfflineMode(false); await sleep(6000);
  const t2 = await textOf(page); const b1 = await prog();
  T.info(`offline result, 6 s after the network came back: "${t2.slice(0, 200)}" buttons: ${btn.join(' | ')}`);
  T.ok('back online: the finished 8/8 game can still be saved (automatic retry or a "Try again" on the result)', b1.stats.quizzes - b0.stats.quizzes === 1 || /Try again|Retry|Save/i.test((await buttons(page)).join('|')), `server stats unchanged (quizzes +${b1.stats.quizzes - b0.stats.quizzes}, xp +${b1.xp - b0.xp}); the only actions are: ${(await buttons(page)).join(' | ')}`);
  // offline when the game starts, online when it ends: no ticket
  await go(page, '/games', 1300); await go(page, '/quiz/grammar', 1000); await tap(page, /^Easy/i); await page.setOfflineMode(true); await tap(page, /^Start$/); await until(async () => !!(await item(page)), 15000);
  await sleep(600); await page.setOfflineMode(false);
  const r2 = await finishGame(page, true); await sleep(800); const t3 = await textOf(page);
  await shot(page, 'games-no-ticket-result-412');
  T.ok('offline at the start, online at the end: honest "no XP, could not be registered" note, gained 0, no medal', r2 && r2.gained === 0 && r2.reason === 'NO_TICKET' && /could not be registered/.test(t3) && !/medal Added/.test(t3), `${JSON.stringify({ gained: r2?.gained, reason: r2?.reason })} ${t3.slice(0, 200)}`);
};

// ---------------------------------------------------------------- voice games without speech-to-text / coach
S.voice = async () => {
  for (const [id, p] of [['picture', small], ['storytelling', page]]) {
    const b0 = await prog(); const e0 = events(p).length;
    await go(p, `/quiz/${id}`, 1000); await shot(p, `games-${id}-setup-${p.viewport().width}`); T.info(`${id} setup audit: ` + JSON.stringify(await audit(p)));
    await tap(p, /^Easy/i); await tap(p, /^Start$/); await until(async () => /Start speaking/.test((await buttons(p)).join('|')), 10000);
    await shot(p, `games-${id}-round-${p.viewport().width}`); T.info(`${id} round audit: ` + JSON.stringify(await audit(p)));
    let honest = true; const notes = [];
    for (let i = 0; i < 2; i++) {
      await tap(p, /^Start speaking$/); await sleep(2200); await tap(p, /^I am done$/);
      const res = await until(async () => { const t = await textOf(p); return /could not turn your voice into text|did not hear anything|Not judged|score/i.test(t) && !/One moment|Writing down/.test(t) ? t : null; }, 30000, 250);
      notes.push((res || '').match(/We could not[^.]*\.|We did not hear[^.]*\.|Not judged[^.]*\./)?.[0] || (res || 'nothing').slice(0, 80));
      if (!res || !/could not turn your voice into text|did not hear anything/.test(res)) honest = false;
      if (!(await tap(p, /^Skip this one$/))) { honest = false; break; } await sleep(700);
    }
    await sleep(1200); const t = await textOf(p); const b1 = await prog();
    await shot(p, `games-${id}-result-nothing-${p.viewport().width}`);
    T.ok(`${id} without speech-to-text: honest note each round, skip only, result "Nothing to save", no event, no XP`, honest && /Nothing to save/.test(t) && events(p).length === e0 && b1.xp === b0.xp && b1.stats.quizzes === b0.stats.quizzes, `${notes.join(' | ')} || ${t.slice(0, 160)}`);
  }
  // transcript stubbed, coach still down: must be "Not judged", no XP
  {
    const sp = await openUser(browser, G, { width: 360, height: 740, to: '/quiz/daily' });
    await sp.setRequestInterception(true);
    sp.on('request', (r) => { if (r.url().includes('/api/stt')) r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: Array(60).fill('banana').join(' ') }) }); else r.continue(); });
    const b0 = await prog();
    await tap(sp, /^Hard/i); await tap(sp, /^Start$/); await until(async () => /Start speaking/.test((await buttons(sp)).join('|')), 10000);
    await tap(sp, /^Start speaking$/); await sleep(2200); await tap(sp, /^I am done$/);
    const res = await until(async () => { const t = await textOf(sp); return /Not judged|could not turn|score/i.test(t) && !/One moment|Writing down|listening back/.test(t) ? t : null; }, 40000, 300);
    await shot(sp, 'games-daily-not-judged-360'); T.info('daily not-judged audit 360: ' + JSON.stringify(await audit(sp)));
    await tap(sp, /^See results$/); await sleep(2000); const t = await textOf(sp); const b1 = await prog();
    await shot(sp, 'games-daily-not-judged-result-360');
    T.ok('daily challenge, transcript stubbed (60 x "banana"), coach unreachable: "Not judged", no score, no XP, no event, not marked done', /Not judged/.test(res || '') && /Not judged/.test(t) && b1.xp === b0.xp && b1.stats.quizzes === b0.stats.quizzes && sp.qa.bodies.filter((b) => b.url.includes('/api/progress/event')).length === 0 && (await sp.evaluate(() => localStorage.getItem('bolo-games-daily-done'))) === null, `${(res || '').slice(0, 120)} || ${t.slice(0, 160)}`);
    await go(sp, '/games', 1200); const hub = await textOf(sp);
    T.ok('games hub after an unjudged daily challenge: still offered as "Today / Start", not "Done today"', !/Done today/.test(hub), (hub.match(/Daily Speaking Challenge.{0,90}/) || [''])[0]);
    await sp.qa.ctx.close();
  }
  // transcript AND coach stubbed (scoring maths only): 80 then 40 on hard -> 1 / 2, +9 XP, no medal
  {
    const sp = await openUser(browser, G, { width: 412, height: 880, to: '/quiz/storytelling' });
    let n = 0; await sp.setRequestInterception(true);
    sp.on('request', (r) => {
      if (r.url().includes('/api/stt')) r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: 'Then the dog sat next to my desk and everyone in the class started to laugh' }) });
      else if (r.url().includes('/api/generate')) { n++; r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { score: n === 1 ? 80 : 40, good: 'You kept the story going.', improve: 'Add one more detail.', better: 'The dog sat quietly beside my desk.' } }) }); }
      else r.continue();
    });
    const b0 = await prog();
    await tap(sp, /^Hard/i); await tap(sp, /^Start$/); await until(async () => /Start speaking/.test((await buttons(sp)).join('|')), 10000);
    const scores = [];
    for (let i = 0; i < 2; i++) {
      await tap(sp, /^Start speaking$/); await sleep(2200); await tap(sp, /^I am done$/);
      const res = await until(async () => { const t = await textOf(sp); return /counts as a win|Not judged|could not turn/.test(t) ? t : null; }, 30000, 300);
      scores.push((res || '').match(/Well spoken|Good try|Not judged/)?.[0]); if (i === 0) await shot(sp, 'games-story-judged-stub-412');
      await tap(sp, /^(Next|See results)$/); await sleep(700);
    }
    await sleep(2500); if (await overlay(sp)) { await tap(sp, /^Continue$/); await sleep(500); }
    const t = await textOf(sp); const b1 = await prog(); const e = sp.qa.bodies.filter((b) => b.url.includes('/api/progress/event')); let r = null; try { r = JSON.parse(e[e.length - 1].body); } catch { /* none */ }
    const want = Math.min(9, 600 - b0.todayXp);
    T.ok(`storytelling hard, transcript and coach both stubbed (80, 40): "Well spoken" then "Good try", result 1 / 2, +${want} XP as the server says, no medal`, scores.join() === 'Well spoken,Good try' && /1 \/ 2/.test(t) && r?.gained === want && new RegExp(`XP earned \\+\\s*${want}\\b`).test(t) && !r?.medal, `${scores.join()} ${JSON.stringify({ gained: r?.gained, medal: r?.medal })} ${t.slice(0, 140)}`);
    await sp.qa.ctx.close();
  }
};

// ---------------------------------------------------------------- grammar badge (10 grammar results of 80 % or more), Rewards, Leaderboard
S.badge = async () => {
  let got = null; let runs = 0; let overlayText = '';
  // a badge is given once: on an account that already has it (a second run) there is nothing left to arrive
  const had = (await prog()).badges.some((b) => b.id === 'grammar');
  if (had) T.na('grammar badge arrives after enough 80 %+ grammar results', 'this account already has the Grammar badge (earned in an earlier run); the Rewards and hub checks below still read it');
  for (; runs < 12 && !got && !had; runs++) {
    await begin(small, 'complete', 'easy');
    const r = await finishGame(small, true);
    if (r?.newBadges?.length) {
      got = r; await sleep(2200); const ov = await overlay(small);
      overlayText = await small.evaluate(() => document.querySelector('#stage').innerText.replace(/\s+/g, ' ').slice(-160));
      await shot(small, 'games-badge-celebration-360'); if (ov) { await tap(small, /^Continue$/); await sleep(700); }
      const t = await textOf(small); await shot(small, 'games-badge-result-360');
      T.ok('grammar badge: the result screen names the new badge', /New badge/.test(t) && /Grammar/.test(t), `${t.slice(0, 200)} || overlay: ${overlayText}`);
    } else { await sleep(1900); await closeOverlay(small); }
  }
  const pr = await prog();
  if (!had) T.ok(`grammar badge arrives after enough 80 %+ grammar results (${runs} more perfect games here)`, !!got && got.newBadges.includes('grammar') && pr.badges.some((b) => b.id === 'grammar'), JSON.stringify({ newBadges: got?.newBadges, badges: pr.badges.map((b) => b.id) }));
  for (const p of [small, page]) {
    const w = p.viewport().width; await closeOverlay(p);
    await go(p, '/rewards', 1800); const t = await textOf(p); await shot(p, `rewards-top-${w}`);
    T.ok(`rewards @${w}: medal counts equal the server`, ['Bronze', 'Silver', 'Gold', 'Platinum'].every((m) => new RegExp(`\\b${pr.medals[m.toLowerCase()]} ${m}\\b`).test(t)), `${JSON.stringify(pr.medals)} | ${(t.match(/Medals.{0,160}/) || [''])[0]}`);
    T.ok(`rewards @${w}: Grammar badge shown as earned, "${pr.badges.length} of 6"`, new RegExp(`${pr.badges.length} of 6`).test(t) && /Grammar Earned/.test(t), (t.match(/Badges.{0,220}/) || [''])[0]);
    T.ok(`rewards @${w}: level, XP and quiz accuracy equal the server`, t.includes(`${pr.into} / ${pr.need} XP to level ${pr.level + 1}`) && t.includes(`${pr.xp.toLocaleString()} XP`) && t.includes(`${Math.round((pr.stats.quizCorrect / pr.stats.quizTotal) * 100)} % Quiz accuracy over ${pr.stats.quizzes} games`), (t.match(/Your numbers.{0,160}/) || [''])[0]);
    const a = await audit(p); T.ok(`rewards @${w}: layout clean`, !a.hscroll.length && !a.offscreen.length && !a.clipped.length && !a.small.length, JSON.stringify({ ...a, nav: undefined }));
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400); await shot(p, `rewards-bottom-${w}`);
    await go(p, '/games', 1500); const hub = await textOf(p); await shot(p, `games-hub-${w}`);
    const medals = Object.values(pr.medals).reduce((x, y) => x + y, 0);
    T.ok(`games hub @${w}: level, XP, medal and badge counts equal the server`, hub.includes(`${pr.into} / ${pr.need} XP`) && hub.includes(`${pr.xp} XP in total`) && hub.includes(`${medals} medals · ${pr.badges.length} badge`), hub.slice(0, 300));
    const ah = await audit(p); T.ok(`games hub @${w}: layout clean`, !ah.hscroll.length && !ah.offscreen.length && !ah.clipped.length && !ah.small.length && !ah.underNav.length, JSON.stringify({ ...ah, nav: undefined }));
  }
};
S.board = async () => {
  // rank moves when XP is earned: a second account (F) is compared with G before and after G or F plays
  const F = await account('C');   // an account far from the daily XP cap, so its rank can still move
  const lb = async (u, range) => (await http(u.token, 'GET', `/api/leaderboard?range=${range}`)).json;
  const pf = await openUser(browser, F, { width: 360, height: 740, to: '/leaderboard' });
  for (const range of ['week', 'all']) {
    await tap(pf, range === 'week' ? /^This week$/ : /^All time$/); await sleep(1500);
    const api = await lb(F, range); const t = await textOf(pf); await shot(pf, `leaderboard-${range}-360`);
    const missing = api.top.filter((r) => !new RegExp(`#?${r.rank}\\s+(?:\\S\\s+)?${r.username}(?: · You(?:r rank)?| You)?\\s+Level ${r.level}\\s+${r.xp.toLocaleString()}\\s*XP`).test(t)).map((r) => `${r.rank} ${r.username} ${r.xp}`);
    T.ok(`leaderboard ${range} @360: all ${api.top.length} server rows on screen with rank, username, level, XP; my row marked`, missing.length === 0 && /· You| You Level/.test(t) === !!api.me, { missing, me: api.me, text: t.slice(0, 200) });
    const a = await audit(pf); T.ok(`leaderboard ${range} @360: layout clean`, !a.hscroll.length && !a.offscreen.length && !a.clipped.length && !a.small.length, JSON.stringify({ ...a, nav: undefined }));
  }
  const before = await lb(F, 'week'); const pb = (await http(F.token, 'GET', '/api/progress')).json;
  await go(pf, '/quiz/meaning', 1000); await tap(pf, /^Hard/i); await tap(pf, /^Start$/); await until(async () => !!(await item(pf)), 12000);
  const r = await finishGame(pf, true); await sleep(2200); await closeOverlay(pf);
  await go(pf, '/leaderboard', 2200); const after = await lb(F, 'week'); const t = await textOf(pf); await shot(pf, 'leaderboard-after-game-360');
  T.ok(`leaderboard updates after a game: my weekly XP ${before.me?.xp} -> ${after.me?.xp} (+${r?.gained}), rank ${before.me?.rank} -> ${after.me?.rank}; the screen shows the new row`, after.me.xp - before.me.xp === r.gained && new RegExp(`#?${after.me.rank}\\s+(?:\\S\\s+)?${F.username}(?: · You(?:r rank)?| You)\\s+Level ${after.me.level}\\s+${after.me.xp.toLocaleString()}\\s*XP`).test(t), { gained: r?.gained, today: pb.todayXp, text: t.slice(0, 260) });
  const pw = await openUser(browser, F, { width: 412, height: 880, to: '/leaderboard' }); await sleep(1500); await shot(pw, 'leaderboard-week-412');
  const a = await audit(pw); T.ok('leaderboard @412: layout clean', !a.hscroll.length && !a.offscreen.length && !a.clipped.length && !a.small.length, JSON.stringify({ ...a, nav: undefined }));
  await pf.setOfflineMode(true); await tap(pf, /^All time$/); await sleep(2500); const off = await textOf(pf); await shot(pf, 'leaderboard-offline-360');
  T.ok('leaderboard offline: says "Your phone is offline" (not a server or account problem) with Try again, which works when back online', /Your phone is offline/.test(off) && /Try again/.test((await buttons(pf)).join('|')), off.slice(0, 160));
  await pf.setOfflineMode(false); await tap(pf, /^Try again$/); await sleep(2000); T.ok('leaderboard: Try again loads the list', /Level \d/.test(await textOf(pf)), (await textOf(pf)).slice(0, 120));
  await pf.qa.ctx.close(); await pw.qa.ctx.close();
};

for (const [name, fn] of Object.entries(S)) {
  if (only.length && !only.includes(name)) continue;
  T.info(`==== ${name}`);
  try { await fn(); } catch (e) { T.ok(`${name}: section ran to the end`, false, String(e.stack || e).slice(0, 500)); try { await page.setOfflineMode(false); } catch { /* closed */ } }
}
for (const p of [page, small]) { const errs = [...new Set(p.qa.errors)].filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR|503/.test(e)); T.ok(`console @${p.viewport().width}: no page errors`, errs.length === 0, errs.slice(0, 4).join(' ## ')); T.info(`@${p.viewport().width} 4xx/failed: ${[...new Set(p.qa.bad)].slice(0, 6).join(' ## ')}`); }
const res = T.done();
fs.writeFileSync('qa/shots-v5/cg-games2.json', JSON.stringify({ at: new Date().toISOString(), rows: res.rows }, null, 1));
await browser.close();
process.exit(res.fail ? 1 : 0);
