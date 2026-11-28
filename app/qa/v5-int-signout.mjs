// Bolo v5 integration — signing out with results that are saved on the phone but not yet confirmed by the server.
// The sign-out sheet warns about them; on top of that the app makes one last, bounded try to send them (lib/owed.ts
// `flushBeforeLeaving`) before the account is cleared. Four cases, each with its own fresh account:
//   1  the server can be reached at that moment      -> the result is delivered and counted, then the phone is cleared
//   2  the server never answers the result            -> sign-out still completes within a few seconds
//   3  the phone is offline                           -> sign-out is immediate
//   4  nothing is waiting                             -> sign-out is immediate
//   node qa/v5-int-signout.mjs [first mobile, default 9000042430]      (uses 4 numbers in a row; QA_WEB / QA_API as usual)
import { Tally, WEB, http, launch, openUser, pathOf, signOutTap, sleep, until } from './v4-lib.mjs';

const first = Number(process.argv[2] || 9000042430);
const T = Tally('v5-int-signout');
const browser = await launch();

async function signIn(mobile, name) {
  const s = await http(null, 'POST', '/api/auth/otp/send', { mobile });
  if (!s.json.devCode) throw new Error(`otp send ${mobile}: ${s.status} ${s.text}`);
  const v = await http(null, 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  await http(v.json.token, 'POST', '/api/auth/profile', { name });
  return { mobile, name, token: v.json.token };
}
// a finished 60 s talk whose progress event is still in the outbox (the server pays 5 XP/min + 10 = 15 for it)
const waiting = (id) => ({
  xpImported: true,
  sessions: [{ id, date: Date.now() - 120000, seconds: 60, companionId: 'kai', topic: 'Free talk', kind: 'chat', transcript: [{ role: 'user', content: 'hello there' }], xp: 15 }],
  outbox: [{ ev: { id: `s-${id}`, kind: 'session', seconds: 60, skill: 'conversation' }, uid: '', at: Date.now() - 60000, tries: 1 }],
});
const prog = async (u) => (await http(u.token, 'GET', '/api/progress')).json;
const outbox = (p) => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('bolo-v1')).state.outbox?.length ?? 0; } catch { return -1; } });
/** Opens /profile with one result waiting, while every POST /api/progress/event is handled by `rule()`: 'fail' | 'hang' | 'pass'. */
async function open(u, extra, rule) {
  // the page starts signed out; the signed-in state (with the waiting result) is written only once the rule below is in
  // place, so the app's own send at start cannot slip past it
  const page = await openUser(browser, u, { width: 360, height: 740, to: '/welcome', signedIn: false });
  page.sent = [];
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    if (!(r.url().includes('/api/progress/event') && r.method() === 'POST')) return r.continue().catch(() => {});
    const how = rule(); page.sent.push({ at: Date.now(), how });
    if (how === 'fail') return r.abort('failed').catch(() => {});
    if (how === 'hang') return undefined;                    // never answered
    return r.continue().catch(() => {});
  });
  await page.evaluateOnNewDocument((v) => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); localStorage.setItem('bolo-v1', v); } }, JSON.stringify({ state: { token: u.token, onboarded: true, guest: false, name: u.name, phone: u.mobile, micGranted: true, ...extra }, version: 0 }));
  await page.goto(WEB + '/profile', { waitUntil: 'domcontentloaded' }).catch(() => {}); await sleep(3000);
  await page.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 99999)); await sleep(300);
  return page;
}
async function leave(page) {
  const t0 = Date.now();
  const tapped = await signOutTap(page);
  await sleep(150);
  const busy = await page.evaluate(() => [...document.querySelectorAll('#stage [role=dialog] button')].map((b) => `${b.innerText.trim()}${b.disabled ? ' [disabled]' : ''}`).join(' | '));
  const out = await until(async () => pathOf(page) === '/login', 12000, 50);
  return { tapped, ms: Date.now() - t0, out: !!out, busy };
}

try {
  // ---------------------------------------------------------------- 1. delivered at sign-out
  {
    const u = await signIn(String(first), 'Signout One'); const id = String(Date.now());
    let gate = 'fail';
    const page = await open(u, waiting(id), () => gate);
    const before = await prog(u);
    await sleep(6500);                                       // the automatic retries so far have failed; the next one is seconds away
    const kept = await outbox(page); const tries = page.sent.length;
    T.ok('1: before sign-out the result is still only on the phone (outbox 1, server XP unchanged)', kept === 1 && (await prog(u)).xp === before.xp && tries >= 1, { kept, tries, serverXp: before.xp });
    gate = 'pass'; const mark = page.sent.length;
    const r = await leave(page);
    await sleep(800);
    const after = await http(u.token, 'GET', '/api/progress');   // the token is signed out now: ask with a new sign-in below
    const again = await (async () => { await sleep(31000); return signIn(String(first), 'Signout One'); })();
    const p2 = await prog(again);
    T.ok('1: tapping "Sign out" in the sheet sends the waiting result once more and the server counts it (+15 XP, 1 session)', p2.xp - before.xp === 15 && p2.stats.sessions - before.stats.sessions === 1 && page.sent.length - mark === 1, { xp: p2.xp - before.xp, sessions: p2.stats.sessions - before.stats.sessions, sendsAtSignOut: page.sent.length - mark });
    T.ok(`1: sign-out then completes (on /login after ${r.ms} ms), the old token is refused and nothing of the person is left on the phone`, r.out && r.ms < 4000 && after.status === 401 && (await outbox(page)) === 0 && !(await page.evaluate(() => localStorage.getItem('bolo-v1') || '')).includes(u.mobile), { ms: r.ms, tokenStatus: after.status, tapped: r.tapped });
    await page.qa.ctx.close();
  }
  // ---------------------------------------------------------------- 2. the server never answers
  {
    const u = await signIn(String(first + 1), 'Signout Two'); const id = String(Date.now());
    let gate = 'fail';
    const page = await open(u, waiting(id), () => gate);
    await sleep(3000); gate = 'hang';
    const r = await leave(page);
    T.ok(`2: the result gets no answer: sign-out still completes, bounded (on /login after ${r.ms} ms; limit 3 s + the tap)`, r.out && r.ms >= 2500 && r.ms < 5000, r);
    T.ok('2: while it waits the sheet shows "Signing out" and both buttons are disabled (no double tap, no second sheet)', /Signing out \[disabled\]/.test(r.busy) && /Stay \[disabled\]/.test(r.busy), r.busy);
    T.ok('2: the phone is cleared afterwards', (await outbox(page)) === 0 && !(await page.evaluate(() => localStorage.getItem('bolo-v1') || '')).includes(u.mobile));
    await page.qa.ctx.close();
  }
  // ---------------------------------------------------------------- 3. the phone is offline
  {
    const u = await signIn(String(first + 2), 'Signout Three'); const id = String(Date.now());
    const page = await open(u, waiting(id), () => 'fail');
    await sleep(2500); await page.setOfflineMode(true); await sleep(400);
    const mark = page.sent.length;
    const r = await leave(page);
    T.ok(`3: offline: nothing is waited for (on /login after ${r.ms} ms), no send is attempted`, r.out && r.ms < 1800 && page.sent.length === mark, { ms: r.ms, sends: page.sent.length - mark });
    await page.setOfflineMode(false); await page.qa.ctx.close();
  }
  // ---------------------------------------------------------------- 4. nothing waiting
  {
    const u = await signIn(String(first + 3), 'Signout Four');
    const page = await open(u, { xpImported: true }, () => 'pass');
    const r = await leave(page);
    T.ok(`4: nothing waiting: sign-out is immediate (on /login after ${r.ms} ms)`, r.out && r.ms < 1800, r);
    await page.qa.ctx.close();
  }
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 700)); }
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
