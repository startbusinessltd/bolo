// Normal flows against the real dev API.
//  N1  first launch -> keypad sign-in -> full onboarding -> Home (only /api/stt is answered by the test: no speech key here)
//  N2  history: browser/Android back along the way, back after finishing, back after sign-out
//  N3  sign out, sign in as a different person on the same phone
// usage: node qa/v5-flow-real.mjs <mobileA> <mobileB> <width> [sections]
import { launchVoice, openPage, step, tap, signOutTap, sleep, store, report, until, pathOf, look, go, keypad, http, remember, audit, shot5 } from './v5-flow-lib.mjs';

const A = process.argv[2] || '9000042203'; const B = process.argv[3] || '9000042204';
const width = Number(process.argv[4] || 360); const height = width === 360 ? 740 : 880;
const only = process.argv[5] || 'N1N2N3';
const tag = `real${width}`;
const browser = await launchVoice();
const audits = {}; const prim = {};
const aud = async (p, name) => { const a = await audit(p).catch(() => null); const l = await look(p); if (l.primary.length > 1) prim[name] = l.primary; if (a) { const o = {}; for (const k of ['small', 'inputs', 'hscroll', 'clipped', 'offscreen', 'underNav']) if (a[k]?.length) o[k] = a[k].slice(0, 8); if (Object.keys(o).length) audits[name] = o; } };
const back = async (p, label) => { const from = pathOf(p); await p.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {}); await sleep(900); const l = await look(p).catch(() => ({ path: p.url(), mains: '?' })); console.log(`  BACK (${label}) ${from} -> ${l.path || p.url()}  mains=${l.mains}`); return l; };
try {
  const p = await openPage(browser, { width, height, mode: 'real', to: '/', canned: ['/api/stt'] });
  if (only.includes('N1')) {
    console.log(`\n===== N1. First launch to Home at ${width}x${height} =====`);
    await until(async () => pathOf(p) === '/welcome', 5000); await sleep(500);
    await step(p, `${tag}-N1-01-welcome`); await aud(p, 'welcome');
    await tap(p, /^Begin/); await sleep(900);
    await aud(p, 'login');
    // wrong number first, then delete
    await keypad(p, '1234567890'); await step(p, `${tag}-N1-02-login-bad-number`);
    for (let i = 0; i < 10; i++) await tap(p, /Delete last digit/);
    await keypad(p, A); const n0 = p.qa.api.length;
    await p.evaluate(() => { const b = [...document.querySelectorAll('#stage button')].find((x) => /Send code/.test(x.innerText)); b?.click(); b?.click(); });
    await until(async () => pathOf(p) !== '/login', 20000); await sleep(1200);
    console.log('sign-in calls (double tap on Send code):', p.qa.api.slice(n0).map((c) => `${c.method} ${c.path} ${c.status}`).join(' | '));
    let st = await store(p); if (st.token) remember(`ui-${A}`, { key: `ui-${A}`, mobile: A, name: '', token: st.token });
    await step(p, `${tag}-N1-03-language`); await aud(p, 'language');
    await back(p, 'from /language right after sign-in'); await sleep(600); await step(p, `${tag}-N1-03b-back-from-language`);
    if (pathOf(p) !== '/language') { await p.goForward().catch(() => {}); await sleep(900); console.log('  forward ->', pathOf(p)); if (pathOf(p) !== '/language') await go(p, '/language', 900); }
    await tap(p, /^Indian$/); await sleep(500); await step(p, `${tag}-N1-04-language-indian`); await aud(p, 'language-indian');
    await tap(p, /^Popular$/); await sleep(300);
    await tap(p, /English/); await sleep(300); await tap(p, /Continue with/); await sleep(900);
    await aud(p, 'goal'); await tap(p, /^Career$/); await sleep(200); await step(p, `${tag}-N1-05-goal`);
    await tap(p, /^Continue/); await sleep(900);
    await aud(p, 'permission'); await step(p, `${tag}-N1-06-permission`);
    await tap(p, /Enable microphone/); await until(async () => pathOf(p) === '/assessment', 6000); await sleep(500);
    await aud(p, 'assessment-intro');
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(2500); console.log('reload on /assessment ->', pathOf(p), (await look(p)).text.slice(0, 60));
    await tap(p, /Start level check/); await sleep(5000);
    await step(p, `${tag}-N1-07-assessment-live`); await aud(p, 'assessment-live');
    for (let i = 0; i < 12 && pathOf(p) === '/assessment'; i++) {
      await sleep(5000); const l = await look(p); console.log(`  assess +${(i + 1) * 5 + 5}s: ${l.text.slice(0, 210)}`);
      if (/not available right now/.test(l.text)) break;
      if (await tap(p, /I.m done/)) { await sleep(600); continue; }
      const chip = await tap(p, /^(I am a student|I work in an office|I like movies)/); if (chip) console.log('   tapped', chip);
    }
    await until(async () => pathOf(p) !== '/assessment' || /not available right now/.test((await look(p)).text), 40000);
    await step(p, `${tag}-N1-08-assessment-result`); await aud(p, 'assessment-end');
    if (pathOf(p) === '/assessment') { await tap(p, /^Try again$/); await sleep(2500); await step(p, `${tag}-N1-08b-assessment-try-again`, { shot: false }); await tap(p, /^Continue$/); await sleep(1200); }
    if (pathOf(p) === '/dna') { await aud(p, 'dna'); await tap(p, /Save my progress/); await sleep(1000); }
    await step(p, `${tag}-N1-09-account`); await aud(p, 'account');
    await tap(p, /Say your name/); await until(async () => /Nice to meet you|catch that|Mic is off/.test((await look(p)).text), 15000); await sleep(400);
    await step(p, `${tag}-N1-10-account-named`);
    await tap(p, /^Weekly progress summary$/); await sleep(200);
    await tap(p, /^Continue/); await sleep(1100);
    await step(p, `${tag}-N1-11-companion`); await aud(p, 'companion');
    await tap(p, /^Talk with/); await sleep(1000);
    await step(p, `${tag}-N1-12-rhythm`); await aud(p, 'rhythm');
    await tap(p, /^Increase$/); await tap(p, /^Night reflection$/); await sleep(300);
    await tap(p, /^Continue/); await sleep(1800);
    await step(p, `${tag}-N1-13-identity-0`); await aud(p, 'identity0');
    await tap(p, /More names/); await sleep(1200);
    const nm = await p.evaluate(() => { const b = document.querySelectorAll('#stage [aria-label="Name suggestions"] button')[1]; b?.click(); return b?.innerText; }); console.log('picked', nm);
    await tap(p, /^Avatar 4$/); await sleep(300); await step(p, `${tag}-N1-13b-identity-0-picked`);
    await tap(p, /^Continue/); await sleep(700); await aud(p, 'identity1');
    await tap(p, /^Man$/); await tap(p, /I am 18 or older/); await sleep(300); await step(p, `${tag}-N1-14-identity-1`);
    // back inside the 3-step screen, then forward again: are the choices kept?
    await tap(p, /^Back$/); await sleep(500); console.log('  in-screen Back ->', (await look(p)).text.slice(0, 70)); await tap(p, /^Continue/); await sleep(600);
    console.log('  step 2 again:', (await p.evaluate(() => ({ man: document.querySelector('#stage [aria-label="Gender"] [aria-pressed=true]')?.innerText, adult: document.querySelector('#stage [role=switch]')?.getAttribute('aria-checked') }))));
    await tap(p, /^Continue/); await sleep(700); await aud(p, 'identity2');
    for (const n of ['Movies', 'Music', 'Cricket', 'Food', 'Travel', 'Technology', 'Business']) await tap(p, new RegExp(`^${n}$`));
    await sleep(300); await step(p, `${tag}-N1-15-identity-2-seven-tapped`);
    const n1 = p.qa.api.length;
    await p.evaluate(() => { const b = [...document.querySelectorAll('#stage button')].find((x) => /Save and finish/.test(x.innerText)); b?.click(); b?.click(); });
    await until(async () => pathOf(p) === '/home', 15000); await sleep(2500);
    console.log('save calls (double tap):', p.qa.api.slice(n1).filter((c) => c.method === 'POST').map((c) => `${c.path} ${c.status}`).join(' | '));
    await step(p, `${tag}-N1-16-home`); await aud(p, 'home');
    st = await store(p); console.log('store at home:', JSON.stringify({ onboarded: st.onboarded, name: st.name, username: st.username, gender: st.gender, adult: st.adult, avatar: st.avatar, interests: st.interests, pendingIdentity: st.pendingIdentity, uid: !!st.uid, dna: st.dna?.level, dailyGoal: st.dailyGoal, slots: st.slots?.map((s) => s.on) }));
    console.log('server me:', JSON.stringify((await http(st.token, 'GET', '/api/me')).json));
  }
  if (only.includes('N2')) {
    console.log('\n===== N2. History / back =====');
    await back(p, 'at /home right after onboarding'); await step(p, `${tag}-N2-01-back-after-onboarding`);
    await back(p, 'again');
    await back(p, 'again');
    await step(p, `${tag}-N2-02-three-backs-after-onboarding`);
    await go(p, '/home', 1500);
    // tabs, an inner screen, then back all the way
    for (const t of [/^Tutor$/, /^Connect$/, /^Games$/, /^Profile$/]) { await tap(p, t); await sleep(1300); await aud(p, pathOf(p)); }
    await tap(p, /^Privacy and blocked users/); await sleep(1500); await aud(p, '/privacy');
    await tap(p, /^Change name or avatar/); await sleep(1500);
    for (let i = 0; i < 7; i++) await back(p, `#${i + 1}`);
    await go(p, '/home', 1200);
    // a talk: back from the live intro, back from a running talk, back from the recap
    await tap(p, /^Talk to Kai$/); await sleep(1500); await aud(p, '/live-intro');
    await back(p, 'from live intro');
    await tap(p, /^Talk to Kai$/); await sleep(1200); await tap(p, /^Start talking$/); await sleep(7000); await aud(p, '/live');
    await step(p, `${tag}-N2-03-live-running`);
    const l1 = await back(p, 'during a running talk'); await sleep(1500);
    console.log('   mic tracks after leaving the talk by Back:', await p.evaluate(() => (window.__mics || []).length), 'text:', (await look(p)).text.slice(0, 80));
    await tap(p, /^Talk to Kai$/); await sleep(1200); await tap(p, /^Start talking$/); await sleep(7000);
    await tap(p, /^Hint$/); await sleep(600); await tap(p, /^(Could you say that again|Can you speak a little slower|What does that mean)/); await sleep(6000);
    await tap(p, /^End call$/); await until(async () => pathOf(p).startsWith('/recap'), 8000); await sleep(4000);
    await step(p, `${tag}-N2-04-recap`); await aud(p, '/recap');
    const recap = pathOf(p);
    await back(p, 'from recap'); await step(p, `${tag}-N2-05-back-from-recap`, { quiet: true });
    await p.goForward().catch(() => {}); await sleep(1200); console.log('  forward ->', pathOf(p));
    await p.goto(`http://127.0.0.1:5199${recap}`, { waitUntil: 'domcontentloaded' }); await sleep(3000); console.log('  reload recap ->', (await look(p)).text.slice(0, 120));
    const st = await store(p); console.log('after talk: xp', st.xp, 'progress.xp', st.progress?.xp, 'sessions', st.sessions?.length);
    // every other screen once, for the layout audit
    for (const r of ['/plan', '/progress', '/voices', '/leaderboard', '/rewards', '/explore', '/vocab', '/timeline', '/galaxy', '/membership', '/story', '/call', '/quiz/grammar', '/scenario/interview', '/companion/kai', '/game/wordchain']) { await go(p, r, 2600); await aud(p, r); await shot5(p, `${tag}-N2-aud${r.replace(/\//g, '-')}`); }
  }
  if (only.includes('N3')) {
    console.log('\n===== N3. Sign out, then a different person signs in on this phone =====');
    await go(p, '/profile', 2000);
    try { await p.evaluate(() => { localStorage.setItem('bolo-weekly-summary', '0'); }); } catch { /* */ }
    const keysBefore = await p.evaluate(() => Object.keys(localStorage)); console.log('localStorage keys before sign-out:', keysBefore.join(', '));
    const stA = await store(p);
    await signOutTap(p); await sleep(1500);
    await step(p, `${tag}-N3-01-after-sign-out`);
    let st = await store(p); console.log('after sign-out:', JSON.stringify({ token: !!st.token, onboarded: st.onboarded, name: st.name, phone: st.phone, username: st.username, sessions: st.sessions?.length, xp: st.xp, theme: st.settings?.theme }), 'keys:', (await p.evaluate(() => Object.keys(localStorage))).join(', '));
    console.log('old token on the server:', (await http(stA.token, 'GET', '/api/me')).status);
    for (let i = 0; i < 4; i++) { const l = await back(p, `after sign-out #${i + 1}`); if (!String(l.path || '').startsWith('/')) break; }
    await step(p, `${tag}-N3-02-backs-after-sign-out`);
    if (pathOf(p) !== '/login') await p.goto('http://127.0.0.1:5199/login', { waitUntil: 'domcontentloaded' }); await sleep(1200);
    await keypad(p, B); await tap(p, /Send code/);
    await until(async () => pathOf(p) !== '/login', 20000); await sleep(2500);
    await step(p, `${tag}-N3-03-person-B-after-sign-in`);
    st = await store(p); if (st.token) remember(`ui-${B}`, { key: `ui-${B}`, mobile: B, name: '', token: st.token });
    const leak = JSON.stringify(st); console.log('person B store:', JSON.stringify({ onboarded: st.onboarded, name: st.name, phone: st.phone, username: st.username, sessions: st.sessions?.length, xp: st.xp, dna: st.dna?.level, interests: st.interests }));
    console.log('anything of person A in B\'s storage:', [stA.name, stA.username, stA.phone, stA.uid].filter((v) => v && leak.includes(v)));
    console.log('mains after sign-in', (await look(p)).mains);
    for (const r of ['/home', '/community', '/identity', '/voices', '/profile']) { await go(p, r, 1500); const l = await look(p); console.log(`B (signed in, not onboarded) ${r} -> ${l.path} mains=${l.mains} :: ${l.text.slice(0, 80)}`); }
    // A signs in again on the same phone: straight in?
  }
  console.log('\nAUDITS', JSON.stringify(audits, null, 1));
  console.log('MORE THAN ONE PRIMARY-STYLED BUTTON', JSON.stringify(prim, null, 1));
  report(p, tag);
} catch (e) { console.log('SCRIPT ERROR', e); } finally { await browser.close(); }
