// Bolo v4 — "ghost screens": protected screens opened while signed out (Back button after sign-out, a deep link)
// redirect to /login, but stay mounted underneath and come alive once somebody signs in.
//   node qa/v4-ghost.mjs
import { PEOPLE, Tally, account, forget, go, launch, openUser, pathOf, shot, sleep, tap, textOf } from './v4-lib.mjs';

const T = Tally('v4-ghost');
const browser = await launch();
// L is signed in first (and signed out by the test); the keypad sign-ins use other numbers so no number needs two codes within 30 s
const U = await account('L');
const page = await openUser(browser, U, { width: 360, height: 740, to: '/home' });
const mains = () => page.evaluate(() => [...document.querySelectorAll('#stage > main')].map((m) => ({ hidden: m.getAttribute('aria-hidden') === 'true', display: getComputedStyle(m).display, opacity: getComputedStyle(m).opacity, text: (m.innerText || '').replace(/\s+/g, ' ').slice(0, 40) })));
const keypad = async (mobile) => { for (const d of mobile) { if (!(await tap(page, new RegExp(`^${d}$`)))) await page.keyboard.press(d); await sleep(70); } await tap(page, /send code/i); await sleep(2500); if (pathOf(page) === '/login') await tap(page, /verify|continue|sign in/i); await sleep(3000); };
try {
  await go(page, '/leaderboard', 1200); await go(page, '/profile', 1200);
  await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300);
  await tap(page, /^Sign out$/); await sleep(1500); forget('L');
  T.ok('setup: signed out, on /login, one screen in the DOM', pathOf(page) === '/login' && (await mains()).length === 1, await mains());
  // what a learner does: Android Back after signing out (history still holds /profile and /leaderboard)
  await page.goBack(); await sleep(1200); const afterBack = pathOf(page);
  await go(page, '/games', 800); await go(page, '/plan', 800);          // two deep links while signed out
  await sleep(1500);
  const m1 = await mains();
  T.info(`signed out, after Back + 2 deep links: path ${pathOf(page)} (Back went to ${afterBack}); <main> elements: ${JSON.stringify(m1)}`);
  T.ok('signed out: a protected route redirects to /login', pathOf(page) === '/login');
  await keypad(PEOPLE.C.mobile);
  if (!T.ok('a learner signs in through the keypad', pathOf(page) !== '/login', pathOf(page))) throw new Error('keypad sign-in did not go through (OTP limit?): the checks below would be meaningless');
  await sleep(1500);
  const m2 = await mains(); const visible = m2.filter((m) => m.display !== 'none' && Number(m.opacity) > 0.05);
  await shot(page, 'ghost-after-signin-360');
  T.info(`signed in again: path ${pathOf(page)}; <main> elements: ${JSON.stringify(m2)}`);
  T.ok('after signing in only the current screen is rendered (no screens stacked underneath)', visible.length === 1, `${visible.length} screens are visible at once: ${visible.map((m) => `"${m.text}"`).join(' + ')}`);
  await go(page, '/identity', 1500); await shot(page, 'ghost-identity-360');
  const m3 = (await mains()).filter((m) => m.display !== 'none' && Number(m.opacity) > 0.05);
  T.ok('...and it stays clean on the next screen', m3.length === 1, m3.map((m) => m.text));
  const tabs = await page.evaluate(() => [...document.querySelectorAll('#stage nav[aria-label="Main"]')].length);
  T.info(`bottom navs in the DOM on /identity (a screen without a nav): ${tabs}`);
  // ---- the shortest path: sign out, sign in again. Nothing else.
  await page.reload({ waitUntil: 'networkidle2' }); await sleep(1500);
  T.ok('a full reload clears the stacked screens', (await mains()).length === 1, (await mains()).length);
  await go(page, '/profile', 1200); await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300);
  await tap(page, /^Sign out$/); await sleep(1500); forget('C');
  await keypad(PEOPLE.G.mobile); await sleep(1500);
  if (!T.ok('signed in again through the keypad', pathOf(page) !== '/login', pathOf(page))) throw new Error('keypad sign-in did not go through');
  const m4 = (await mains()).filter((m) => m.display !== 'none' && Number(m.opacity) > 0.05);
  await shot(page, 'ghost-simple-signout-signin-360');
  T.ok('sign out -> sign in (nothing else): only the home screen is rendered', m4.length === 1, `${m4.length} screens: ${m4.map((m) => `"${m.text}"`).join(' + ')}`);
  await go(page, '/voices', 1500); await shot(page, 'ghost-simple-voices-360');
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 500)); }
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
