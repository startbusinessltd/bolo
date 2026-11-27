// For every language tile: pick it on /language, continue, and check the next screen is not blank.
// usage: node qa/langs.mjs [base-url]   (needs a signed-in state; it seeds a token-only state)
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://127.0.0.1:5199').replace(/\/$/, '');
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: [...(process.env.NOCORS ? ['--disable-web-security', '--user-data-dir=' + process.env.TEMP + '/bolo-qa'] : []), '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844 });
if (process.env.REDUCED) await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
await p.goto(base + '/language', { waitUntil: 'networkidle2' }); await wait(800);
const tiles = await p.evaluate(() => { document.querySelectorAll('#stage button').forEach(() => {}); return true; });
// switch to "All" so every tile is present
const codes = await p.evaluate(async () => {
  [...document.querySelectorAll('#stage button')].find((x) => x.innerText.trim() === 'All')?.click();
  await new Promise((r) => setTimeout(r, 600));
  return [...document.querySelectorAll('#stage button[aria-label$="learners"]')].map((x) => x.getAttribute('aria-label').split(',')[0]);
});
console.log('languages:', codes.join(', '));
for (const name of codes) {
  errs.length = 0;
  await p.goto(base + '/language', { waitUntil: 'networkidle2' }); await wait(600);
  await p.evaluate(async (n) => {
    [...document.querySelectorAll('#stage button')].find((x) => x.innerText.trim() === 'All')?.click();
    await new Promise((r) => setTimeout(r, 500));
    [...document.querySelectorAll('#stage button')].find((x) => (x.getAttribute('aria-label') || '').startsWith(n + ','))?.click();
    await new Promise((r) => setTimeout(r, 500));
    [...document.querySelectorAll('#stage button')].find((x) => /^Continue with/.test(x.innerText.trim()))?.click();
  }, name);
  await wait(2500);
  const t = await p.evaluate(() => (document.getElementById('stage')?.innerText || '').replace(/\s+/g, ' ').trim());
  const blank = t.length < 15;
  console.log(name.padEnd(12), new URL(p.url()).pathname.padEnd(10), blank ? 'BLANK!!' : 'ok', '|', t.slice(0, 70), errs.length ? ' ERR ' + errs.join(' ; ').slice(0, 300) : '');
  if (blank) await p.screenshot({ path: `qa/blank_${name}.png` });
}
await b.close();
