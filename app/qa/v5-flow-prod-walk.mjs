// Released APK against the OLD API, part 2: from "Say your name" to Home, then every tab and screen.
// Uses the session that v5-flow-prod-onboard.mjs created through the keypad (token cached), microphone that "speaks".
// usage: node qa/v5-flow-prod-walk.mjs [mobile] [mode] [width]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { launchVoice, openPage, step, tap, sleep, store, report, until, pathOf, look, audit, go } from './v5-flow-lib.mjs';

const mobile = process.argv[2] || '9000042200';
const mode = process.argv[3] || 'prod';
const width = Number(process.argv[4] || 360);
const height = width === 360 ? 740 : 880;
const tag = `${mode}-walk`;
const cache = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'bolo-qa-v5-flow-accounts.json'), 'utf8'));
const u = cache[`ui-${mobile}`]; if (!u) throw new Error('run v5-flow-prod-onboard.mjs first');
const browser = await launchVoice();
const audits = {};
const aud = async (p, name) => { const a = await audit(p).catch(() => null); if (a) { const o = {}; for (const k of ['small', 'inputs', 'hscroll', 'clipped', 'offscreen', 'underNav']) if (a[k]?.length) o[k] = a[k]; if (Object.keys(o).length) audits[name] = o; } };
try {
  const p = await openPage(browser, { width, height, mode, to: '/account', state: { token: u.token, onboarded: false, guest: false, name: '', phone: mobile, micGranted: true, learnLang: 'en', goals: ['career'], xpImported: true } });
  await step(p, `${tag}-01-account`);
  await tap(p, /Say your name/);
  await until(async () => /Nice to meet you|catch that|Mic is off/.test((await look(p)).text), 15000);
  await step(p, `${tag}-02-account-named`);
  await tap(p, /^Continue/); await sleep(1000);
  await step(p, `${tag}-03-companion`); await aud(p, 'companion');
  await tap(p, /^Talk with/); await sleep(1000);
  await step(p, `${tag}-04-rhythm`); await aud(p, 'rhythm');
  await tap(p, /^Continue/); await sleep(1800);
  await step(p, `${tag}-05-identity-0`); await aud(p, 'identity0');
  const nm = await p.evaluate(() => { const b = document.querySelector('#stage [aria-label="Name suggestions"] button'); b?.click(); return b?.innerText; });
  console.log('picked name', nm); await sleep(300);
  await step(p, `${tag}-05b-identity-0-picked`);
  await tap(p, /^Continue/); await sleep(700);
  await step(p, `${tag}-06-identity-1`); await aud(p, 'identity1');
  const gb = await p.evaluate(() => { const b = document.querySelector('#stage [aria-label="Gender"] button'); b?.click(); return b?.innerText; });
  console.log('gender', gb);
  await tap(p, /I am 18 or older/); await sleep(300);
  await step(p, `${tag}-06b-identity-1-filled`);
  await tap(p, /^Continue/); await sleep(700);
  await step(p, `${tag}-07-identity-2`); await aud(p, 'identity2');
  await tap(p, /^Cricket|^Movies|^Music/); await sleep(200);
  const t0 = Date.now();
  await tap(p, /Save and finish/);
  await until(async () => pathOf(p) !== '/identity' || /Could not save/.test((await look(p)).text), 30000);
  console.log(`save answered after ${Date.now() - t0} ms`);
  await step(p, `${tag}-08-identity-after-save`);
  if (pathOf(p) === '/identity') {
    await tap(p, /Try again/); await sleep(1500);
    await step(p, `${tag}-09-identity-try-again`);
    await tap(p, /Finish later/); await sleep(1500);
  }
  await step(p, `${tag}-10-home`); await aud(p, 'home');
  let st = await store(p);
  console.log('store at home:', JSON.stringify({ token: !!st.token, onboarded: st.onboarded, name: st.name, username: st.username, gender: st.gender, adult: st.adult, pendingIdentity: st.pendingIdentity, uid: st.uid, progress: st.progress && { xp: st.progress.xp }, xpImported: st.xpImported, dna: st.dna?.level }));
  await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(400);
  await step(p, `${tag}-10b-home-bottom`);
  // every tab and inner screen, by client-side navigation
  for (const r of ['/tutor', '/community', '/games', '/profile', '/plan', '/progress', '/voices', '/privacy', '/leaderboard', '/rewards', '/identity?from=profile', '/explore', '/vocab', '/timeline', '/galaxy', '/membership', '/story', '/call', '/quiz/grammar', '/community/call', '/home']) {
    await go(p, r, 1600);
    await sleep(2500);
    const name = `${tag}-r${r.replace(/[/?=]/g, '-')}`;
    await step(p, name); await aud(p, r);
    await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden=true]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300);
    const l = await look(p);
    if (l.skeletons) { await sleep(6000); const l2 = await look(p); console.log(`  >> still ${l2.skeletons} loading markers after 10 s on ${r}`); await step(p, name + '-10s', { quiet: true }); }
  }
  st = await store(p);
  console.log('store at end:', JSON.stringify({ token: !!st.token, onboarded: st.onboarded, name: st.name, username: st.username, pendingIdentity: st.pendingIdentity, uid: st.uid, progress: st.progress, xp: st.xp }));
  console.log('ws tries', await p.evaluate(() => window.__wsTried));
  console.log('\nAUDITS', JSON.stringify(audits, null, 1));
  report(p, tag);
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
