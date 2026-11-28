// Bolo v4 — learning plan: does every day of the server plan open the activity its title promises?
// Also counts screens left behind in the DOM after navigation.   node qa/v4-plan.mjs
import { Tally, account, go, http, launch, openUser, pathOf, shot, sleep, tap, textOf } from './v4-lib.mjs';

const T = Tally('v4-plan');
const browser = await launch();
const L = await account('L');
const page = await openUser(browser, L, { width: 360, height: 740, to: '/plan' });
try {
  // a plan that contains every kind, with travel as the goal (server: scenario "At the airport", ref airport-check-in)
  await sleep(61000 * 0);                                    // (plan/refresh allows 6 a minute)
  const plan = (await http(L.token, 'POST', '/api/plan/refresh', { profile: { goals: ['travel'], interests: ['Cricket'] } })).json.plan;
  T.info('server plan: ' + plan.days.map((d) => `${d.day}:${d.kind}(${d.ref}) "${d.title}"`).join(' | '));
  const want = { talk: (d) => /^\/live/.test(d.to) && decodeURIComponent(d.search).includes(d.title), vocab: (d) => new RegExp(d.ref, 'i').test(d.text), quiz: (d) => d.to.startsWith('/quiz/') && new RegExp(d.ref.slice(0, 5), 'i').test(d.text), scenario: (d) => d.to.startsWith('/scenario/') && new RegExp(d.title.split(' ').pop(), 'i').test(d.text), assessment: (d) => /assess/i.test(d.to + d.text) && !/Hi, I am|sign|Welcome/.test(d.text) };
  for (const d of plan.days) {
    await page.goto(page.url().split('/').slice(0, 3).join('/') + '/plan', { waitUntil: 'networkidle2' }); await sleep(1200);
    // open the day card, then use its own Start chip (the next unfinished day is started from the footer button instead)
    await page.evaluate((title) => { const el = [...document.querySelectorAll('#stage main:not([aria-hidden]) .line-clamp-2, #stage main:not([aria-hidden]) .truncate')].find((e) => e.textContent.trim() === title); el?.closest('[aria-expanded]')?.click(); }, d.title); await sleep(500);
    const used = await page.evaluate((title) => { const el = [...document.querySelectorAll('#stage main:not([aria-hidden]) .line-clamp-2, #stage main:not([aria-hidden]) .truncate')].find((e) => e.textContent.trim() === title); const chip = [...(el?.closest('[aria-expanded]')?.querySelectorAll('button') || [])].find((b) => b.innerText.trim() === 'Start'); if (chip) { chip.click(); return 'day Start chip'; } const f = [...document.querySelectorAll('#stage main:not([aria-hidden]) button')].find((b) => b.innerText.trim().startsWith('Start: ' + title)); if (f) { f.click(); return 'footer Start'; } return null; }, d.title);
    await sleep(1800);
    const r = { ...d, to: pathOf(page), search: await page.evaluate(() => location.search), text: (await textOf(page)).slice(0, 220) };
    await shot(page, `plan-day${d.day}-${d.kind}-target-360`);
    T.ok(`plan day ${d.day} "${d.title}" (${d.kind}, ref ${d.ref}) opens a matching activity`, !!used && want[d.kind](r), `[${used}] -> ${r.to}${r.search} : "${r.text.slice(0, 150)}"`);
  }
  // the weekly assessment: where does it end?
  await go(page, '/assessment', 2500); const ta = await textOf(page); await shot(page, 'plan-assessment-360');
  T.info('/assessment as opened from the plan: ' + ta.slice(0, 240));
  // screens left in the DOM after moving around
  for (const r of ['/home', '/tutor', '/community', '/games', '/profile', '/plan', '/progress', '/home']) await go(page, r, 700);
  await sleep(1500);
  const mains = await page.evaluate(() => [...document.querySelectorAll('#stage > main')].map((m) => `${m.getAttribute('aria-hidden') === 'true' ? 'hidden' : 'shown'}:${getComputedStyle(m).display}:${(m.innerText || '').slice(0, 24).replace(/\s+/g, ' ')}`));
  T.ok('after 8 client-side navigations only the current screen is left in the DOM', mains.length === 1, mains);
  // API: what the assessment / analysis endpoints answer without an LLM
  const as = await http(L.token, 'POST', '/api/assess', { transcript: [{ role: 'user', content: 'hello' }], profile: {} });
  // a talk long enough to be analysed (8+ learner words, 20+ s); a shorter one is answered `tooShort` since v5, before the model is asked
  const an = await http(L.token, 'POST', '/api/analyze', { transcript: [{ role: 'user', content: 'hello, today I went to the market and bought some fresh vegetables' }], seconds: 30, profile: {} });
  const an0 = await http(L.token, 'POST', '/api/analyze', { transcript: [{ role: 'user', content: 'hello' }], seconds: 30, profile: {} });
  T.info('/api/assess without an LLM -> ' + as.text.slice(0, 300)); T.info('/api/analyze without an LLM -> ' + an.text.slice(0, 300));
  T.ok('/api/assess without an LLM does not return a made-up CEFR level as if it were measured (needs a degraded flag at least)', as.json.degraded === true || as.status >= 500, `level ${as.json.level}, confidence ${as.json.confidence}, degraded=${as.json.degraded}`);
  T.ok('/api/analyze without an LLM flags itself as degraded and carries no scores', an.json.degraded === true && an.json.fluency === undefined && an.json.grammar === undefined && an.json.pronunciation === undefined, an.text.slice(0, 120));
  T.ok('/api/analyze for a one-word talk answers tooShort, with no scores', an0.json.tooShort === true && an0.json.fluency === undefined, an0.text.slice(0, 120));
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 500)); }
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
