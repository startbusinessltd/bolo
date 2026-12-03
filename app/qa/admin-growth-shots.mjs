// Drives the real admin page in headless Edge and saves the growth chart screenshots (own servers on 8885-8887, own temp data, deleted at the end).
//   node qa/admin-growth-shots.mjs <output folder>     then:  python qa/admin-growth-sheets.py <output folder>
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, cleanup, openPage, signIn, click, waitChart, sleep } from './admin-growth-lib.mjs';

const OUT = path.resolve(process.argv[2] || 'shots');
const IND = path.join(OUT, 'individual');
fs.mkdirSync(IND, { recursive: true });
for (const f of fs.readdirSync(IND)) if (f.endsWith('.png')) fs.rmSync(path.join(IND, f));
let browser; const logs = [];
async function main() {
  const normal = await startServer(8885, ['seed-admin-demo.mjs']);
  const tiny = await startServer(8886, ['seed-growth-cases.mjs', 'tiny']);
  const empty = await startServer(8887, ['seed-growth-cases.mjs', 'empty']);
  browser = await launch();
  const mk = (o) => openPage(browser, { logs, ...o });
  async function card(page, name, keep) {
    if (!page.__sty) { page.__sty = true; await page.addStyleTag({ content: '.top,.side{visibility:hidden!important}' }); }
    const el = await page.$('.gr');
    if (keep) { await sleep(450); await el.screenshot({ path: path.join(IND, name + '.png') }); console.log('shot', name); return; }
    await page.mouse.move(2, 2); await page.evaluate(() => window.scrollTo(0, 0)); await sleep(600);
    const r = await el.evaluate((e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y + window.scrollY, width: b.width, height: b.height }; });
    await page.screenshot({ path: path.join(IND, name + '.png'), clip: r, captureBeyondViewport: true }); console.log('shot', name);
  }
  async function full(page, name) { await page.mouse.move(2, 2); const vp = page.viewport(); const ph = vp.isMobile && vp.height > 1500; if (ph) { await page.setViewport({ ...vp, height: 844 }); await sleep(500); } await sleep(400); await page.screenshot({ path: path.join(IND, `${name}.png`) }); console.log('shot', name); if (ph) { await page.setViewport(vp); await sleep(400); } }
  const tab = async (page, id) => { await click(page, `#gt-${id}`); await waitChart(page); };
  const range = async (page, r) => { await click(page, `.gr button[data-r="${r}"]`); await waitChart(page); };
  const type = async (page, t) => { await click(page, `.gr button[data-t="${t}"]`); await waitChart(page); };
  const view = async (page, open) => { const o = await page.$eval('#gopt', (e) => !e.hidden); if (o !== open) await click(page, '.gtools button[aria-controls=gopt]'); await sleep(150); };
  const tg = async (page, id) => { await view(page, true); await click(page, `#tg-${id}`); await waitChart(page); };
  const group = async (page, g) => { await view(page, true); await click(page, `.gr button[data-g="${g}"]`); await waitChart(page); };
  const hover = async (page, frac) => { const b = await (await page.$('.gsvg')).boundingBox(); await page.mouse.move(b.x + b.width * frac, b.y + b.height * 0.45); await sleep(300); };

  for (const dev of [{ d: 'desktop', w: 1360, h: 860, dsf: 1.5, mobile: false }, { d: 'mobile', w: 390, h: 844, dsf: 2, mobile: true }]) {
    for (const dark of [false, true]) {
      const th = dark ? 'dark' : 'light'; const sfx = `${dev.d}_${th}`;
      const page = await mk({ w: dev.w, h: dev.mobile ? 2600 : dev.h, dsf: dev.dsf, mobile: dev.mobile, dark });
      await signIn(page, normal.base);
      let n = 0; const nm = (s) => `${String(++n).padStart(2, '0')}-${s}_${sfx}`;
      await card(page, nm('growth-area'));
      await tab(page, 'new'); await card(page, nm('new-accounts-bars'));
      await tab(page, 'signins'); await card(page, nm('sign-ins-bars-people-line'));
      await tab(page, 'dau'); await card(page, nm('daily-active-bars-7day-average'));
      await tab(page, 'stick'); await card(page, nm('stickiness-line'));
      await tab(page, 'ret'); await card(page, nm('retention-d1-d7'));
      if (!dark || dev.mobile) {
        await tab(page, 'growth'); await range(page, 30); await card(page, nm('range-30-days'));
        await range(page, 90); await card(page, nm('range-90-days'));
        await range(page, 14);
        await tab(page, 'dau'); await type(page, 'line'); await card(page, nm('style-line'));
        await type(page, 'area'); await card(page, nm('style-area'));
        await type(page, 'bars'); await card(page, nm('style-bars'));
        await type(page, 'table'); await card(page, nm('style-table'));
        await type(page, 'bars');
      }
      if (!dark) {
        await tab(page, 'dau'); await hover(page, 0.72); await card(page, nm('tooltip'), true);
        await page.mouse.move(2, 2); await sleep(200); await page.evaluate(() => document.querySelector('.gsvg').focus()); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await sleep(250); await card(page, nm('keyboard-focus-tooltip'), true);
      }
      await tab(page, 'new'); await view(page, true); await card(page, nm('view-options-open'));
      await range(page, 30); await group(page, 'week'); await card(page, nm('group-by-week-so-far'));
      await range(page, 90); await group(page, 'month'); await card(page, nm('group-by-month-90-days'));
      await group(page, 'day'); await range(page, 14);
      await tg(page, 'cmp'); await card(page, nm('compare-previous-period-new'));
      await tab(page, 'dau'); await view(page, true); await card(page, nm('compare-not-possible-explained'));
      await tab(page, 'new'); await tg(page, 'cmp');
      await tg(page, 'cum'); await card(page, nm('running-total-new-accounts'));
      await tg(page, 'cum');
      await tab(page, 'signins'); await tg(page, 'split'); await card(page, nm('stacked-new-vs-returning'));
      await tg(page, 'split');
      await view(page, false);
      await tab(page, 'new'); await tg(page, 'cmp'); await type(page, 'table'); await card(page, nm('table-with-compare'));
      await tg(page, 'cmp'); await type(page, 'bars');
      await page.evaluate(() => { window.__csv = []; const o = URL.createObjectURL; URL.createObjectURL = function (b) { b.text().then((t) => window.__csv.push(t)); return o.call(URL, b); }; });
      await tab(page, 'dau'); await click(page, '.gtools .btn:last-child'); await sleep(500); await full(page, nm('csv-download-button-toast'));
      fs.writeFileSync(path.join(OUT, `csv-sample_${sfx}.txt`), (await page.evaluate(() => window.__csv.join('\n---\n'))) || '');
      await page.waitForFunction(() => !document.querySelector('.toast'), { timeout: 9000 }).catch(() => {}); await click(page, '.gtools .btn[aria-label^="Open the chart"]'); await page.waitForSelector('.layer.dialog.fs.in'); await sleep(700); await full(page, nm('full-screen-dialog'));
      await page.keyboard.press('Escape'); await sleep(350);
      if (dev.mobile && !dark) {
        await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await sleep(300);
        await click(page, '.gtools .btn[aria-label^="Open the chart"]'); await page.waitForSelector('.layer.dialog.fs.in'); await sleep(800); await full(page, nm('full-screen-landscape-phone'));
        await page.keyboard.press('Escape'); await sleep(350);
        await page.setViewport({ width: 390, height: 2600, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await sleep(300);
      }
      await page.close();
    }
    for (const dark of [false, true]) {
      const th = dark ? 'dark' : 'light'; const sfx = `${dev.d}_${th}`;
      const page = await mk({ w: dev.w, h: dev.mobile ? 2600 : dev.h, dsf: dev.dsf, mobile: dev.mobile, dark });
      await signIn(page, tiny.base); let n = 40; const nm = (s) => `${String(++n).padStart(2, '0')}-${s}_${sfx}`;
      await card(page, nm('tiny-data-growth'));
      await tab(page, 'dau'); await card(page, nm('tiny-data-daily-active'));
      if (!dark) { await tab(page, 'new'); await card(page, nm('tiny-data-new-accounts')); await tab(page, 'signins'); await card(page, nm('tiny-data-sign-ins')); await tab(page, 'ret'); await card(page, nm('tiny-data-retention-not-enough')); }
      await page.close();
      const p2 = await mk({ w: dev.w, h: dev.mobile ? 2600 : dev.h, dsf: dev.dsf, mobile: dev.mobile, dark });
      await signIn(p2, empty.base); n = 50;
      await card(p2, nm('empty-no-data-yet')); if (!dark) { await tab(p2, 'dau'); await card(p2, nm('empty-daily-active')); }
      await p2.close();
    }
  }
  console.log('console errors/warnings:', logs.length, JSON.stringify(logs.slice(0, 6)));
  fs.writeFileSync(path.join(OUT, 'console-log.json'), JSON.stringify(logs));
}
try { await main(); } catch (e) { console.error('FAILED', e.stack); process.exitCode = 1; } finally { await cleanup(browser); }
