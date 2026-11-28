// Bolo v5 QA (calls/games) — every tap game x every difficulty x {all correct, mixed, all wrong}, in a real browser.
// Each answer is checked against the built-in bank (bundled here from src/lib/quizbank.ts, independent of the app),
// the result screen against the answers given, and the XP / medal against the server's own response.
//   node qa/v5-cg-games.mjs [easy|medium|hard ...]        (default: all three; one account per difficulty)
process.env.QA_SET = 'cg';
import fs from 'node:fs';
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { Tally, account, audit, go, http, launch, openUser, pathOf, shot, sleep, tap, textOf, until } = await import('./v4-lib.mjs');

// ---- the bank, straight from the source file
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'bolo-cg-bank-'));
await build({ entryPoints: [join(root, 'src/lib/quizbank.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'qb.mjs'), logLevel: 'error',
  plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^\.\/api$/ }, () => ({ path: 'api-stub', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const api = { generate: async () => null };', loader: 'js' })); } }] });
const qb = await import(pathToFileURL(join(out, 'qb.mjs')).href); rmSync(out, { recursive: true, force: true });
const keyOf = (q, options) => q + '|' + [...options].sort().join('|');
const bankMcq = new Map();
for (const byLevel of [...Object.values(qb.BANK.mcq), qb.BANK.listen]) for (const list of Object.values(byLevel)) for (const it of list) bankMcq.set(keyOf(it.q, it.options), { right: it.options[it.answer], why: it.why, say: it.say });
const bankOrder = new Map(); for (const list of Object.values(qb.BANK.order)) for (const it of list) bankOrder.set(it.words.join(' '), it.why);
const bankSpell = new Map(); for (const list of Object.values(qb.BANK.spell)) for (const it of list) bankSpell.set(it.word, it.hint);

const T = Tally('v5-cg-games');
const browser = await launch();
const MULT = { easy: 4, medium: 6, hard: 9 };
const medalFor = (c, t, d) => (t < 5 ? null : c / t >= 1 && d === 'hard' ? 'platinum' : c / t >= 0.9 ? 'gold' : c / t >= 0.75 ? 'silver' : c / t >= 0.6 ? 'bronze' : null);
const GAMES = ['vocab', 'meaning', 'grammar', 'complete', 'guess', 'rapid', 'listen', 'rearrange', 'spell'];
const levels = process.argv.slice(2).filter((x) => MULT[x]); const LEVELS = levels.length ? levels : ['easy', 'medium', 'hard'];
const WHO = { easy: 'F', medium: 'H', hard: 'E' };
const facts = [];

const item = (p) => p.evaluate(() => {
  const el = document.querySelector('#stage main:not([aria-hidden]) h2, #stage main:not([aria-hidden]) [aria-label="Letters to use"]'); if (!el) return null;
  let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))];
  while (f && !(f.memoizedProps && f.memoizedProps.item && f.memoizedProps.onDone)) f = f.return;
  return f ? JSON.parse(JSON.stringify(f.memoizedProps.item)) : null;
});
const clickIn = (p, sel, n) => p.evaluate((s, i) => { const b = [...document.querySelectorAll(`#stage main:not([aria-hidden]) ${s}`)][i]; if (b && !b.disabled) { b.click(); return true; } return false; }, sel, n);
const overlay = (p) => p.evaluate(() => [...document.querySelectorAll('#stage button')].some((b) => b.innerText.trim() === 'Continue' && !b.closest('main')));
const closeOverlay = async (p) => { if (await overlay(p)) { await tap(p, /^Continue$/); await sleep(600); } };
const why = (p) => p.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) [role=status]')].map((x) => x.innerText.replace(/\s+/g, ' ')).join(' || '));
const markedRight = (p) => p.evaluate(() => { const i = document.querySelector('#stage main:not([aria-hidden]) [aria-label="Answers"] [aria-label="Correct answer"]'); return i ? i.closest('button').innerText.trim() : null; });

async function begin(p, id, difficulty) {
  await closeOverlay(p);
  await go(p, '/games', 1300);                       // via the hub, as a learner does (a second visit to the same /quiz/:id URL keeps the old screen)
  await go(p, `/quiz/${id}`, 1000);
  await tap(p, new RegExp(`^${difficulty}`, 'i')); await sleep(200);
  await tap(p, /^Start$/);
  return until(async () => !!(await item(p)), 15000);
}

/** Play one game. pattern: 'right' | 'wrong' | 'mixed'. */
async function play(p, user, id, difficulty, pattern, opts = {}) {
  const name = `${id}/${difficulty}/${pattern}`;
  const before = (await http(user.token, 'GET', '/api/progress')).json;
  const ev0 = p.qa.bodies.filter((b) => b.url.includes('/api/progress/event')).length;
  if (!(await begin(p, id, difficulty))) { T.ok(`${name}: first round appears`, false, (await textOf(p)).slice(0, 140)); return null; }
  let correct = 0; let total = 0; const seen = []; const problems = []; const played = []; let timeoutMs = null; let noAudio = 0;
  for (let i = 0; ; i++) {
    const it = await item(p); if (!it) { problems.push(`round ${i + 1}: no item`); break; }
    const want = pattern === 'mixed' ? (i % 3 === 1 ? 'wrong' : 'right') : pattern;
    if (it.kind === 'mcq' || it.kind === 'listen') {
      const bank = bankMcq.get(keyOf(it.q, it.options));
      if (!bank) problems.push(`round ${i + 1}: question not in the bank: ${it.q}`);
      else if (bank.right !== it.options[it.answer]) problems.push(`round ${i + 1}: app marks "${it.options[it.answer]}" as right, bank says "${bank.right}" (${it.q})`);
      seen.push(it.kind === 'listen' ? it.say : keyOf(it.q, it.options));
      if (it.kind === 'listen') {
        const st = await until(async () => { const t = await textOf(p); return /Now answer/.test(t) ? 'ok' : /Audio is not available/.test(t) ? 'noaudio' : null; }, 20000);
        if (st !== 'ok') { noAudio++; played.push({ skipped: true }); const sk = await tap(p, /^Skip, not counted$/); if (!sk) { problems.push(`round ${i + 1}: clip state "${st}" and no skip button`); break; } await sleep(400); if (i + 1 >= opts.rounds) break; continue; }
      }
      total++;
      if (opts.timeoutAt === i) {
        const t0 = Date.now(); const got = await until(async () => /Out of time/.test(await textOf(p)), 14000, 50); timeoutMs = Date.now() - t0;
        if (!got) problems.push(`round ${i + 1}: no "Out of time" within 14 s`);
        played.push({ q: it.q, right: false });
      } else {
        const n = want === 'right' ? it.answer : (it.answer + 1) % 4;
        await clickIn(p, '[aria-label="Answers"] button', n); await sleep(320);
        const t = await textOf(p); const w = await why(p); const mr = await markedRight(p);
        if (want === 'right' ? !/Correct/.test(w) : !/Not quite/.test(w)) problems.push(`round ${i + 1}: feedback title wrong: ${w.slice(0, 80)}`);
        if (bank && !w.includes(bank.why.replace(/\s+/g, ' '))) problems.push(`round ${i + 1}: explanation shown "${w.slice(0, 90)}" is not the bank's "${bank.why}"`);
        if (bank && mr !== bank.right) problems.push(`round ${i + 1}: the option marked correct on screen is "${mr}", bank "${bank.right}"`);
        if (!t.includes(it.q)) problems.push(`round ${i + 1}: question text not on screen`);
        if (want === 'right') correct++;
        played.push({ q: it.q, right: want === 'right' });
      }
    } else if (it.kind === 'order') {
      total++; seen.push(it.sentence);
      if (!bankOrder.has(it.sentence)) problems.push(`round ${i + 1}: sentence not in the bank: ${it.sentence}`);
      const order = want === 'right' ? it.target : [...it.target].reverse(); const used = new Set();
      for (const w of order) { const k = it.tiles.findIndex((x, ix) => x === w && !used.has(ix)); used.add(k); await clickIn(p, '[aria-label="Words to use"] button', k); await sleep(50); }
      await tap(p, /^Check$/); await sleep(320); const w = await why(p);
      const really = order.join(' ') === it.target.join(' ');
      if (really ? !/Correct/.test(w) : !/Not quite/.test(w)) problems.push(`round ${i + 1}: feedback wrong: ${w.slice(0, 80)}`);
      if (!w.includes(it.sentence) || !w.includes(bankOrder.get(it.sentence) || '\u0000')) problems.push(`round ${i + 1}: explanation "${w.slice(0, 100)}" does not match "${it.sentence}"`);
      if (really) correct++; played.push({ q: it.sentence, right: really });
    } else if (it.kind === 'spell') {
      const st = await until(async () => { const t = await textOf(p); return /Audio is not available/.test(t) ? 'noaudio' : (await p.evaluate(() => { const b = [...document.querySelectorAll('#stage main:not([aria-hidden]) button')].find((x) => x.innerText.trim() === 'Hear'); return b && !/opacity-40/.test(b.className); })) ? 'ok' : null; }, 20000);
      seen.push(it.word);
      if (st !== 'ok') { noAudio++; played.push({ skipped: true }); const sk = await tap(p, /^Skip, not counted$/); if (!sk) { problems.push(`round ${i + 1}: spell audio state "${st}" and no skip`); break; } await sleep(400); if (i + 1 >= opts.rounds) break; continue; }
      total++;
      if (bankSpell.get(it.word) !== it.hint) problems.push(`round ${i + 1}: word/hint not in the bank: ${it.word}`);
      const extra = it.tiles.length - it.letters.length; if (extra !== (difficulty === 'hard' ? 2 : 0)) problems.push(`round ${i + 1}: ${extra} extra letters on ${difficulty}`);
      const letters = want === 'right' ? it.letters : [...it.letters].reverse(); const used = new Set();
      for (const w of letters) { const k = it.tiles.findIndex((x, ix) => x === w && !used.has(ix)); used.add(k); await clickIn(p, '[aria-label="Letters to use"] button', k); await sleep(50); }
      await tap(p, /^Check$/); await sleep(320); const w = await why(p);
      const really = letters.join('') === it.word;
      if (really ? !/Correct/.test(w) : !/Not quite/.test(w)) problems.push(`round ${i + 1}: feedback wrong: ${w.slice(0, 80)}`);
      if (!w.includes(it.word) || !w.includes(it.hint)) problems.push(`round ${i + 1}: explanation "${w.slice(0, 100)}" does not match ${it.word}`);
      if (really) correct++; played.push({ q: it.hint, right: really });
    } else { problems.push(`unknown kind ${it.kind}`); break; }
    if (opts.beforeLast && (await textOf(p)).includes('See results')) await opts.beforeLast();
    const more = await tap(p, /^(Next|See results)$/); await sleep(380);
    if (more === 'See results') break;
    if (!more) { problems.push(`round ${i + 1}: no Next button`); break; }
  }
  await until(async () => /XP earned|Score not saved|Saved on this phone|Nothing to save|Not judged/.test(await textOf(p)), 9000);
  await sleep(1900);
  const hadOverlay = await overlay(p); let overlayText = '';
  if (hadOverlay) { overlayText = await p.evaluate(() => document.querySelector('#stage').innerText.replace(/\s+/g, ' ').slice(-200)); if (opts.shotOverlay) await shot(p, opts.shotOverlay); await closeOverlay(p); }
  const t = await textOf(p); const after = (await http(user.token, 'GET', '/api/progress')).json;
  const evs = p.qa.bodies.filter((b) => b.url.includes('/api/progress/event')).slice(ev0);
  let res = null; try { res = JSON.parse(evs[evs.length - 1].body); } catch { /* none */ }
  const shown = Number((t.match(/XP earned \+\s*([\d,]+)/) || [])[1]?.replace(/,/g, '') ?? NaN);
  const score = (t.match(/(\d+) \/ (\d+)/) || []).slice(1).map(Number);
  const raw = correct * MULT[difficulty]; const want = Math.max(0, Math.min(raw, 600 - before.todayXp));
  const medalsBefore = Object.values(before.medals).reduce((a, b) => a + b, 0);
  const medal = medalsBefore >= 12 ? null : medalFor(correct, total, difficulty);
  const shownMedal = ((t.match(/(Bronze|Silver|Gold|Platinum) medal Added/) || [])[1] || '').toLowerCase() || null;
  const local = await p.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1')).state.xp);
  const review = await p.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) ol > li')].map((li) => ({ mark: li.querySelector('[role=img]')?.getAttribute('aria-label'), text: li.innerText.replace(/\s+/g, ' ') })));
  if (new Set(seen).size !== seen.length) problems.push(`duplicate question inside one round: ${seen.filter((x, i) => seen.indexOf(x) !== i)[0]}`);
  if (seen.length !== opts.rounds) problems.push(`${seen.length} rounds played, the game promises ${opts.rounds}`);
  if (!(score[0] === correct && score[1] === total)) problems.push(`result shows ${score.join(' / ')}, answers given ${correct} / ${total}`);
  if (total > 0) {
    if (evs.length !== 1) problems.push(`${evs.length} /api/progress/event requests for one game`);
    if (!res || res.gained !== shown) problems.push(`XP on screen +${shown}, server answered gained=${res?.gained}`);
    if (res && res.gained !== want) problems.push(`server gained ${res.gained}, rule says ${want} (raw ${raw}, todayXp before ${before.todayXp})`);
    if (after.xp - before.xp !== want) problems.push(`server XP moved by ${after.xp - before.xp}, expected ${want}`);
    if (res && (res.medal || null) !== medal) problems.push(`server medal ${res.medal}, rule says ${medal} (medals before ${medalsBefore})`);
    if (shownMedal !== (res?.medal || null)) problems.push(`medal on screen ${shownMedal}, server ${res?.medal}`);
    if (local !== after.xp) problems.push(`local XP ${local} != server ${after.xp}`);
    if (after.stats.quizzes - before.stats.quizzes !== 1 || after.stats.quizCorrect - before.stats.quizCorrect !== correct || after.stats.quizTotal - before.stats.quizTotal !== total) problems.push('stats did not move by exactly this game');
  }
  const scoredRows = played.filter((x) => !x.skipped);
  const marks = review.map((r) => r.mark);
  if (review.length !== played.length || marks.filter((m) => m === 'Correct').length !== correct || marks.filter((m) => m === 'Wrong').length !== total - correct) problems.push(`review list: ${marks.join(',')} for ${correct}/${total}`);
  scoredRows.forEach((row, k) => { const r = review.filter((x) => x.mark !== 'Skipped')[k]; if (r && ((row.right ? 'Correct' : 'Wrong') !== r.mark)) problems.push(`review row ${k + 1} mark ${r.mark}, played ${row.right}`); });
  T.ok(`${name}: ${correct}/${total} -> +${res?.gained ?? '?'} XP${res?.medal ? ', ' + res.medal : ''}${noAudio ? ` (${noAudio} clips had no audio)` : ''}`, problems.length === 0, problems.slice(0, 4).join(' ## '));
  const capped = raw > want; const medalCapped = medalsBefore >= 12 && !!medalFor(correct, total, difficulty);
  const f = { name, correct, total, raw, gained: res?.gained, medal: res?.medal, capped, medalCapped, timeoutMs, hadOverlay, overlayText, text: t.slice(0, 420), noAudio };
  facts.push(f);
  if (capped) T.info(`${name}: DAILY CAP in play (raw ${raw}, given ${res?.gained}); result text: ${t.slice(0, 330)}`);
  if (medalCapped) T.info(`${name}: MEDAL CAP in play (12 medals already today); result text: ${t.slice(0, 330)}`);
  return f;
}

try {
  for (const d of LEVELS) {
    const user = await account(WHO[d]);
    const p = await openUser(browser, user, { width: d === 'medium' ? 360 : 412, height: d === 'medium' ? 740 : 880, to: '/games' });
    T.info(`---- ${d}: account ${user.username}, viewport ${p.viewport().width}`);
    for (const id of GAMES) {
      const rounds = { rapid: 12, listen: 6, rearrange: 6, spell: 6 }[id] || 8;
      for (const pattern of ['right', 'mixed', 'wrong']) {
        const o = { rounds };
        if (id === 'rapid' && pattern === 'mixed') o.timeoutAt = 4;
        if (id === 'grammar' && pattern === 'right') o.shotOverlay = `games-celebration-${d}`;
        const f = await play(p, user, id, d, pattern, o);
        if (f && id === 'rapid' && pattern === 'mixed') T.ok(`rapid/${d}: an unanswered question times out after 8 s (measured ${f.timeoutMs} ms incl. polling)`, f.timeoutMs > 7300 && f.timeoutMs < 9200, f.timeoutMs);
        if (f && pattern === 'right' && id === 'vocab') { await shot(p, `games-result-${id}-${d}-${p.viewport().width}`); T.info(`result audit ${d}: ` + JSON.stringify(await audit(p))); }
      }
    }
    const errs = [...new Set(p.qa.errors)]; const bad = [...new Set(p.qa.bad)];
    T.ok(`${d}: no console errors / failed requests during 27 games`, errs.filter((e) => !/api\/tts|503/.test(e)).length === 0 && bad.filter((e) => !/api\/tts|api\/generate/.test(e)).length === 0, [...errs, ...bad].slice(0, 6).join(' ## '));
    T.info(`${d}: tts/generate failures ${bad.filter((e) => /api\/tts|api\/generate/.test(e)).length}; sample: ${bad.slice(0, 2).join(' ## ')}`);
    await p.qa.ctx.close();
  }
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 700)); }
const res = T.done();
fs.writeFileSync(`qa/shots-v5/cg-games-facts-${LEVELS.join('-')}.json`, JSON.stringify({ at: new Date().toISOString(), facts, rows: res.rows }, null, 1));
await browser.close();
process.exit(res.fail ? 1 : 0);
