// Opens every screen in Hindi and in English in headless Chrome (360 px) and reports text in the wrong script and sideways overflow.
//   node qa/i18n-walk.mjs --env-file <MySQL test settings> [--shots <dir>] [--out <file.json>]
// Own server (stub AI, every feature on) on 8948 and Vite on 8949; a throwaway bolo_test_* database.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, connectAdmin, dropAll, migrate, myEnv, newDb, q, run, setAdult, signIn, startServer, stopAll } from './_v19-lib.mjs';

const API = 8948; const WEB = `http://127.0.0.1:8949`;
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : ''; };
const SHOTS = arg('--shots') || fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-walk-'));
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROUTES = ['/welcome', '/login', '/age', '/consent', '/language', '/goal', '/permission', '/assessment', '/dna', '/account', '/companion', '/rhythm',
  '/home', '/live', '/vocab', '/explore', '/companion/kai', '/scenario/interview', '/game/wordchain', '/story', '/progress', '/timeline', '/galaxy', '/profile', '/membership',
  '/call', '/identity', '/voices', '/privacy', '/privacy-notice', '/grievance', '/help', '/studio', '/path', '/path/a2u01', '/studio/grammar', '/studio/reading', '/studio/writing', '/studio/dictionary',
  '/settings', '/tutor', '/plan', '/community', '/games', '/quiz/grammar', '/leaderboard', '/rewards', '/learn', '/certificate', '/tracks', '/friends',
  '/exchange', '/exchange/profile', '/exchange/matches', '/exchange/invitations', '/exchange/safety', '/journey', '/journey/start', '/journey/choose', '/journey/manage', '/learner', '/camera'];
// Latin words a Hindi screen may show: names, brands and terms people keep in English.
const LATIN_OK = /^(bolo|connect|kai|ada|kaka|lumi|veer|ammu|rahul|sandeep|savita|nova|abhijeet|anil|supernova|xp|ai|pro|sms|otp|upi|hr|ielts|gd|cefr|a1|a2|b1|b2|c1|c2|ok|pdf|whatsapp|google|play|cloudflare|groq|wi|fi|gdpr|dpdp|xyz|linkedin|english|asha|verma|test|techcorp|mb|fern\d*)$/i;

const why = await connectAdmin(); if (why) { console.log('No MySQL:', why); process.exit(1); }
const db = await newDb();
if (migrate(db).code !== 0) { console.log('migrate failed'); await dropAll(); process.exit(1); }
run('server/learning/tools/seed-content.mjs', ['--status', 'published'], myEnv(db));
await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
const s = await startServer(API, { ...myEnv(db), PROGRAMS_ON: '1', LEARNER_ON: '1', VISION_ON: '1', EXCHANGE_ON: '1', CALL_CAPTIONS_ON: '1', AGE_GATE: '1', MIN_AGE: '18', BOLO_TEST_LLM: 'stub', BOLO_TEST_VISION: 'stub' });
const vite = spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', '8949', '--strictPort'], { cwd: APP, env: { ...process.env, BOLO_API_TARGET: s.base }, stdio: 'ignore' });
for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) break; } catch { /* starting */ } await sleep(500); }
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'walk-')) });

const report = [];
for (const lang of ['hi', 'en']) {
  const u = await signIn(s); await setAdult(s, u);   // one account per language: a shared one would sync the first walk's choice into the second
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 360, height: 780, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const seed = { token: u.token, phone: u.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: lang, uiLang: lang, companionId: 'kai', name: 'Asha Verma', ageGate: true, ageBand: '18+', sessions: [{ id: 'walk', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Job interview', kind: 'chat', transcript: [], xp: 10 }] };
  await page.evaluateOnNewDocument((v) => {
    try { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); } catch { /* none */ }
    localStorage.setItem('bolo-v1', JSON.stringify({ state: v, version: 0 }));
  }, seed);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  for (const route of ROUTES) {
    errors.length = 0;
    try { await page.goto(WEB + route, { waitUntil: 'networkidle0', timeout: 15000 }); } catch { /* a screen that keeps a request open */ }
    await sleep(700);
    const seen = await page.evaluate(() => {
      const texts = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { const e = n.parentElement; if (!e || e.closest('[aria-hidden="true"],script,style') || !e.getClientRects().length) continue; const t = n.textContent.trim(); if (t) texts.push(t); }
      for (const e of document.querySelectorAll('[aria-label],[placeholder],[title],[alt]')) { if (e.closest('[aria-hidden="true"]')) continue; for (const a of ['aria-label', 'placeholder', 'title', 'alt']) { const v = e.getAttribute(a); if (v) texts.push(v); } }
      return { path: location.pathname, texts, overflow: document.documentElement.scrollWidth - window.innerWidth };
    });
    const bad = lang === 'hi'
      ? seen.texts.filter((t) => (t.match(/[A-Za-z][A-Za-z']+/g) || []).some((w) => !LATIN_OK.test(w)))
      : seen.texts.filter((t) => /[\u0900-\u097F]/.test(t.replace(/हिन्दी|नमस्ते/g, '')));
    report.push({ lang, route, at: seen.path, bad: [...new Set(bad)], overflow: seen.overflow > 1 ? seen.overflow : 0, errors: [...errors] });
    await page.screenshot({ path: path.join(SHOTS, `${lang}${route.replace(/\//g, '_')}.png`) });
  }
  await ctx.close();
}
await browser.close(); vite.kill(); await stopAll(); await dropAll();
if (arg('--out')) fs.writeFileSync(arg('--out'), JSON.stringify(report, null, 1));
for (const r of report) if (r.bad.length || r.overflow || r.errors.length || r.at !== r.route) console.log(`${r.lang} ${r.route}${r.at !== r.route ? ` -> ${r.at}` : ''}  wrong-script=${r.bad.length} overflow=${r.overflow} errors=${r.errors.length}  ${r.bad.slice(0, 4).map((t) => t.slice(0, 40)).join(' | ')}`);
console.log(`\nwalked ${report.length} screens; screenshots in ${SHOTS}`);
process.exit(0);
