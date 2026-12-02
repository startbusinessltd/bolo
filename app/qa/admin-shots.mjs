// Drives the admin panel in headless Edge (DevTools Protocol through puppeteer-core) and saves one PNG per step of the flow.
// It seeds its own data folder, starts its own throwaway servers (ports 8890 and 8891) and stops them again.
//   node qa/admin-shots.mjs <output folder>
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || 'shots');
const IND = path.join(OUT, 'individual');
fs.mkdirSync(IND, { recursive: true });
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const KEY = 'bolo-demo-key';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-admin-demo-'));
const data = path.join(tmp, 'data'); const data2 = path.join(tmp, 'data2'); const profile = path.join(tmp, 'edge');
execSync(`node "${path.join(APP, 'qa', 'seed-admin-demo.mjs')}" "${data}"`, { stdio: 'inherit' });
fs.mkdirSync(data2);

const kids = [];
function server(port, dir, env) {
  const k = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(port), DATA_DIR: dir, MOD_WEBHOOK_URL: '', GROQ_API_KEY: 'demo-not-real', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: 'demo-not-real', ...env }, stdio: 'ignore' });
  kids.push(k); return k;
}
async function waitUp(port) { for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/admin/ping`)).ok) return; } catch { /* not yet */ } await sleep(250); } throw new Error(`server ${port} did not start`); }
server(8890, data, { ADMIN_KEY: KEY }); server(8891, data2, { ADMIN_KEY: '' });
await waitUp(8890); await waitUp(8891);
const BASE = 'http://127.0.0.1:8890/api/admin';

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: profile, args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
const logs = [];
let step = 'start';
async function newPage(w, h, dsf, mobile) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dsf, isMobile: mobile, hasTouch: mobile });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }]);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push({ step, type: m.type(), text: m.text().slice(0, 200) }); });
  page.on('pageerror', (e) => logs.push({ step, type: 'pageerror', text: String(e.message).slice(0, 200) }));
  return page;
}
const settle = (ms = 450) => sleep(ms);
const text = (page, sel, t) => page.evaluateHandle((s, x) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(x)) || null, sel, t);
async function clickText(page, sel, t) { const hnd = await text(page, sel, t); const el = hnd.asElement(); if (!el) throw new Error(`no ${sel} with "${t}"`); await el.click(); }
async function shot(page, name, tall = false) {
  if (!name.startsWith('10-')) await page.waitForFunction(() => !document.querySelector('.toast'), { timeout: 9000 }).catch(() => {});
  await page.mouse.move(2, 2); await settle();
  let vp = null;
  if (tall) { vp = page.viewport(); const h = await page.evaluate(() => Math.min(2600, document.documentElement.scrollHeight)); await page.setViewport({ ...vp, height: Math.max(h, vp.height) }); await settle(600); }
  await page.screenshot({ path: path.join(IND, `${name}.png`) });
  if (vp) { await page.setViewport(vp); await settle(300); }
  console.log('shot', name);
}
async function signIn(page, key) {
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#gk');
  await page.type('#gk', key); await page.click('button[type=submit]');
}
const nav = async (page, hash, sel) => { await page.evaluate((x) => { location.hash = x; }, hash); await page.waitForSelector(sel); await settle(); };

try {
  // ---------------- desktop, light
  step = '01';
  const d = await newPage(1360, 860, 1.5, false);
  await d.goto(BASE, { waitUntil: 'networkidle0' }); await d.waitForSelector('#gk'); await settle(); await shot(d, '01-signin_desktop_light');
  step = '02-wrongkey';
  await d.type('#gk', 'not-the-key'); await d.click('button[type=submit]'); await d.waitForSelector('.gerr:not([hidden])'); await settle(600); await shot(d, '02-signin-wrong-key_desktop_light');
  step = '03';
  await d.goto('http://127.0.0.1:8891/api/admin', { waitUntil: 'networkidle0' }); await d.waitForSelector('.gicon'); await shot(d, '03-not-configured_desktop_light');
  step = '04';
  await d.goto(BASE, { waitUntil: 'networkidle0' }); await d.waitForSelector('#gk');
  await d.type('#gk', KEY); await d.click('button[type=submit]');
  await d.waitForSelector('.kpi'); await d.waitForSelector('.gsvg'); await d.waitForFunction(() => document.querySelectorAll('.kpi').length === 7 && document.querySelector('.row'));
  await shot(d, '04-overview_desktop_light');
  step = '05';
  const bb = await (await d.$('.gsvg')).boundingBox(); await d.mouse.move(bb.x + bb.width * 0.7, bb.y + bb.height * 0.5); await settle(350);
  await d.screenshot({ path: path.join(IND, '05-chart-tooltip_desktop_light.png') }); console.log('shot 05');
  step = '06';
  await clickText(d, '#nav a', 'Reports'); await d.waitForSelector('.case'); await shot(d, '06-reports-open_desktop_light');
  step = '07';
  await clickText(d, '.seg button', 'Needs review'); await settle(700); await shot(d, '07-reports-needs-review_desktop_light');
  step = '08';
  await clickText(d, 'a.case', 'luna_k'); await d.waitForSelector('.layer.drawer.in'); await settle(500); await shot(d, '08-case-drawer-underage_desktop_light');
  step = '09';
  await clickText(d, '.layer.drawer button', 'Ban'); await d.waitForSelector('.layer.dialog.in'); await settle(400); await shot(d, '09-ban-confirm_desktop_light');
  // keyboard checks while the dialog is open: Tab stays inside it, Esc closes it
  const trapped = await (async () => { for (let i = 0; i < 8; i++) await d.keyboard.press('Tab'); return d.evaluate(() => !!document.activeElement.closest('.layer.dialog')); })();
  await d.keyboard.press('Escape'); await settle(300);
  const dialogGone = await d.evaluate(() => !document.querySelector('.layer.dialog'));
  await d.keyboard.press('Escape'); await settle(300);
  console.log('focus trapped in dialog:', trapped, '| Esc closed dialog:', dialogGone, '| drawer closed too:', await d.evaluate(() => !document.querySelector('.layer')));
  step = '10';
  await clickText(d, '.seg button', 'Open'); await settle(500);
  await clickText(d, 'a.case', 'noor_n'); await d.waitForSelector('.layer.drawer.in'); await settle(400);
  await d.type('#cn', 'Two reports in one day, pausing while we look'); await clickText(d, '.layer.drawer button', 'Pause 24 h');
  await d.waitForSelector('.toast'); await settle(500);
  await d.keyboard.press('Escape'); await settle(450); await shot(d, '10-after-action-toast_desktop_light');
  step = '12';
  await clickText(d, '#nav a', 'People'); await d.waitForSelector('.tbl tbody tr'); await shot(d, '12-people_desktop_light');
  step = '13';
  await clickText(d, '#nav a', 'Activity'); await d.waitForSelector('.tl li'); await shot(d, '13-activity-log_desktop_light');
  step = '14';
  await clickText(d, '#nav a', 'System'); await d.waitForSelector('.tile'); await shot(d, '14-system_desktop_light');
  // access log tab (checked, not part of the 14 steps)
  step = 'access-tab';
  await clickText(d, '#nav a', 'Activity'); await d.waitForSelector('.tl li'); await clickText(d, '.seg button', 'Sign-ins to admin'); await settle(600);
  console.log('admin sign-ins tab rows:', await d.$$eval('.tl li', (l) => l.length));

  // ---------------- desktop, dark (manual switch)
  step = 'dark';
  await clickText(d, '#tsw1 button', 'Dark'); await settle(300);
  await nav(d, '#/overview', '.kpi'); await d.waitForSelector('.gsvg'); await shot(d, '04-overview_desktop_dark');
  await nav(d, '#/reports', '.case'); await shot(d, '06-reports-open_desktop_dark');
  await clickText(d, 'a.case', 'luna_k'); await d.waitForSelector('.layer.drawer.in'); await settle(500); await shot(d, '08-case-drawer-underage_desktop_dark');
  await d.keyboard.press('Escape'); await settle(300);
  await nav(d, '#/system', '.tile'); await shot(d, '14-system_desktop_dark');
  await clickText(d, '#tsw1 button', 'Light'); await settle(300);

  // ---------------- mobile, light
  step = 'mobile';
  const m = await newPage(390, 844, 2, true);
  await m.goto(BASE, { waitUntil: 'networkidle0' }); await m.waitForSelector('#gk'); await shot(m, '01-signin_mobile_light');
  await m.type('#gk', KEY); await m.click('button[type=submit]'); await m.waitForSelector('.kpi'); await m.waitForSelector('.gsvg'); await settle(500); await shot(m, '04-overview_mobile_light', true);
  await clickText(m, '#nav a', 'Reports'); await m.waitForSelector('.case'); await shot(m, '06-reports-open_mobile_light', true);
  await clickText(m, 'a.case', 'luna_k'); await m.waitForSelector('.layer.drawer.in'); await settle(500); await shot(m, '08-case-drawer-underage_mobile_light');
  await m.keyboard.press('Escape'); await settle(300);
  await clickText(m, '#nav a', 'People'); await m.waitForSelector('.tbl tbody tr'); await shot(m, '12-people_mobile_light', true);
  await clickText(m, '#nav a', 'System'); await m.waitForSelector('.tile'); await shot(m, '14-system_mobile_light', true);
  const noScroll = await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  console.log('mobile: no sideways scroll on System page:', noScroll);
  await m.close();

  // ---------------- step 11: dismiss every open case through the UI, then show "All clear"
  step = '11';
  await nav(d, '#/reports', '.case'); await clickText(d, '.seg button', 'Open'); await settle(500);
  for (let guard = 0; guard < 12 && (await d.$('a.case')); guard++) {
    await d.click('a.case'); await d.waitForSelector('.layer.drawer.in'); await settle(350);
    await clickText(d, '.layer.drawer button', 'Dismiss'); await d.waitForSelector('.toast'); await settle(500);
    await d.keyboard.press('Escape'); await settle(500);
  }
  await d.waitForFunction(() => [...document.querySelectorAll('.empty h2')].some((e) => e.textContent === 'All clear')); await shot(d, '11-all-clear_desktop_light');
  step = 'end';
  const real = logs.filter((l) => l.step !== '02-wrongkey');
  console.log('console messages (errors and warnings), excluding the deliberate wrong-key 401:', real.length, JSON.stringify(real));
  console.log('console messages during the wrong-key step (browser logs a failed 401 itself):', JSON.stringify(logs.filter((l) => l.step === '02-wrongkey')));
} catch (e) { console.error('FAILED at step', step, e.stack); process.exitCode = 1; } finally {
  await browser.close().catch(() => {});
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  await sleep(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* edge may hold the profile for a moment */ }
}
