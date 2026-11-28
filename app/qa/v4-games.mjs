// Bolo v4 — games: one full game per engine in a real browser, XP / medals cross-checked against GET /api/progress.
// Needs the dev stack. Run from the app folder:  node qa/v4-games.mjs
// Correct answers are read from the round's own React props (dev build), so the script can choose to be right or wrong.
import fs from 'node:fs';
import { PEOPLE, Tally, account, audit, buttons, go, http, launch, openUser, pathOf, shot, sleep, tap, textOf, until } from './v4-lib.mjs';

const T = Tally('v4-games');
const browser = await launch();
const G = await account('G');
const prog = async () => (await http(G.token, 'GET', '/api/progress')).json;
const page = await openUser(browser, G, { width: 412, height: 880, to: '/games' });
const small = await openUser(browser, G, { width: 360, height: 740, to: '/games' });
const MULT = { easy: 4, medium: 6, hard: 9 };
const medalFor = (c, t, d) => (t < 5 ? null : c / t >= 1 && d === 'hard' ? 'platinum' : c / t >= 0.9 ? 'gold' : c / t >= 0.75 ? 'silver' : c / t >= 0.6 ? 'bronze' : null);

/** The current round's item, straight from the component props. */
const item = (p) => p.evaluate(() => {
  const el = document.querySelector('#stage main:not([aria-hidden]) h2, #stage main:not([aria-hidden]) [aria-label="Letters to use"]'); if (!el) return null;
  let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))];
  while (f && !(f.memoizedProps && f.memoizedProps.item && f.memoizedProps.onDone)) f = f.return;
  return f ? JSON.parse(JSON.stringify(f.memoizedProps.item)) : null;
});
const clickIn = (p, sel, n) => p.evaluate((s, i) => { const b = [...document.querySelectorAll(`#stage main:not([aria-hidden]) ${s}`)][i]; if (b && !b.disabled) { b.click(); return true; } return false; }, sel, n);
const roundLabel = (p) => p.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) header [aria-label^="Round"]')?.getAttribute('aria-label') || '');

const overlay = (p) => p.evaluate(() => [...document.querySelectorAll('#stage button')].some((b) => b.innerText.trim() === 'Continue' && !b.closest('main')));
async function begin(p, id, difficulty) {
  await p.bringToFront();                                       // a hidden tab gets no speech / animation callbacks, so listening clips never start there
  if (await overlay(p)) { await tap(p, /^Continue$/); await sleep(500); }
  await go(p, `/quiz/${id}`, 1200);
  await tap(p, new RegExp(`^${difficulty}`, 'i')); await sleep(250);
  await tap(p, /^Start$/);
  return until(async () => !!(await item(p)), 12000);
}

/** Play one whole game. `plan(i)` says what to do in round i: 'right' | 'wrong' | 'timeout'. Returns the facts. */
async function play(p, id, difficulty, plan, name) {
  const before = await prog();
  if (!(await begin(p, id, difficulty))) { T.ok(`${name}: the first round appears`, false, (await textOf(p)).slice(0, 160)); return null; }
  let correct = 0; let total = 0; const seen = []; let feedbackOk = true; let i = 0; const notes = [];
  for (;; i++) {
    const it = await item(p); if (!it) break;
    const want = plan(i); total++;
    if (i === 0) { await shot(p, `game-${id}-round1-${p.viewport().width}`); notes.push('round1 audit: ' + JSON.stringify(await audit(p))); }
    if (it.kind === 'mcq' || it.kind === 'listen') {
      seen.push(it.q);
      if (it.kind === 'listen') { const ready = await until(async () => /Now answer/.test(await textOf(p)), 12000); if (i === 0) notes.push('listen card: ' + (await textOf(p)).slice(0, 140) + (ready ? '' : ' [answers never unlocked in 12 s]')); }
      if (want === 'timeout') { await until(async () => /Out of time/.test(await textOf(p)), 14000); if (!/Out of time/.test(await textOf(p))) feedbackOk = false; }
      else { const n = want === 'right' ? it.answer : (it.answer + 1) % it.options.length; await clickIn(p, '[aria-label="Answers"] button', n); await sleep(350); const t = await textOf(p); if (want === 'right' ? !/Correct/.test(t) : !/Not quite/.test(t)) { feedbackOk = false; notes.push(`feedback wrong in round ${i + 1}: ${t.slice(0, 120)}`); } }
      if (want === 'right') correct++;
    } else if (it.kind === 'order') {
      const order = want === 'right' ? it.target : [...it.target].reverse(); const used = new Set();
      for (const w of order) { const k = it.tiles.findIndex((x, ix) => x === w && !used.has(ix)); used.add(k); await clickIn(p, '[aria-label="Words to use"] button', k); await sleep(60); }
      await tap(p, /^Check$/); await sleep(350); const t = await textOf(p);
      const really = order.join(' ') === it.target.join(' ');
      if (really ? !/Correct/.test(t) : !/Not quite/.test(t)) { feedbackOk = false; notes.push(`feedback wrong in round ${i + 1}: ${t.slice(0, 120)}`); }
      if (really) correct++;
    } else if (it.kind === 'spell') {
      const letters = want === 'right' ? it.letters : [...it.letters].reverse(); const used = new Set();
      for (const w of letters) { const k = it.tiles.findIndex((x, ix) => x === w && !used.has(ix)); used.add(k); await clickIn(p, '[aria-label="Letters to use"] button', k); await sleep(60); }
      await tap(p, /^Check$/); await sleep(350); const t = await textOf(p);
      const really = letters.join('') === it.word;
      if (really ? !/Correct/.test(t) : !/Not quite/.test(t)) { feedbackOk = false; notes.push(`feedback wrong in round ${i + 1}: ${t.slice(0, 120)}`); }
      if (really) correct++;
    } else break;
    if (i === 1) await shot(p, `game-${id}-feedback-${p.viewport().width}`);
    const more = await tap(p, /^(Next|See results)$/); await sleep(450);
    if (more === 'See results') break;
    if (!more) { notes.push('feedback: no Next button in round ' + (i + 1) + ': ' + (await textOf(p)).slice(0, 140)); feedbackOk = false; break; }   // never loop for ever on a round that cannot be answered
  }
  const saved = await until(async () => /XP earned|Score not saved|Saved on this phone|Nothing to save/.test(await textOf(p)), 8000);
  await sleep(2200);
  // a medal opens the global celebration overlay ~1.4 s after the result; close it the way a learner does
  if (await overlay(p)) { await shot(p, `game-${id}-celebration-${p.viewport().width}`); await tap(p, /^Continue$/); await sleep(700); }
  const t = await textOf(p); const after = await prog();
  const local = await p.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1')).state.xp);
  T.ok(`${name}: XP in the app (local store ${local}) equals the server total after the celebration is closed`, local === after.xp, { local, server: after.xp });
  await shot(p, `game-${id}-result-${p.viewport().width}`);
  const raw = correct * MULT[difficulty]; const want = Math.max(0, Math.min(raw, 600 - before.todayXp)); const medal = medalFor(correct, total, difficulty);
  const shown = Number((t.match(/XP earned \+\s*(\d+)/) || [])[1] ?? NaN);
  T.ok(`${name}: right/wrong feedback after every answer`, feedbackOk, notes.filter((n) => n.startsWith('feedback')).join(' | '));
  T.ok(`${name}: result screen shows ${correct} of ${total}`, new RegExp(`${correct}\\s*(of|/)\\s*${total}`).test(t), t.slice(0, 160));
  T.ok(`${name}: server XP = correct x ${MULT[difficulty]} = ${raw}${want !== raw ? ` (daily cap leaves ${want})` : ''}; screen shows +${shown}`, after.xp - before.xp === want && shown === want, { serverDelta: after.xp - before.xp, shown, want });
  T.ok(`${name}: medal ${medal} (${Math.round((correct / total) * 100)}% on ${difficulty})`, (medal ? after.medals[medal] - before.medals[medal] === 1 && new RegExp(`${medal} medal`, 'i').test(t) : JSON.stringify(after.medals) === JSON.stringify(before.medals) && !/(Bronze|Silver|Gold|Platinum) medal/.test(t)), { before: before.medals, after: after.medals, text: (t.match(/\w+ medal/i) || [])[0] });
  T.ok(`${name}: stats moved by exactly one game (quizzes +1, correct +${correct}, total +${total})`, after.stats.quizzes - before.stats.quizzes === 1 && after.stats.quizCorrect - before.stats.quizCorrect === correct && after.stats.quizTotal - before.stats.quizTotal === total, after.stats);
  const review = await p.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) [role=img][aria-label="Correct"], #stage main:not([aria-hidden]) [role=img][aria-label="Wrong"], #stage main:not([aria-hidden]) [role=img][aria-label="Skipped"]')].map((x) => x.getAttribute('aria-label')));
  T.ok(`${name}: review list has ${total} rows with ${correct} marked correct`, review.length === total && review.filter((x) => x === 'Correct').length === correct, review.join(','));
  notes.filter((n) => !n.startsWith('feedback')).forEach((n) => T.info(`${name} ${n}`));
  T.info(`${name} result audit: ` + JSON.stringify(await audit(p)));
  return { before, after, correct, total, t, seen, saved };
}

try {
  // ------------------------------------------------------------- hub
  await shot(page, 'games-hub-412'); await shot(small, 'games-hub-360');
  T.info('games hub audit 412: ' + JSON.stringify(await audit(page))); T.info('games hub audit 360: ' + JSON.stringify(await audit(small)));
  const hub = await textOf(page);
  T.ok('games hub lists the quiz games', ['Grammar Quiz', 'Rapid-Fire', 'Listen & Answer', 'Sentence Rearrangement', 'Spell the Word', 'Pronunciation Challenge', 'Daily Speaking Challenge'].every((x) => hub.includes(x)), hub.slice(0, 200));
  await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400); await shot(page, 'games-hub-bottom-412');

  // ------------------------------------------------------------- 1. mcq: grammar, easy, all right
  const g1 = await play(page, 'grammar', 'easy', () => 'right', 'mcq /quiz/grammar easy 8/8');
  if (g1) {
    // no double XP: re-render, back, refresh
    const a0 = g1.after;
    await page.reload({ waitUntil: 'networkidle2' }); await sleep(1500);
    T.ok('no double XP: refresh on the result screen returns to the setup screen', /Difficulty/.test(await textOf(page)), (await textOf(page)).slice(0, 80));
    await page.goBack(); await sleep(800); await page.goForward(); await sleep(800);
    const a1 = await prog();
    T.ok('no double XP after refresh / back / forward', a1.xp === a0.xp && a1.stats.quizzes === a0.stats.quizzes && JSON.stringify(a1.medals) === JSON.stringify(a0.medals), [a0.xp, a1.xp]);
    const events = page.qa.bodies.filter((b) => b.url.includes('/api/progress/event')).length;
    T.ok('exactly one /api/progress/event was sent for the finished game', events === 1, events);
  }

  // ------------------------------------------------------------- quit mid-game
  {
    const b0 = await prog(); const n0 = page.qa.bodies.filter((b) => b.url.includes('/api/progress/event')).length;
    await begin(page, 'grammar', 'medium');
    for (let i = 0; i < 3; i++) { const it = await item(page); await clickIn(page, '[aria-label="Answers"] button', it.answer); await sleep(300); await tap(page, /^Next$/); await sleep(400); }
    await tap(page, /^Back$/); await sleep(600);
    const sheet = await textOf(page); await shot(page, 'game-quit-sheet-412');
    T.ok('quit mid-game: a confirm sheet says nothing is saved', /Quit this game\?|no XP is earned for an unfinished game/.test(sheet), sheet.slice(-200));
    await tap(page, /^Quit$/); await sleep(1200);
    const b1 = await prog(); const n1 = page.qa.bodies.filter((b) => b.url.includes('/api/progress/event')).length;
    T.ok('quit mid-game: lands on /games, no event sent, XP and stats unchanged', pathOf(page) === '/games' && n1 === n0 && b1.xp === b0.xp && b1.stats.quizzes === b0.stats.quizzes, { path: pathOf(page), events: n1 - n0, xp: [b0.xp, b1.xp] });
    // leaving through the browser Back button instead of the in-app arrow
    await begin(page, 'grammar', 'medium'); const it = await item(page); await clickIn(page, '[aria-label="Answers"] button', it.answer); await sleep(300);
    await page.goBack(); await sleep(1200);
    const b2 = await prog();
    T.ok('browser/Android Back mid-game: no XP', b2.xp === b1.xp, [b1.xp, b2.xp]);
    T.info(`after hardware Back mid-game the app is on ${pathOf(page)}: "${(await textOf(page)).slice(0, 80)}"`);
  }

  // ------------------------------------------------------------- 2. timed mcq: rapid, hard, 9 right / 2 wrong / 1 timeout
  await play(small, 'rapid', 'hard', (i) => (i === 3 ? 'timeout' : i === 5 || i === 8 ? 'wrong' : 'right'), 'timed mcq /quiz/rapid hard 9/12 (360x740)');
  // ------------------------------------------------------------- 3. listen, medium, 4 of 6
  const ttsBefore = page.qa.bodies.filter((b) => b.url.includes('/api/tts')).length;
  await play(page, 'listen', 'medium', (i) => (i < 4 ? 'right' : 'wrong'), 'listen /quiz/listen medium 4/6');
  const tts = page.qa.bodies.filter((b) => b.url.includes('/api/tts')).slice(ttsBefore);
  T.info(`listen: ${tts.length} /api/tts calls, statuses ${[...new Set(tts.map((b) => b.status))].join(',')} (no Mithi server locally)`);
  T.na('listen: the clip is really audible and matches the question', 'no Mithi TTS server locally; /api/tts fails and the page falls back to the browser voice, which a headless run cannot hear');
  // ------------------------------------------------------------- 4. order, medium, 5 of 6
  await play(small, 'rearrange', 'medium', (i) => (i === 2 ? 'wrong' : 'right'), 'order /quiz/rearrange medium 5/6 (360x740)');
  // ------------------------------------------------------------- 5. spell, hard, 6 of 6 -> platinum
  await play(page, 'spell', 'hard', () => 'right', 'spell /quiz/spell hard 6/6');
  // ------------------------------------------------------------- 5b. everything wrong -> 0 XP, no medal
  await play(small, 'vocab', 'easy', () => 'wrong', 'mcq /quiz/vocab easy 0/8 (360x740)');

  // ------------------------------------------------------------- 6. say: pronunciation without speech-to-text
  {
    const b0 = await prog();
    await go(page, '/quiz/pronounce', 1000); await shot(page, 'game-pronounce-setup-412'); await tap(page, /^Easy/i); await tap(page, /^Start$/); await until(async () => !!(await item(page)), 8000);
    await shot(page, 'game-pronounce-round-412');
    let honest = true; let rounds = 0; const texts = [];
    for (let i = 0; i < 6; i++) {
      await tap(page, /^Record$/);
      // round 1: wait (the fake mic tone is not taken as speech); later rounds: press "Done speaking" so a clip is really sent to /api/stt
      if (i > 0) { await sleep(1800); await tap(page, /^Done speaking$/); }
      const res = await until(async () => { const t = await textOf(page); return /could not turn your voice into text|did not hear anything|microphone is blocked|% or more counts as correct/.test(t) ? t : null; }, 30000, 250);
      texts.push((res || await textOf(page)).slice(0, 200));
      if (!res || /We heard/.test(res)) honest = false;
      if (i === 0) await shot(page, 'game-pronounce-silent-412'); if (i === 1) await shot(page, 'game-pronounce-stt-failed-412');
      const sk = await tap(page, /^Skip this line$/); if (!sk) { honest = false; break; } rounds++; await sleep(500);
    }
    await sleep(1500); const t = await textOf(page); const b1 = await prog(); await shot(page, 'game-pronounce-result-412');
    T.info('pronounce round 1 (no speech detected): ' + texts[0]); T.info('pronounce round 2 (clip sent, STT down): ' + texts[1]);
    T.ok('say engine: no speech gives "We did not hear anything", never a score', /did not hear anything/.test(texts[0] || ''), texts[0]);
    T.ok('say engine without STT: a recorded clip ends in "could not turn your voice into text" (or "did not hear"), never a score', honest && texts.slice(1).every((x) => /could not turn your voice into text|did not hear anything/.test(x)), texts[1]);
    T.ok('say engine without STT: result says nothing was attempted, no XP, no medal, no stats change', /Nothing to save|No round was attempted/.test(t) && b1.xp === b0.xp && b1.stats.quizzes === b0.stats.quizzes && JSON.stringify(b1.medals) === JSON.stringify(b0.medals), t.slice(0, 220));
    T.na('say engine: real pronunciation scoring', 'no speech-to-text key locally (/api/stt returns no text)');
  }
  // ------------------------------------------------------------- 7. speak: daily challenge without STT
  {
    const b0 = await prog();
    await go(page, '/quiz/daily', 1000); await shot(page, 'game-daily-setup-412'); await tap(page, /^Medium/i); await tap(page, /^Start$/); await until(async () => !!(await item(page)), 8000);
    await shot(page, 'game-daily-round-412'); T.info('daily round audit: ' + JSON.stringify(await audit(page)));
    await tap(page, /^Start speaking$/); await sleep(2500); await shot(page, 'game-daily-recording-412');
    await tap(page, /^I am done$/);
    const res = await until(async () => { const t = await textOf(page); return /could not turn your voice into text|did not hear anything|Feedback is limited|score/i.test(t) && !/One moment|Writing down/.test(t) ? t : null; }, 30000, 250);
    await shot(page, 'game-daily-stt-failed-412');
    T.ok('speak engine without STT: honest "could not turn your voice into text" note, no score shown', !!res && /could not turn your voice into text|did not hear anything/.test(res) && !/Feedback is limited/.test(res), (res || await textOf(page)).slice(0, 220));
    await tap(page, /^Skip this one$/); await sleep(1800);
    const t = await textOf(page); const b1 = await prog(); await shot(page, 'game-daily-result-412');
    T.ok('speak engine without STT: skipped round earns nothing (no XP, no stats change)', b1.xp === b0.xp && b1.stats.quizzes === b0.stats.quizzes && /Nothing to save|No round was attempted/.test(t), t.slice(0, 200));
    await go(page, '/games', 1000); const hubNow = await textOf(page);
    T.info('hub after an unattempted daily challenge: ' + (hubNow.match(/Daily Speaking Challenge.{0,80}/) || [''])[0]);
    T.na('speak engine: coach scoring of a real spoken answer', 'no speech-to-text key and no LLM key locally');
  }
  // ------------------------------------------------------------- 6b. say with STT stubbed in the browser (scoring maths only)
  {
    const sp = await openUser(browser, G, { width: 360, height: 740, to: '/quiz/pronounce' });
    let reply = ''; await sp.setRequestInterception(true);
    sp.on('request', (r) => { if (r.url().includes('/api/stt')) r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: reply }) }); else r.continue(); });
    const b0 = await prog();
    await tap(sp, /^Easy/i); await tap(sp, /^Start$/); await until(async () => !!(await item(sp)), 8000);
    let ok = true; const seenScores = [];
    for (let i = 0; i < 6; i++) {
      const it = await item(sp); const words = it.text.split(/\s+/);
      reply = i < 5 ? it.text : words.slice(0, Math.max(1, Math.floor(words.length / 2) - 1)).join(' ');      // last line: under half the words -> wrong
      await tap(sp, /^Record$/); await sleep(1800); await tap(sp, /^Done speaking$/);
      const res = await until(async () => { const t = await textOf(sp); return /words matched|could not turn|did not hear/.test(t) ? t : null; }, 15000, 200);
      seenScores.push(((res || '').match(/\d+% .{0,30}?\d+ of \d+ words matched/) || (res || '').match(/\d+ of \d+ words matched/) || [(res || 'none').slice(60, 160)])[0]);
      if (!res || (i < 5 ? !/Clear and correct/.test(res) : !/Almost there/.test(res))) ok = false;
      if (i === 0) await shot(sp, 'game-pronounce-scored-stub-360'); if (i === 5) await shot(sp, 'game-pronounce-wrong-stub-360');
      if (!(await tap(sp, /^(Next|See results)$/))) { await tap(sp, /^Skip this line$/); } await sleep(600);
    }
    await sleep(2200); if (await overlay(sp)) { await tap(sp, /^Continue$/); await sleep(600); }
    const t = await textOf(sp); const b1 = await prog(); await shot(sp, 'game-pronounce-result-stub-360');
    const want = Math.max(0, Math.min(20, 600 - b0.todayXp));
    T.info('say engine (transcript stubbed) per-line results: ' + seenScores.join(' | '));
    T.ok('say engine (transcript stubbed): matching line = "Clear and correct", under half a line = "Almost there"', ok, seenScores.join(' | '));
    T.ok(`say engine (transcript stubbed): 5 of 6 on easy -> +${want} XP and a silver medal on the server`, b1.xp - b0.xp === want && b1.medals.silver - b0.medals.silver === 1 && (b1.stats.bySkill.pronunciation?.total || 0) - (b0.stats.bySkill.pronunciation?.total || 0) === 6, { dxp: b1.xp - b0.xp, medals: b1.medals, t: t.slice(0, 120) });
    await sp.qa.ctx.close();
  }

  // ------------------------------------------------------------- 7b. speak with STT stubbed in the browser, coach (LLM) still down
  {
    // Only the transcript is faked here (the /api/stt response), to reach the scoring code that runs after STT.
    const ctxPage = await openUser(browser, G, { width: 412, height: 880, to: '/quiz/storytelling' });
    await ctxPage.setRequestInterception(true);
    ctxPage.on('request', (r) => { if (r.url().includes('/api/stt')) r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: Array(70).fill('banana').join(' ') }) }); else r.continue(); });
    const b0 = await prog();
    await tap(ctxPage, /^Hard/i); await tap(ctxPage, /^Start$/); await until(async () => !!(await item(ctxPage)), 8000);
    let shownScore = '';
    for (let i = 0; i < 2; i++) {
      await tap(ctxPage, /^Start speaking$/); await sleep(2500); await tap(ctxPage, /^I am done$/);
      const res = await until(async () => { const t = await textOf(ctxPage); return /Feedback is limited|could not turn/.test(t) ? t : null; }, 40000, 300);
      if (i === 0) { shownScore = (res || '').slice(0, 260); await shot(ctxPage, 'game-story-limited-feedback-412'); }
      await tap(ctxPage, /^(Next|See results)$/); await sleep(800);
    }
    await sleep(2000); const t = await textOf(ctxPage); const b1 = await prog(); await shot(ctxPage, 'game-story-limited-result-412');
    T.info('STT stubbed with 70 x "banana", coach down -> round text: ' + shownScore);
    T.ok('speak engine, coach unreachable: the screen says the feedback is limited (length only)', /Feedback is limited/.test(shownScore), shownScore.slice(0, 120));
    T.ok('speak engine, coach unreachable: an off-topic answer is not counted as a win / does not earn XP', b1.xp === b0.xp, `70 x "banana" on a hard storytelling task: +${b1.xp - b0.xp} XP, result "${(t.match(/\d+ of \d+[^.]*\./) || [''])[0]}", quizCorrect +${b1.stats.quizCorrect - b0.stats.quizCorrect}`);
    await ctxPage.qa.ctx.close();
  }

  // ------------------------------------------------------------- leaderboard + rewards
  for (const p of [page, small]) {
    const w = p.viewport().width;
    if (await overlay(p)) { await tap(p, /^Continue$/); await sleep(500); }
    await go(p, '/leaderboard', 1800); await shot(p, `leaderboard-week-${w}`);
    T.info(`leaderboard audit ${w}: ` + JSON.stringify(await audit(p)));
  }
  {
    const api = { week: (await http(G.token, 'GET', '/api/leaderboard?range=week')).json, all: (await http(G.token, 'GET', '/api/leaderboard?range=all')).json };
    const t = await textOf(page);
    T.ok('leaderboard (week): my row shows the rank and XP the API gives', !!api.week.me && t.includes(G.username) && t.includes(String(api.week.me.xp)), { me: api.week.me, text: t.slice(0, 200) });
    // podium rows read "Q #1 Name Level 1 444 XP" (avatar initial first), list rows "4 Q Name Level 1 3 XP"
    const rowsOk = api.week.top.slice(0, 10).every((r) => new RegExp(`#?${r.rank}\\s+(?:\\S\\s+)?${r.username}(?: · You(?:r rank)?| You)?\\s+(?:Level ${r.level}\\s+)?${r.xp.toLocaleString('en-US')}\\s*XP`).test(t));   // my own row reads "Name · You Level 1 354 XP"
    T.ok('leaderboard: every API top row is shown with its rank, username and XP', rowsOk, { api: api.week.top.slice(0, 5).map((r) => `${r.rank} ${r.username} ${r.xp}`), text: t.slice(0, 300) });
    await tap(page, /^All time$|^All-time$|^All$/i); await sleep(1500); await shot(page, 'leaderboard-all-412');
    const t2 = await textOf(page);
    T.ok('leaderboard (all time): switching the range shows the all-time XP', !!api.all.me && t2.includes(String(api.all.me.xp)), { me: api.all.me, text: t2.slice(0, 160) });
    const html = (await page.evaluate(() => document.documentElement.outerHTML)).toLowerCase() + page.qa.bodies.filter((b) => b.url.includes('leaderboard')).map((b) => b.body).join('\n').toLowerCase();
    const needles = Object.entries(PEOPLE).filter(([k]) => k !== 'G').flatMap(([, u]) => [u.mobile, ...u.name.toLowerCase().split(' ')]);
    const users = JSON.parse(fs.readFileSync('data/users.json', 'utf8'));
    const everyone = Object.entries(users).filter(([m]) => m !== G.mobile).flatMap(([m, u]) => [m, ...(u.name ? [u.name.toLowerCase()] : [])]);
    const hits = [...new Set([...needles, ...everyone])].filter((n) => n.length >= 4 && html.includes(n));
    T.ok(`leaderboard: no mobile number or real name of any of the ${Object.keys(users).length} accounts in the page or the API answers`, hits.length === 0, hits.slice(0, 8));
    // privacy switch
    await http(G.token, 'POST', '/api/me', { privacy: { onLeaderboard: false } });
    await go(page, '/home', 500); await go(page, '/leaderboard', 1800); await shot(page, 'leaderboard-hidden-412');
    const t3 = await textOf(page);
    T.ok('leaderboard with onLeaderboard:false: I am not listed and the screen explains why', !new RegExp(`\\b${G.username}\\b`).test(t3.replace(/You|Me/g, '')) || /hidden|not on the leaderboard|Privacy/i.test(t3), t3.slice(0, 260));
    T.info('leaderboard text when hidden: ' + t3.slice(0, 260));
    await http(G.token, 'POST', '/api/me', { privacy: { onLeaderboard: true } });
  }
  for (const p of [page, small]) {
    const w = p.viewport().width;
    await go(p, '/rewards', 1800); await shot(p, `rewards-${w}`);
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400); await shot(p, `rewards-bottom-${w}`);
    T.info(`rewards audit ${w}: ` + JSON.stringify(await audit(p)));
  }
  {
    const pr = await prog(); const t = await textOf(page);
    T.info('rewards text: ' + t.slice(0, 420)); T.info('server medals: ' + JSON.stringify(pr.medals) + ' badges: ' + JSON.stringify(pr.badges.map((b) => b.id)) + ` xp ${pr.xp} level ${pr.level}`);
    T.ok('rewards: the four medal counts on screen equal the server counts', ['Bronze', 'Silver', 'Gold', 'Platinum'].every((m) => new RegExp(`${m}[^0-9]{0,40}${pr.medals[m.toLowerCase()]}\\b|\\b${pr.medals[m.toLowerCase()]}[^0-9]{0,12}${m}`).test(t)), pr.medals);
    T.ok('rewards: lists all six badges', ['Vocabulary', 'Speaking', 'Confidence', 'Pronunciation', 'Grammar', 'Conversation'].every((b) => t.includes(b)));
  }
  for (const p of [page, small]) { T.info(`${p.viewport().width}px page: console errors ${p.qa.errors.length}, warnings ${p.qa.warnings.length}, failed/4xx ${p.qa.bad.length}`); [...new Set([...p.qa.errors, ...p.qa.bad])].slice(0, 10).forEach((e) => T.info('   ' + e)); [...new Set(p.qa.warnings)].slice(0, 5).forEach((e) => T.info('   ' + e)); }
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 700)); }

const res = T.done();
fs.writeFileSync('qa/shots-v4/games-result.json', JSON.stringify({ at: new Date().toISOString(), rows: res.rows }, null, 1));
await browser.close();
process.exit(res.fail ? 1 : 0);
