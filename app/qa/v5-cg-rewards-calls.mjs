// Rewards / games hub for an account whose only activity is community calls (account C): do the numbers agree with
// the server and with each other?   node qa/v5-cg-rewards-calls.mjs
process.env.QA_SET = 'cg';
const { Tally, account, audit, go, http, launch, openUser, shot, sleep, textOf } = await import('./v4-lib.mjs');
const T = Tally('v5-cg-rewards-calls');
const browser = await launch();
const C = await account('C');
const pr = (await http(C.token, 'GET', '/api/progress')).json;
T.info(`server: xp ${pr.xp}, calls ${pr.stats.calls}, callSeconds ${pr.stats.callSeconds}, speakSeconds ${pr.stats.speakSeconds}, sessions ${pr.stats.sessions}, weekly ${JSON.stringify(pr.weekly)}`);
for (const [w, h] of [[360, 740], [412, 880]]) {
  const p = await openUser(browser, C, { width: w, height: h, to: '/rewards' }); await sleep(1200);
  const t = await textOf(p);
  const shownMin = Number((t.match(/(\d+) min Minutes spoken/) || [])[1]); const shownCalls = Number((t.match(/(\d+) Community calls/) || [])[1]);
  T.ok(`rewards @${w}: "Community calls" equals the server (${pr.stats.calls})`, shownCalls === pr.stats.calls, shownCalls);
  T.ok(`rewards @${w}: "Minutes spoken" counts the minutes spoken in calls too (server: ${pr.stats.callSeconds} s in calls + ${pr.stats.speakSeconds} s with the tutor; the weekly "Speak 30 minutes" challenge and the Speaking badge count both)`, shownMin === Math.floor((pr.stats.speakSeconds + pr.stats.callSeconds) / 60) /* whole minutes, like the server's "Speak 30 minutes" row and the milestones */, `screen shows ${shownMin} min; milestones: ${(t.match(/10 minutes spoken \d+ \/ 10/) || [''])[0]}`);
  await p.evaluate(() => document.querySelector('#stage main:not([aria-hidden]) .overflow-y-auto')?.scrollTo(0, 600)); await sleep(400); await shot(p, `rewards-call-only-account-${w}`);
  await go(p, '/games', 1500); const hub = await textOf(p);
  T.info(`games hub @${w} weekly: ${(hub.match(/This week.{0,120}/) || [''])[0]}`);
  const a = await audit(p); T.info(`games hub audit @${w}: ${JSON.stringify({ ...a, nav: undefined })}`);
  await p.qa.ctx.close();
}
T.done(); await browser.close();
