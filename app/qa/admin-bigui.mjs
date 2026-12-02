// Checks the admin app in headless Edge on the BIG data folder and on the failure paths: DOM size, render time, console output,
// offline banner and retry, the "too many tries" message and the "key too short" screen.
//   (start a server on the big folder at 8892 first)   node qa/admin-bigui.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-admin-ui-'));
const kids = [];
const srv = (port, env) => { const d = path.join(tmp, String(port)); fs.mkdirSync(d); const k = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(port), DATA_DIR: d, MOD_WEBHOOK_URL: '', ...env }, stdio: 'ignore' }); kids.push(k); };
srv(8891, { ADMIN_KEY: 'limit-test-key-1234', ADMIN_FAIL_MAX: '2' });
srv(8893, { NODE_ENV: 'production', AUTH_SECRET: 'x'.repeat(40), FAST2SMS_API_KEY: 'n', TRUST_PROXY: '1', ADMIN_KEY: 'tooshort' });
await sleep(4000);
const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: path.join(tmp, 'edge'), args: ['--no-first-run'] });
const logs = [];
const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
await page.setViewport({ width: 1360, height: 860 });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text().slice(0, 120)}`); });
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const dom = () => page.evaluate(() => document.getElementsByTagName('*').length);
const click = async (sel, t) => { const h = await page.evaluateHandle((s, x) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(x)), sel, t); await h.asElement().click(); };
try {
  const BIG = 'http://127.0.0.1:8892/api/admin';
  await page.goto(BIG, { waitUntil: 'networkidle0' });
  await page.type('#gk', 'bolo-demo-key'); const t0 = Date.now(); await page.click('button[type=submit]');
  await page.waitForSelector('.kpi'); await page.waitForSelector('.gsvg'); await page.waitForFunction(() => document.querySelectorAll('.kpi').length === 7);
  console.log(`overview on 5,000 accounts: shown ${Date.now() - t0} ms after pressing Open dashboard, ${await dom()} DOM elements`);
  const t1 = Date.now(); await click('#nav a', 'People'); await page.waitForSelector('.tbl tbody tr');
  console.log(`people page: ${Date.now() - t1} ms, rows on screen ${await page.$$eval('.tbl tbody tr', (r) => r.length)} of ${await page.$eval('p[aria-live]', (e) => e.textContent)}, DOM ${await dom()}`);
  const t2 = Date.now(); await click('.pager button', 'Next'); await page.waitForFunction(() => document.querySelector('.pager .num').textContent.startsWith('51'));
  console.log(`next page of people: ${Date.now() - t2} ms, rows ${await page.$$eval('.tbl tbody tr', (r) => r.length)}`);
  await page.type('input[type=search]', 'sunny'); await sleep(900);
  console.log('search "sunny":', await page.$eval('p[aria-live]', (e) => e.textContent));
  const t3 = Date.now(); await click('#nav a', 'Reports'); await page.waitForSelector('.case');
  console.log(`reports page: ${Date.now() - t3} ms, cards ${await page.$$eval('a.case', (r) => r.length)}, DOM ${await dom()}`);
  await click('.seg button', 'All'); await sleep(600);
  console.log('reports "All" cards on the page:', await page.$$eval('a.case', (r) => r.length), '| pager:', await page.$eval('.pager .num', (e) => e.textContent).catch(() => 'none'));
  await click('#nav a', 'Activity'); await page.waitForSelector('.tl li'); console.log('activity rows (cap 200):', await page.$$eval('.tl li', (r) => r.length), 'DOM', await dom());
  await click('#nav a', 'System'); await page.waitForSelector('.tile');
  // offline: a calm banner with Try again
  await page.setOfflineMode(true); await page.click('#rf'); await page.waitForSelector('.banner');
  console.log('offline banner:', await page.$eval('.banner', (e) => e.textContent));
  await page.setOfflineMode(false); await click('.banner button', 'Try again'); await page.waitForFunction(() => !document.querySelector('.banner')); console.log('banner gone after Try again: true');
  // sign out clears both storages
  await click('#out1', 'Sign out'); await page.waitForSelector('#gk');
  console.log('after sign out, stored key:', JSON.stringify(await page.evaluate(() => [sessionStorage.getItem('boloAdminKey'), localStorage.getItem('boloAdminKey')])));
  // "keep me signed in" uses localStorage, the default sessionStorage
  await page.type('#gk', 'bolo-demo-key'); await page.click('#gkeep'); await page.click('button[type=submit]'); await page.waitForSelector('.kpi');
  console.log('keep-me-signed-in stored in:', JSON.stringify(await page.evaluate(() => [sessionStorage.getItem('boloAdminKey') ? 'session' : null, localStorage.getItem('boloAdminKey') ? 'local' : null])));
  // a 401 anywhere returns to the sign-in gate: change the stored key under the page and refresh
  await page.evaluate(() => { localStorage.setItem('boloAdminKey', 'changed'); });
  await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('#gk'); console.log('stale stored key sends the person back to the sign-in screen:', true);
  console.log('gate message:', JSON.stringify(await page.$eval('.gerr', (e) => e.textContent).catch(() => '(none)')));
  // too many tries
  await page.goto('http://127.0.0.1:8891/api/admin', { waitUntil: 'networkidle0' });
  for (let i = 0; i < 3; i++) { await page.$eval('#gk', (e) => { e.value = ''; }); await page.type('#gk', `bad-${i}`); await page.click('button[type=submit]'); await page.waitForFunction((n) => { const e = document.querySelector('.gerr'); return e && !e.hidden && e.textContent && !document.querySelector('.btn.busy'); }, {}, i); await sleep(300); }
  console.log('after 3 wrong keys (limit 2):', await page.$eval('.gerr', (e) => e.textContent));
  await page.goto('http://127.0.0.1:8893/api/admin', { waitUntil: 'networkidle0' }); await page.waitForSelector('.gicon');
  console.log('production, short key:', await page.$eval('.gcard p', (e) => e.textContent));
  console.log('console errors/warnings:', logs.length, JSON.stringify(logs.filter((l) => !/401|429/.test(l))));
} catch (e) { console.error('FAILED', e.stack); process.exitCode = 1; } finally {
  await browser.close().catch(() => {}); for (const k of kids) try { k.kill(); } catch { /* gone */ }
  await sleep(500); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* busy */ }
}
