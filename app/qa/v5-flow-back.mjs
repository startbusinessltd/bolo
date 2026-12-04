// Hardware / browser Back in the middle of things (real dev API).
//  B1  Back on step 3 of the identity screen during onboarding (choices typed so far)
//  B2  Back in the middle of the level check
//  B3  how many Back presses the sign-in screen swallows after a sign-out
// usage: node qa/v5-flow-back.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { launchVoice, openPage, step, tap, signOutTap, sleep, store, report, pathOf, look, go, acct, signedState } from './v5-flow-lib.mjs';

const cache = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'bolo-qa-v5-flow-accounts.json'), 'utf8'));
const B = cache['ui-9000042204']; if (!B) throw new Error('run v5-flow-real.mjs first (person B)');
const R = await acct('R1', '9000042201', {});
const browser = await launchVoice();
try {
  console.log('\n===== B1. Back on the last identity step (onboarding) =====');
  let p = await openPage(browser, { mode: 'real', to: '/welcome', wait: 1500, canned: ['/api/stt'], state: { token: B.token, onboarded: false, guest: false, name: 'Imran', phone: B.mobile, learnLang: 'en', goals: ['career'], micGranted: true } });
  await go(p, '/rhythm', 1200); await tap(p, /^Continue/); await sleep(1800);
  const nm = await p.evaluate(() => { const b = document.querySelectorAll('#stage [aria-label="Name suggestions"] button')[2]; b?.click(); return b?.innerText; });
  await tap(p, /^Avatar 6$/); await tap(p, /^Continue/); await sleep(600);
  await tap(p, /^Woman$/); await tap(p, /I am 18 or older/); await tap(p, /^Continue/); await sleep(600);
  for (const n of ['Books', 'Gaming', 'Science']) await tap(p, new RegExp(`^${n}$`));
  await sleep(300); await step(p, 'back-B1-1-identity-step3-filled');
  console.log('chosen so far:', nm, 'avatar 6, Woman, 18+, Books Gaming Science');
  await p.goBack(); await sleep(1200);
  console.log('hardware Back ->', pathOf(p)); await step(p, 'back-B1-2-after-back');
  if (pathOf(p) !== '/identity') { await tap(p, /^Continue/); await sleep(1800); }
  const again = await p.evaluate(() => ({ title: document.querySelector('#stage main:not([aria-hidden=true]) h1')?.innerText, picked: document.querySelector('#stage [aria-label="Name suggestions"] [aria-pressed=true]')?.innerText || null, avatar: document.querySelector('#stage [aria-label="Avatar"] [aria-checked=true]')?.getAttribute('aria-label') }));
  console.log('identity screen again:', JSON.stringify(again));
  await step(p, 'back-B1-3-identity-again');
  const st = await store(p); console.log('store:', JSON.stringify({ username: st.username, gender: st.gender, adult: st.adult, interests: st.interests, avatar: st.avatar }));

  console.log('\n===== B2. Back in the middle of the level check =====');
  await go(p, '/permission', 1000); await tap(p, /Enable microphone/); await sleep(1500);
  await tap(p, /Start level check/); await sleep(16000);
  await step(p, 'back-B2-1-assessment-running');
  await p.goBack(); await sleep(1500); console.log('Back ->', pathOf(p), '| mic released:', await p.evaluate(async () => { const d = await navigator.mediaDevices.enumerateDevices(); return d.length > 0; }));
  await p.goForward().catch(() => {}); await sleep(1500); console.log('Forward ->', pathOf(p), (await look(p)).text.slice(0, 80));
  await p.qa.ctx.close();

  console.log('\n===== B3. Back presses on the sign-in screen after sign-out =====');
  p = await openPage(browser, { mode: 'real', to: '/welcome', wait: 1500, state: signedState(R, {}) });
  await tap(p, /^Begin/); await sleep(1500);            // signed in + onboarded -> /home
  for (const t of [/^Tutor$/, /^Games$/, /^Connect$/, /^Home$/, /^Tutor$/, /^Profile$/]) { await tap(p, t); await sleep(900); }
  const depth = (await look(p)).hist;
  // do not sign R out on the server (other scripts use the session): only the local part of "Sign out"
  await p.setRequestInterception(true).catch(() => {});
  p.qa.mode = 'offline';                                 // the signout call fails, the app signs out locally all the same
  await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300);
  await signOutTap(p); await sleep(1200);
  console.log('after Sign out ->', pathOf(p), 'history length', depth);
  let presses = 0;
  for (; presses < 15; presses++) { await p.goBack({ waitUntil: 'domcontentloaded', timeout: 4000 }).catch(() => {}); await sleep(700); let where; try { where = pathOf(p); } catch { where = 'left'; } const blank = p.url().startsWith('about:'); console.log(`  Back #${presses + 1} -> ${blank ? 'left the app' : where}`); if (blank) break; }
  console.log(`Back presses that showed the sign-in screen again before the app could be left: ${presses}`);
  await p.qa.ctx.close();
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
