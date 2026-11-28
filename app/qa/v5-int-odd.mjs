// Bolo v5 integration — F5-11 remainder: answers that are HTTP 200 and pass a glance (right top-level shape) but hold odd
// values inside. No screen may go blank, show "NaN" / "undefined" / "[object Object]", or lose its bottom nav.
// The existing `weird` mode (v5-flow-state.mjs W1) answers `{}`, which the API layer already refuses; these answers get
// past that check on purpose, and a second run puts odd values straight into the saved store (an old or damaged copy).
//   node qa/v5-int-odd.mjs [mobile, default 9000042438]        (QA_WEB / QA_API as usual)
import { Tally, WEB, http, launch, openUser, pathOf, sleep } from './v4-lib.mjs';

const mobile = process.argv[2] || '9000042438';
const T = Tally('v5-int-odd');
const browser = await launch();

const ODD = {
  '/api/progress': { xp: 120, level: 0, into: 120, need: 0, streak: 2, todayXp: null, badges: [null, 7, { id: 5 }, { id: 'vocabulary', at: 'yesterday' }], medals: { gold: 'three', silver: null }, stats: { speakSeconds: 'x', bySkill: null, quizTotal: 4, quizCorrect: {} }, week: ['a', null, 5], weekly: [null, 3, { id: 'w1', goal: 'x', done: null }, { id: 'w2', title: 'Speak 30 minutes', goal: 30, done: 12 }] },
  '/api/leaderboard': { top: [null, 5, 'row', {}, { uid: 'u1' }, { uid: 'u2', username: 9 }, { uid: 'u3', username: 'OddRow', rank: 'x', xp: null, level: {}, avatar: 12 }, { rank: 1, uid: 'u4', username: 'FineRow', avatar: 'a2', xp: 300, level: 1 }, { rank: 2, uid: 'u5', username: 'AlsoFine', avatar: 'zz', xp: 200, level: 1 }, { rank: 3, uid: 'u6', username: 'ThirdOne', avatar: 'a1', xp: 100, level: 1 }], me: 'me' },
  '/api/me': null,   // filled per account below: uid + privacy are right, everything else is odd
  '/api/blocks': { blocked: [null, 5, { uid: 7 }, { uid: 'u9', username: null }] },
  '/api/plan': { plan: { week: 'x', days: [null, { day: 1 }, { day: 2, title: 9, kind: 'nope', minutes: 'a' }] } },
  '/api/voices': { voices: [null, 4, { id: 7 }, { id: 'v1', name: null, langs: 'en' }] },
};
const ROUTES = ['/home', '/community', '/games', '/leaderboard', '/rewards', '/progress', '/privacy', '/profile', '/plan', '/voices', '/tutor'];
const NAV = new Set(['/home', '/community', '/games', '/profile', '/tutor']);
const look = (p) => p.evaluate(() => {
  const stage = document.getElementById('stage');
  const mains = stage ? [...stage.querySelectorAll('main')].filter((m) => m.getAttribute('aria-hidden') !== 'true') : [];
  const text = mains.map((m) => m.innerText || '').join(' ').replace(/\s+/g, ' ').trim();
  return { mains: mains.length, text, nav: !!stage?.querySelector('nav[aria-label="Main"]'), crashed: /This screen hit a problem/.test(text) };
});
async function walk(page, label) {
  const bad = [];
  for (const r of ROUTES) {
    await page.goto(WEB + r, { waitUntil: 'networkidle2' }).catch(() => {}); await sleep(1500);
    const l = await look(page);
    const why = [];
    if (pathOf(page) !== r) why.push(`landed on ${pathOf(page)}`);
    if (l.mains !== 1) why.push(`${l.mains} screens`);
    if (l.text.length < 40) why.push('blank');
    if (l.crashed) why.push('error boundary');
    if (/\bNaN\b|undefined|\[object Object\]|\bnull\b/.test(l.text)) why.push(`raw value on screen: "${(l.text.match(/.{0,30}(NaN|undefined|\[object Object\]|\bnull\b).{0,30}/) || [''])[0]}"`);
    if (NAV.has(r) && !l.nav) why.push('bottom nav missing');
    if (why.length) bad.push(`${r}: ${why.join(', ')}`);
    console.log(`  ${label} ${r} -> ${l.mains} screen, ${l.text.length} chars${why.length ? '  !! ' + why.join(', ') : ''} :: ${l.text.slice(0, 110)}`);
  }
  return bad;
}

try {
  const s = await http(null, 'POST', '/api/auth/otp/send', { mobile });
  if (!s.json.devCode) throw new Error(`otp send: ${s.status} ${s.text}`);
  const v = await http(null, 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  const u = { mobile, name: 'Odd Answers', token: v.json.token };
  await http(u.token, 'POST', '/api/auth/profile', { name: u.name });
  const me = (await http(u.token, 'POST', '/api/me', { username: `OddFox${mobile.slice(-3)}`, gender: 'female', adult: true, avatar: 'a2' })).json;
  ODD['/api/me'] = { uid: me.uid, privacy: { showLevel: true, allowCalls: true, onLeaderboard: true }, username: 5, gender: null, adult: 'yes', avatar: {}, level: 7, learnLang: null, interests: 'cricket', callReady: 'true', suspendedUntil: 'tomorrow', needsUsername: 0 };

  // ---------------------------------------------------------------- 1. odd answers from the server
  {
    const page = await openUser(browser, u, { width: 360, height: 740, to: '/welcome', signedIn: false });
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      let p = ''; try { p = new URL(r.url()).pathname; } catch { /* not a url */ }
      if (r.method() === 'GET' && ODD[p]) return r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(ODD[p]) }).catch(() => {});
      return r.continue().catch(() => {});
    });
    await page.evaluateOnNewDocument((st) => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); localStorage.setItem('bolo-v1', st); } }, JSON.stringify({ state: { token: u.token, onboarded: true, guest: false, name: u.name, phone: u.mobile, micGranted: true, xpImported: true, username: me.username, gender: 'female', adult: true }, version: 0 }));
    const bad = await walk(page, 'odd answers');
    T.ok(`odd-but-200 answers (progress, leaderboard, me, blocks, plan, voices): all ${ROUTES.length} screens draw, one screen each, no raw value, nav kept`, bad.length === 0, bad);
    T.ok('odd answers: no uncaught error in the page', page.qa.errors.filter((e) => /pageerror|Bolo screen error/.test(e)).length === 0, page.qa.errors.filter((e) => /pageerror|Bolo screen error/.test(e)).slice(0, 4));
    await page.goto(WEB + '/leaderboard', { waitUntil: 'networkidle2' }); await sleep(1500);
    const lb = (await look(page)).text;
    T.ok('leaderboard with odd rows: the three sound rows are listed, a row with a name but odd numbers reads "Level 1 · 0 XP", the six without a uid or a name are left out', /FineRow Level 1 300 XP/.test(lb) && /AlsoFine/.test(lb) && /ThirdOne/.test(lb) && /OddRow Level 1 0 XP/.test(lb) && (lb.match(/ XP/g) || []).length === 4, lb.slice(0, 260));
    await page.goto(WEB + '/rewards', { waitUntil: 'networkidle2' }); await sleep(1500);
    const rw = (await look(page)).text;
    T.ok('rewards with odd progress: level, medals and badges read as numbers (a bad count shows 0, a level needs 500 XP, a badge with no date just says "Earned")', /Level 1/.test(rw) && /0 Gold/.test(rw) && /1 of 6/.test(rw) && /120 \/ 500 XP to level 2/.test(rw) && !/1970/.test(rw), rw.slice(0, 260));
    await page.goto(WEB + '/privacy', { waitUntil: 'networkidle2' }); await sleep(1500);
    const pv = (await look(page)).text;
    T.ok('privacy with odd blocked-list entries: the screen draws; entries without a uid or a name are not listed', /Blocked users/.test(pv) && !/\bnull\b|undefined/.test(pv), pv.slice(-200));
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1')).state);
    T.ok('the store never holds the odd values: username stays a string, gender a known value, progress numbers are numbers', typeof st.username === 'string' && ['', 'male', 'female', 'other', 'na'].includes(st.gender) && typeof st.adult === 'boolean' && Array.isArray(st.interests) && (!st.progress || (typeof st.progress.medals.gold === 'number' && typeof st.progress.todayXp === 'number' && st.progress.badges.every((b) => typeof b.id === 'string'))), { username: st.username, gender: st.gender, adult: st.adult, interests: st.interests, medals: st.progress?.medals, badges: st.progress?.badges });
    await page.qa.ctx.close();
  }
  // ---------------------------------------------------------------- 2. odd values already in the saved store, server unreachable
  {
    const page = await openUser(browser, u, { width: 360, height: 740, to: '/welcome', signedIn: false });
    await page.setRequestInterception(true);
    page.on('request', (r) => { let p = ''; try { p = new URL(r.url()).pathname; } catch { /* not a url */ } if (p.startsWith('/api/') && ODD[p] !== undefined) return r.abort('failed').catch(() => {}); return r.continue().catch(() => {}); });
    const saved = { token: u.token, onboarded: true, guest: false, name: u.name, phone: u.mobile, micGranted: true, xpImported: true, username: me.username, gender: 'female', adult: true,
      xp: 120, streak: 2, privacy: { showLevel: true }, interests: [null, 5, 'movies'],
      progress: { xp: 120, level: 'two', into: null, need: 0, streak: 'x', badges: [null, { id: 3 }, { id: 'grammar', at: 1 }], medals: { gold: null }, stats: { calls: 'many' }, week: [1, 'a'], weekly: [null, { id: 'w', title: null, goal: 0, done: 'x' }] } };
    await page.evaluateOnNewDocument((st) => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); localStorage.setItem('bolo-v1', st); } }, JSON.stringify({ state: saved, version: 0 }));
    const bad = await walk(page, 'odd store ');
    T.ok(`odd values in the saved store, server not reachable: all ${ROUTES.length} screens draw, one screen each, no raw value, nav kept`, bad.length === 0, bad);
    T.ok('odd store: no uncaught error in the page', page.qa.errors.filter((e) => /pageerror|Bolo screen error/.test(e)).length === 0, page.qa.errors.filter((e) => /pageerror|Bolo screen error/.test(e)).slice(0, 4));
    await page.qa.ctx.close();
  }
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 700)); }
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
