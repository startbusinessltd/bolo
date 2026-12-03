// Shared helpers for the growth chart browser checks: own temp data folders, own throwaway servers, headless Edge.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
export const KEY = 'bolo-demo-key';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-growth-'));
const kids = [];
const ports = [];
/** seed (node script + args) then start a server on the port; returns its base url */
export async function startServer(port, seedArgs, env = {}) {
  const dir = path.join(tmp, `d${port}`);
  const seed = spawn(process.execPath, [path.join(APP, 'qa', seedArgs[0]), dir, ...seedArgs.slice(1)], { stdio: 'ignore' });
  await new Promise((r) => seed.on('exit', r));
  const k = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(port), DATA_DIR: dir, MOD_WEBHOOK_URL: '', GROQ_API_KEY: 'demo-not-real', FAST2SMS_API_KEY: 'demo-not-real', ADMIN_KEY: KEY, ...env }, stdio: 'ignore' });
  kids.push(k); ports.push(port);
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/admin/ping`)).ok) break; } catch { /* not yet */ } await sleep(250); }
  return { base: `http://127.0.0.1:${port}`, dir };
}
export async function launch() {
  return puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: path.join(tmp, 'edge'), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
}
export async function cleanup(browser) {
  await browser?.close().catch(() => {});
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  await sleep(600);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* edge may hold the profile for a moment */ }
}
export async function openPage(browser, { w, h, dsf = 1, mobile = false, dark = false, logs }) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dsf, isMobile: mobile, hasTouch: mobile });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }]);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs?.push({ type: m.type(), text: m.text().slice(0, 200), url: page.url() }); });
  page.on('pageerror', (e) => logs?.push({ type: 'pageerror', text: String(e.message).slice(0, 200), url: page.url() }));
  return page;
}
export async function signIn(page, base) {
  await page.goto(`${base}/api/admin`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#gk'); await page.type('#gk', KEY); await page.click('button[type=submit]');
  await page.waitForSelector('.gr .gtabs'); await page.waitForFunction(() => document.querySelectorAll('.kpi').length === 7);
  await waitChart(page);
}
/** wait until the card has finished loading (a chart, a table or an empty state) */
export async function waitChart(page) { await page.waitForFunction(() => { const p = document.querySelector('#gp'); return p && !/Loading the growth/.test(p.textContent) && (p.querySelector('.gsvg') || p.querySelector('.gtw') || p.querySelector('.empty')); }, { timeout: 15000 }); await sleep(550); }
export const click = async (page, sel) => { const el = await page.waitForSelector(sel); await el.evaluate((e) => e.scrollIntoView({ block: 'center' })); await sleep(60); try { await el.click(); } catch { await el.evaluate((e) => e.click()); } await sleep(120); };
export const chartNow = async (page) => { await waitChart(page); };
