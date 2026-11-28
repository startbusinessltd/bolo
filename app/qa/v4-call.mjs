// Bolo v4 — REAL anonymous community call, end to end, in isolated Chrome contexts with a fake microphone (beep tone).
// Needs the dev stack (web :5199, api :8787). Run from the app folder:  node qa/v4-call.mjs
// Uses accounts A (man), B (woman), C (man), D (no identity) from qa/v4-lib.mjs. Takes about 6 minutes
// (the server keeps recent partners apart for 30 s, and "blocked" has to be told apart from "recent").
import fs from 'node:fs';
import { API, Tally, account, audit, buttons, http, launch, openUser, pathOf, shot, sleep, tap, textOf, until } from './v4-lib.mjs';

const T = Tally('v4-call');
const lat = { match: [], connect: [], startToConnect: [], drop: [] };
const browser = await launch();
const [A, B, C, D] = await Promise.all(['A', 'B', 'C', 'D'].map(account));
const users = { A, B, C, D };
// clean slate: nobody blocks anybody, calls allowed
for (const u of [A, B, C]) { for (const o of [A, B, C]) if (o !== u) await http(u.token, 'POST', '/api/blocks/remove', { uid: o.uid }); await http(u.token, 'POST', '/api/me', { privacy: { allowCalls: true, showLevel: true } }); }
T.info(`accounts: A=${A.username} (male) B=${B.username} (female) C=${C.username} (male) D=(no identity)`);

const pages = {};
const snaps = { A: [], B: [], C: [], D: [] };
const snap = async (k) => { try { snaps[k].push(await pages[k].evaluate(() => document.documentElement.outerHTML + '\n' + JSON.stringify(localStorage))); } catch { /* page closed */ } };
const open = async (k, size, to = '/community') => { pages[k] = await openUser(browser, users[k], { ...size, to }); return pages[k]; };
const stats = (p) => p.evaluate(() => window.__stats());
const mics = (p) => p.evaluate(() => window.__micState());
const mark = (p) => p.evaluate(() => { window.__marks = {}; window.__ws.length = 0; });
const wsLog = (p) => p.evaluate(() => window.__ws);
const firstAt = (log, dir, t) => (log.find((f) => f.dir === dir && f.d.includes(`"t":"${t}"`)) || {}).at || 0;
const queue = async () => (await http(null, 'GET', '/api/health')).json.community;
const progress = async (u) => (await http(u.token, 'GET', '/api/progress')).json;

/** Start matching on both pages, accept on both, wait for audio. Returns timing facts or null. */
async function call(k1, k2, { pref1 = 'Anyone', pref2 = 'Anyone', waitMatch = 45000, label = '' } = {}) {
  const p1 = pages[k1]; const p2 = pages[k2];
  for (const [p, pref] of [[p1, pref1], [p2, pref2]]) { await mark(p); await tap(p, new RegExp(`^${pref}$`)); }
  await sleep(200);
  await tap(p1, /^Start matching$/); await sleep(400); await tap(p2, /^Start matching$/);
  const matched = await until(async () => (await textOf(p1)).includes('Partner found') && (await textOf(p2)).includes('Partner found'), waitMatch);
  if (!T.ok(`${label}: ${k1} and ${k2} are matched (both see "Partner found")`, !!matched, matched ? '' : `${k1}: ${(await textOf(p1)).slice(0, 80)} | ${k2}: ${(await textOf(p2)).slice(0, 80)}`)) return null;
  const l1 = await wsLog(p1); const l2 = await wsLog(p2);
  const bothReady = Math.max(firstAt(l1, 'out', 'find'), firstAt(l2, 'out', 'find'));
  const m = Math.max(firstAt(l1, 'in', 'matched'), firstAt(l2, 'in', 'matched')) - bothReady;
  return { p1, p2, k1, k2, matchMs: m, label };
}
async function acceptBoth(c) {
  const { p1, p2, k1, k2, label } = c;
  await tap(p1, /^Accept$/); await sleep(300);
  const waitingTxt = await textOf(p1);
  await tap(p2, /^Accept$/);
  const inRoom = await until(() => pathOf(p1) === '/community/call' && pathOf(p2) === '/community/call', 8000);
  T.ok(`${label}: both reach /community/call`, !!inRoom, `${pathOf(p1)} ${pathOf(p2)}`);
  const conn = await until(async () => { const s1 = await stats(p1); const s2 = await stats(p2); return s1?.conn === 'connected' && s2?.conn === 'connected'; }, 25000);
  T.ok(`${label}: RTCPeerConnection reaches "connected" on both sides`, !!conn, JSON.stringify([await stats(p1), await stats(p2)]));
  if (!conn) return null;
  const l1 = await wsLog(p1); const l2 = await wsLog(p2);
  const m1 = await p1.evaluate(() => window.__marks); const m2 = await p2.evaluate(() => window.__marks);
  const lastAccept = Math.max(firstAt(l1, 'out', 'accept'), firstAt(l2, 'out', 'accept'));
  c.connectMs = [m1.pc_connected - lastAccept, m2.pc_connected - lastAccept];
  c.startToConnect = [m1.pc_connected - firstAt(l1, 'in', 'start'), m2.pc_connected - firstAt(l2, 'in', 'start')];
  c.waitingTxt = waitingTxt;
  return c;
}

try {
  // ---------------------------------------------------------------- S0: the 18+/username gate
  await open('D', { width: 360, height: 740 });
  {
    const t = await textOf(pages.D); const b = await buttons(pages.D);
    T.ok('gate: account without username/18+/gender sees the locked lobby', /Three quick things first/.test(t) && !b.some((x) => /Start matching/.test(x)), t.slice(0, 120));
    T.ok('gate: the only action is "Set up my call profile"', b.some((x) => /Set up my call profile/.test(x)));
    await shot(pages.D, 'call-01-gate-locked-360'); await snap('D');
    await tap(pages.D, /Set up my call profile/); await sleep(1200);
    T.ok('gate: the button opens /identity', pathOf(pages.D) === '/identity', pathOf(pages.D));
    // a socket of this account cannot queue either (server-side gate)
    const frames = await pages.D.evaluate((tok) => new Promise((res) => { const out = []; const ws = new WebSocket(`ws://${location.host}/api/ws`); ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token: tok })); ws.onmessage = (e) => { const f = JSON.parse(e.data); out.push(f); if (f.t === 'ready') ws.send(JSON.stringify({ t: 'find', lang: 'en', level: 'B1', pref: 'any', mode: 'talk' })); if (f.t === 'error' || f.t === 'queued') { ws.close(); res(out); } }; setTimeout(() => res(out), 4000); }), D.token);
    T.ok('gate: the server refuses find for this account (PROFILE_INCOMPLETE)', frames.some((f) => f.code === 'PROFILE_INCOMPLETE'), frames);
    await pages.D.qa.ctx.close(); delete pages.D;
  }

  // ---------------------------------------------------------------- S1: lobby, gender preference, reload mid-search
  await Promise.all([open('A', { width: 412, height: 880 }), open('B', { width: 360, height: 740 }), open('C', { width: 412, height: 880 })]);
  for (const k of ['A', 'B', 'C']) { const t = await textOf(pages[k]); if (!/Start matching|Talk to a learner/.test(t)) T.ok(`${k}: lobby setup screen is shown`, false, t.slice(0, 100)); }
  T.ok('lobby: setup screen shows for 3 ready accounts', true);
  await shot(pages.A, 'call-02-lobby-setup-412'); await shot(pages.B, 'call-02-lobby-setup-360');
  T.info('lobby audit 412: ' + JSON.stringify(await audit(pages.A))); T.info('lobby audit 360: ' + JSON.stringify(await audit(pages.B)));
  await tap(pages.A, /Community rules/); await sleep(600); await shot(pages.A, 'call-03-rules-sheet-412'); T.ok('lobby: Community rules sheet opens', /No harassment/.test(await textOf(pages.A))); await tap(pages.A, /^Got it$/); await sleep(500);

  await tap(pages.A, /^Opposite gender$/); await tap(pages.C, /^Anyone$/); await sleep(200);
  await tap(pages.A, /^Start matching$/); await sleep(500); await tap(pages.C, /^Start matching$/);
  await sleep(2500);
  T.ok('search: both show "Looking for a partner…"', /Looking for a partner/.test(await textOf(pages.A)) && /Looking for a partner/.test(await textOf(pages.C)), (await textOf(pages.A)).slice(0, 80));
  await shot(pages.A, 'call-04-searching-412');
  T.info('server queue while A(man, opposite) and C(man, anyone) wait: ' + JSON.stringify(await queue()));
  await sleep(13500);                                              // past the 12 s level relaxation; preference never relaxes
  const stillA = await textOf(pages.A); const stillC = await textOf(pages.C);
  T.ok('preference: man + "Opposite gender" is NOT matched with a man (16 s in the same queue)', /Looking for a partner/.test(stillA) && /Looking for a partner/.test(stillC), `${stillA.slice(0, 60)} | ${stillC.slice(0, 60)}`);
  T.ok('search: mic is live while searching (so it can be freed later)', (await mics(pages.C)).join().includes('live'), await mics(pages.C));

  // reload mid-search on C
  await pages.C.reload({ waitUntil: 'networkidle2' }); await sleep(1500);
  const afterReload = await textOf(pages.C);
  T.ok('reload mid-search: page comes back to the lobby setup (not stuck searching)', /Start matching/.test((await buttons(pages.C)).join('|')), afterReload.slice(0, 100));
  T.ok('reload mid-search: the server dropped the reloaded account from the queue', (await queue()).queue === 1, JSON.stringify(await queue()));

  // ---------------------------------------------------------------- S2: A (man, opposite) + B (woman) -> the real call
  const before = { A: await progress(A), B: await progress(B) };
  // B picks a level; A keeps the default "Any level" (these accounts have no measured level, and none is assumed since v5)
  await mark(pages.B); await tap(pages.B, /^Anyone$/); await sleep(150); await tap(pages.B, /^B1$/); await sleep(150); await tap(pages.B, /^Start matching$/);
  const m1 = await until(async () => (await textOf(pages.A)).includes('Partner found') && (await textOf(pages.B)).includes('Partner found'), 15000);
  T.ok('preference: man + "Opposite gender" IS matched with a woman', !!m1, (await textOf(pages.A)).slice(0, 80));
  {
    const lB = await wsLog(pages.B); const ms = firstAt(lB, 'in', 'matched') - firstAt(lB, 'out', 'find'); lat.match.push(ms);
    T.info(`latency: B find -> matched (A already waiting) ${ms} ms`);
    const tA = await textOf(pages.A); const tB = await textOf(pages.B);
    T.ok('matched screen: each side sees the OTHER username and language; the level B picked is shown to A', tA.includes(B.username) && tB.includes(A.username) && /English/.test(tA) && /Level B1/.test(tA), tA.slice(0, 140));
    T.ok('matched screen: A has no measured level, so B is shown no level for A (never a default "B1")', !/Level [ABC][12]/.test(tB), tB.slice(0, 140));
    T.ok('matched screen: countdown text "Answer in N s"', /Answer in \d+ s/.test(tA), tA.slice(0, 140));
    await shot(pages.A, 'call-05-matched-412'); await shot(pages.B, 'call-05-matched-360'); await snap('A'); await snap('B');
    T.info('matched audit 360: ' + JSON.stringify(await audit(pages.B)));
  }
  let c = await acceptBoth({ p1: pages.A, p2: pages.B, k1: 'A', k2: 'B', label: 'call 1' });
  if (c) {
    T.ok('accept: first side shows "Waiting" until the other accepts', /Waiting/.test(c.waitingTxt), c.waitingTxt.slice(0, 100));
    lat.connect.push(...c.connectMs); lat.startToConnect.push(...c.startToConnect);
    T.info(`latency: last accept -> audio connected ${c.connectMs.join(' / ')} ms; start frame -> connected ${c.startToConnect.join(' / ')} ms`);
    await sleep(1500);
    const s1 = [await stats(pages.A), await stats(pages.B)]; await sleep(2500); const s2 = [await stats(pages.A), await stats(pages.B)];
    T.ok('audio: inbound-rtp bytes and packets keep increasing on both sides', s2.every((s, i) => s.in.bytes > s1[i].in.bytes && s.in.packets > s1[i].in.packets), JSON.stringify(s2.map((s, i) => ({ dBytes: s.in.bytes - s1[i].in.bytes, dPackets: s.in.packets - s1[i].in.packets }))));
    T.ok('audio: the received stream is not silence (inbound totalAudioEnergy grows — the fake mic beeps)', s2.every((s, i) => s.in.energy > s1[i].in.energy), JSON.stringify(s2.map((s) => s.in)));
    T.info('rtc stats A: ' + JSON.stringify(s2[0]) + ' B: ' + JSON.stringify(s2[1]));
    const tm1 = await pages.A.evaluate(() => document.querySelector('[role=timer]')?.textContent); await sleep(2100); const tm2 = await pages.A.evaluate(() => document.querySelector('[role=timer]')?.textContent);
    T.ok('call screen: timer runs', tm1 !== tm2 && /^\d\d:\d\d$/.test(tm2), `${tm1} -> ${tm2}`);
    const tA = await textOf(pages.A);
    T.ok('call screen: shows Live, the other username, language, level', /Live/.test(tA) && tA.includes(B.username) && /English/.test(tA), tA.slice(0, 120));
    T.ok('call screen: no bottom nav during a call', !(await pages.A.evaluate(() => !!document.querySelector('#stage main:not([aria-hidden]) nav'))));
    await shot(pages.A, 'call-06-live-412'); await shot(pages.B, 'call-06-live-360'); await snap('A'); await snap('B');
    const au = [await audit(pages.A), await audit(pages.B)]; T.info('live audit 412: ' + JSON.stringify(au[0])); T.info('live audit 360: ' + JSON.stringify(au[1]));
    T.ok('call screen 360x740: all six controls are on screen', (await buttons(pages.B)).filter((x) => /^(Mute|Speaker|Next person|Report|Block|End call)$/.test(x)).length === 6 && au[1].offscreen.length === 0, JSON.stringify(au[1].offscreen));
    // conversation starters
    const chip = await pages.A.evaluate(() => { const b = document.querySelector('#stage main:not([aria-hidden]) section[aria-label="Conversation starters"] button'); b?.click(); return b?.innerText || null; }); await sleep(600);
    T.ok('call screen: a conversation-starter chip opens an idea card', !!chip && /You could say|An idea/.test(await textOf(pages.A)), chip);
    await shot(pages.A, 'call-07-starter-412');

    // mute
    await tap(pages.A, /^Mute$/); await sleep(1200);
    const q1 = [await stats(pages.A), await stats(pages.B)]; await sleep(2500); const q2 = [await stats(pages.A), await stats(pages.B)];
    const dEnergy = q2[1].in.energy - q1[1].in.energy; const dSrc = (q2[0].src?.energy ?? 0) - (q1[0].src?.energy ?? 0);
    T.ok('mute: the other side receives silence (B inbound audio energy stops growing)', dEnergy < 1e-6, `dEnergy=${dEnergy} level=${q2[1].in.level}`);
    T.ok('mute: A media-source level is 0 while muted', (q2[0].src?.level ?? 0) === 0 && dSrc < 1e-6, JSON.stringify(q2[0].src));
    T.info(`mute: A outbound packets in 2.5 s while muted: ${q2[0].out.packets - q1[0].out.packets} (bytes ${q2[0].out.bytes - q1[0].out.bytes}) — Chrome keeps sending silence frames`);
    T.ok('mute: UI says "You are muted" and the button reads Unmute', /You are muted/.test(await textOf(pages.A)) && (await buttons(pages.A)).includes('Unmute'));
    T.ok('mute: B still sends, A still receives B', q2[0].in.energy > q1[0].in.energy);
    await shot(pages.A, 'call-08-muted-412');
    await tap(pages.A, /^Unmute$/); await sleep(1200);
    const r1 = await stats(pages.B); await sleep(2000); const r2 = await stats(pages.B);
    T.ok('unmute: audio flows to B again', r2.in.energy > r1.in.energy, r2.in.energy - r1.in.energy);
    await tap(pages.B, /^Speaker$/); await sleep(300); const vol = await pages.B.evaluate(() => (window.__lastAudioVol ?? null));
    T.ok('speaker toggle: label switches to "Low"', (await buttons(pages.B)).includes('Low'), vol); await tap(pages.B, /^Low$/);

    // stay past 60 s so the call earns XP (3 XP per minute for calls of 60 s or more)
    const secs = async () => { const t = await pages.A.evaluate(() => document.querySelector('[role=timer]')?.textContent || '00:00'); return Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); };
    while ((await secs()) < 64) await sleep(1000);
    await tap(pages.A, /^End call$/);
    const endedBoth = await until(async () => /Call ended/.test(await textOf(pages.A)) && /Call ended/.test(await textOf(pages.B)), 6000);
    const eA = await textOf(pages.A); const eB = await textOf(pages.B);
    T.ok('end call: both sides show the summary', !!endedBoth, `${eA.slice(0, 60)} | ${eB.slice(0, 60)}`);
    T.ok('end call: reasons are right ("You ended the call" / "They left the call")', /You ended the call/.test(eA) && /They left the call/.test(eB), `${eA.slice(0, 90)} | ${eB.slice(0, 90)}`);
    T.ok('end call: summary shows a call length of 01:0x on both', /01:0\d/.test(eA) && /01:0\d/.test(eB), `${eA.match(/\d\d:\d\d/)} ${eB.match(/\d\d:\d\d/)}`);
    T.ok('end call: microphone is released on both sides', [...(await mics(pages.A)), ...(await mics(pages.B))].every((x) => x === 'ended'), JSON.stringify([await mics(pages.A), await mics(pages.B)]));
    await shot(pages.A, 'call-09-ended-412'); await shot(pages.B, 'call-09-ended-360'); await snap('A'); await snap('B');
    T.info('ended audit 360: ' + JSON.stringify(await audit(pages.B)));
    await sleep(800);
    const after = { A: await progress(A), B: await progress(B) };
    for (const k of ['A', 'B']) {
      const dx = after[k].xp - before[k].xp; const dc = after[k].stats.calls - before[k].stats.calls; const ds = after[k].stats.callSeconds - before[k].stats.callSeconds;
      const capped = before[k].todayXp >= 600;
      T.ok(`call XP (${k}): 64-70 s call -> +3 XP, +1 call, +~65 s (server /api/progress)`, (dx === 3 || capped) && dc === 1 && ds >= 60 && ds <= 75, { dx, dc, ds });
    }
    // rating
    await tap(pages.A, /^4 stars$/); const rated = await until(async () => /Thanks for the rating/.test(await textOf(pages.A)), 4000);
    T.ok('summary: rating a call saves ("Thanks for the rating.")', !!rated);
    // report from the ended screen (B reports A)
    await tap(pages.B, /^Report$/); await sleep(600); await shot(pages.B, 'call-10-report-sheet-360');
    T.info('report sheet audit 360: ' + JSON.stringify(await audit(pages.B)));
    const reasons = (await buttons(pages.B)).filter((x) => !/stars?$|Done|Next match|Report|Block|Cancel/.test(x)); T.info('report reasons shown: ' + reasons.join(' | '));
    await tap(pages.B, /spam/i);
    const thanked = await until(async () => /We blocked this person for you/.test(await textOf(pages.B)), 4000);
    T.ok('report from the ended screen: confirmation shown', !!thanked, (await textOf(pages.B)).slice(0, 160));
    const bl = (await http(B.token, 'GET', '/api/blocks')).json.blocked;
    T.ok('report: the server blocked the reported person for the reporter', bl.some((x) => x.uid === A.uid), bl);
    await shot(pages.B, 'call-11-reported-360');

    // Next match on both: they must not be matched again (B blocked A). 36 s > the 30 s "recent partner" relaxation.
    await tap(pages.A, /^Next match$/); await sleep(300); await tap(pages.B, /^Next match$/);
    await sleep(2500);
    T.ok('next match: both are back in /community searching', pathOf(pages.A) === '/community' && pathOf(pages.B) === '/community' && /Looking for a partner/.test(await textOf(pages.A)) && /Looking for a partner/.test(await textOf(pages.B)), `${(await textOf(pages.A)).slice(0, 50)} | ${(await textOf(pages.B)).slice(0, 50)}`);
    await sleep(21000);
    T.ok('search: after 20 s the "Few learners online" hint appears', /Few learners online/.test(await textOf(pages.B)), (await textOf(pages.B)).slice(0, 160));
    await shot(pages.A, 'call-12-search-20s-412');
    await sleep(13000);
    T.ok('blocked pair is NOT matched again (36 s in the same queue, past the 30 s recent-partner relaxation)', /Looking for a partner/.test(await textOf(pages.A)) && /Looking for a partner/.test(await textOf(pages.B)), `${(await textOf(pages.A)).slice(0, 60)} | ${(await textOf(pages.B)).slice(0, 60)}`);
    await tap(pages.A, /^Cancel$/); await tap(pages.B, /^Cancel$/); await sleep(900);
    T.ok('cancel mid-search: back to the setup screen', /Start matching/.test((await buttons(pages.A)).join()) && /Start matching/.test((await buttons(pages.B)).join()));
    T.ok('cancel mid-search: microphone is released', [...(await mics(pages.A)), ...(await mics(pages.B))].every((x) => x === 'ended'), JSON.stringify([await mics(pages.A), await mics(pages.B)]));
    T.ok('cancel mid-search: server queue is empty', (await queue()).queue === 0, JSON.stringify(await queue()));
  }
  await http(B.token, 'POST', '/api/blocks/remove', { uid: A.uid });

  // ---------------------------------------------------------------- S3: A + C, block from inside the call
  c = await call('A', 'C', { label: 'call 2' });
  if (c) { lat.match.push(c.matchMs); T.info(`latency: both searching -> matched ${c.matchMs} ms`); c = await acceptBoth(c); }
  if (c) {
    lat.connect.push(...c.connectMs); lat.startToConnect.push(...c.startToConnect);
    T.info(`latency: last accept -> audio connected ${c.connectMs.join(' / ')} ms`);
    await sleep(2500);
    await tap(pages.C, /^Block$/); await sleep(600); await shot(pages.C, 'call-13-block-sheet-412'); await snap('C');
    T.info('block sheet buttons: ' + (await buttons(pages.C)).filter((x) => /block|cancel|keep/i.test(x)).join(' | '));
    await pages.C.evaluate(() => [...document.querySelectorAll('#stage [role=dialog] button')].find((x) => x.innerText.trim() === 'Block')?.click()); await sleep(300);
    const done = await until(async () => /Call ended/.test(await textOf(pages.C)) && /Call ended/.test(await textOf(pages.A)), 6000);
    const tC = await textOf(pages.C); const tA = await textOf(pages.A);
    T.ok('block from the call: the call ends for both sides', !!done, `${tC.slice(0, 80)} | ${tA.slice(0, 80)}`);
    T.ok('block from the call: blocker sees "Blocked. You will not be matched with them again."', /You will not be matched with them again/.test(tC), tC.slice(0, 200));
    T.ok('block from the call: the other side only sees "They left the call" (no hint that they were blocked)', /They left the call/.test(tA) && !/block/i.test(tA.replace(/Report Block/, '')), tA.slice(0, 200));
    T.ok('block: server block list of C has A', (await http(C.token, 'GET', '/api/blocks')).json.blocked.some((x) => x.uid === A.uid));
    await shot(pages.C, 'call-14-blocked-summary-412');
    // Done -> lobby
    await tap(pages.C, /^Done$/); await tap(pages.A, /^Done$/); await sleep(1200);
    T.ok('summary: Done returns to the lobby setup', pathOf(pages.C) === '/community' && /Start matching/.test((await buttons(pages.C)).join()), pathOf(pages.C));
  }

  // ---------------------------------------------------------------- S4: B + C challenge mode, report from inside the call
  for (const k of ['B', 'C']) { await pages[k].goto(pages[k].url().split('/community')[0] + '/community?mode=challenge', { waitUntil: 'networkidle2' }); await sleep(900); }
  await shot(pages.B, 'call-15-challenge-lobby-360');
  c = await call('B', 'C', { label: 'call 3 (challenge)' });
  if (c) { lat.match.push(c.matchMs); c = await acceptBoth(c); }
  if (c) {
    lat.connect.push(...c.connectMs); lat.startToConnect.push(...c.startToConnect);
    await sleep(1500);
    const topicB = await pages.B.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) p')].map((x) => x.innerText).find((x) => /\?$|\.$/.test(x) && x.length > 25) || '');
    const tB = await textOf(pages.B); const tC = await textOf(pages.C);
    const topic = (tB.match(/Your shared topic (.+?)(?= Stuck\?)/) || [])[1] || '';
    T.ok('challenge mode: both sides see the same shared topic', !!topic && tC.includes(topic), `topic="${topic}" ${topicB.slice(0, 40)}`);
    await shot(pages.B, 'call-16-challenge-live-360'); await snap('B'); await snap('C');
    T.info('challenge live audit 360: ' + JSON.stringify(await audit(pages.B)));
    await tap(pages.B, /^Report$/); await sleep(600); await tap(pages.B, /harass/i);
    const done = await until(async () => /Call ended/.test(await textOf(pages.B)) && /Call ended/.test(await textOf(pages.C)), 6000);
    // the server now ends the call itself while it handles the report, so the summary can be on screen a moment before the report's own answer
    const thanked2 = await until(async () => /We blocked this person for you/.test(await textOf(pages.B)), 4000);
    T.ok('report from the call: the call ends for both and the reporter is thanked', !!done && !!thanked2, (await textOf(pages.B)).slice(0, 200));
    T.ok('report from the call: reported side sees a neutral reason', /They left the call/.test(await textOf(pages.C)), (await textOf(pages.C)).slice(0, 120));
    T.ok('report: server blocked C for B', (await http(B.token, 'GET', '/api/blocks')).json.blocked.some((x) => x.uid === C.uid));
    const repFile = process.env.QA_DATA_DIR ? `${process.env.QA_DATA_DIR}/reports.jsonl` : 'data/reports.jsonl';   // a private API instance writes to its own DATA_DIR
    const rep = fs.existsSync(repFile) ? fs.readFileSync(repFile, 'utf8').trim().split('\n').slice(-2).map((l) => JSON.parse(l)) : [];
    T.ok('report: written to DATA_DIR/reports.jsonl with reason and callId', rep.some((r) => r.reason === 'harassment' && r.reported.uid === C.uid && r.reporter.uid === B.uid && !!r.callId), rep.map((r) => r.reason));
    await tap(pages.B, /^Done$/); await tap(pages.C, /^Done$/); await sleep(1000);
  }
  await http(B.token, 'POST', '/api/blocks/remove', { uid: C.uid });
  await http(C.token, 'POST', '/api/blocks/remove', { uid: A.uid });

  // ---------------------------------------------------------------- S5: accept timeout / skip, then tab closed mid-call
  // B and C just talked: the server holds them apart for 30 s of waiting, so this match takes ~30 s.
  for (const k of ['B', 'C']) { await pages[k].goto(pages[k].url().split('/community')[0] + '/community', { waitUntil: 'networkidle2' }); await sleep(800); }
  c = await call('B', 'C', { label: 'call 4 (recent partners, after the 30 s wait)', waitMatch: 50000 });
  if (c) {
    T.info(`recent-partner hold: B and C were matched again after ${c.matchMs} ms of both waiting (contract: relaxed after 30 s)`);
    T.ok('recent partners are held apart for about 30 s, then matched', c.matchMs > 27000 && c.matchMs < 36000, c.matchMs);
    // B accepts, C lets the 15 s run out
    await tap(pages.B, /^Accept$/);
    await sleep(16500);
    const tB = await textOf(pages.B); const tC = await textOf(pages.C);
    T.ok('accept timeout: the side that accepted is told and keeps searching', /That match did not go ahead/.test(tB) && /Looking for a partner/.test(tB), tB.slice(0, 160));
    T.ok('accept timeout: the side that did not answer is told why it is back on the setup screen', /did not answer|timed out|ran out|missed/i.test(tC), `C sees only: "${tC.slice(0, 140)}"`);
    await shot(pages.C, 'call-17-accept-timeout-nonanswerer-412'); await shot(pages.B, 'call-17-accept-timeout-acceptor-360');
    T.ok('accept timeout: microphone of the non-answering side is released', (await mics(pages.C)).every((x) => x === 'ended'), await mics(pages.C));
    await tap(pages.B, /^Cancel$/); await sleep(600);
  }
  // A + C (never blocked now; they talked ~3 min ago -> 30 s hold again)
  c = await call('A', 'C', { label: 'call 5', waitMatch: 50000 });
  if (c) {
    // Skip first: A skips, both go back to searching and are not re-proposed to each other in this search
    await tap(pages.A, /^Skip$/); await sleep(2500);
    const tA = await textOf(pages.A); const tC = await textOf(pages.C);
    T.ok('skip: both go back to searching; the skipped side is told the match did not go ahead', /Looking for a partner/.test(tA) && /Looking for a partner/.test(tC) && /That match did not go ahead/.test(tC), `${tA.slice(0, 70)} | ${tC.slice(0, 110)}`);
    await sleep(4000);
    T.ok('skip: the same pair is not proposed again in this search', /Looking for a partner/.test(await textOf(pages.A)));
    await tap(pages.A, /^Cancel$/); await tap(pages.C, /^Cancel$/); await sleep(800);
  }
  c = await call('A', 'B', { label: 'call 6', waitMatch: 50000 });
  if (c) { lat.match.push(c.matchMs); c = await acceptBoth(c); }
  if (c) {
    await sleep(3000);
    const t0 = Date.now();
    await pages.A.close({ runBeforeUnload: false });               // the tab is closed mid-call
    const dropped = await until(async () => /Call ended/.test(await textOf(pages.B)), 15000, 50);
    const ms = Date.now() - t0; lat.drop.push(ms);
    const tB = await textOf(pages.B);
    T.ok('tab closed mid-call: the other side gets the summary with a sensible message', !!dropped && /The connection dropped/.test(tB), tB.slice(0, 120));
    T.info(`latency: tab closed -> other side sees "Call ended": ${ms} ms`);
    T.ok('tab closed mid-call: the remaining side releases the microphone', (await mics(pages.B)).every((x) => x === 'ended'));
    await shot(pages.B, 'call-18-peer-dropped-360');
    T.ok('tab closed mid-call: server has no call or queue entry left', JSON.stringify(await queue()) === '{"queue":0,"calls":0}', JSON.stringify(await queue()));
    await tap(pages.B, /^Done$/); await sleep(600);
    delete pages.A;
  }
  // leaving the lobby through the bottom nav while searching frees mic + queue
  await tap(pages.C, /^Start matching$/); await sleep(1500);
  await tap(pages.C, /^Home$/); await sleep(1500);
  T.ok('leaving the lobby by the bottom nav while searching: mic released and queue left', (await mics(pages.C)).every((x) => x === 'ended') && (await queue()).queue === 0, JSON.stringify([await mics(pages.C), await queue()]));

  // ---------------------------------------------------------------- anonymity: mobile numbers and real names
  for (const k of ['B', 'C']) await snap(k);
  for (const k of Object.keys(snaps)) {
    const p = pages[k]; const me = users[k]; if (!snaps[k].length) continue;
    const others = Object.values(users).filter((u) => u !== me);
    const needles = others.flatMap((u) => [u.mobile, u.name, ...u.name.split(' ')]).map((x) => x.toLowerCase());
    const qa = p ? p.qa : null;
    const hay = { dom: snaps[k].join('\n').toLowerCase(), ws: qa ? qa.frames.map((f) => f.data).join('\n').toLowerCase() : '', http: qa ? qa.bodies.map((b) => b.body).join('\n').toLowerCase() : '' };
    const hits = []; for (const [where, text] of Object.entries(hay)) for (const n of needles) if (text.includes(n)) hits.push(`${where}:${n}`);
    T.ok(`anonymity (${k}): 0 hits for other users' mobile / real name in ${snaps[k].length} DOM+localStorage snapshots, ${qa ? qa.frames.length : 'n/a'} WebSocket frames, ${qa ? qa.bodies.length : 'n/a'} HTTP bodies`, hits.length === 0, hits.slice(0, 10));
    if (qa) T.ok(`anonymity (${k}): the scan really covered signaling (matched + signal frames present)`, /"t":"matched"/.test(hay.ws) && /"t":"signal"/.test(hay.ws));
  }
  // what a peer object looks like on the wire
  const sample = pages.B.qa.frames.map((f) => f.data).find((d) => d.includes('"t":"matched"'));
  T.info('matched frame as received: ' + sample);
  T.ok('matched frame carries only uid, username, avatar, lang, level', Object.keys(JSON.parse(sample).peer).sort().join() === 'avatar,lang,level,uid,username');
  T.ok('token is not in the WebSocket URL', !(await pages.B.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).join(' '))).includes(B.token.slice(0, 20)));

  for (const k of Object.keys(pages)) { const q = pages[k].qa; T.info(`${k}: console errors ${q.errors.length}, warnings ${q.warnings.length}, failed/4xx requests ${q.bad.length}`); [...q.errors, ...q.bad].slice(0, 8).forEach((e) => T.info('   ' + e)); q.warnings.slice(0, 4).forEach((e) => T.info('   ' + e)); }
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 600)); }

const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
console.log('\nLATENCY ' + JSON.stringify({ matchMs: lat.match, acceptToConnectedMs: lat.connect, startFrameToConnectedMs: lat.startToConnect, tabCloseToEndedMs: lat.drop, medianAcceptToConnected: med(lat.connect) }));
const res = T.done();
fs.writeFileSync('qa/shots-v4/call-result.json', JSON.stringify({ at: new Date().toISOString(), lat, rows: res.rows }, null, 1));
await browser.close();
// tidy: nobody stays blocked
for (const u of [A, B, C]) for (const o of [A, B, C]) if (o !== u) await http(u.token, 'POST', '/api/blocks/remove', { uid: o.uid });
process.exit(res.fail ? 1 : 0);
