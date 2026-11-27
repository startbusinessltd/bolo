// Full first-run flow on a fresh phone: sign in -> language -> goal -> permission -> assessment -> dna -> account ->
// companion -> rhythm -> home, then every main screen. Logs page errors, blank screens and API failures.
// usage: node qa/flow.mjs [base-url] [mobile] [code]     (local dev server fills the code by itself)
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://127.0.0.1:5199').replace(/\/$/, '');
const mobile = process.argv[3] || '';
// Never text a made-up number from a real server: outside localhost the demo number must be passed in.
if (!mobile && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(base)) { console.error('pass the demo mobile and code for a non-local server'); process.exit(2); }
const code = process.argv[4] || '';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: [...(process.env.NOCORS ? ['--disable-web-security', '--user-data-dir=' + process.env.TEMP + '/bolo-qa'] : []), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
const errs = []; const bad = [];
p.on('pageerror', (e) => errs.push(`${new URL(p.url()).pathname} :: ${e.message}`));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(`${new URL(p.url()).pathname} :: console ${m.text().slice(0, 200)}`); });
p.on('response', (r) => { if (r.status() >= 400) bad.push(`${new URL(p.url()).pathname} -> ${r.status()} ${r.url().slice(0, 120)}`); });
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
const text = () => p.evaluate(() => (document.getElementById('stage')?.innerText || '').replace(/\s+/g, ' ').trim());
const path = () => new URL(p.url()).pathname;
const btns = () => p.evaluate(() => [...document.querySelectorAll('#stage button')].map((x) => (x.getAttribute('aria-label') || x.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean));
const tap = async (re) => p.evaluate((src) => {
  const r = new RegExp(src, 'i');
  const el = [...document.querySelectorAll('#stage button, #stage a')].find((x) => !x.disabled && r.test((x.getAttribute('aria-label') || x.innerText || '').trim()));
  if (el) el.click(); return el ? (el.getAttribute('aria-label') || el.innerText).trim().slice(0, 40) : null;
}, re.source);
let n = 0;
const report = async (label) => {
  await wait(1500);
  const t = await text();
  const blank = t.length < 15;
  console.log(`${String(++n).padStart(2)} ${label.padEnd(12)} ${path().padEnd(14)} ${blank ? 'BLANK!!' : 'ok     '} | ${t.slice(0, 110)}`);
  await p.screenshot({ path: `qa/flow_${String(n).padStart(2, '0')}_${label}.png` });
  return !blank;
};

await p.goto(base + '/welcome', { waitUntil: 'networkidle2' });
await p.evaluate(() => localStorage.clear());
await p.goto(base + '/', { waitUntil: 'networkidle2' }); await wait(2500);
await report('start');
for (let i = 0; i < 4 && path() === '/welcome'; i++) { await tap(/^(begin|next|continue|get started)/); await wait(900); }
await report('login');
for (const d of mobile) { if (!(await tap(new RegExp('^' + d + '$')))) await p.keyboard.press(d); await wait(60); }
console.log('   send:', await tap(/send code/)); await wait(2500);
if (code) for (const d of code) { if (!(await tap(new RegExp('^' + d + '$')))) await p.keyboard.press(d); await wait(60); }
await wait(1000);
if (path() === '/login') console.log('   verify:', await tap(/verify|continue|sign in/));
await wait(2500);
await report('after-login');

// language
console.log('   pick:', await tap(/^english/)); await wait(800);
console.log('   next:', await tap(/^continue with/)); await report('goal');
// goal
console.log('   goal:', await tap(/^career/)); await wait(300);
console.log('   next:', await tap(/^continue$/)); await report('permission');
const steps = [['assessment'], ['dna'], ['account'], ['companion'], ['rhythm'], ['home']];
for (const [want] of steps) {
  const before = path();
  for (let i = 0; i < 6 && path() === before; i++) {
    const hit = await tap(/^(continue|next|allow|enable|skip|talk with|enter my universe|not now|start|let.s go|done|finish|save|choose|pick|i.m ready|maybe later|later)/);
    if (!hit) { console.log('   no button on', before, '->', (await btns()).slice(0, 12).join(' / ')); break; }
    console.log('   tap:', hit); await wait(1500);
  }
  await report(want);
  if (path() === before) break;
}
// every signed-in screen, opened the way the app does it (client-side navigation, not a page reload)
const go = async (r) => { await p.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate')); }, r); };
const ttsVoices = [];
p.on('request', (r) => { if (r.url().endsWith('/api/tts') && r.method() === 'POST') { try { ttsVoices.push(JSON.parse(r.postData() || '{}').voice || '?'); } catch { /* ignore */ } } });
for (const r of ['/home', '/explore', '/progress', '/profile', '/vocab', '/timeline', '/galaxy', '/membership', '/story', '/scenario/interview', '/game/wordchain',
  '/companion/ammu', '/companion/rahul', '/companion/sandeep', '/companion/savita', '/companion/nova', '/companion/abhijeet', '/companion/anil', '/companion/supernova', '/companion/kai', '/call', '/live']) {
  await go(r);
  if (r.startsWith('/companion/')) { await wait(1200); console.log('   hear:', await tap(/^(hear|play|listen)/)); await wait(3000); }
  if (r === '/live') await wait(6000);
  await report(r.replace(/\//g, '_').slice(1) || 'root');
}
for (const r of ['/home', '/explore', '/progress', '/profile', '/home']) { await go(r); await wait(400); }
await report('tabs-back');
console.log('TTS voices requested:', JSON.stringify(ttsVoices));
console.log('main elements left in DOM:', await p.evaluate(() => document.querySelectorAll('#stage > main').length));
console.log('STATE:', JSON.stringify(await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('bolo-v1') || '{}').state || {}; return { token: !!s.token, onboarded: s.onboarded, learnLang: s.learnLang, companionId: s.companionId }; })));
console.log('API errors:', JSON.stringify(bad));
console.log('ERRORS', errs.length); errs.slice(0, 25).forEach((e) => console.log(' -', e));
await b.close();
