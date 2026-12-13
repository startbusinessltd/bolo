// Wires the exchange into the server: registers the hooks community.js calls, the eraser and the exporter, and the 1-minute sweep of old invitations.
// (A .routes.js file so the loader of server/learning/loader.js imports it; it adds no HTTP route.) The module-level part runs whenever any
// learning switch is on, so account deletion also covers exchange data after the exchange switch was turned off again.
import { beforeCommunityErase, setExchangeHooks, xRelease } from '../../community.js';
import { registerEraser } from '../../erase.js';
import { registerExporter } from '../../account.js';
import { mysqlConfigured } from '../../db/config.js';
import { captionsOn } from '../config.js';
import * as signals from '../signals.js';
import { eraseExchange, exportExchange, rememberUid } from './erase.js';
import { openFromReport } from './cases.js';
import { buildPlan } from './plan.js';
import * as repo from './repo.js';

if (mysqlConfigured()) {
  beforeCommunityErase(rememberUid);
  registerEraser('exchange', eraseExchange);
  registerExporter('exchange', exportExchange);
}

let sweeper = null;
export function mount(_router, d) {
  const { track } = d;
  setExchangeHooks({
    captionsOn,
    join: (mobile, id) => repo.markJoined(id, mobile),
    leave: (mobile, id) => repo.unmarkJoined(id, mobile),
    async begin(id, callId) {
      const inv = await repo.getInvitation(id);
      if (!inv) return null;
      const [pa, pb] = await Promise.all([repo.getProfile(inv.a), repo.getProfile(inv.b)]);
      const sessionMin = Math.min(pa?.sessionMin || 25, pb?.sessionMin || 25);            // the shorter wish wins: nobody is kept longer than they asked
      const plan = buildPlan(sessionMin, inv.langPair);
      const ok = await repo.startSession({ invitationId: id, callId, topicCode: inv.topicCode, plan });
      return ok ? { plan, topicCode: inv.topicCode } : null;
    },
    async ended(callId, seconds, why) {
      const s = await repo.getSession(callId);
      if (!s) return;
      await repo.endSession(callId, seconds, why);
      const stats = await repo.statsOfCall(callId);
      const total = stats.reduce((n, r) => n + r.talk_ms, 0);
      for (const m of [s.a, s.b]) {
        const mine = stats.find((r) => r.mobile === m)?.talk_ms || 0;
        track('exchange_session_ended', { minutes: Math.min(240, Math.round(seconds / 60)) }, { mobile: m });
        signals.record(m, 'exchange', 'exchange_session', { minutes: Math.round(seconds / 60), ...(total > 0 ? { talkShare: Math.round((mine / total) * 100) } : {}) }).catch(() => {});
      }
    },
    failed: (id) => repo.failInvitation(id),
    async onBlock(mobile, peer) { for (const id of await repo.cancelBetween(mobile, peer)) xRelease(id); },
    onReport: (info) => openFromReport(info, track),
    talk: (callId, mobile, n) => repo.saveTalk(callId, mobile, n),
    captionsActive: (callId, mobiles) => Promise.all(mobiles.map((m) => repo.setCaptionsOn(callId, m))),
  });
  if (!sweeper) {
    sweeper = setInterval(() => { repo.expireAll().catch((e) => console.error('exchange: expiry sweep failed', e?.code || e?.message)); }, 60000);
    sweeper.unref();
  }
}
