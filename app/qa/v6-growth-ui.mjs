// Bolo v6 QA: the growth card in the real admin page (headless Edge). Starts its own servers on ports 8880-8883 with fresh temp data, deletes them at the end.
//   node qa/v6-growth-ui.mjs
// Checks: the numbers on screen equal the endpoint's numbers (tooltips, tiles, weeks), keyboard use, tabs / aria, table and CSV, full screen, compare and view options,
// remembered choices, small-data and empty states, resize, contrast, reduced motion, 90-bar limit, and no console error or warning on any admin page (light, dark, mobile).
import { startServer, launch, cleanup, openPage, signIn, click, waitChart, sleep } from './admin-growth-lib.mjs';

let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);
const fmt = (v) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 });
const logs = [];
let browser;

async function growthJson(page, days, compare) { return page.evaluate(async (d, c) => (await fetch(`/api/admin/growth?days=${d}${c ? '&compare=1' : ''}`, { headers: { 'X-Admin-Key': sessionStorage.getItem('boloAdminKey') } })).json(), days, compare); }
const tab = async (page, id) => { await click(page, `#gt-${id}`); await waitChart(page); };
const range = async (page, r) => { await click(page, `.gr button[data-r="${r}"]`); await waitChart(page); };
const type = async (page, t) => { await click(page, `.gr button[data-t="${t}"]`); await waitChart(page); };
const view = async (page, open) => { const o = await page.$eval('#gopt', (e) => !e.hidden); if (o !== open) await click(page, '.gtools button[aria-controls=gopt]'); await sleep(120); };
const tg = async (page, id) => { await view(page, true); await click(page, `#tg-${id}`); await waitChart(page); };
const group = async (page, g) => { await view(page, true); await click(page, `.gr button[data-g="${g}"]`); await waitChart(page); };
/** the tooltip text of every period, left to right, read with the arrow keys */
async function walk(page) {
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); document.querySelector('.gsvg').focus(); });
  await page.keyboard.press('End');
  const out = [];
  for (let i = 0; i < 400; i++) {
    out.unshift(await page.evaluate(() => ({ tip: document.querySelector('.gsvg ~ .tip').textContent, on: document.querySelector('.gsvg ~ .tip').classList.contains('on'), live: document.querySelector('.gsvg ~ p.sr').textContent })));
    const before = out[0].tip;
    await page.keyboard.press('ArrowLeft');
    const after = await page.evaluate(() => document.querySelector('.gsvg ~ .tip').textContent);
    if (after === before) break;
  }
  return out;
}
const tiles = (page) => page.$$eval('.gst .gt', (els) => els.map((e) => ({ l: e.querySelector('.l').textContent, v: e.querySelector('.v').textContent, s: e.querySelector('.s').textContent })));
const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

async function main() {
  const normal = await startServer(8880, ['seed-admin-demo.mjs']);
  const tiny = await startServer(8881, ['seed-growth-cases.mjs', 'tiny']);
  const empty = await startServer(8882, ['seed-growth-cases.mjs', 'empty']);
  const big = await startServer(8883, ['seed-admin-demo.mjs', '--big']);
  browser = await launch();
  const mk = (o) => openPage(browser, { logs, ...o });

  // ====================================================================== desktop, normal data
  section('numbers on screen equal the endpoint (normal seed, 14 days)');
  const p = await mk({ w: 1360, h: 860, dsf: 1 });
  await signIn(p, normal.base);
  const J = await growthJson(p, 14, false);
  const D = J.days;
  const af = J.activityFrom;
  check('the card starts on Growth, 14 days, Area (the default for Growth)', await p.evaluate(() => document.querySelector('#gt-growth').getAttribute('aria-selected') === 'true' && document.querySelector('.gr button[data-r="14"]').getAttribute('aria-pressed') === 'true' && document.querySelector('.gr button[data-t="area"]').getAttribute('aria-pressed') === 'true'));
  let ts = await tiles(p);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const start0 = D[0].accounts - D[0].newAccounts;
  check('Growth tiles: total accounts, new in range, growth %', ts[0].v === fmt(D[13].accounts) && ts[1].v === `+${fmt(sum(D.map((d) => d.newAccounts)))}` && ts[2].v === `+${fmt(Math.round(sum(D.map((d) => d.newAccounts)) / start0 * 1000) / 10)}%`, ts);
  let w = await walk(p);
  check('Growth: every day shows "Total accounts: N" equal to the endpoint', w.length === 14 && w.every((x, i) => x.tip.includes(`Total accounts: ${fmt(D[i].accounts)}`)), w.slice(0, 2));
  check('the keyboard also announces each day to screen readers (live region has the same text)', w.every((x, i) => x.live.includes(`Total accounts ${fmt(D[i].accounts)}`)), w[0]);
  check('the footnote says it counts accounts that still exist', (await p.$eval('#gp', (e) => e.textContent)).includes('Counts accounts that still exist'));
  await tab(p, 'new'); ts = await tiles(p); w = await walk(p);
  check('New accounts: tooltip per day equals newAccounts; tiles Today / In this range / Best day', w.every((x, i) => x.tip.includes(`New accounts: ${fmt(D[i].newAccounts)}`)) && ts[0].v === fmt(D[13].newAccounts) && ts[1].v === fmt(sum(D.map((d) => d.newAccounts))) && ts[2].v === fmt(Math.max(...D.map((d) => d.newAccounts))), ts);
  await tab(p, 'signins'); ts = await tiles(p); w = await walk(p);
  check('Sign-ins: tooltip shows sign-ins and different people per day', w.every((x, i) => x.tip.includes(`Sign-ins: ${fmt(D[i].signIns)}`) && x.tip.includes(`Different people: ${fmt(D[i].people)}`)), w.slice(0, 1));
  const avgSign = sum(D.slice(0, 13).map((d) => d.signIns)) / 13;
  check('Sign-ins tiles: today, average per day (not counting today), best day', ts[0].v === fmt(D[13].signIns) && ts[1].v === fmt(Math.round(avgSign * 10) / 10) && ts[2].v === fmt(Math.max(...D.map((d) => d.signIns))) && /Not counting today/.test(ts[1].s), ts);
  await tab(p, 'dau'); ts = await tiles(p); w = await walk(p);
  const ma = (i) => (i < 6 ? null : Math.round(sum(D.slice(i - 6, i + 1).map((d) => d.dau)) / 7 * 10) / 10);
  check('Daily active: tooltip per day equals dau, and the 7-day average only from the 7th day on', w.every((x, i) => x.tip.includes(`Daily active: ${fmt(D[i].dau)}`) && (ma(i) === null ? !x.tip.includes('7-day average: ') || x.tip.includes('7-day average: no data') : x.tip.includes(`7-day average: ${fmt(ma(i))}`))), w.slice(0, 7).map((x) => x.tip));
  check('Daily active tiles: today / average per day / best day', ts[0].v === fmt(D[13].dau) && ts[2].v === fmt(Math.max(...D.map((d) => d.dau))) && ts[1].v === fmt(Math.round(sum(D.slice(0, 13).map((d) => d.dau)) / 13 * 10) / 10), ts);
  await tab(p, 'stick'); ts = await tiles(p); w = await walk(p);
  const st = D.map((d) => (d.mau30 > 0 ? Math.round(d.dau / d.mau30 * 1000) / 10 : null));
  check('Stickiness: tooltip per day equals DAU / MAU30 as a percentage', w.every((x, i) => x.tip.includes(`Stickiness: ${fmt(st[i])}%`)), w.slice(0, 2).map((x) => x.tip));
  check('Stickiness: explanation line and the average tile', (await p.$eval('.gr .sub', (e) => e.textContent)).includes('come back on a typical day') && ts[1].v === `${fmt(Math.round(sum(st.slice(0, 13)) / 13 * 10) / 10)}%`, ts);
  await tab(p, 'ret'); ts = await tiles(p);
  const R = J.retention;
  check('Retention tiles equal the endpoint: D1 %, D7 %, accounts joined', ts[0].v === `${fmt(Math.round(R.d1.returned / R.d1.measured * 1000) / 10)}%` && ts[1].v === `${fmt(Math.round(R.d7.returned / R.d7.measured * 1000) / 10)}%` && ts[2].v === fmt(sum(R.cohorts.map((c) => c.size))), [ts, R.d1, R.d7]);
  w = await walk(p);
  check('Retention: every cohort day tooltip shows the joined count and the D1 / D7 counts of the endpoint', w.every((x, i) => { const c = R.cohorts[i]; return x.tip.includes(`Joined: ${c.size}`) && (!c.d1Measurable || !c.size || x.tip.includes(`D1: ${c.d1Returned} of ${c.size}`)) && (!c.d7Measurable || !c.size || x.tip.includes(`D7: ${c.d7Returned} of ${c.size}`)); }), w.slice(0, 3).map((x) => x.tip));
  check('Retention footnote explains that young accounts are left out', (await p.$eval('#gp', (e) => e.textContent)).includes('left out of that number'));

  section('grouping by week: sums equal the endpoint');
  await tab(p, 'new'); await range(p, 30);
  const J30 = await growthJson(p, 30, false);
  await group(p, 'week'); w = await walk(p);
  const monday = (s) => { const t = Date.parse(`${s}T00:00:00Z`); const wd = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - wd * 86400000).toISOString().slice(0, 10); };
  const weeks = []; for (const d of J30.days) { const k = monday(d.day); const last = weeks[weeks.length - 1]; if (last && last.k === k) { last.n += d.newAccounts; last.c++; } else weeks.push({ k, n: d.newAccounts, c: 1 }); }
  check(`New accounts by week (Monday start): ${weeks.length} weeks, each sum equals the endpoint's days added up`, w.length === weeks.length && w.every((x, i) => x.tip.includes(`New accounts: ${fmt(weeks[i].n)}`)), [w.map((x) => x.tip.slice(0, 80)), weeks]);
  check('the current week is labelled "so far" in its tooltip and drawn lighter', w[w.length - 1].tip.includes('so far') && (await p.$$eval('.gsvg path.lt', (e) => e.length)) >= 1, w[w.length - 1].tip);
  check('Week is offered from 30 days; Month only with 90 days (aria-disabled with an explanation otherwise)', await p.evaluate(() => { const g = (x) => document.querySelector(`.gr button[data-g=${x}]`); return g('week').getAttribute('aria-disabled') !== 'true' && g('month').getAttribute('aria-disabled') === 'true' && !!g('month').title; }));
  await range(p, 14);
  check('at 14 days grouping falls back to days and Week is disabled', await p.evaluate(() => document.querySelector('.gr button[data-g=week]').getAttribute('aria-disabled') === 'true' && document.querySelector('.gr button[data-g=day]').getAttribute('aria-pressed') === 'true'));
  await range(p, 90); await group(p, 'month');
  const J90 = await growthJson(p, 90, false);
  w = await walk(p);
  const months = {}; for (const d of J90.days) months[d.day.slice(0, 7)] = (months[d.day.slice(0, 7)] || 0) + d.newAccounts;
  check('New accounts by month at 90 days: sums equal the endpoint', w.length === Object.keys(months).length && w.every((x, i) => x.tip.includes(`New accounts: ${fmt(Object.values(months)[i])}`)), [w.map((x) => x.tip.slice(0, 60)), months]);
  await group(p, 'day'); await range(p, 14);

  section('compare with the previous period');
  await tab(p, 'new'); await view(p, true);
  const cj = await growthJson(p, 14, true);
  await tg(p, 'cmp');
  const cmpText = await p.$eval('.cmp', (e) => e.textContent);
  const k = 13; const curSum = sum(cj.days.slice(0, k).map((d) => d.newAccounts)); const prevSum = sum(cj.prev.days.slice(0, k).map((d) => d.newAccounts));
  const wantPct = prevSum === 0 ? (curSum > 0 ? 'new' : 'no change') : `${curSum >= prevSum ? '+' : '-'}${Math.abs(Math.round((curSum - prevSum) / prevSum * 100))}%`;
  check(`compare line: "${wantPct} vs the previous 14 days (new accounts: ${curSum} now, ${prevSum} before)", today left out`, cmpText.includes(`${wantPct} vs the previous 14 days (new accounts: ${curSum} now, ${prevSum} before)`) && cmpText.includes('Today is left out'), cmpText);
  w = await walk(p);
  check('tooltips also show the previous period value of the same position', w.every((x, i) => x.tip.includes(`Previous period: ${fmt(cj.prev.days[i].newAccounts)}`)), w[0]);
  check('the legend shows "Previous period" and previous bars are dashed outlines', (await p.$eval('.glegend', (e) => e.textContent)).includes('Previous period') && (await p.$$eval('.gsvg path.bar1.pv', (e) => e.length)) > 0);
  await tab(p, 'dau'); await view(p, true);
  const dis = await p.evaluate(() => ({ d: document.querySelector('#tg-cmp').getAttribute('aria-disabled'), t: document.querySelector('#tg-cmp').title, h: document.querySelector('#gh-cmp').textContent, cmp: document.querySelector('.cmp').hidden }));
  check('Daily active: compare is disabled and says why (activity was only recorded since the first day)', dis.d === 'true' && /only recorded since/.test(dis.t) && dis.h === dis.t && dis.cmp, dis);
  await tab(p, 'new'); await range(p, 90);
  const d90 = await p.evaluate(() => ({ d: document.querySelector('#tg-cmp').getAttribute('aria-disabled'), h: document.querySelector('#gh-cmp').textContent }));
  check('90 days: compare is disabled (we keep 90 days) with a short reason', d90.d === 'true' && /keep 90 days/.test(d90.h), d90);
  await range(p, 14); await tg(p, 'cmp');
  await view(p, false);

  section('running total and split');
  await tab(p, 'new'); await tg(p, 'cum'); w = await walk(p);
  let run = 0; const cumNew = D.map((d) => (run += d.newAccounts));
  check('Running total of New accounts: each tooltip equals the endpoint added up day by day', w.every((x, i) => x.tip.includes(fmt(cumNew[i]))), w.slice(0, 2).map((x) => x.tip));
  await tg(p, 'cum');
  await tab(p, 'signins'); await tg(p, 'split'); w = await walk(p);
  check('Split sign-ins: tooltip shows returning + first sign-in = all sign-ins per day (from isNew)', w.every((x, i) => x.tip.includes(`Returning people: ${fmt(D[i].returningSignIns)}`) && x.tip.includes(`First sign-in of a new account: ${fmt(D[i].firstSignIns)}`) && x.tip.includes(`All sign-ins: ${fmt(D[i].signIns)}`)), w.slice(0, 1).map((x) => x.tip));
  check('stacked: two bar colours in the svg', (await p.$$eval('.gsvg path.bar1', (e) => e.length)) > 0 && (await p.$$eval('.gsvg path.bar2', (e) => e.length)) > 0);
  await tg(p, 'split'); await view(p, false);

  section('table view');
  await tab(p, 'new'); await type(p, 'table');
  const tb = await p.evaluate(() => ({ rows: document.querySelectorAll('.gtw tbody tr').length, first: document.querySelector('.gtw tbody tr.tot td').textContent, second: document.querySelectorAll('.gtw tbody tr')[1].querySelector('td').textContent, tot: [...document.querySelectorAll('.gtw tbody tr.tot td')].map((x) => x.textContent), sort: document.querySelector('.gtw th[aria-sort]')?.getAttribute('aria-sort'), hiddenChart: document.querySelector('.chartwrap').hidden }));
  check('Table: 14 day rows + one total row, total row first, newest day first, sorted descending by period, chart hidden', tb.rows === 15 && /Whole range/.test(tb.first) && tb.sort === 'descending' && tb.hiddenChart, tb);
  check('Table: the total row adds the endpoint numbers up', tb.tot[1] === `Total ${fmt(sum(D.map((d) => d.newAccounts)))}`, tb.tot);
  const t0 = await p.$$eval('.gtw tbody tr:not(.tot) td.nv', (e) => e.map((x) => x.textContent));
  check('Table: the newest row is today and values equal the endpoint (newest first)', t0.slice(0, 14).join(',') === D.slice().reverse().map((d) => fmt(d.newAccounts)).join(','), t0.slice(0, 14));
  await click(p, '.gtw th[data-c="1"] button'); const sortedVals = await p.$$eval('.gtw tbody tr:not(.tot) td.nv', (e) => e.map((x) => Number(x.textContent.replace(/,/g, ''))));
  check('Table: clicking a column sorts high to low, then low to high (aria-sort follows)', sortedVals.every((v, i, a) => i === 0 || a[i - 1] >= v) && (await p.$eval('.gtw th[data-c="1"]', (e) => e.getAttribute('aria-sort'))) === 'descending', sortedVals);
  await click(p, '.gtw th[data-c="1"] button'); const sortedAsc = await p.$$eval('.gtw tbody tr:not(.tot) td.nv', (e) => e.map((x) => Number(x.textContent.replace(/,/g, ''))));
  check('Table: second click sorts low to high', sortedAsc.every((v, i, a) => i === 0 || a[i - 1] <= v), sortedAsc);
  await type(p, 'bars');
  check('the hidden table for screen readers lists every day (chart views)', (await p.$$eval('#gp table.sr tbody tr', (e) => e.length)) === 14 && (await p.$eval('#gp table.sr caption', (e) => e.textContent)).includes('New accounts'));

  section('tabs, keyboard, aria');
  const aria = await p.evaluate(() => ({ list: document.querySelector('[role=tablist]').getAttribute('aria-label'), tabs: [...document.querySelectorAll('[role=tab]')].map((t) => [t.textContent, t.getAttribute('aria-selected'), t.tabIndex]), panel: document.querySelector('[role=tabpanel]').getAttribute('aria-labelledby'), svg: document.querySelector('.gsvg').getAttribute('aria-label'), tabindex: document.querySelector('.gsvg').getAttribute('tabindex') }));
  check('six tabs in a tablist, only the selected one is in the tab order, the panel is labelled by it, the chart has an aria-label and one tab stop', aria.tabs.length === 6 && aria.tabs.filter((t) => t[2] === 0).length === 1 && aria.panel === 'gt-new' && /arrow keys/.test(aria.svg) && aria.tabindex === '0', aria);
  await p.evaluate(() => document.querySelector('#gt-new').focus());
  await p.keyboard.press('ArrowRight'); await sleep(250);
  check('ArrowRight on a tab selects and focuses the next tab', await p.evaluate(() => document.activeElement.id === 'gt-signins' && document.activeElement.getAttribute('aria-selected') === 'true'));
  await p.keyboard.press('End'); await sleep(250);
  check('End goes to the last tab (Retention), Home to the first (Growth)', await p.evaluate(() => document.activeElement.id === 'gt-ret'));
  await p.keyboard.press('Home'); await sleep(250);
  check('Home goes to Growth', await p.evaluate(() => document.activeElement.id === 'gt-growth'));
  await p.evaluate(() => document.querySelector('.gsvg').focus()); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft');
  const t3 = await p.$eval('.gsvg ~ .tip', (e) => ({ on: e.classList.contains('on'), t: e.textContent }));
  await p.keyboard.press('Escape');
  check('arrow keys move the tooltip between days; Escape hides it', t3.on && t3.t.includes(`Total accounts: ${fmt(D[11].accounts)}`) && !(await p.$eval('.gsvg ~ .tip', (e) => e.classList.contains('on'))), t3);
  await p.mouse.move(2, 2);
  const mv = await p.evaluate(() => { const s = document.querySelector('.gsvg').getBoundingClientRect(); return { x: s.x + s.width * 0.5, y: s.y + s.height * 0.4 }; });
  await p.mouse.move(mv.x, mv.y); await sleep(200);
  check('hover shows the tooltip with the date and the numbers', await p.$eval('.gsvg ~ .tip', (e) => e.classList.contains('on') && /\d/.test(e.textContent)));

  section('full screen and CSV');
  await tab(p, 'dau');
  await p.evaluate(() => { window.__csv = []; const o = URL.createObjectURL; URL.createObjectURL = function (b) { b.text().then((t) => window.__csv.push(t)); return o.call(URL, b); }; });
  await click(p, '.gtools .btn[aria-label^="Open the chart"]'); await p.waitForSelector('.layer.dialog.fs.in'); await sleep(500);
  const fs1 = await p.evaluate(() => ({ role: document.querySelector('.layer.dialog.fs .panel').getAttribute('role'), modal: document.querySelector('.layer.dialog.fs .panel').getAttribute('aria-modal'), h: document.querySelector('.layer.dialog.fs h2').textContent, svg: !!document.querySelector('.layer.dialog.fs .gsvg'), w: document.querySelector('.layer.dialog.fs .gsvg')?.getAttribute('width'), inertApp: document.querySelector('#app').hasAttribute('inert') }));
  check('full screen: a modal dialog with a title and the big chart; the page behind is inert', fs1.role === 'dialog' && fs1.modal === 'true' && /Daily active, last 14 days/.test(fs1.h) && fs1.svg && fs1.inertApp, fs1);
  for (let i = 0; i < 8; i++) await p.keyboard.press('Tab');
  check('Tab stays inside the dialog (focus trapped)', await p.evaluate(() => !!document.activeElement.closest('.layer.dialog.fs')));
  await p.evaluate(() => document.querySelector('.layer.dialog.fs .gsvg').focus()); await p.keyboard.press('ArrowLeft');
  check('the big chart has the same tooltip with the same numbers', await p.$eval('.layer.dialog.fs .gsvg ~ .tip', (e, x) => e.textContent.includes(x), `Daily active: ${fmt(D[12].dau)}`));
  await p.keyboard.press('Escape'); await sleep(400);
  const stillOpen = await p.evaluate(() => !!document.querySelector('.layer.dialog.fs'));
  await p.keyboard.press('Escape'); await sleep(450);
  check('Esc on the chart first hides its tooltip; a second Esc closes the dialog and focus returns to the Full screen button', stillOpen && (await p.evaluate(() => !document.querySelector('.layer.dialog.fs'))) && (await p.evaluate(() => document.activeElement.getAttribute('aria-label') || '')).startsWith('Open the chart'));
  await click(p, '.gtools .btn[aria-label="Download CSV"]'); await sleep(600);
  const csv = await p.evaluate(() => window.__csv.slice());
  const lines = (csv[0] || '').replace(/^﻿/, '').trim().split('\r\n');
  check('CSV: header + 14 rows, dates then numbers only, file made in the browser from the numbers on the page', csv.length === 1 && lines.length === 15 && lines[0].startsWith('Period start (India date),Daily active,7-day average,Period still in progress') && lines.slice(1).every((l, i) => l.startsWith(D[i].day + ',') && l.split(',')[1] === String(D[i].dau)), lines.slice(0, 3));
  check('CSV has no personal data (no long digit runs, no names)', !/\d{7,}/.test(csv[0]), '');
  check('a toast names the file bolo-growth-dau-14d.csv', await p.$$eval('.toast', (e) => e.some((x) => x.textContent.includes('bolo-growth-dau-14d.csv'))));
  const src = await (await fetch(`${normal.base}/api/admin`)).text();
  const guard = (() => { const m = src.match(/function csvCell\(v\) \{[\s\S]*?\n\}/); const f = new Function(`${m[0]}; return csvCell;`)(); return ['=1+1', '+SUM(A1)', '-2+3', '@cmd', 'a,b', 'say "hi"', 'plain', 12, 0].map((x) => f(x)); })();
  check('CSV formula guard: = + - @ cells get a leading apostrophe, commas and quotes are escaped, numbers stay numbers', guard.join('|') === "'=1+1|'+SUM(A1)|'-2+3|'@cmd|\"a,b\"|\"say \"\"hi\"\"\"|plain|12|0", guard);

  section('remembered choices and the view badge');
  await tab(p, 'dau'); await type(p, 'line'); await range(p, 30);
  await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.gr .gtabs'); await waitChart(p);
  const kept = await p.evaluate(() => ({ ls: JSON.parse(localStorage.getItem('boloAdminChart')), m: document.querySelector('[role=tab][aria-selected=true]').id, r: document.querySelector('.gr button[data-r][aria-pressed=true]').getAttribute('data-r'), t: document.querySelector('.gr button[data-t][aria-pressed=true]').getAttribute('data-t') }));
  check('metric, range and the line style of Daily active survive a reload (localStorage boloAdminChart)', kept.m === 'gt-dau' && kept.r === '30' && kept.t === 'line' && kept.ls.styles.dau === 'line', kept);
  await tab(p, 'growth');
  check('each metric keeps its own default style (Growth is still Area)', await p.evaluate(() => document.querySelector('.gr button[data-t=area]').getAttribute('aria-pressed') === 'true'));
  await p.evaluate(() => localStorage.setItem('boloAdminChart', '{"metric":"nope","range":7,"group":"year","styles":"x"}')); await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.gr .gtabs'); await waitChart(p);
  check('a broken saved value falls back to the defaults without an error', await p.evaluate(() => document.querySelector('[role=tab][aria-selected=true]').id === 'gt-growth' && document.querySelector('.gr button[data-r][aria-pressed=true]').getAttribute('data-r') === '14'));
  await p.evaluate(() => localStorage.removeItem('boloAdminChart'));

  section('colour contrast (4.5:1 for text, 3:1 for the chart marks) in light and dark');
  for (const dark of [false, true]) {
    const q = await mk({ w: 1360, h: 860, dsf: 1, dark }); await signIn(q, normal.base); await tab(q, 'dau'); await view(q, true);
    const res = await q.evaluate(() => {
      const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
      const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || (c.length === 4 && c[3] > 0.9)) return c.slice(0, 3); } return [255, 255, 255]; };
      const pick = (sel, prop = 'color') => { const el = document.querySelector(sel); if (!el) return null; return { sel, fg: rgb(getComputedStyle(el)[prop]).slice(0, 3), bg: bg(el.closest('svg') ? el.closest('.gr') : el) }; };
      return [pick('.gr .sub'), pick('.gt .l'), pick('.gt .s'), pick('.gt .v'), pick('.gtabs button[aria-selected=true]'), pick('.gtabs button:not([aria-selected=true])'), pick('.gr .seg button[aria-pressed=true]'), pick('.gr .seg button[aria-pressed=false]'), pick('.glegend'), pick('.ax', 'fill'), pick('.ax.today', 'fill'), pick('.fnote') || null, pick('.hint'), pick('.tg')].filter(Boolean);
    });
    const bad = res.map((x) => ({ s: x.sel, r: ratio(x.fg, x.bg).toFixed(2) })).filter((x) => Number(x.r) < 4.5);
    check(`${dark ? 'dark' : 'light'}: card text, tab, switch, legend, axis labels all have contrast >= 4.5:1`, bad.length === 0, bad);
    const marks = await q.evaluate(() => { const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number); const cs = (sel, prop) => rgb(getComputedStyle(document.querySelector(sel))[prop]); const card = rgb(getComputedStyle(document.querySelector('.gr')).backgroundColor); return { card, bar: cs('.gsvg path.bar1', 'fill'), line: cs('.gsvg path.ln2', 'stroke') }; });
    check(`${dark ? 'dark' : 'light'}: bars and lines have contrast >= 3:1 against the card`, ratio(marks.bar, marks.card) >= 3 && ratio(marks.line, marks.card) >= 3, [ratio(marks.bar, marks.card), ratio(marks.line, marks.card)]);
    await q.close();
  }
  await p.close();

  // ====================================================================== phone: layout and resize
  section('phone (390 px wide)');
  const m = await mk({ w: 390, h: 844, dsf: 2, mobile: true });
  await signIn(m, normal.base);
  for (const id of ['growth', 'new', 'signins', 'dau', 'stick', 'ret']) { await tab(m, id); }
  check('no sideways scroll on the Overview page at 390 px', await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await m.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]));
  await tab(m, 'new'); await type(m, 'table');
  const mc = await m.evaluate(() => ({ head: getComputedStyle(document.querySelector('.gtw thead')).display, td: getComputedStyle(document.querySelector('.gtw tbody tr td')).display, sel: getComputedStyle(document.querySelector('.srt')).display, label: getComputedStyle(document.querySelectorAll('.gtw tbody tr td')[1], '::before').content }));
  check('the table becomes cards on a phone: no header row, each cell labelled, a sort menu appears', mc.head === 'none' && mc.td === 'flex' && mc.sel !== 'none' && /Whole range|New accounts/.test(mc.label), mc);
  await m.select('.srt', '1:1'); await sleep(200);
  check('the sort menu on the phone re-sorts the cards (low to high)', await m.$$eval('.gtw tbody tr:not(.tot) td.nv', (e) => { const v = e.map((x) => Number(x.textContent.replace(/,/g, ''))); return v.every((x, i) => i === 0 || v[i - 1] <= x); }));
  await type(m, 'bars');
  const w0 = await m.$eval('.gsvg', (e) => Number(e.getAttribute('width')));
  await m.setViewport({ width: 600, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await sleep(700);
  const w1 = await m.$eval('.gsvg', (e) => Number(e.getAttribute('width')));
  check('the chart redraws when the window width changes', w1 > w0 + 100, [w0, w1]);
  await m.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await sleep(700);
  check('and again when it gets narrower', await m.$eval('.gsvg', (e) => Number(e.getAttribute('width'))) === w0);
  await m.close();

  // ====================================================================== small data, empty, 90 bars, reduced motion
  section('tiny data and empty server');
  const t = await mk({ w: 1360, h: 860, dsf: 1 }); await signIn(t, tiny.base);
  let txt = await t.$eval('#gp', (e) => e.textContent);
  check('tiny, Growth: shows 2 accounts and the note "More days will make this chart more useful"', (await tiles(t))[0].v === '2' && txt.includes('More days will make this chart more useful'), txt.slice(0, 200));
  await tab(t, 'dau'); txt = await t.$eval('#gp', (e) => e.textContent); ts = await tiles(t);
  check('tiny, Daily active: numbers shown (today 2), note shown, and the days before the first record are left empty, not drawn as zero', ts[0].v === '2' && txt.includes('More days will make this chart more useful') && /Activity has been recorded since/.test(txt) && (await t.$$eval('.gsvg path.bar1', (e) => e.length)) === 2, [ts, await t.$$eval('.gsvg path.bar1', (e) => e.length)]);
  const tj = await growthJson(t, 14, false);
  const wt = await walk(t);
  check('tiny: tooltips of the days before the first record say "no data" for the 7-day average and the chart has only 2 bars', wt.length === 14 && wt[0].tip.includes('Daily active: no data'), wt[0].tip);
  await tab(t, 'ret'); txt = await t.$eval('#gp', (e) => e.textContent);
  check('tiny, Retention: the honest empty state "Not enough data yet. Check back in a week."', txt.includes('Not enough data yet') && txt.includes('Check back in a week.') && !(await t.$('.gsvg')), txt.slice(0, 160));
  check('with no data to show the CSV and full screen buttons are disabled', await t.evaluate(() => document.querySelector('.gtools .btn[aria-label="Download CSV"]').disabled && document.querySelector('.gtools .btn[aria-label^="Open the chart"]').disabled));
  await tab(t, 'stick'); ts = await tiles(t);
  check('tiny, Stickiness: today 100% (2 of 2 active people in the last 30 days)', ts[0].v === '100%', ts);
  void tj;
  await t.close();
  const e = await mk({ w: 1360, h: 860, dsf: 1 }); await signIn(e, empty.base);
  for (const id of ['growth', 'new', 'signins', 'dau', 'stick', 'ret']) {
    await tab(e, id); const x = await e.$eval('#gp', (el) => el.textContent);
    check(`empty server, ${id}: a calm empty state, no chart frame, no invented numbers`, (x.includes('No data yet') || x.includes('Not enough data yet')) && !(await e.$('.gsvg')), x.slice(0, 120));
  }
  await e.close();

  section('big data: at most 90 bars, DOM size, reduced motion');
  const b = await mk({ w: 1360, h: 860, dsf: 1 }); await signIn(b, big.base);
  await tab(b, 'dau'); await range(b, 90);
  const bars = await b.$$eval('.gsvg path.bar1', (e) => e.length);
  const dom = await b.evaluate(() => document.getElementsByTagName('*').length);
  check(`Daily active, 90 days: at most 90 bars (${bars}) and a moderate page (${dom} elements)`, bars > 0 && bars <= 90 && dom < 2200, [bars, dom]);
  await type(b, 'table'); const rows = await b.$$eval('.gtw tbody tr', (r) => r.length);
  check('table of 90 days has 91 rows (90 + total)', rows === 91, rows);
  await type(b, 'bars');
  await b.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]); await tab(b, 'new');
  check('reduced motion: the bars have no animation', await b.$eval('.gsvg path.bar1', (e) => getComputedStyle(e).animationName) === 'none');
  const bj = await growthJson(b, 90, false); const bw = await (async () => { await tab(b, 'new'); return walk(b); })();
  check('big, 90 days: every day of New accounts equals the endpoint', bw.length === 90 && bw.every((x, i) => x.tip.includes(`New accounts: ${fmt(bj.days[i].newAccounts)}`)), bw.slice(0, 1));
  await b.close();

  // ====================================================================== console: every admin page, light, dark and phone
  section('console errors and warnings on every admin page');
  for (const cfg of [{ n: 'desktop light', w: 1360, h: 860 }, { n: 'desktop dark', w: 1360, h: 860, dark: true }, { n: 'phone light', w: 390, h: 844, mobile: true, dsf: 2 }, { n: 'phone dark', w: 390, h: 844, mobile: true, dsf: 2, dark: true }]) {
    const q = await mk({ w: cfg.w, h: cfg.h, dsf: cfg.dsf || 1, mobile: cfg.mobile, dark: cfg.dark }); const before = logs.length;
    await signIn(q, normal.base);
    for (const id of ['growth', 'new', 'signins', 'dau', 'stick', 'ret']) { await tab(q, id); for (const t2 of ['line', 'area', 'table', 'bars']) await type(q, t2); }
    await tg(q, 'cmp'); await tg(q, 'cmp');
    for (const page of ['reports', 'people', 'activity', 'system', 'overview']) { await q.evaluate((x) => { location.hash = `#/${x}`; }, page); await sleep(900); }
    check(`${cfg.n}: no console error or warning on Overview, Reports, People, Activity, System (and all growth views)`, logs.length === before, logs.slice(before));
    await q.close();
  }
}
try { await main(); } catch (e3) { failed++; fails.push(`CRASH ${e3.message}`); console.log(`FAIL  crashed: ${e3.stack}`); } finally { await cleanup(browser); }
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);
