// Pick a language, tap Continue, and watch the screen for a few seconds (screenshots + what is in the DOM).
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://127.0.0.1:5199').replace(/\/$/, '');
const lang = process.argv[3] || 'Hindi';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: [...(process.env.NOCORS ? ['--disable-web-security', '--user-data-dir=' + process.env.TEMP + '/bolo-qa'] : []), '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
if (process.env.REDUCED) await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 160)); });
const reqs = []; p.on('requestfinished', (r) => { if (r.url().includes('/api/')) reqs.push(`${r.response()?.status()} ${r.method()} ${new URL(r.url()).pathname}`); });
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
await p.goto(base + (process.env.START || '/language'), { waitUntil: 'networkidle2' }); await wait(Number(process.env.STARTWAIT || 1000)); console.log('start at', new URL(p.url()).pathname);
await p.evaluate(async (n) => {
  [...document.querySelectorAll('#stage button')].find((x) => x.innerText.trim() === 'All')?.click();
  await new Promise((r) => setTimeout(r, 500));
  [...document.querySelectorAll('#stage button')].find((x) => (x.getAttribute('aria-label') || '').startsWith(n + ','))?.click();
}, lang);
await wait(Number(process.env.GAP || 2500));
await p.evaluate(() => [...document.querySelectorAll('#stage button')].find((x) => /^Continue with/.test(x.innerText.trim()))?.click());
for (const ms of [300, 1000, 3000, 6000]) {
  await wait(ms === 300 ? 300 : ms - [300, 1000, 3000, 6000][[300, 1000, 3000, 6000].indexOf(ms) - 1]);
  const info = await p.evaluate(() => {
    const st = document.getElementById('stage');
    const kids = [...(st?.children || [])].map((c) => `${c.tagName.toLowerCase()}.${(c.className || '').toString().split(' ')[0]} op=${getComputedStyle(c).opacity} txt=${(c.innerText || '').replace(/\s+/g, ' ').slice(0, 40)}`);
    return { path: location.pathname, kids };
  });
  console.log(`t+${ms}ms`, info.path, JSON.stringify(info.kids));
  await p.screenshot({ path: `qa/stuck_${ms}.png` });
}
console.log('API', reqs.join(' | '));
console.log('ERR', JSON.stringify(errs));
await b.close();
