// Bolo v5 QA (calls) — call edge cases in real browsers (fake microphone), on the shared dev stack.
//   node qa/v5-cg-calls.mjs --group=1 [scenario ...]     accounts A (man), B (woman), C (man); searches in Spanish
//   node qa/v5-cg-calls.mjs --group=2 [scenario ...]     accounts E (woman), H (other), G (n/a), F (n/a); searches in Hindi
// The two groups use different languages so they never match each other (or anyone else using the stack in English).
process.env.QA_SET = 'cg';
import fs from 'node:fs';
const { API, WEB, Tally, account, audit, buttons, http, launch, openUser, pathOf, shot, sleep, tap, textOf, until } = await import('./v4-lib.mjs');

const group = (process.argv.find((a) => a.startsWith('--group=')) || '--group=1').slice(8);
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const KEYS = group === '1' ? ['A', 'B', 'C'] : ['E', 'H', 'G', 'F'];
const LANG = group === '1' ? 'Spanish' : 'Hindi';
const T = Tally(`v5-cg-calls group ${group}`);
const browser = await launch();
const users = {}; for (const k of KEYS) users[k] = await account(k);
for (const u of Object.values(users)) { for (const o of Object.values(users)) if (o !== u) await http(u.token, 'POST', '/api/blocks/remove', { uid: o.uid }); await http(u.token, 'POST', '/api/me', { privacy: { allowCalls: true, showLevel: true } }); }
T.info('accounts: ' + KEYS.map((k) => `${k}=${users[k].username}(${users[k].me.gender})`).join(' '));
const pages = {}; const callIds = {}; const snaps = {};
const health = async () => (await http(null, 'GET', '/api/health')).json.community;
const prog = async (k) => (await http(users[k].token, 'GET', '/api/progress')).json;
const mics = (p) => p.evaluate(() => window.__micState());
const stats = (p) => p.evaluate(() => window.__stats());
const snap = async (k) => { try { (snaps[k] ||= []).push(await pages[k].evaluate(() => document.documentElement.outerHTML + '\n' + JSON.stringify(localStorage) + '\n' + JSON.stringify(sessionStorage))); } catch { /* closed */ } };
const lastFrame = (p, t) => { const f = [...p.qa.frames].reverse().find((x) => x.data.includes(`"t":"${t}"`)); try { return f ? JSON.parse(f.data) : null; } catch { return null; } };
const short = async (p, n = 150) => (await textOf(p)).slice(0, n);

async function open(k, { w = 412, h = 880, to = '/community' } = {}) {
  if (pages[k]) { try { await pages[k].qa.ctx.close(); } catch { /* gone */ } }
  pages[k] = await openUser(browser, users[k], { width: w, height: h, to });
  // simulated downlink latency for the signaling socket: window.__lag ms (0 = off)
  await pages[k].evaluateOnNewDocument(() => {
    const W = window.WebSocket;
    const Wrapped = function (u, pr) {
      const ws = pr ? new W(u, pr) : new W(u); if (!String(u).includes('/api/ws')) return ws;
      let h = null; window.__sock = ws;
      Object.defineProperty(ws, 'onmessage', { configurable: true, get: () => h, set: (fn) => { h = fn; } });
      ws.addEventListener('message', (e) => { const lag = window.__lag || 0; if (lag) setTimeout(() => h && h(e), lag); else if (h) h(e); });
      return ws;
    };
    Wrapped.prototype = W.prototype; Object.assign(Wrapped, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }); window.WebSocket = Wrapped;
  });
  await pages[k].reload({ waitUntil: 'networkidle2' }); await sleep(900);
  return pages[k];
}
/** Bring a page back to the lobby setup screen, whatever it shows. */
async function toSetup(k) {
  const p = pages[k]; if (!p || p.isClosed()) return open(k);
  await p.setOfflineMode(false).catch(() => {});
  for (let i = 0; i < 4; i++) {
    const b = (await buttons(p)).join('|');
    if (/Start matching/.test(b) && pathOf(p) === '/community') return p;
    if (/\bDone\b/.test(b)) await tap(p, /^Done$/); else if (/Cancel/.test(b)) await tap(p, /^Cancel$/); else if (/\bBack\b/.test(b) && pathOf(p) === '/community') await tap(p, /^Back$/); else await p.goto(WEB + '/community', { waitUntil: 'networkidle2' });
    await sleep(900);
  }
  return p;
}
async function search(k, pref = 'Anyone') {
  const p = await toSetup(k);
  await p.evaluate(() => { window.__marks = {}; });
  await tap(p, new RegExp(`^${LANG}$`)); await tap(p, new RegExp(`^${pref}$`)); await sleep(150);
  return tap(p, /^Start matching$/);
}
const sees = async (k, other) => { const t = await textOf(pages[k]); return t.includes('Partner found') && t.includes(users[other].username); };
async function matched(k1, k2, ms = 55000) { return until(async () => (await sees(k1, k2)) && (await sees(k2, k1)), ms, 150); }
async function goLive(k1, k2, label) {
  await search(k1); await sleep(300); await search(k2);
  if (!T.ok(`${label}: ${k1} and ${k2} are matched`, !!(await matched(k1, k2)), `${k1}: ${await short(pages[k1], 70)} | ${k2}: ${await short(pages[k2], 70)}`)) return false;
  await tap(pages[k1], /^Accept$/); await sleep(200); await tap(pages[k2], /^Accept$/);
  const ok = await until(async () => { const a = await stats(pages[k1]); const b = await stats(pages[k2]); return a?.conn === 'connected' && b?.conn === 'connected' && pathOf(pages[k1]) === '/community/call' && pathOf(pages[k2]) === '/community/call'; }, 25000);
  T.ok(`${label}: call is live on both sides`, !!ok, `${await short(pages[k1], 60)} | ${await short(pages[k2], 60)}`);
  callIds[label] = lastFrame(pages[k1], 'start')?.callId;
  return !!ok;
}
const clickAt = (p, label, at) => p.evaluate((l, when) => { const b = [...document.querySelectorAll('#stage button')].find((x) => !x.closest('main[aria-hidden=true]') && (x.getAttribute('aria-label') || x.innerText).trim().replace(/\s+/g, ' ') === l); if (!b) return false; setTimeout(() => b.click(), Math.max(0, when - Date.now())); return true; }, label, at);
const lag = (p, ms) => p.evaluate((n) => { window.__lag = n; }, ms);
const secs = async (p) => { const t = await p.evaluate(() => document.querySelector('[role=timer]')?.textContent || ''); return /^\d\d:\d\d$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : -1; };

const S = {};

// ------------------------------------------------------------------ microphone refused / no microphone (simulated in the page)
S.mic = async (k1) => {
  const p = await open(k1, { w: 360, h: 740 });
  for (const [name, label] of [['NotAllowedError', 'permission denied'], ['NotFoundError', 'no microphone on the device']]) {
    await toSetup(k1);
    await p.evaluate((n) => { window.__gum ||= navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('qa', n)); }, name);
    await search(k1); await sleep(1500);
    const t = await textOf(p); const b = await buttons(p);
    T.ok(`mic (${label}): a clear error screen with a way out, nothing queued`, /Microphone/.test(t) && b.some((x) => /Try again/.test(x)) && b.some((x) => /^Back$/.test(x)) && (await health()).queue === 0, t.slice(0, 200));
    T.info(`mic (${label}) screen: "${t.slice(0, 260)}"`);
    await shot(p, `calls-mic-${name}-360`); T.info(`mic error audit 360: ${JSON.stringify(await audit(p))}`);
    if (name === 'NotFoundError') T.ok('mic (no microphone): the message does not claim the microphone is "blocked" / ask to allow a permission that cannot help', !/blocked|allow Microphone/i.test(t), t.slice(0, 200));
    await p.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__gum; });
    await tap(p, /^Try again$/); await sleep(1800);
    T.ok(`mic (${label}): "Try again" after the microphone works starts the search`, /Looking for a partner/.test(await textOf(p)), await short(p));
    await tap(p, /^Cancel$/); await sleep(700);
  }
};

// ------------------------------------------------------------------ both press End at the same moment
S.simEnd = async (k1, k2) => {
  if (!(await goLive(k1, k2, 'simEnd'))) return; await sleep(2500);
  const before = { [k1]: await prog(k1), [k2]: await prog(k2) };
  await lag(pages[k1], 120); await lag(pages[k2], 120);
  const at = Date.now() + 900; await Promise.all([clickAt(pages[k1], 'End call', at), clickAt(pages[k2], 'End call', at)]);
  await sleep(2600);
  const t1 = await textOf(pages[k1]); const t2 = await textOf(pages[k2]);
  await shot(pages[k1], `calls-simEnd-${k1}-412`); await shot(pages[k2], `calls-simEnd-${k2}-360`);
  T.ok('both press End at the same moment (120 ms simulated latency): both see the call summary', /Call ended/.test(t1) && /Call ended/.test(t2), `${k1}: "${t1.slice(0, 130)}" | ${k2}: "${t2.slice(0, 130)}"`);
  T.info(`simEnd frames ${k1}: ${pages[k1].qa.frames.slice(-4).map((f) => f.dir + f.data.slice(0, 60)).join(' ; ')}`);
  T.info(`simEnd frames ${k2}: ${pages[k2].qa.frames.slice(-4).map((f) => f.dir + f.data.slice(0, 60)).join(' ; ')}`);
  T.ok('both press End: microphones released, server clean', [...(await mics(pages[k1])), ...(await mics(pages[k2]))].every((x) => x === 'ended') && (await health()).calls === 0, JSON.stringify([await mics(pages[k1]), await mics(pages[k2]), await health()]));
  await lag(pages[k1], 0); await lag(pages[k2], 0);
};

// ------------------------------------------------------------------ both press Next at the same moment
S.simNext = async (k1, k2) => {
  if (!(await goLive(k1, k2, 'simNext'))) return; await sleep(2500);
  await lag(pages[k1], 120); await lag(pages[k2], 120);
  const at = Date.now() + 900; await Promise.all([clickAt(pages[k1], 'Next person', at), clickAt(pages[k2], 'Next person', at)]);
  await sleep(3000);
  const t1 = await textOf(pages[k1]); const t2 = await textOf(pages[k2]); const h = await health();
  await shot(pages[k1], `calls-simNext-${k1}`); await shot(pages[k2], `calls-simNext-${k2}`);
  T.ok('both press Next at the same moment (120 ms simulated latency): both are searching again, and the server has both in the queue', /Looking for a partner/.test(t1) && /Looking for a partner/.test(t2) && h.queue >= 2, `${k1}: "${t1.slice(0, 120)}" | ${k2}: "${t2.slice(0, 120)}" | server ${JSON.stringify(h)}`);
  T.info(`simNext frames ${k1}: ${pages[k1].qa.frames.slice(-5).map((f) => f.dir + f.data.slice(0, 50)).join(' ; ')}`);
  T.info(`simNext frames ${k2}: ${pages[k2].qa.frames.slice(-5).map((f) => f.dir + f.data.slice(0, 50)).join(' ; ')}`);
  await lag(pages[k1], 0); await lag(pages[k2], 0);
  await sleep(6000);
  T.ok('both press Next: screen and server still agree 6 s later', /Looking for a partner/.test(await textOf(pages[k1])) === /Looking for a partner/.test(await textOf(pages[k2])), `${await short(pages[k1], 80)} | ${await short(pages[k2], 80)} | ${JSON.stringify(await health())}`);
  await toSetup(k1); await toSetup(k2);
};

// ------------------------------------------------------------------ long call: timer accuracy, mute as seen by the muted side, privacy scan, reload mid-call, XP
S.reload = async (k1, k2) => {
  const before = { [k1]: await prog(k1), [k2]: await prog(k2) };
  if (!(await goLive(k1, k2, 'reload'))) return;
  const p1 = pages[k1]; const p2 = pages[k2];
  const t0 = await p1.evaluate(() => window.__marks.pc_connected);
  await snap(k1); await snap(k2);
  // mute on k2: what the muted side itself sees
  await tap(p2, /^Mute$/); await sleep(1200);
  const tm = await textOf(p2); const bm = await buttons(p2);
  const pressed = await p2.evaluate(() => { const b = [...document.querySelectorAll('#stage button')].find((x) => (x.getAttribute('aria-label') || x.innerText).trim() === 'Unmute'); return b ? { pressed: b.getAttribute('aria-pressed'), cls: b.className.slice(0, 120) } : null; });
  const q1 = await stats(p1); await sleep(2000); const q2 = await stats(p1);
  T.ok('mute: the muted side sees "You are muted", the button reads Unmute, and the partner really gets silence', /You are muted/.test(tm) && bm.includes('Unmute') && q2.in.energy - q1.in.energy < 1e-6, JSON.stringify({ pressed, dEnergy: q2.in.energy - q1.in.energy }));
  T.ok('mute: nothing on the partner side says the other person is muted (no false "muted" label for the listener)', !/muted/i.test(await textOf(p1)), await short(p1, 200));
  await shot(p2, `calls-muted-${p2.viewport().width}`); T.info(`live+muted audit ${p2.viewport().width}: ${JSON.stringify(await audit(p2))}`);
  await tap(p2, /^Unmute$/);
  // timer accuracy at ~30 s and ~62 s
  for (const mark of [30, 62]) {
    while ((await secs(p1)) < mark) await sleep(250);
    const shown1 = await secs(p1); const real = (Date.now() - t0) / 1000; const shown2 = await secs(p2);
    T.ok(`timer accuracy at ${mark} s: shown ${shown1} s (${k1}) / ${shown2} s (${k2}), real ${real.toFixed(1)} s since audio connected`, Math.abs(shown1 - real) <= 1.6 && Math.abs(shown2 - shown1) <= 2, { shown1, shown2, real });
  }
  await snap(k1); await snap(k2);
  // k1 reloads the page mid-call
  await p1.reload({ waitUntil: 'networkidle2' }); await sleep(2500);
  const tA = await textOf(p1); const tB = await textOf(p2);
  await shot(p1, `calls-reload-reloader-${p1.viewport().width}`); await shot(p2, `calls-reload-peer-${p2.viewport().width}`);
  T.ok('reload mid-call: the other side gets the summary "The connection dropped" and its microphone is released', /Call ended/.test(tB) && /connection dropped/.test(tB) && (await mics(p2)).every((x) => x === 'ended'), tB.slice(0, 120));
  T.ok('reload mid-call: the reloading side is told what happened to its call (summary or a note), not just the empty lobby', /Call ended|call ended|dropped|interrupted|was cut/i.test(tA), `after reload it shows: "${tA.slice(0, 160)}" on ${pathOf(p1)}`);
  T.ok('reload mid-call: server has no call left', (await health()).calls === 0, JSON.stringify(await health()));
  await sleep(1500);
  const after = { [k1]: await prog(k1), [k2]: await prog(k2) };
  const d = (k) => ({ xp: after[k].xp - before[k].xp, calls: after[k].stats.calls - before[k].stats.calls, sec: after[k].stats.callSeconds - before[k].stats.callSeconds, cappedBefore: before[k].todayXp >= 600 });
  // a daily limit can stand in the way on a re-run (600 XP, or 5 rewarded calls): then the summary must name it and the call still counts
  const named = (t) => /No XP this time: (up to 5 calls a day earn XP|you have reached today's limit)/.test(t);
  const t2b = await textOf(pages[k2]);
  T.ok(`call XP, side that stayed (${k2}): +3 XP, +1 call for a 62+ s call (or 0 XP with the daily limit named)`, (d(k2).xp === 3 || d(k2).cappedBefore || (d(k2).xp === 0 && named(t2b))) && d(k2).calls === 1, { ...d(k2), limitNamed: named(t2b) });
  T.ok(`call XP, side that reloaded (${k1}): the same real 62+ s call is credited too (+3 XP, +1 call; or 0 XP with the daily limit named)`, (d(k1).xp === 3 || d(k1).cappedBefore || (d(k1).xp === 0 && named(tA))) && d(k1).calls === 1, { ...d(k1), limitNamed: named(tA) });
  // crediting twice by hand must give nothing
  const cid = callIds.reload;
  const again = await http(users[k2].token, 'POST', '/api/progress/event', { id: `qa-${Date.now()}`, kind: 'call', callId: cid });
  T.ok('call XP: a second event for the same call earns nothing', again.json.gained === 0 && again.json.progress.stats.calls === after[k2].stats.calls, { gained: again.json.gained, reason: again.json.reason });
  const third = KEYS.find((k) => k !== k1 && k !== k2);
  const stranger = await http(users[third].token, 'POST', '/api/progress/event', { id: `qa-${Date.now()}`, kind: 'call', callId: cid });
  T.ok('call XP: someone who was not in the call gets NO_CALL', stranger.json.gained === 0 && stranger.json.reason === 'NO_CALL', stranger.json.reason);
  T.info(`after a late credit by hand for ${k1}: ${JSON.stringify((await http(users[k1].token, 'POST', '/api/progress/event', { id: `c-${cid}`, kind: 'call', callId: cid })).json).slice(0, 90)}`);
};

// ------------------------------------------------------------------ a match that is never accepted earns nothing; hidden level
S.noCall = async (k1, k2) => {
  await http(users[k2].token, 'POST', '/api/me', { privacy: { showLevel: false } });
  const before = await prog(k1);
  await search(k1); await sleep(300); await search(k2);
  if (!T.ok('noCall: matched', !!(await matched(k1, k2)))) return;
  const m = lastFrame(pages[k1], 'matched'); const t = await textOf(pages[k1]);
  T.ok('privacy "show my level" off: the partner gets no level (frame and screen)', m.peer.level === '' && !/Level [ABC][12]/.test(t), JSON.stringify(m.peer) + ' ' + t.slice(0, 100));
  T.ok('matched frame carries only uid, username, avatar, lang, level', Object.keys(m.peer).sort().join() === 'avatar,lang,level,uid,username', Object.keys(m.peer).join());
  await snap(k1); await snap(k2);
  await tap(pages[k1], /^Skip$/); await sleep(800);
  const r = await http(users[k1].token, 'POST', '/api/progress/event', { id: `qa-${Date.now()}`, kind: 'call', callId: m.callId });
  const after = await prog(k1);
  T.ok('call XP: a match that never started earns nothing (NO_CALL), stats unchanged', r.json.reason === 'NO_CALL' && after.xp === before.xp && after.stats.calls === before.stats.calls, r.json.reason);
  await http(users[k2].token, 'POST', '/api/me', { privacy: { showLevel: true } });
  await toSetup(k1); await toSetup(k2);
};

// ------------------------------------------------------------------ gender preference with three accounts
S.genderSame = async (kMan, kWoman, kMan2) => {
  await search(kMan, 'Same gender'); await sleep(300); await search(kWoman);
  await sleep(15000);
  T.ok('same gender: man + "Same gender" is not matched with a woman (15 s, past the level relaxation)', !/Partner found/.test(await textOf(pages[kMan])) && !/Partner found/.test(await textOf(pages[kWoman])), `${await short(pages[kMan], 60)} | ${await short(pages[kWoman], 60)}`);
  await search(kMan2);
  const got = await until(async () => /Partner found/.test(await textOf(pages[kMan])), 45000, 200);
  const tM = await textOf(pages[kMan]);
  T.ok('same gender: when a second man joins, the man is matched with him and never with the woman', !!got && tM.includes(users[kMan2].username) && !tM.includes(users[kWoman].username), tM.slice(0, 100));
  T.info(`same gender: the woman meanwhile shows "${await short(pages[kWoman], 70)}"`);
  for (const k of [kMan, kWoman, kMan2]) await toSetup(k);
};
S.genderOther = async (kWoman, kOther, kNa) => {
  // nobody here is a man: woman+Opposite must stay unmatched; "other"+Same must stay unmatched; n/a cannot pick Opposite
  const pn = await toSetup(kNa);
  const opp = await pn.evaluate(() => { const b = [...document.querySelectorAll('#stage [role=radio]')].find((x) => /Opposite gender/.test(x.innerText)); return b ? { disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', text: document.querySelector('#stage main:not([aria-hidden])').innerText.match(/Opposite gender needs[^.]*\./)?.[0] } : null; });
  T.ok('gender n/a: "Opposite gender" cannot be chosen and the lobby says why', !!opp && opp.disabled && !!opp.text, JSON.stringify(opp));
  await shot(pn, `calls-pref-na-${pn.viewport().width}`);
  await search(kWoman, 'Opposite gender'); await sleep(300); await search(kOther, 'Same gender'); await sleep(300); await search(kNa);
  await sleep(16000);
  const ts = await Promise.all([kWoman, kOther, kNa].map((k) => textOf(pages[k])));
  T.ok('woman+Opposite, other+Same and n/a+Anyone in one queue for 16 s: nobody is matched against a preference', ts.every((t) => !/Partner found/.test(t)), ts.map((t) => t.slice(0, 50)).join(' | '));
  await shot(pages[kWoman], `calls-search-16s-${pages[kWoman].viewport().width}`);
  // widen: the woman taps "Search Anyone" after 20 s
  await sleep(6000);
  const chip = await tap(pages[kWoman], /^Search Anyone$/);
  const got = await until(async () => /Partner found/.test(await textOf(pages[kWoman])), 45000, 200);
  T.ok('"Search Anyone" chip after 20 s widens the search and a partner is found', !!chip && !!got, `${chip} | ${await short(pages[kWoman], 90)}`);
  for (const k of [kWoman, kOther, kNa]) await toSetup(k);
};

// ------------------------------------------------------------------ browser Back while searching / matched / live
S.back = async (k1, k2) => {
  const p1 = await open(k1, { w: 360, h: 740, to: '/home' }); await toSetup(k2);
  await tap(p1, /^Connect$/); await sleep(1200);
  await search(k1); await sleep(1500);
  await p1.goBack(); await sleep(1500);
  T.ok('Back while searching: leaves the lobby, queue left, microphone released', pathOf(p1) !== '/community' && (await health()).queue === 0 && (await mics(p1)).every((x) => x === 'ended'), `${pathOf(p1)} ${JSON.stringify(await health())} ${JSON.stringify(await mics(p1))}`);
  await p1.goForward(); await sleep(1500);
  T.ok('Back while searching, then Forward: the lobby shows the setup screen (not a stale search)', /Start matching/.test((await buttons(p1)).join('|')), await short(p1, 80));
  // matched
  await search(k1); await sleep(300); await search(k2);
  if (T.ok('back/matched: matched', !!(await matched(k1, k2)))) {
    await shot(p1, 'calls-matched-360');
    await p1.goBack(); await sleep(1800);
    const t2 = await textOf(pages[k2]);
    T.ok('Back while a match is proposed: the other side is told and keeps searching; leaver is out of the queue with the mic released', /That match did not go ahead/.test(t2) && /Looking for a partner/.test(t2) && (await mics(p1)).every((x) => x === 'ended') && (await health()).queue === 1, `${t2.slice(0, 120)} | ${JSON.stringify(await health())}`);
    await p1.goForward(); await sleep(1200);
  }
  await toSetup(k1); await toSetup(k2);
  // live
  await p1.goto(WEB + '/home', { waitUntil: 'networkidle2' }); await sleep(600); await tap(p1, /^Connect$/); await sleep(1000);
  if (await goLive(k1, k2, 'back-live')) {
    await sleep(3000);
    await p1.goBack(); await sleep(3500);
    const t2 = await textOf(pages[k2]);
    T.ok('Back during a live call: the call ends for the other side ("They left the call"), both microphones released, server clean', /Call ended/.test(t2) && /They left the call/.test(t2) && [...(await mics(p1)), ...(await mics(pages[k2]))].every((x) => x === 'ended') && (await health()).calls === 0, `${t2.slice(0, 90)} | ${pathOf(p1)} | ${JSON.stringify([await mics(p1), await health()])}`);
    T.info(`Back during a live call: the leaver is on ${pathOf(p1)} showing "${await short(p1, 90)}"`);
    const pcs = await p1.evaluate(() => window.__pcs.map((x) => x.connectionState));
    T.ok('Back during a live call: the leaver\'s peer connection is closed (no audio keeps running)', pcs.every((x) => x === 'closed'), pcs.join());
    await p1.goForward(); await sleep(1500);
    T.info(`...then Forward: ${pathOf(p1)} "${await short(p1, 90)}"`);
  }
  await toSetup(k1); await toSetup(k2);
};

// ------------------------------------------------------------------ start a search, switch tab inside the app, come back
S.tabs = async (k1) => {
  const p = await open(k1, { w: 412, h: 880 });
  for (const [gap, label] of [[1500, 'after 1.5 s'], [150, 'within 0.15 s']]) {
    await search(k1); await sleep(1500);
    await tap(p, /^Games$/); await sleep(gap); await tap(p, /^Connect$/); await sleep(1800);
    const t = await textOf(p); const h = await health(); const m = await mics(p);
    const searching = /Looking for a partner|Getting ready/.test(t);
    T.ok(`search -> Games tab -> back to Call ${label}: the screen and the server agree (searching <=> queued, setup <=> not queued + mic released)`, searching ? h.queue === 1 && m.includes('live') : h.queue === 0 && m.every((x) => x === 'ended') && /Start matching/.test((await buttons(p)).join('|')), `screen "${t.slice(0, 70)}" server ${JSON.stringify(h)} mic ${JSON.stringify(m)}`);
    if (!searching) T.info(`search -> tab switch ${label}: the search was dropped silently; lobby shows "${t.slice(0, 120)}"`);
    await toSetup(k1); await sleep(500);
  }
};

// ------------------------------------------------------------------ network drop while searching and during a call
S.offline = async (k1, k2) => {
  const p1 = await open(k1, { w: 360, h: 740 }); await toSetup(k2);
  await search(k1); await sleep(1500);
  await p1.setOfflineMode(true);
  const gone = await until(async () => !/Looking for a partner/.test(await textOf(p1)), 60000, 500);
  const t = await textOf(p1); const m = await mics(p1);
  T.info(`offline while searching: screen after the drop "${t.slice(0, 160)}", mic ${JSON.stringify(m)}, server ${JSON.stringify(await health())}`);
  T.ok('network drop while searching: the lobby notices ("Your phone is offline") within 60 s', !!gone && /Your phone is offline/.test(t), t.slice(0, 120));
  T.ok('network drop while searching: the microphone is released on the "Your phone is offline" screen', m.every((x) => x === 'ended'), JSON.stringify(m));
  await shot(p1, 'calls-offline-search-360');
  await p1.setOfflineMode(false); await sleep(800);
  await tap(p1, /^Try again$/); await sleep(2500);
  T.ok('recovery: back online, "Try again" searches again', /Looking for a partner/.test(await textOf(p1)) && (await health()).queue === 1, `${await short(p1, 80)} ${JSON.stringify(await health())}`);
  await toSetup(k1);
  // during a call (65 s, so XP is due)
  const before = { [k1]: await prog(k1), [k2]: await prog(k2) };
  if (!(await goLive(k1, k2, 'offline-live'))) return;
  while ((await secs(pages[k2])) < 62) await sleep(500);
  await p1.setOfflineMode(true); const t0 = Date.now();
  const ended2 = await until(async () => /Call ended/.test(await textOf(pages[k2])), 70000, 250); const ms2 = Date.now() - t0;
  const ended1 = await until(async () => !/Live/.test((await textOf(p1)).slice(0, 40)) || /Call ended/.test(await textOf(p1)), 30000, 250);
  await sleep(1200);
  const t1 = await textOf(p1); const t2 = await textOf(pages[k2]); const m1 = await mics(p1);
  await shot(p1, 'calls-offline-live-dropped-side-360'); await shot(pages[k2], 'calls-offline-live-peer');
  T.info(`network drop mid-call (signaling socket cut; on one PC the media path itself cannot be cut): peer saw the end after ${ms2} ms: "${t2.slice(0, 110)}"; dropped side: "${t1.slice(0, 130)}" mic ${JSON.stringify(m1)}`);
  // which line the peer reads depends on what notices first: its own audio watchdog (8 s: "The connection failed") or the server's `drop` ("The connection dropped")
  T.ok('network drop mid-call: the other side is told the connection went ("dropped" or "failed") and its microphone is released', !!ended2 && /connection (dropped|failed)/.test(t2) && (await mics(pages[k2])).every((x) => x === 'ended'), t2.slice(0, 100));
  T.ok('network drop mid-call: the dropped side shows a call summary saying the connection failed', !!ended1 && /Call ended/.test(t1) && /connection (failed|dropped)/.test(t1), t1.slice(0, 120));
  T.ok('network drop mid-call: the dropped side\'s microphone is released once the call is over (summary screen)', m1.every((x) => x === 'ended'), JSON.stringify(m1));
  await p1.setOfflineMode(false); await sleep(2500);
  const after = { [k1]: await prog(k1), [k2]: await prog(k2) };
  const d = (k) => ({ xp: after[k].xp - before[k].xp, calls: after[k].stats.calls - before[k].stats.calls, cappedBefore: before[k].todayXp >= 597 });
  T.ok(`network drop mid-call: the side that stayed (${k2}) is credited (+1 call)`, d(k2).calls === 1, d(k2));
  T.ok(`network drop mid-call: the side that dropped (${k1}) is credited for the same 62+ s call once it is back online`, d(k1).calls === 1, d(k1));
  await tap(p1, /^Next match$/); await sleep(3000);
  T.ok('recovery after a mid-call drop: "Next match" searches again', /Looking for a partner/.test(await textOf(p1)), await short(p1, 100));
  await toSetup(k1); await toSetup(k2);
};

// ------------------------------------------------------------------ block from inside the call, then both search again
S.block = async (k1, k2) => {
  if (!(await goLive(k1, k2, 'block'))) return; await sleep(2000);
  await tap(pages[k1], /^Block$/); await sleep(600); await shot(pages[k1], `calls-block-sheet-${pages[k1].viewport().width}`);
  T.info(`block sheet audit: ${JSON.stringify(await audit(pages[k1]))}`);
  await pages[k1].evaluate(() => [...document.querySelectorAll('#stage [role=dialog] button')].find((x) => x.innerText.trim() === 'Block')?.click());
  const done = await until(async () => /Call ended/.test(await textOf(pages[k1])) && /Call ended/.test(await textOf(pages[k2])), 6000);
  T.ok('block mid-call: ends for both; the blocked side only sees "They left the call"', !!done && /They left the call/.test(await textOf(pages[k2])) && !/block/i.test((await textOf(pages[k2])).replace(/Report Block/, '')), await short(pages[k2], 160));
  await snap(k1); await snap(k2);
  await tap(pages[k1], /^Next match$/); await sleep(300); await tap(pages[k2], /^Next match$/);
  await sleep(37000);
  const t1 = await textOf(pages[k1]); const t2 = await textOf(pages[k2]);
  T.ok('block mid-call, then both search again: never re-matched (37 s in one queue, past the 30 s recent-partner hold)', /Looking for a partner/.test(t1) && /Looking for a partner/.test(t2) && (await health()).queue >= 2, `${t1.slice(0, 70)} | ${t2.slice(0, 70)} | ${JSON.stringify(await health())}`);
  await toSetup(k1); await toSetup(k2);
  // the blocked side blocks nobody, searches alone with the blocker again from fresh pages (new sockets)
  await http(users[k1].token, 'POST', '/api/blocks/remove', { uid: users[k2].uid });
};

// ------------------------------------------------------------------ mute, then Next person: is the next partner greeted by a muted microphone?
S.muteNext = async (k1, k2, k3) => {
  if (!(await goLive(k1, k2, 'muteNext'))) return; await sleep(1500);
  await tap(pages[k1], /^Mute$/); await sleep(500);
  await toSetup(k3); await search(k3); await sleep(800);
  await tap(pages[k1], /^Next person$/); await sleep(1500);
  await toSetup(k2);
  const got = await until(async () => (await sees(k1, k3)) && (await sees(k3, k1)), 50000, 200);
  if (!T.ok('muteNext: after Next person the muter is matched with a third learner', !!got, `${await short(pages[k1], 80)} | ${await short(pages[k3], 80)}`)) return;
  const tMatched = await textOf(pages[k1]);
  await tap(pages[k1], /^Accept$/); await sleep(200); await tap(pages[k3], /^Accept$/);
  await until(async () => (await stats(pages[k1]))?.conn === 'connected' && (await stats(pages[k3]))?.conn === 'connected', 25000);
  await sleep(1500); const a = await stats(pages[k3]); await sleep(2500); const b = await stats(pages[k3]);
  const t = await textOf(pages[k1]); const silent = b.in.energy - a.in.energy < 1e-6;
  await shot(pages[k1], 'calls-mute-carried-to-next-call');
  T.info(`muteNext: new call, muter's screen: "${t.slice(0, 200)}"; new partner receives ${silent ? 'SILENCE' : 'audio'}; matched screen said: "${tMatched.slice(0, 120)}"`);
  T.ok('mute + Next person: the new call starts with the microphone ON (or the learner is clearly warned before/when it starts)', !silent || /muted/i.test(tMatched), `partner hears silence=${silent}; in-call label "${(t.match(/You are muted|You(?= )/) || [''])[0]}"`);
  T.ok('mute + Next person: whatever the state, the label agrees with the audio', silent === /You are muted/.test(t), `silent=${silent}`);
  await tap(pages[k1], /^End call$/); await sleep(1500);
  for (const k of [k1, k2, k3]) await toSetup(k);
};

// ------------------------------------------------------------------ audio path cannot be set up / is lost while signaling stays up
S.relay = async (k1, k2) => {
  await toSetup(k1); await toSetup(k2);
  // k1 may only use relay candidates; there is no TURN server here, so no audio path can ever form
  await pages[k1].evaluate(() => { const P = window.RTCPeerConnection; window.__P = P; const F = function (c) { return new P({ ...c, iceTransportPolicy: 'relay' }); }; F.prototype = P.prototype; window.RTCPeerConnection = F; });
  const before = { [k1]: await prog(k1), [k2]: await prog(k2) };
  await search(k1); await sleep(300); await search(k2);
  if (!T.ok('relay: matched', !!(await matched(k1, k2)))) return;
  await tap(pages[k1], /^Accept$/); await sleep(200); await tap(pages[k2], /^Accept$/); const t0 = Date.now();
  const log = []; let last = '';
  while (Date.now() - t0 < 27000) { const s = `${pathOf(pages[k1])} "${await short(pages[k1], 60)}" || ${pathOf(pages[k2])} "${await short(pages[k2], 60)}"`; if (s !== last) { log.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`); last = s; } await sleep(250); }
  log.forEach((l) => T.info('no audio path: ' + l));
  const t1 = await textOf(pages[k1]); const t2 = await textOf(pages[k2]);
  await shot(pages[k1], 'calls-no-audio-path-A'); await shot(pages[k2], 'calls-no-audio-path-B');
  T.ok('audio can never connect: after the 20 s limit both sides are TOLD ("Could not connect audio" or a summary), not silently put back on the setup screen', [t1, t2].every((t) => /Could not connect audio|Call ended|connection failed/i.test(t)), `${k1}: "${t1.slice(0, 110)}" | ${k2}: "${t2.slice(0, 110)}"`);
  T.ok('audio can never connect: microphones released, server clean', [...(await mics(pages[k1])), ...(await mics(pages[k2]))].every((x) => x === 'ended') && (await health()).calls === 0, JSON.stringify([await mics(pages[k1]), await mics(pages[k2]), await health()]));
  await sleep(1200); const after = { [k1]: await prog(k1), [k2]: await prog(k2) };
  const dc = [k1, k2].map((k) => k + ': calls +' + (after[k].stats.calls - before[k].stats.calls) + ', callSeconds +' + (after[k].stats.callSeconds - before[k].stats.callSeconds));
  T.ok('a call whose audio never connected is not counted as a community call (stats.calls, call seconds, Speak-30-minutes)', [k1, k2].every((k) => after[k].stats.calls === before[k].stats.calls), dc.join(' | '));
  await pages[k1].evaluate(() => { window.RTCPeerConnection = window.__P; });
  await toSetup(k1); await toSetup(k2);
};
S.mediaLost = async (k1, k2) => {
  if (!(await goLive(k1, k2, 'mediaLost'))) return; await sleep(3000);
  // k1's media transport dies while its signaling socket stays up (the peer connection is closed under the app)
  await pages[k1].evaluate(() => window.__pcs[window.__pcs.length - 1].close()); const t0 = Date.now();
  const log = []; let last = '';
  while (Date.now() - t0 < 40000) { const s = `${k2}: ${pathOf(pages[k2])} "${await short(pages[k2], 70)}"`; if (s !== last) { log.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`); last = s; } if (/Start matching|Call ended|went wrong/.test(await textOf(pages[k2])) && Date.now() - t0 > 3000) { await sleep(1500); log.push(`${((Date.now() - t0) / 1000).toFixed(1)}s final ${k2}: ${pathOf(pages[k2])} "${await short(pages[k2], 110)}"`); break; } await sleep(200); }
  log.forEach((l) => T.info('media lost: ' + l));
  const t2 = await textOf(pages[k2]); await shot(pages[k2], 'calls-media-lost-detecting-side');
  T.ok('audio path lost mid-call (signaling still up): the side that detects it ends on the call summary ("The connection failed"), not on the bare setup screen', /Call ended/.test(t2) && /connection failed/i.test(t2), `"${t2.slice(0, 140)}" on ${pathOf(pages[k2])}`);
  T.info(`media lost: ${k1} shows "${await short(pages[k1], 110)}"`);
  await toSetup(k1); await toSetup(k2);
};

// ------------------------------------------------------------------ a second device of the same account during a call, then sign-out there
S.second = async (k1, k2) => {
  if (!(await goLive(k1, k2, 'second'))) return; await sleep(1500);
  const u = users[k1];
  // a second phone signs in to the same account (a fresh OTP) while the call runs
  const s = await http(null, 'POST', '/api/auth/otp/send', { mobile: u.mobile });
  const v = s.json.devCode ? await http(null, 'POST', '/api/auth/otp/verify', { mobile: u.mobile, code: s.json.devCode }) : { json: {} };
  T.ok('second device signs in (OTP) during the call: the call on the first device stays live', !!v.json.token && /Live/.test(await short(pages[k1], 30)) && (await stats(pages[k1])).conn === 'connected', `${s.status} ${await short(pages[k1], 40)}`);
  const second = await openUser(browser, { ...u, token: v.json.token || u.token }, { width: 360, height: 740, to: '/community' });
  await tap(second, new RegExp(`^${LANG}$`)); await tap(second, /^Start matching$/); await sleep(2500);
  const t = await textOf(second);
  T.ok('second device tries to search during the call: "Already in a call" screen, first call untouched', /Already in a call/.test(t) && /Live/.test(await short(pages[k1], 30)), t.slice(0, 160));
  await shot(second, 'calls-second-device-busy-360'); T.info(`busy screen audit 360: ${JSON.stringify(await audit(second))}`);
  T.ok('second device: its microphone is released on the "Already in a call" screen', (await second.evaluate(() => window.__micState())).every((x) => x === 'ended'), JSON.stringify(await second.evaluate(() => window.__micState())));
  // the second device signs out: every session of the account ends
  await http(v.json.token || u.token, 'POST', '/api/auth/signout');
  await sleep(2500);
  const t1 = await textOf(pages[k1]); const t2 = await textOf(pages[k2]);
  await shot(pages[k1], 'calls-signed-out-elsewhere-first-device');
  T.ok('sign-out on the second device: the partner gets "The connection dropped"', /connection dropped/.test(t2), t2.slice(0, 100));
  T.ok('sign-out on the second device: the first device tells its user why the call stopped (signed out / session ended), microphone released', /sign|session|ended/i.test(t1.slice(0, 200)) && !/Start matching/.test((await buttons(pages[k1])).join('|')) && (await mics(pages[k1])).every((x) => x === 'ended'), `first device shows: "${t1.slice(0, 150)}" on ${pathOf(pages[k1])}, mic ${JSON.stringify(await mics(pages[k1]))}`);
  await pages[k1].evaluate(() => { const b = [...document.querySelectorAll('#stage button')].find((x) => x.innerText.trim() === 'Start matching'); b?.click(); }); await sleep(3000);
  T.info(`signed-out first device after tapping Start matching: ${pathOf(pages[k1])} "${await short(pages[k1], 140)}"`);
  await shot(pages[k1], 'calls-signed-out-then-search');
  await second.qa.ctx.close(); await pages[k1].qa.ctx.close(); delete pages[k1];
  await sleep(31000);                                                  // the server allows one code per number per 30 s (the second device just used one)
  users[k1] = await account(k1);                                       // new token for later runs (one more OTP)
  await toSetup(k2);
};

// ------------------------------------------------------------------ error screen: Back, then Start matching straight away (a quick double tap)
S.fastRetry = async (k) => {
  const p = await open(k, { w: 360, h: 740 });
  for (const gap of [60, 400]) {
    await toSetup(k);
    await p.evaluate(() => { window.__gum ||= navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('qa', 'NotAllowedError')); });
    await tap(p, new RegExp(`^${LANG}$`)); await tap(p, /^Start matching$/); await sleep(1200);
    await p.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__gum; });
    // one earlier successful search so that a signaling socket exists (as after any normal use of the lobby)
    await tap(p, /^Try again$/); await sleep(1500); await tap(p, /^Cancel$/); await sleep(600);
    await p.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('qa', 'NotAllowedError')); });
    await tap(p, /^Start matching$/); await sleep(1200);
    await p.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__gum; });
    const waited = await p.evaluate((ms) => new Promise((res) => {
      const find = (l) => [...document.querySelectorAll('#stage button')].find((x) => !x.closest('main[aria-hidden=true]') && x.innerText.trim() === l);
      const t0 = performance.now(); find('Back').click();
      const tick = () => { const b = find('Start matching'); if (b && performance.now() - t0 >= ms) { b.click(); res(Math.round(performance.now() - t0)); } else if (performance.now() - t0 > 3000) res(-1); else setTimeout(tick, 10); };
      tick();
    }), gap);
    await sleep(3000);
    const t = await textOf(p); const h = await health();
    await shot(p, `calls-back-then-start-${gap}ms-360`);
    T.ok(`error screen: Back, then Start matching ${waited} ms later -> searching, and the screen agrees with the server`, /Looking for a partner/.test(t) && h.queue === 1, `screen "${t.slice(0, 110)}" server ${JSON.stringify(h)}`);
    if (!/Looking for a partner/.test(t)) { await tap(p, /^Try again$/); await sleep(2000); T.info(`...then "Try again": "${await short(p, 110)}" server ${JSON.stringify(await health())}`); await shot(p, `calls-back-then-start-${gap}ms-retry-360`); await p.goto(WEB + '/community', { waitUntil: 'networkidle2' }); await sleep(800); }
  }
  await toSetup(k);
};

// ------------------------------------------------------------------ the signaling socket dies (closed under the app, as a lost connection does)
S.sockDrop = async (k1, k2) => {
  const p1 = await open(k1, { w: 360, h: 740 }); await toSetup(k2);
  await search(k1); await sleep(1500);
  await p1.evaluate(() => window.__sock.close()); await sleep(1500);
  let t = await textOf(p1); let m = await mics(p1);
  await shot(p1, 'calls-socket-lost-searching-360');
  // the phone itself is online here, so the screen must not say "offline": only that Bolo stopped answering
  T.ok('signaling socket lost while searching: "Cannot reach Bolo" screen with Try again (not "your phone is offline")', /Cannot reach Bolo/.test(t) && !/phone is offline/.test(t) && /Try again/.test((await buttons(p1)).join('|')), t.slice(0, 120));
  T.ok('signaling socket lost while searching: the microphone is released while the "Cannot reach Bolo" screen is shown', m.every((x) => x === 'ended'), JSON.stringify(m));
  await tap(p1, /^Try again$/); await sleep(2500);
  T.ok('signaling socket lost while searching: Try again reconnects and searches', /Looking for a partner/.test(await textOf(p1)) && (await health()).queue === 1, (await short(p1, 80)) + ' ' + JSON.stringify(await health()));
  await toSetup(k1);
  if (!(await goLive(k1, k2, 'sockDrop'))) return; await sleep(3000);
  await p1.evaluate(() => window.__sock.close()); await sleep(2500);
  t = await textOf(p1); m = await mics(p1); const t2 = await textOf(pages[k2]);
  await shot(p1, 'calls-socket-lost-live-360');
  T.ok('signaling socket lost mid-call: this side shows the summary "The connection failed"; the other side "The connection dropped"', /Call ended/.test(t) && /connection failed/.test(t) && /connection dropped/.test(t2), t.slice(0, 110) + ' | ' + t2.slice(0, 90));
  T.ok('signaling socket lost mid-call: the microphone is released on the summary screen (the call is over)', m.every((x) => x === 'ended'), JSON.stringify(m));
  const pcs = await p1.evaluate(() => window.__pcs.map((x) => x.connectionState)); T.info('peer connections after the drop: ' + pcs.join());
  await tap(p1, /^Done$/); await sleep(1200);
  T.ok('signaling socket lost mid-call: after Done the microphone is released', (await mics(p1)).every((x) => x === 'ended'), JSON.stringify(await mics(p1)));
  await toSetup(k1); await toSetup(k2);
};

const PLAN = group === '1'
  ? [['simEnd', 'A', 'B'], ['simNext', 'A', 'C'], ['reload', 'B', 'C'], ['noCall', 'A', 'B'], ['genderSame', 'A', 'B', 'C'], ['relay', 'B', 'C'], ['mediaLost', 'A', 'C'], ['second', 'A', 'B']]
  : [['mic', 'E'], ['fastRetry', 'E'], ['sockDrop', 'E', 'H'], ['tabs', 'H'], ['genderOther', 'E', 'H', 'G'], ['back', 'E', 'H'], ['offline', 'H', 'G'], ['block', 'E', 'G'], ['muteNext', 'E', 'H', 'G']];
const sizes = { A: [412, 880], B: [360, 740], C: [412, 880], E: [412, 880], H: [360, 740], G: [412, 880], F: [360, 740] };
for (const k of KEYS) if (k !== 'F') await open(k, { w: sizes[k][0], h: sizes[k][1] });
for (const [name, ...args] of PLAN) {
  if (only.length && !only.includes(name)) continue;
  T.info(`==== ${name} ${args.join(' ')}`);
  try { await S[name](...args); } catch (e) { T.ok(`${name}: scenario ran to the end`, false, String(e.stack || e).slice(0, 500)); }
}
// anonymity scan over everything these pages saw
for (const k of Object.keys(pages)) {
  const p = pages[k]; if (!p || p.isClosed()) continue; await snap(k);
  const others = Object.values(users).filter((u) => u !== users[k]);
  const needles = others.flatMap((u) => [u.mobile, u.name, ...u.name.split(' ')]).map((x) => x.toLowerCase());
  const hay = { dom: (snaps[k] || []).join('\n').toLowerCase(), ws: p.qa.frames.map((f) => f.data).join('\n').toLowerCase(), http: p.qa.bodies.map((b) => b.body).join('\n').toLowerCase() };
  const hits = []; for (const [where, text] of Object.entries(hay)) for (const n of needles) if (text.includes(n)) hits.push(`${where}:${n}`);
  T.ok(`anonymity (${k}): 0 hits for the partners' mobile / real name in ${(snaps[k] || []).length} DOM+storage snapshots, ${p.qa.frames.length} WS frames, ${p.qa.bodies.length} HTTP bodies`, hits.length === 0, hits.slice(0, 8));
  const errs = [...new Set(p.qa.errors)].filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR/.test(e));
  T.ok(`console (${k}): no page errors`, errs.length === 0, errs.slice(0, 4).join(' ## '));
  T.info(`${k}: 4xx/failed requests: ${[...new Set(p.qa.bad)].slice(0, 5).join(' ## ')}`);
}
const res = T.done();
fs.writeFileSync(`qa/shots-v5/cg-calls-group${group}.json`, JSON.stringify({ at: new Date().toISOString(), rows: res.rows }, null, 1));
await browser.close();
for (const u of Object.values(users)) for (const o of Object.values(users)) if (o !== u) await http(u.token, 'POST', '/api/blocks/remove', { uid: o.uid });
process.exit(res.fail ? 1 : 0);
