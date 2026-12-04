// Bolo v4 — UI survey: every new screen at 360x740 and 412x880. Screenshot (top + scrolled to the end), layout audit
// (horizontal scroll, touch targets < 44 px, text inputs, clipped text, controls off screen), bottom-nav state,
// console errors / warnings and failed requests per screen.  node qa/v4-survey.mjs   -> qa/shots-v4/survey-*.png + survey.json
import fs from 'node:fs';
import { Tally, account, audit, buttons, go, launch, openUser, pathOf, shot, sleep, textOf } from './v4-lib.mjs';

const T = Tally('v4-survey');
const browser = await launch();
const U = await account('T');
// route -> the bottom tab that should be lit (null = the screen has no bottom nav by design, '?' = just record)
const ROUTES = [['/home', 'Home'], ['/tutor', 'Tutor'], ['/plan', '?'], ['/progress', '?'], ['/voices', '?'], ['/privacy', '?'], ['/identity', '?'], ['/profile', 'Profile'],
  ['/community', 'Connect'], ['/community?mode=challenge', 'Connect'], ['/games', 'Games'], ['/leaderboard', '?'], ['/rewards', '?'], ['/quiz/grammar', '?'], ['/quiz/rapid', '?'], ['/quiz/nope', '?'], ['/explore', '?']];
const out = [];
for (const size of [{ width: 360, height: 740 }, { width: 412, height: 880 }]) {
  const page = await openUser(browser, U, { ...size, to: '/home' });
  for (const [route, tab] of ROUTES) {
    const e0 = page.qa.errors.length; const w0 = page.qa.warnings.length; const b0 = page.qa.bad.length;
    await go(page, route, 2000);
    const name = `survey-${route.replace(/[/?=]/g, '_').replace(/^_/, '')}-${size.width}`;
    await shot(page, name);
    const a = await audit(page); const text = await textOf(page);
    const scrolled = await page.evaluate(() => { const s = [...document.querySelectorAll('#stage main:not([aria-hidden]) .overflow-y-auto')].find((x) => x.scrollHeight > x.clientHeight + 4); if (!s) return false; s.scrollTo(0, 99999); return true; });
    let a2 = null; if (scrolled) { await sleep(500); await shot(page, name + '-end'); a2 = await audit(page); }
    const small = [...new Set([...a.small, ...(a2?.small || [])])]; const under = [...new Set([...a.underNav, ...(a2?.underNav || [])])];
    const row = { route, size: size.width, path: pathOf(page), blank: text.length < 15, text: text.slice(0, 160), nav: a.nav ? a.nav.filter((n) => n.cur === 'page').map((n) => n.label) : null, navTabs: a.nav ? a.nav.map((n) => n.label) : null,
      hscroll: a.hscroll.filter((h) => !/overflow-x-auto/.test(h)), small, inputs: a.inputs, offscreen: a.offscreen, underNav: under, clipped: a.clipped,
      errors: page.qa.errors.slice(e0), warnings: page.qa.warnings.slice(w0), bad: page.qa.bad.slice(b0), buttons: (await buttons(page)).slice(0, 40) };
    out.push(row);
    const problems = [row.blank && 'BLANK', row.hscroll.length && `hscroll ${row.hscroll}`, small.length && `small targets: ${small.join('; ')}`, row.inputs.length && `text inputs: ${row.inputs}`, row.offscreen.length && `off screen: ${row.offscreen}`, under.length && `under nav: ${under}`, row.clipped.length && `clipped: ${row.clipped}`, row.errors.length && `console errors: ${row.errors.length}`, row.bad.length && `failed requests: ${row.bad.join(' | ')}`].filter(Boolean);
    T.ok(`${route} @${size.width}: layout + console clean`, problems.length === 0, problems.join(' || ').slice(0, 900));
    if (tab !== '?') T.ok(`${route} @${size.width}: bottom nav has 5 tabs (Home, Tutor, Call, Games, Profile) and "${tab}" is active`, row.navTabs?.join() === 'Home,Tutor,Call,Games,Profile' && row.nav?.join() === tab, `${row.navTabs} active=${row.nav}`);
    else T.info(`${route} @${size.width}: nav ${row.navTabs ? 'shown, active=' + (row.nav.join() || 'none') : 'not shown'} | ${row.text.slice(0, 90)}`);
  }
  await page.qa.ctx.close();
}
fs.writeFileSync('qa/shots-v4/survey.json', JSON.stringify(out, null, 1));
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
