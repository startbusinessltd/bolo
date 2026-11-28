// A brand-new user on the released APK: the server is the OLD API (v4 endpoints 404 HTML, no /api/ws).
// Walks first launch -> sign-in (real keypad, real OTP on the dev API) -> every onboarding step -> Home.
// usage: node qa/v5-flow-prod-onboard.mjs [mobile] [mode] [width] [tag]
import { launch, openPage, step, tap, sleep, keypad, store, report, until, pathOf, look, remember, shot5, audit } from './v5-flow-lib.mjs';

const mobile = process.argv[2] || '9000042200';
const mode = process.argv[3] || 'prod';
const width = Number(process.argv[4] || 360);
const tag = process.argv[5] || `${mode}-onb`;
const height = width === 360 ? 740 : 880;
const browser = await launch();
const audits = {};
const aud = async (p, name) => { const a = await audit(p).catch(() => null); if (a) audits[name] = { small: a.small, inputs: a.inputs, hscroll: a.hscroll, clipped: a.clipped, offscreen: a.offscreen }; };
try {
  const p = await openPage(browser, { width, height, mode, to: '/' });
  await step(p, `${tag}-01-splash`);
  await until(async () => pathOf(p) === '/welcome', 5000);
  await step(p, `${tag}-02-welcome`); await aud(p, 'welcome');
  await tap(p, /^Begin/);
  await until(async () => pathOf(p) === '/login', 3000);
  await step(p, `${tag}-03-login`); await aud(p, 'login');
  await keypad(p, mobile);
  await step(p, `${tag}-04-login-number`);
  const t0 = Date.now();
  await tap(p, /Send code/);
  await until(async () => /Enter the code|went wrong|Too many|does not look/i.test((await look(p)).text), 25000);
  console.log(`send code took ${Date.now() - t0} ms`);
  const s5 = await step(p, `${tag}-05-login-code`);
  // dev server prefills the code and auto-verifies
  await until(async () => pathOf(p) !== '/login', 30000);
  console.log(`after verify: ${pathOf(p)} (${Date.now() - t0} ms since send)`);
  let st = await store(p);
  console.log('store after sign-in:', JSON.stringify({ token: !!st.token, phone: st.phone, onboarded: st.onboarded, name: st.name, username: st.username }));
  if (st.token) remember(`ui-${mobile}`, { key: `ui-${mobile}`, mobile, name: '', token: st.token });
  await step(p, `${tag}-06-language`); await aud(p, 'language');
  await tap(p, /English/);
  await sleep(400);
  await step(p, `${tag}-07-language-picked`);
  await tap(p, /Continue with/);
  await sleep(900);
  await step(p, `${tag}-08-goal`); await aud(p, 'goal');
  const g = await p.evaluate(() => { const b = [...document.querySelectorAll('#stage main:not([aria-hidden=true]) button')].filter((x) => !/Continue|Back/i.test(x.getAttribute('aria-label') || x.innerText)); b[0]?.click(); return b.map((x) => (x.getAttribute('aria-label') || x.innerText).trim().replace(/\s+/g, ' ').slice(0, 30)); });
  console.log('goal buttons:', g.join(' · '));
  await sleep(300);
  await tap(p, /^Continue/);
  await sleep(900);
  await step(p, `${tag}-09-permission`); await aud(p, 'permission');
  await tap(p, /Enable microphone/);
  await until(async () => pathOf(p) === '/assessment', 6000);
  await step(p, `${tag}-10-assessment-intro`); await aud(p, 'assessment');
  await tap(p, /Start level check/);
  await sleep(4000);
  await step(p, `${tag}-11-assessment-live`);
  // let it run: with the fake mic + canned stt the turns come by themselves; otherwise use the tap replies
  for (let i = 0; i < 14 && pathOf(p) === '/assessment'; i++) {
    await sleep(4000);
    const l = await look(p);
    console.log(`  assess t+${(i + 1) * 4}s: ${l.text.slice(0, 200)}`);
    if (/I.m done/.test((await step(p, `${tag}-11b`, { shot: false, quiet: true })).buttons.join(' '))) { await tap(p, /I.m done/); break; }
    const chip = await tap(p, /^(I am a student|I work in an office|I watch movies|I cook dinner)/);
    if (chip) console.log('  tapped reply', chip);
  }
  await until(async () => pathOf(p) !== '/assessment' || /not available right now/.test((await look(p)).text), 30000);
  await step(p, `${tag}-12-after-assessment`);
  if (pathOf(p) === '/assessment') { await tap(p, /^Continue$/); await sleep(900); }
  if (pathOf(p) === '/dna') { await step(p, `${tag}-13-dna`); await aud(p, 'dna'); await tap(p, /Save my progress/); await sleep(900); }
  await step(p, `${tag}-14-account`); await aud(p, 'account');
  await tap(p, /Say your name/);
  await until(async () => /Nice to meet you|catch that|Mic is off/.test((await look(p)).text), 15000);
  await step(p, `${tag}-15-account-named`);
  await tap(p, /^Continue/);
  await sleep(1000);
  await step(p, `${tag}-16-companion`); await aud(p, 'companion');
  await tap(p, /^Talk with/);
  await sleep(1000);
  await step(p, `${tag}-17-rhythm`); await aud(p, 'rhythm');
  await tap(p, /^Continue/);
  await sleep(1500);
  await step(p, `${tag}-18-identity-0`); await aud(p, 'identity0');
  const nm = await p.evaluate(() => { const b = document.querySelector('#stage [aria-label="Name suggestions"] button'); b?.click(); return b?.innerText; });
  console.log('picked name', nm);
  await sleep(300);
  await tap(p, /^Continue/); await sleep(700);
  await step(p, `${tag}-19-identity-1`); await aud(p, 'identity1');
  await tap(p, /^(Woman|Female)/); await sleep(200);
  await tap(p, /I am 18 or older/); await sleep(300);
  await step(p, `${tag}-19b-identity-1-filled`);
  await tap(p, /^Continue/); await sleep(700);
  await step(p, `${tag}-20-identity-2`); await aud(p, 'identity2');
  await tap(p, /Save and finish/);
  await until(async () => pathOf(p) !== '/identity' || /Could not save/.test((await look(p)).text), 30000);
  await step(p, `${tag}-21-identity-after-save`);
  if (pathOf(p) === '/identity') {
    await tap(p, /Try again/); await sleep(1500);
    await step(p, `${tag}-22-identity-try-again`);
    await tap(p, /Finish later/); await sleep(1500);
  }
  await step(p, `${tag}-23-home`); await aud(p, 'home');
  st = await store(p);
  console.log('store at home:', JSON.stringify({ token: !!st.token, onboarded: st.onboarded, name: st.name, username: st.username, gender: st.gender, adult: st.adult, pendingIdentity: st.pendingIdentity, uid: st.uid, progress: st.progress && { xp: st.progress.xp }, xpImported: st.xpImported, dna: st.dna?.level }));
  console.log('\nAUDITS', JSON.stringify(audits, null, 1));
  report(p, tag);
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
