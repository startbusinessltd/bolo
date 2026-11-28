// Bolo v5 (calls / games fixes) — screenshots and checks of every screen the C5 fixes changed, at 360x740.
//   node qa/v5-cg-fixes.mjs        accounts G (games), E + H (one call)
// Shots: qa/shots-v5/cg-fix-*.png. Checks: nothing clipped / off screen (audit), the new wording is there.
process.env.QA_SET = 'cg';
const { Tally, account, audit, buttons, go, http, launch, openUser, pathOf, shot, sleep, tap, textOf, until } = await import('./v4-lib.mjs');
const T = Tally('v5-cg-fixes');
const browser = await launch();
const size = { width: 360, height: 740 };
const clean = (a) => a.hscroll.filter((x) => !/overflow-x-auto/.test(x)).length === 0 && a.small.length === 0 && a.offscreen.length === 0 && a.clipped.length === 0 && a.inputs.length === 0;
const look = async (p, name, must) => {
  await sleep(500); await shot(p, `fix-${name}-360`);
  const a = await audit(p); const t = await textOf(p);
  T.ok(`${name} @360: layout clean${must ? ' and the wording is there' : ''}`, clean(a) && (!must || must.test(t)), `${JSON.stringify({ hscroll: a.hscroll, small: a.small, offscreen: a.offscreen, clipped: a.clipped })} "${t.slice(0, 230)}"`);
  return t;
};
const item = (p) => p.evaluate(() => {
  const el = document.querySelector('#stage main:not([aria-hidden]) h2, #stage main:not([aria-hidden]) [aria-label="Letters to use"]'); if (!el) return null;
  let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))];
  while (f && !(f.memoizedProps && f.memoizedProps.item && f.memoizedProps.onDone)) f = f.return;
  return f ? JSON.parse(JSON.stringify(f.memoizedProps.item)) : null;
});
const clickIn = (p, sel, n) => p.evaluate((s, i) => { const b = [...document.querySelectorAll(`#stage main:not([aria-hidden]) ${s}`)][i]; if (b && !b.disabled) { b.click(); return true; } return false; }, sel, n);
const closeOverlay = async (p) => { if (await p.evaluate(() => [...document.querySelectorAll('#stage button')].some((b) => b.innerText.trim() === 'Continue' && !b.closest('main')))) { await tap(p, /^Continue$/); await sleep(600); } };
async function begin(p, id, difficulty) { await closeOverlay(p); await go(p, '/games', 1200); await go(p, `/quiz/${id}`, 900); await tap(p, new RegExp(`^${difficulty}`, 'i')); await sleep(200); await tap(p, /^Start$/); return until(async () => !!(await item(p)), 15000); }
async function playMcq(p, hook) {
  for (let i = 0; i < 40; i++) {
    const it = await item(p); if (!it) break;
    await clickIn(p, '[aria-label="Answers"] button', it.answer); await sleep(250);
    if (hook && (await buttons(p)).includes('See results')) await hook();
    const m = await tap(p, /^(Next|See results)$/); await sleep(300); if (m === 'See results') break;
  }
  await until(async () => /XP earned|Saved on this phone|Score not saved|Nothing to save/.test(await textOf(p)), 9000); await sleep(700);
}

try {
  // ---------------------------------------------------------------- games (account G)
  const G = await account('G');
  const prog = async () => (await http(G.token, 'GET', '/api/progress')).json;
  const p = await openUser(browser, G, { ...size, to: '/games' });
  await p.evaluate(() => { const b = [...document.querySelectorAll('#stage main button')].find((x) => /Open Conversation/.test(x.innerText)); b?.scrollIntoView({ block: 'center' }); });
  const hub = await look(p, 'games-hub-open-conversation', /Open Conversation/);
  T.ok('C5-14: the hub no longer promises a 3-minute "Conversation Challenge"', !/Conversation Challenge|3 minutes/.test(hub), hub.slice(0, 200));

  await begin(p, 'rearrange', 'easy');
  const it = await item(p);
  await look(p, 'order-round-tiles');
  T.ok('C5-09: the word tiles keep the capital letter and the final mark', !!it && it.tiles.includes(it.target[0]) && /^[A-Z]/.test(it.target[0]) && /[.?!]$/.test(it.target[it.target.length - 1]), JSON.stringify(it?.tiles));
  await tap(p, /^Back$/); await sleep(300); await tap(p, /^Quit$/); await sleep(800);

  // C5-11: offline at the last question -> saved on the phone -> Send now / automatic retry
  const b0 = await prog();
  await begin(p, 'grammar', 'easy');
  await playMcq(p, async () => { await p.setOfflineMode(true); });
  await look(p, 'result-saved-on-phone', /Saved on this phone/);
  const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1')).state.outbox?.length);
  T.ok('C5-11: the unsent result is in the persisted outbox (store.outbox)', kept === 1, kept);
  await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); await sleep(600);
  await p.setOfflineMode(false); await p.reload({ waitUntil: 'networkidle2' }); await sleep(3500);
  const b1 = await prog();
  T.ok('C5-11: after an app restart with the network back, the kept result is sent once and counted (+1 game, XP from the server)', b1.stats.quizzes - b0.stats.quizzes === 1 && (await p.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1')).state.outbox?.length)) === 0, { quizzes: b1.stats.quizzes - b0.stats.quizzes, xp: b1.xp - b0.xp });

  // C5-10: play until the daily XP limit is in the way, then read the result
  let capText = ''; let medalText = '';
  for (let i = 0; i < 26 && !(capText && medalText); i++) {
    await begin(p, 'vocab', 'hard'); await playMcq(p);
    const t = await textOf(p);
    if (!capText && /Daily limit reached/.test(t)) { capText = t; await look(p, `result-daily-xp-limit-${/added none/.test(t) ? 'zero' : 'partial'}`, /Daily limit reached: you (can earn up to 600 XP a day|have already earned today's 600 XP)/); }
    if (!medalText && /No medal this time/.test(t)) { medalText = t; await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto, #stage main:not([aria-hidden])')?.scrollTo?.(0, 0)); await look(p, 'result-medal-limit', /No medal this time: up to 12 medals can be won in a day/); }
    await closeOverlay(p);
  }
  T.ok('C5-10: a result held back by the daily XP limit says so', !!capText, capText.slice(0, 260));
  T.ok('C5-10: a result held back by the daily medal limit says so', !!medalText, medalText.slice(0, 260));
  await go(p, '/rewards', 1500); await look(p, 'rewards');

  // ---------------------------------------------------------------- one call (E + H): summary with the call credit, block-list-full message
  const E = await account('E'); const H = await account('H');
  for (const [a, b] of [[E, H], [H, E]]) await http(a.token, 'POST', '/api/blocks/remove', { uid: b.uid });
  const pe = await openUser(browser, E, { ...size, to: '/community' }); const ph = await openUser(browser, H, { ...size, to: '/community' });
  for (const q of [pe, ph]) { await tap(q, /^German$/); await tap(q, /^Anyone$/); await sleep(150); await tap(q, /^Start matching$/); await sleep(300); }
  const m = await until(async () => /Partner found/.test(await textOf(pe)) && /Partner found/.test(await textOf(ph)), 60000);
  if (T.ok('call: E and H matched', !!m)) {
    await tap(pe, /^Accept$/); await sleep(200); await tap(ph, /^Accept$/);
    await until(async () => /Live/.test(await textOf(pe)) && /Live/.test(await textOf(ph)), 20000);
    // the server refuses the block: the sheet must say the person was NOT blocked
    await pe.setRequestInterception(true);
    pe.on('request', (r) => { if (r.url().endsWith('/api/blocks') && r.method() === 'POST') r.respond({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'BLOCK_LIST_FULL' }) }); else r.continue(); });
    await tap(pe, /^Block$/); await sleep(600); await tap(pe, /^Block$/); await sleep(900);
    const bt = await look(pe, 'block-list-full', /was not blocked: your block list is full/);
    T.ok('block list full: no false "Blocked" confirmation, the call goes on', !/You will not be matched with them again\.$/.test(bt) && /Live/.test(await textOf(ph)), bt.slice(0, 200));
    await tap(pe, /^Cancel$/); await sleep(500);
    await tap(ph, /^End call$/);
    await until(async () => /Call ended/.test(await textOf(pe)) && /Call ended/.test(await textOf(ph)), 8000); await sleep(2500);
    await look(ph, 'call-summary-credit-ender', /You ended the call (Call saved|\+\d+ XP)/);
    await look(pe, 'call-summary-credit-peer', /They left the call (Call saved|\+\d+ XP)/);
    T.info(`after the summary: ${pathOf(pe)} ${pathOf(ph)}`);
  }
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 600)); }
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
