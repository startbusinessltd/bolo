// Compact-layout test (PRD premium-word-matching section 7): the learning screens in a real headless Chrome/Edge at six phone/tablet/desktop sizes (+ a landscape phone).
// Asserts per screen and size: no horizontal overflow, every button/link/input >= 44 px and labelled, the primary action is reachable (not clipped, not covered),
// the chrome uses the safe-area insets. Measures how many px of the first view are content (360x640). REAL backend (same seed as v19-ui-day.mjs), no mock API.
// Run (from app/):  node qa/layout-compact.mjs [--env-file <MySQL settings file>]      Ports: API 8950, web 8951 (Vite).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, call, connectAdmin, dropAll, runner, sleep, stopAll } from './_v19-lib.mjs';
import { adult, learningDb, learningServer } from './_v19-seed.mjs';

const { check, skip, section, summary } = runner('layout-compact');
const CHROME = process.env.BOLO_BROWSER || ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const API_PORT = 8950, WEB_PORT = 8951;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-layout-'));
const SHOTS = path.join(tmp, 'shots'); fs.mkdirSync(SHOTS);
const kids = []; let cfgFile = ''; let browser = null;
const consoleErrors = [];

const SIZES = [[320, 640], [360, 640], [393, 851], [430, 932], [768, 1024], [1280, 800]];
const LAND = [844, 390];
const JOURNEY = [
  ['journey-home', '/journey'], ['start-flow', '/journey/start'], ['assessment', '/journey/assessment'], ['picker', '/journey/choose'], ['roadmap', '/journey/roadmap'],
  ['day-lesson', '/journey/day/1'], ['block-vocab', '/journey/day/1/block/vocab'], ['exercise', '/journey/day/1/block/vocab', 'exercise'], ['tutor-chat', '/journey/day/1/block/speaking'],
  ['milestone', '/journey/milestone/cp1'], ['catch-up', '/journey/catchup'], ['revision', '/journey/revision'], ['report', '/journey/report'],
];
const CLASSIC = [['classic-vocab', '/vocab'], ['classic-games', '/games'], ['classic-tutor', '/tutor']];

async function startWeb() {
  cfgFile = path.join(APP, 'node_modules', '.bolo-layout-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false, proxy: { '/api': { target: 'http://127.0.0.1:${API_PORT}', ws: true } } } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error(`vite did not start on ${WEB_PORT} (busy? wait and retry)`);
}
async function phone(seed, w, h, mobile = true) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.evaluateOnNewDocument((seed) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: seed, version: 0 })); sessionStorage.setItem('seeded', '1'); }
  }, seed);
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  return { ctx, page };
}
const seedFor = (a) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: 'en', companionId: 'kai', name: 'Asha Verma', ageGate: true, ageBand: '18+', sessions: [{ id: 'v19-seed', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Warm-up chat', kind: 'chat', transcript: [], xp: 10 }] });
const has = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].some((x) => !x.closest('[aria-hidden="true"]')), sel);
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return fn(); }
async function settle(page) {
  await waitFor(async () => !(await has(page, '[data-state=loading]')), 8000);
  // a slow machine can make the feature check time out: press "Try again" (up to 3 times) so the real screen is measured, not the error card
  for (let i = 0; i < 3 && await has(page, '[data-state=off][data-reason=ERROR]'); i++) {
    await page.evaluate(() => { const b = [...document.querySelectorAll('main button')].find((x) => /try again/i.test(x.textContent)); b?.click(); });
    await sleep(1500);
  }
  await sleep(400);
}

/** All the geometry checks for the screen in front of the page, in one evaluate. Bounds are the stage (the phone frame / column), not the window. */
function probe() {
  const stage = document.getElementById('stage'); const sr = stage.getBoundingClientRect();
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
  const main = [...document.querySelectorAll('main')].filter(vis).pop();
  const out = { wide: [], small: [], unlabeled: [], primary: null, chrome: null, stage: [Math.round(sr.width), Math.round(sr.height)] };
  if (!main) { out.noMain = true; return out; }
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
  for (const e of main.querySelectorAll('*')) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect();
    let sb = e.parentElement; let inScroll = false;
    while (sb && sb !== stage) { const o = getComputedStyle(sb).overflowX; if ((o === 'auto' || o === 'scroll') && sb.scrollWidth > sb.clientWidth + 1) { inScroll = true; break; } sb = sb.parentElement; }
    if ((r.right > sr.right + 1.5 || r.left < sr.left - 1.5) && !inScroll && !e.closest('[data-decor]') && !/blur|aurora|confetti/i.test(String(e.className))) out.wide.push(`${e.tagName}.${String(e.className).slice(0, 30)} ${Math.round(r.left - sr.left)}..${Math.round(r.right - sr.left)}/${Math.round(sr.width)}`);
    if (e.matches('button, a[href], input, textarea, select')) {
      if (r.height < 43.5) out.small.push(`${name(e)} ${Math.round(r.height)}px`);
      if (!name(e) && !e.getAttribute('aria-labelledby') && !e.getAttribute('title')) out.unlabeled.push(e.outerHTML.slice(0, 80));
    }
  }
  // primary action: the visible .lip / start / continue buttons; scroll it into view and check it is inside the stage and on top
  const prim = [...main.querySelectorAll('button.lip, [data-testid=start-day], [data-testid=ex-check], [data-testid=card-next]')].filter(vis).pop();
  if (prim) {
    prim.scrollIntoView({ block: 'nearest' });
    const r = prim.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const top = document.elementFromPoint(cx, cy);
    out.primary = { name: name(prim), inside: r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1 && r.left >= sr.left - 1 && r.right <= sr.right + 1, onTop: !!top && (prim === top || prim.contains(top) || top.contains(prim)), h: Math.round(r.height) };
  }
  const hdr = main.querySelector(':scope > header'); const bar = main.querySelector(':scope > .action-bar');
  const sc = [...main.children].find((c) => c.tagName === 'DIV' && /overflow-(y-auto|hidden)/.test(c.className) && !c.classList.contains('action-bar'));
  const cs = sc ? getComputedStyle(sc) : null;
  out.chrome = { hdr: hdr ? Math.round(hdr.getBoundingClientRect().height) : 0, bar: bar ? Math.round(bar.getBoundingClientRect().height) : 0, view: sc ? sc.clientHeight : 0, scroll: sc ? sc.scrollHeight : 0, padTop: cs ? parseFloat(cs.paddingTop) : 0, padBottom: cs ? parseFloat(cs.paddingBottom) : 0, barPadBottom: bar ? parseFloat(getComputedStyle(bar).paddingBottom) : null, barPadTop: bar ? parseFloat(getComputedStyle(bar).paddingTop) : null };
  out.pageWide = document.documentElement.scrollWidth > window.innerWidth + 1 ? document.documentElement.scrollWidth : 0;
  return out;
}

const results = []; // {size, screen, chrome}
async function visit(pg, w, h, [id, route, mode]) {
  await pg.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
  await settle(pg);
  if (mode === 'exercise') {
    for (let i = 0; i < 14 && !(await has(pg, '[data-exercise]')); i++) { const ok = await pg.evaluate(() => { const b = [...document.querySelectorAll('[data-testid=card-next]')].pop(); if (b) { b.click(); return true; } return false; }); if (!ok) break; await sleep(350); }
    await sleep(500);
  }
  const p = await pg.evaluate(probe);
  p.state = await pg.evaluate(() => [...document.querySelectorAll('main [data-state]')].map((e) => e.getAttribute('data-state')).slice(0, 2).join('/'));
  check(`${w}x${h} ${id}: real screen rendered (not a network error card)`, !(await has(pg, '[data-state=off][data-reason=ERROR]')), p.state);
  const tag = `${w}x${h} ${id}`;
  check(`${tag}: no horizontal overflow, 44 px targets, labelled`, !p.wide.length && !p.small.length && !p.unlabeled.length && !p.pageWide && !p.noMain, p);
  if (p.primary) check(`${tag}: primary action "${p.primary.name}" is inside the screen, reachable and not covered`, p.primary.inside && p.primary.onTop && p.primary.h >= 44, p.primary);
  if (p.chrome?.bar) check(`${tag}: footer bar padding is compact but keeps the bottom inset (>= 10 px)`, p.chrome.barPadBottom >= 10 && p.chrome.barPadTop <= 8 + 0.5, p.chrome);
  await pg.screenshot({ path: path.join(SHOTS, `${w}x${h}-${id}.png`) });
  results.push({ size: `${w}x${h}`, id, state: p.state, ...p.chrome });
  return p;
}

async function main() {
  if (!CHROME) { skip('browser parts', 'no Chrome or Edge found'); return; }
  const why = await connectAdmin();
  if (why) { skip('real backend parts', `no MySQL: ${why}`); return; }
  const db = await learningDb();
  const s = await learningServer(API_PORT, db);
  check('real server started (PROGRAMS_ON=1) on the mini-release content', !s.exited, s.log().slice(-300));
  await startWeb();
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: fs.mkdtempSync(path.join(tmp, 'chrome-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });

  const A = await adult(s);
  const e = (await call(s, A.token, 'POST', '/api/enrollments', { lang: 'en', programCode: 'p30', goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: 'p30' } })).json;
  check('enrolled (real API)', !!e.enrollmentId, e);
  {
    const su = await phone(seedFor(A), 360, 780);
    await su.page.goto(`${WEB}/journey/day/1`, { waitUntil: 'domcontentloaded' });
    await waitFor(() => has(su.page, '[data-testid=start-day]'), 30000);
    await su.page.evaluate(() => document.querySelector('[data-testid=start-day]')?.click());
    check('day 1 started so the block screens open', !!(await waitFor(() => has(su.page, '[data-testid=block-list]'), 30000)));
    await su.ctx.close();
  }

  section('1. safe areas and tokens');
  {
    const pg = (await phone(seedFor(A), 360, 640)).page;
    await pg.goto(`${WEB}/journey/day/1`, { waitUntil: 'domcontentloaded' }); await settle(pg);
    const css = await pg.evaluate(() => [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules].map((r) => r.cssText); } catch { return []; } }).join('\n'));
    const t = await pg.evaluate(() => { const cs = getComputedStyle(document.documentElement); return { sec: cs.getPropertyValue('--sec-gap'), hdr: cs.getPropertyValue('--hdr-h') }; });
    const tok = (n) => (new RegExp(`--${n}:\\s*([^;]+);`).exec(css) || [])[1] || '';
    check('footer, page top/bottom and side padding tokens are built on env(safe-area-inset-*)', /env\(safe-area-inset-bottom\)/.test(tok('foot-bottom')) && /env\(safe-area-inset-top\)/.test(tok('page-top')) && /env\(safe-area-inset-bottom\)/.test(tok('page-bottom')) && /env\(safe-area-inset-left\)/.test(tok('safe-l')) && /env\(safe-area-inset-right\)/.test(tok('safe-r')), [tok('foot-bottom'), tok('page-top'), tok('safe-l')]);
    check('360x640 gets the tight tokens (sec-gap 10, header 48)', t.sec.trim() === '10px' && t.hdr.trim() === '48px', t);
    check('stage uses dvh with a vh fallback and no frame in a landscape phone', /100dvh/.test(css) && /max-height:\s*500px/.test(css));
  }

  const first = {};
  const only = (process.argv.find((a) => a.startsWith('--sizes=')) || '').slice(8).split(',').filter(Boolean);
  for (const [w, h] of [...SIZES, LAND]) {
    if (only.length && !only.includes(`${w}x${h}`)) continue;
    section(`2. ${w}x${h}`);
    const mobile = w < 1000;
    const { ctx, page } = await phone(seedFor(A), w, h, mobile);
    for (const r of [...JOURNEY, ...CLASSIC]) { try { await visit(page, w, h, r); } catch (err) { check(`${w}x${h} ${r[0]}: opened`, false, String(err).slice(0, 200)); } }
    if (w === 768) {
      const st = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.left)]; });
      check('tablet: content column is 640 px wide and centred (not a 412 px sliver)', st[0] === 640 && st[1] === 64, st);
    }
    if (w === 1280) {
      const st = await page.evaluate(() => Math.round(document.getElementById('stage').getBoundingClientRect().width));
      check('desktop (fine pointer): the 412 px phone frame is kept', st === 412, st);
    }
    if (w === LAND[0]) {
      const st = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
      check('landscape phone: no frame, the stage fills the window', st[0] === w && st[1] === h, st);
    }
    await ctx.close();
  }

  section('3. content height on a 360x640 phone (px of the first view, measured now)');
  const rows = results.filter((r) => r.size === '360x640');
  for (const r of rows) console.log(`  ${r.id.padEnd(14)} [${(r.state || '-').padEnd(10)}] header ${String(r.hdr).padStart(3)}  footer ${String(r.bar).padStart(3)}  content view ${String(r.view).padStart(3)} px  padTop ${r.padTop} padBottom ${r.padBottom}  scroll length ${r.scroll} px`);
  const withHdr = rows.filter((r) => r.hdr).length, withBar = rows.filter((r) => r.bar).length;
  // old chrome (read from the code before this change): header min 56 + top 14 + bottom 8 = 66 px; footer pt-12 + pb-18; headerless top pad 20
  const gain = rows.reduce((a, r) => a + (r.hdr ? 66 - r.hdr : 0) + (r.bar ? 12 : 0) + (!r.hdr && r.padTop ? 4 : 0), 0);
  console.log(`  chrome gain vs the old header/footer values: ${(gain / rows.length).toFixed(1)} px of extra content view per screen on average (${withHdr} screens with header, ${withBar} with a footer bar), plus the shorter scroll length below.`);
  console.log(`\nscreenshots: ${SHOTS}`);
  check('no page errors', !consoleErrors.length, consoleErrors.slice(0, 4));
}

try { await main(); } catch (e) { check('test script ran to the end', false, String(e?.stack || e).slice(0, 700)); }
finally {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* gone */ }
  await stopAll(); await dropAll();
  summary();
}
