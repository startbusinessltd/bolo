// Sign-in smoke test: number step -> code step -> lands on the next screen. Local dev server shows the code on screen.
// usage: node qa/login.mjs [base-url] [mobile] [code]
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://127.0.0.1:5199').replace(/\/$/, '');
const mobile = process.argv[3] || '9000000001';
const code = process.argv[4] || '';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
const errs = []; const calls = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('response', (r) => { if (r.url().includes('/api/')) calls.push(`${r.status()} ${new URL(r.url()).pathname}`); });
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
const text = () => p.evaluate(() => document.getElementById('stage')?.innerText.replace(/\s+/g, ' ').slice(0, 220));
const tap = async (label) => p.evaluate((l) => { const el = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') || x.innerText || '').trim() === l); if (el) el.click(); return !!el; }, label);

await p.goto(base + '/home', { waitUntil: 'networkidle2' }); await wait(1200);
console.log('signed out, opening /home ->', new URL(p.url()).pathname);
await p.goto(base + '/login', { waitUntil: 'networkidle2' }); await wait(1200);
await p.screenshot({ path: 'qa/login_1_empty.png' });
for (const d of mobile) { const ok = await tap(d); if (!ok) { await p.keyboard.press(d); } await wait(70); }
await wait(300); console.log('NUMBER STEP:', await text());
await p.screenshot({ path: 'qa/login_2_number.png' });
console.log('send tapped:', await tap('Send code')); await wait(2500);
console.log('CODE STEP  :', await text());
await p.screenshot({ path: 'qa/login_3_code.png' });
if (code) { for (const d of code) { const ok = await tap(d); if (!ok) await p.keyboard.press(d); await wait(70); } }
await wait(3000);
console.log('AFTER CODE :', new URL(p.url()).pathname, '|', await text());
await p.screenshot({ path: 'qa/login_4_after.png' });
const st = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('bolo-v1') || '{}').state || {}; return { hasToken: !!s.token, phone: s.phone, guest: s.guest }; });
console.log('STORE      :', JSON.stringify(st));
console.log('API        :', calls.join(' | '));
console.log('ERR        :', JSON.stringify(errs));
await b.close();
