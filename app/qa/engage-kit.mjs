// Engagement kit test (src/components/engage/*) in a real headless Chrome (Edge as fallback) at 360 px. Run (from app/):  node qa/engage-kit.mjs
// No backend. A throwaway Vite server (port 8955) serves a temporary test page that lives only in this test (qa/.tmp-engage/, removed at the end);
// App.tsx is not touched. Screenshots go to a temp folder that is printed at the end.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BROWSER = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const WEB_PORT = 8955;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const TMPDIR = path.join(APP, 'qa', '.tmp-engage');
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-engage-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEVA = /[\u0900-\u097F]/;
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);
const kids = []; let browser = null; let cfgFile = '';

// ------------------------------------------------------------------ the temporary test page
const HTML = `<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/><title>engage kit</title></head>
<body><div id="root"></div><script type="module" src="/qa/.tmp-engage/main.tsx"></script></body></html>`;
const MAIN = `import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '/src/index.css';
import Settings from '@/screens/Settings';
import { MatchCard, type MatchState } from '@/components/engage/MatchCard';
import { BoloReact, type BoloMood } from '@/components/engage/BoloReact';
import { FeedbackBar } from '@/components/engage/FeedbackBar';
import { LessonProgress } from '@/components/engage/LessonProgress';
import { Burst } from '@/components/engage/Burst';
import { pickLine, linesFor } from '@/components/engage/lines';
import { playResult } from '@/components/engage/sfx';
import { playTone } from '@/lib/course/feedback';
import { useET } from '@/components/engage/text';
import { FeedbackBar as ReExport } from '@/screens/parts/QuizKit';
import { useStore } from '@/lib/store';

const w = window as any;
w.__kit = { pickLine, linesFor, playResult, playTone, reExportSame: ReExport === FeedbackBar, store: useStore };
w.__clicks = {};

function Kit() {
  const et = useET();
  const [a, setA] = useState<MatchState>('idle');
  const [b, setB] = useState<MatchState>('idle');
  const [burst, setBurst] = useState(0);
  const [line, setLine] = useState('');
  const last = useRef('');
  const lang = useStore((s) => s.explainLang);
  const moods: BoloMood[] = ['idle', 'happy', 'excited', 'supportive', 'proud'];
  const states: MatchState[] = ['idle', 'selected', 'correct', 'wrong', 'matched'];
  return (
    <main className="p-5 space-y-4 max-w-full">
      <h1 data-testid="et-title" className="font-display font-extrabold text-[20px]">{et('engage.done.title')}</h1>
      <section data-testid="states" className="grid grid-cols-2 gap-2">
        {states.map((s) => <MatchCard key={s} testId={'mc-' + s} text={s === 'idle' ? 'Hello' : s + ' card'} state={s} onClick={() => { w.__clicks[s] = (w.__clicks[s] || 0) + 1; }} />)}
      </section>
      <section className="grid grid-cols-2 gap-2">
        <MatchCard testId="live-a" text="Wrong one" state={a} onClick={() => { w.__clicks.liveA = (w.__clicks.liveA || 0) + 1; setA('wrong'); setTimeout(() => setA('idle'), 900); }} />
        <MatchCard testId="live-b" text="Right one" state={b} onClick={() => { w.__clicks.liveB = (w.__clicks.liveB || 0) + 1; setB('correct'); setTimeout(() => setB('matched'), 700); }} />
      </section>
      <section className="relative h-10"><button data-testid="burst-go" onClick={() => setBurst((n) => n + 1)} className="min-h-[44px]">burst</button>{burst > 0 && <Burst key={burst} />}</section>
      <section className="space-y-2">
        {moods.map((m) => <div key={m} data-testid={'mood-' + m}><BoloReact mood={m} line={m === 'idle' ? undefined : pickLine(m === 'happy' ? 'right' : m === 'excited' ? 'combo' : m === 'supportive' ? 'wrong' : 'perfect', lang)} /></div>)}
      </section>
      <section>
        <BoloReact mood="happy" line={line} />
        <button data-testid="next-line" className="min-h-[44px]" onClick={() => { const l = pickLine('right', lang, last.current); w.__lines = [...(w.__lines || []), l]; last.current = l; setLine(l); }}>next</button>
      </section>
      <div data-testid="lp-a"><LessonProgress current={2} total={10} combo={1} /></div>
      <div data-testid="lp-b"><LessonProgress current={6} total={10} accuracy={80} xp={12} combo={3} /></div>
      <FeedbackBar tone="rose" title={et('engage.feedback.wrong')} action={<button className="min-h-[44px]">{et('engage.feedback.continue')}</button>} bolo={<BoloReact mood="supportive" line={pickLine('wrong', lang)} />}>body</FeedbackBar>
    </main>
  );
}
const view = new URLSearchParams(location.search).get('view');
ReactDOM.createRoot(document.getElementById('root')!).render(<BrowserRouter>{view === 'settings' ? <Settings /> : <Kit />}</BrowserRouter>);
`;

async function startWeb() {
  fs.mkdirSync(TMPDIR, { recursive: true });
  fs.writeFileSync(path.join(TMPDIR, 'index.html'), HTML);
  fs.writeFileSync(path.join(TMPDIR, 'main.tsx'), MAIN);
  cfgFile = path.join(APP, 'node_modules', '.bolo-engage-vite.config.mjs');
  fs.writeFileSync(cfgFile, `import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: ${JSON.stringify(APP)}, plugins: [react()], define: { __APP_VERSION__: '"0.0.0"' },
  resolve: { alias: { '@': ${JSON.stringify(path.join(APP, 'src'))} } }, server: { host: '127.0.0.1', hmr: false } });`);
  kids.push(spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', cfgFile, '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, stdio: 'ignore' }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${WEB}/qa/.tmp-engage/index.html`)).ok) return; } catch { /* not yet */ } await sleep(500); }
  throw new Error(`vite did not start on ${WEB_PORT} (busy? wait and retry)`);
}
const errors = [];
async function phone({ lang = 'en', reduce = false, theme = 'light', state = {} } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 360, height: 780, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }]);
  await page.evaluateOnNewDocument((lang, theme, state) => {
    window.__osc = 0;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) { const o = AC.prototype.createOscillator; AC.prototype.createOscillator = function () { window.__osc++; return o.apply(this, arguments); }; }
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('bolo-v1', JSON.stringify({ state: { onboarded: true, explainLang: lang, learnLang: 'en', companionId: 'kai', name: 'Asha', settings: { theme, haptics: true }, ...state }, version: 0 }));
      sessionStorage.setItem('seeded', '1');
    }
  }, lang, theme, state);
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR|AbortError|status of 4|status of 5/.test(t)) errors.push(`console.error: ${t.slice(0, 200)}`); });
  return { ctx, page };
}
const open = async (page, q = '') => { await page.goto(`${WEB}/qa/.tmp-engage/index.html${q}`, { waitUntil: 'load' }); await page.waitForSelector('main, [data-testid]', { timeout: 60000 }); await sleep(400); };
const q = (page, sel, fn, ...a) => page.evaluate((sel, fnS, a) => { const e = document.querySelector(sel); return e ? eval(fnS)(e, ...a) : null; }, sel, fn.toString(), a);
const attr = (page, sel, n) => q(page, sel, (e, n) => e.getAttribute(n), n);
const txt = (page, sel) => q(page, sel, (e) => e.textContent.trim());
const count = (page, sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
const tx = (page, sel) => q(page, sel, (e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return { x: m.m41, s: m.a }; });
// click a card inside the page and sample its sideways offset every frame for 400 ms (a puppeteer click is too slow to catch a 0.35 s shake)
const clickAndSample = (page, sel) => page.evaluate((sel) => new Promise((res) => { const e = document.querySelector(sel); let max = 0; const t0 = performance.now(); e.click();
  const tick = () => { const x = Math.abs(new DOMMatrix(getComputedStyle(e).transform).m41); if (x > max) max = x; if (performance.now() - t0 < 400) requestAnimationFrame(tick); else res({ max, state: e.getAttribute('data-state'), icon: e.querySelectorAll('[data-icon=x]').length }); }; tick(); }), sel);
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

async function main() {
  if (!BROWSER) throw new Error('no Chrome or Edge found');
  await startWeb();
  browser = await puppeteer.launch({ executablePath: BROWSER, headless: true, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'engage-chrome-')), args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });

  // ---------------------------------------------------------------- 1. English, full motion
  section('1. cards, Bolo, progress (English, motion on)');
  let { ctx, page } = await phone();
  await open(page);
  check('QuizKit still exports the very same FeedbackBar', await page.evaluate(() => window.__kit.reExportSame));
  const icons = {}; for (const s of ['idle', 'selected', 'correct', 'wrong', 'matched']) icons[s] = await page.evaluate((s) => [...document.querySelectorAll(`[data-testid=mc-${s}] [data-icon]`)].map((e) => e.getAttribute('data-icon')).join(','), s);
  check('each card state has the right data-state', (await Promise.all(['idle', 'selected', 'correct', 'wrong', 'matched'].map((s) => attr(page, `[data-testid=mc-${s}]`, 'data-state')))).join() === 'idle,selected,correct,wrong,matched');
  check('correct has a check icon, wrong has an X icon, others have none', icons.correct === 'check' && icons.wrong === 'x' && !icons.idle && !icons.selected && !icons.matched, icons);
  check('selected is aria-pressed, matched is disabled + aria-disabled', (await attr(page, '[data-testid=mc-selected]', 'aria-pressed')) === 'true' && (await attr(page, '[data-testid=mc-matched]', 'aria-disabled')) === 'true' && (await q(page, '[data-testid=mc-matched]', (e) => e.disabled)) === true);
  check('state is also said in words (not colour only)', (await txt(page, '[data-testid=mc-wrong]')).includes('try again') && (await txt(page, '[data-testid=mc-correct]')).includes('Correct match'));
  const heights = await page.evaluate(() => [...document.querySelectorAll('[data-testid^=mc-],[data-testid^=live-]')].map((e) => Math.round(e.getBoundingClientRect().height)));
  check('every card is at least 56 px tall', heights.every((h) => h >= 56), heights);
  check('matched card ignores a tap', await (async () => { await page.click('[data-testid=mc-matched]').catch(() => {}); return !(await page.evaluate(() => window.__clicks.matched)); })());
  check('a normal card reports its tap', await (async () => { await page.click('[data-testid=mc-idle]'); return (await page.evaluate(() => window.__clicks.idle)) === 1; })());

  const sh = await clickAndSample(page, '[data-testid=live-a]');
  check('wrong card shakes sideways and shows the X', sh.max > 1.5 && sh.state === 'wrong' && sh.icon === 1, sh);
  await sleep(700);
  const t2 = await tx(page, '[data-testid=live-a]');
  check('after the parent resets it, the card is idle and still', (await attr(page, '[data-testid=live-a]', 'data-state')) === 'idle' && Math.abs(t2.x) < 0.5, t2);
  await page.click('[data-testid=live-b]');
  await sleep(120);
  check('right card turns correct and a burst appears', (await attr(page, '[data-testid=live-b]', 'data-state')) === 'correct' && (await count(page, '[data-testid=burst]')) >= 1);
  await sleep(1000);
  check('the burst removes itself, the card ends matched and locked', (await count(page, '[data-testid=burst]')) === 0 && (await attr(page, '[data-testid=live-b]', 'data-state')) === 'matched');
  await page.evaluate(() => { window.__clicks.liveB = 0; }); await page.click('[data-testid=live-b]').catch(() => {});
  check('tapping the matched live card does nothing', (await page.evaluate(() => window.__clicks.liveB)) === 0);

  const moods = { idle: false, happy: true, excited: true, supportive: false, proud: true };   // supportive draws no picture
  for (const [m, badge] of Object.entries(moods)) {
    const ok = (await attr(page, `[data-testid=mood-${m}] [data-testid=bolo-react]`, 'data-mood')) === m && ((await count(page, `[data-testid=mood-${m}] [data-testid=bolo-badge]`)) === 1) === badge && (await count(page, `[data-testid=mood-${m}] [data-testid=bolo-ring]`)) === (m === 'supportive' ? 0 : 1);
    check(`BoloReact mood ${m}: ${m === 'supportive' ? 'no picture' : `ring${badge ? ' + badge icon' : ', no badge'}`}`, ok);
  }
  // CHANGED (matching-game redesign, docs/prd/premium-word-matching.md): Bolo's face is now the original parrot (BoloMascot, inline SVG) instead of the companion photo.
  // The companion id is still reported in data-companion; the photo stays available through the `face="companion"` prop (tutor chat) and is not drawn by default.
  check('Bolo is the parrot by default (SVG face, the chosen companion id still reported, no photo drawn)', (await attr(page, '[data-testid=mood-happy] [data-testid=bolo-react]', 'data-companion')) === 'kai' && (await count(page, '[data-testid=mood-happy] [data-testid=bolo-parrot]')) === 1 && (await count(page, '[data-testid=mood-happy] img')) === 0 && (await attr(page, '[data-testid=mood-happy] [data-testid=bolo-parrot]', 'data-mood')) === 'happy');
  check('the line sits in a polite live region', await q(page, '[data-testid=mood-happy] [data-testid=bolo-line]', (e) => e.parentElement.getAttribute('aria-live')) === 'polite');
  for (let i = 0; i < 40; i++) await page.click('[data-testid=next-line]');
  const lines = await page.evaluate(() => window.__lines);
  check('40 lines picked, never the same twice in a row, more than one kind', lines.length === 40 && lines.every((l, i) => i === 0 || l !== lines[i - 1]) && new Set(lines).size > 2, lines.slice(0, 8));
  const stress = await page.evaluate(() => { const k = window.__kit; const bad = []; for (const lang of ['en', 'hi', 'ta', 'fr']) for (const kind of ['right', 'wrong', 'combo', 'done', 'perfect']) { let last = ''; for (let i = 0; i < 300; i++) { const l = k.pickLine(kind, lang, last); if (!l || l === last) bad.push(`${lang}/${kind}`); last = l; } } return bad; });
  check('pickLine: 300 draws per kind and language, never empty or repeating', stress.length === 0, stress);
  check('wrong lines never say "wrong" (no blame)', await page.evaluate(() => ['en', 'hi'].every((l) => window.__kit.linesFor('wrong', l).every((s) => !/wrong|incorrect|गलत/i.test(s)))));
  check('progress A: "2 of 10", no XP, no accuracy, combo chip hidden at 1', (await txt(page, '[data-testid=lp-a] [data-testid=lp-count]')) === '2 of 10' && (await count(page, '[data-testid=lp-a] [data-testid=lp-xp]')) === 0 && (await count(page, '[data-testid=lp-a] [data-testid=lp-accuracy]')) === 0 && (await count(page, '[data-testid=lp-a] [data-testid=lp-combo]')) === 0);
  check('progress B: 6 of 10, 80% correct, +12 XP, "3 in a row"', (await txt(page, '[data-testid=lp-b] [data-testid=lp-count]')) === '6 of 10' && (await txt(page, '[data-testid=lp-b] [data-testid=lp-accuracy]')).includes('80%') && (await txt(page, '[data-testid=lp-b] [data-testid=lp-xp]')) === '+12 XP' && (await txt(page, '[data-testid=lp-b] [data-testid=lp-combo]')) === '3 in a row');
  await sleep(500);
  const fill = await tx(page, '[data-testid=lp-b] [data-testid=lp-fill]');
  check('the bar fills to 5/10 (bar scale 0.5)', fill && Math.abs(fill.s - 0.5) < 0.02, fill);
  check('feedback bar has an icon, its tone and the Bolo slot', (await attr(page, '[data-testid=feedback-bar]', 'data-tone')) === 'rose' && (await count(page, '[data-testid=feedback-bar] svg')) >= 1 && (await count(page, '[data-testid=feedback-bar] [data-testid=bolo-react]')) === 1);
  check('360 px: nothing overflows sideways', await page.evaluate(() => document.documentElement.scrollWidth <= 360), await page.evaluate(() => document.documentElement.scrollWidth));
  await shot(page, 'en-light');
  await ctx.close();

  // ---------------------------------------------------------------- 2. dark theme
  section('2. dark theme');
  ({ ctx, page } = await phone({ theme: 'dark' }));
  await open(page);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  check('dark: 360 px no overflow', await page.evaluate(() => document.documentElement.scrollWidth <= 360));
  await shot(page, 'en-dark');
  await ctx.close();

  // ---------------------------------------------------------------- 3. Hindi
  section('3. Hindi');
  ({ ctx, page } = await phone({ lang: 'hi' }));
  await open(page);
  check('<html lang> is hi', (await page.evaluate(() => document.documentElement.lang)) === 'hi');
  check('title, progress and card words are in Devanagari', DEVA.test(await txt(page, '[data-testid=et-title]')) && DEVA.test(await txt(page, '[data-testid=lp-b] [data-testid=lp-count]')) && DEVA.test(await txt(page, '[data-testid=lp-b] [data-testid=lp-combo]')) && DEVA.test(await txt(page, '[data-testid=mc-wrong]')));
  const hiLines = await page.evaluate(() => [...document.querySelectorAll('[data-testid=bolo-line]')].map((e) => e.textContent));
  check('every Bolo line is Hindi', hiLines.length >= 4 && hiLines.every((l) => DEVA.test(l)), hiLines);
  const lh = await q(page, '[data-testid=mc-wrong] span', (e) => getComputedStyle(e.parentElement).lineHeight);
  check('Hindi cards use the roomy line height (1.5)', lh === '24px', lh);
  check('Hindi: 360 px no overflow', await page.evaluate(() => document.documentElement.scrollWidth <= 360));
  await shot(page, 'hi-light');
  await ctx.close();

  // ---------------------------------------------------------------- 4. reduced motion
  section('4. reduced motion');
  ({ ctx, page } = await phone({ reduce: true }));
  await open(page);
  const sh2 = await clickAndSample(page, '[data-testid=live-a]');
  check('wrong card does not shake, still shows the X', sh2.max < 0.5 && sh2.state === 'wrong' && sh2.icon === 1, sh2);
  await page.click('[data-testid=live-b]'); await sleep(100);
  check('no burst, no pop', (await count(page, '[data-testid=burst]')) === 0 && Math.abs((await tx(page, '[data-testid=live-b]')).s - 1) < 0.01);
  await page.click('[data-testid=burst-go]'); await sleep(100);
  check('the Burst component draws nothing', (await count(page, '[data-testid=burst]')) === 0);
  check('Bolo is still (no transform) and its line shows at once', await page.evaluate(() => { const e = document.querySelector('[data-testid=mood-excited] [role=img]'); return getComputedStyle(e).transform === 'none'; }) && (await count(page, '[data-testid=mood-excited] [data-testid=bolo-line]')) === 1);
  await ctx.close();

  // ---------------------------------------------------------------- 5. sound setting
  section('5. Settings > Sound effects');
  ({ ctx, page } = await phone());
  await open(page, '?view=settings');
  await page.waitForSelector('button[role=switch][aria-label="Sound effects"]', { timeout: 30000 });
  const sw = 'button[role=switch][aria-label="Sound effects"]';
  check('the toggle sits next to Haptics and is on by default', (await attr(page, sw, 'aria-checked')) === 'true' && (await page.evaluate(() => { const s = [...document.querySelectorAll('button[role=switch]')].map((e) => e.getAttribute('aria-label')); return Math.abs(s.indexOf('Sound effects') - s.indexOf('Haptics')) === 1; })));
  check('the tap target is at least 44 px', (await q(page, sw, (e) => e.getBoundingClientRect().height)) >= 44);
  await page.evaluate(() => window.__kit.playTone('correct'));
  const on1 = await page.evaluate(() => window.__osc);
  check('sound on: a tone plays (oscillators created)', on1 >= 2, on1);
  await page.evaluate(() => { window.__osc = 0; window.__kit.playResult('combo'); });
  check('the combo tone has 3 notes', (await page.evaluate(() => window.__osc)) === 3);
  await page.click(sw); await sleep(300);
  check('toggled off, shown as off', (await attr(page, sw, 'aria-checked')) === 'false');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1')).state.settings.sound);
  check('the choice is saved (settings.sound = false)', saved === false, saved);
  await page.evaluate(() => { window.__osc = 0; window.__kit.playTone('correct'); window.__kit.playTone('wrong'); window.__kit.playResult('finish'); });
  check('sound off: every tone is silent', (await page.evaluate(() => window.__osc)) === 0);
  await page.reload({ waitUntil: 'load' }); await page.waitForSelector(sw, { timeout: 30000 });
  check('after a reload it is still off', (await attr(page, sw, 'aria-checked')) === 'false');
  await page.click(sw); await sleep(200);
  await page.evaluate(() => { window.__osc = 0; window.__kit.playTone('correct'); });
  check('switched on again: sound is back', (await page.evaluate(() => window.__osc)) >= 2);
  await shot(page, 'settings');
  await ctx.close();
  ({ ctx, page } = await phone({ state: { settings: { theme: 'light', haptics: true } } }));   // an old saved settings object without "sound"
  await open(page);
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('bolo-v1')); delete s.state.settings.sound; localStorage.setItem('bolo-v1', JSON.stringify(s)); });
  await page.reload({ waitUntil: 'load' }); await sleep(500);
  await page.evaluate(() => { window.__osc = 0; window.__kit.playTone('correct'); });
  check('old saved settings without the key count as sound on', (await page.evaluate(() => window.__osc)) >= 2);
  await ctx.close();

  check('no page errors or console errors', errors.length === 0, errors.slice(0, 5));
}

try { await main(); } catch (e) { failed++; console.log(`FAIL  harness crashed -> ${e?.stack || e}`); }
finally {
  try { await browser?.close(); } catch { /* closed */ }
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  await sleep(300);
  try { fs.rmSync(TMPDIR, { recursive: true, force: true }); } catch { /* busy */ }
  try { if (cfgFile) fs.rmSync(cfgFile, { force: true }); } catch { /* busy */ }
  console.log(`\nScreenshots: ${SHOTS}`);
  console.log(`\nengage-kit: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
