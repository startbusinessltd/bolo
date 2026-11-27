// Live call smoke test with a fake mic: start a call with a companion, watch the API calls and the screen.
// Reuses the signed-in profile from qa/flow.mjs (NOCORS user-data-dir). usage: node qa/livecall.mjs <base> [companionId]
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://127.0.0.1:5199').replace(/\/$/, '');
const comp = process.argv[3] || 'ammu';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: [...(process.env.NOCORS ? ['--disable-web-security', '--user-data-dir=' + process.env.TEMP + '/bolo-qa'] : []), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
const errs = []; const calls = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('requestfinished', (r) => { if (r.url().includes('/api/')) { let v = ''; try { v = JSON.parse(r.postData() || '{}').voice || ''; } catch { /* form data */ } calls.push(`${r.response()?.status()} ${new URL(r.url()).pathname}${v ? '(' + v + ')' : ''}`); } });
p.on('requestfailed', (r) => { if (r.url().includes('/api/')) calls.push(`FAILED ${new URL(r.url()).pathname} ${r.failure()?.errorText}`); });
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
await p.goto(base + '/welcome', { waitUntil: 'networkidle2' });
await p.evaluate((c) => { const s = JSON.parse(localStorage.getItem('bolo-v1')); s.state.companionId = c; localStorage.setItem('bolo-v1', JSON.stringify(s)); }, comp);
await p.goto(base + '/live', { waitUntil: 'networkidle2' }); await wait(1500);
const txt = () => p.evaluate(() => (document.getElementById('stage')?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 140));
console.log('before:', await txt());
await p.evaluate(() => [...document.querySelectorAll('#stage button')].find((x) => /start talking/i.test(x.innerText))?.click());
for (let i = 1; i <= 4; i++) { await wait(5000); console.log(`t+${i * 5}s:`, await txt()); }
await p.screenshot({ path: `qa/live_${comp}.png` });
console.log('API:', calls.join(' | '));
console.log('ERR:', JSON.stringify(errs));
await b.close();
